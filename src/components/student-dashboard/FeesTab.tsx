import React, { useState } from 'react';
import { CreditCard, History, Clock, CheckCircle, AlertTriangle, AlertCircle, Send, Loader2 } from 'lucide-react';
import { supabaseAuth } from '../../lib/supabase-auth';
import { getStudentFeeStatus, calculateClassesAdded, calculateStudentFeeCycleMetrics, StudentFeeCycleMetrics } from '../../lib/fee-utils';
import { htmlToPlainText } from '../../lib/text-utils';

interface FeesTabProps {
    profile: any;
    payments: any[];
    authoritativeFeeStatus?: any;
    notifications?: any[];
    directMessages?: any[];
    refreshData: () => void;
}

export default function FeesTab({ profile, payments, authoritativeFeeStatus, notifications = [], directMessages = [], refreshData }: FeesTabProps) {
    const [isReporting, setIsReporting] = useState(false);
    const [amount, setAmount] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('UPI');
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [successMsg, setSuccessMsg] = useState('');
    const [feeMetrics, setFeeMetrics] = useState<StudentFeeCycleMetrics | null>(null);

    React.useEffect(() => {
        if (!profile?.id) return;
        let isMounted = true;

        async function loadCycleMetrics() {
            try {
                // Run student-scoped queries in parallel with classroom_students (eliminates sequential waterfall)
                const [csRes, overRes, leaveRes, attRes] = await Promise.all([
                    supabaseAuth
                        .from('classroom_students')
                        .select('classroom_id')
                        .eq('student_id', profile.id),
                    supabaseAuth
                        .from('session_student_overrides')
                        .select('id, student_id, target_classroom_id, override_date, reason')
                        .eq('student_id', profile.id),
                    supabaseAuth
                        .from('leave_requests')
                        .select('id, student_id, classroom_id, class_date, status')
                        .eq('student_id', profile.id)
                        .eq('status', 'approved'),
                    supabaseAuth
                        .from('attendance')
                        .select('id, student_id, classroom_id, date, status, on_behalf_of_date')
                        .eq('student_id', profile.id)
                ]);

                const cIds = (csRes.data || []).map((c: any) => c.classroom_id).filter(Boolean);

                const [schedRes, holidaysRes] = cIds.length > 0
                    ? await Promise.all([
                        supabaseAuth
                            .from('batch_schedules')
                            .select('id, classroom_id, day_of_week, start_time, end_time')
                            .in('classroom_id', cIds),
                        supabaseAuth
                            .from('classroom_holidays')
                            .select('id, classroom_id, holiday_date, holiday_type, alternative_date, reason, status')
                            .in('classroom_id', cIds)
                            .eq('status', 'active')
                    ])
                    : [{ data: [] }, { data: [] }];

                if (!isMounted) return;

                const m = calculateStudentFeeCycleMetrics({
                    student: {
                        id: profile.id,
                        fees_basis: profile.fees_basis,
                        fees_collection_date: profile.fees_collection_date,
                        join_date: profile.join_date,
                        fees_classes_paid: profile.fees_classes_paid || 0,
                        fees_amount: profile.fees_amount || 0
                    },
                    classrooms: cIds.map((id: string) => ({ id })),
                    payments: payments || [],
                    attendance: (attRes.data || []).map((a: any) => ({
                        id: a.id,
                        session_date: a.date,
                        status: a.status,
                        classroom_id: a.classroom_id,
                        on_behalf_of_date: a.on_behalf_of_date
                    })),
                    batchSchedules: (schedRes.data || []) as any,
                    overrides: (overRes.data || []) as any,
                    leaveRequests: (leaveRes.data || []) as any,
                    classroomHolidays: (holidaysRes.data || []) as any
                });

                setFeeMetrics(m);
            } catch (err) {
                console.error('Error calculating student fee cycle metrics in FeesTab:', err);
            }
        }

        loadCycleMetrics();
        return () => { isMounted = false; };
    }, [profile?.id, profile?.fees_basis, profile?.fees_collection_date, profile?.join_date, profile?.fees_classes_paid, profile?.fees_amount, payments]);

    const feeStatus = getStudentFeeStatus(profile?.fees_basis, profile?.fees_collection_date, payments);
    const classesLeft = authoritativeFeeStatus !== null && authoritativeFeeStatus !== undefined
        ? authoritativeFeeStatus.effectiveBalance
        : feeMetrics !== null && feeMetrics !== undefined
            ? (feeMetrics.creditsRemaining !== undefined ? feeMetrics.creditsRemaining : feeMetrics.classesAvailable)
            : (profile?.fees_classes_paid ?? 0);
    const monthlyFee = profile?.fees_amount || 0;
    
    // Sort payments by date descending (memoized)
    const sortedPayments = React.useMemo(
        () => [...payments].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
        [payments]
    );

    // Combine notifications and messages related to fee reminders
    const feeReminders = React.useMemo(() => {
        const notifReminders = (notifications || []).filter(n =>
            n.type === 'fee_reminder' ||
            n.type === 'fees' ||
            (n.title && n.title.toLowerCase().includes('fees due')) ||
            (n.title && n.title.toLowerCase().includes('billing reminder'))
        );

        const msgReminders = (directMessages || []).filter(m =>
            m.message_text && (
                m.message_text.toLowerCase().includes('fee due reminder') ||
                m.message_text.toLowerCase().includes('fee payment is due') ||
                m.message_text.toLowerCase().includes('prepaid classes balance')
            )
        ).map(m => ({
            id: m.id,
            title: 'Fee Payment Message',
            message: m.message_text,
            created_at: m.created_at,
            type: 'fee_reminder'
        }));

        const combined = [...notifReminders, ...msgReminders];
        const unique = new Map();
        combined.forEach(item => {
            const textKey = (item.message || item.message_text || '').trim();
            if (textKey && !unique.has(textKey)) {
                unique.set(textKey, item);
            }
        });

        return Array.from(unique.values()).sort((a, b) => 
            new Date(b.created_at || b.sent_at || 0).getTime() - new Date(a.created_at || a.sent_at || 0).getTime()
        );
    }, [notifications, directMessages]);

    const pendingPayment = React.useMemo(
        () => (payments || []).find((p: any) => p.status === 'pending_approval') || null,
        [payments]
    );

    const recentApprovedPayment = React.useMemo(() => {
        const nowMs = Date.now();
        return (payments || []).find((p: any) => {
            if (p.status === 'pending_approval' || p.status === 'rejected') return false;
            const dateMs = new Date(p.payment_date || p.created_at || 0).getTime();
            const diffDays = (nowMs - dateMs) / (1000 * 60 * 60 * 24);
            return diffDays >= -1 && diffDays <= 7;
        }) || null;
    }, [payments]);

    const handleReportPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) return;

        if (pendingPayment) {
            alert(`You already have a payment of ₹${Number(pendingPayment.amount).toLocaleString('en-IN')} awaiting teacher review. Please wait for verification before reporting another payment.`);
            return;
        }

        if (recentApprovedPayment) {
            const recDate = new Date(recentApprovedPayment.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            const proceed = window.confirm(
                `Your teacher has already recorded an approved payment of ₹${Number(recentApprovedPayment.amount).toLocaleString('en-IN')} on ${recDate}. If you already paid once, you do NOT need to report it again.\n\nAre you reporting a separate new payment?`
            );
            if (!proceed) return;
        }

        setIsSubmitting(true);
        try {
            const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `std_pay_${profile.id}_${Date.now()}`;
            const { data: paymentRecord, error } = await supabaseAuth.rpc('record_fee_payment', {
                p_student_id: profile.id,
                p_amount: Number(amount),
                p_payment_date: new Date().toISOString().split('T')[0],
                p_payment_method: paymentMethod,
                p_classes_added: 4,
                p_notes: notes || null,
                p_idempotency_key: idempotencyKey,
                p_status: 'pending_approval'
            });

            if (error) throw error;

            // Get all admins in the system to send them a notification
            const { data: admins } = await supabaseAuth
                .from('users')
                .select('id')
                .eq('role', 'admin');

            const recipientIds = new Set<string>();
            if (profile?.teacher_id) {
                recipientIds.add(profile.teacher_id);
            }
            if (admins) {
                admins.forEach((admin: any) => recipientIds.add(admin.id));
            }

            if (recipientIds.size > 0) {
                const notificationsToInsert = Array.from(recipientIds).map(uid => ({
                    user_id: uid,
                    title: 'Fee Payment Reported',
                    message: `${profile.name} reported a fee payment of ₹${Number(amount)} via ${paymentMethod}.`,
                    type: 'fees',
                    is_read: false
                }));

                await supabaseAuth.from('notifications').insert(notificationsToInsert);
            }
            
            setSuccessMsg('Payment reported successfully! Your teacher will verify and update your balance soon.');
            setAmount('');
            setNotes('');
            setIsReporting(false);
            refreshData();
            
            setTimeout(() => setSuccessMsg(''), 5000);
        } catch (error) {
            console.error('Error reporting payment:', error);
            alert('Failed to report payment. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="space-y-6 md:space-y-8 animate-in fade-in duration-300">
            {/* Header */}
            <div>
                <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Fees & Payments</h1>
                <p className="text-sm md:text-base text-slate-500 mt-2 font-medium">Manage your class balance and payment history.</p>
            </div>

            {successMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl flex items-center gap-3">
                    <CheckCircle className="w-5 h-5" />
                    <span className="font-semibold text-sm">{successMsg}</span>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">
                {/* Left Column: Status & Balance */}
                <div className="lg:col-span-1 space-y-6">
                    {/* Current Balance Card */}
                    <div className="bg-white rounded-3xl p-6 md:p-8 shadow-xl shadow-slate-200/40 border border-slate-100 relative overflow-hidden">
                        <div className="absolute -right-10 -top-10 w-40 h-40 bg-[#ecb613]/10 rounded-full blur-3xl pointer-events-none"></div>
                        
                        <div className="flex items-center gap-3 mb-6">
                            <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center border border-amber-100">
                                <CreditCard className="w-6 h-6 text-amber-600" />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900">Current Balance</h3>
                                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                                    {profile?.fees_basis === 'monthly' ? 'Monthly Plan' : 'Per Class Plan'}
                                </p>
                            </div>
                        </div>

                        <div className="mt-4">
                            <div className="flex items-baseline gap-2">
                                <span className={`text-5xl font-black ${classesLeft < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                                    {Math.max(0, classesLeft)}
                                </span>
                                <span className="text-sm font-bold text-slate-400">Prepaid Credits Remaining</span>
                            </div>
                            
                            {feeMetrics && feeMetrics.basis === 'monthly' && feeMetrics.unresolvedSessions > 0 && (
                                <p className="text-xs font-semibold text-amber-600 mt-2">
                                    ⚠️ Attendance review in progress ({feeMetrics.unresolvedSessions} session)
                                </p>
                            )}
                            {feeMetrics && feeMetrics.basis === 'monthly' && feeMetrics.validOutstandingMakeups > 0 && (
                                <p className="text-xs font-semibold text-purple-600 mt-2">
                                    Includes {feeMetrics.validOutstandingMakeups} makeup class credit
                                </p>
                            )}

                            {classesLeft < 0 && (
                                <p className="text-xs font-bold text-rose-600 mt-2">
                                    You have {-classesLeft} unpaid past class{-classesLeft > 1 ? 'es' : ''}.
                                </p>
                            )}
                            
                            {feeStatus?.hasPendingPayment && (
                                <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 text-[10px] font-bold rounded-lg border border-blue-100">
                                    <Clock className="w-3.5 h-3.5" /> Pending Verification
                                </div>
                            )}

                            {classesLeft <= 1 && !feeStatus?.hasPendingPayment && (
                                <div className={`mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold rounded-lg border ${
                                    classesLeft < 0 
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : classesLeft === 0
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}>
                                    <AlertTriangle className="w-3.5 h-3.5" /> 
                                    {classesLeft < 0 
                                        ? 'Fee Payment Pending' 
                                        : classesLeft === 0 
                                            ? 'Fee Payment Due' 
                                            : '1 Class Remaining'}
                                </div>
                            )}
                        </div>

                        {pendingPayment ? (
                            <div className="mt-8 w-full bg-blue-50 border border-blue-200 text-blue-800 font-bold py-3 px-4 rounded-xl text-center text-xs space-y-1">
                                <p className="uppercase tracking-wider">Payment Verification Pending</p>
                                <p className="text-[11px] font-medium text-blue-600">
                                    ₹{Number(pendingPayment.amount).toLocaleString('en-IN')} reported on {new Date(pendingPayment.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} is awaiting teacher review.
                                </p>
                            </div>
                        ) : !isReporting ? (
                            <button 
                                onClick={() => setIsReporting(true)}
                                className="mt-8 w-full bg-[#ecb613] hover:bg-[#d4a000] text-slate-900 font-bold py-3.5 rounded-xl transition-all shadow-sm active:scale-95 flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider text-xs"
                            >
                                <CheckCircle className="w-4 h-4" /> 
                                {profile?.fees_basis === 'class' ? 'Pay Fees' : 'Report Payment'}
                            </button>
                        ) : (
                            <button 
                                onClick={() => setIsReporting(false)}
                                className="mt-8 w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3.5 rounded-xl transition-all shadow-sm active:scale-95"
                            >
                                Cancel
                            </button>
                        )}
                    </div>

                    {/* Fee Billing Reminders & Messages Card */}
                    {feeReminders.length > 0 && (
                        <div className="bg-white rounded-3xl p-6 md:p-8 shadow-xl shadow-slate-200/40 border border-amber-200/80 relative overflow-hidden">
                            <div className="flex items-center justify-between gap-3 mb-4">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600">
                                        <span className="material-symbols-outlined text-xl">payments</span>
                                    </div>
                                    <div>
                                        <h3 className="font-bold text-slate-900 text-sm">Reminders & Messages</h3>
                                        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Official Fee Billing Messages</p>
                                    </div>
                                </div>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                                    {feeReminders.length}
                                </span>
                            </div>

                            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                                {feeReminders.map((reminder, idx) => (
                                    <div key={reminder.id || idx} className="p-4 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-2xl space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-500 text-white">
                                                Fee Due Reminder
                                            </span>
                                            <span className="text-[10px] font-semibold text-slate-400">
                                                {new Date(reminder.created_at || reminder.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        </div>
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-relaxed">
                                            {htmlToPlainText(reminder.message_text || reminder.message || reminder.content)}
                                        </p>
                                        {!isReporting && !pendingPayment && (
                                            <button
                                                type="button"
                                                onClick={() => setIsReporting(true)}
                                                className="mt-1 text-[11px] font-black text-amber-700 hover:text-amber-900 underline flex items-center gap-1 cursor-pointer"
                                            >
                                                <span>Report Payment Now</span>
                                                <span className="material-symbols-outlined text-xs">arrow_forward</span>
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Right Column: Dynamic Form or History */}
                <div className="lg:col-span-2 space-y-6">
                    {isReporting ? (
                        <div className="bg-white rounded-3xl p-6 md:p-8 shadow-xl shadow-slate-200/40 border border-slate-100 animate-in slide-in-from-right-4 duration-300">
                            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2 mb-6">
                                <Send className="w-5 h-5 text-amber-500" />
                                Submit Payment Details
                            </h2>
                            <p className="text-sm text-slate-500 mb-6 max-w-lg">
                                Have you already paid your fees to the academy? Enter the details below. Once verified, {monthlyFee > 0 ? (profile?.fees_basis === 'class' ? `paying ₹${monthlyFee} adds 1 class credit to your balance.` : `paying ₹${monthlyFee} adds 4 classes to your balance.`) : 'your balance will be updated.'}
                            </p>

                            {recentApprovedPayment && (
                                <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3 text-amber-900 text-xs">
                                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-bold">Recent Payment Already Recorded</p>
                                        <p className="text-amber-800 mt-0.5 leading-relaxed">
                                            Your payment of <strong>₹{Number(recentApprovedPayment.amount).toLocaleString('en-IN')}</strong> on{' '}
                                            <strong>{new Date(recentApprovedPayment.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</strong> is already recorded and credited to your account. You only need to submit below if you made a separate new payment.
                                        </p>
                                    </div>
                                </div>
                            )}
                            
                            <form onSubmit={handleReportPayment} className="space-y-5">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Amount Paid (₹)</label>
                                    <div className="relative">
                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                                        <input 
                                            type="number" 
                                            required
                                            value={amount}
                                            onChange={(e) => setAmount(e.target.value)}
                                            className="w-full pl-8 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#ecb613] focus:border-[#ecb613] outline-none font-bold text-slate-900"
                                            placeholder="e.g. 2500"
                                        />
                                    </div>
                                </div>
                                
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Payment Method</label>
                                        <select 
                                            value={paymentMethod}
                                            onChange={(e) => setPaymentMethod(e.target.value)}
                                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#ecb613] focus:border-[#ecb613] outline-none font-semibold text-slate-900"
                                        >
                                            <option value="UPI">UPI / GPay / PhonePe</option>
                                            <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                                            <option value="Cash">Cash (In-person)</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Date Paid</label>
                                        <input 
                                            type="date" 
                                            readOnly
                                            value={new Date().toISOString().split('T')[0]}
                                            className="w-full px-4 py-3 bg-slate-100 border border-slate-200 rounded-xl outline-none font-semibold text-slate-500 cursor-not-allowed"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Transaction ID / Notes</label>
                                    <textarea 
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        rows={3}
                                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#ecb613] focus:border-[#ecb613] outline-none font-medium text-slate-900 resize-none"
                                        placeholder="e.g. UTR Number, phone number used, or any notes for the teacher..."
                                    />
                                </div>

                                <div className="pt-4 flex items-center justify-end gap-3">
                                    <button 
                                        type="button"
                                        onClick={() => setIsReporting(false)}
                                        className="px-6 py-3 font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button 
                                        type="submit"
                                        disabled={isSubmitting || !amount}
                                        className="bg-[#ecb613] hover:bg-[#d4a000] text-slate-900 font-bold px-8 py-3 rounded-xl transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2 shadow-sm"
                                    >
                                        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                        Submit
                                    </button>
                                </div>
                            </form>
                        </div>
                    ) : (
                        <div className="bg-white rounded-3xl p-6 md:p-8 shadow-xl shadow-slate-200/40 border border-slate-100">
                            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2 mb-6">
                                <History className="w-5 h-5 text-slate-400" />
                                Payment History
                            </h2>
                            
                            {sortedPayments.length === 0 ? (
                                <div className="py-12 flex flex-col items-center justify-center text-slate-400 border-2 border-dashed border-slate-100 rounded-2xl bg-slate-50/50">
                                    <History className="w-12 h-12 mb-3 text-slate-300" />
                                    <p className="font-semibold">No payment records found.</p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {sortedPayments.map((payment) => (
                                        <div key={payment.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-5 bg-slate-50 rounded-2xl border border-slate-100 hover:border-amber-200 transition-colors gap-4">
                                            <div className="flex items-center gap-4">
                                                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                                                    payment.status === 'pending_approval' ? 'bg-blue-100 text-blue-600' :
                                                    payment.status === 'rejected' ? 'bg-rose-100 text-rose-600' :
                                                    'bg-emerald-100 text-emerald-600'
                                                }`}>
                                                    {payment.status === 'pending_approval' ? <Clock className="w-5 h-5" /> :
                                                     payment.status === 'rejected' ? <AlertTriangle className="w-5 h-5" /> :
                                                     <CheckCircle className="w-5 h-5" />}
                                                </div>
                                                <div>
                                                    <p className="font-bold text-slate-900 text-base">₹{payment.amount}</p>
                                                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                                                        {new Date(payment.payment_date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} • {payment.payment_method}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center sm:justify-end">
                                                <span className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg border ${
                                                    payment.status === 'pending_approval' 
                                                        ? 'bg-blue-50 text-blue-700 border-blue-200' 
                                                        : payment.status === 'rejected'
                                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                }`}>
                                                    {payment.status === 'pending_approval' ? 'Reviewing' :
                                                     payment.status === 'rejected' ? 'Not Received' :
                                                     'Approved'}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
