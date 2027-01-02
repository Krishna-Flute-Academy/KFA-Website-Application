-- Allow declaring a classroom holiday (Class Off) when only pre-existing 'excused'
-- attendance rows exist on holiday_date (e.g., a student who was rescheduled in advance
-- or had an approved leave before the teacher declared Class Off for the remaining students).
-- Actual class attendance ('present', 'late', 'absent') continues to block holiday declaration.

CREATE OR REPLACE FUNCTION public.declare_classroom_holiday(
    p_classroom_id UUID,
    p_holiday_date DATE,
    p_holiday_type TEXT,
    p_reason TEXT,
    p_alternative_date DATE DEFAULT NULL,
    p_alt_start_time TIME DEFAULT NULL,
    p_alt_end_time TIME DEFAULT NULL,
    p_bulk_group_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role TEXT;
    v_teacher_id UUID;
    v_is_assigned_teacher BOOLEAN := false;
    v_holiday_id UUID;
    v_classroom_name TEXT;
    v_clean_type TEXT;
    v_clean_reason TEXT;
    v_existing RECORD;
    v_student_rec RECORD;
    v_notif_title TEXT;
    v_notif_message TEXT;
    v_conflict_room TEXT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '28000';
    END IF;

    SELECT role INTO v_caller_role FROM public.users WHERE id = v_caller_id;
    IF v_caller_role NOT IN ('admin', 'teacher') THEN
        RAISE EXCEPTION 'Unauthorized: only teachers or administrators can declare holidays.'
            USING ERRCODE = '42501';
    END IF;

    SELECT name, teacher_id INTO v_classroom_name, v_teacher_id
    FROM public.classrooms
    WHERE id = p_classroom_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Classroom % not found.', p_classroom_id USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'teacher' THEN
        IF v_teacher_id IS DISTINCT FROM v_caller_id THEN
            RAISE EXCEPTION 'Unauthorized: teachers can only declare holidays for their assigned classrooms.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    v_clean_type := LOWER(TRIM(COALESCE(p_holiday_type, '')));
    IF v_clean_type NOT IN ('no_alternative', 'alternative_pending', 'alternative_scheduled', 'with_alternative') THEN
        RAISE EXCEPTION 'Invalid holiday_type: %. Must be no_alternative, alternative_pending, or alternative_scheduled.', p_holiday_type
            USING ERRCODE = '22023';
    END IF;

    -- Normalize legacy with_alternative to canonical alternative_scheduled
    IF v_clean_type = 'with_alternative' THEN
        v_clean_type := 'alternative_scheduled';
    END IF;

    v_clean_reason := trim(COALESCE(p_reason, ''));
    IF char_length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION 'A valid holiday reason (minimum 3 characters) is required.'
            USING ERRCODE = '22023';
    END IF;

    -- Validate alternative date logic
    IF v_clean_type = 'alternative_scheduled' THEN
        IF p_alternative_date IS NULL THEN
            RAISE EXCEPTION 'Alternative class date is required when holiday type is alternative_scheduled.'
                USING ERRCODE = '22023';
        END IF;
        IF p_alternative_date = p_holiday_date THEN
            RAISE EXCEPTION 'Alternative class date cannot be the same as the holiday date.'
                USING ERRCODE = '22023';
        END IF;
    ELSE
        p_alternative_date := NULL;
        p_alt_start_time := NULL;
        p_alt_end_time := NULL;
    END IF;

    -- Check for existing active holiday on holiday_date (Idempotency)
    SELECT * INTO v_existing
    FROM public.classroom_holidays
    WHERE classroom_id = p_classroom_id
      AND holiday_date = p_holiday_date
      AND status = 'active'
    FOR UPDATE;

    IF v_existing.id IS NOT NULL THEN
        IF v_existing.holiday_type = v_clean_type AND
           v_existing.alternative_date IS NOT DISTINCT FROM p_alternative_date THEN
            RETURN jsonb_build_object(
                'success', true,
                'idempotent', true,
                'message', 'Holiday is already declared with identical parameters (idempotent).',
                'holiday_id', v_existing.id,
                'classroom_id', p_classroom_id,
                'holiday_date', p_holiday_date,
                'holiday_type', v_existing.holiday_type,
                'alternative_date', v_existing.alternative_date,
                'bulk_group_id', v_existing.bulk_group_id
            );
        ELSE
            RAISE EXCEPTION 'A holiday is already declared for classroom on date % with different parameters.', p_holiday_date
                USING ERRCODE = '23505';
        END IF;
    END IF;

    -- Validate Alternative Date Conflicts
    IF p_alternative_date IS NOT NULL THEN
        -- Check if alternative date is a holiday in this classroom
        IF EXISTS (
            SELECT 1 FROM public.classroom_holidays
            WHERE classroom_id = p_classroom_id
              AND holiday_date = p_alternative_date
              AND status = 'active'
        ) THEN
            RAISE EXCEPTION 'Alternative date % is already declared as a holiday for this classroom.', p_alternative_date
                USING ERRCODE = '23514';
        END IF;

        -- Check if alternative date is already booked as alternative in this classroom
        IF EXISTS (
            SELECT 1 FROM public.classroom_holidays
            WHERE classroom_id = p_classroom_id
              AND alternative_date = p_alternative_date
              AND status = 'active'
        ) THEN
            RAISE EXCEPTION 'Alternative date % is already booked as an alternative for another holiday in this classroom.', p_alternative_date
                USING ERRCODE = '23514';
        END IF;

        -- Teacher double-booking conflict check if times provided
        IF v_teacher_id IS NOT NULL AND p_alt_start_time IS NOT NULL AND p_alt_end_time IS NOT NULL THEN
            -- Check overlapping regular batch schedule in other classrooms
            SELECT c.name INTO v_conflict_room
            FROM public.batch_schedules bs
            JOIN public.classrooms c ON c.id = bs.classroom_id
            WHERE c.teacher_id = v_teacher_id
              AND c.id <> p_classroom_id
              AND bs.day_of_week = EXTRACT(DOW FROM p_alternative_date)::INTEGER
              AND (bs.start_time, bs.end_time) OVERLAPS (p_alt_start_time, p_alt_end_time)
            LIMIT 1;

            IF v_conflict_room IS NOT NULL THEN
                RAISE EXCEPTION 'Teacher scheduling conflict: Teacher is already teaching regular class in "%" on that day/time.', v_conflict_room
                    USING ERRCODE = '23514';
            END IF;

            -- Check overlapping alternative class in other classrooms
            SELECT c.name INTO v_conflict_room
            FROM public.classroom_holidays ch
            JOIN public.classrooms c ON c.id = ch.classroom_id
            WHERE c.teacher_id = v_teacher_id
              AND c.id <> p_classroom_id
              AND ch.status = 'active'
              AND ch.alternative_date = p_alternative_date
              AND ch.alternative_start_time IS NOT NULL
              AND ch.alternative_end_time IS NOT NULL
              AND (ch.alternative_start_time, ch.alternative_end_time) OVERLAPS (p_alt_start_time, p_alt_end_time)
            LIMIT 1;

            IF v_conflict_room IS NOT NULL THEN
                RAISE EXCEPTION 'Teacher scheduling conflict: Teacher is already scheduled for an alternative class in "%" on % at overlapping time.', v_conflict_room, p_alternative_date
                    USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    -- Fail-closed: block holiday declaration if actual class attendance (present/late/absent) is already recorded on holiday_date.
    -- Pre-existing 'excused' rows (e.g. from approved leave or advance student rescheduling) do not indicate that the class was held.
    IF EXISTS (
        SELECT 1 FROM public.attendance
        WHERE classroom_id = p_classroom_id
          AND date = p_holiday_date
          AND status IN ('present', 'late', 'absent')
    ) THEN
        RAISE EXCEPTION 'Cannot declare holiday: attendance is already recorded for classroom on date %. Historical attendance must be corrected or unmarked first.', p_holiday_date
            USING ERRCODE = '23514';
    END IF;

    -- Mandatory Correction 1: Pending leave requests must be cancelled with explicit cancellation reason
    UPDATE public.leave_requests
    SET status = 'cancelled',
        cancellation_reason = 'Cancelled due to declared classroom holiday',
        updated_at = NOW()
    WHERE classroom_id = p_classroom_id
      AND class_date = p_holiday_date
      AND status = 'pending';

    -- Insert Holiday Record
    INSERT INTO public.classroom_holidays (
        classroom_id,
        holiday_date,
        holiday_type,
        reason,
        alternative_date,
        alternative_start_time,
        alternative_end_time,
        status,
        declared_by,
        declared_at,
        bulk_group_id
    ) VALUES (
        p_classroom_id,
        p_holiday_date,
        v_clean_type,
        v_clean_reason,
        p_alternative_date,
        p_alt_start_time,
        p_alt_end_time,
        'active',
        v_caller_id,
        NOW(),
        p_bulk_group_id
    )
    RETURNING id INTO v_holiday_id;

    -- Immutable Audit Log
    INSERT INTO public.classroom_holiday_audit_logs (
        holiday_id,
        classroom_id,
        holiday_date,
        action,
        holiday_type,
        alternative_date,
        actor_id,
        actor_role,
        reason
    ) VALUES (
        v_holiday_id,
        p_classroom_id,
        p_holiday_date,
        'declared',
        v_clean_type,
        p_alternative_date,
        v_caller_id,
        v_caller_role,
        v_clean_reason
    );

    -- Dispatch Notifications to Active Enrolled Students
    v_notif_title := 'Class Holiday Declared: ' || COALESCE(v_classroom_name, 'Classroom');
    IF v_clean_type = 'alternative_scheduled' THEN
        v_notif_message := 'Class on ' || p_holiday_date::TEXT || ' is cancelled: ' || v_clean_reason ||
                           '. An alternative replacement class is scheduled on ' || p_alternative_date::TEXT ||
                           ' (On Behalf Of ' || p_holiday_date::TEXT || ').';
    ELSIF v_clean_type = 'alternative_pending' THEN
        v_notif_message := 'Class on ' || p_holiday_date::TEXT || ' is cancelled: ' || v_clean_reason ||
                           '. A replacement class will be conducted; date and time will be announced soon.';
    ELSE
        v_notif_message := 'Class on ' || p_holiday_date::TEXT || ' is cancelled: ' || v_clean_reason ||
                           '. No alternative replacement class is scheduled. No credits will be deducted.';
    END IF;

    FOR v_student_rec IN
        SELECT cs.student_id
        FROM public.classroom_students cs
        JOIN public.users u ON u.id = cs.student_id
        WHERE cs.classroom_id = p_classroom_id
          AND LOWER(COALESCE(u.status, 'active')) = 'active'
    LOOP
        PERFORM public.send_idempotent_notification(
            v_student_rec.student_id,
            'holiday_declared',
            v_holiday_id::TEXT,
            p_holiday_date::TEXT,
            v_notif_title,
            v_notif_message,
            'classroom',
            jsonb_build_object(
                'holiday_id', v_holiday_id,
                'holiday_date', p_holiday_date,
                'holiday_type', v_clean_type,
                'alternative_date', p_alternative_date,
                'classroom_id', p_classroom_id
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'holiday_id', v_holiday_id,
        'classroom_id', p_classroom_id,
        'holiday_date', p_holiday_date,
        'holiday_type', v_clean_type,
        'alternative_date', p_alternative_date,
        'bulk_group_id', p_bulk_group_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.declare_classroom_holiday(UUID, DATE, TEXT, TEXT, DATE, TIME, TIME, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declare_classroom_holiday(UUID, DATE, TEXT, TEXT, DATE, TIME, TIME, UUID) TO authenticated, service_role;
