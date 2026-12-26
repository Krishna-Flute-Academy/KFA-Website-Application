'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../../lib/supabase-auth';
import { sortClassroomsChronologically } from '../../lib/classroom-sort';
import { supabase } from '../../lib/supabase';
import { 
    Loader2, Plus, Users, Clock, ArrowRight, Lightbulb, Video, 
    LayoutDashboard, ClipboardList, Calendar, Trash2, Edit, 
    CheckCircle, AlertCircle, ChevronLeft, ChevronRight, X,
    MessageSquare, StickyNote, Wallet, Sparkles, Coins, Search,
    ExternalLink, Edit3, CheckCircle2, XCircle
} from 'lucide-react';
import TeacherSidebar from '../TeacherSidebar';
import TeacherHeader from '../TeacherHeader';
import Link from 'next/link';
import { useToast } from '../../lib/ToastContext';
import { getStudentFeeStatus } from '../../lib/fee-utils';
import { parseDayAndStartFromClassroom } from '../../lib/classroomSort';
import { fetchAcademyTeachers } from '../../lib/teachers';
import { 
    createSpecialSession, 
    updateSpecialSession, 
    cancelSpecialSession, 
    completeSpecialSession, 
    getDefaultCreditTreatment, 
    getSpecialSessionPurposeLabel,
    SpecialSessionPurpose, 
    SpecialSessionCreditTreatment, 
    SpecialSessionLifecycleStatus 
} from '../../lib/special-sessions';
import { fetchEffectiveClassroomParticipants } from '../../lib/classroom-participants';
import { isStudentOperationallyActive, isStudentEnrolledOnDate } from '../../lib/student-lifecycle';

// Import subcomponents
import StatsSummary from './StatsSummary';
import SubmissionsWidget from './SubmissionsWidget';
import AnnouncementsWidget from './AnnouncementsWidget';
import CalendarWidget from './CalendarWidget';
import PersonalNotebookWidget from './PersonalNotebookWidget';
import MessagesWidget from './MessagesWidget';
import ClassesListWidget from './ClassesListWidget';
import PriorityTasksWidget from './PriorityTasksWidget';
import ClassTimingsTableWidget from './ClassTimingsTableWidget';

// --- Types ---
interface Submission {
    id: string;
    student_name: string;
    student_profile_pic_url?: string;
    task_title: string;
    status: string;
    submitted_at: string;
}

interface UpcomingClass {
    id: string;
    classroom_id: string;
    session_date: string;
    start_time: string;
    end_time: string;
    classroom_name: string;
    students_joined: number;
}

interface BatchSchedule {
    id: string;
    classroom_id: string;
    classroom_name: string;
    classroom_description?: string;
    day_of_week: number;
    start_time: string;
    end_time: string;
}

interface TemporaryClass {
    id: string;
    classroom_id: string | null;
    classroom_name: string;
    classroom_description?: string;
    title: string;
    class_date: string;
    start_time: string;
    end_time: string;
    purpose?: SpecialSessionPurpose;
    lifecycle_status?: SpecialSessionLifecycleStatus;
    credit_treatment?: SpecialSessionCreditTreatment;
}

interface CalendarEvent {
    id: string;
    type: 'recurring' | 'temporary';
    name: string;
    time: string;
    date: string;
    classroom_id: string | null;
    purpose?: SpecialSessionPurpose;
    lifecycle_status?: SpecialSessionLifecycleStatus;
    credit_treatment?: SpecialSessionCreditTreatment;
}

interface PanelStudent {
    id: string;
    name: string;
    profile_pic_url?: string;
}

interface PersonalNote {
    id: string;
    title: string;
    content: string;
    color: string;
    classroom_id: string;
    classroom_name?: string;
    created_at: string;
}

interface Inquiry {
    id: string;
    name: string;
    email: string;
    phone: string;
    message: string;
    course?: string;
    created_at: string;
}

// --- Helper Functions ---
function getLocalDateString(d: Date) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatTime12hr(time24: string) {
    if (!time24) return '';
    const [h, m] = time24.split(':');
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${m} ${ampm}`;
}

const generateTimeOptions = () => {
    const options = [];
    for (let h = 6; h <= 22; h++) {
        for (let m = 0; m < 60; m += 15) {
            const hStr = h.toString().padStart(2, '0');
            const mStr = m.toString().padStart(2, '0');
            const value = `${hStr}:${mStr}`;
            options.push({ value, label: formatTime12hr(value) });
        }
    }
};
const TIME_OPTIONS = generateTimeOptions();

function addOneHour(timeStr: string): string {
    if (!timeStr) return '';
    const parts = timeStr.split(':');
    if (parts.length < 2) return '';
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return '';
    const newHour = (h + 1) % 24;
    return `${String(newHour).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * TeacherDashboardContainer is the master container for the teacher overview.
 * Manages database fetching, calendar calculations, notes saving, and modal displays.
 */
export default function TeacherDashboardContainer() {
    const router = useRouter();
    const { showToast } = useToast();
    const [loading, setLoading] = useState(true);

    const handleLogout = async () => {
        await supabaseAuth.auth.signOut();
        router.push('/');
    };
    const [teacherProfile, setTeacherProfile] = useState<{ id: string; name: string; email: string; phone?: string | null; role?: string; profile_pic_url?: string | null } | null>(null);
    
    // Core metrics
    const [stats, setStats] = useState({ 
        totalStudents: 0, 
        liveStudents: 0, 
        activeClassrooms: 0, 
        permanentClassrooms: 0, 
        temporaryClassroomsNotDone: 0, 
        pendingSubmissions: 0 
    });
    const [feesStats, setFeesStats] = useState({ collectedThisMonth: 0, dueStudentsCount: 0 });
    const [recentSubmissions, setRecentSubmissions] = useState<Submission[]>([]);
    
    // Calendar & scheduling
    const [calendarDate, setCalendarDate] = useState(new Date());
    const [classroomSchedules, setClassroomSchedules] = useState<BatchSchedule[]>([]);
    const [temporaryClasses, setTemporaryClasses] = useState<TemporaryClass[]>([]);
    const [upcomingClasses, setUpcomingClasses] = useState<UpcomingClass[]>([]);
    const [forgottenClasses, setForgottenClasses] = useState<any[]>([]);
    const [classrooms, setClassrooms] = useState<any[]>([]);

    // Timings roster state
    const [classroomStudents, setClassroomStudents] = useState<Record<string, string[]>>({});
    const [classroomStudentDetails, setClassroomStudentDetails] = useState<Record<string, { id: string; name: string }[]>>({});
    const [tempClassOverrides, setTempClassOverrides] = useState<Record<string, { override_date: string, student_name: string, student_id?: string, missed_session_date?: string | null, booking_status?: string | null, created_at?: string | null }[]>>({});
    const [rescheduledOutByDateMap, setRescheduledOutByDateMap] = useState<Record<string, { student_id: string; target_classroom_id: string; override_date: string; created_at?: string | null }[]>>({});
    const [excusedByDateMap, setExcusedByDateMap] = useState<Record<string, string[]>>({});
    const [weekHolidays, setWeekHolidays] = useState<any[]>([]);

    // Side panel (calendar click details)
    const [sidePanelOpen, setSidePanelOpen] = useState(false);
    const [selectedDateStr, setSelectedDateStr] = useState('');
    const [selectedDateEvents, setSelectedDateEvents] = useState<CalendarEvent[]>([]);
    const [panelClassStudents, setPanelClassStudents] = useState<Record<string, PanelStudent[]>>({});

    // Notes
    const [notes, setNotes] = useState<PersonalNote[]>([]);
    const [notesLoading, setNotesLoading] = useState(true);
    const [showNoteModal, setShowNoteModal] = useState(false);
    const [noteForm, setNoteForm] = useState({ id: '', title: '', content: '', color: 'yellow', classroom_id: '' });
    const [isSavingNote, setIsSavingNote] = useState(false);

    // Inquiries
    const [inquiries, setInquiries] = useState<Inquiry[]>([]);
    const [inquiriesLoading, setInquiriesLoading] = useState(true);

    // Special Session scheduler modal (creation)
    const [showTempModal, setShowTempModal] = useState(false);
    const [tempModalDate, setTempModalDate] = useState('');
    const [allStudents, setAllStudents] = useState<{ id: string; name: string }[]>([]);
    const [tempSelectedStudents, setTempSelectedStudents] = useState<string[]>([]);
    const [tempStudentMissedDates, setTempStudentMissedDates] = useState<Record<string, string>>({});
    const [tempForm, setTempForm] = useState<{
        title: string;
        start_time: string;
        end_time: string;
        classroom_id: string;
        teacher_id: string;
        delivery_format: 'offline' | 'online';
        purpose: SpecialSessionPurpose;
        credit_treatment: SpecialSessionCreditTreatment;
    }>({ 
        title: '', 
        start_time: '10:00', 
        end_time: '11:00', 
        classroom_id: '', 
        teacher_id: '', 
        delivery_format: 'offline',
        purpose: 'makeup',
        credit_treatment: 'makeup'
    });
    const [studentSearchQuery, setStudentSearchQuery] = useState('');

    // Special Session edit modal
    const [showEditTempModal, setShowEditTempModal] = useState(false);
    const [editingSpecialSession, setEditingSpecialSession] = useState<{
        classroomId: string;
        name: string;
        teacherId: string;
        classDate: string;
        startTime: string;
        endTime: string;
        deliveryFormat: 'offline' | 'online';
        purpose: SpecialSessionPurpose;
        creditTreatment: SpecialSessionCreditTreatment;
        lifecycleStatus: SpecialSessionLifecycleStatus;
        selectedStudents: string[];
        studentMissedDates: Record<string, string>;
    } | null>(null);
    const [editStudentSearchQuery, setEditStudentSearchQuery] = useState('');
    const [actionLoading, setActionLoading] = useState(false);
    
    // Admin features
    const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);

    // Admin Priority Tasks details
    const [unassignedStudents, setUnassignedStudents] = useState<{ id: string; name: string }[]>([]);
    const [pendingLeaves, setPendingLeaves] = useState<any[]>([]);
    const [pendingPayments, setPendingPayments] = useState<any[]>([]);
    const [dueStudents, setDueStudents] = useState<any[]>([]);
    const [pendingSubmissionsList, setPendingSubmissionsList] = useState<any[]>([]);

    const isAdmin = teacherProfile?.role === 'admin';
    const isTeacher = teacherProfile?.role === 'teacher' || teacherProfile?.role === 'mentor';

    // Mandatory Profile Prompt state for Admin/Teacher
    const [showProfilePromptModal, setShowProfilePromptModal] = useState(false);
    const [profilePromptPhone, setProfilePromptPhone] = useState('');
    const [profilePromptPicUrl, setProfilePromptPicUrl] = useState('');
    const [isUploadingPromptPic, setIsUploadingPromptPic] = useState(false);
    const [isSavingProfilePrompt, setIsSavingProfilePrompt] = useState(false);
    const [profilePromptError, setProfilePromptError] = useState('');

    useEffect(() => {
        if (teacherProfile && (teacherProfile.role === 'admin' || teacherProfile.role === 'teacher')) {
            const hasNoPic = !teacherProfile.profile_pic_url;
            const hasNoPhone = !teacherProfile.phone || teacherProfile.phone.trim().replace(/\D/g, '').length < 10;
            if (hasNoPic || hasNoPhone) {
                setProfilePromptPhone(teacherProfile.phone || '');
                setProfilePromptPicUrl(teacherProfile.profile_pic_url || '');
                setShowProfilePromptModal(true);
            } else {
                setShowProfilePromptModal(false);
            }
        }
    }, [teacherProfile]);

    
    // SWR Cache Saver
    useEffect(() => {
        if (!teacherProfile) return;
        const cacheTimer = setTimeout(() => {
            try {
                const cacheData = {
                    cacheVersion: 3,
                    teacherProfile, stats, feesStats, recentSubmissions,
                    classroomSchedules, temporaryClasses, upcomingClasses,
                    forgottenClasses, classrooms, unassignedStudents,
                    pendingLeaves, pendingPayments, dueStudents,
                    pendingSubmissionsList, teachers, classroomStudents,
                    classroomStudentDetails, tempClassOverrides,
                    rescheduledOutByDateMap, excusedByDateMap, weekHolidays
                };
                const serialized = JSON.stringify(cacheData);
                localStorage.setItem('kfa_admin_dashboard_cache', serialized);
            } catch {
                // Evict stale duplicate dashboard cache keys if quota is tight
                try {
                    localStorage.removeItem('kfa_admin_dashboard_cache');
                    localStorage.removeItem(`teacherDashboardCache_${teacherProfile.id}`);
                } catch {}
            }
        }, 300);
        return () => clearTimeout(cacheTimer);
    }, [teacherProfile, stats, feesStats, recentSubmissions, classroomSchedules, temporaryClasses, upcomingClasses, forgottenClasses, classrooms, unassignedStudents, pendingLeaves, pendingPayments, dueStudents, pendingSubmissionsList, teachers, classroomStudents, classroomStudentDetails, tempClassOverrides, rescheduledOutByDateMap, excusedByDateMap, weekHolidays]);

    const loadDashboardData = async () => {
        try {
            const { data: { session } } = await supabaseAuth.auth.getSession();
            if (!session) { router.push('/login?type=teacher'); return; }

            const userId = session.user.id;

            // 1. Profile
            const { data: profile } = await supabaseAuth
                .from('users')
                .select('id, name, email, phone, role, profile_pic_url')
                .eq('id', userId)
                .maybeSingle();

            if (!profile || !['teacher', 'admin'].includes(profile.role?.toLowerCase() || '')) {
                if (profile?.role === 'student' || profile?.role === 'mentor') {
                    router.push('/student-dashboard');
                } else if (profile?.role === 'pending') {
                    router.push('/pending-approval');
                } else {
                    router.push('/community');
                }
                return;
            }

            const cachedRole = typeof window !== 'undefined' ? localStorage.getItem('kfa-user-role') : null;
            if (cachedRole) {
                profile.role = cachedRole;
            }
            setTeacherProfile(profile);

            // 2. Single Parallel Promise.all Batch for ALL Admin Dashboard Widgets & Students Roster!
            const isAdminRole = profile.role === 'admin';
            const classBaseQuery = supabaseAuth.from('classrooms').select('id, name, description, teacher_id, type, is_live, live_meeting_link, live_session_started_at');
            const classReq = isAdminRole ? classBaseQuery : classBaseQuery.eq('teacher_id', userId);

            const sessionLogsReq = supabaseAuth.from('classroom_session_logs').select('classroom_id, session_date');

            const studentsCountBaseReq = supabaseAuth.from('users').select('id', { count: 'exact', head: true }).or('role.eq.student,role.eq.pending,role.eq.mentor').eq('status', 'active');
            const studentsCountReq = isAdminRole ? studentsCountBaseReq : studentsCountBaseReq.eq('teacher_id', userId);

            const liveClassBaseReq = supabaseAuth.from('classrooms').select('id').eq('is_live', true);
            const liveClassReq = isAdminRole ? liveClassBaseReq : liveClassBaseReq.eq('teacher_id', userId);

            const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];
            const feesReq = isAdminRole
                ? supabaseAuth.from('fees_payments').select('amount').eq('status', 'approved').gte('payment_date', startOfMonth)
                : Promise.resolve({ data: [] });

            const teacherUsersReq = fetchAcademyTeachers(supabaseAuth, userId);

            const schedulesReq = supabaseAuth.from('batch_schedules').select('id, classroom_id, classrooms(name, description), day_of_week, start_time, end_time');
            const tempsBaseQuery = supabaseAuth.from('temporary_classes').select('id, classroom_id, classrooms(name, description), title, class_date, start_time, end_time, teacher_id, purpose, lifecycle_status, credit_treatment');
            const tempsDetailReq = isAdminRole ? tempsBaseQuery : tempsBaseQuery.eq('teacher_id', userId);

            // Rolling 7-day window (today..today+6) for holidays, plus buffer (-7..+14) for excused leaves/attendance so shifted alternative classes always match
            const todayObj = new Date();
            const weekStartStr = getLocalDateString(todayObj);
            const weekEndObj = new Date(todayObj);
            weekEndObj.setDate(todayObj.getDate() + 6);
            const weekEndStr = getLocalDateString(weekEndObj);

            const excuseWindowStartObj = new Date(todayObj);
            excuseWindowStartObj.setDate(todayObj.getDate() - 7);
            const excuseWindowStartStr = getLocalDateString(excuseWindowStartObj);
            const excuseWindowEndObj = new Date(todayObj);
            excuseWindowEndObj.setDate(todayObj.getDate() + 14);
            const excuseWindowEndStr = getLocalDateString(excuseWindowEndObj);

            const weekApprovedLeavesReq = supabaseAuth
                .from('leave_requests')
                .select('student_id, classroom_id, class_date')
                .eq('status', 'approved')
                .gte('class_date', excuseWindowStartStr)
                .lte('class_date', excuseWindowEndStr);

            const weekExcusedAttReq = supabaseAuth
                .from('attendance')
                .select('student_id, classroom_id, date, on_behalf_of_date')
                .in('status', ['excused', 'absent'])
                .or(`and(date.gte.${excuseWindowStartStr},date.lte.${excuseWindowEndStr}),and(on_behalf_of_date.gte.${excuseWindowStartStr},on_behalf_of_date.lte.${excuseWindowEndStr})`);

            const weekHolidaysReq = supabaseAuth
                .from('classroom_holidays')
                .select('id, classroom_id, holiday_date, holiday_type, alternative_date, alternative_start_time, alternative_end_time, reason, status')
                .eq('status', 'active')
                .or(`and(holiday_date.gte.${weekStartStr},holiday_date.lte.${weekEndStr}),and(alternative_date.gte.${weekStartStr},alternative_date.lte.${weekEndStr})`);

            // For admin, fetch full classroom roster & overrides in Batch 1 (eliminates 10 sequential round-trips before Students Roster renders!)
            const adminClassStudsReq = isAdminRole
                ? supabaseAuth.from('classroom_students').select('classroom_id, student_id, users!student_id(name, status)')
                : Promise.resolve({ data: null as any[] | null });

            const adminOverridesReq = isAdminRole
                ? supabaseAuth.from('session_student_overrides').select('target_classroom_id, student_id, override_date, missed_session_date, reason, booking_status, created_at, users!student_id(name, status)')
                : Promise.resolve({ data: null as any[] | null });

            const [
                { data: dbClassrooms },
                { data: sessionLogs },
                { count: studentsCountRes },
                { data: liveRooms },
                { data: collections },
                teacherUsers,
                { data: schedules },
                { data: temps },
                { data: weekLeavesData },
                { data: weekExcusedAttData },
                { data: weekHolidaysData },
                { data: adminClassStudsData },
                { data: adminOverridesData }
            ] = await Promise.all([
                classReq,
                sessionLogsReq,
                studentsCountReq,
                liveClassReq,
                feesReq,
                teacherUsersReq,
                schedulesReq,
                tempsDetailReq,
                weekApprovedLeavesReq,
                weekExcusedAttReq,
                weekHolidaysReq,
                adminClassStudsReq,
                adminOverridesReq
            ]);
            const tempRoomsData = temps || [];

            const classIds = (dbClassrooms || []).map(c => c.id);
            const classIdSet = new Set(classIds);
            setClassrooms(sortClassroomsChronologically(dbClassrooms || [], schedules || []));

            // Immediately populate Class Timings Table + Students Roster from Batch 1 (zero waiting for assignments/submissions!)
            let localSchedules: BatchSchedule[] = [];
            let localTemps: TemporaryClass[] = [];

            if (classIds.length > 0) {
                const scopedSchedules = isAdminRole
                    ? (schedules || [])
                    : (schedules || []).filter((sch: any) => classIdSet.has(sch.classroom_id));
                const formattedSchedules: BatchSchedule[] = scopedSchedules.map((sch: any) => ({
                    id: sch.id,
                    classroom_id: sch.classroom_id,
                    classroom_name: sch.classrooms?.name || 'Classroom',
                    classroom_description: sch.classrooms?.description || '',
                    day_of_week: sch.day_of_week,
                    start_time: sch.start_time,
                    end_time: sch.end_time
                }));
                setClassroomSchedules(formattedSchedules);
                localSchedules = formattedSchedules;

                const scopedTemps = isAdminRole
                    ? (temps || [])
                    : (temps || []).filter((t: any) => classIdSet.has(t.classroom_id));
                const formattedTemps: TemporaryClass[] = scopedTemps.map((t: any) => {
                    const desc = t.classrooms?.description || '';
                    const purposeMatch = desc.match(/\[purpose:([a-z_]+)\]/);
                    const creditMatch = desc.match(/\[credit_treatment:([a-z_]+)\]/);
                    const resolvedPurpose = t.purpose || (purposeMatch ? purposeMatch[1] : 'makeup');
                    const resolvedCredit = t.credit_treatment || (creditMatch ? creditMatch[1] : 'makeup');
                    const resolvedLifecycle = t.lifecycle_status || (t.class_date < new Date().toISOString().split('T')[0] ? 'completed' : 'scheduled');

                    return {
                        id: t.id,
                        classroom_id: t.classroom_id,
                        classroom_name: t.classrooms?.name || t.title || 'Special Session',
                        classroom_description: desc,
                        title: t.title || 'Special Session',
                        class_date: t.class_date,
                        start_time: t.start_time,
                        end_time: t.end_time,
                        purpose: resolvedPurpose,
                        lifecycle_status: resolvedLifecycle,
                        credit_treatment: resolvedCredit
                    };
                });
                setTemporaryClasses(formattedTemps);
                localTemps = formattedTemps;
                setWeekHolidays(weekHolidaysData || []);

                let classStudsData = adminClassStudsData;
                let overridesData = adminOverridesData;

                if (!isAdminRole) {
                    const allPhase2ClassIds = Array.from(new Set([...classIds, ...(localTemps || []).map((t: any) => t.classroom_id).filter(Boolean)]));
                    const [csRes, ovRes] = allPhase2ClassIds.length > 0
                        ? await Promise.all([
                            supabaseAuth.from('classroom_students').select('classroom_id, student_id, users!student_id(name, status)').in('classroom_id', allPhase2ClassIds),
                            supabaseAuth.from('session_student_overrides').select('target_classroom_id, student_id, override_date, missed_session_date, reason, booking_status, created_at, users!student_id(name, status)').in('target_classroom_id', allPhase2ClassIds)
                        ])
                        : [{ data: [] }, { data: [] }];
                    classStudsData = csRes.data || [];
                    overridesData = ovRes.data || [];
                }

                const classStudsMap: Record<string, string[]> = {};
                const classStudDetailsMap: Record<string, { id: string; name: string }[]> = {};
                if (classStudsData) {
                    classStudsData.forEach((row: any) => {
                        if (!isStudentOperationallyActive(row.users?.status)) return;
                        const studentName = row.users?.name;
                        if (studentName) {
                            if (!classStudsMap[row.classroom_id]) {
                                classStudsMap[row.classroom_id] = [];
                                classStudDetailsMap[row.classroom_id] = [];
                            }
                            classStudsMap[row.classroom_id].push(studentName);
                            classStudDetailsMap[row.classroom_id].push({
                                id: row.student_id,
                                name: studentName
                            });
                        }
                    });
                }
                setClassroomStudents(classStudsMap);
                setClassroomStudentDetails(classStudDetailsMap);

                const overridesMap: Record<string, { override_date: string, student_name: string, student_id?: string, missed_session_date?: string | null, booking_status?: string | null, created_at?: string | null }[]> = {};
                const outByDateMap: Record<string, { student_id: string; target_classroom_id: string; override_date: string; created_at?: string | null }[]> = {};
                if (overridesData) {
                    overridesData.forEach((row: any) => {
                        if (!isStudentOperationallyActive(row.users?.status)) return;
                        const status = (row.booking_status || '').toLowerCase();
                        if (status === 'cancelled' || status === 'expired') return;

                        const resolvedMissedDate = row.missed_session_date
                            ? String(row.missed_session_date).split('T')[0]
                            : (typeof row.reason === 'string' ? (row.reason.match(/\[MissedDate:(\d{4}-\d{2}-\d{2})\]/)?.[1] || null) : null);

                        const studentName = row.users?.name;
                        const targetId = row.target_classroom_id;
                        if (studentName && targetId) {
                            if (!overridesMap[targetId]) {
                                overridesMap[targetId] = [];
                            }
                            overridesMap[targetId].push({
                                override_date: row.override_date,
                                student_name: studentName,
                                student_id: row.student_id,
                                missed_session_date: resolvedMissedDate,
                                booking_status: row.booking_status || null,
                                created_at: row.created_at || null
                            });
                        }

                        if (resolvedMissedDate && row.student_id) {
                            if (!outByDateMap[resolvedMissedDate]) {
                                outByDateMap[resolvedMissedDate] = [];
                            }
                            outByDateMap[resolvedMissedDate].push({
                                student_id: row.student_id,
                                target_classroom_id: targetId,
                                override_date: row.override_date,
                                created_at: row.created_at || null
                            });
                        }
                    });
                }
                setTempClassOverrides(overridesMap);
                setRescheduledOutByDateMap(outByDateMap);

                const excusedMap: Record<string, Set<string>> = {};
                const addExcused = (dateStr: string | null | undefined, classroomId: string | null | undefined, studentId: string | null | undefined) => {
                    if (!dateStr || !studentId) return;
                    const cleanDate = String(dateStr).split('T')[0];
                    if (!excusedMap[cleanDate]) excusedMap[cleanDate] = new Set();
                    excusedMap[cleanDate].add(studentId);
                    if (classroomId) {
                        const roomKey = `${cleanDate}_${classroomId}`;
                        if (!excusedMap[roomKey]) excusedMap[roomKey] = new Set();
                        excusedMap[roomKey].add(studentId);
                    }
                };
                (weekLeavesData || []).forEach((lv: any) => addExcused(lv.class_date, lv.classroom_id, lv.student_id));
                (weekExcusedAttData || []).forEach((att: any) => {
                    addExcused(att.date, att.classroom_id, att.student_id);
                    if (att.on_behalf_of_date) {
                        addExcused(att.on_behalf_of_date, att.classroom_id, att.student_id);
                    }
                });

                const excusedPlain: Record<string, string[]> = {};
                Object.keys(excusedMap).forEach(k => {
                    excusedPlain[k] = Array.from(excusedMap[k]);
                });
                setExcusedByDateMap(excusedPlain);
            }

            let resolvedTeachers = (teacherUsers || []).map((t: any) => ({
                id: t.id,
                name: t.name
            }));
            const additionalTeacherIds = Array.from(new Set([
                ...(dbClassrooms || []).map((c: any) => c.teacher_id),
                ...(temps || []).map((t: any) => (t as any).teacher_id),
                ...(tempRoomsData || []).map((t: any) => (t as any).teacher_id)
            ])).filter(Boolean) as string[];

            const existingTeacherIds = new Set(resolvedTeachers.map(t => t.id));
            const missingFromResolved = additionalTeacherIds.filter(id => !existingTeacherIds.has(id));
            if (missingFromResolved.length > 0) {
                const { data: missingUsers } = await supabaseAuth
                    .from('users')
                    .select('id, name, email')
                    .in('id', missingFromResolved);
                (missingUsers || []).forEach((u: any) => {
                    if (u?.id && !existingTeacherIds.has(u.id)) {
                        existingTeacherIds.add(u.id);
                        resolvedTeachers.push({
                            id: u.id,
                            name: u.name?.trim() || u.email?.split('@')[0]?.trim() || 'Instructor'
                        });
                    }
                });
                resolvedTeachers.sort((a, b) => a.name.localeCompare(b.name));
            }

            if (resolvedTeachers.length > 0) {
                setTeachers(resolvedTeachers);
            }

            const permanentRooms = (dbClassrooms || []).filter(r => r.type === 'permanent' || !r.type);
            const permanentCount = permanentRooms.length;

            const notDoneTempRooms = (tempRoomsData || []).filter(room => {
                const isDone = (sessionLogs || []).some(log => log.classroom_id === room.classroom_id && log.session_date === room.class_date);
                return !isDone;
            });
            const temporaryCountNotDone = notDoneTempRooms.length;

            const studentsCount = studentsCountRes || 0;

            // Live students count
            let liveStudentsCount = 0;
            const liveRoomIds = (liveRooms || []).map(r => r.id);
            if (liveRoomIds.length > 0) {
                const { data: liveClassStudents } = await supabaseAuth
                    .from('classroom_students')
                    .select('student_id, users!student_id(teacher_id)')
                    .in('classroom_id', liveRoomIds);
                const uniqueLiveIds = new Set(
                    (liveClassStudents || [])
                        .filter(row => profile.role === 'admin' || (row.users as any)?.teacher_id === userId)
                        .map(row => row.student_id)
                );
                liveStudentsCount = uniqueLiveIds.size;
            }

            // Fetch assignments list for these classrooms once to resolve mapping without DB joins
            let assignmentIds: string[] = [];
            let assignmentsList: any[] = [];
            if (classIds.length > 0) {
                const { data: dbAsgs } = await supabaseAuth
                    .from('assignments')
                    .select('id, title, classroom_id')
                    .in('classroom_id', classIds);
                assignmentsList = dbAsgs || [];
                assignmentIds = assignmentsList.map(a => a.id);
            }

            let pendingSubmissionsCount = 0;
            if (assignmentIds.length > 0) {
                const { count } = await supabaseAuth
                    .from('assignment_students')
                    .select('id', { count: 'exact' })
                    .in('assignment_id', assignmentIds)
                    .eq('status', 'submitted');
                pendingSubmissionsCount = count || 0;
            }

            setStats({
                totalStudents: studentsCount,
                liveStudents: liveStudentsCount,
                activeClassrooms: permanentCount + temporaryCountNotDone,
                permanentClassrooms: permanentCount,
                temporaryClassroomsNotDone: temporaryCountNotDone,
                pendingSubmissions: pendingSubmissionsCount
            });

            // Fees Stats (Admin only - set initial collected sum immediately, calculate due count asynchronously)
            if (profile.role === 'admin') {
                const totalCollected = (collections || []).reduce((acc, row) => acc + (Number(row.amount) || 0), 0);
                setFeesStats({ collectedThisMonth: totalCollected, dueStudentsCount: 0 });

                // Defer due students calculation in background without blocking UI render
                (async () => {
                    try {
                        const [
                            { data: allStudsForStats },
                            { data: allPayForStats }
                        ] = await Promise.all([
                            supabaseAuth.from('users').select('id, name, fees_basis, fees_amount, fees_collection_date, fees_classes_paid, status, classroom_students(classrooms(name))').or('role.eq.student,role.eq.pending,role.eq.mentor').eq('status', 'active'),
                            supabaseAuth.from('fees_payments').select('id, student_id, amount, payment_date, status')
                        ]);

                        let localDueCount = 0;
                        if (allStudsForStats) {
                            for (const student of allStudsForStats) {
                                const stLower = (student.status || '').toLowerCase();
                                if (stLower === 'archived' || stLower === 'inactive') continue;

                                const studentClassroomRef = (student as any).classroom_students?.[0];
                                const studentClassroom = studentClassroomRef?.classrooms;
                                const batch_name = Array.isArray(studentClassroom) 
                                    ? studentClassroom[0]?.name 
                                    : studentClassroom?.name;

                                if (batch_name && String(batch_name).toLowerCase().includes('learning circle')) continue;

                                if (Number(student.fees_amount) > 0) {
                                    const studentPayments = (allPayForStats || []).filter(p => p.student_id === student.id);
                                    const classesCompleted = (student.fees_classes_paid || 0) <= 0;
                                    let isFeeDue = false;

                                    if (student.fees_basis === 'monthly' && student.fees_collection_date) {
                                        const feeStatus = getStudentFeeStatus(
                                            student.fees_basis,
                                            Number(student.fees_collection_date),
                                            studentPayments
                                        );
                                        if (feeStatus) {
                                            isFeeDue = feeStatus.status === 'overdue' || feeStatus.status === 'due' || classesCompleted;
                                        }
                                    } else {
                                        if (classesCompleted) {
                                            isFeeDue = true;
                                        }
                                    }

                                    if (isFeeDue) {
                                        localDueCount++;
                                    }
                                }
                            }
                        }
                        setFeesStats({ collectedThisMonth: totalCollected, dueStudentsCount: localDueCount });
                    } catch (e) {
                        console.warn('Deferred fee due count warning:', e);
                    }
                })();
            }

            // Recent Submissions
            if (assignmentIds.length > 0) {
                const { data: attempts } = await supabaseAuth
                    .from('assignment_students')
                    .select('id, submitted_at, status, student_id, video_url, assignment_id')
                    .in('assignment_id', assignmentIds)
                    .order('submitted_at', { ascending: false })
                    .limit(5);

                const attemptsList = attempts || [];
                const studentIds = Array.from(new Set(attemptsList.map((att: any) => att.student_id)));

                let studentLookup = new Map();
                if (studentIds.length > 0) {
                    const { data: studentUsers } = await supabaseAuth
                        .from('users')
                        .select('id, name, profile_pic_url')
                        .in('id', studentIds);
                    studentLookup = new Map(studentUsers?.map(u => [u.id, u]) || []);
                }

                const assignmentLookup = new Map(assignmentsList.map(a => [a.id, a]));

                const formattedAttempts: Submission[] = attemptsList.map((att: any) => {
                    const student = studentLookup.get(att.student_id);
                    const assignment = assignmentLookup.get(att.assignment_id);
                    return {
                        id: att.id,
                        student_name: student?.name || 'Student',
                        student_profile_pic_url: student?.profile_pic_url || undefined,
                        task_title: assignment?.title || 'Assignment Task',
                        status: att.status || 'submitted',
                        video_url: att.video_url,
                        submitted_at: att.submitted_at 
                            ? new Date(att.submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) 
                            : 'Recent'
                    };
                });
                setRecentSubmissions(formattedAttempts);
            } else {
                setRecentSubmissions([]);
            }

            // 5. Today's Classes List (Sunday=0, Monday=1, ... in batch_schedules)
            if (classIds.length > 0) {
                const todayDow = new Date().getDay();
                const todaySchedules = localSchedules.filter(sch => sch.day_of_week === todayDow);
                const todayDateStr = getLocalDateString(new Date());
                const todayTemps = localTemps.filter(t => t.class_date === todayDateStr);

                // Batch-fetch student counts for all today's classrooms in ONE query
                const todayClassroomIds = Array.from(new Set([
                    ...todaySchedules.map(s => s.classroom_id),
                    ...todayTemps.map(t => t.classroom_id).filter(Boolean),
                    ...dbClassrooms.map(c => c.id)
                ]));

                // Map: classroom_id -> student count
                const studentCountMap: Record<string, number> = {};
                const overrideCountMap: Record<string, number> = {};

                if (todayClassroomIds.length > 0) {
                    const { data: allTodayStudents } = await supabaseAuth
                        .from('classroom_students')
                        .select('classroom_id, student_id')
                        .in('classroom_id', todayClassroomIds);

                    (allTodayStudents || []).forEach((row: any) => {
                        studentCountMap[row.classroom_id] = (studentCountMap[row.classroom_id] || 0) + 1;
                    });
                }

                // Batch-fetch session student overrides for temp classes in ONE query
                if (todayTemps.length > 0) {
                    const tempClassroomIds = todayTemps.map(t => t.classroom_id).filter(Boolean);
                    if (tempClassroomIds.length > 0) {
                        const { data: allOverrides } = await supabaseAuth
                            .from('session_student_overrides')
                            .select('target_classroom_id, student_id')
                            .in('target_classroom_id', tempClassroomIds)
                            .eq('override_date', todayDateStr);

                        (allOverrides || []).forEach((row: any) => {
                            overrideCountMap[row.target_classroom_id] = (overrideCountMap[row.target_classroom_id] || 0) + 1;
                        });
                    }
                }

                const unifiedClasses: UpcomingClass[] = [];
                const processedClassroomIds = new Set<string>();

                for (const sch of todaySchedules) {
                    processedClassroomIds.add(sch.classroom_id);
                    unifiedClasses.push({
                        id: `rec-${sch.id}`,
                        classroom_id: sch.classroom_id,
                        session_date: todayDateStr,
                        start_time: sch.start_time,
                        end_time: sch.end_time,
                        classroom_name: sch.classroom_name,
                        students_joined: studentCountMap[sch.classroom_id] || 0
                    });
                }

                // Also include any classroom whose title explicitly matches today's day of week
                (dbClassrooms || []).forEach(room => {
                    if (!processedClassroomIds.has(room.id)) {
                        const parsed = parseDayAndStartFromClassroom(room);
                        if (parsed.dayOfWeek === todayDow) {
                            processedClassroomIds.add(room.id);
                            const startTimeStr = parsed.startTimeMinutes < 24 * 60 ? `${String(Math.floor(parsed.startTimeMinutes / 60)).padStart(2, '0')}:${String(parsed.startTimeMinutes % 60).padStart(2, '0')}:00` : '00:00:00';
                            const endMin = (parsed.startTimeMinutes + 60) % (24 * 60);
                            const endTimeStr = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}:00`;
                            unifiedClasses.push({
                                id: `rec-parsed-${room.id}`,
                                classroom_id: room.id,
                                session_date: todayDateStr,
                                start_time: startTimeStr,
                                end_time: endTimeStr,
                                classroom_name: room.name || 'Classroom',
                                students_joined: studentCountMap[room.id] || 0
                            });
                        }
                    }
                });

                for (const t of todayTemps) {
                    unifiedClasses.push({
                        id: `temp-${t.id}`,
                        classroom_id: t.classroom_id || '',
                        session_date: todayDateStr,
                        start_time: t.start_time,
                        end_time: t.end_time,
                        classroom_name: t.classroom_name,
                        students_joined: overrideCountMap[t.classroom_id || ''] || 0
                    });
                }

                unifiedClasses.sort((a, b) => a.start_time.localeCompare(b.start_time));
                setUpcomingClasses(unifiedClasses);
            }

            // 6. Forgotten Attendance — single batch query instead of N+1 loop
            if (classIds.length > 0) {
                const weekAgo = new Date();
                weekAgo.setDate(weekAgo.getDate() - 7);
                const weekAgoStr = getLocalDateString(weekAgo);
                const yesterdayStr = getLocalDateString(new Date(Date.now() - 86400000));

                // Build the complete list of expected (classroom_id, date) pairs from schedules
                const expectedPairs: Array<{ classroom_id: string; classroom_name: string; date: string; dayName: string }> = [];
                let loopDate = new Date(weekAgo);
                const yesterdayObj = new Date(yesterdayStr);

                while (loopDate <= yesterdayObj) {
                    const loopDateStr = getLocalDateString(loopDate);
                    const dow = loopDate.getDay();
                    const dayName = loopDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

                    (localSchedules || []).filter(sch => sch.day_of_week === dow).forEach(sch => {
                        expectedPairs.push({
                            classroom_id: sch.classroom_id,
                            classroom_name: sch.classroom_name,
                            date: loopDateStr,
                            dayName
                        });
                    });
                    loopDate.setDate(loopDate.getDate() + 1);
                }

                // ONE query: fetch all attendance records for these classrooms in the date range
                const { data: existingAttendance } = await supabaseAuth
                    .from('attendance')
                    .select('classroom_id, date')
                    .in('classroom_id', classIds)
                    .gte('date', weekAgoStr)
                    .lte('date', yesterdayStr);

                // Build a Set of "classroom_id|date" for O(1) lookup
                const attendedSet = new Set(
                    (existingAttendance || []).map((r: any) => `${r.classroom_id}|${r.date}`)
                );

                // Find all expected classes that have NO attendance record
                const forgottenList = expectedPairs.filter(
                    p => !attendedSet.has(`${p.classroom_id}|${p.date}`)
                );

                setForgottenClasses(forgottenList);
            }

            // 7. Load all students listing for temporary assignment modal
            let studentsListQuery = supabaseAuth
                .from('users')
                .select('id, name')
                .or('role.eq.student,role.eq.pending,role.eq.mentor')
                .eq('status', 'active')
                .order('name', { ascending: true });
            if (profile.role !== 'admin') {
                studentsListQuery = studentsListQuery.eq('teacher_id', userId);
            }
            const { data: studentsList } = await studentsListQuery;
            setAllStudents(studentsList || []);

            // 8. Fetch active students not assigned to any classroom
            const { data: activeStudents } = await supabaseAuth
                .from('users')
                .select('id, name')
                .or('role.eq.student,role.eq.pending,role.eq.mentor')
                .eq('status', 'active');

            const { data: classroomStudents } = await supabaseAuth
                .from('classroom_students')
                .select('student_id');

            const assignedSet = new Set((classroomStudents || []).map((cs: any) => cs.student_id));
            const unassignedList = (activeStudents || []).filter((s: any) => !assignedSet.has(s.id));
            setUnassignedStudents(unassignedList);

            // 9. Fetch pending Leave/Excuse Requests
            let leaveQuery = supabaseAuth
                .from('leave_requests')
                .select('id, class_date, reason, status, student_id, users!student_id(name), classroom_id, classrooms(name)')
                .eq('status', 'pending');
            if (profile.role !== 'admin' && classIds.length > 0) {
                leaveQuery = leaveQuery.in('classroom_id', classIds);
            }
            const { data: dbLeaves } = await leaveQuery;
            const formattedLeaves = (dbLeaves || []).map((lr: any) => ({
                id: lr.id,
                student_name: lr.users?.name || 'Student',
                classroom_name: lr.classrooms?.name || 'Classroom',
                class_date: lr.class_date,
                reason: lr.reason || 'No reason provided'
            }));
            setPendingLeaves(formattedLeaves);

            // 10. Fetch pending Payments & calculate Due Students for priority widget
            const { data: allStuds } = await supabaseAuth
                .from('users')
                .select('id, name, fees_basis, fees_amount, fees_collection_date, fees_classes_paid, status, classroom_students(classrooms(name))')
                .or('role.eq.student,role.eq.pending,role.eq.mentor')
                .eq('status', 'active');

            const { data: allPay } = await supabaseAuth
                .from('fees_payments')
                .select('id, student_id, amount, payment_date, status');

            const pList: any[] = [];
            const dList: any[] = [];

            if (allStuds) {
                for (const student of allStuds) {
                    const stLower = (student.status || '').toLowerCase();
                    if (stLower === 'archived' || stLower === 'inactive') continue;

                    const studentClassroomRef = (student as any).classroom_students?.[0];
                    const studentClassroom = studentClassroomRef?.classrooms;
                    const batch_name = Array.isArray(studentClassroom) 
                        ? studentClassroom[0]?.name 
                        : studentClassroom?.name;

                    if (batch_name && String(batch_name).toLowerCase().includes('learning circle')) continue;

                    const studentPayments = (allPay || []).filter(p => p.student_id === student.id);
                    
                    const hasPendingApproval = studentPayments.some(p => p.status === 'pending_approval');
                    if (hasPendingApproval) {
                        const pendingPay = studentPayments.find(p => p.status === 'pending_approval');
                        if (pendingPay) {
                            pList.push({
                                id: pendingPay.id,
                                student_id: student.id,
                                student_name: student.name,
                                amount: pendingPay.amount,
                                payment_date: pendingPay.payment_date
                            });
                        }
                    }

                    if (Number(student.fees_amount) > 0) {
                        const classesCompleted = (student.fees_classes_paid || 0) <= 0;
                        let isFeeDue = false;
                        let dueReason = '';

                        if (student.fees_basis === 'monthly' && student.fees_collection_date) {
                            const feeStatus = getStudentFeeStatus(
                                student.fees_basis,
                                Number(student.fees_collection_date),
                                studentPayments
                            );
                            if (feeStatus) {
                                const dateIsDue = feeStatus.status === 'overdue' || feeStatus.status === 'due';
                                if (dateIsDue && classesCompleted) {
                                    isFeeDue = true;
                                    dueReason = 'Overdue date & class balance';
                                } else if (classesCompleted) {
                                    isFeeDue = true;
                                    dueReason = 'Class balance completed';
                                } else if (feeStatus.status === 'overdue') {
                                    isFeeDue = true;
                                    dueReason = `Monthly fee overdue since ${feeStatus.formattedDueDate}`;
                                } else if (feeStatus.status === 'due') {
                                    isFeeDue = true;
                                    dueReason = `Monthly fee due today (${feeStatus.formattedDueDate})`;
                                }
                            }
                        } else {
                            if (classesCompleted) {
                                isFeeDue = true;
                                dueReason = 'Prepaid classes finished';
                            }
                        }

                        if (isFeeDue) {
                            dList.push({
                                student_id: student.id,
                                student_name: student.name,
                                reason: dueReason,
                                fees_amount: Number(student.fees_amount)
                            });
                        }
                    }
                }
            }
            setPendingPayments(pList);
            setDueStudents(dList);

            // 11. Fetch pending submissions list for task validation
            if (assignmentIds.length > 0) {
                const { data: pendingAttempts } = await supabaseAuth
                    .from('assignment_students')
                    .select('id, submitted_at, student_id, assignment_id')
                    .in('assignment_id', assignmentIds)
                    .eq('status', 'submitted')
                    .order('submitted_at', { ascending: false });
                
                const pendingAttemptsList = pendingAttempts || [];
                const studentIds = Array.from(new Set(pendingAttemptsList.map((att: any) => att.student_id)));

                let studentLookup = new Map();
                if (studentIds.length > 0) {
                    const { data: studentUsers } = await supabaseAuth
                        .from('users')
                        .select('id, name')
                        .in('id', studentIds);
                    studentLookup = new Map(studentUsers?.map(u => [u.id, u]) || []);
                }

                const assignmentLookup = new Map(assignmentsList.map(a => [a.id, a]));

                const formattedPending = pendingAttemptsList.map((att: any) => {
                    const student = studentLookup.get(att.student_id);
                    const assignment = assignmentLookup.get(att.assignment_id);
                    return {
                        id: att.id,
                        student_name: student?.name || 'Student',
                        task_title: assignment?.title || 'Assignment Task',
                        submitted_at: att.submitted_at
                    };
                });
                setPendingSubmissionsList(formattedPending);
            } else {
                setPendingSubmissionsList([]);
            }

        } catch (e) {
            console.error('Failed to load dashboard:', e);
        }
    };

    const loadNotesData = async () => {
        try {
            setNotesLoading(true);
            const { data: { session } } = await supabaseAuth.auth.getSession();
            if (!session) return;

            // Load notes. Admin sees all notes, teachers see their own notes.
            let query = supabaseAuth
                .from('personal_notes')
                .select('*, classrooms(name)');
            
            if (teacherProfile?.role !== 'admin') {
                query = query.eq('teacher_id', session.user.id);
            }
            
            const { data: notesData } = await query.order('created_at', { ascending: false });

            const formatted: PersonalNote[] = (notesData || []).map((n: any) => ({
                id: n.id,
                title: n.title,
                content: n.content,
                color: n.color || 'yellow',
                classroom_id: n.classroom_id,
                classroom_name: n.classrooms?.name || 'General',
                created_at: n.created_at
            }));

            setNotes(formatted);
        } catch (e) {
            console.error('Failed to load notes:', e);
        } finally {
            setNotesLoading(false);
        }
    };

    const loadInquiriesData = async () => {
        try {
            setInquiriesLoading(true);
            // Admin or Teachers can read contact inquiries
            const { data: inqs } = await supabaseAuth
                .from('contact_inquiries')
                .select('*')
                .order('created_at', { ascending: false });
            setInquiries(inqs || []);
        } catch (e) {
            console.error('Failed to load inquiries:', e);
        } finally {
            setInquiriesLoading(false);
        }
    };

    useEffect(() => {
        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
        const init = async () => {
            // 1. Instant Cache Hydration for 0ms Mount!
            let hasCachedData = false;
            try {
                let cached = localStorage.getItem('kfa_admin_dashboard_cache');
                if (!cached && typeof window !== 'undefined') {
                    const keys = Object.keys(localStorage).filter(k => k.startsWith('teacherDashboardCache_'));
                    if (keys.length > 0) {
                        cached = localStorage.getItem(keys[0]);
                    }
                }
                if (cached) {
                    const data = JSON.parse(cached);
                    if (data.cacheVersion === 3) {
                        if (data.teacherProfile) setTeacherProfile(data.teacherProfile);
                        if (data.stats) setStats(data.stats);
                        if (data.feesStats) setFeesStats(data.feesStats);
                        if (data.recentSubmissions) setRecentSubmissions(data.recentSubmissions);
                        if (data.classroomSchedules) setClassroomSchedules(data.classroomSchedules);
                        if (data.temporaryClasses) setTemporaryClasses(data.temporaryClasses);
                        if (data.upcomingClasses) setUpcomingClasses(data.upcomingClasses);
                        if (data.classrooms) setClassrooms(sortClassroomsChronologically(data.classrooms, data.classroomSchedules));
                        if (data.teachers) setTeachers(data.teachers);
                        if (data.unassignedStudents) setUnassignedStudents(data.unassignedStudents);
                        if (data.pendingLeaves) setPendingLeaves(data.pendingLeaves);
                        if (data.dueStudents) setDueStudents(data.dueStudents);
                        if (data.pendingSubmissionsList) setPendingSubmissionsList(data.pendingSubmissionsList);
                        if (data.classroomStudents) setClassroomStudents(data.classroomStudents);
                        if (data.classroomStudentDetails) setClassroomStudentDetails(data.classroomStudentDetails);
                        if (data.tempClassOverrides) setTempClassOverrides(data.tempClassOverrides);
                        if (data.rescheduledOutByDateMap) setRescheduledOutByDateMap(data.rescheduledOutByDateMap);
                        if (data.excusedByDateMap) setExcusedByDateMap(data.excusedByDateMap);
                        if (data.weekHolidays) setWeekHolidays(data.weekHolidays);
                        setLoading(false);
                        hasCachedData = true;
                        if (t0 > 0) {
                            console.log(`[Admin Dashboard] ⚡ Instant Cache Mount Time: ${(performance.now() - t0).toFixed(2)}ms`);
                        }
                    }
                }
            } catch (e) { console.error('Cache load error:', e); }

            if (!hasCachedData) {
                setLoading(true);
            }

            // 2. Silent Background Refresh
            const tBgStart = typeof performance !== 'undefined' ? performance.now() : 0;
            await loadDashboardData();
            setLoading(false);
            if (tBgStart > 0) {
                console.log(`[Admin Dashboard] 🔄 Silent Background Sync Completed in: ${(performance.now() - tBgStart).toFixed(2)}ms`);
            }
        };
        init();
    }, []);

    // Secondary data fetches once profile is ready
    useEffect(() => {
        if (teacherProfile) {
            loadNotesData();
            loadInquiriesData();
        }
    }, [teacherProfile]);

    const handleSaveNote = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSavingNote || !teacherProfile) return;
        setIsSavingNote(true);

        try {
            const userId = teacherProfile.id;
            const payload = {
                title: noteForm.title,
                content: noteForm.content,
                color: noteForm.color,
                classroom_id: noteForm.classroom_id || null,
                teacher_id: userId
            };

            if (noteForm.id) {
                // Update
                const { error } = await supabaseAuth
                    .from('personal_notes')
                    .update(payload)
                    .eq('id', noteForm.id);
                if (error) throw error;
                showToast('Sticky note updated!', 'success');
            } else {
                // Insert
                const { error } = await supabaseAuth
                    .from('personal_notes')
                    .insert([payload]);
                if (error) throw error;
                showToast('Sticky note added!', 'success');
            }

            setShowNoteModal(false);
            setNoteForm({ id: '', title: '', content: '', color: 'yellow', classroom_id: classrooms[0]?.id || '' });
            await loadNotesData();
        } catch (err: any) {
            console.error(err);
            alert(`Failed to save note: ${err.message}`);
        } finally {
            setIsSavingNote(false);
        }
    };

    const handleDeleteNote = async (noteId: string) => {
        if (!confirm('Are you sure you want to delete this note?')) return;
        try {
            const { error } = await supabaseAuth
                .from('personal_notes')
                .delete()
                .eq('id', noteId);
            if (error) throw error;
            showToast('Note deleted successfully!', 'success');
            await loadNotesData();
        } catch (e: any) {
            console.error(e);
            alert(`Failed to delete note: ${e.message}`);
        }
    };

    const handleCreateTempClass = async () => {
        if (!tempForm.title.trim()) {
            alert('Please provide a session name.');
            return;
        }

        if (tempForm.end_time <= tempForm.start_time) {
            alert('End time must be after start time!');
            return;
        }

        try {
            const selectedTeacherId = tempForm.teacher_id || teacherProfile?.id;
            if (!selectedTeacherId) {
                alert('No teacher assigned!');
                return;
            }

            setActionLoading(true);

            await createSpecialSession(supabaseAuth, {
                teacherId: selectedTeacherId,
                name: tempForm.title,
                deliveryFormat: tempForm.delivery_format,
                classDate: tempModalDate,
                startTime: tempForm.start_time,
                endTime: tempForm.end_time,
                purpose: tempForm.purpose,
                creditTreatment: tempForm.credit_treatment,
                selectedStudents: tempSelectedStudents,
                studentMissedDates: tempStudentMissedDates
            });

            showToast('Special Session scheduled successfully!', 'success');
            setShowTempModal(false);
            setTempSelectedStudents([]);
            setTempStudentMissedDates({});
            setTempForm({
                title: '',
                start_time: '10:00',
                end_time: '11:00',
                classroom_id: '',
                teacher_id: teacherProfile?.id || '',
                delivery_format: 'offline',
                purpose: 'makeup',
                credit_treatment: 'makeup'
            });
            await loadDashboardData();
            setSidePanelOpen(false);
        } catch (err: any) {
            console.error(err);
            alert(`Failed to schedule special session: ${err.message}`);
        } finally {
            setActionLoading(false);
        }
    };

    const handleOpenEditSpecialSession = async (evt: CalendarEvent) => {
        if (!evt.classroom_id) return;
        try {
            // 1. Fetch classroom details
            const { data: room } = await supabaseAuth
                .from('classrooms')
                .select('id, name, description, teacher_id')
                .eq('id', evt.classroom_id)
                .single();

            // 2. Fetch temporary_classes row with fallback
            let tc: any = null;
            const { data: tcRes, error: tcErr } = await supabaseAuth
                .from('temporary_classes')
                .select('id, title, class_date, start_time, end_time, teacher_id, purpose, lifecycle_status, credit_treatment')
                .eq('classroom_id', evt.classroom_id)
                .maybeSingle();

            if (tcErr) {
                const { data: tcFallback } = await supabaseAuth
                    .from('temporary_classes')
                    .select('id, title, class_date, start_time, end_time, teacher_id')
                    .eq('classroom_id', evt.classroom_id)
                    .maybeSingle();
                tc = tcFallback;
            } else {
                tc = tcRes;
            }

            // 3. Fetch session_student_overrides with fallback
            let overrides: any[] = [];
            const { data: overRes, error: overErr } = await supabaseAuth
                .from('session_student_overrides')
                .select('student_id, missed_session_date, credit_treatment, reason')
                .eq('target_classroom_id', evt.classroom_id);

            if (overErr) {
                const { data: overFallback } = await supabaseAuth
                    .from('session_student_overrides')
                    .select('student_id, reason')
                    .eq('target_classroom_id', evt.classroom_id);
                overrides = overFallback || [];
            } else {
                overrides = overRes || [];
            }

            const missedDatesMap: Record<string, string> = {};
            const studentIds: string[] = [];
            (overrides || []).forEach((o: any) => {
                studentIds.push(o.student_id);
                if (o.missed_session_date) {
                    missedDatesMap[o.student_id] = o.missed_session_date;
                } else if (o.reason) {
                    const match = o.reason.match(/\[MissedDate:([^\]]+)\]/);
                    if (match) missedDatesMap[o.student_id] = match[1];
                }
            });

            const desc = room?.description || '';
            const formatMatch = desc.match(/\[delivery_format:(online|offline)\]/);
            const format = (formatMatch ? formatMatch[1] : 'offline') as 'offline' | 'online';

            const purposeMatch = desc.match(/\[purpose:([a-z_]+)\]/);
            const creditMatch = desc.match(/\[credit_treatment:([a-z_]+)\]/);

            const resolvedPurpose: SpecialSessionPurpose = tc?.purpose || (purposeMatch ? (purposeMatch[1] as any) : 'makeup');
            const resolvedCredit: SpecialSessionCreditTreatment = tc?.credit_treatment || (creditMatch ? (creditMatch[1] as any) : getDefaultCreditTreatment(resolvedPurpose));
            const resolvedLifecycle: SpecialSessionLifecycleStatus = tc?.lifecycle_status || (evt.date < new Date().toISOString().split('T')[0] ? 'completed' : 'scheduled');

            setEditingSpecialSession({
                classroomId: evt.classroom_id,
                name: tc?.title || room?.name || evt.name,
                teacherId: tc?.teacher_id || room?.teacher_id || teacherProfile?.id || '',
                classDate: tc?.class_date || evt.date,
                startTime: tc?.start_time ? tc.start_time.slice(0, 5) : '10:00',
                endTime: tc?.end_time ? tc.end_time.slice(0, 5) : '11:00',
                deliveryFormat: format,
                purpose: resolvedPurpose,
                creditTreatment: resolvedCredit,
                lifecycleStatus: resolvedLifecycle,
                selectedStudents: studentIds,
                studentMissedDates: missedDatesMap
            });
            setEditStudentSearchQuery('');
            setShowEditTempModal(true);
        } catch (err: any) {
            console.error('Error loading special session for edit:', err);
            alert('Failed to load session details: ' + err.message);
        }
    };

    const handleSaveEditSpecialSession = async () => {
        if (!editingSpecialSession) return;
        if (!editingSpecialSession.name.trim()) {
            alert('Please provide a session name.');
            return;
        }
        if (editingSpecialSession.endTime <= editingSpecialSession.startTime) {
            alert('End time must be after start time.');
            return;
        }

        try {
            setActionLoading(true);
            await updateSpecialSession(supabaseAuth, {
                classroomId: editingSpecialSession.classroomId,
                name: editingSpecialSession.name,
                teacherId: editingSpecialSession.teacherId,
                classDate: editingSpecialSession.classDate,
                startTime: editingSpecialSession.startTime,
                endTime: editingSpecialSession.endTime,
                deliveryFormat: editingSpecialSession.deliveryFormat,
                purpose: editingSpecialSession.purpose,
                creditTreatment: editingSpecialSession.creditTreatment,
                lifecycleStatus: editingSpecialSession.lifecycleStatus,
                selectedStudents: editingSpecialSession.selectedStudents,
                studentMissedDates: editingSpecialSession.studentMissedDates
            });

            showToast('Special Session updated successfully!', 'success');
            setShowEditTempModal(false);
            setEditingSpecialSession(null);
            await loadDashboardData();
            setSidePanelOpen(false);
        } catch (err: any) {
            console.error(err);
            alert('Failed to update session: ' + err.message);
        } finally {
            setActionLoading(false);
        }
    };

    const handleMarkSessionCompleted = async (classroomId: string) => {
        if (!confirm('Mark this Special Session as completed?')) return;
        try {
            setActionLoading(true);
            await completeSpecialSession(supabaseAuth, classroomId);
            showToast('Special Session marked as completed!', 'success');
            await loadDashboardData();
            setSelectedDateEvents(prev => prev.map(e => e.classroom_id === classroomId ? { ...e, lifecycle_status: 'completed' } : e));
        } catch (err: any) {
            console.error(err);
            alert('Failed to complete session: ' + err.message);
        } finally {
            setActionLoading(false);
        }
    };

    const handleCancelSpecialSession = async (classroomId: string) => {
        if (!confirm('Are you sure you want to cancel this Special Session? This will archive the session.')) return;
        try {
            setActionLoading(true);
            await cancelSpecialSession(supabaseAuth, classroomId);
            showToast('Special Session cancelled successfully!', 'success');
            await loadDashboardData();
            setSelectedDateEvents(prev => prev.map(e => e.classroom_id === classroomId ? { ...e, lifecycle_status: 'cancelled' } : e));
        } catch (err: any) {
            console.error(err);
            alert('Failed to cancel session: ' + err.message);
        } finally {
            setActionLoading(false);
        }
    };

    // Calendar Calculations
    const calendarMonth = useMemo(() => {
        return calendarDate.toLocaleString('default', { month: 'long', year: 'numeric' });
    }, [calendarDate]);

    const calendarDays = useMemo(() => {
        const year = calendarDate.getFullYear();
        const month = calendarDate.getMonth();

        const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7; // Mon=0, Sun=6
        const totalDays = new Date(year, month + 1, 0).getDate();
        const prevTotalDays = new Date(year, month, 0).getDate();

        const cells: any[] = [];
        const todayStr = getLocalDateString(new Date());

        // Previous month padding
        for (let i = firstDayIndex - 1; i >= 0; i--) {
            const dayNum = prevTotalDays - i;
            const dMonth = month === 0 ? 11 : month - 1;
            const dYear = month === 0 ? year - 1 : year;
            const dDateStr = `${dYear}-${String(dMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
            cells.push({ day: dayNum, current: false, date: dDateStr, isToday: dDateStr === todayStr, events: [] });
        }

        // Current month days
        for (let i = 1; i <= totalDays; i++) {
            const dDateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            cells.push({ day: i, current: true, date: dDateStr, isToday: dDateStr === todayStr, events: [] });
        }

        // Next month padding
        const remainingCells = 42 - cells.length;
        for (let i = 1; i <= remainingCells; i++) {
            const dMonth = month === 11 ? 0 : month + 1;
            const dYear = month === 11 ? year + 1 : year;
            const dDateStr = `${dYear}-${String(dMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            cells.push({ day: i, current: false, date: dDateStr, isToday: dDateStr === todayStr, events: [] });
        }

        // Bind events to cells
        cells.forEach(cell => {
            const cellDate = new Date(cell.date);
            const cellDow = cellDate.getDay();

            // Bind recurring classes matching Day Of Week
            const boundIds = new Set<string>();
            const matchingSchedules = classroomSchedules.filter(sch => sch.day_of_week === cellDow);
            matchingSchedules.forEach(sch => {
                boundIds.add(sch.classroom_id);
                cell.events.push({
                    id: `rec-${sch.id}`,
                    type: 'recurring',
                    name: sch.classroom_name,
                    time: `${formatTime12hr(sch.start_time.slice(0, 5))} - ${formatTime12hr(sch.end_time.slice(0, 5))}`,
                    date: cell.date,
                    classroom_id: sch.classroom_id
                });
            });

            // Also check all classrooms for title day match if not bound by batch_schedules
            classrooms.forEach(room => {
                if (!boundIds.has(room.id)) {
                    const parsed = parseDayAndStartFromClassroom(room);
                    if (parsed.dayOfWeek === cellDow) {
                        boundIds.add(room.id);
                        const startTimeStr = parsed.startTimeMinutes < 24 * 60 ? `${String(Math.floor(parsed.startTimeMinutes / 60)).padStart(2, '0')}:${String(parsed.startTimeMinutes % 60).padStart(2, '0')}` : '00:00';
                        const endMin = (parsed.startTimeMinutes + 60) % (24 * 60);
                        const endTimeStr = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
                        cell.events.push({
                            id: `rec-parsed-${room.id}`,
                            type: 'recurring',
                            name: room.name || 'Classroom',
                            time: `${formatTime12hr(startTimeStr)} - ${formatTime12hr(endTimeStr)}`,
                            date: cell.date,
                            classroom_id: room.id
                        });
                    }
                }
            });

            // Bind temporary/makeup classes matching date
            const matchingTemps = temporaryClasses.filter(t => t.class_date === cell.date);
            matchingTemps.forEach(t => {
                cell.events.push({
                    id: `temp-${t.id}`,
                    type: 'temporary',
                    name: t.classroom_name,
                    time: `${formatTime12hr(t.start_time.slice(0, 5))} - ${formatTime12hr(t.end_time.slice(0, 5))}`,
                    date: cell.date,
                    classroom_id: t.classroom_id,
                    purpose: t.purpose,
                    lifecycle_status: t.lifecycle_status,
                    credit_treatment: t.credit_treatment
                });
            });

            // Sort cell events by time
            cell.events.sort((a: any, b: any) => a.time.localeCompare(b.time));
        });

        return cells;
    }, [calendarDate, classroomSchedules, temporaryClasses]);

    const handleEventClick = async (events: CalendarEvent[], dateStr: string) => {
        setSelectedDateStr(dateStr);
        setSelectedDateEvents(events);
        setSidePanelOpen(true);

        // Fetch students lists for each classroom in the clicked day
        const studentMap: Record<string, PanelStudent[]> = {};
        for (const evt of events) {
            if (evt.classroom_id) {
                if (evt.type === 'temporary') {
                    // For Special Sessions, fetch effective participants from session_student_overrides
                    try {
                        const res = await fetchEffectiveClassroomParticipants(supabaseAuth, evt.classroom_id, { date: dateStr });
                        studentMap[evt.classroom_id] = (res.students || []).map((s: any) => ({
                            id: s.student_id,
                            name: s.name || 'Student',
                            profile_pic_url: s.profile_pic_url || undefined
                        }));
                    } catch (pErr) {
                        console.error('Error fetching special session participants:', pErr);
                        studentMap[evt.classroom_id] = [];
                    }
                } else {
                    const { data } = await supabaseAuth
                        .from('classroom_students')
                        .select('student_id, joined_at, users!student_id(name, profile_pic_url, join_date, created_at, status)')
                        .eq('classroom_id', evt.classroom_id);
                    
                    studentMap[evt.classroom_id] = (data || [])
                        .filter((row: any) => isStudentOperationallyActive(row.users?.status) && isStudentEnrolledOnDate(row, dateStr))
                        .map((row: any) => ({
                            id: row.student_id,
                            name: row.users?.name || 'Student',
                            profile_pic_url: row.users?.profile_pic_url || undefined
                        }));
                }
            }
        }
        setPanelClassStudents(studentMap);
    };

    const filteredStudents = allStudents.filter(s => s.name.toLowerCase().includes(studentSearchQuery.toLowerCase()));

    if (loading) {
        return (
            <div className="flex h-screen bg-[#f8f8f6] dark:bg-[#1a1608] font-sans">
                <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />
                <div className="flex-1 flex items-center justify-center">
                    <Loader2 className="w-10 h-10 animate-spin text-[#ecb613]" />
                </div>
            </div>
        );
    }

    return (
        <div className="bg-[#f8f8f6] dark:bg-[#1a1608] text-slate-900 dark:text-slate-100 font-sans min-h-screen overflow-x-hidden">
            <div className="flex min-h-screen max-w-full overflow-x-hidden">
                <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />

                <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
                    <TeacherHeader 
                        title={isAdmin ? "Admin-dashboard" : "Dashboard Overview"} 
                        avatarUrl={teacherProfile?.profile_pic_url}
                        userName={teacherProfile?.name}
                    />

                    <div className="p-3 sm:p-5 lg:p-6 w-full flex-1">
                        <div className="max-w-[1680px] mx-auto w-full space-y-6 sm:space-y-8">
                        {/* Stats Widgets */}
                        <StatsSummary 
                            stats={stats} 
                            feesStats={feesStats} 
                            isAdmin={isAdmin} 
                        />

                        {/* Class Timings & Students Roster (Admin Only) */}
                        {isAdmin && (
                            <ClassTimingsTableWidget
                                classroomSchedules={classroomSchedules}
                                temporaryClasses={temporaryClasses}
                                classroomStudents={classroomStudents}
                                classroomStudentDetails={classroomStudentDetails}
                                tempClassOverrides={tempClassOverrides}
                                rescheduledOutByDateMap={rescheduledOutByDateMap}
                                classrooms={classrooms}
                                classroomHolidays={weekHolidays}
                                excusedByDateMap={excusedByDateMap}
                                currentTeacherId={teacherProfile?.id}
                                isAdmin={isAdmin}
                                teachers={teachers}
                                onClassroomLiveStatusChange={(classroomId, isLive, liveLink, startedAt) => {
                                    setClassrooms(prev => prev.map(c =>
                                        c.id === classroomId
                                            ? { ...c, is_live: isLive, live_meeting_link: liveLink, live_session_started_at: startedAt }
                                            : c
                                    ));
                                }}
                                onDataRefresh={() => {
                                    loadDashboardData();
                                }}
                            />
                        )}

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
                            {/* Main Content: Submissions, Announcements, Calendar, Messages */}
                            <section className="lg:col-span-2 space-y-6 sm:space-y-8 order-2 lg:order-1">
                                <SubmissionsWidget recentSubmissions={recentSubmissions} />
                                
                                <AnnouncementsWidget onAddAnnouncement={() => {}} />

                                <CalendarWidget 
                                    calendarDate={calendarDate}
                                    calendarMonth={calendarMonth}
                                    calendarDays={calendarDays}
                                    setCalendarDate={setCalendarDate}
                                    handleEventClick={handleEventClick}
                                />

                                <MessagesWidget 
                                    inquiries={inquiries}
                                    inquiriesLoading={inquiriesLoading}
                                />
                            </section>

                            {/* Sidebar Widgets: Today's Classes, Priority Tasks, Notebook */}
                            <section className="space-y-6 sm:space-y-8 order-1 lg:order-2">
                                <ClassesListWidget 
                                    upcomingClasses={upcomingClasses} 
                                    formatTime12hr={formatTime12hr} 
                                />

                                <PriorityTasksWidget 
                                    stats={stats} 
                                    forgottenClasses={forgottenClasses} 
                                    isAdmin={isAdmin}
                                    unassignedStudents={unassignedStudents}
                                    pendingLeaves={pendingLeaves}
                                    pendingPayments={pendingPayments}
                                    dueStudents={dueStudents}
                                    pendingSubmissionsList={pendingSubmissionsList}
                                />

                                <PersonalNotebookWidget 
                                    notes={notes}
                                    classrooms={classrooms}
                                    notesLoading={notesLoading}
                                    setNoteForm={setNoteForm}
                                    setShowNoteModal={setShowNoteModal}
                                    handleDeleteNote={handleDeleteNote}
                                />
                            </section>
                        </div>
                        </div>
                    </div>
                </main>
            </div>

            {/* Student Info Side Panel */}
            {sidePanelOpen && (
                <>
                    <div className="fixed inset-0 bg-black/30 z-40 backdrop-blur-sm" onClick={() => setSidePanelOpen(false)} />
                    <div className="fixed right-0 top-0 h-[100dvh] w-full sm:w-[450px] bg-white dark:bg-slate-900 z-50 shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col animate-in slide-in-from-right text-left">
                        <div className="p-4 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
                            <div>
                                <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">Classes for {selectedDateStr}</h3>
                                <p className="text-xs text-slate-500 mt-1">{selectedDateEvents.length} class(es) scheduled</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {isAdmin && (
                                    <button 
                                        onClick={() => {
                                            setTempModalDate(selectedDateStr);
                                            setTempSelectedStudents([]);
                                            setTempStudentMissedDates({});
                                            setTempForm({ 
                                                title: '', 
                                                start_time: '10:00', 
                                                end_time: '11:00', 
                                                classroom_id: '', 
                                                teacher_id: teacherProfile?.id || '', 
                                                delivery_format: 'offline',
                                                purpose: 'makeup',
                                                credit_treatment: 'makeup'
                                            });
                                            setStudentSearchQuery('');
                                            setShowTempModal(true);
                                        }} 
                                        className="p-2 bg-[#ecb613] hover:bg-[#ecb613]/90 text-slate-900 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                                        title="Create Special Session"
                                    >
                                        <Plus size={16} />
                                        <span className="hidden sm:inline text-xs">Special Session</span>
                                    </button>
                                )}
                                <button onClick={() => setSidePanelOpen(false)} className="size-8 flex items-center justify-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors">
                                    <X size={18} />
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                            {selectedDateEvents.length > 0 ? (
                                selectedDateEvents.map((evt, idx) => (
                                    <div key={idx} className="bg-slate-50 dark:bg-slate-800/40 rounded-xl p-4 border border-slate-100 dark:border-slate-800 space-y-4">
                                        <div className="flex justify-between items-start gap-2">
                                            <div>
                                                <h4 className="font-bold text-sm text-slate-900 dark:text-white">{evt.name}</h4>
                                                <p className="text-xs text-slate-500 mt-1 flex items-center gap-1"><Clock size={12} /> {evt.time}</p>
                                            </div>
                                            <div className="flex flex-col items-end gap-1 shrink-0">
                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                                                    evt.type === 'recurring'
                                                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                                                        : 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300'
                                                }`}>
                                                    {evt.type === 'recurring' ? 'Recurring' : `Special Session${evt.purpose ? ` • ${getSpecialSessionPurposeLabel(evt.purpose)}` : ''}`}
                                                </span>
                                                {evt.type === 'temporary' && evt.lifecycle_status && (
                                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${
                                                        evt.lifecycle_status === 'completed'
                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                                            : evt.lifecycle_status === 'cancelled'
                                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                                                            : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                                    }`}>
                                                        {evt.lifecycle_status}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="border-t border-slate-100 dark:border-slate-700/50 pt-3">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Student Roster</p>
                                            {evt.classroom_id && panelClassStudents[evt.classroom_id] && panelClassStudents[evt.classroom_id].length > 0 ? (
                                                <div className="grid grid-cols-2 gap-2">
                                                    {panelClassStudents[evt.classroom_id].map(s => (
                                                        <div key={s.id} className="flex items-center gap-2 p-1.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-150 dark:border-slate-800">
                                                            <div className="size-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 shadow-sm">
                                                                {s.profile_pic_url ? (
                                                                    <img src={s.profile_pic_url} alt={s.name} className="w-full h-full object-cover rounded-full" />
                                                                ) : (
                                                                    <span className="text-[9px] font-bold">{s.name.charAt(0)}</span>
                                                                )}
                                                            </div>
                                                            <span className="text-xs font-medium truncate">{s.name}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-[10px] text-slate-400 text-center py-2 italic font-medium">No students enrolled yet.</p>
                                            )}
                                        </div>

                                        {/* Class Actions */}
                                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                                            {evt.classroom_id && (
                                                <Link
                                                    href={`/teacher-dashboard/classrooms/${evt.classroom_id}`}
                                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 transition-colors"
                                                >
                                                    <ExternalLink size={13} />
                                                    Open Session
                                                </Link>
                                            )}
                                            {evt.type === 'temporary' && evt.classroom_id && (isAdmin || isTeacher) && evt.lifecycle_status !== 'cancelled' && (
                                                <>
                                                    <button
                                                        onClick={() => handleOpenEditSpecialSession(evt)}
                                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/40 transition-colors"
                                                    >
                                                        <Edit3 size={13} />
                                                        Edit Session
                                                    </button>
                                                    {evt.lifecycle_status !== 'completed' && (
                                                        <button
                                                            onClick={() => handleMarkSessionCompleted(evt.classroom_id!)}
                                                            disabled={actionLoading}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50"
                                                        >
                                                            <CheckCircle2 size={13} />
                                                            Mark Completed
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => handleCancelSpecialSession(evt.classroom_id!)}
                                                        disabled={actionLoading}
                                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-100 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-900/40 transition-colors disabled:opacity-50"
                                                    >
                                                        <XCircle size={13} />
                                                        Cancel Session
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-center py-12">
                                    <Calendar size={48} className="mx-auto text-slate-200 mb-4" />
                                    <p className="text-sm font-medium text-slate-500">No classes scheduled for this day.</p>
                                    {isAdmin && (
                                        <button 
                                            onClick={() => {
                                                setTempModalDate(selectedDateStr);
                                                setTempSelectedStudents([]);
                                                setTempStudentMissedDates({});
                                                setTempForm({ 
                                                    title: '', 
                                                    start_time: '10:00', 
                                                    end_time: '11:00', 
                                                    classroom_id: '', 
                                                    teacher_id: teacherProfile?.id || '', 
                                                    delivery_format: 'offline',
                                                    purpose: 'makeup',
                                                    credit_treatment: 'makeup'
                                                });
                                                setStudentSearchQuery('');
                                                setShowTempModal(true);
                                            }}
                                            className="mt-4 text-xs font-bold text-[#ecb613] hover:underline"
                                        >
                                            + Schedule a Special Session
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}

            {/* Create Special Session Modal */}
            {showTempModal && (
                <>
                    <div className="fixed inset-0 bg-black/40 z-50 backdrop-blur-sm" onClick={() => { setShowTempModal(false); setStudentSearchQuery(''); }} />
                    <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94%] max-w-[480px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 z-[60] p-4 sm:p-6 text-left flex flex-col max-h-[90dvh] overflow-hidden">
                        <div className="flex items-center justify-between mb-4 shrink-0 pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div>
                                <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">Create Special Session</h3>
                                <p className="text-xs text-slate-500 mt-0.5">Date: <span className="font-semibold text-slate-700 dark:text-slate-300">{tempModalDate}</span></p>
                            </div>
                            <button onClick={() => { setShowTempModal(false); setTempSelectedStudents([]); setTempStudentMissedDates({}); setStudentSearchQuery(''); }} className="size-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="overflow-y-auto flex-1 pr-1 -mr-1 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Name</label>
                                <input
                                    type="text"
                                    value={tempForm.title}
                                    onChange={e => setTempForm({ ...tempForm, title: e.target.value })}
                                    placeholder="e.g. Makeup Session - Raag Yaman"
                                    className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                />
                            </div>

                            {isAdmin && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Instructor (Teacher)</label>
                                    <select
                                        required
                                        value={tempForm.teacher_id}
                                        onChange={e => setTempForm({ ...tempForm, teacher_id: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="">Select an Instructor</option>
                                        {teachers.map(t => (
                                            <option key={t.id} value={t.id}>{t.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Start Time</label>
                                    <input
                                        type="time"
                                        value={tempForm.start_time}
                                        onChange={e => {
                                            const newStart = e.target.value;
                                            setTempForm(prev => ({
                                                ...prev,
                                                start_time: newStart,
                                                end_time: addOneHour(newStart)
                                            }));
                                        }}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">End Time</label>
                                    <input
                                        type="time"
                                        value={tempForm.end_time}
                                        onChange={e => setTempForm(prev => ({ ...prev, end_time: e.target.value }))}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Delivery Format</label>
                                <div className="flex gap-3">
                                    {(['offline', 'online'] as const).map(df => (
                                        <button
                                            key={df}
                                            type="button"
                                            onClick={() => setTempForm({ ...tempForm, delivery_format: df })}
                                            className={`flex-1 py-2.5 px-3 border rounded-xl font-bold text-xs transition-all cursor-pointer text-center ${tempForm.delivery_format === df ? (df === 'online' ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400' : 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400') : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                        >
                                            {df === 'online' ? 'Online' : 'Offline (In-Person)'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Purpose</label>
                                    <select
                                        value={tempForm.purpose}
                                        onChange={e => {
                                            const p = e.target.value as SpecialSessionPurpose;
                                            setTempForm({
                                                ...tempForm,
                                                purpose: p,
                                                credit_treatment: getDefaultCreditTreatment(p)
                                            });
                                        }}
                                        className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="makeup">Makeup Class</option>
                                        <option value="extra_class">Extra Class</option>
                                        <option value="revision">Revision Session</option>
                                        <option value="practice">Guided Practice</option>
                                        <option value="other">Other / Masterclass</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Fee / Credit Treatment</label>
                                    <select
                                        value={tempForm.credit_treatment}
                                        onChange={e => setTempForm({ ...tempForm, credit_treatment: e.target.value as SpecialSessionCreditTreatment })}
                                        className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="makeup">Makeup (No extra credit)</option>
                                        <option value="complimentary">Complimentary (Free)</option>
                                        <option value="consume_credit">Consume Credit / Bill Fee</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Select Students ({tempSelectedStudents.length})</label>
                                <div className="relative mb-2">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 size-4" />
                                    <input
                                        type="text"
                                        value={studentSearchQuery}
                                        onChange={e => setStudentSearchQuery(e.target.value)}
                                        placeholder="Search students..."
                                        className="w-full pl-9 pr-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                                <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 space-y-1.5 bg-slate-50 dark:bg-slate-850/50">
                                    {filteredStudents.length > 0 ? filteredStudents.map(s => {
                                        const isSelected = tempSelectedStudents.includes(s.id);
                                        return (
                                            <div key={s.id} className="p-2 bg-white dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-700/60">
                                                <label className="flex items-center gap-2.5 cursor-pointer">
                                                    <input 
                                                        type="checkbox" 
                                                        checked={isSelected}
                                                        onChange={(e) => {
                                                            if (e.target.checked) setTempSelectedStudents(prev => [...prev, s.id]);
                                                            else {
                                                                setTempSelectedStudents(prev => prev.filter(id => id !== s.id));
                                                                setTempStudentMissedDates(prev => {
                                                                    const next = { ...prev };
                                                                    delete next[s.id];
                                                                    return next;
                                                                });
                                                            }
                                                        }}
                                                        className="w-4 h-4 rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]"
                                                    />
                                                    <span className="text-xs font-medium">{s.name}</span>
                                                </label>
                                                {isSelected && tempForm.purpose === 'makeup' && (
                                                    <div className="mt-2 pl-6">
                                                        <label className="block text-[10px] font-semibold text-slate-400 uppercase">Missed Class Date (Optional)</label>
                                                        <input
                                                            type="date"
                                                            value={tempStudentMissedDates[s.id] || ''}
                                                            onChange={e => setTempStudentMissedDates(prev => ({ ...prev, [s.id]: e.target.value }))}
                                                            className="mt-0.5 w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 outline-none focus:ring-1 focus:ring-[#ecb613]"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    }) : (
                                        <p className="text-xs text-slate-500 p-2 text-center">No students found.</p>
                                    )}
                                </div>
                            </div>

                            <button
                                onClick={handleCreateTempClass}
                                disabled={actionLoading}
                                className="mt-4 w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg shadow-orange-500/20 text-sm shrink-0 flex items-center justify-center gap-2"
                            >
                                {actionLoading && <Loader2 className="animate-spin size-4" />}
                                Create Special Session
                            </button>
                        </div>
                    </div>
                </>
            )}

            {/* Edit Special Session Modal */}
            {showEditTempModal && editingSpecialSession && (
                <>
                    <div className="fixed inset-0 bg-black/40 z-50 backdrop-blur-sm" onClick={() => setShowEditTempModal(false)} />
                    <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94%] max-w-[480px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 z-[60] p-4 sm:p-6 text-left flex flex-col max-h-[90dvh] overflow-hidden">
                        <div className="flex items-center justify-between mb-4 shrink-0 pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div>
                                <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">Edit Special Session</h3>
                                <p className="text-xs text-slate-500 mt-0.5">Modify session details and roster</p>
                            </div>
                            <button onClick={() => setShowEditTempModal(false)} className="size-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="overflow-y-auto flex-1 pr-1 -mr-1 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Name</label>
                                <input
                                    type="text"
                                    value={editingSpecialSession.name}
                                    onChange={e => setEditingSpecialSession({ ...editingSpecialSession, name: e.target.value })}
                                    className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Date</label>
                                    <input
                                        type="date"
                                        value={editingSpecialSession.classDate}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, classDate: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Status</label>
                                    <select
                                        value={editingSpecialSession.lifecycleStatus}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, lifecycleStatus: e.target.value as SpecialSessionLifecycleStatus })}
                                        className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="scheduled">Scheduled</option>
                                        <option value="active">Active / In Progress</option>
                                        <option value="completed">Completed</option>
                                        <option value="cancelled">Cancelled</option>
                                    </select>
                                </div>
                            </div>

                            {isAdmin && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Instructor (Teacher)</label>
                                    <select
                                        value={editingSpecialSession.teacherId}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, teacherId: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="">Select an Instructor</option>
                                        {teachers.map(t => (
                                            <option key={t.id} value={t.id}>{t.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Start Time</label>
                                    <input
                                        type="time"
                                        value={editingSpecialSession.startTime}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, startTime: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">End Time</label>
                                    <input
                                        type="time"
                                        value={editingSpecialSession.endTime}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, endTime: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Delivery Format</label>
                                <div className="flex gap-3">
                                    {(['offline', 'online'] as const).map(df => (
                                        <button
                                            key={df}
                                            type="button"
                                            onClick={() => setEditingSpecialSession({ ...editingSpecialSession, deliveryFormat: df })}
                                            className={`flex-1 py-2.5 px-3 border rounded-xl font-bold text-xs transition-all cursor-pointer text-center ${editingSpecialSession.deliveryFormat === df ? (df === 'online' ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400' : 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400') : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                        >
                                            {df === 'online' ? 'Online' : 'Offline (In-Person)'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Purpose</label>
                                    <select
                                        value={editingSpecialSession.purpose}
                                        onChange={e => {
                                            const p = e.target.value as SpecialSessionPurpose;
                                            setEditingSpecialSession({
                                                ...editingSpecialSession,
                                                purpose: p,
                                                creditTreatment: getDefaultCreditTreatment(p)
                                            });
                                        }}
                                        className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="makeup">Makeup Class</option>
                                        <option value="extra_class">Extra Class</option>
                                        <option value="revision">Revision Session</option>
                                        <option value="practice">Guided Practice</option>
                                        <option value="other">Other / Masterclass</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Fee / Credit Treatment</label>
                                    <select
                                        value={editingSpecialSession.creditTreatment}
                                        onChange={e => setEditingSpecialSession({ ...editingSpecialSession, creditTreatment: e.target.value as SpecialSessionCreditTreatment })}
                                        className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    >
                                        <option value="makeup">Makeup (No extra credit)</option>
                                        <option value="complimentary">Complimentary (Free)</option>
                                        <option value="consume_credit">Consume Credit / Bill Fee</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Assigned Students ({editingSpecialSession.selectedStudents.length})</label>
                                <div className="relative mb-2">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 size-4" />
                                    <input
                                        type="text"
                                        value={editStudentSearchQuery}
                                        onChange={e => setEditStudentSearchQuery(e.target.value)}
                                        placeholder="Search students..."
                                        className="w-full pl-9 pr-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                    />
                                </div>
                                <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 space-y-1.5 bg-slate-50 dark:bg-slate-850/50">
                                    {allStudents.filter(s => s.name.toLowerCase().includes(editStudentSearchQuery.toLowerCase())).map(s => {
                                        const isSelected = editingSpecialSession.selectedStudents.includes(s.id);
                                        return (
                                            <div key={s.id} className="p-2 bg-white dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-700/60">
                                                <label className="flex items-center gap-2.5 cursor-pointer">
                                                    <input 
                                                        type="checkbox" 
                                                        checked={isSelected}
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setEditingSpecialSession({
                                                                    ...editingSpecialSession,
                                                                    selectedStudents: [...editingSpecialSession.selectedStudents, s.id]
                                                                });
                                                            } else {
                                                                const nextMissed = { ...editingSpecialSession.studentMissedDates };
                                                                delete nextMissed[s.id];
                                                                setEditingSpecialSession({
                                                                    ...editingSpecialSession,
                                                                    selectedStudents: editingSpecialSession.selectedStudents.filter(id => id !== s.id),
                                                                    studentMissedDates: nextMissed
                                                                });
                                                            }
                                                        }}
                                                        className="w-4 h-4 rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]"
                                                    />
                                                    <span className="text-xs font-medium">{s.name}</span>
                                                </label>
                                                {isSelected && editingSpecialSession.purpose === 'makeup' && (
                                                    <div className="mt-2 pl-6">
                                                        <label className="block text-[10px] font-semibold text-slate-400 uppercase">Missed Class Date (Optional)</label>
                                                        <input
                                                            type="date"
                                                            value={editingSpecialSession.studentMissedDates[s.id] || ''}
                                                            onChange={e => setEditingSpecialSession({
                                                                ...editingSpecialSession,
                                                                studentMissedDates: {
                                                                    ...editingSpecialSession.studentMissedDates,
                                                                    [s.id]: e.target.value
                                                                }
                                                            })}
                                                            className="mt-0.5 w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 outline-none focus:ring-1 focus:ring-[#ecb613]"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <button
                                onClick={handleSaveEditSpecialSession}
                                disabled={actionLoading}
                                className="mt-4 w-full py-3 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg shadow-amber-500/20 text-sm shrink-0 flex items-center justify-center gap-2"
                            >
                                {actionLoading && <Loader2 className="animate-spin size-4" />}
                                Save Changes
                            </button>
                        </div>
                    </div>
                </>
            )}

            {/* Note Editor Modal */}
            {showNoteModal && (
                <>
                    <div className="fixed inset-0 bg-black/40 z-50 backdrop-blur-sm" onClick={() => setShowNoteModal(false)} />
                    <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[90%] max-w-[450px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 z-[60] p-6 animate-in fade-in zoom-in duration-200 text-left flex flex-col max-h-[90vh] overflow-hidden">
                        <div className="flex items-center justify-between mb-6 shrink-0">
                            <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">{noteForm.id ? 'Edit Idea / Note' : 'Add New Idea / Note'}</h3>
                            <button onClick={() => setShowNoteModal(false)} className="size-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                                <X size={18} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveNote} className="space-y-4 overflow-y-auto flex-1 pr-1 -mr-1">
                            <div>
                                <label className="block text-xs font-bold text-slate-505 uppercase tracking-wider mb-1.5">Note Title</label>
                                <input
                                    type="text"
                                    required
                                    value={noteForm.title}
                                    onChange={e => setNoteForm({ ...noteForm, title: e.target.value })}
                                    placeholder="e.g. Concert preparation ideas"
                                    className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-505 uppercase tracking-wider mb-1.5">Note Content</label>
                                <textarea
                                    value={noteForm.content}
                                    onChange={e => setNoteForm({ ...noteForm, content: e.target.value })}
                                    placeholder="Compose your thoughts, plans, or guidelines..."
                                    rows={4}
                                    className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none resize-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-550 uppercase tracking-wider mb-1.5">Select Classroom</label>
                                <select
                                    required
                                    value={noteForm.classroom_id}
                                    onChange={e => setNoteForm({ ...noteForm, classroom_id: e.target.value })}
                                    className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-850 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none"
                                >
                                    <option value="" disabled>-- Select Classroom --</option>
                                    {classrooms.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-505 uppercase tracking-wider mb-2">Color Theme</label>
                                <div className="flex gap-4">
                                    {[
                                        { name: 'yellow', colorClass: 'bg-yellow-400 border-yellow-500' },
                                        { name: 'blue', colorClass: 'bg-blue-400 border-blue-500' },
                                        { name: 'green', colorClass: 'bg-emerald-400 border-emerald-500' },
                                        { name: 'pink', colorClass: 'bg-pink-400 border-pink-500' }
                                    ].map(colorOpt => (
                                        <button
                                            key={colorOpt.name}
                                            type="button"
                                            onClick={() => setNoteForm({ ...noteForm, color: colorOpt.name })}
                                            className={`size-8 rounded-full border-2 transition-all ${colorOpt.colorClass} ${
                                                noteForm.color === colorOpt.name ? 'ring-2 ring-slate-800 dark:ring-white scale-110 shadow-md' : 'opacity-80'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                            <button
                                type="submit"
                                disabled={isSavingNote}
                                className="mt-6 w-full py-3 bg-[#ecb613] hover:bg-[#ecb613]/90 text-slate-900 font-bold rounded-xl transition-all shadow-lg shadow-[#ecb613]/20 text-sm flex items-center justify-center gap-2 shrink-0"
                            >
                                {isSavingNote && <Loader2 className="w-4 h-4 animate-spin" />}
                                {noteForm.id ? 'Update Note' : 'Save Note'}
                            </button>
                        </form>
                    </div>
                </>
            )}

            {/* Mandatory Profile Completion Modal */}
            {showProfilePromptModal && (
                <>
                    <div className="fixed inset-0 bg-black/65 z-[200] backdrop-blur-sm" />
                    <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] max-w-[460px] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 z-[210] p-6 sm:p-8 animate-in fade-in zoom-in duration-200 text-left">
                        <div className="flex flex-col items-center text-center mb-6">
                            <div className="size-14 rounded-2xl bg-amber-500/10 text-[#d97706] dark:text-amber-400 flex items-center justify-center mb-3 border border-amber-500/20">
                                <span className="material-symbols-outlined text-3xl">account_circle</span>
                            </div>
                            <h3 className="font-extrabold text-lg text-slate-900 dark:text-white">Profile Photo & Phone Required</h3>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                                As an {isAdmin ? 'Administrator' : 'Instructor'} at Krishna Flute Academy, you must upload your profile photo and provide a valid phone number.
                            </p>
                        </div>

                        {profilePromptError && (
                            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
                                <span className="material-symbols-outlined text-base shrink-0">error</span>
                                <span className="leading-snug">{profilePromptError}</span>
                            </div>
                        )}

                        <div className="space-y-5">
                            {/* Photo Upload */}
                            <div className="flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700/60">
                                <div className="size-24 rounded-2xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center overflow-hidden border-2 border-amber-500/30 mb-3 relative shadow-inner">
                                    {profilePromptPicUrl ? (
                                        <img src={profilePromptPicUrl} alt="Preview" className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="material-symbols-outlined text-4xl text-slate-400">person</span>
                                    )}
                                    {isUploadingPromptPic && (
                                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white backdrop-blur-3xs">
                                            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                                        </div>
                                    )}
                                </div>
                                <label className="px-4 py-2.5 bg-[#ecb613] hover:bg-amber-500 text-slate-950 rounded-xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5 shadow-sm active:scale-95">
                                    <span className="material-symbols-outlined text-base">upload</span>
                                    <span>{profilePromptPicUrl ? 'Change Profile Photo *' : 'Upload Profile Photo *'}</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        disabled={isUploadingPromptPic}
                                        onChange={async (e) => {
                                            const file = e.target.files?.[0];
                                            if (!file || !teacherProfile?.id) return;
                                            const fileExt = file.name.split('.').pop()?.toLowerCase();
                                            if (!['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(fileExt || '')) {
                                                setProfilePromptError('Please upload a valid image file (JPG, PNG, WebP).');
                                                return;
                                            }
                                            if (file.size > 5 * 1024 * 1024) {
                                                setProfilePromptError('Image size should be less than 5MB.');
                                                return;
                                            }
                                            setIsUploadingPromptPic(true);
                                            setProfilePromptError('');
                                            try {
                                                const filePath = `avatars/${teacherProfile.id}-${Date.now()}.${fileExt}`;
                                                const { error: uploadErr } = await supabaseAuth.storage
                                                    .from('gallery')
                                                    .upload(filePath, file, { cacheControl: '3600', upsert: true });
                                                if (uploadErr) throw uploadErr;
                                                const { data: { publicUrl } } = supabaseAuth.storage.from('gallery').getPublicUrl(filePath);
                                                
                                                // Save pic URL to state & database immediately
                                                const { error: dbErr } = await supabaseAuth
                                                    .from('users')
                                                    .update({ profile_pic_url: publicUrl })
                                                    .eq('id', teacherProfile.id);
                                                if (dbErr) throw dbErr;

                                                setProfilePromptPicUrl(publicUrl);
                                                showToast('Photo uploaded & saved successfully!', 'success');
                                            } catch (err: any) {
                                                console.error('Error uploading photo:', err);
                                                setProfilePromptError(err.message || 'Failed to upload photo.');
                                            } finally {
                                                setIsUploadingPromptPic(false);
                                            }
                                        }}
                                    />
                                </label>
                                <p className="text-[10px] text-slate-400 font-semibold mt-2">Supports JPG, PNG, WebP. Max size 5MB. Mandatory field.</p>
                            </div>

                            {/* Phone Input */}
                            <div className="space-y-1.5">
                                <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                                    Phone Number <span className="text-rose-500">*</span>
                                </label>
                                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 focus-within:border-amber-500 transition-colors shadow-2xs">
                                    <span className="material-symbols-outlined text-slate-400 text-lg select-none">call</span>
                                    <input
                                        type="tel"
                                        value={profilePromptPhone}
                                        onChange={(e) => setProfilePromptPhone(e.target.value)}
                                        placeholder="Enter 10-digit phone number"
                                        className="w-full bg-transparent border-none outline-none text-sm font-semibold text-slate-800 dark:text-white placeholder:text-slate-400"
                                    />
                                </div>
                            </div>

                            {/* Save Button */}
                            <button
                                onClick={async () => {
                                    if (!profilePromptPicUrl) {
                                        setProfilePromptError('Profile Photo is a mandatory required field. Please upload your profile photo.');
                                        return;
                                    }
                                    const cleanPhone = profilePromptPhone.trim();
                                    const digits = cleanPhone.replace(/\D/g, '');
                                    if (!cleanPhone || digits.length < 10) {
                                        setProfilePromptError('Phone Number is mandatory. Please enter a valid 10-digit phone number.');
                                        return;
                                    }
                                    setIsSavingProfilePrompt(true);
                                    setProfilePromptError('');
                                    try {
                                        const { error } = await supabaseAuth
                                            .from('users')
                                            .update({
                                                profile_pic_url: profilePromptPicUrl,
                                                phone: cleanPhone
                                            })
                                            .eq('id', teacherProfile!.id);
                                        if (error) throw error;
                                        showToast('Profile details updated successfully!', 'success');
                                        setShowProfilePromptModal(false);
                                        await loadDashboardData();
                                    } catch (err: any) {
                                        console.error('Error saving profile prompt:', err);
                                        setProfilePromptError(err.message || 'Failed to save profile.');
                                    } finally {
                                        setIsSavingProfilePrompt(false);
                                    }
                                }}
                                disabled={isSavingProfilePrompt || isUploadingPromptPic}
                                className="w-full py-3.5 bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-black rounded-xl transition-all shadow-md shadow-amber-500/20 text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-98"
                            >
                                {isSavingProfilePrompt ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Saving Profile...</span>
                                    </>
                                ) : (
                                    <span>Save & Complete Profile</span>
                                )}
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
