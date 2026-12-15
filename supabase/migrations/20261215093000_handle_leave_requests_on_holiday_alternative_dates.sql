-- =====================================================================================
-- KFA Migration: Handle Leave Requests on Holiday & Scheduled Alternative Dates
-- Version: 20261215093000
-- =====================================================================================
-- Purpose:
-- 1. Prevent new pending leave requests from being inserted directly on an active
--    classroom holiday date (guiding callers to the scheduled alternative_date when one
--    exists, or rejecting when no alternative class is scheduled).
-- 2. Update approve_student_leave(UUID) so that if a pending leave request already
--    references an active holiday_date with a scheduled alternative_date, approval
--    atomically resolves the leave to the alternative_date and records excused
--    attendance on (date = alternative_date, on_behalf_of_date = holiday_date).
--    If the holiday has no scheduled alternative class, raise a clear error advising
--    rejection instead of failing on the attendance holiday trigger.
-- =====================================================================================

BEGIN;

-- 1. Update enforce_leave_request_rules() trigger function to reject new pending leaves on active holidays
CREATE OR REPLACE FUNCTION public.enforce_leave_request_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role TEXT;
    v_today_kolkata DATE;
    v_holiday RECORD;
BEGIN
    IF v_caller_id IS NOT NULL THEN
        SELECT role INTO v_caller_role FROM public.users WHERE id = v_caller_id;

        IF TG_OP = 'INSERT' THEN
            IF v_caller_role = 'student' AND NEW.student_id <> v_caller_id THEN
                RAISE EXCEPTION 'Unauthorized: students can only submit leave requests for themselves' USING ERRCODE = '42501';
            ELSIF v_caller_role NOT IN ('admin', 'teacher', 'student') THEN
                RAISE EXCEPTION 'Unauthorized: caller role not permitted to submit leave requests' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'pending' THEN
            v_today_kolkata := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
            IF NEW.class_date <= v_today_kolkata THEN
                RAISE EXCEPTION 'Same-day and past-date leave requests are prohibited. Leaves must be requested in advance of the scheduled class calendar date.'
                    USING ERRCODE = '22023';
            END IF;

            -- Prevent new pending leave requests on an active classroom holiday date
            SELECT holiday_type, alternative_date
            INTO v_holiday
            FROM public.classroom_holidays
            WHERE classroom_id = NEW.classroom_id
              AND holiday_date = NEW.class_date
              AND status = 'active'
            LIMIT 1;

            IF FOUND THEN
                IF v_holiday.holiday_type IN ('with_alternative', 'alternative_scheduled')
                   AND v_holiday.alternative_date IS NOT NULL THEN
                    RAISE EXCEPTION 'Cannot request leave on % because it is declared as a holiday. Please request leave for the scheduled alternative class on %.',
                        NEW.class_date, v_holiday.alternative_date
                        USING ERRCODE = '23514';
                ELSE
                    RAISE EXCEPTION 'Cannot request leave on % because it is declared as a holiday for this classroom.',
                        NEW.class_date
                        USING ERRCODE = '23514';
                END IF;
            END IF;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = NEW.student_id AND role = 'student') THEN
            RAISE EXCEPTION 'Invalid student: user % does not exist or is not a student', NEW.student_id USING ERRCODE = '22023';
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.classrooms WHERE id = NEW.classroom_id) THEN
            RAISE EXCEPTION 'Invalid classroom: classroom % does not exist', NEW.classroom_id USING ERRCODE = '22023';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'approved' AND NEW.status = 'pending' THEN
            RAISE EXCEPTION 'Invalid leave status transition: cannot revert approved leave to pending' USING ERRCODE = '22023';
        END IF;
        IF OLD.status = 'rejected' AND NEW.status = 'pending' THEN
            RAISE EXCEPTION 'Invalid leave status transition: cannot revert rejected leave to pending' USING ERRCODE = '22023';
        END IF;
        IF OLD.status = 'cancelled' AND NEW.status = 'pending' THEN
            RAISE EXCEPTION 'Invalid leave status transition: cannot revert cancelled leave to pending' USING ERRCODE = '22023';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- 2. Update approve_student_leave() RPC to resolve active holidays with scheduled alternative dates
CREATE OR REPLACE FUNCTION public.approve_student_leave(
    p_leave_id UUID
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_leave public.leave_requests%ROWTYPE;
    v_caller_id UUID := auth.uid();
    v_caller_role TEXT;
    v_existing_att public.attendance%ROWTYPE;
    v_holiday RECORD;
    v_effective_date DATE;
    v_on_behalf_of_date DATE := NULL;
BEGIN
    -- 1. Authentication check
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '28000';
    END IF;

    -- Authorization check
    SELECT role INTO v_caller_role FROM public.users WHERE id = v_caller_id;
    IF v_caller_role NOT IN ('admin', 'teacher') THEN
        RAISE EXCEPTION 'Unauthorized: only teachers or admins can approve leave requests.' USING ERRCODE = '42501';
    END IF;

    -- 2. Lock leave request row
    SELECT * INTO v_leave
    FROM public.leave_requests
    WHERE id = p_leave_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Leave request not found: %', p_leave_id USING ERRCODE = 'P0002';
    END IF;

    -- If already approved, return idempotently
    IF v_leave.status = 'approved' THEN
        RETURN v_leave;
    END IF;

    -- 3. Resolve holiday date if this leave request was submitted on a declared holiday
    v_effective_date := v_leave.class_date;

    SELECT holiday_type, alternative_date
    INTO v_holiday
    FROM public.classroom_holidays
    WHERE classroom_id = v_leave.classroom_id
      AND holiday_date = v_leave.class_date
      AND status = 'active'
    LIMIT 1;

    IF FOUND THEN
        IF v_holiday.holiday_type IN ('with_alternative', 'alternative_scheduled')
           AND v_holiday.alternative_date IS NOT NULL THEN
            -- Prevent duplicate active leave on the alternative date
            IF EXISTS (
                SELECT 1
                FROM public.leave_requests
                WHERE student_id = v_leave.student_id
                  AND class_date = v_holiday.alternative_date
                  AND status IN ('pending', 'approved')
                  AND id <> p_leave_id
            ) THEN
                RAISE EXCEPTION 'Cannot approve leave: student already has an active leave request for the alternative class on %.',
                    v_holiday.alternative_date
                    USING ERRCODE = '23505';
            END IF;

            v_effective_date := v_holiday.alternative_date;
            v_on_behalf_of_date := v_leave.class_date;
        ELSE
            RAISE EXCEPTION 'Cannot approve leave: % is declared as a holiday with no scheduled alternative class. Please reject this leave request instead.',
                v_leave.class_date
                USING ERRCODE = '23514';
        END IF;
    END IF;

    -- 4. Check for conflicting attendance record on the effective date
    SELECT * INTO v_existing_att
    FROM public.attendance
    WHERE student_id = v_leave.student_id
      AND classroom_id = v_leave.classroom_id
      AND date = v_effective_date;

    IF FOUND AND v_existing_att.status IN ('present', 'late') THEN
        RAISE EXCEPTION 'Cannot approve leave: conflicting present attendance already recorded for student on %', v_effective_date
            USING ERRCODE = '23514';
    END IF;

    -- 5. Update leave request status to 'approved' (and align class_date to effective date if resolved from holiday)
    UPDATE public.leave_requests
    SET status = 'approved',
        class_date = v_effective_date,
        updated_at = now()
    WHERE id = p_leave_id
    RETURNING * INTO v_leave;

    -- 6. Upsert attendance record with status 'excused' (credit deduction = 0)
    --    prevent_attendance_on_holiday() also auto-populates on_behalf_of_date if v_effective_date is an alternative_date
    INSERT INTO public.attendance (
        student_id,
        classroom_id,
        date,
        status,
        marked_by,
        is_extra_class,
        on_behalf_of_date
    ) VALUES (
        v_leave.student_id,
        v_leave.classroom_id,
        v_effective_date,
        'excused',
        v_caller_id,
        false,
        v_on_behalf_of_date
    )
    ON CONFLICT (student_id, classroom_id, date) DO UPDATE
    SET status = 'excused',
        marked_by = EXCLUDED.marked_by,
        on_behalf_of_date = COALESCE(EXCLUDED.on_behalf_of_date, public.attendance.on_behalf_of_date);

    RETURN v_leave;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_student_leave(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_student_leave(UUID) TO authenticated, service_role;

COMMIT;
