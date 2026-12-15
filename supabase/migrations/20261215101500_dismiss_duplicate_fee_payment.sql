-- =====================================================================================
-- KFA Migration: Support Dismissing Duplicate Student Fee Payment Submissions
-- Version: 20261215101500
-- =====================================================================================
-- Purpose:
-- 1. Extend public.reject_fee_payment with an optional p_is_duplicate BOOLEAN DEFAULT FALSE
--    parameter (dropping the 2-arg overload inside the same transaction to avoid
--    PostgREST overload ambiguity).
-- 2. When p_is_duplicate = TRUE, dismiss the pending_approval submission with 0 credit
--    impact, record an explicit audit entry, and send a reassuring "Payment Already
--    Recorded" notification to the student instead of an alarming "Payment Rejected"
--    message.
-- =====================================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.reject_fee_payment(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.reject_fee_payment(
    p_payment_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_is_duplicate BOOLEAN DEFAULT FALSE
)
RETURNS public.fees_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment public.fees_payments%ROWTYPE;
    v_caller_id UUID := auth.uid();
    v_caller_role TEXT;
    v_clean_reason TEXT := TRIM(COALESCE(
        p_reason,
        CASE WHEN COALESCE(p_is_duplicate, FALSE)
             THEN 'Duplicate of already recorded payment'
             ELSE 'Verification could not be confirmed'
        END
    ));
    v_note_prefix TEXT := CASE WHEN COALESCE(p_is_duplicate, FALSE) THEN '[Dismissed Duplicate]: ' ELSE '[Rejected]: ' END;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '28000';
    END IF;

    SELECT role INTO v_caller_role FROM public.users WHERE id = v_caller_id;
    IF v_caller_role NOT IN ('admin', 'teacher') THEN
        RAISE EXCEPTION 'Unauthorized: only teachers or admins can reject fee payments' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_payment
    FROM public.fees_payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record not found: %', p_payment_id USING ERRCODE = 'P0002';
    END IF;

    IF v_payment.status <> 'pending_approval' THEN
        RAISE EXCEPTION 'Invalid payment transition: only pending_approval payments can be rejected, current status is %', v_payment.status
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.fees_payments
    SET status = 'rejected',
        notes = CASE WHEN v_clean_reason <> ''
                     THEN COALESCE(notes || E'\n' || v_note_prefix || v_clean_reason, v_note_prefix || v_clean_reason)
                     ELSE notes END
    WHERE id = p_payment_id
    RETURNING * INTO v_payment;

    INSERT INTO public.fees_payment_audit_logs (
        payment_id,
        actor_id,
        action,
        previous_status,
        new_status,
        credit_delta,
        reason
    ) VALUES (
        p_payment_id,
        v_caller_id,
        'reject',
        'pending_approval',
        'rejected',
        0,
        v_clean_reason
    );

    -- Dispatch appropriate notification to student
    IF COALESCE(p_is_duplicate, FALSE) THEN
        PERFORM public.send_idempotent_notification(
            v_payment.student_id,
            'payment_duplicate_dismissed',
            p_payment_id::TEXT,
            NOW()::DATE::TEXT,
            'Payment Already Recorded',
            'Your payment of ₹' || v_payment.amount || ' was already recorded in your account, so this duplicate submission has been cleared. No further action is needed.',
            'fees',
            jsonb_build_object(
                'payment_id', p_payment_id,
                'amount', v_payment.amount,
                'reason', v_clean_reason,
                'is_duplicate', true
            )
        );
    ELSE
        PERFORM public.send_idempotent_notification(
            v_payment.student_id,
            'payment_rejected',
            p_payment_id::TEXT,
            NOW()::DATE::TEXT,
            'Payment Rejected',
            'Your submitted payment of ₹' || v_payment.amount || ' was rejected (' ||
            v_clean_reason || '). Please contact academy administration.',
            'fees',
            jsonb_build_object(
                'payment_id', p_payment_id,
                'amount', v_payment.amount,
                'reason', v_clean_reason
            )
        );
    END IF;

    RETURN v_payment;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_fee_payment(UUID, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_fee_payment(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

COMMIT;
