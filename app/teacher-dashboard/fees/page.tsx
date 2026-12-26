'use client';

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../../../src/lib/supabase-auth';
import { Loader2, Plus, Calendar, Clock, DollarSign, Users, AlertTriangle, AlertCircle, ShieldCheck, Mail, History, Send, Check, Trash2, Download, FileSpreadsheet, TrendingUp, BarChart3, Shield, Columns3, SlidersHorizontal, ArrowUpDown, RefreshCw } from 'lucide-react';
import TeacherSidebar from '../../../src/components/TeacherSidebar';
import TeacherHeader from '../../../src/components/TeacherHeader';
import { getStudentFeeStatus, calculateClassesAdded, getStudentBillingCycle, calculateStudentFeeCycleMetrics, getStudentFeeCycleLedger, StudentFeeCycleMetrics, FeeCycleLedgerReport } from '../../../src/lib/fee-utils';
import { isStudentOperationallyActive } from '../../../src/lib/student-lifecycle';
import FeeCycleLedgerModal from '../../../src/components/teacher-dashboard/fees/FeeCycleLedgerModal';
import { StudentAttendanceModal } from '../../../src/components/teacher-dashboard/attendance/StudentAttendanceModal';
import HistoricalReconciliationReviewModal from '../../../src/components/teacher-dashboard/fees/HistoricalReconciliationReviewModal';
import StudentProfilePopupModal from '../../../src/components/teacher-dashboard/students/StudentProfilePopupModal';
import { exportCustomFeesCSV } from '../../../src/lib/csv-export';
import FeesColumnManagerModal, {
    FeesColumnConfig,
    DEFAULT_FEES_COLUMNS,
    BUILTIN_COLUMN_MAP,
    loadSavedFeesColumns,
    saveFeesColumns,
    formatDayOfMonth
} from '../../../src/components/teacher-dashboard/fees/FeesColumnManagerModal';

interface StudentFeesData {
    id: string;
    name: string;
    email: string;
    phone: string;
    profile_pic_url?: string;
    join_date: string;
    fees_basis: 'monthly' | 'class';
    fees_amount: number;
    fees_collection_date: number | null;
    fees_classes_paid: number;
    batch_name: string;
    classroom_students_raw?: any[];
}

interface PaymentRecord {
    id: string;
    student_id: string;
    amount: number;
    payment_date: string;
    payment_method: string;
    classes_added: number;
    notes: string | null;
    status?: string;
    created_at: string;
}

interface NotificationRecord {
    id: string;
    student_id: string;
    notification_type: string;
    sent_at: string;
    channel: string;
    status: string;
}

interface TeacherProfileSummary {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    role?: string;
    profile_pic_url?: string | null;
}

interface FeesOperationalCache {
    attendanceByStudent: Map<string, any[]>;
    overridesByStudent: Map<string, any[]>;
    leavesByStudent: Map<string, any[]>;
    batchSchedules: any[];
    classroomHolidays: any[];
}

interface FeesDashboardCache {
    cacheVersion: number;
    hydratedFromServer: boolean;
    teacherProfile: TeacherProfileSummary | null;
    students: StudentFeesData[];
    payments: PaymentRecord[];
    studentMetricsMap: Record<string, StudentFeeCycleMetrics>;
    operationalCache?: FeesOperationalCache | null;
}

// Module-level in-memory cache: loads from DB once per session; subsequent visits render in 0ms with 0 DB queries
let feesMemoryCache: FeesDashboardCache | null = null;

export default function FeesManagementDashboard() {
    const router = useRouter();
    const [loading, setLoading] = useState(() => !(feesMemoryCache && feesMemoryCache.students.length > 0));
    const [teacherProfile, setTeacherProfile] = useState<TeacherProfileSummary | null>(() => feesMemoryCache?.teacherProfile ?? null);
    const [students, setStudents] = useState<StudentFeesData[]>(() => feesMemoryCache?.students ?? []);
    const [payments, setPayments] = useState<PaymentRecord[]>(() => feesMemoryCache?.payments ?? []);
    const [studentMetricsMap, setStudentMetricsMap] = useState<Record<string, StudentFeeCycleMetrics>>(() => feesMemoryCache?.studentMetricsMap ?? {});
    
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSyncingMetrics, setIsSyncingMetrics] = useState(false);
    const [showMobileFilters, setShowMobileFilters] = useState(false);

    // Operational data cache & fetch coalescing refs (keeps ledger modal instant & avoids duplicate reloads)
    const operationalCacheRef = useRef<FeesOperationalCache | null>(feesMemoryCache?.operationalCache ?? null);
    const studentsRef = useRef<StudentFeesData[]>(students);
    const paymentsRef = useRef<PaymentRecord[]>(payments);
    const studentMetricsMapRef = useRef<Record<string, StudentFeeCycleMetrics>>(studentMetricsMap);
    useEffect(() => { studentsRef.current = students; }, [students]);
    useEffect(() => { paymentsRef.current = payments; }, [payments]);
    useEffect(() => { studentMetricsMapRef.current = studentMetricsMap; }, [studentMetricsMap]);
    const inFlightFetchRef = useRef(false);
    const pendingRefetchRef = useRef(false);
    const lastLocalMutationAtRef = useRef(0);
    const realtimeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingRealtimeStudentIdsRef = useRef<Set<string>>(new Set());
    
    // UI Filters & Sorting
    type SortField = 'name' | 'join_date' | 'fees_basis' | 'fees_classes_paid' | 'next_collection' | 'fees_amount' | 'status' | 'latest_payment';
    type SortOrder = 'asc' | 'desc';

    const [sortField, setSortField] = useState<SortField>('status');
    const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [basisFilter, setBasisFilter] = useState<'all' | 'monthly' | 'class'>('all');
    const [dateFilter, setDateFilter] = useState<string>('all');
    const [classesLeftFilter, setClassesLeftFilter] = useState<string>('all');
    const [amountFilter, setAmountFilter] = useState<string>('all');
    const [collectionFilter, setCollectionFilter] = useState<string>('all');
    const [periodPaymentFilter, setPeriodPaymentFilter] = useState<'received_only' | 'all'>('all');
    
    // Month & Date Range Filter State
    const [selectedMonthValue, setSelectedMonthValue] = useState<string>('current_month');
    const [customStartDate, setCustomStartDate] = useState<string>('');
    const [customEndDate, setCustomEndDate] = useState<string>('');

    // Customizable Table & CSV Columns State (persisted in localStorage)
    const [tableColumns, setTableColumns] = useState<FeesColumnConfig[]>(DEFAULT_FEES_COLUMNS);
    const [showColumnManager, setShowColumnManager] = useState(false);

    useEffect(() => {
        setTableColumns(loadSavedFeesColumns());
    }, []);

    const handleColumnsChange = useCallback((next: FeesColumnConfig[]) => {
        setTableColumns(next);
        saveFeesColumns(next);
    }, []);

    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 8;

    // Generate list of months that actually contain payment or student join data
    const monthOptions = useMemo(() => {
        const monthSet = new Set<string>();

        // 1. Scan payments for months with actual data
        payments.forEach(p => {
            if (p.payment_date) {
                const ym = p.payment_date.slice(0, 7);
                if (ym && ym.length === 7 && ym.includes('-')) {
                    monthSet.add(ym);
                }
            }
        });

        // 2. Scan student join dates for months with actual data
        students.forEach(s => {
            if (s.join_date) {
                const ym = s.join_date.slice(0, 7);
                if (ym && ym.length === 7 && ym.includes('-')) {
                    monthSet.add(ym);
                }
            }
        });

        // Always include current month
        const now = new Date();
        const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        monthSet.add(currentMonthKey);

        // Sort descending (most recent first)
        const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

        return sortedMonths.map(ym => {
            const [yyyy, mm] = ym.split('-').map(Number);
            const d = new Date(yyyy, mm - 1, 1);
            const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
            return { value: ym, label };
        });
    }, [payments, students]);

    // Formatted label for selected fee period
    const periodDisplayTitle = useMemo(() => {
        if (selectedMonthValue === 'current_month') {
            return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        }
        if (selectedMonthValue === 'all_time') {
            return 'All Time';
        }
        if (selectedMonthValue === 'custom_range') {
            if (customStartDate && customEndDate) {
                return `${new Date(customStartDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${new Date(customEndDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
            }
            return 'Custom Date Range';
        }
        const [yyyy, mm] = selectedMonthValue.split('-').map(Number);
        const d = new Date(yyyy, mm - 1, 1);
        return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }, [selectedMonthValue, customStartDate, customEndDate]);

    // Monthly Earnings Aggregation for Bar Chart
    const [chartTimeframe, setChartTimeframe] = useState<'6m' | '12m' | 'all'>('6m');

    const monthlyEarningsData = useMemo(() => {
        const earningsMap: Record<string, { total: number; count: number }> = {};

        // Aggregate payments by year-month (YYYY-MM)
        payments.forEach(p => {
            if (p.payment_date) {
                const ym = p.payment_date.split('T')[0].slice(0, 7);
                if (ym && ym.length === 7 && ym.includes('-')) {
                    if (!earningsMap[ym]) {
                        earningsMap[ym] = { total: 0, count: 0 };
                    }
                    earningsMap[ym].total += Number(p.amount) || 0;
                    earningsMap[ym].count += 1;
                }
            }
        });

        // Ensure current month is present
        const now = new Date();
        const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        if (!earningsMap[currentYm]) {
            earningsMap[currentYm] = { total: 0, count: 0 };
        }

        // Determine list of YYYY-MM keys based on selected timeframe
        let allYmKeys = Object.keys(earningsMap).sort((a, b) => a.localeCompare(b));

        if (chartTimeframe === '6m') {
            const last6: string[] = [];
            for (let i = 5; i >= 0; i--) {
                const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                last6.push(ym);
            }
            allYmKeys = last6;
        } else if (chartTimeframe === '12m') {
            const last12: string[] = [];
            for (let i = 11; i >= 0; i--) {
                const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                last12.push(ym);
            }
            allYmKeys = last12;
        }

        let maxAmount = 0;
        let totalEarnings = 0;
        let peakMonth = { ym: '', label: 'N/A', amount: 0 };

        const items = allYmKeys.map(ym => {
            const data = earningsMap[ym] || { total: 0, count: 0 };
            const [yyyy, mm] = ym.split('-').map(Number);
            const d = new Date(yyyy, mm - 1, 1);
            const label = d.toLocaleDateString('en-US', { month: 'short' });
            const fullLabel = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

            if (data.total > maxAmount) {
                maxAmount = data.total;
            }
            if (data.total > peakMonth.amount) {
                peakMonth = { ym, label: fullLabel, amount: data.total };
            }
            totalEarnings += data.total;

            return {
                ym,
                label,
                fullLabel,
                year: yyyy,
                total: data.total,
                count: data.count
            };
        });

        const activeMonths = items.filter(i => i.total > 0).length || 1;
        const avgMonthly = Math.round(totalEarnings / activeMonths);

        return {
            items,
            maxAmount: maxAmount > 0 ? maxAmount : 10000,
            totalEarnings,
            avgMonthly,
            peakMonth
        };
    }, [payments, chartTimeframe]);

    // Modals
    const [selectedStudent, setSelectedStudent] = useState<StudentFeesData | null>(null);
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [pendingPaymentToReconcile, setPendingPaymentToReconcile] = useState<PaymentRecord | null>(null);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [studentPayments, setStudentPayments] = useState<PaymentRecord[]>([]);
    const [studentNotifications, setStudentNotifications] = useState<NotificationRecord[]>([]);
    const [isDeletingPayment, setIsDeletingPayment] = useState<string | null>(null);

    // Fee Cycle Ledger Modal
    const [selectedLedgerStudent, setSelectedLedgerStudent] = useState<StudentFeesData | null>(null);
    const [ledgerReport, setLedgerReport] = useState<FeeCycleLedgerReport | null>(null);
    const [showLedgerModal, setShowLedgerModal] = useState(false);
    const [ledgerLoading, setLedgerLoading] = useState(false);
    const [showFullAttendanceModal, setShowFullAttendanceModal] = useState(false);
    const [fullAttendanceStudent, setFullAttendanceStudent] = useState<{ id: string; name: string; avatar?: string } | null>(null);
    const [showReconciliationModal, setShowReconciliationModal] = useState(false);
    const [profilePopupStudent, setProfilePopupStudent] = useState<StudentFeesData | null>(null);

    // Payment Form State
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('UPI');
    const [classesAdded, setClassesAdded] = useState('4');
    const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
    const [nextDueDate, setNextDueDate] = useState('');
    const [paymentNotes, setPaymentNotes] = useState('');
    const [recordingPayment, setRecordingPayment] = useState(false);

    // Toast/Alert
    const [alertMessage, setAlertMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    useEffect(() => {
        if (alertMessage) {
            const timer = setTimeout(() => setAlertMessage(null), 4000);
            return () => clearTimeout(timer);
        }
    }, [alertMessage]);

    // 1. Initial Mount: Instant 0ms SWR Cache Hydration + Session/Profile Check + Mark Notifications Read (ONCE)
    useEffect(() => {
        let isMounted = true;

        // Instant SWR cache hydration so Fees page renders in 0ms on cold start while first live fetch runs once
        if (!feesMemoryCache) {
            try {
                const cachedRaw = typeof window !== 'undefined' ? localStorage.getItem('kfa_fees_dashboard_cache_v2') : null;
                if (cachedRaw) {
                    const cached = JSON.parse(cachedRaw);
                    if (cached?.cacheVersion === 2 && Array.isArray(cached.students) && Array.isArray(cached.payments)) {
                        feesMemoryCache = {
                            cacheVersion: 2,
                            hydratedFromServer: false,
                            teacherProfile: cached.teacherProfile || null,
                            students: cached.students,
                            payments: cached.payments,
                            studentMetricsMap: cached.studentMetricsMap || {},
                            operationalCache: null
                        };
                        if (cached.teacherProfile) setTeacherProfile(cached.teacherProfile);
                        setStudents(cached.students);
                        setPayments(cached.payments);
                        if (cached.studentMetricsMap) setStudentMetricsMap(cached.studentMetricsMap);
                        setLoading(false);
                    }
                }
            } catch {
                // Ignore malformed cache
            }
        }

        const initDashboard = async () => {
            try {
                const { data: { session } } = await supabaseAuth.auth.getSession();
                if (!session) {
                    router.push('/login?type=teacher');
                    return;
                }

                const userId = session.user.id;
                // Skip redundant profile DB query if already verified in this session's memory cache
                if (feesMemoryCache?.hydratedFromServer && feesMemoryCache.teacherProfile?.id === userId && feesMemoryCache.teacherProfile.role === 'admin') {
                    return;
                }

                const { data: profile, error: profileError } = await supabaseAuth
                    .from('users')
                    .select('name, email, phone, role, profile_pic_url')
                    .eq('id', userId)
                    .single();

                if (profileError || profile?.role !== 'admin') {
                    router.push('/teacher-dashboard');
                    return;
                }

                if (isMounted) {
                    setTeacherProfile({ id: userId, name: profile.name, email: profile.email, phone: profile.phone, role: profile.role, profile_pic_url: profile.profile_pic_url });
                }

                // Clear unread fees notifications once in background
                supabaseAuth
                    .from('notifications')
                    .update({ is_read: true })
                    .eq('user_id', userId)
                    .eq('type', 'fees')
                    .eq('is_read', false)
                    .then(() => {});

            } catch (err) {
                console.error('Error initializing fees dashboard:', err);
            }
        };

        initDashboard();

        // 2. Persistent Single Realtime Subscription Channel (targeted per-student updates only — never full DB reload)
        const feesChannel = supabaseAuth
            .channel('admin-fees-payments-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'fees_payments' },
                (payload: any) => {
                    // Skip duplicate reload triggered by our own payment mutation
                    if (Date.now() - lastLocalMutationAtRef.current < 1500) {
                        return;
                    }
                    const changedStudentId = payload?.new?.student_id || payload?.old?.student_id || null;
                    if (changedStudentId) {
                        pendingRealtimeStudentIdsRef.current.add(changedStudentId);
                    }
                    if (realtimeDebounceRef.current) {
                        clearTimeout(realtimeDebounceRef.current);
                    }
                    realtimeDebounceRef.current = setTimeout(() => {
                        const studentIds = Array.from(pendingRealtimeStudentIdsRef.current);
                        pendingRealtimeStudentIdsRef.current.clear();
                        if (studentIds.length > 0 && studentIds.length <= 5) {
                            studentIds.forEach(sid => refreshSingleStudentRef.current?.(sid));
                        } else {
                            fetchDataRef.current?.();
                        }
                    }, 400);
                }
            )
            .subscribe();

        return () => {
            isMounted = false;
            if (realtimeDebounceRef.current) {
                clearTimeout(realtimeDebounceRef.current);
            }
            supabaseAuth.removeChannel(feesChannel);
        };
    }, [router]);

    const teacherProfileId = teacherProfile?.id ?? null;
    const teacherProfileRef = useRef(teacherProfile);
    useEffect(() => {
        teacherProfileRef.current = teacherProfile;
    }, [teacherProfile]);

    // 3. Fast Two-Phase Data Fetching:
    //    Phase 1 (Fast Core): Students + Payments -> renders UI immediately without waiting on historical attendance.
    //    Phase 2 (Background): Operational tables (attendance, schedules, holidays, overrides, leaves) -> hydrates exact cycle metrics smoothly.
    const fetchData = useCallback(async () => {
        if (!teacherProfileId) return;
        if (inFlightFetchRef.current) {
            pendingRefetchRef.current = true;
            return;
        }
        inFlightFetchRef.current = true;
        setIsRefreshing(true);
        try {
            const studentsQuery = supabaseAuth
                .from('users')
                .select(`
                    id,
                    name,
                    email,
                    phone,
                    join_date,
                    fees_basis,
                    fees_amount,
                    fees_collection_date,
                    fees_classes_paid,
                    profile_pic_url,
                    status,
                    classroom_students(
                        classroom_id,
                        joined_at,
                        classrooms(id, name, type)
                    )
                `)
                .in('role', ['student', 'pending', 'mentor'])
                .eq('status', 'active')
                .order('name', { ascending: true });

            // Paginated fetcher to prevent Supabase PostgREST's 1,000-row default cap from silently truncating attendance/payments!
            const fetchAllRows = async <T = any>(
                buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
            ): Promise<{ data: T[]; error: any }> => {
                const PAGE_SIZE = 1000;
                const all: T[] = [];
                let from = 0;
                while (true) {
                    const { data, error } = await buildQuery(from, from + PAGE_SIZE - 1);
                    if (error) return { data: all, error };
                    const rows = data || [];
                    all.push(...rows);
                    if (rows.length < PAGE_SIZE) break;
                    from += PAGE_SIZE;
                }
                return { data: all, error: null };
            };

            // Start Phase 2 operational queries in parallel right away, but DON'T block Phase 1 rendering on them!
            const phase2Promise = Promise.all([
                supabaseAuth
                    .from('batch_schedules')
                    .select('id, classroom_id, day_of_week, start_time, end_time'),
                supabaseAuth
                    .from('classroom_holidays')
                    .select('id, classroom_id, holiday_date, holiday_type, alternative_date, reason, status')
                    .eq('status', 'active'),
                fetchAllRows((from, to) =>
                    supabaseAuth
                        .from('attendance')
                        .select('id, student_id, classroom_id, date, status, on_behalf_of_date')
                        .order('id', { ascending: true })
                        .range(from, to)
                ),
                fetchAllRows((from, to) =>
                    supabaseAuth
                        .from('session_student_overrides')
                        .select('id, student_id, target_classroom_id, override_date, reason')
                        .order('id', { ascending: true })
                        .range(from, to)
                ),
                fetchAllRows((from, to) =>
                    supabaseAuth
                        .from('leave_requests')
                        .select('id, student_id, classroom_id, class_date, status')
                        .eq('status', 'approved')
                        .order('id', { ascending: true })
                        .range(from, to)
                )
            ]);

            // Phase 1: Await only students + payments so the dashboard renders immediately
            const [studentsRes, paymentsRes] = await Promise.all([
                studentsQuery,
                fetchAllRows((from, to) =>
                    supabaseAuth
                        .from('fees_payments')
                        .select(`
                            id,
                            student_id,
                            amount,
                            payment_date,
                            payment_method,
                            classes_added,
                            notes,
                            status,
                            created_at
                        `)
                        .order('payment_date', { ascending: false })
                        .order('id', { ascending: true })
                        .range(from, to)
                )
            ]);

            const paymentsList = (paymentsRes.data || []) as PaymentRecord[];
            if (paymentsRes.data) {
                setPayments(paymentsList);
            }

            let formatted: StudentFeesData[] = [];
            if (studentsRes.data) {
                formatted = studentsRes.data
                    .filter((s: any) => {
                        // 1. Student must be operationally active
                        if (!isStudentOperationallyActive(s.status)) return false;

                        // 2. Exclude students whose only enrollment is non-operational learning circle
                        const enrollments = s.classroom_students || [];
                        const hasPermanentEnrollment = enrollments.some((cs: any) => {
                            const room = Array.isArray(cs.classrooms) ? cs.classrooms[0] : cs.classrooms;
                            return room && room.type !== 'learning_circle' && !(room.name && room.name.toLowerCase().includes('learning circle'));
                        });

                        // If student has classrooms but only learning circle, exclude from fee cycles
                        if (enrollments.length > 0 && !hasPermanentEnrollment) {
                            return false;
                        }
                        return true;
                    })
                    .map((s: any) => {
                        // Prefer the permanent operational classroom over learning circle
                        const enrollments = s.classroom_students || [];
                        const permRef = enrollments.find((cs: any) => {
                            const room = Array.isArray(cs.classrooms) ? cs.classrooms[0] : cs.classrooms;
                            return room && room.type !== 'learning_circle' && room.type !== 'temporary';
                        }) || enrollments[0];

                        const studentClassroom = permRef?.classrooms;
                        const room = Array.isArray(studentClassroom) ? studentClassroom[0] : studentClassroom;
                        const batch_name = room?.name;

                        const joinDateVal = s.join_date || s.created_at?.split('T')[0] || new Date().toISOString().split('T')[0];
                        const derivedCollectionDate = s.fees_collection_date 
                            ? Number(s.fees_collection_date) 
                            : (joinDateVal ? new Date(joinDateVal).getDate() : 1);

                        return {
                            id: s.id,
                            name: s.name,
                            email: s.email || '',
                            phone: s.phone || '',
                            profile_pic_url: s.profile_pic_url,
                            join_date: joinDateVal,
                            fees_basis: s.fees_basis || 'monthly',
                            fees_amount: Number(s.fees_amount) || 0,
                            fees_collection_date: derivedCollectionDate,
                            fees_classes_paid: Number(s.fees_classes_paid) || 0,
                            batch_name: batch_name || 'Unassigned',
                            classroom_students_raw: s.classroom_students || []
                        };
                    });
                setStudents(formatted);
            }

            // Phase 1 complete: unblock UI immediately so cards, table, stats & chart show smoothly
            setLoading(false);

            // Phase 2: Await operational queries (already in flight) & compute exact cycle metrics
            setIsSyncingMetrics(true);
            const [schedRes, holidaysRes, attRes, ovRes, lvsRes] = await phase2Promise;

            if (formatted.length > 0) {
                const newMetrics: Record<string, StudentFeeCycleMetrics> = {};
                const activeStudentIdSet = new Set(formatted.map(s => s.id));
                const studentPaymentsMap: Record<string, PaymentRecord[]> = {};
                paymentsList.forEach(p => {
                    if (!studentPaymentsMap[p.student_id]) studentPaymentsMap[p.student_id] = [];
                    studentPaymentsMap[p.student_id].push(p);
                });

                const now = new Date();

                // Pre-group operational records by student_id for O(1) per-student lookup (eliminates O(N*A) scan)
                const attendanceByStudent = new Map<string, any[]>();
                (attRes.data || []).forEach((a: any) => {
                    if (!activeStudentIdSet.has(a.student_id)) return;
                    let list = attendanceByStudent.get(a.student_id);
                    if (!list) {
                        list = [];
                        attendanceByStudent.set(a.student_id, list);
                    }
                    list.push(a);
                });

                const overridesByStudent = new Map<string, any[]>();
                (ovRes.data || []).forEach((o: any) => {
                    if (!activeStudentIdSet.has(o.student_id)) return;
                    let list = overridesByStudent.get(o.student_id);
                    if (!list) {
                        list = [];
                        overridesByStudent.set(o.student_id, list);
                    }
                    list.push(o);
                });

                const leavesByStudent = new Map<string, any[]>();
                (lvsRes.data || []).forEach((l: any) => {
                    if (!activeStudentIdSet.has(l.student_id)) return;
                    let list = leavesByStudent.get(l.student_id);
                    if (!list) {
                        list = [];
                        leavesByStudent.set(l.student_id, list);
                    }
                    list.push(l);
                });

                const allBatchSchedules = schedRes.data || [];
                const allHolidays = holidaysRes.data || [];

                // Cache operational data so opening a student's Fee Cycle Ledger Modal is instant
                operationalCacheRef.current = {
                    attendanceByStudent,
                    overridesByStudent,
                    leavesByStudent,
                    batchSchedules: allBatchSchedules,
                    classroomHolidays: allHolidays
                };

                formatted.forEach(s => {
                    const sClassrooms = (s.classroom_students_raw || []).map((cs: any) => ({
                        id: cs.classroom_id || cs.classrooms?.id,
                        name: cs.classrooms?.name,
                        type: cs.classrooms?.type,
                        joined_at: cs.joined_at
                    }));
                    newMetrics[s.id] = calculateStudentFeeCycleMetrics({
                        student: s,
                        classrooms: sClassrooms,
                        batchSchedules: allBatchSchedules,
                        attendance: attendanceByStudent.get(s.id) || [],
                        overrides: overridesByStudent.get(s.id) || [],
                        leaveRequests: leavesByStudent.get(s.id) || [],
                        classroomHolidays: allHolidays,
                        payments: studentPaymentsMap[s.id] || [],
                        today: now
                    });
                });
                setStudentMetricsMap(newMetrics);

                // Persist in-memory (including operationalCache) & localStorage cache so revisits need 0 DB queries
                const cachePayload: FeesDashboardCache = {
                    cacheVersion: 2,
                    hydratedFromServer: true,
                    teacherProfile: teacherProfileRef.current,
                    students: formatted,
                    payments: paymentsList,
                    studentMetricsMap: newMetrics,
                    operationalCache: operationalCacheRef.current
                };
                feesMemoryCache = cachePayload;
                try {
                    if (typeof window !== 'undefined') {
                        localStorage.setItem('kfa_fees_dashboard_cache_v2', JSON.stringify({
                            cacheVersion: 2,
                            teacherProfile: teacherProfileRef.current,
                            students: formatted,
                            payments: paymentsList,
                            studentMetricsMap: newMetrics
                        }));
                    }
                } catch {
                    // Ignore storage quota errors
                }
            }

        } catch (err) {
            console.error('Error fetching fees dashboard data:', err);
        } finally {
            inFlightFetchRef.current = false;
            setLoading(false);
            setIsRefreshing(false);
            setIsSyncingMetrics(false);
            if (pendingRefetchRef.current) {
                pendingRefetchRef.current = false;
                fetchDataRef.current?.();
            }
        }
    }, [teacherProfileId]);

    // 3b. Targeted Single-Student Refresh: queries ONLY 1 student's row + payments when a payment changes (no full DB reload!)
    const refreshSingleStudent = useCallback(async (studentId: string) => {
        if (!studentId) return;
        try {
            const [studentRes, studentPaymentsRes] = await Promise.all([
                supabaseAuth
                    .from('users')
                    .select(`
                        id,
                        name,
                        email,
                        phone,
                        join_date,
                        fees_basis,
                        fees_amount,
                        fees_collection_date,
                        fees_classes_paid,
                        profile_pic_url,
                        status,
                        classroom_students(
                            classroom_id,
                            joined_at,
                            classrooms(id, name, type)
                        )
                    `)
                    .eq('id', studentId)
                    .single(),
                supabaseAuth
                    .from('fees_payments')
                    .select('id, student_id, amount, payment_date, payment_method, classes_added, notes, status, created_at')
                    .eq('student_id', studentId)
                    .order('payment_date', { ascending: false })
                    .order('id', { ascending: true })
            ]);

            const freshPayments = (studentPaymentsRes.data || []) as PaymentRecord[];
            const nextPayments = [
                ...paymentsRef.current.filter(p => p.student_id !== studentId),
                ...freshPayments
            ].sort((a, b) => (b.payment_date || '').localeCompare(a.payment_date || ''));
            setPayments(nextPayments);

            let updatedStudent: StudentFeesData | null = null;
            if (studentRes.data) {
                const s: any = studentRes.data;
                const enrollments = s.classroom_students || [];
                const permRef = enrollments.find((cs: any) => {
                    const room = Array.isArray(cs.classrooms) ? cs.classrooms[0] : cs.classrooms;
                    return room && room.type !== 'learning_circle' && room.type !== 'temporary';
                }) || enrollments[0];
                const studentClassroom = permRef?.classrooms;
                const room = Array.isArray(studentClassroom) ? studentClassroom[0] : studentClassroom;
                const joinDateVal = s.join_date || s.created_at?.split('T')[0] || new Date().toISOString().split('T')[0];
                const derivedCollectionDate = s.fees_collection_date
                    ? Number(s.fees_collection_date)
                    : (joinDateVal ? new Date(joinDateVal).getDate() : 1);

                updatedStudent = {
                    id: s.id,
                    name: s.name,
                    email: s.email || '',
                    phone: s.phone || '',
                    profile_pic_url: s.profile_pic_url,
                    join_date: joinDateVal,
                    fees_basis: s.fees_basis || 'monthly',
                    fees_amount: Number(s.fees_amount) || 0,
                    fees_collection_date: derivedCollectionDate,
                    fees_classes_paid: Number(s.fees_classes_paid) || 0,
                    batch_name: room?.name || 'Unassigned',
                    classroom_students_raw: enrollments
                };
            }

            const nextStudents = updatedStudent
                ? studentsRef.current.map(st => st.id === studentId ? updatedStudent! : st)
                : studentsRef.current;
            setStudents(nextStudents);

            const targetStudent = updatedStudent || nextStudents.find(st => st.id === studentId);
            const nextMetricsMap = { ...studentMetricsMapRef.current };
            if (targetStudent && operationalCacheRef.current) {
                const op = operationalCacheRef.current;
                const sClassrooms = (targetStudent.classroom_students_raw || []).map((cs: any) => ({
                    id: cs.classroom_id || cs.classrooms?.id,
                    name: cs.classrooms?.name,
                    type: cs.classrooms?.type,
                    joined_at: cs.joined_at
                }));
                nextMetricsMap[studentId] = calculateStudentFeeCycleMetrics({
                    student: targetStudent,
                    classrooms: sClassrooms,
                    batchSchedules: op.batchSchedules,
                    attendance: op.attendanceByStudent.get(studentId) || [],
                    overrides: op.overridesByStudent.get(studentId) || [],
                    leaveRequests: op.leavesByStudent.get(studentId) || [],
                    classroomHolidays: op.classroomHolidays,
                    payments: freshPayments,
                    today: new Date()
                });
                setStudentMetricsMap(nextMetricsMap);
            }

            // Keep memory + localStorage cache in sync without re-fetching all students
            feesMemoryCache = {
                cacheVersion: 2,
                hydratedFromServer: true,
                teacherProfile: teacherProfileRef.current,
                students: nextStudents,
                payments: nextPayments,
                studentMetricsMap: nextMetricsMap,
                operationalCache: operationalCacheRef.current
            };
            try {
                if (typeof window !== 'undefined') {
                    localStorage.setItem('kfa_fees_dashboard_cache_v2', JSON.stringify({
                        cacheVersion: 2,
                        teacherProfile: teacherProfileRef.current,
                        students: nextStudents,
                        payments: nextPayments,
                        studentMetricsMap: nextMetricsMap
                    }));
                }
            } catch {
                // Ignore storage quota errors
            }
        } catch (err) {
            console.error('Error refreshing single student fees:', err);
        }
    }, []);

    const fetchDataRef = useRef(fetchData);
    useEffect(() => {
        fetchDataRef.current = fetchData;
    }, [fetchData]);

    const refreshSingleStudentRef = useRef(refreshSingleStudent);
    useEffect(() => {
        refreshSingleStudentRef.current = refreshSingleStudent;
    }, [refreshSingleStudent]);

    // Only fetch from database on the FIRST load of the session; revisits use cached memory with 0 DB calls
    useEffect(() => {
        if (teacherProfileId && !feesMemoryCache?.hydratedFromServer) {
            fetchData();
        }
    }, [teacherProfileId, fetchData]);

    const handleLogout = async () => {
        feesMemoryCache = null;
        try {
            if (typeof window !== 'undefined') {
                localStorage.removeItem('kfa_fees_dashboard_cache_v1');
                localStorage.removeItem('kfa_fees_dashboard_cache_v2');
            }
        } catch {}
        await supabaseAuth.auth.signOut();
        router.push('/');
    };

    // Pre-index payments by student_id for O(1) instant lookup
    const paymentsMap = useMemo(() => {
        const map: Record<string, PaymentRecord[]> = {};
        payments.forEach(p => {
            if (!map[p.student_id]) map[p.student_id] = [];
            map[p.student_id].push(p);
        });
        return map;
    }, [payments]);

    // Active fee period target date evaluation
    const activePeriodDate = useMemo(() => {
        if (selectedMonthValue === 'current_month' || selectedMonthValue === 'all_time') {
            return new Date();
        }
        if (selectedMonthValue === 'custom_range') {
            return customEndDate ? new Date(customEndDate) : new Date();
        }
        if (selectedMonthValue.includes('-')) {
            const [yyyy, mm] = selectedMonthValue.split('-').map(Number);
            return new Date(yyyy, mm - 1, 15);
        }
        return new Date();
    }, [selectedMonthValue, customEndDate]);

    // Period date bounds (start and end date string YYYY-MM-DD)
    const periodDateRange = useMemo(() => {
        let startDateStr = '1970-01-01';
        let endDateStr = '2099-12-31';

        if (selectedMonthValue === 'current_month') {
            const now = new Date();
            const yyyy = now.getFullYear();
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const lastDay = new Date(yyyy, now.getMonth() + 1, 0).getDate();
            startDateStr = `${yyyy}-${mm}-01`;
            endDateStr = `${yyyy}-${mm}-${String(lastDay).padStart(2, '0')}`;
        } else if (selectedMonthValue === 'custom_range') {
            startDateStr = customStartDate || '1970-01-01';
            endDateStr = customEndDate || '2099-12-31';
        } else if (selectedMonthValue === 'all_time') {
            startDateStr = '1970-01-01';
            endDateStr = '2099-12-31';
        } else if (selectedMonthValue.includes('-')) {
            const [yyyy, mm] = selectedMonthValue.split('-').map(Number);
            const lastDay = new Date(yyyy, mm, 0).getDate();
            startDateStr = `${selectedMonthValue}-01`;
            endDateStr = `${selectedMonthValue}-${String(lastDay).padStart(2, '0')}`;
        }

        return { startDateStr, endDateStr };
    }, [selectedMonthValue, customStartDate, customEndDate]);

    // Calculate student payment status with O(1) payments map lookup
    const getStudentStatus = useCallback((student: StudentFeesData) => {
        if (student.fees_amount <= 0) return 'setup_required';
        const metrics = studentMetricsMap[student.id];

        const studentPayments = paymentsMap[student.id] || [];
        const hasPending = studentPayments.some(p => p.status === 'pending_approval');
        if (hasPending) return 'pending_verification';

        if (metrics?.financialState) {
            if (metrics.financialState === 'PAYMENT_OVERDUE') return 'overdue';
            if (metrics.financialState === 'FEE_DUE') return 'due_classes';
            return 'good';
        }

        const effectiveCredits = metrics !== undefined ? metrics.creditsRemaining : (student.fees_classes_paid ?? 0);
        if (effectiveCredits > 0) return 'good';
        if (effectiveCredits === 0) return 'due_classes';
        return 'overdue';
    }, [paymentsMap, studentMetricsMap]);

    const handleHeaderSort = (field: SortField) => {
        if (sortField === field) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleResetFilters = () => {
        setSearchQuery('');
        setBasisFilter('all');
        setStatusFilter('all');
        setDateFilter('all');
        setClassesLeftFilter('all');
        setAmountFilter('all');
        setCollectionFilter('all');
        setPeriodPaymentFilter('all');
        setSelectedMonthValue('current_month');
        setCustomStartDate('');
        setCustomEndDate('');
        setSortField('status');
        setSortOrder('asc');
    };

    const hasActiveFilters = searchQuery !== '' || basisFilter !== 'all' || statusFilter !== 'all' || dateFilter !== 'all' || classesLeftFilter !== 'all' || amountFilter !== 'all' || collectionFilter !== 'all' || periodPaymentFilter !== 'all' || selectedMonthValue !== 'current_month';

    const activeDropdownFiltersCount = useMemo(() => {
        let count = 0;
        if (periodPaymentFilter !== 'all') count++;
        if (basisFilter !== 'all') count++;
        if (classesLeftFilter !== 'all') count++;
        if (collectionFilter !== 'all') count++;
        if (amountFilter !== 'all') count++;
        if (dateFilter !== 'all') count++;
        return count;
    }, [periodPaymentFilter, basisFilter, classesLeftFilter, collectionFilter, amountFilter, dateFilter]);

    // Memoize next collection timestamps separately so search/filter keystrokes don't re-run getStudentFeeStatus
    const nextCollectionMap = useMemo(() => {
        const map = new Map<string, number>();
        students.forEach(s => {
            const studentPayments = paymentsMap[s.id] || [];
            let ts = 9999999999999;
            if (s.fees_amount > 0) {
                if (s.fees_basis === 'monthly' && s.fees_collection_date) {
                    const feeStatus = getStudentFeeStatus(
                        s.fees_basis,
                        Number(s.fees_collection_date),
                        studentPayments
                    );
                    if (feeStatus && feeStatus.dueDate) {
                        ts = feeStatus.dueDate.getTime();
                    }
                } else if (s.join_date) {
                    const joinD = new Date(s.join_date);
                    joinD.setDate(joinD.getDate() + 30);
                    ts = joinD.getTime();
                }
            }
            map.set(s.id, ts);
        });
        return map;
    }, [students, paymentsMap]);

    // Filtering & Sorting logic with Memoized Statuses & Period Payment Filters
    const { periodPaymentsMap, filteredStudents } = useMemo(() => {
        const statusMap = new Map<string, string>();
        const periodPaymentsMap = new Map<string, PaymentRecord[]>();

        const { startDateStr, endDateStr } = periodDateRange;

        students.forEach(s => {
            statusMap.set(s.id, getStudentStatus(s));

            const studentPayments = paymentsMap[s.id] || [];
            const inPeriod = studentPayments.filter(p => {
                if (p.status === 'rejected') return false;
                const pDate = p.payment_date ? p.payment_date.split('T')[0] : '';
                return pDate >= startDateStr && pDate <= endDateStr;
            }).sort((a, b) => {
                // Prefer approved payments over pending_approval in the same period
                const aPending = a.status === 'pending_approval' ? 1 : 0;
                const bPending = b.status === 'pending_approval' ? 1 : 0;
                if (aPending !== bPending) return aPending - bPending;
                return (b.payment_date || '').localeCompare(a.payment_date || '');
            });

            periodPaymentsMap.set(s.id, inPeriod);
        });

        let result = [...students];

        // Apply Received in Period filter if periodPaymentFilter is 'received_only'
        // AND statusFilter is 'all' (or 'good'), so specific status tabs like 'setup_required' or 'overdue_due' display their full list.
        const isSpecificStatusTab = statusFilter === 'setup_required' || statusFilter === 'overdue_due' || statusFilter === 'pending_verification';

        if (selectedMonthValue !== 'all_time' && periodPaymentFilter === 'received_only' && !isSpecificStatusTab) {
            result = result.filter(s => (periodPaymentsMap.get(s.id)?.length || 0) > 0);
        }

        if (searchQuery.trim() !== '') {
            const lowerQuery = searchQuery.toLowerCase();
            result = result.filter(s => s.name.toLowerCase().includes(lowerQuery) || (s.batch_name || '').toLowerCase().includes(lowerQuery));
        }

        if (basisFilter !== 'all') {
            result = result.filter(s => s.fees_basis === basisFilter);
        }

        if (statusFilter !== 'all') {
            if (statusFilter === 'overdue_due') {
                result = result.filter(s => {
                    const status = statusMap.get(s.id);
                    return status === 'overdue' || status === 'due_classes' || status === 'due_date';
                });
            } else {
                result = result.filter(s => statusMap.get(s.id) === statusFilter);
            }
        }

        if (dateFilter !== 'all') {
            const now = new Date().getTime();
            result = result.filter(s => {
                if (!s.join_date) return false;
                const jTime = new Date(s.join_date).getTime();
                if (dateFilter === '30days') return (now - jTime) <= 30 * 86400000;
                if (dateFilter === '90days') return (now - jTime) <= 90 * 86400000;
                if (dateFilter === '2026') return new Date(s.join_date).getFullYear() === 2026;
                return true;
            });
        }

        if (classesLeftFilter !== 'all') {
            result = result.filter(s => {
                const count = studentMetricsMap[s.id] !== undefined
                    ? (studentMetricsMap[s.id].creditsRemaining ?? studentMetricsMap[s.id].classesAvailable)
                    : s.fees_classes_paid;
                if (classesLeftFilter === 'zero' || classesLeftFilter === '0') return count <= 0;
                if (classesLeftFilter === 'one' || classesLeftFilter === '1') return count === 1;
                if (classesLeftFilter === '2') return count === 2;
                if (classesLeftFilter === '3') return count === 3;
                if (classesLeftFilter === '4') return count === 4;
                if (classesLeftFilter === '5') return count === 5;
                if (classesLeftFilter === '6+') return count >= 6;
                if (classesLeftFilter === 'multiple') return count > 1;
                return true;
            });
        }

        if (amountFilter !== 'all') {
            result = result.filter(s => {
                if (amountFilter === 'configured') return s.fees_amount > 0;
                if (amountFilter === 'unconfigured') return s.fees_amount <= 0;
                return true;
            });
        }

        if (collectionFilter !== 'all') {
            const now = new Date().getTime();
            result = result.filter(s => {
                const ts = nextCollectionMap.get(s.id) || 9999999999999;
                if (collectionFilter === 'due') return ts <= now;
                if (collectionFilter === 'next7') return ts > now && ts <= now + 7 * 86400000;
                if (collectionFilter === 'next30') return ts > now && ts <= now + 30 * 86400000;
                return true;
            });
        }

        const statusPriority: Record<string, number> = { overdue: 0, due_classes: 1, due_date: 2, pending_verification: 3, setup_required: 4, good: 5 };

        const sorted = result.sort((a, b) => {
            let comparison = 0;

            if (sortField === 'name') {
                comparison = a.name.localeCompare(b.name);
            } else if (sortField === 'join_date') {
                const dA = a.join_date ? new Date(a.join_date).getTime() : 0;
                const dB = b.join_date ? new Date(b.join_date).getTime() : 0;
                comparison = dA - dB;
            } else if (sortField === 'fees_basis') {
                comparison = a.fees_basis.localeCompare(b.fees_basis);
            } else if (sortField === 'fees_classes_paid') {
                const cA = studentMetricsMap[a.id] !== undefined ? (studentMetricsMap[a.id].creditsRemaining ?? studentMetricsMap[a.id].classesAvailable) : a.fees_classes_paid;
                const cB = studentMetricsMap[b.id] !== undefined ? (studentMetricsMap[b.id].creditsRemaining ?? studentMetricsMap[b.id].classesAvailable) : b.fees_classes_paid;
                comparison = cA - cB;
            } else if (sortField === 'next_collection') {
                const tA = nextCollectionMap.get(a.id) || 9999999999999;
                const tB = nextCollectionMap.get(b.id) || 9999999999999;
                comparison = tA - tB;
            } else if (sortField === 'latest_payment') {
                const pA = periodPaymentsMap.get(a.id)?.[0];
                const pB = periodPaymentsMap.get(b.id)?.[0];
                const tA = pA?.payment_date ? new Date(pA.payment_date).getTime() : 0;
                const tB = pB?.payment_date ? new Date(pB.payment_date).getTime() : 0;
                comparison = tA - tB;
            } else if (sortField === 'fees_amount') {
                comparison = a.fees_amount - b.fees_amount;
            } else if (sortField === 'status') {
                const pA = statusPriority[statusMap.get(a.id) || 'good'] ?? 5;
                const pB = statusPriority[statusMap.get(b.id) || 'good'] ?? 5;
                comparison = pA - pB;
            }

            if (comparison !== 0) {
                return sortOrder === 'asc' ? comparison : -comparison;
            }
            return a.name.localeCompare(b.name);
        });

        return { periodPaymentsMap, filteredStudents: sorted };
    }, [students, searchQuery, statusFilter, basisFilter, dateFilter, classesLeftFilter, amountFilter, collectionFilter, sortField, sortOrder, getStudentStatus, paymentsMap, nextCollectionMap, periodDateRange, selectedMonthValue, periodPaymentFilter, studentMetricsMap]);

    // Pagination
    const totalPages = Math.max(1, Math.ceil(filteredStudents.length / ITEMS_PER_PAGE));
    const paginatedStudents = useMemo(() => {
        const from = (currentPage - 1) * ITEMS_PER_PAGE;
        return filteredStudents.slice(from, from + ITEMS_PER_PAGE);
    }, [filteredStudents, currentPage]);

    // Reset page on filter change
    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, statusFilter, basisFilter, dateFilter, classesLeftFilter, amountFilter, collectionFilter, sortField, sortOrder, selectedMonthValue, periodPaymentFilter]);

    // Statistics & Period Payment Filter
    const statsSummary = useMemo(() => {
        const { startDateStr, endDateStr } = periodDateRange;

        const filteredPaymentsInPeriod = payments.filter(p => {
            const pDate = p.payment_date ? p.payment_date.split('T')[0] : '';
            return pDate >= startDateStr && pDate <= endDateStr;
        });

        const totalCollected = filteredPaymentsInPeriod.reduce((acc, curr) => acc + Number(curr.amount), 0);

        let overdueCount = 0;
        let dueClassesCount = 0;
        let dueDateCount = 0;
        let goodCount = 0;
        let setupCount = 0;
        let pendingCount = 0;

        students.forEach(s => {
            const status = getStudentStatus(s);
            if (status === 'overdue') overdueCount++;
            else if (status === 'due_classes') dueClassesCount++;
            else if (status === 'setup_required') setupCount++;
            else if (status === 'pending_verification') pendingCount++;
            else goodCount++;
        });

        return {
            totalCollected,
            filteredPaymentsCount: filteredPaymentsInPeriod.length,
            startDateStr,
            endDateStr,
            overdueCount,
            dueClassesCount,
            dueDateCount,
            goodCount,
            setupCount,
            pendingCount,
            totalStudents: students.length
        };
    }, [students, payments, periodDateRange, getStudentStatus]);

    const tabs = useMemo(() => [
        { id: 'all', label: 'All Students', count: statsSummary.totalStudents },
        { id: 'pending_verification', label: 'Pending Review', count: statsSummary.pendingCount },
        { id: 'overdue_due', label: 'Overdue / Due', count: statsSummary.overdueCount + statsSummary.dueClassesCount + statsSummary.dueDateCount },
        { id: 'good', label: 'Good Standing', count: statsSummary.goodCount },
        { id: 'setup_required', label: 'Setup Required', count: statsSummary.setupCount }
    ], [statsSummary]);

    // Open Payment Modal
    const openPaymentModal = (student: StudentFeesData) => {
        setSelectedStudent(student);
        const pendingP = payments.find(p => p.student_id === student.id && p.status === 'pending_approval');
        setPendingPaymentToReconcile(pendingP || null);

        if (pendingP) {
            setPaymentAmount(String(pendingP.amount));
            setPaymentMethod(pendingP.payment_method || 'UPI');
            const defaultCls = student.fees_basis === 'class' ? '1' : '4';
            setClassesAdded(String(pendingP.classes_added || defaultCls));
            setPaymentDate(pendingP.payment_date ? pendingP.payment_date.split('T')[0] : new Date().toISOString().split('T')[0]);
            setPaymentNotes(pendingP.notes || '');
        } else {
            setPaymentAmount(String(student.fees_amount));
            setPaymentMethod('UPI');
            setClassesAdded(student.fees_basis === 'class' ? '1' : '4');
            setPaymentDate(new Date().toISOString().split('T')[0]);
            setPaymentNotes('');
        }
        
        // Calculate default next due date (+30 days)
        const d = new Date();
        d.setDate(d.getDate() + 30);
        setNextDueDate(d.toISOString().split('T')[0]);
        setShowPaymentModal(true);
    };

    // Auto update next due date when payment date changes
    const handlePaymentDateChange = (dateVal: string) => {
        setPaymentDate(dateVal);
        if (selectedStudent?.fees_basis === 'monthly') {
            const d = new Date(dateVal);
            d.setDate(d.getDate() + 30);
            setNextDueDate(d.toISOString().split('T')[0]);
        }
    };

    // Record Payment
    const handleRecordPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedStudent || !teacherProfile) return;

        setRecordingPayment(true);
        try {
            const amt = Number(paymentAmount) || 0;
            const cls = Number(classesAdded) || 0;

            // 1. Record Fee Payment via atomic database RPC
            if (pendingPaymentToReconcile) {
                const { error: paymentError } = await supabaseAuth.rpc('approve_fee_payment', {
                    p_payment_id: pendingPaymentToReconcile.id,
                    p_classes_added: cls
                });

                if (paymentError) throw paymentError;
            } else {
                const idempotencyKey = `pay-${selectedStudent.id}-${paymentDate}-${Date.now()}`;
                const { error: paymentError } = await supabaseAuth.rpc('record_fee_payment', {
                    p_student_id: selectedStudent.id,
                    p_amount: amt,
                    p_payment_date: paymentDate,
                    p_payment_method: paymentMethod,
                    p_classes_added: cls,
                    p_notes: paymentNotes || null,
                    p_idempotency_key: idempotencyKey,
                    p_status: 'approved'
                });

                if (paymentError) throw paymentError;
            }

            // 2. Auto-mark previous fee due reminders as read for this student upon payment recording
            await supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', selectedStudent.id)
                .or('type.eq.fee_reminder,type.eq.fees');

            setAlertMessage({ 
                type: 'success', 
                text: pendingPaymentToReconcile 
                    ? `Successfully approved and recorded payment of ₹${amt} for ${selectedStudent.name}.`
                    : `Successfully recorded payment of ₹${amt} for ${selectedStudent.name}.` 
            });
            setShowPaymentModal(false);
            setPendingPaymentToReconcile(null);
            
            // Refresh ONLY this student (2 tiny queries instead of reloading the entire database)
            lastLocalMutationAtRef.current = Date.now();
            refreshSingleStudent(selectedStudent.id);
        } catch (err: any) {
            console.error('Error saving payment:', err);
            setAlertMessage({ type: 'error', text: `Failed to record payment: ${err.message}` });
        } finally {
            setRecordingPayment(false);
        }
    };

    // Fetch Student History (Payments & Notifications in parallel; pre-populate payments from cache)
    const openHistoryModal = async (student: StudentFeesData) => {
        setSelectedStudent(student);
        setStudentPayments(paymentsMap[student.id] || []);
        setHistoryLoading(true);
        setShowHistoryModal(true);
        try {
            const [paymentsRes, notificationsRes] = await Promise.all([
                supabaseAuth
                    .from('fees_payments')
                    .select('id, student_id, amount, payment_date, payment_method, classes_added, notes, status, created_at')
                    .eq('student_id', student.id)
                    .order('payment_date', { ascending: false }),
                supabaseAuth
                    .from('fees_notifications')
                    .select('id, student_id, notification_type, sent_at, channel, status')
                    .eq('student_id', student.id)
                    .order('sent_at', { ascending: false })
            ]);

            setStudentPayments((paymentsRes.data as PaymentRecord[]) || []);
            setStudentNotifications((notificationsRes.data as NotificationRecord[]) || []);
        } catch (err) {
            console.error('Error fetching history:', err);
        } finally {
            setHistoryLoading(false);
        }
    };

    // Open Fee Cycle Class Ledger Modal (Uses cached operational data for instant open)
    const openLedgerModal = async (student: StudentFeesData) => {
        setSelectedLedgerStudent(student);
        setShowLedgerModal(true);
        setLedgerLoading(true);

        try {
            const sClassrooms = (student.classroom_students_raw || []).map((cs: any) => ({
                id: cs.classroom_id || cs.classrooms?.id,
                name: cs.classrooms?.name,
                type: cs.classrooms?.type,
                joined_at: cs.joined_at
            }));

            const now = new Date();
            const studentPayments = paymentsMap[student.id] || [];

            // Reuse already-fetched operational data from fetchData when available (eliminates 5 DB round-trips per click)
            let studentAttendance: any[];
            let studentOverrides: any[];
            let studentLeaves: any[];
            let studentSchedules: any[];
            let activeHolidays: any[];

            const cached = operationalCacheRef.current;
            if (cached) {
                studentAttendance = cached.attendanceByStudent.get(student.id) || [];
                studentOverrides = cached.overridesByStudent.get(student.id) || [];
                studentLeaves = cached.leavesByStudent.get(student.id) || [];
                const sClassroomIds = new Set(sClassrooms.map(c => c.id).filter(Boolean));
                studentSchedules = sClassroomIds.size > 0
                    ? cached.batchSchedules.filter((bs: any) => sClassroomIds.has(bs.classroom_id))
                    : [];
                activeHolidays = cached.classroomHolidays;
            } else {
                const [attRes, ovRes, lvsRes, schedRes, holidaysRes] = await Promise.all([
                    supabaseAuth
                        .from('attendance')
                        .select('id, student_id, classroom_id, date, status, on_behalf_of_date')
                        .eq('student_id', student.id),
                    supabaseAuth
                        .from('session_student_overrides')
                        .select('id, student_id, target_classroom_id, override_date, reason')
                        .eq('student_id', student.id),
                    supabaseAuth
                        .from('leave_requests')
                        .select('id, student_id, classroom_id, class_date, status')
                        .eq('student_id', student.id)
                        .eq('status', 'approved'),
                    supabaseAuth
                        .from('batch_schedules')
                        .select('id, classroom_id, day_of_week, start_time, end_time')
                        .in('classroom_id', sClassrooms.map(c => c.id).filter(Boolean)),
                    supabaseAuth
                        .from('classroom_holidays')
                        .select('id, classroom_id, holiday_date, holiday_type, alternative_date, reason, status')
                        .eq('status', 'active')
                ]);
                studentAttendance = attRes.data || [];
                studentOverrides = ovRes.data || [];
                studentLeaves = lvsRes.data || [];
                studentSchedules = schedRes.data || [];
                activeHolidays = holidaysRes.data || [];
            }

            // Resolve any historical or alternative classrooms present in attendance records
            const knownClassroomIds = new Set(sClassrooms.map(c => c.id).filter(Boolean));
            const missingClassroomIds = Array.from(new Set(
                studentAttendance
                    .map((a: any) => a.classroom_id)
                    .filter((cid: string) => cid && !knownClassroomIds.has(cid))
            ));

            let extraClassrooms: any[] = [];
            if (missingClassroomIds.length > 0) {
                const [extraClassroomsRes, extraTempRes] = await Promise.all([
                    supabaseAuth.from('classrooms').select('id, name, type').in('id', missingClassroomIds),
                    supabaseAuth.from('temporary_classes').select('id, title, session_date').in('id', missingClassroomIds)
                ]);
                (extraClassroomsRes.data || []).forEach((c: any) => {
                    extraClassrooms.push({ id: c.id, name: c.name, type: c.type });
                });
                (extraTempRes.data || []).forEach((t: any) => {
                    extraClassrooms.push({ id: t.id, name: t.title, type: 'temporary' });
                });
            }

            const allClassrooms = [...sClassrooms, ...extraClassrooms];
            const classroomNameLookup = new Map<string, string>();
            allClassrooms.forEach(c => {
                if (c.id && c.name) classroomNameLookup.set(c.id, c.name);
            });

            const enrichedAttendance = studentAttendance.map((a: any) => ({
                ...a,
                classroom_name: classroomNameLookup.get(a.classroom_id) || undefined
            }));

            const report = getStudentFeeCycleLedger({
                student,
                classrooms: allClassrooms,
                batchSchedules: studentSchedules,
                attendance: enrichedAttendance,
                overrides: studentOverrides,
                leaveRequests: studentLeaves,
                classroomHolidays: activeHolidays,
                payments: studentPayments,
                today: now
            });

            setLedgerReport(report);
            setStudentMetricsMap(prev => ({ ...prev, [student.id]: report.metrics }));
        } catch (err) {
            console.error('Error opening fee cycle ledger:', err);
        } finally {
            setLedgerLoading(false);
        }
    };

    // Send Reminder Notification & Direct Message to Student
    const handleSendReminder = async (student: StudentFeesData, type: 'due_date' | 'classes_completed') => {
        try {
            // 0. Verify that a duplicate fee reminder has not already been sent recently (enforce 1 on due date, follow-up only after 3 days)
            const { data: recentFeeNotifs } = await supabaseAuth
                .from('fees_notifications')
                .select('sent_at, notification_type')
                .eq('student_id', student.id)
                .order('sent_at', { ascending: false })
                .limit(5);

            if (recentFeeNotifs && recentFeeNotifs.length > 0) {
                const now = new Date();
                const todayStr = now.toISOString().split('T')[0];
                const lastSentDate = new Date(recentFeeNotifs[0].sent_at);
                const lastSentDateStr = lastSentDate.toISOString().split('T')[0];

                // Check 1: Same day deduplication
                if (lastSentDateStr === todayStr) {
                    setAlertMessage({
                        type: 'error',
                        text: `A fee reminder has already been sent to ${student.name} today. Repeated daily reminders are not permitted.`
                    });
                    return;
                }

                // Check 2: 3-day cadence for follow-up reminders
                const diffMs = now.getTime() - lastSentDate.getTime();
                const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
                if (diffDays < 3) {
                    setAlertMessage({
                        type: 'error',
                        text: `A fee reminder was already sent to ${student.name} ${diffDays === 1 ? 'yesterday' : `${diffDays} days ago`}. Follow-up reminders are allowed only after 3 days.`
                    });
                    return;
                }
            }

            const currentUser = (await supabaseAuth.auth.getUser()).data.user;
            const senderId = teacherProfile?.id || currentUser?.id;
            const reminderMessage = type === 'classes_completed' 
                ? 'Fee Due Reminder: Your prepaid classes balance is complete. Please submit your fee payment.' 
                : 'Fee Due Reminder: Your monthly fee payment is due. Please submit your fee payment.';

            // 1. Insert record in fees_notifications for history logs
            const { error: logErr } = await supabaseAuth
                .from('fees_notifications')
                .insert([{
                    student_id: student.id,
                    notification_type: type,
                    channel: 'in_app',
                    status: 'sent'
                }]);

            if (logErr) throw logErr;

            // 2. Send Direct Message to student (stored in messages table)
            if (senderId) {
                const { error: msgErr } = await supabaseAuth.from('messages').insert({
                    sender_id: senderId,
                    receiver_id: student.id,
                    message_text: reminderMessage,
                    status: 'sent',
                    created_at: new Date().toISOString()
                });
                if (msgErr) throw msgErr;
            }

            // 3. Insert notification in public.notifications for student header notification & Fee tab alert
            const { error: notifErr } = await supabaseAuth.from('notifications').insert({
                user_id: student.id,
                title: type === 'classes_completed' ? 'Fees Due: Prepaid Classes Completed' : 'Fees Due: Monthly Billing Reminder',
                message: reminderMessage,
                type: 'fees',
                is_read: false
            });
            if (notifErr) throw notifErr;

            setAlertMessage({ 
                type: 'success', 
                text: `Fee reminder and message sent successfully to ${student.name}! Stored in student's Fee & Payments section.` 
            });

            // If history modal is currently open, refresh notifications list
            if (selectedStudent?.id === student.id) {
                const { data: notificationsData } = await supabaseAuth
                    .from('fees_notifications')
                    .select('*')
                    .eq('student_id', student.id)
                    .order('sent_at', { ascending: false });
                setStudentNotifications(notificationsData || []);
            }
        } catch (err: any) {
            const errDetail = err?.message || err?.details || err?.error_description || (typeof err === 'object' ? JSON.stringify(err) : String(err));
            console.error('Error sending reminder:', errDetail, err);
            setAlertMessage({ type: 'error', text: `Failed to send reminder: ${errDetail}` });
        }
    };

    const handleApprovePayment = async (paymentId: string, studentId: string, amount: number, basis: string) => {
        try {
            // Guard against duplicate approval
            const existingPayment = payments.find(p => p.id === paymentId) || studentPayments.find(p => p.id === paymentId);
            if (existingPayment?.status === 'approved') {
                setAlertMessage({ type: 'error', text: 'This payment has already been approved.' });
                return;
            }

            const student = students.find(s => s.id === studentId);
            const studentFeesAmount = student ? student.fees_amount : (selectedStudent?.fees_amount || 0);
            const studentFeesBasis = student ? student.fees_basis : (selectedStudent?.fees_basis || basis || 'monthly');
            const classesToAdd = calculateClassesAdded(amount, studentFeesAmount, studentFeesBasis);

            // Call atomic approval RPC
            const { error: paymentError } = await supabaseAuth.rpc('approve_fee_payment', {
                p_payment_id: paymentId,
                p_classes_added: classesToAdd
            });
            
            if (paymentError) throw paymentError;

            // Auto-mark previous fee due reminders as read for this student upon payment approval
            await supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', studentId)
                .or('type.eq.fee_reminder,type.eq.fees');

            setAlertMessage({ type: 'success', text: `Payment approved and balance updated.` });
            
            // Refresh local modal state & ONLY this student
            setStudentPayments(prev => prev.map(p => p.id === paymentId ? { ...p, status: 'approved', classes_added: classesToAdd } : p));
            lastLocalMutationAtRef.current = Date.now();
            refreshSingleStudent(studentId);
        } catch (err: any) {
            console.error('Error approving payment:', err);
            setAlertMessage({ type: 'error', text: `Failed to approve payment: ${err.message}` });
        }
    };

    const handleRejectPayment = async (
        paymentId: string,
        options?: { isDuplicate?: boolean; existingDate?: string }
    ) => {
        try {
            const isDuplicate = Boolean(options?.isDuplicate);
            const reason = isDuplicate
                ? (options?.existingDate
                    ? `Duplicate of payment already recorded on ${options.existingDate}`
                    : 'Duplicate of already recorded payment')
                : 'Payment marked not received by staff';

            const { error } = await supabaseAuth.rpc('reject_fee_payment', {
                p_payment_id: paymentId,
                p_reason: reason,
                p_is_duplicate: isDuplicate
            });
            
            if (error) throw error;

            setAlertMessage({
                type: 'success',
                text: isDuplicate
                    ? 'Duplicate payment submission dismissed (0 classes added). Student notified that payment is already recorded.'
                    : 'Payment rejected.'
            });
            setStudentPayments(prev => prev.map(p => p.id === paymentId ? { ...p, status: 'rejected' } : p));
            lastLocalMutationAtRef.current = Date.now();
            const targetStudentId = selectedStudent?.id || paymentsRef.current.find(p => p.id === paymentId)?.student_id;
            if (targetStudentId) {
                refreshSingleStudent(targetStudentId);
            }
        } catch (err: any) {
            console.error('Error rejecting payment:', err);
            setAlertMessage({ type: 'error', text: `Failed to reject payment: ${err.message}` });
        }
    };

    const handleDeletePayment = async (pay: PaymentRecord) => {
        if (!selectedStudent) return;

        const reason = window.prompt(`Please provide a reason to reverse/void this payment record of ₹${pay.amount}:`, 'Administrative reversal');
        if (!reason || !reason.trim()) {
            if (reason !== null) {
                alert('A valid reason is required to void a payment.');
            }
            return;
        }

        setIsDeletingPayment(pay.id);
        try {
            // Call atomic void RPC (safely reverses balance without clamping to zero and writes to audit log)
            const { error: voidError } = await supabaseAuth.rpc('void_fee_payment', {
                p_payment_id: pay.id,
                p_reason: reason.trim()
            });

            if (voidError) throw voidError;

            setAlertMessage({
                type: 'success',
                text: `Fee record (₹${pay.amount}) reversed successfully and credits adjusted.`
            });

            // Refresh ONLY this student's payments & balance
            setStudentPayments(prev => prev.filter(p => p.id !== pay.id));
            lastLocalMutationAtRef.current = Date.now();
            refreshSingleStudent(selectedStudent.id);
        } catch (err: any) {
            console.error('Error voiding fee payment record:', err);
            setAlertMessage({ type: 'error', text: `Failed to void payment record: ${err.message || err}` });
        } finally {
            setIsDeletingPayment(null);
        }
    };

    return (
        <div className="bg-[#f8f8f6] dark:bg-[#221d10] text-slate-900 dark:text-slate-100 font-sans min-h-screen">
            <div className="flex h-[100dvh] overflow-hidden">
                <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />

                <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
                    <TeacherHeader 
                        title="Fees Management" 
                        avatarUrl={teacherProfile?.profile_pic_url}
                        userName={teacherProfile?.name}
                        backLink={teacherProfile?.role === 'admin' ? '/admin-dashboard' : '/teacher-dashboard'}
                    />

                    <div className="flex-1 overflow-y-auto p-3 sm:p-6 md:p-8">
                        <div className="max-w-[1680px] mx-auto w-full space-y-4 sm:space-y-6 md:space-y-8">
                            
                            {/* Header Section */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        <h1 className="admin-page-title">Fees Dashboard</h1>
                                        {(isRefreshing || isSyncingMetrics) && !loading && (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                                                <RefreshCw className="size-3 animate-spin" />
                                                <span>{isSyncingMetrics ? 'Syncing cycles...' : 'Updating...'}</span>
                                            </span>
                                        )}
                                    </div>
                                    <p className="admin-page-subtitle">Track joining dates, collection cycles, payments history, and prepaid class balances.</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => fetchData()}
                                        disabled={isRefreshing || isSyncingMetrics}
                                        className="flex items-center gap-1.5 px-3 py-2.5 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs shadow-xs transition-all cursor-pointer border border-slate-200 dark:border-slate-700 shrink-0 disabled:opacity-60"
                                        title="Manually sync latest data from server"
                                    >
                                        <RefreshCw className={`size-3.5 text-[#b45309] dark:text-[#ecb613] ${(isRefreshing || isSyncingMetrics) ? 'animate-spin' : ''}`} />
                                        <span>Refresh</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowColumnManager(true)}
                                        className="hidden lg:flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold rounded-xl text-xs shadow-xs transition-all cursor-pointer border border-slate-200 dark:border-slate-700 shrink-0"
                                        title="Add, remove, rename, or reorder table & CSV columns"
                                    >
                                        <Columns3 className="size-4 text-[#b45309] dark:text-[#ecb613]" />
                                        <span>Columns ({tableColumns.length})</span>
                                    </button>
                                    <button
                                        onClick={() => {
                                            const statusTextMap: Record<string, string> = {
                                                overdue: 'Payment Overdue',
                                                due_classes: 'Fee Due',
                                                due_date: 'Due Today',
                                                pending_verification: 'Pending Review',
                                                setup_required: 'Setup Required',
                                                good: 'Good Standing'
                                            };
                                            const { startDateStr, endDateStr } = statsSummary;
                                            const headers = tableColumns.map(col => col.label);
                                            const rows = filteredStudents.map(s => {
                                                const studentPaymentsInPeriod = payments.filter(p => {
                                                    if (p.student_id !== s.id) return false;
                                                    const pDate = p.payment_date ? p.payment_date.split('T')[0] : '';
                                                    return pDate >= startDateStr && pDate <= endDateStr;
                                                });
                                                const collectedInPeriod = studentPaymentsInPeriod.reduce((sum, p) => sum + Number(p.amount || 0), 0);
                                                const inPeriod = periodPaymentsMap.get(s.id) || [];
                                                const latestP = inPeriod[0];
                                                const metrics = studentMetricsMap[s.id];
                                                const remCredits = metrics !== undefined ? (metrics.creditsRemaining ?? metrics.classesAvailable) : (s.fees_classes_paid ?? 0);
                                                const stStatus = getStudentStatus(s);

                                                return tableColumns.map(col => {
                                                    if (col.kind === 'custom') {
                                                        return col.defaultValue || '';
                                                    }
                                                    switch (col.id) {
                                                        case 'student':
                                                            return s.name || 'Unassigned';
                                                        case 'batch':
                                                            return s.batch_name || 'Unassigned';
                                                        case 'email':
                                                            return s.email || '';
                                                        case 'phone':
                                                            return s.phone || '';
                                                        case 'join_date':
                                                            return s.join_date
                                                                ? new Date(s.join_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                                                                : 'N/A';
                                                        case 'payment_received':
                                                            if (!latestP) return 'No payment in period';
                                                            return `${new Date(latestP.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} - ₹${Number(latestP.amount).toLocaleString('en-IN')} (${latestP.payment_method})${latestP.status === 'pending_approval' ? ' • Pending' : ''}`;
                                                        case 'collected_in_period':
                                                            return collectedInPeriod;
                                                        case 'billing_plan':
                                                            return s.fees_basis === 'monthly' ? 'Monthly' : 'Class Basis';
                                                        case 'prepaid_credits':
                                                            return remCredits;
                                                        case 'next_due_date':
                                                            if (s.fees_amount <= 0) return 'Setup Required';
                                                            if (remCredits > 0) return remCredits === 1 ? 'After 1 class' : `After ${remCredits} classes`;
                                                            if (remCredits === 0) return 'Fee Due';
                                                            return 'Payment Overdue';
                                                        case 'collection_day':
                                                            return s.fees_basis === 'monthly'
                                                                ? formatDayOfMonth(s.fees_collection_date)
                                                                : 'N/A';
                                                        case 'standard_amount':
                                                            return s.fees_amount || 0;
                                                        case 'status':
                                                            return statusTextMap[stStatus] || 'Good Standing';
                                                        default:
                                                            return '';
                                                    }
                                                });
                                            });
                                            exportCustomFeesCSV(headers, rows, periodDisplayTitle);
                                        }}
                                        className="flex items-center gap-2 px-4 py-2.5 bg-[#ecb613] hover:bg-[#d9a40e] text-slate-950 font-black rounded-xl text-xs shadow-sm transition-all cursor-pointer border border-[#d9a40e] shrink-0"
                                        title="Export visible columns in current order to CSV"
                                    >
                                        <Download className="size-4" />
                                        <span>Export CSV Report</span>
                                    </button>
                                    {process.env.NEXT_PUBLIC_ENABLE_HISTORICAL_RECONCILIATION_UI === 'true' && (
                                        <button
                                            onClick={() => setShowReconciliationModal(true)}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold rounded-xl text-xs shadow-sm transition-all cursor-pointer border border-amber-300 dark:border-amber-800 shrink-0"
                                            title="Review Historical Balance Reconciliations"
                                        >
                                            <Shield className="size-4 text-amber-600 dark:text-amber-400" />
                                            <span>Reconciliation Review</span>
                                        </button>
                                    )}
                                    {alertMessage && (
                                        <div className={`px-4 py-3 rounded-xl border text-sm font-semibold shadow-sm transition-all duration-300 animate-in fade-in slide-in-from-top-3 ${
                                            alertMessage.type === 'success' 
                                                ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border-emerald-150 dark:border-emerald-900/30' 
                                                : 'bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-400 border-rose-150 dark:border-rose-900/30'
                                        }`}>
                                            {alertMessage.text}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Fee Period / Month Selector Bar */}
                            <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="size-9 sm:size-10 rounded-xl bg-amber-100 dark:bg-amber-950/40 text-[#b45309] dark:text-[#ecb613] flex items-center justify-center shrink-0">
                                        <Calendar className="size-4 sm:size-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Active Fee Period</p>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white capitalize truncate">{periodDisplayTitle}</h3>
                                    </div>
                                </div>

                                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
                                    <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 sm:py-1.5 w-full sm:w-auto">
                                        <label htmlFor="fees-active-period-select" className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer">Period:</label>
                                        <select
                                            id="fees-active-period-select"
                                            aria-label="Select Active Fee Period"
                                            value={selectedMonthValue}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setSelectedMonthValue(val);
                                                if (val === 'all_time') {
                                                    setPeriodPaymentFilter('all');
                                                } else {
                                                    setPeriodPaymentFilter('received_only');
                                                }
                                            }}
                                            className="bg-transparent border-none text-xs font-bold text-slate-800 dark:text-slate-200 outline-none cursor-pointer pr-6 flex-1 min-w-0"
                                        >
                                            <option value="current_month">Current Month ({new Date().toLocaleDateString('en-US', { month: 'short' })})</option>
                                            {monthOptions
                                                .filter(m => {
                                                    const now = new Date();
                                                    const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                                                    return m.value !== currentKey;
                                                })
                                                .map(m => (
                                                    <option key={m.value} value={m.value}>{m.label}</option>
                                                ))}
                                            <option value="custom_range">Custom Date Range...</option>
                                            <option value="all_time">All Time</option>
                                        </select>
                                    </div>

                                    {selectedMonthValue === 'custom_range' && (
                                        <div className="grid grid-cols-2 sm:flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs animate-in fade-in duration-200 w-full sm:w-auto">
                                            <input
                                                type="date"
                                                aria-label="Custom start date"
                                                value={customStartDate}
                                                onChange={e => setCustomStartDate(e.target.value)}
                                                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none w-full min-w-0"
                                            />
                                            <span className="hidden sm:inline text-slate-400 font-bold">to</span>
                                            <input
                                                type="date"
                                                aria-label="Custom end date"
                                                value={customEndDate}
                                                onChange={e => setCustomEndDate(e.target.value)}
                                                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none w-full min-w-0"
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Stats Cards */}
                            {loading && students.length === 0 ? (
                                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5">
                                    {Array.from({ length: 4 }).map((_, idx) => (
                                        <div
                                            key={idx}
                                            className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4"
                                        >
                                            <div className="size-9 sm:size-12 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse shrink-0" />
                                            <div className="space-y-2 min-w-0 w-full">
                                                <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                                                <div className="h-6 w-24 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                                                <div className="h-2.5 w-28 max-w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5">
                                    <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
                                        <div className="size-9 sm:size-12 rounded-xl bg-kfa-gold-100 dark:bg-kfa-gold-800/30 flex items-center justify-center text-kfa-gold dark:text-kfa-gold-dark shrink-0">
                                            <DollarSign className="size-5 sm:size-6" />
                                        </div>
                                        <div className="min-w-0 w-full">
                                            <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wide truncate" title={`Collected in ${periodDisplayTitle}`}>
                                                Collected ({periodDisplayTitle})
                                            </p>
                                            <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5 sm:mt-1 truncate">₹{statsSummary.totalCollected.toLocaleString('en-IN')}</p>
                                            <p className="text-[10px] font-semibold text-slate-400 mt-0.5 sm:mt-1 truncate">
                                                {statsSummary.filteredPaymentsCount} payment{statsSummary.filteredPaymentsCount !== 1 ? 's' : ''} in period
                                            </p>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
                                        <div className="size-9 sm:size-12 rounded-xl bg-rose-100 dark:bg-rose-950/30 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                                            <AlertTriangle className="size-5 sm:size-6" />
                                        </div>
                                        <div className="min-w-0 w-full">
                                            <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wide truncate">Overdue Students</p>
                                            <p className="text-lg sm:text-2xl font-black text-rose-600 dark:text-rose-400 mt-0.5 sm:mt-1 leading-none">{statsSummary.overdueCount}</p>
                                            <p className="text-[10px] font-semibold text-slate-400 mt-1 truncate">Payment past due date</p>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
                                        <div className="size-9 sm:size-12 rounded-xl bg-amber-100 dark:bg-amber-950/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                                            <AlertTriangle className="size-5 sm:size-6" />
                                        </div>
                                        <div className="min-w-0 w-full">
                                            <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wide truncate">Fee Due</p>
                                            <p className="text-lg sm:text-2xl font-black text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-1 leading-none">{statsSummary.dueClassesCount}</p>
                                            <p className="text-[10px] font-semibold text-slate-400 mt-1 truncate">Class package completed</p>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
                                        <div className="size-9 sm:size-12 rounded-xl bg-kfa-teal-100 dark:bg-kfa-teal-800/30 flex items-center justify-center text-kfa-teal dark:text-kfa-teal-dark shrink-0">
                                            <ShieldCheck className="size-5 sm:size-6" />
                                        </div>
                                        <div className="min-w-0 w-full">
                                            <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wide truncate">Good Standing</p>
                                            <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5 sm:mt-1 leading-none">{statsSummary.goodCount} / {statsSummary.totalStudents}</p>
                                            <p className="text-[10px] font-semibold text-slate-400 mt-1 truncate">Active & Paid</p>
                                        </div>
                                    </div>
                                </div>
                            )}

                             {/* Main Filter & Table Board */}
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                                
                                {/* Tabs Panel (Horizontally scrollable single row on mobile) */}
                                <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/20 px-3 sm:px-6 flex flex-nowrap overflow-x-auto scrollbar-none gap-1">
                                    {tabs.map(tab => {
                                        const isActive = statusFilter === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                onClick={() => setStatusFilter(tab.id)}
                                                className={`px-3 sm:px-4 py-3 sm:py-4 text-xs font-bold transition-all relative border-b-2 -mb-px flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap cursor-pointer ${
                                                    isActive
                                                        ? 'border-[#ecb613] text-[#b45309] dark:text-[#ecb613]'
                                                        : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                                }`}
                                            >
                                                <span>{tab.label}</span>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                    isActive
                                                        ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400'
                                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                                }`}>
                                                    {loading && students.length === 0 ? '—' : tab.count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Filters & Sorting Panel */}
                                <div className="p-3.5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-3 sm:gap-4 bg-slate-50/50 dark:bg-slate-900/40">
                                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
                                        {/* Search */}
                                        <div className="relative flex-1 md:max-w-md">
                                            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg">search</span>
                                            <input
                                                value={searchQuery}
                                                onChange={e => setSearchQuery(e.target.value)}
                                                className="w-full pl-10 pr-4 py-2.5 sm:py-2 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-[#ecb613]/20 focus:border-[#ecb613] outline-none transition-all"
                                                placeholder="Search by student name or batch..."
                                                type="text"
                                            />
                                        </div>

                                        {/* Mobile Filter Toggle + Sort Controls */}
                                        <div className="flex md:hidden items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setShowMobileFilters(prev => !prev)}
                                                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors shrink-0 ${
                                                    showMobileFilters || activeDropdownFiltersCount > 0
                                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-[#b45309] dark:text-[#ecb613]'
                                                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                                }`}
                                            >
                                                <SlidersHorizontal className="size-3.5" />
                                                <span>Filters</span>
                                                {activeDropdownFiltersCount > 0 && (
                                                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-[#ecb613] text-slate-950">
                                                        {activeDropdownFiltersCount}
                                                    </span>
                                                )}
                                            </button>

                                            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 flex-1 min-w-0">
                                                <ArrowUpDown className="size-3.5 text-slate-400 shrink-0" />
                                                <select
                                                    aria-label="Sort students"
                                                    value={`${sortField}:${sortOrder}`}
                                                    onChange={e => {
                                                        const [field, order] = e.target.value.split(':') as [SortField, SortOrder];
                                                        setSortField(field);
                                                        setSortOrder(order);
                                                    }}
                                                    className="bg-transparent border-none text-xs font-bold text-slate-700 dark:text-slate-200 outline-none w-full min-w-0"
                                                >
                                                    <option value="status:asc">Sort: Urgency</option>
                                                    <option value="name:asc">Name (A-Z)</option>
                                                    <option value="name:desc">Name (Z-A)</option>
                                                    <option value="fees_classes_paid:asc">Classes Left (Low → High)</option>
                                                    <option value="fees_classes_paid:desc">Classes Left (High → Low)</option>
                                                    <option value="fees_amount:desc">Fee Amount (High → Low)</option>
                                                    <option value="latest_payment:desc">Latest Payment</option>
                                                </select>
                                            </div>

                                            {hasActiveFilters && (
                                                <button
                                                    type="button"
                                                    onClick={handleResetFilters}
                                                    aria-label="Reset Filters"
                                                    className="p-2 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 rounded-xl border border-rose-200 dark:border-rose-800 shrink-0"
                                                >
                                                    <span className="material-symbols-outlined text-base block">restart_alt</span>
                                                </button>
                                            )}
                                        </div>
                                        
                                        {/* Desktop Sort indicator, Customize Columns & Reset button */}
                                        <div className="hidden md:flex items-center gap-2.5 flex-wrap">
                                            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                                Sorting by: <span className="font-bold text-slate-800 dark:text-slate-200 capitalize">{sortField.replace('_', ' ')} ({sortOrder.toUpperCase()})</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setShowColumnManager(true)}
                                                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-bold transition-all border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
                                                title="Customize visible columns & order"
                                            >
                                                <Columns3 className="size-3.5 text-[#b45309] dark:text-[#ecb613]" />
                                                <span>Customize Columns</span>
                                            </button>
                                            {hasActiveFilters && (
                                                <button
                                                    onClick={handleResetFilters}
                                                    className="flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 rounded-lg text-xs font-bold transition-all border border-rose-200 dark:border-rose-800 shrink-0 cursor-pointer"
                                                >
                                                    <span className="material-symbols-outlined text-base">restart_alt</span>
                                                    Reset Filters
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Multi-Column Filter Dropdowns (Collapsible on mobile, always visible on md+) */}
                                    <div className={`${showMobileFilters ? 'grid' : 'hidden md:grid'} grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800/60`}>
                                        {/* Filter: Period Received Payments */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-period" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Period:</label>
                                            <select
                                                id="fees-filter-period"
                                                aria-label="Filter by Period Received Payments"
                                                value={periodPaymentFilter}
                                                onChange={e => setPeriodPaymentFilter(e.target.value as any)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="received_only">Received in Period Only</option>
                                                <option value="all">All Active Students</option>
                                            </select>
                                        </div>

                                        {/* Filter: Billing Plan */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-plan" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Plan:</label>
                                            <select
                                                id="fees-filter-plan"
                                                aria-label="Filter by Billing Plan"
                                                value={basisFilter}
                                                onChange={e => setBasisFilter(e.target.value as any)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="all">All Plans</option>
                                                <option value="monthly">Monthly</option>
                                                <option value="class">Class Basis</option>
                                            </select>
                                        </div>

                                        {/* Filter: Prepaid Classes Left */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-classes" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Classes:</label>
                                            <select
                                                id="fees-filter-classes"
                                                aria-label="Filter by Prepaid Classes Left"
                                                value={classesLeftFilter}
                                                onChange={e => setClassesLeftFilter(e.target.value)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="all">All Balances</option>
                                                <option value="0">0 Classes Left</option>
                                                <option value="1">1 Class Left</option>
                                                <option value="2">2 Classes Left</option>
                                                <option value="3">3 Classes Left</option>
                                                <option value="4">4 Classes Left</option>
                                                <option value="5">5 Classes Left</option>
                                                <option value="6+">6+ Classes Left</option>
                                            </select>
                                        </div>

                                        {/* Filter: Next Collection */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-due" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Due:</label>
                                            <select
                                                id="fees-filter-due"
                                                aria-label="Filter by Next Collection Date"
                                                value={collectionFilter}
                                                onChange={e => setCollectionFilter(e.target.value)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="all">All Dates</option>
                                                <option value="due">Due / Overdue Today</option>
                                                <option value="next7">Next 7 Days</option>
                                                <option value="next30">Next 30 Days</option>
                                            </select>
                                        </div>

                                        {/* Filter: Standard Amount */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-amount" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Amount:</label>
                                            <select
                                                id="fees-filter-amount"
                                                aria-label="Filter by Standard Fee Amount"
                                                value={amountFilter}
                                                onChange={e => setAmountFilter(e.target.value)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="all">All Amounts</option>
                                                <option value="configured">Configured (&gt; ₹0)</option>
                                                <option value="unconfigured">Setup Required (₹0)</option>
                                            </select>
                                        </div>

                                        {/* Filter: Joining Date */}
                                        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                                            <label htmlFor="fees-filter-joined" className="text-[10px] font-bold text-slate-400 uppercase shrink-0 cursor-pointer">Joined:</label>
                                            <select
                                                id="fees-filter-joined"
                                                aria-label="Filter by Student Joining Date"
                                                value={dateFilter}
                                                onChange={e => setDateFilter(e.target.value)}
                                                className="bg-transparent border-none text-xs font-bold py-1 pl-1 pr-6 focus:ring-0 outline-none cursor-pointer w-full text-slate-800 dark:text-slate-200"
                                            >
                                                <option value="all">All Dates</option>
                                                <option value="30days">Last 30 Days</option>
                                                <option value="90days">Last 90 Days</option>
                                                <option value="2026">Year 2026</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>

                                {/* Mobile Cards View */}
                                <div className="block lg:hidden divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                                    {loading && students.length === 0 ? (
                                        <div className="p-3.5 space-y-3">
                                            {Array.from({ length: 5 }).map((_, idx) => (
                                                <div key={idx} className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3 animate-pulse">
                                                    <div className="flex items-center justify-between gap-3">
                                                        <div className="flex items-center gap-3">
                                                            <div className="size-10 rounded-full bg-slate-200 dark:bg-slate-700" />
                                                            <div className="space-y-1.5">
                                                                <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-700" />
                                                                <div className="h-2.5 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
                                                            </div>
                                                        </div>
                                                        <div className="h-4 w-14 rounded bg-slate-200 dark:bg-slate-700" />
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div className="h-12 rounded-lg bg-slate-200/50 dark:bg-slate-800/70" />
                                                        <div className="h-12 rounded-lg bg-slate-200/50 dark:bg-slate-800/70" />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : paginatedStudents.length > 0 ? (
                                        paginatedStudents.map(student => {
                                            const status = getStudentStatus(student);
                                            const rowUrgencyClass = status === 'overdue' 
                                                ? 'border-l-4 border-l-rose-500 bg-rose-50/15 dark:bg-rose-950/15'
                                                : status === 'due_classes'
                                                ? 'border-l-4 border-l-amber-500 bg-amber-50/15 dark:bg-amber-950/15'
                                                : status === 'pending_verification'
                                                ? 'border-l-4 border-l-blue-500 bg-blue-50/15 dark:bg-blue-950/15'
                                                : status === 'setup_required'
                                                ? 'border-l-4 border-l-slate-300 dark:border-l-slate-600 bg-slate-50/70 dark:bg-slate-800/30'
                                                : 'border-l-4 border-l-transparent hover:bg-slate-50/50 dark:hover:bg-slate-800/10';
                                            return (
                                                <div key={student.id} className={`p-3.5 sm:p-4 space-y-3 ${rowUrgencyClass}`}>
                                                    <div className="flex items-center justify-between gap-3">
                                                        <button
                                                            type="button"
                                                            onClick={() => setProfilePopupStudent(student)}
                                                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                                                        >
                                                            <div className="size-10 rounded-full bg-[#ecb613]/15 text-[#b45309] dark:text-[#ecb613] font-bold flex items-center justify-center overflow-hidden border-2 border-white dark:border-slate-800 shadow-xs shrink-0">
                                                                {student.profile_pic_url ? (
                                                                    <img src={student.profile_pic_url} alt="" className="w-full h-full object-cover" />
                                                                ) : (
                                                                    <span>{student.name.charAt(0)}</span>
                                                                )}
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-sm font-bold text-slate-900 dark:text-white leading-tight truncate group-hover:text-[#b45309] dark:group-hover:text-[#ecb613] transition-colors">{student.name}</p>
                                                                <p className="text-[11px] font-medium text-slate-400 mt-0.5 truncate">{student.batch_name === 'Unassigned' ? 'No Batch' : student.batch_name}</p>
                                                            </div>
                                                        </button>
                                                        <div className="text-right shrink-0">
                                                            <span className="text-sm font-black text-slate-900 dark:text-slate-100">
                                                                ₹{student.fees_amount.toLocaleString('en-IN')}
                                                            </span>
                                                            <span className="block text-[10px] font-semibold text-slate-400">
                                                                {student.fees_basis === 'monthly' ? '/ month' : '/ class'}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                                        <div className="p-2.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800/80">
                                                            <span className="block text-[10px] font-bold text-slate-400 uppercase">Plan & Day</span>
                                                            <span className="font-semibold text-slate-700 dark:text-slate-300 mt-0.5 block">
                                                                {student.fees_basis === 'monthly'
                                                                    ? `Monthly • ${formatDayOfMonth(student.fees_collection_date)}`
                                                                    : 'Class Basis'}
                                                            </span>
                                                        </div>
                                                        <div className="p-2.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800/80">
                                                            <div className="flex items-center justify-between gap-1">
                                                                <span className="block text-[10px] font-bold text-slate-400 uppercase">Classes Left</span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openLedgerModal(student)}
                                                                    className="text-[10px] font-bold text-[#b45309] dark:text-[#ecb613] hover:underline cursor-pointer shrink-0"
                                                                >
                                                                    Cycle →
                                                                </button>
                                                            </div>
                                                            {(() => {
                                                                const metrics = studentMetricsMap[student.id];
                                                                const hasDisc = metrics && metrics.basis === 'monthly' && metrics.creditsRemaining > 0 && metrics.classesAvailable === 0 && metrics.unresolvedSessions > 0;
                                                                const displayCount = hasDisc ? metrics.creditsRemaining : (metrics !== undefined ? metrics.classesAvailable : student.fees_classes_paid);
                                                                return (
                                                                    <div className="mt-0.5">
                                                                        <span className={`font-black text-sm ${
                                                                            hasDisc
                                                                                ? 'text-amber-600 dark:text-amber-400'
                                                                                : displayCount <= 0
                                                                                ? 'text-rose-600 dark:text-rose-400'
                                                                                : displayCount === 1
                                                                                    ? 'text-amber-500'
                                                                                    : 'text-slate-800 dark:text-slate-200'
                                                                        }`}>{displayCount}</span>
                                                                        <span className="text-[10px] font-medium text-slate-400 ml-1">
                                                                            {hasDisc
                                                                                ? (displayCount === 1 ? 'credit unresolved' : 'credits unresolved')
                                                                                : (displayCount === 1 ? 'class left' : 'classes left')}
                                                                        </span>
                                                                        {metrics && metrics.basis === 'monthly' && metrics.unresolvedSessions > 0 ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => openLedgerModal(student)}
                                                                                className="mt-1 text-[9px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 rounded-md flex items-center gap-1 cursor-pointer"
                                                                            >
                                                                                <span className="size-1 rounded-full bg-amber-500 animate-pulse"></span>
                                                                                ⚠️ Review ({metrics.unresolvedSessions}) →
                                                                            </button>
                                                                        ) : metrics && metrics.validOutstandingMakeups > 0 ? (
                                                                            <span className="block text-[9px] font-medium text-purple-600 dark:text-purple-400 mt-0.5">
                                                                                {metrics.validOutstandingMakeups} makeup available
                                                                            </span>
                                                                        ) : null}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </div>
                                                        {(() => {
                                                            const inPeriod = periodPaymentsMap.get(student.id) || [];
                                                            const latestP = inPeriod[0];
                                                            if (latestP) {
                                                                const isPending = latestP.status === 'pending_approval';
                                                                return (
                                                                    <div className={`p-2.5 rounded-xl border col-span-2 ${
                                                                        isPending
                                                                            ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40'
                                                                            : 'bg-emerald-50/80 dark:bg-emerald-950/20 border-emerald-100 dark:border-emerald-900/30'
                                                                    }`}>
                                                                        <span className={`block text-[10px] font-bold uppercase ${
                                                                            isPending
                                                                                ? 'text-amber-700 dark:text-amber-400'
                                                                                : 'text-emerald-600 dark:text-emerald-400'
                                                                        }`}>
                                                                            {isPending ? `Reported (Pending Review) in ${periodDisplayTitle}` : `Received in ${periodDisplayTitle}`}
                                                                        </span>
                                                                        <span className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5 block">
                                                                            {new Date(latestP.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} — ₹{Number(latestP.amount).toLocaleString('en-IN')} ({latestP.payment_method})
                                                                        </span>
                                                                    </div>
                                                                );
                                                            }
                                                            return null;
                                                        })()}
                                                    </div>
                                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                                            {status === 'good' && (
                                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/40">Active</span>
                                                            )}
                                                            {status === 'pending_verification' && (
                                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200/70 dark:border-blue-900/40">Needs Review</span>
                                                            )}
                                                            {status === 'overdue' && (
                                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/40">Overdue</span>
                                                            )}
                                                            {status === 'due_classes' && (
                                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/70 dark:border-amber-900/40">Fee Due</span>
                                                            )}
                                                            {status === 'setup_required' && (
                                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">Setup Required</span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                            {status !== 'good' && status !== 'setup_required' && status !== 'pending_verification' && (
                                                                <button
                                                                    onClick={() => handleSendReminder(student, status === 'due_classes' ? 'classes_completed' : 'due_date')}
                                                                    aria-label={`Send reminder to ${student.name}`}
                                                                    className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 text-rose-600 dark:text-rose-400"
                                                                >
                                                                    <Send className="size-4" />
                                                                </button>
                                                            )}
                                                            <button
                                                                onClick={() => openHistoryModal(student)}
                                                                aria-label={`View payment history for ${student.name}`}
                                                                className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-900"
                                                            >
                                                                <History className="size-4" />
                                                            </button>
                                                            {status === 'pending_verification' ? (
                                                                <button onClick={() => openPaymentModal(student)} className="min-h-[38px] px-3.5 py-2 text-xs font-bold bg-blue-600 text-white rounded-xl shadow-xs flex items-center gap-1">
                                                                    <Check className="size-3.5" />
                                                                    Review ₹
                                                                </button>
                                                            ) : (
                                                                status !== 'setup_required' && (
                                                                    <button onClick={() => openPaymentModal(student)} className="min-h-[38px] px-3.5 py-2 text-xs font-black bg-[#ecb613] text-slate-950 rounded-xl shadow-xs">
                                                                        Collect ₹
                                                                    </button>
                                                                )
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="p-8 text-center text-slate-400">
                                            <DollarSign className="size-8 text-slate-300 mx-auto mb-2" />
                                            <p className="text-sm font-bold">No students found</p>
                                        </div>
                                    )}
                                </div>

                                {/* Table (Desktop >= lg only, avoiding md-lg overlap with mobile cards) */}
                                <div className="hidden lg:block w-full overflow-x-auto min-h-[350px]">
                                    <table className="w-full text-left border-collapse">
                                        <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 select-none">
                                            <tr className="text-[11px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider">
                                                {tableColumns.map(col => {
                                                    const meta = col.kind === 'builtin' ? BUILTIN_COLUMN_MAP[col.id] : undefined;
                                                    const colSortField = meta?.sortField;
                                                    const isSorted = colSortField && sortField === colSortField;
                                                    return (
                                                        <th
                                                            key={col.id}
                                                            onClick={colSortField ? () => handleHeaderSort(colSortField) : undefined}
                                                            className={`px-4 py-3.5 whitespace-nowrap ${
                                                                col.id === 'student' ? 'min-w-[200px]' : ''
                                                            } ${
                                                                colSortField
                                                                    ? 'cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors'
                                                                    : ''
                                                            }`}
                                                            title={colSortField ? `Click to sort by ${col.label}` : col.label}
                                                        >
                                                            <div className="flex items-center gap-1.5">
                                                                <span className={isSorted ? 'text-[#b45309] dark:text-[#ecb613] font-black' : ''}>
                                                                    {col.label}
                                                                </span>
                                                                {colSortField && (
                                                                    <span className="text-xs">
                                                                        {isSorted ? (sortOrder === 'asc' ? '↑' : '↓') : '↕'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </th>
                                                    );
                                                })}

                                                {/* ACTIONS */}
                                                <th className="px-4 py-3.5 text-right whitespace-nowrap">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {loading && students.length === 0 ? (
                                                Array.from({ length: 6 }).map((_, rowIdx) => (
                                                    <tr key={rowIdx} className="border-b border-b-slate-100 dark:border-b-slate-800 animate-pulse">
                                                        {tableColumns.map(col => (
                                                            <td key={col.id} className="px-4 py-4">
                                                                <div className="h-4 w-24 rounded bg-slate-200/70 dark:bg-slate-800" />
                                                            </td>
                                                        ))}
                                                        <td className="px-4 py-4 text-right">
                                                            <div className="h-7 w-20 rounded-lg bg-slate-200/70 dark:bg-slate-800 ml-auto" />
                                                        </td>
                                                    </tr>
                                                ))
                                            ) : paginatedStudents.length > 0 ? (
                                                paginatedStudents.map(student => {
                                                    const status = getStudentStatus(student);
                                                    const rowUrgencyClass = status === 'overdue' 
                                                        ? 'border-l-4 border-l-rose-500 bg-rose-50/10 hover:bg-rose-50/40 dark:bg-rose-950/10'
                                                        : status === 'due_classes'
                                                        ? 'border-l-4 border-l-amber-500 bg-amber-50/10 hover:bg-amber-50/40 dark:bg-amber-950/10'
                                                        : status === 'pending_verification'
                                                        ? 'border-l-4 border-l-blue-500 bg-blue-50/10 hover:bg-blue-50/40 dark:bg-blue-950/10'
                                                        : status === 'setup_required'
                                                        ? 'border-l-4 border-l-slate-300 dark:border-l-slate-600 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/30'
                                                        : 'border-l-4 border-l-transparent hover:bg-slate-50/50 dark:hover:bg-slate-800/10';

                                                    return (
                                                        <tr key={student.id} className={`transition-colors border-b border-b-slate-100 dark:border-b-slate-800 ${rowUrgencyClass}`}>
                                                            {tableColumns.map(col => {
                                                                if (col.kind === 'custom') {
                                                                    return (
                                                                        <td key={col.id} className="px-4 py-3.5 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                                            {col.defaultValue || <span className="text-slate-400">—</span>}
                                                                        </td>
                                                                    );
                                                                }
                                                                switch (col.id) {
                                                                    case 'student':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 min-w-[200px]">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setProfilePopupStudent(student)}
                                                                                    className="flex items-center gap-3 w-full text-left group cursor-pointer"
                                                                                    title={`View ${student.name}'s profile`}
                                                                                >
                                                                                    <div className="size-9 rounded-full bg-[#ecb613]/10 text-[#ecb613] font-bold flex items-center justify-center overflow-hidden border border-slate-200 dark:border-slate-700 group-hover:border-[#ecb613] transition-colors shrink-0">
                                                                                        {student.profile_pic_url ? (
                                                                                            <img src={student.profile_pic_url} alt="" className="w-full h-full object-cover" />
                                                                                        ) : (
                                                                                            <span className="text-xs font-bold">{student.name.charAt(0)}</span>
                                                                                        )}
                                                                                    </div>
                                                                                    <div className="min-w-0 flex-1">
                                                                                        <p className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-[#b45309] dark:group-hover:text-[#ecb613] group-hover:underline leading-tight truncate transition-colors">
                                                                                            {student.name}
                                                                                        </p>
                                                                                        <p className="text-[11px] font-medium text-slate-400 mt-0.5 truncate" title={student.batch_name === 'Unassigned' ? 'No Batch' : student.batch_name}>
                                                                                            {student.batch_name === 'Unassigned' ? 'No Batch' : student.batch_name}
                                                                                        </p>
                                                                                    </div>
                                                                                </button>
                                                                            </td>
                                                                        );
                                                                    case 'batch':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                                                                {student.batch_name === 'Unassigned' ? <span className="text-slate-400 italic">No Batch</span> : student.batch_name}
                                                                            </td>
                                                                        );
                                                                    case 'email':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                                                                {student.email || <span className="text-slate-400">—</span>}
                                                                            </td>
                                                                        );
                                                                    case 'phone':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                                                                {student.phone || <span className="text-slate-400">—</span>}
                                                                            </td>
                                                                        );
                                                                    case 'join_date':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                                                                {student.join_date ? new Date(student.join_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}
                                                                            </td>
                                                                        );
                                                                    case 'payment_received': {
                                                                        const inPeriod = periodPaymentsMap.get(student.id) || [];
                                                                        const latestP = inPeriod[0];
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs whitespace-nowrap">
                                                                                {latestP ? (
                                                                                    <div>
                                                                                        <p className={`font-bold flex items-center gap-1 leading-tight ${
                                                                                            latestP.status === 'pending_approval'
                                                                                                ? 'text-amber-700 dark:text-amber-400'
                                                                                                : 'text-emerald-700 dark:text-emerald-400'
                                                                                        }`}>
                                                                                            {latestP.status === 'pending_approval' ? (
                                                                                                <Clock className="size-3.5 text-amber-500 shrink-0" />
                                                                                            ) : (
                                                                                                <Check className="size-3.5 text-emerald-500 shrink-0" />
                                                                                            )}
                                                                                            {new Date(latestP.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                                                                        </p>
                                                                                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                                                                            ₹{Number(latestP.amount).toLocaleString('en-IN')} ({latestP.payment_method}){latestP.status === 'pending_approval' ? ' • Pending' : ''}
                                                                                        </p>
                                                                                    </div>
                                                                                ) : (
                                                                                    <span className="text-slate-400 italic text-xs">No payment in period</span>
                                                                                )}
                                                                            </td>
                                                                        );
                                                                    }
                                                                    case 'collected_in_period': {
                                                                        const inPeriod = periodPaymentsMap.get(student.id) || [];
                                                                        const totalCollected = inPeriod.reduce((sum, p) => sum + Number(p.amount || 0), 0);
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-sm font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                                                                ₹{totalCollected.toLocaleString('en-IN')}
                                                                            </td>
                                                                        );
                                                                    }
                                                                    case 'billing_plan':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 whitespace-nowrap">
                                                                                <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                                                                                    student.fees_basis === 'monthly'
                                                                                        ? 'bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                                                                        : 'bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                                                                }`}>
                                                                                    {student.fees_basis === 'monthly' ? 'Monthly' : 'Class Basis'}
                                                                                </span>
                                                                            </td>
                                                                        );
                                                                    case 'prepaid_credits': {
                                                                        const metrics = studentMetricsMap[student.id];
                                                                        const hasDisc = metrics && metrics.basis === 'monthly' && metrics.creditsRemaining > 0 && metrics.unresolvedSessions > 0;
                                                                        const displayCount = metrics !== undefined ? (metrics.creditsRemaining ?? metrics.classesAvailable) : student.fees_classes_paid;
                                                                        const countColor = (hasDisc && metrics?.classesAvailable === 0)
                                                                            ? 'text-amber-600 dark:text-amber-400'
                                                                            : displayCount <= 0
                                                                            ? 'text-rose-600 dark:text-rose-400'
                                                                            : displayCount === 1
                                                                                ? 'text-amber-500'
                                                                                : 'text-slate-800 dark:text-slate-200';

                                                                        let subtitleNode: React.ReactNode = null;
                                                                        if (metrics && metrics.basis === 'monthly') {
                                                                            if (metrics.unresolvedSessions > 0) {
                                                                                subtitleNode = (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            openLedgerModal(student);
                                                                                        }}
                                                                                        className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800/80 px-2 py-0.5 rounded-full flex items-center gap-1 leading-tight transition-all cursor-pointer shadow-2xs"
                                                                                        title={`${metrics.unresolvedSessions} past scheduled session(s) have no attendance record. Click to inspect ledger.`}
                                                                                    >
                                                                                        <span className="size-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                                                                        ⚠️ Review Needed ({metrics.unresolvedSessions})
                                                                                    </button>
                                                                                );
                                                                            } else if (metrics.validOutstandingMakeups > 0) {
                                                                                const makeupLabel = metrics.regularFuture === 0
                                                                                    ? `via ${metrics.validOutstandingMakeups} makeup ${metrics.validOutstandingMakeups > 1 ? 'slots' : 'slot'}`
                                                                                    : `incl. ${metrics.validOutstandingMakeups} makeup ${metrics.validOutstandingMakeups > 1 ? 'slots' : 'slot'}`;
                                                                                subtitleNode = (
                                                                                    <span className="text-[10px] font-medium text-purple-600 dark:text-purple-400 leading-tight flex items-center gap-1">
                                                                                        <span>{makeupLabel}</span>
                                                                                        <span className="text-slate-300 dark:text-slate-700">•</span>
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                openLedgerModal(student);
                                                                                            }}
                                                                                            className="hover:underline text-purple-700 dark:text-purple-300 font-semibold cursor-pointer"
                                                                                        >
                                                                                            View cycle
                                                                                        </button>
                                                                                    </span>
                                                                                );
                                                                            } else if (metrics.regularFuture > 0) {
                                                                                subtitleNode = (
                                                                                    <span className="text-[10px] font-medium text-slate-400 leading-tight flex items-center gap-1">
                                                                                        <span>{metrics.regularFuture} upcoming</span>
                                                                                        <span className="text-slate-300 dark:text-slate-700">•</span>
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                openLedgerModal(student);
                                                                                            }}
                                                                                            className="hover:underline text-slate-500 dark:text-slate-400 font-semibold cursor-pointer"
                                                                                        >
                                                                                            View cycle
                                                                                        </button>
                                                                                    </span>
                                                                                );
                                                                            } else {
                                                                                subtitleNode = (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            openLedgerModal(student);
                                                                                        }}
                                                                                        className="text-[10px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:underline leading-tight cursor-pointer"
                                                                                    >
                                                                                        View cycle
                                                                                    </button>
                                                                                );
                                                                            }
                                                                        }

                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 whitespace-nowrap">
                                                                                <div className="flex flex-col justify-center">
                                                                                    <div className="flex items-center gap-1.5 leading-tight">
                                                                                        <span className={`text-sm font-black ${countColor}`}>
                                                                                            {displayCount}
                                                                                        </span>
                                                                                        <span className="text-xs font-medium text-slate-400">
                                                                                            {hasDisc
                                                                                                ? (displayCount === 1 ? 'credit unresolved' : 'credits unresolved')
                                                                                                : (displayCount === 1 ? 'class left' : 'classes left')}
                                                                                        </span>
                                                                                    </div>
                                                                                    {subtitleNode && (
                                                                                        <div className="mt-1">
                                                                                            {subtitleNode}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            </td>
                                                                        );
                                                                    }
                                                                    case 'next_due_date': {
                                                                        const metrics = studentMetricsMap[student.id];
                                                                        const remCredits = metrics !== undefined ? metrics.creditsRemaining : (student.fees_classes_paid ?? 0);
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                                                                {student.fees_amount <= 0 ? (
                                                                                    <span className="text-slate-400 italic font-medium text-xs">Setup Required</span>
                                                                                ) : remCredits > 0 ? (
                                                                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{remCredits === 1 ? 'After 1 class' : `After ${remCredits} classes`}</span>
                                                                                ) : remCredits === 0 ? (
                                                                                    <span className="text-amber-600 dark:text-amber-400 font-bold">Fee Due</span>
                                                                                ) : (
                                                                                    <span className="text-rose-600 dark:text-rose-400 font-bold">Payment Overdue</span>
                                                                                )}
                                                                            </td>
                                                                        );
                                                                    }
                                                                    case 'collection_day':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                                                                {student.fees_basis === 'monthly'
                                                                                    ? formatDayOfMonth(student.fees_collection_date)
                                                                                    : <span className="text-slate-400">N/A</span>}
                                                                            </td>
                                                                        );
                                                                    case 'standard_amount':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                                                ₹{student.fees_amount.toLocaleString('en-IN')}
                                                                            </td>
                                                                        );
                                                                    case 'status':
                                                                        return (
                                                                            <td key={col.id} className="px-4 py-3.5 whitespace-nowrap">
                                                                                {status === 'setup_required' && (
                                                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                                                                        Setup Required
                                                                                    </span>
                                                                                )}
                                                                                {status === 'good' && (
                                                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                                                                                        <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                                                                                        Good Standing
                                                                                    </span>
                                                                                )}
                                                                                {status === 'due_classes' && (
                                                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                                                                                        <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                                                                                        Fee Due
                                                                                    </span>
                                                                                )}
                                                                                {status === 'overdue' && (
                                                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                                                                                        <span className="w-1.5 h-1.5 bg-rose-500 rounded-full animate-pulse"></span>
                                                                                        Payment Overdue
                                                                                    </span>
                                                                                )}
                                                                                {status === 'pending_verification' && (() => {
                                                                                    const pendingPayment = (paymentsMap[student.id] || []).find(p => p.status === 'pending_approval');
                                                                                    const amountStr = pendingPayment ? ` (₹${pendingPayment.amount.toLocaleString('en-IN')})` : '';
                                                                                    return (
                                                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 animate-pulse">
                                                                                            <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                                                                                            Pending Review{amountStr}
                                                                                        </span>
                                                                                    );
                                                                                })()}
                                                                            </td>
                                                                        );
                                                                    default:
                                                                        return <td key={col.id} className="px-4 py-3.5 text-xs text-slate-400">—</td>;
                                                                }
                                                            })}

                                                            {/* Actions (Single Line Row) */}
                                                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                                                                <div className="flex items-center justify-end gap-1.5">
                                                                    {status !== 'good' && status !== 'setup_required' && status !== 'pending_verification' && (
                                                                        <button
                                                                            onClick={() => handleSendReminder(student, status === 'due_classes' ? 'classes_completed' : 'due_date')}
                                                                            title="Send Reminder Email"
                                                                            className="p-2 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 transition-colors"
                                                                        >
                                                                            <Send className="size-4" />
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        onClick={() => openHistoryModal(student)}
                                                                        title="View Payment History"
                                                                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-700 dark:border-slate-700 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                                                    >
                                                                        <History className="size-4" />
                                                                    </button>
                                                                    {status === 'pending_verification' ? (
                                                                        <button
                                                                            onClick={() => openPaymentModal(student)}
                                                                            title="Review & Confirm Submitted Payment"
                                                                            className="px-3 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-all shadow-xs flex items-center gap-1"
                                                                        >
                                                                            <Check className="size-3.5" />
                                                                            Review ₹
                                                                        </button>
                                                                    ) : (
                                                                        status !== 'setup_required' && (
                                                                            <button
                                                                                onClick={() => openPaymentModal(student)}
                                                                                title="Record Payment"
                                                                                className="px-3 py-1.5 text-xs font-bold bg-[#ecb613] hover:bg-[#d49f0e] text-slate-900 rounded-lg transition-all shadow-xs"
                                                                            >
                                                                                Record ₹
                                                                            </button>
                                                                        )
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            ) : (
                                                <tr>
                                                    <td colSpan={tableColumns.length + 1} className="p-8 text-center text-slate-400">
                                                        <DollarSign className="size-8 text-slate-300 mx-auto mb-2" />
                                                        <p className="text-sm font-bold">No students found</p>
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Pagination Footer */}
                                {totalPages > 1 && (
                                    <div className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-semibold text-slate-500">
                                        <span>Showing {filteredStudents.length > 0 ? (currentPage - 1) * ITEMS_PER_PAGE + 1 : 0} - {Math.min(currentPage * ITEMS_PER_PAGE, filteredStudents.length)} of {filteredStudents.length} Students</span>
                                        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                                            <button
                                                disabled={currentPage === 1}
                                                onClick={() => setCurrentPage(p => p - 1)}
                                                className="px-3.5 py-2 sm:py-1.5 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
                                            >
                                                Previous
                                            </button>
                                            <span className="text-[11px] font-bold text-slate-400">
                                                Page {currentPage} / {totalPages}
                                            </span>
                                            <button
                                                disabled={currentPage === totalPages}
                                                onClick={() => setCurrentPage(p => p + 1)}
                                                className="px-3.5 py-2 sm:py-1.5 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
                                            >
                                                Next
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Monthly Earnings Bar Chart Section */}
                            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                                {/* Header & Timeframe Filter */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-5 sm:mb-6">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="size-9 sm:size-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[#b45309] dark:text-[#ecb613] flex items-center justify-center shrink-0">
                                            <TrendingUp className="size-4 sm:size-5" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">Monthly Earnings Overview</h3>
                                                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400">
                                                    Revenue Bar Chart
                                                </span>
                                            </div>
                                            <p className="text-[11px] sm:text-xs text-slate-400 font-medium">Tap any month bar to filter the table above</p>
                                        </div>
                                    </div>

                                    {/* Timeframe Selector */}
                                    <div className="grid grid-cols-3 sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 w-full sm:w-auto">
                                        {(['6m', '12m', 'all'] as const).map(tf => {
                                            const labels = { '6m': 'Last 6 Months', '12m': 'Last 12 Months', 'all': 'All Months' };
                                            const shortLabels = { '6m': '6M', '12m': '12M', 'all': 'All' };
                                            const isActive = chartTimeframe === tf;
                                            return (
                                                <button
                                                    key={tf}
                                                    type="button"
                                                    onClick={() => setChartTimeframe(tf)}
                                                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer text-center ${
                                                        isActive 
                                                            ? 'bg-white dark:bg-slate-900 text-[#b45309] dark:text-[#ecb613] shadow-xs' 
                                                            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                                                    }`}
                                                >
                                                    <span className="sm:hidden">{shortLabels[tf]}</span>
                                                    <span className="hidden sm:inline">{labels[tf]}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Key Highlights Metric Bar */}
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800/80 mb-5 sm:mb-6">
                                    <div className="text-left min-w-0">
                                        <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider truncate">Total Earned ({chartTimeframe === '6m' ? '6M' : chartTimeframe === '12m' ? '12M' : 'All'})</p>
                                        <p className="text-base sm:text-xl font-black text-slate-900 dark:text-white mt-0.5 truncate">₹{monthlyEarningsData.totalEarnings.toLocaleString('en-IN')}</p>
                                    </div>
                                    <div className="text-left border-l border-slate-200 dark:border-slate-800 pl-3 sm:pl-4 min-w-0">
                                        <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider truncate">Monthly Avg</p>
                                        <p className="text-base sm:text-xl font-black text-amber-600 dark:text-[#ecb613] mt-0.5 truncate">₹{monthlyEarningsData.avgMonthly.toLocaleString('en-IN')} <span className="text-[10px] sm:text-xs font-bold text-slate-400">/ mo</span></p>
                                    </div>
                                    <div className="text-left col-span-2 sm:col-span-1 border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 pt-2.5 sm:pt-0 sm:pl-4 min-w-0">
                                        <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Peak Collection Month</p>
                                        <p className="text-base sm:text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-baseline gap-2 sm:block">
                                            <span>{monthlyEarningsData.peakMonth.amount > 0 ? `₹${monthlyEarningsData.peakMonth.amount.toLocaleString('en-IN')}` : '₹0'}</span>
                                            {monthlyEarningsData.peakMonth.label !== 'N/A' && (
                                                <span className="text-xs font-bold text-slate-400 sm:block truncate">{monthlyEarningsData.peakMonth.label}</span>
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {/* Bar Chart Container (horizontally scrollable on mobile when > 6 months) */}
                                <div className="space-y-2">
                                    <div className="overflow-x-auto scrollbar-none -mx-1 px-1">
                                        <div className={`h-52 sm:h-56 w-full pt-6 pb-2 pr-10 flex items-end justify-between gap-2 sm:gap-4 relative border-b border-slate-200 dark:border-slate-800 ${monthlyEarningsData.items.length > 6 ? 'min-w-[560px]' : ''}`}>
                                        {/* Horizontal Grid lines */}
                                        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-6">
                                            {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                                                <div key={ratio} className="border-b border-slate-100 dark:border-slate-800/60 w-full flex items-center justify-end pr-1">
                                                    <span className="text-[9px] font-mono font-semibold text-slate-350 dark:text-slate-600">
                                                        ₹{Math.round((monthlyEarningsData.maxAmount * ratio) / 1000)}k
                                                    </span>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Chart Bars */}
                                        {monthlyEarningsData.items.map((item) => {
                                            const heightPercent = monthlyEarningsData.maxAmount > 0 
                                                ? Math.max(4, Math.round((item.total / monthlyEarningsData.maxAmount) * 100)) 
                                                : 4;
                                            
                                            const isCurrentSelected = selectedMonthValue === item.ym;
                                            const isCurrentCalendarMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}` === item.ym;

                                            return (
                                                <div
                                                    key={item.ym}
                                                    onClick={() => {
                                                        setSelectedMonthValue(item.ym);
                                                        setPeriodPaymentFilter('received_only');
                                                    }}
                                                    className="relative flex-1 flex flex-col items-center h-full justify-end group cursor-pointer z-10"
                                                >
                                                    {/* Floating Hover Tooltip */}
                                                    <div className="opacity-0 group-hover:opacity-100 transition-all duration-200 pointer-events-none absolute -top-14 left-1/2 -translate-x-1/2 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-left px-3 py-2 rounded-xl shadow-xl z-30 whitespace-nowrap border border-slate-700 dark:border-slate-200">
                                                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400 dark:text-amber-600">{item.fullLabel}</p>
                                                        <p className="text-xs font-black mt-0.5">₹{item.total.toLocaleString('en-IN')}</p>
                                                        <p className="text-[9px] font-semibold opacity-80">{item.count} payment{item.count !== 1 ? 's' : ''} • Click to filter table</p>
                                                    </div>

                                                    {/* Amount label on top of bar */}
                                                    <span className={`text-[10px] font-extrabold mb-1 font-mono transition-colors ${
                                                        isCurrentSelected 
                                                            ? 'text-[#b45309] dark:text-[#ecb613]' 
                                                            : item.total > 0 
                                                            ? 'text-slate-700 dark:text-slate-300' 
                                                            : 'text-slate-300 dark:text-slate-600'
                                                    }`}>
                                                        {item.total >= 1000 ? `₹${(item.total / 1000).toFixed(item.total % 1000 === 0 ? 0 : 1)}k` : `₹${item.total}`}
                                                    </span>

                                                    {/* Bar Visual Element */}
                                                    <div className="w-full max-w-[48px] px-1 flex items-end h-full">
                                                        <div
                                                            style={{ height: `${heightPercent}%` }}
                                                            className={`w-full rounded-t-lg transition-all duration-300 relative ${
                                                                isCurrentSelected
                                                                    ? 'bg-gradient-to-t from-amber-600 to-[#ecb613] shadow-md shadow-amber-500/30 ring-2 ring-[#ecb613] ring-offset-1 dark:ring-offset-slate-900 scale-[1.03]'
                                                                    : item.total > 0
                                                                    ? 'bg-gradient-to-t from-amber-500/80 to-[#ecb613]/80 group-hover:from-amber-600 group-hover:to-[#ecb613] shadow-xs'
                                                                    : 'bg-slate-200 dark:bg-slate-800 group-hover:bg-slate-300 dark:group-hover:bg-slate-700'
                                                            }`}
                                                        >
                                                            {isCurrentCalendarMonth && (
                                                                <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-xs" title="Current Month" />
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Month label below bar */}
                                                    <span className={`text-xs font-black mt-2 transition-colors font-mono ${
                                                        isCurrentSelected 
                                                            ? 'text-[#b45309] dark:text-[#ecb613]' 
                                                            : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
                                                    }`}>
                                                        {item.label}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                        </div>
                                    </div>

                                    {/* Footer Info / Selection Hint */}
                                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 pt-1">
                                        <div className="flex items-center gap-2">
                                            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#ecb613]" />
                                            <span>Monthly Revenue</span>
                                            <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 ml-2" />
                                            <span>Current Calendar Month</span>
                                        </div>
                                        <span className="hidden sm:inline italic">Click any month bar to filter student fees table above</span>
                                    </div>
                                </div>
                            </div>

                        </div>
                    </div>
                </main>
            </div>

            {/* ─── Record Payment Modal ───────────────────────────────────────────── */}
            {showPaymentModal && selectedStudent && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[calc(100dvh-2rem)]">
                        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/10 shrink-0">
                            <div>
                                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                                    {pendingPaymentToReconcile ? 'Review & Confirm Payment' : 'Record Fee Payment'}
                                </h3>
                                <p className="text-xs text-slate-400 mt-1">
                                    {pendingPaymentToReconcile
                                        ? `Reviewing payment reported by ${selectedStudent.name}`
                                        : `Collecting fees in advance for ${selectedStudent.name}`}
                                </p>
                            </div>
                            <button 
                                onClick={() => { setShowPaymentModal(false); setPendingPaymentToReconcile(null); }} 
                                className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                aria-label="Close modal"
                            >
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>

                        <form onSubmit={handleRecordPayment} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
                            {pendingPaymentToReconcile && (() => {
                                const pendingDateMs = new Date(pendingPaymentToReconcile.payment_date).getTime();
                                const recentApproved = (paymentsMap[selectedStudent.id] || []).find(p => {
                                    if (p.id === pendingPaymentToReconcile.id) return false;
                                    if (p.status === 'pending_approval' || p.status === 'rejected') return false;
                                    const diffDays = Math.abs(new Date(p.payment_date).getTime() - pendingDateMs) / (1000 * 60 * 60 * 24);
                                    return diffDays <= 14;
                                });
                                return (
                                    <div className="space-y-2.5">
                                        <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                                            <AlertCircle className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                                            <div>
                                                <p className="font-bold">Student Payment Awaiting Review</p>
                                                <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                                                    {selectedStudent.name} reported a payment of ₹{Number(pendingPaymentToReconcile.amount).toLocaleString('en-IN')} on {new Date(pendingPaymentToReconcile.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} ({pendingPaymentToReconcile.payment_method}).
                                                    Confirming will approve this payment, add classes, and clear &quot;Pending Review&quot;.
                                                </p>
                                            </div>
                                        </div>
                                        {recentApproved && (
                                            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                                                <AlertCircle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                                <div>
                                                    <p className="font-bold">Possible Duplicate Payment Detected</p>
                                                    <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                                                        An approved payment of <strong>₹{Number(recentApproved.amount).toLocaleString('en-IN')}</strong> ({recentApproved.classes_added || 0} classes) was already recorded on{' '}
                                                        <strong>{new Date(recentApproved.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</strong>.
                                                        If this submission is for that same payment, click <strong>&quot;Already Recorded (Dismiss)&quot;</strong> below so extra classes are NOT added twice.
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div className="space-y-1.5">
                                    <label htmlFor="record-payment-amount" className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Amount Paid (₹)</label>
                                    <input
                                        id="record-payment-amount"
                                        required
                                        type="number"
                                        value={paymentAmount}
                                        onChange={e => setPaymentAmount(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 min-h-[44px] text-sm focus:ring-2 focus:ring-[#ecb613]/25 outline-none font-bold"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label htmlFor="record-payment-classes" className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Classes Added</label>
                                    <input
                                        id="record-payment-classes"
                                        required
                                        type="number"
                                        value={classesAdded}
                                        onChange={e => setClassesAdded(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 min-h-[44px] text-sm focus:ring-2 focus:ring-[#ecb613]/25 outline-none font-bold"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div className="space-y-1.5">
                                    <label htmlFor="record-payment-method" className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Payment Method</label>
                                    <select
                                        id="record-payment-method"
                                        value={paymentMethod}
                                        onChange={e => setPaymentMethod(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl pl-3 pr-10 py-2.5 min-h-[44px] text-sm focus:ring-2 focus:ring-[#ecb613]/25 outline-none font-bold cursor-pointer"
                                    >
                                        <option value="UPI">UPI / GPay / PhonePe</option>
                                        <option value="Cash">Cash</option>
                                        <option value="Card">Credit/Debit Card</option>
                                        <option value="Bank Transfer">Bank Transfer</option>
                                    </select>
                                </div>
                                <div className="space-y-1.5">
                                    <label htmlFor="record-payment-date" className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Payment Date</label>
                                    <input
                                        id="record-payment-date"
                                        required
                                        type="date"
                                        value={paymentDate}
                                        onChange={e => handlePaymentDateChange(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 min-h-[44px] text-sm focus:ring-2 focus:ring-[#ecb613]/25 outline-none"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="record-payment-notes" className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Notes / Memo</label>
                                <textarea
                                    id="record-payment-notes"
                                    value={paymentNotes}
                                    onChange={e => setPaymentNotes(e.target.value)}
                                    placeholder="Enter receipt number, months covered, or extra context..."
                                    rows={2}
                                    className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-[#ecb613]/25 outline-none resize-none"
                                />
                            </div>

                            <div className="pt-4 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                                {pendingPaymentToReconcile && (
                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const pendingDateMs = new Date(pendingPaymentToReconcile.payment_date).getTime();
                                                const recentApproved = (paymentsMap[selectedStudent.id] || []).find(p => {
                                                    if (p.id === pendingPaymentToReconcile.id) return false;
                                                    if (p.status === 'pending_approval' || p.status === 'rejected') return false;
                                                    const diffDays = Math.abs(new Date(p.payment_date).getTime() - pendingDateMs) / (1000 * 60 * 60 * 24);
                                                    return diffDays <= 14;
                                                });
                                                if (window.confirm(`Dismiss this duplicate submission of ₹${pendingPaymentToReconcile.amount} without adding extra classes? The student will be notified that their payment is already recorded.`)) {
                                                    await handleRejectPayment(pendingPaymentToReconcile.id, {
                                                        isDuplicate: true,
                                                        existingDate: recentApproved?.payment_date
                                                    });
                                                    setShowPaymentModal(false);
                                                    setPendingPaymentToReconcile(null);
                                                }
                                            }}
                                            className="flex-1 px-3 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-950/50 rounded-xl transition-colors border border-amber-300 dark:border-amber-800 min-h-[44px] flex items-center justify-center"
                                        >
                                            Already Recorded (Dismiss)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                if (window.confirm(`Reject this submitted payment of ₹${pendingPaymentToReconcile.amount} as NOT received?`)) {
                                                    await handleRejectPayment(pendingPaymentToReconcile.id, { isDuplicate: false });
                                                    setShowPaymentModal(false);
                                                    setPendingPaymentToReconcile(null);
                                                }
                                            }}
                                            className="px-3 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors border border-rose-200 dark:border-rose-800 min-h-[44px] flex items-center justify-center"
                                        >
                                            Not Received (Reject)
                                        </button>
                                    </div>
                                )}
                                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => { setShowPaymentModal(false); setPendingPaymentToReconcile(null); }}
                                        className="px-4 py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-800 transition-colors min-h-[44px] flex items-center justify-center"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={recordingPayment}
                                        className={`px-6 py-2.5 text-sm font-black text-white rounded-xl shadow-md flex items-center justify-center gap-2 min-h-[44px] ${
                                            pendingPaymentToReconcile
                                                ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'
                                                : 'bg-[#ecb613] hover:bg-[#ecb613]/90 shadow-[#ecb613]/20'
                                        }`}
                                    >
                                        {recordingPayment ? (
                                            <><Loader2 className="size-4 animate-spin" /> {pendingPaymentToReconcile ? 'Approving...' : 'Recording...'}</>
                                        ) : (
                                            <><Check size={16} /> {pendingPaymentToReconcile ? 'Approve & Add Classes' : 'Record Payment'}</>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ─── Payment History & Logs Modal ─────────────────────────────────────── */}
            {showHistoryModal && selectedStudent && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[85vh]">
                        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
                            <div>
                                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">Fees History: {selectedStudent.name}</h3>
                                <p className="text-xs text-slate-400 mt-1">Payment logs, billing plan updates, and alert logs</p>
                            </div>
                            <button 
                                onClick={() => setShowHistoryModal(false)} 
                                className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                aria-label="Close modal"
                            >
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
                            
                            {/* Summary widget */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 p-3 sm:p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800">
                                <div>
                                    <p className="text-[9px] font-black uppercase text-slate-400">Joining Date</p>
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-350 mt-1">
                                        {new Date(selectedStudent.join_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[9px] font-black uppercase text-slate-400">Standard Amount</p>
                                    <p className="text-xs font-bold text-slate-850 dark:text-slate-200 mt-1">₹{selectedStudent.fees_amount.toLocaleString('en-IN')}</p>
                                </div>
                                <div>
                                    <p className="text-[9px] font-black uppercase text-slate-400">Class Balance</p>
                                    {(() => {
                                        const sm = studentMetricsMap[selectedStudent.id];
                                        if (sm && sm.basis === 'monthly') {
                                            const hasDisc = sm.creditsRemaining > 0 && sm.classesAvailable === 0 && sm.unresolvedSessions > 0;
                                            return (
                                                <div className="mt-1">
                                                    <p className={`text-xs font-black ${hasDisc ? 'text-amber-600 dark:text-amber-400' : 'text-[#ecb613]'}`}>
                                                        {hasDisc ? `${sm.creditsRemaining} credit unresolved` : `${sm.classesAvailable} classes`}
                                                    </p>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setShowHistoryModal(false);
                                                            openLedgerModal(selectedStudent);
                                                        }}
                                                        className="text-[10px] font-bold text-amber-600 hover:text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 mt-0.5 cursor-pointer"
                                                    >
                                                        {sm.unresolvedSessions > 0 ? `⚠️ Review Needed (${sm.unresolvedSessions}) →` : 'View Cycle Ledger →'}
                                                    </button>
                                                </div>
                                            );
                                        }
                                        return (
                                            <p className="text-xs font-black text-[#ecb613] mt-1">
                                                {selectedStudent.fees_classes_paid} classes
                                            </p>
                                        );
                                    })()}
                                </div>
                            </div>

                            {historyLoading ? (
                                <div className="py-12 flex flex-col items-center justify-center text-slate-400">
                                    <Loader2 className="w-8 h-8 animate-spin text-[#ecb613] mb-2" />
                                    <p className="text-xs font-semibold uppercase tracking-wider">Syncing Ledger...</p>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    {/* Payments Section */}
                                    <div>
                                         <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
                                             <DollarSign className="size-4 text-emerald-600" />
                                             Recorded Payments ({studentPayments.length})
                                         </h4>
                                         
                                         <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                                            {studentPayments.length > 0 ? (
                                                studentPayments.map(pay => (
                                                    <div key={pay.id} className={`p-3 border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-all ${
                                                        pay.status === 'pending_approval' ? 'bg-blue-50/50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800' : 
                                                        pay.status === 'rejected' ? 'bg-rose-50/50 dark:bg-rose-900/10 border-rose-200 dark:border-rose-800' :
                                                        'bg-white dark:bg-slate-850 border-slate-100 dark:border-slate-800/80 hover:border-[#ecb613]/30'
                                                    }`}>
                                                        <div>
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-black text-slate-900 dark:text-white">₹{pay.amount}</span>
                                                                <span className="bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase">{pay.payment_method}</span>
                                                                {pay.status === 'pending_approval' && (
                                                                    <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase animate-pulse">Needs Review</span>
                                                                )}
                                                                {pay.status === 'rejected' && (
                                                                    <span className="bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase">Rejected</span>
                                                                )}
                                                            </div>
                                                            <p className="text-[10px] text-slate-450 mt-1">
                                                                {pay.notes ? `"${pay.notes}"` : 'No notes added'}
                                                            </p>
                                                        </div>
                                                        <div className="text-right flex flex-col items-end justify-center">
                                                            {pay.status === 'pending_approval' ? (
                                                                <div className="flex items-center gap-2 mt-1">
                                                                    <button 
                                                                        onClick={() => handleRejectPayment(pay.id)}
                                                                        className="px-2 py-1 bg-white border border-slate-200 text-slate-600 rounded text-[10px] font-bold hover:bg-slate-50 transition-colors"
                                                                    >
                                                                        Reject
                                                                    </button>
                                                                    <button 
                                                                        onClick={() => handleApprovePayment(pay.id, selectedStudent.id, pay.amount, selectedStudent.fees_basis)}
                                                                        className="px-2 py-1 bg-blue-600 text-white rounded text-[10px] font-bold hover:bg-blue-700 transition-colors"
                                                                    >
                                                                        Approve
                                                                    </button>
                                                                    <button
                                                                        disabled={isDeletingPayment === pay.id}
                                                                        onClick={() => handleDeletePayment(pay)}
                                                                        title="Remove/Delete this fee payment record"
                                                                        className="p-1 px-2 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 transition-colors flex items-center gap-1 text-[10px] font-bold"
                                                                    >
                                                                        {isDeletingPayment === pay.id ? (
                                                                            <Loader2 className="size-3 animate-spin text-rose-600" />
                                                                        ) : (
                                                                            <Trash2 className="size-3" />
                                                                        )}
                                                                        <span>Remove</span>
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <div className="flex items-center gap-3">
                                                                    <div className="text-right">
                                                                        {pay.status !== 'rejected' && (
                                                                            <p className="font-bold text-slate-700 dark:text-slate-300">+{pay.classes_added} classes</p>
                                                                        )}
                                                                        <p className="text-[9px] text-slate-400 mt-0.5">
                                                                            Paid on {new Date(pay.payment_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                                                        </p>
                                                                    </div>
                                                                    <button
                                                                        disabled={isDeletingPayment === pay.id}
                                                                        onClick={() => handleDeletePayment(pay)}
                                                                        title="Remove/Delete this fee payment record"
                                                                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 transition-colors flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                                                                    >
                                                                        {isDeletingPayment === pay.id ? (
                                                                            <Loader2 className="size-3.5 animate-spin text-rose-600" />
                                                                        ) : (
                                                                            <Trash2 className="size-3.5" />
                                                                        )}
                                                                        <span>Remove</span>
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))
                                            ) : (
                                                <p className="text-center py-6 text-xs text-slate-400 italic">No payments recorded for this student.</p>
                                            )}
                                        </div>
                                    </div>

                                    {/* Notifications Section */}
                                    <div>
                                        <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
                                            <Mail className="size-4 text-[#ecb613]" />
                                            Alert & Reminder Logs ({studentNotifications.length})
                                        </h4>

                                        <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                                            {studentNotifications.length > 0 ? (
                                                studentNotifications.map(notif => (
                                                    <div key={notif.id} className="p-2.5 bg-slate-50/50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800/50 rounded-xl flex items-center justify-between text-xs">
                                                        <div className="flex items-center gap-2.5">
                                                            <span className="material-symbols-outlined text-slate-400 text-lg">
                                                                {notif.notification_type === 'classes_completed' ? 'warning' : 'event_note'}
                                                            </span>
                                                            <div>
                                                                <p className="font-bold text-slate-800 dark:text-slate-205">
                                                                    {notif.notification_type === 'classes_completed' 
                                                                        ? 'Class Limit Reached Alert' 
                                                                        : 'Due Date Billing Reminder'
                                                                    }
                                                                </p>
                                                                <p className="text-[9px] text-slate-450 mt-0.5">Sent via {notif.channel}</p>
                                                            </div>
                                                        </div>
                                                        <div className="text-right">
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-green-50 dark:bg-green-950/20 text-green-700 dark:text-green-400 border border-green-100 dark:border-green-900/30 uppercase">Sent</span>
                                                            <p className="text-[9px] text-slate-400 mt-1">
                                                                {new Date(notif.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                            </p>
                                                        </div>
                                                    </div>
                                                ))
                                            ) : (
                                                <p className="text-center py-6 text-xs text-slate-400 italic">No reminder alerts logged yet.</p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/10 flex items-center justify-end border-t border-slate-100 dark:border-slate-800 flex-shrink-0">
                            <button
                                type="button"
                                onClick={() => setShowHistoryModal(false)}
                                className="px-5 py-2 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                            >
                                Close Ledger
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Fee Cycle Ledger Diagnostic Modal */}
            <FeeCycleLedgerModal
                isOpen={showLedgerModal}
                onClose={() => setShowLedgerModal(false)}
                report={ledgerReport}
                studentName={selectedLedgerStudent?.name || ''}
                studentBatch={selectedLedgerStudent?.batch_name}
                studentAvatar={selectedLedgerStudent?.profile_pic_url}
                studentId={selectedLedgerStudent?.id || ''}
                loading={ledgerLoading}
                onRefresh={() => {
                    if (selectedLedgerStudent) {
                        openLedgerModal(selectedLedgerStudent);
                    }
                }}
                onViewAttendanceHistory={() => {
                    if (selectedLedgerStudent) {
                        setFullAttendanceStudent({
                            id: selectedLedgerStudent.id,
                            name: selectedLedgerStudent.name,
                            avatar: selectedLedgerStudent.profile_pic_url
                        });
                        setShowFullAttendanceModal(true);
                    }
                }}
            />

            {/* Student Full Attendance Timeline Modal */}
            <StudentAttendanceModal
                isOpen={showFullAttendanceModal}
                onClose={() => setShowFullAttendanceModal(false)}
                studentId={fullAttendanceStudent?.id || null}
                initialStudentName={fullAttendanceStudent?.name}
                initialProfilePicUrl={fullAttendanceStudent?.avatar}
            />

            {/* Historical Balance Reconciliation Review Modal (Phase 2B.2A) */}
            <HistoricalReconciliationReviewModal
                isOpen={showReconciliationModal}
                onClose={() => setShowReconciliationModal(false)}
            />

            {/* Quick Student Profile Popup Modal */}
            <StudentProfilePopupModal
                isOpen={Boolean(profilePopupStudent)}
                onClose={() => setProfilePopupStudent(null)}
                student={profilePopupStudent ? {
                    ...profilePopupStudent,
                    effective_credits: studentMetricsMap[profilePopupStudent.id]?.creditsRemaining ?? profilePopupStudent.fees_classes_paid
                } : null}
                onOpenLedger={profilePopupStudent ? () => openLedgerModal(profilePopupStudent) : undefined}
                onOpenPaymentHistory={profilePopupStudent ? () => openHistoryModal(profilePopupStudent) : undefined}
            />

            {/* Customizable Fees Columns Modal */}
            <FeesColumnManagerModal
                isOpen={showColumnManager}
                onClose={() => setShowColumnManager(false)}
                columns={tableColumns}
                onChangeColumns={handleColumnsChange}
            />
        </div>
    );
}
