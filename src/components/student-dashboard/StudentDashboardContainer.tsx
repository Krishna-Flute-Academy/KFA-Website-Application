'use client';

import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabaseAuth } from '../../lib/supabase-auth';
import {
    Loader2, BookOpen, Calendar, Mail, FileText, CheckCircle,
    Clock, Video, Play, Music, Award, Users, Search, PlayCircle,
    Send, X, ClipboardList, Info, BarChart2, Plus, Volume2,
    HelpCircle, ChevronRight, Download, LogOut, Check, Menu,
    Sparkles, AlertTriangle, AlertCircle, CreditCard, Scroll, User, ArrowRight, Copy, Globe
} from 'lucide-react';
import dynamic from 'next/dynamic';

const PracticeSuiteModal = dynamic(() => import('../PracticeSuiteModal'), { ssr: false });
const FluteTunerModal = dynamic(() => import('../tools/tuner/FluteTunerModal'), { ssr: false });
const SurToNotationModal = dynamic(() => import('../tools/sur-to-notation/SurToNotationModal'), { ssr: false });

const OverviewTab = dynamic(() => import('./OverviewTab'), { ssr: false });
const CurriculumTab = dynamic(() => import('./CurriculumTab'), { ssr: false });
const TasksTab = dynamic(() => import('./TasksTab'), { ssr: false });
const MessagesTab = dynamic(() => import('./MessagesTab'), { ssr: false });
const AttendanceTab = dynamic(() => import('./AttendanceTab'), { ssr: false });
const LibraryTab = dynamic(() => import('./LibraryTab'), { ssr: false });
const ClassroomTab = dynamic(() => import('./ClassroomTab'), { ssr: false });
const FeesTab = dynamic(() => import('./FeesTab'), { ssr: false });
const PoliciesTab = dynamic(() => import('./PoliciesTab'), { ssr: false });
// Note: task reminders are triggered via the API route to avoid client-side Supabase auth issues
const AcademyPolicies = dynamic(() => import('../AcademyPolicies'), { ssr: false });
const SettingsTab = dynamic(() => import('./SettingsTab'), { ssr: false });
const MentorHubTab = dynamic(() => import('./MentorHubTab'), { ssr: false });
const HowToGuideViewer = dynamic(() => import('../HowToGuideViewer'), { ssr: false });
import SubmitTaskModal from './SubmitTaskModal';
import SecureCurriculumMaterial from '../SecureCurriculumMaterial';
import BlogNotification from './BlogNotification';
import { getStudentFeeStatus, calculateAuthoritativeFeeStatus } from '../../lib/fee-utils';
import { htmlToPlainText, truncatePlainText } from '../../lib/text-utils';
import ProfileCompletionModal from '../common/ProfileCompletionModal';
import ForcePasswordChangeModal from '../common/ForcePasswordChangeModal';
import { INITIAL_MODULES } from '../../../app/teacher-dashboard/inventory/initial-data';
import { getStudentAccess } from '../../lib/student-lifecycle';
import { fetchEffectiveClassroomParticipants } from '../../lib/classroom-participants';
import { trackToolEvent } from '../../lib/analytics';
import { resolveClassroomMeetingInfo } from '../../lib/meeting-utils';
import { parseModuleCategory } from '../../lib/curriculum-media';

interface StudentProfile {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    level?: string;
    profile_pic_url?: string;
    role?: string;
    teacher_id?: string | null;
    fees_basis?: 'monthly' | 'class' | null;
    fees_amount?: number | null;
    fees_classes_paid?: number | null;
    fees_collection_date?: number | null;
    status?: string;
}

interface EnrichedAssignment {
    id: string;
    title: string;
    description?: string;
    due_date?: string;
    file_url?: string | null;
    file_name?: string | null;
    file_size?: number | null;
    status: 'pending' | 'submitted' | 'reviewed' | 'approved';
    score?: number | null;
    proficiency_level?: string | null;
    feedback_text?: string | null;
    video_url?: string | null;
    submitted_at?: string | null;
    created_at?: string;
    classroom_id?: string;
    classroom_name?: string;
}

interface ClassroomInfo {
    id: string;
    name: string;
    type?: string;
    teacher_id?: string;
    teacher_name?: string;
    teacher_email?: string;
    description?: string;
    is_live?: boolean;
    live_meeting_link?: string | null;
    live_session_started_at?: string | null;
    live_classroom_name?: string | null;
}

interface Classmate {
    id: string;
    name: string;
    level: string;
    profile_pic_url: string | null;
}

interface AttendanceRecord {
    id: string;
    date: string;
    status: 'present' | 'absent' | 'late' | 'excused';
    classroom_id?: string;
    on_behalf_of_date?: string | null;
}

interface Broadcast {
    id: string;
    channel: string;
    subject: string;
    content: string;
    audio_attachment?: string | null;
    created_at: string;
    sender?: {
        name: string;
        role: string;
    } | null;
}

interface ClassNote {
    id: string;
    classroom_id: string;
    title: string;
    content?: string;
    file_url?: string;
    file_name?: string;
    file_size?: number;
    color?: string;
    created_at: string;
    classroom_name?: string;
    classroom_status?: string;
}

/**
 * StudentDashboardContainer is the master state and layout container for the student portal.
 * It manages page routing, authentication callback checks, state syncing with Supabase,
 * and distributes props down to contextual tabs.
 */
export default function StudentDashboardContainer() {
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [profile, setProfile] = useState<StudentProfile | null>(null);
    const [payments, setPayments] = useState<any[]>([]);
    const [feeDataLoaded, setFeeDataLoaded] = useState(false);
    const [classroom, setClassroom] = useState<ClassroomInfo | null>(null);
    const [classmates, setClassmates] = useState<Classmate[]>([]);
    const [assignments, setAssignments] = useState<EnrichedAssignment[]>([]);
    const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
    const [sessionLogs, setSessionLogs] = useState<any[]>([]);
    const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
    const [classNotes, setClassNotes] = useState<ClassNote[]>([]);

    // Classroom schedules & direct messaging states
    const [batchSchedules, setBatchSchedules] = useState<any[]>([]);
    const [makeupSchedules, setMakeupSchedules] = useState<any[]>([]);
    const [directMessages, setDirectMessages] = useState<any[]>([]);
    const [classroomMessages, setClassroomMessages] = useState<any[]>([]);
    const [isSendingClassroomMessage, setIsSendingClassroomMessage] = useState(false);
    const [admins, setAdmins] = useState<any[]>([]);
    const [activeRooms, setActiveRooms] = useState<any[]>([]);
    const [memberClassroomIds, setMemberClassroomIds] = useState<string[]>([]);

    // ── Two-Layer Live Class States ──
    const [dismissedPopupSessionKey, setDismissedPopupSessionKey] = useState<string | null>(null);
    const [copiedMeetingLink, setCopiedMeetingLink] = useState(false);

    // Central student lifecycle access rules
    const lifecycleAccess = useMemo(() => {
        return getStudentAccess(profile?.status);
    }, [profile?.status]);

    const getLocalDateString = useCallback((d: Date = new Date()) => {
        const yr = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        return `${yr}-${mo}-${da}`;
    }, []);

    const isRoomLiveEligibleForStudent = useCallback((room: any, overridesList: any[], memberIds: string[]) => {
        if (!room || !room.is_live) return false;
        const info = resolveClassroomMeetingInfo(room);
        if (!info.effectiveMeetingLink) return false;

        // Permanent members always get live access to their enrolled classroom
        if (memberIds.includes(room.id)) return true;

        const inactiveStatuses = new Set(['cancelled', 'expired', 'forfeited']);
        const roomOverrides = (overridesList || []).filter(
            (o: any) => o.target_classroom_id === room.id && !inactiveStatuses.has((o.booking_status || '').toLowerCase())
        );
        if (roomOverrides.length === 0) return false;

        // Special / temporary sessions: any active override grants live access
        if (room.type === 'temporary') return true;

        // Permanent classroom makeup guest: grant live access only for today's / session date's override
        const todayStr = getLocalDateString();
        const startedDateStr = room.live_session_started_at
            ? getLocalDateString(new Date(room.live_session_started_at))
            : todayStr;
        return roomOverrides.some((o: any) => o.override_date === todayStr || o.override_date === startedDateStr);
    }, [getLocalDateString]);

    // Active live classroom resolution across student's primary/overridden classrooms
    const liveClassroom = useMemo(() => {
        if (!lifecycleAccess.canAccessLiveClass) return null;
        const onlineRoom = (activeRooms || []).find(r =>
            isRoomLiveEligibleForStudent(r, makeupSchedules, memberClassroomIds)
        ) || (classroom && isRoomLiveEligibleForStudent(classroom, makeupSchedules, memberClassroomIds) ? classroom : null);
        return onlineRoom || null;
    }, [activeRooms, classroom, lifecycleAccess.canAccessLiveClass, isRoomLiveEligibleForStudent, makeupSchedules, memberClassroomIds]);

    // Unique session key for current live class session
    const liveSessionKey = useMemo(() => {
        if (!liveClassroom) return null;
        return `${liveClassroom.id}_${liveClassroom.live_session_started_at || 'active'}`;
    }, [liveClassroom]);

    // Popup dismissal check for this session
    const isPopupDismissedForSession = useMemo(() => {
        if (!liveSessionKey) return true;
        if (dismissedPopupSessionKey === liveSessionKey) return true;
        if (typeof window !== 'undefined') {
            return sessionStorage.getItem(`kfa_dismissed_live_popup_${liveSessionKey}`) === 'true';
        }
        return false;
    }, [liveSessionKey, dismissedPopupSessionKey]);

    const showLiveClassPopup = Boolean(liveClassroom && !isPopupDismissedForSession);

    const handleDismissLivePopup = useCallback(() => {
        if (liveSessionKey && typeof window !== 'undefined') {
            sessionStorage.setItem(`kfa_dismissed_live_popup_${liveSessionKey}`, 'true');
        }
        if (liveSessionKey) {
            setDismissedPopupSessionKey(liveSessionKey);
        }
    }, [liveSessionKey]);

    const [notifications, setNotifications] = useState<any[]>([]);
    const [showNotificationsDropdown, setShowNotificationsDropdown] = useState(false);
    const [pushPermission, setPushPermission] = useState<boolean | null>(null);
    const notifDropdownRef = useRef<HTMLDivElement>(null);
    const refreshDataRef = useRef<() => Promise<void>>(null as any);
    const lastRefreshAtRef = useRef<number>(Date.now());
    const isRefreshingRef = useRef<boolean>(false);
    const classroomIdsRef = useRef<string[]>([]);
    const audioCtxRef = useRef<any>(null);
    useEffect(() => {
        refreshDataRef.current = refreshData;
    });

    // Mobile Audio Unlock: Create AudioContext on first user interaction so it isn't blocked by mobile browsers
    useEffect(() => {
        const unlockAudio = () => {
            if (!audioCtxRef.current) {
                const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
                if (AudioContext) {
                    audioCtxRef.current = new AudioContext();
                    // Resume state if suspended
                    if (audioCtxRef.current.state === 'suspended') {
                        audioCtxRef.current.resume();
                    }
                }
            }
            window.removeEventListener('touchstart', unlockAudio);
            window.removeEventListener('click', unlockAudio);
        };
        window.addEventListener('touchstart', unlockAudio, { once: true });
        window.addEventListener('click', unlockAudio, { once: true });
        return () => {
            window.removeEventListener('touchstart', unlockAudio);
            window.removeEventListener('click', unlockAudio);
        };
    }, []);

    // Curriculum states
    const [courseCategories, setCourseCategories] = useState<any[]>([]);
    const [courseModules, setCourseModules] = useState<any[]>([]);
    const [courseChapters, setCourseChapters] = useState<any[]>([]);
    const [courseLessons, setCourseLessons] = useState<any[]>([]);
    const [studentProgress, setStudentProgress] = useState<any[]>([]);
    const [studentAllocations, setStudentAllocations] = useState<any[]>([]);
    const [selectedTopic, setSelectedTopic] = useState<any | null>(null);
    const [showMaterialPopup, setShowMaterialPopup] = useState(false);
    const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
    const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
    const [studentSpotlights, setStudentSpotlights] = useState<{ teacherSpotlight: any | null; studentSpotlight: any | null }>({ teacherSpotlight: null, studentSpotlight: null });
    const [lessonDescriptions, setLessonDescriptions] = useState<Record<string, string>>({});
    const [loadingDescriptionLessonId, setLoadingDescriptionLessonId] = useState<string | null>(null);
    const [descriptionErrorLessonId, setDescriptionErrorLessonId] = useState<string | null>(null);

    // Lazy load lesson description on-demand with in-memory session caching
    const fetchLessonDescription = useCallback(async (lessonId: string) => {
        if (!lessonId) return;
        if (lessonDescriptions[lessonId] !== undefined) return;

        setLoadingDescriptionLessonId(lessonId);
        setDescriptionErrorLessonId(null);
        try {
            const { data, error } = await supabaseAuth
                .from('course_lessons')
                .select('description')
                .eq('id', lessonId)
                .maybeSingle();

            if (error) throw error;
            setLessonDescriptions(prev => ({
                ...prev,
                [lessonId]: data?.description || ''
            }));
        } catch (err: any) {
            console.error(`[course_lessons] Error lazy-fetching description for lesson ${lessonId}:`, err);
            setDescriptionErrorLessonId(lessonId);
        } finally {
            setLoadingDescriptionLessonId(null);
        }
    }, [lessonDescriptions]);

    useEffect(() => {
        if (selectedTopic?.id) {
            fetchLessonDescription(selectedTopic.id);
        }
    }, [selectedTopic?.id, fetchLessonDescription]);

    const allocatedModuleIds = useMemo(() => {
        const direct = studentAllocations.map(a => a.module_id).filter(Boolean);
        const fromAssignments = (assignments || [])
            .filter((a: any) => a.inventory_ref_type === 'module' && a.inventory_ref_id)
            .map((a: any) => a.inventory_ref_id);
        return new Set([...direct, ...fromAssignments]);
    }, [studentAllocations, assignments]);

    const allocatedChapterIds = useMemo(() => {
        const direct = studentAllocations.map(a => a.chapter_id).filter(Boolean);
        const fromModules = courseChapters.filter(c => allocatedModuleIds.has(c.module_id)).map(c => c.id);
        const fromAssignments = (assignments || [])
            .filter((a: any) => a.inventory_ref_type === 'chapter' && a.inventory_ref_id)
            .map((a: any) => a.inventory_ref_id);
        return new Set([...direct, ...fromModules, ...fromAssignments]);
    }, [studentAllocations, courseChapters, allocatedModuleIds, assignments]);

    const allocatedLessonIds = useMemo(() => {
        const direct = studentAllocations.map(a => a.lesson_id).filter(Boolean);
        const fromChapters = courseLessons.filter(l => allocatedChapterIds.has(l.chapter_id)).map(l => l.id);
        const fromAssignments = (assignments || [])
            .filter((a: any) => a.inventory_ref_type === 'lesson' && a.inventory_ref_id)
            .map((a: any) => a.inventory_ref_id);
        const fromProgress = studentProgress.filter(p => p.status !== 'locked').map(p => p.lesson_id);
        return new Set([...direct, ...fromChapters, ...fromAssignments, ...fromProgress]);
    }, [studentAllocations, courseLessons, allocatedChapterIds, assignments, studentProgress]);

    const allocatedLessons = useMemo(() => {
        return courseLessons.filter(l => allocatedLessonIds.has(l.id));
    }, [courseLessons, allocatedLessonIds]);

    const allocatedChapters = useMemo(() => {
        return courseChapters.filter(c =>
            allocatedChapterIds.has(c.id) ||
            courseLessons.some(l => l.chapter_id === c.id && allocatedLessonIds.has(l.id))
        );
    }, [courseChapters, allocatedChapterIds, courseLessons, allocatedLessonIds]);

    const allocatedModules = useMemo(() => {
        return courseModules.filter(m =>
            allocatedModuleIds.has(m.id) ||
            courseChapters.some(c => c.module_id === m.id && (allocatedChapterIds.has(c.id) || courseLessons.some(l => l.chapter_id === c.id && allocatedLessonIds.has(l.id))))
        );
    }, [courseModules, allocatedModuleIds, courseChapters, allocatedChapterIds, courseLessons, allocatedLessonIds]);

    const [activeTab, setActiveTab] = useState<'overview' | 'classroom' | 'curriculum' | 'tasks' | 'messages' | 'attendance' | 'library' | 'fees' | 'policies' | 'settings' | 'mentor_hub'>('overview');
    const [selectedMessagesFeed, setSelectedMessagesFeed] = useState<{ type: 'category' | 'chat'; id: string; name: string } | null>(null);
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    const [showPracticeSuite, setShowPracticeSuite] = useState(false);
    const [showFluteTuner, setShowFluteTuner] = useState(false);
    const [showSurToNotation, setShowSurToNotation] = useState(false);
    const [practiceSuiteTab, setPracticeSuiteTab] = useState<'metronome' | 'tanpura' | 'drums' | 'combosetup'>('metronome');
    const [snoozedFeeNotifIds, setSnoozedFeeNotifIds] = useState<string[]>([]);
    const [policiesInitialSubTab, setPoliciesInitialSubTab] = useState<'policies' | 'how-to'>('policies');
    const [policiesTargetGuideId, setPoliciesTargetGuideId] = useState<string | null>(null);
    const [activeGuideModalSlug, setActiveGuideModalSlug] = useState<string | null>(null);
 
    const handleOpenSurToNotation = (source: string = 'student_dashboard_tools') => {
        trackToolEvent('sur_to_notation_open', { source });
        trackToolEvent('tool_open', { tool: 'sur_to_notation' });
        setShowSurToNotation(true);
    };

    const handleOpenFluteTuner = (source: string = 'student_dashboard_tools') => {
        trackToolEvent('tuner_open', { source });
        trackToolEvent('tool_open', { tool: 'tuner' });
        setShowFluteTuner(true);
    };

    const handleNavigateToGuide = (guideId: string) => {
        setPoliciesInitialSubTab('how-to');
        setPoliciesTargetGuideId(guideId);
        setActiveTab('policies');
    };

    const handleOpenGuideModal = (slug: string) => {
        setActiveGuideModalSlug(slug);
    };

    const handleCloseGuideModal = () => {
        setActiveGuideModalSlug(null);
    };

    const handleNavigateToPolicy = (policyId: string) => {
        setActiveGuideModalSlug(null);
        setPoliciesInitialSubTab('policies');
        setActiveTab('policies');
    };

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const activeSnoozes: string[] = [];
            const now = Date.now();
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith('kfa_fee_snooze_')) {
                    const expiry = Number(localStorage.getItem(key));
                    const notifId = key.replace('kfa_fee_snooze_', '');
                    if (expiry && now < expiry) {
                        activeSnoozes.push(notifId);
                    } else if (key) {
                        localStorage.removeItem(key);
                    }
                }
            }
            setSnoozedFeeNotifIds(activeSnoozes);
        }
    }, []);



    // Defer rendering of non-active tabs to prevent main-thread blocking on initial load
    const [renderBackgroundTabs, setRenderBackgroundTabs] = useState(false);
    useEffect(() => {
        if (!loading) {
            const timer = setTimeout(() => {
                setRenderBackgroundTabs(true);
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [loading]);

    useEffect(() => {
        if (!lifecycleAccess.canAccessClassroom) {
            const restrictedTabs = ['classroom', 'tasks', 'attendance', 'fees', 'mentor_hub'];
            if (restrictedTabs.includes(activeTab)) {
                setActiveTab('overview');
            }
        }
    }, [lifecycleAccess.canAccessClassroom, activeTab]);

    // Submission modal/drawer states
    const [selectedAssignment, setSelectedAssignment] = useState<EnrichedAssignment | null>(null);
    const [submissionType, setSubmissionType] = useState<'link' | 'upload'>('link');
    const [submitVideoUrl, setSubmitVideoUrl] = useState('');
    const [submitVideoFile, setSubmitVideoFile] = useState<File | null>(null);
    const [isSubmittingTask, setIsSubmittingTask] = useState(false);
    const [showProfileModal, setShowProfileModal] = useState(false);
    const [showForcePasswordModal, setShowForcePasswordModal] = useState(false);

    // Leave requests and Authoritative Fee Status calculation
    const [myLeaveRequests, setMyLeaveRequests] = useState<any[]>([]);

    const authoritativeFeeStatus = useMemo(() => {
        if (!profile) return null;
        return calculateAuthoritativeFeeStatus({
            studentId: profile.id,
            student: profile,
            payments,
            attendance,
            overrides: makeupSchedules,
            leaveRequests: myLeaveRequests,
            today: new Date()
        });
    }, [profile, payments, attendance, makeupSchedules, myLeaveRequests]);

    // Fee Notification State
    const feeStatus = useMemo(() => {
        if (!profile || !feeDataLoaded) return null;
        return getStudentFeeStatus(profile.fees_basis, profile.fees_collection_date, payments);
    }, [profile, payments, feeDataLoaded]);

    // Audio voice broadcast states
    const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [audioCurrentTime, setAudioCurrentTime] = useState(0);
    const [audioDuration, setAudioDuration] = useState(0);
    const [isAudioPaused, setIsAudioPaused] = useState(false);
    const [audioVolume, setAudioVolume] = useState(0.8);

    // Excuse Request Modal states
    const [showExcuseModal, setShowExcuseModal] = useState(false);
    const [showPaymentPendingModal, setShowPaymentPendingModal] = useState(false);
    const [excuseDate, setExcuseDate] = useState('');
    const [excuseReason, setExcuseReason] = useState('');
    const [isSubmittingExcuse, setIsSubmittingExcuse] = useState(false);
    const [excuseError, setExcuseError] = useState<string | null>(null);

    const handleClosePaymentPendingModal = useCallback(() => {
        setShowPaymentPendingModal(false);
        handleDismissLivePopup();
    }, [handleDismissLivePopup]);

    const handleOpenPaymentFromModal = useCallback(() => {
        setShowPaymentPendingModal(false);
        handleDismissLivePopup();
        setActiveTab('fees');
    }, [handleDismissLivePopup]);

    const [openMobileViewerOnCurriculum, setOpenMobileViewerOnCurriculum] = useState(false);

    const handleNavigateToTopicFromOverview = useCallback((lesson: any) => {
        if (!lesson) return;
        setSelectedTopic(lesson);
        setActiveTab('curriculum');
        if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'instant' });
        }
        setOpenMobileViewerOnCurriculum(true);
    }, []);

    const handleJoinLiveClass = useCallback(async () => {
        if (!liveClassroom) return;
        // Check authoritative financial standing
        if (authoritativeFeeStatus && !authoritativeFeeStatus.canJoinLiveClass) {
            handleDismissLivePopup();
            setShowPaymentPendingModal(true);
            return;
        }

        // Instant fast-path: The Google Meet URL shared by the teacher when starting class is already in memory!
        const effectiveLink = liveClassroom.live_meeting_link || resolveClassroomMeetingInfo(liveClassroom).effectiveMeetingLink;
        if (effectiveLink) {
            window.open(effectiveLink, '_blank', 'noopener,noreferrer');
            handleDismissLivePopup();
            return;
        }

        // Fallback: If somehow link was not preloaded, fetch authorized session
        let newTab: Window | null = null;
        try {
            newTab = window.open('about:blank', '_blank');
        } catch (e) {
            console.error('Could not pre-open window:', e);
        }

        try {
            const { data: { session } } = await supabaseAuth.auth.getSession();
            const token = session?.access_token;
            if (token) {
                const res = await fetch('/api/classrooms/live-access', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ classroomId: liveClassroom.id })
                });

                if (res.status === 403) {
                    if (newTab && !newTab.closed) newTab.close();
                    handleDismissLivePopup();
                    setShowPaymentPendingModal(true);
                    return;
                }

                if (res.ok) {
                    const data = await res.json();
                    if (data.canJoinLiveClass && data.liveMeetingLink) {
                        if (newTab && !newTab.closed) {
                            newTab.location.href = data.liveMeetingLink;
                        } else {
                            window.open(data.liveMeetingLink, '_blank', 'noopener,noreferrer');
                        }
                        handleDismissLivePopup();
                        return;
                    }
                }
            }
        } catch (e) {
            console.error('Error verifying live class access:', e);
        }

        if (newTab && !newTab.closed) newTab.close();
        handleDismissLivePopup();
        setShowPaymentPendingModal(true);
    }, [liveClassroom, authoritativeFeeStatus, handleDismissLivePopup]);

    const handleCopyLiveMeetingLink = useCallback(() => {
        if (authoritativeFeeStatus && !authoritativeFeeStatus.canJoinLiveClass) {
            setShowPaymentPendingModal(true);
            return;
        }
        if (liveClassroom?.live_meeting_link && typeof navigator !== 'undefined') {
            navigator.clipboard.writeText(liveClassroom.live_meeting_link);
            setCopiedMeetingLink(true);
            setTimeout(() => setCopiedMeetingLink(false), 2500);
        }
    }, [liveClassroom?.live_meeting_link, authoritativeFeeStatus]);

    const fetchStudentLeaveRequests = useCallback(async () => {
        const studentId = profile?.id;
        if (!studentId) return;
        try {
            const { data, error } = await supabaseAuth
                .from('leave_requests')
                .select(`
                    id,
                    student_id,
                    classroom_id,
                    class_date,
                    reason,
                    status,
                    created_at,
                    classrooms!classroom_id(name)
                `)
                .eq('student_id', studentId)
                .order('created_at', { ascending: false });

            if (error) console.error('Error fetching student leave requests:', error);
            else setMyLeaveRequests(data || []);
        } catch (err) {
            console.error('Error fetching student leave requests:', err);
        }
    }, [profile?.id]);

    const fetchStudentFeeData = useCallback(async () => {
        const studentId = profile?.id;
        if (!studentId) return;
        try {
            const [userRes, payRes] = await Promise.all([
                supabaseAuth
                    .from('users')
                    .select('fees_basis, fees_amount, fees_classes_paid, fees_collection_date')
                    .eq('id', studentId)
                    .maybeSingle(),
                supabaseAuth
                    .from('fees_payments')
                    .select('*')
                    .eq('student_id', studentId)
                    .order('payment_date', { ascending: false })
            ]);

            if (userRes.data) {
                setProfile(prev => prev ? { ...prev, ...userRes.data } : prev);
            }
            if (payRes.data) {
                setPayments(payRes.data);
                setFeeDataLoaded(true);
            } else if (!payRes.error) {
                setPayments([]);
                setFeeDataLoaded(true);
            }
        } catch (err) {
            console.error('Error refreshing student fee data:', err);
        }
    }, [profile?.id]);

    useEffect(() => {
        const studentId = profile?.id;
        if (!studentId) return;
        fetchStudentLeaveRequests();

        const channel = supabaseAuth
            .channel(`student_leave_requests_realtime_${studentId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'leave_requests',
                    filter: `student_id=eq.${studentId}`
                },
                () => {
                    fetchStudentLeaveRequests();
                }
            )
            .subscribe();

        return () => {
            supabaseAuth.removeChannel(channel);
        };
    }, [profile?.id, fetchStudentLeaveRequests]);

    // Track dismissed admin broadcasts in local storage to toggle highlights
    const [dismissedAdminBroadcasts, setDismissedAdminBroadcasts] = useState<string[]>([]);

    const urlBase64ToUint8Array = (base64String: string) => {
        const padding = '='.repeat((4 - base64String.length % 4) % 4);
        const base64 = (base64String + padding)
            .replace(/\-/g, '+')
            .replace(/_/g, '/');
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    };

    const subscribeToWebPush = async (registration: ServiceWorkerRegistration, studentId: string) => {
        try {
            const publicVapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
            if (!publicVapidKey) {
                console.warn('Missing Public VAPID Key. Web push subscription skipped.');
                return;
            }

            const convertedVapidKey = urlBase64ToUint8Array(publicVapidKey);
            const subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: convertedVapidKey
            });


            const { error } = await supabaseAuth
                .from('push_subscriptions')
                .upsert({
                    user_id: studentId,
                    endpoint: subscription.endpoint,
                    subscription_json: JSON.parse(JSON.stringify(subscription))
                }, { onConflict: 'endpoint' });

            if (error) {
                console.error('Failed to save push subscription to DB:', error);
            } else {
            }
        } catch (e) {
            console.error('Error subscribing to web push:', e);
        }
    };

    const requestPushPermission = async () => {
        if (typeof window !== 'undefined' && 'Notification' in window) {
            if (Notification.permission === 'denied') {
                alert('Notifications are blocked by your browser settings. Please enable them in your browser/device settings to receive alerts.');
                return;
            }
        }

        if ('Notification' in window && 'serviceWorker' in navigator && profile?.id) {
            try {
                const permission = await Notification.requestPermission();
                setPushPermission(permission === 'granted');
                if (permission === 'granted') {
                    let registration: ServiceWorkerRegistration | undefined;
                    try {
                        registration = await Promise.race([
                            navigator.serviceWorker.ready,
                            new Promise((_, reject) => setTimeout(() => reject(new Error('SW Ready Timeout')), 3000))
                        ]) as ServiceWorkerRegistration;
                    } catch (e) {
                        console.warn('[Web Push] SW ready timeout, trying direct registration:', e);
                        registration = await navigator.serviceWorker.register('/sw.js');
                    }
                    if (registration) {
                        await subscribeToWebPush(registration, profile.id);
                    }
                }
            } catch (e) {
                console.error('Error requesting notification permission:', e);
            }
        }
    };

    const markAllNotificationsAsRead = async () => {
        if (!profile?.id) return;
        try {
            const { error } = await supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', profile.id)
                .eq('is_read', false);
            if (error) throw error;
            setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
        } catch (err) {
            console.error('Error marking notifications as read:', err);
        }
    };

    const refreshData = async () => {
        if (isRefreshingRef.current) return;
        isRefreshingRef.current = true;
        refreshDataRef.current = refreshData;
        try {
            const { data: { session } } = await supabaseAuth.auth.getSession();
            if (!session) { router.push('/login'); return; }

            const userId = session.user.id;

            // CRITICAL PHASE 1 (Identity & Classroom Routing): Only what is strictly necessary to render the shell
            const [
                userRes,
                csRes,
                overridesRes
            ] = await Promise.all([
                // 1. Profile
                supabaseAuth.from('users').select('id, name, email, phone, level, profile_pic_url, role, status, teacher_id, fees_basis, fees_amount, fees_classes_paid, fees_collection_date').eq('id', userId).maybeSingle(),

                // 2. Classroom Mapping
                supabaseAuth.from('classroom_students').select('classroom_id, classrooms(id, name, type, description, teacher_id, is_live, live_meeting_link, live_session_started_at, status, users!classrooms_teacher_id_fkey(name, email))').eq('student_id', userId),

                // 3. Overrides (disambiguate target_classroom_id FK since original_classroom_id also references classrooms)
                supabaseAuth.from('session_student_overrides').select('id, student_id, override_date, reason, target_classroom_id, booking_status, credit_treatment, missed_session_date, classrooms!target_classroom_id (id, name, description, status)').eq('student_id', userId)
            ]);

            const user = userRes.data;
            if (!user) {
                // User is not in public.users (e.g. external Community Member)
                router.push('/community');
                return;
            }
            const normalizedRole = user.role?.toLowerCase();
            if (normalizedRole === 'teacher' || normalizedRole === 'admin') {
                router.push('/teacher-dashboard');
                return;
            }
            if (normalizedRole === 'pending') {
                router.push('/pending-approval');
                return;
            }
            if (normalizedRole !== 'student' && normalizedRole !== 'mentor') {
                router.push('/community');
                return;
            }
            setProfile(user);

            const isGoogleSession = session.user.app_metadata?.provider === 'google' || 
                session.user.user_metadata?.iss?.includes('google') ||
                (Array.isArray(session.user.identities) && session.user.identities.some((id: any) => id.provider === 'google'));

            if (session.user.user_metadata?.must_change_password === true && !isGoogleSession) {
                setShowForcePasswordModal(true);
            } else {
                setShowForcePasswordModal(false);
                if (isGoogleSession && session.user.user_metadata?.must_change_password === true) {
                    supabaseAuth.auth.updateUser({ data: { must_change_password: false } }).catch(() => {});
                }
            }

            const isNameIncomplete = !user.name || user.name.trim().toLowerCase() === 'new student';
            const isPhoneIncomplete = !user.phone || user.phone.trim().replace(/\D/g, '').length < 10;
            const isPhotoIncomplete = !user.profile_pic_url;

            if (isNameIncomplete || isPhoneIncomplete || isPhotoIncomplete) {
                setShowProfileModal(true);
            } else {
                setShowProfileModal(false);
            }

            // Process classroom mapping fallbacks if empty
            let csData: any = csRes.data;
            const csError = csRes.error;

            if (csError || !csData || csData.length === 0) {
                csData = [];
            }

            const filteredCsData = (csData || []).filter((row: any) => {
                const roomInfo = Array.isArray(row.classrooms) ? row.classrooms[0] : row.classrooms;
                if (row.classroom_id === 'synthetic-classroom') return true;
                return roomInfo && roomInfo.status !== 'inactive' && roomInfo.status !== 'archived';
            });
            const cs = filteredCsData.length > 0 ? filteredCsData[0] : null;

            let classroomId = '';
            let cls: any = null;
            if (cs?.classrooms) {
                cls = Array.isArray(cs.classrooms) ? cs.classrooms[0] : cs.classrooms;
                if (cls) {
                    classroomId = cls.id;
                }
            } else if (user?.status === 'archived' || user?.status === 'inactive') {
                cls = {
                    id: 'kfa-learning-circle',
                    name: 'KFA Learning Circle',
                    description: 'Community & Self-Paced Learning Circle',
                    type: 'learning_circle',
                    teacher_name: 'Krishna Flute Academy'
                };
            }

            // Set initial minimal classroom shell state if available
            if (cls) {
                const teacherUser = Array.isArray(cls.users) ? cls.users[0] : cls.users;
                setClassroom(prev => prev || {
                    id: cls.id,
                    name: cls.name,
                    type: cls.type || 'permanent',
                    description: cls.description || '',
                    teacher_id: cls.teacher_id,
                    teacher_name: teacherUser?.name || cls.teacher_name || 'Academy Instructor',
                    teacher_email: teacherUser?.email || '',
                    is_live: cls.is_live || false,
                    live_meeting_link: cls.live_meeting_link || null,
                    live_session_started_at: cls.live_session_started_at || null,
                    live_classroom_name: cls.is_live ? cls.name : null
                });
            }

            // Session student overrides
            const overridesData = overridesRes.data || [];
            const activeOverrides = overridesData.filter((o: any) => {
                const roomInfo = Array.isArray(o.classrooms) ? o.classrooms[0] : o.classrooms;
                return roomInfo && roomInfo.status !== 'inactive' && roomInfo.status !== 'archived';
            });

            const targetClassroomIds = activeOverrides.map(o => o.target_classroom_id).filter(Boolean);
            const resolvedMemberClassroomIds = filteredCsData
                .map((row: any) => {
                    const r = Array.isArray(row.classrooms) ? row.classrooms[0] : row.classrooms;
                    return row.classroom_id || r?.id;
                })
                .filter(Boolean);
            setMemberClassroomIds(resolvedMemberClassroomIds);

            const allClassroomIds = Array.from(new Set([
                classroomId,
                ...resolvedMemberClassroomIds,
                ...targetClassroomIds
            ])).filter(id => id && id !== 'synthetic-classroom');
            classroomIdsRef.current = allClassroomIds;

            // PROGRESSIVE RENDERING: Minimum critical identity & classroom resolved -> UNBLOCK SHELL IMMEDIATELY!
            setLoading(false);

            // SECONDARY BACKGROUND LOADING: Asynchronously fetch and hydrate all secondary datasets
            loadSecondaryData(userId, user, cls, classroomId, allClassroomIds, targetClassroomIds, activeOverrides, resolvedMemberClassroomIds);

        } catch (err) {
            console.error('Error fetching dashboard data:', err);
            setLoading(false);
            lastRefreshAtRef.current = Date.now();
            isRefreshingRef.current = false;
        }
    };

    const loadSecondaryData = async (
        userId: string,
        user: any,
        cls: any,
        classroomId: string,
        allClassroomIds: string[],
        targetClassroomIds: string[],
        activeOverrides: any[],
        resolvedMemberClassroomIds: string[] = []
    ) => {
        try {
            // Phase 2A Parallel Fetch (Independent secondary datasets)
            const [
                payRes,
                attRes,
                broadcastsRes,
                notifRes,
                modulesRes,
                chaptersRes,
                lessonsRes,
                progressRes,
                messagesRes,
                studentAssignmentsRes,
                adminsRes,
                categoriesRes
            ] = await Promise.all([
                // 1. Payments
                supabaseAuth.from('fees_payments').select('*').eq('student_id', userId).order('payment_date', { ascending: false }),

                // 2. Attendance
                supabaseAuth.from('attendance').select('*').eq('student_id', userId).order('date', { ascending: false }).limit(100),

                // 3. Broadcasts
                supabaseAuth.from('broadcasts').select('*, sender:users!teacher_id(name, role)').order('created_at', { ascending: false }),

                // 4. Notifications
                supabaseAuth.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30),

                // 5. Modules
                supabaseAuth.from('course_modules').select('id, title, description, module_number, category_id').order('module_number', { ascending: true }),

                // 6. Chapters
                supabaseAuth.from('course_chapters').select('id, module_id, title, description, chapter_number').order('chapter_number', { ascending: true }),

                // 7. Lessons
                supabaseAuth.from('course_lessons').select('id, chapter_id, lesson_number, title, material_type, material_url, audio_url, link_url, file_size, duration, bullet_points').order('lesson_number', { ascending: true }),

                // 8. Curriculum Progress
                supabaseAuth.from('student_topic_progress').select('*').eq('student_id', userId),

                // 9. Direct Messages
                supabaseAuth.from('messages').select('*').or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).order('created_at', { ascending: false }).limit(100),

                // 10. Student Assignment mappings
                supabaseAuth.from('assignment_students').select('id, assignment_id, status, feedback_text, score, submitted_at, video_url').eq('student_id', userId),

                // 11. Admins list
                supabaseAuth.from('users').select('id, name, email').eq('role', 'admin'),

                // 12. Course Categories
                supabaseAuth.from('course_categories').select('*').order('category_order', { ascending: true })
            ]);

            if (payRes.data) {
                setPayments(payRes.data);
                setFeeDataLoaded(true);
            } else if (!payRes.error) {
                setPayments([]);
                setFeeDataLoaded(true);
            }
            setAttendance(attRes.data || []);
            setNotifications(notifRes.data || []);
            if (!categoriesRes.error) setCourseCategories(categoriesRes.data || []);
            if (!modulesRes.error) setCourseModules(modulesRes.data || []);
            if (!chaptersRes.error) {
                const normalizedChapters = (chaptersRes.data || []).map((chap: any) => {
                    if ((modulesRes.data || []).some((m: any) => m.id === chap.module_id)) {
                        return chap;
                    }
                    const initMod = INITIAL_MODULES.find(im => im.id === chap.module_id);
                    if (initMod) {
                        const matchingModule = (modulesRes.data || []).find((m: any) => 
                            m.module_number === initMod.module_number ||
                            m.title?.toLowerCase() === initMod.title?.toLowerCase()
                        );
                        if (matchingModule) {
                            return { ...chap, module_id: matchingModule.id };
                        }
                    }
                    return chap;
                });
                setCourseChapters(normalizedChapters);
            }
            if (!lessonsRes.error) setCourseLessons(lessonsRes.data || []);
            if (!progressRes.error) setStudentProgress(progressRes.data || []);
            const rawMessages = messagesRes.data || [];
            setDirectMessages([...rawMessages].reverse());

            // Mark incoming messages as delivered when loaded
            const undeliveredMessages = rawMessages.filter(m => m.receiver_id === userId && (!m.status || m.status === 'sent'));
            if (undeliveredMessages.length > 0) {
                supabaseAuth
                    .from('messages')
                    .update({ status: 'delivered' })
                    .in('id', undeliveredMessages.map(m => m.id))
                    .then();
            }
            setAdmins(adminsRes.data || []);

            // Student Assignments Map setup
            const studentAssignments = studentAssignmentsRes.data || [];
            const studentAssignmentMap = new Map<string, any>();
            studentAssignments.forEach((sa: any) => {
                if (sa.assignment_id) studentAssignmentMap.set(sa.assignment_id, sa);
            });
            const studentAssignmentIds = studentAssignments.map((sa: any) => sa.assignment_id).filter(Boolean);

            // Phase 2B Parallel Fetch (Classroom & Batch specific details)
            const promisesPhase2B: any[] = [
                // P0: temporary_classes details
                targetClassroomIds.length > 0
                    ? supabaseAuth.from('temporary_classes').select('*').in('classroom_id', targetClassroomIds)
                    : Promise.resolve({ data: [] }),

                // P1: classrooms details
                allClassroomIds.length > 0
                    ? supabaseAuth.from('classrooms').select('id, name, type, status, description, teacher_id, is_live, live_meeting_link, live_session_started_at, users!classrooms_teacher_id_fkey(name, email)').in('id', allClassroomIds)
                    : Promise.resolve({ data: [] }),

                // P2: classmates
                cls && classroomId !== 'synthetic-classroom'
                    ? supabaseAuth.from('classroom_students').select('student_id, users!student_id(id, name, level, profile_pic_url)').eq('classroom_id', cls.id).neq('student_id', userId)
                    : cls && classroomId === 'synthetic-classroom'
                        ? supabaseAuth.from('users').select('id, name, level, profile_pic_url').eq('teacher_id', cls.teacher_id).eq('role', 'student').neq('id', userId)
                        : Promise.resolve({ data: [] }),

                // P3: class_notes
                allClassroomIds.length > 0
                    ? supabaseAuth.from('class_notes').select('*').in('classroom_id', allClassroomIds).order('created_at', { ascending: false })
                    : Promise.resolve({ data: [] }),

                // P4: classroom assignments
                allClassroomIds.length > 0
                    ? supabaseAuth.from('assignments').select('*').in('classroom_id', allClassroomIds).order('created_at', { ascending: false })
                    : Promise.resolve({ data: [] }),

                // P5: individual assignments
                studentAssignmentIds.length > 0
                    ? supabaseAuth.from('assignments').select('*').in('id', studentAssignmentIds)
                    : Promise.resolve({ data: [] }),

                // P6: classroom_session_logs
                allClassroomIds.length > 0
                    ? supabaseAuth.from('classroom_session_logs').select('*').in('classroom_id', allClassroomIds).order('started_at', { ascending: false }).limit(50)
                    : Promise.resolve({ data: [] }),

                // P7: batch_schedules
                classroomId && classroomId !== 'synthetic-classroom'
                    ? supabaseAuth.from('batch_schedules').select('*').eq('classroom_id', classroomId)
                    : Promise.resolve({ data: [] }),

                // P8: classroom_messages
                allClassroomIds.length > 0
                    ? supabaseAuth.from('classroom_messages').select('*, sender:users!classroom_messages_sender_id_fkey(name, role, profile_pic_url)').in('classroom_id', allClassroomIds).order('created_at', { ascending: false }).limit(100)
                    : Promise.resolve({ data: [] }),

                // P9: Curriculum allocations (student-specific and class-wide)
                (async () => {
                    try {
                        const studentAllocReq = supabaseAuth
                            .from('classroom_inventory_allocation')
                            .select('*')
                            .eq('allocated_to_student_id', userId);

                        if (allClassroomIds.length === 0) {
                            return await studentAllocReq;
                        }

                        const classAllocReq = supabaseAuth
                            .from('classroom_inventory_allocation')
                            .select('*')
                            .in('classroom_id', allClassroomIds)
                            .is('allocated_to_student_id', null);

                        const [res1, res2] = await Promise.all([studentAllocReq, classAllocReq]);
                        const combinedMap = new Map<string, any>();
                        (res1.data || []).forEach((item: any) => combinedMap.set(item.id, item));
                        (res2.data || []).forEach((item: any) => combinedMap.set(item.id, item));
                        return { data: Array.from(combinedMap.values()), error: res1.error || res2.error || null };
                    } catch (e) {
                        console.error('Error fetching allocations:', e);
                        return { data: [], error: null };
                    }
                })(),

                // P10: student_curriculum_spotlights (Teacher & Student Spotlights)
                (async () => {
                    try {
                        const { data, error } = await supabaseAuth
                            .from('student_curriculum_spotlights')
                            .select('*')
                            .eq('student_id', userId);
                        return { data: data || [], error: null };
                    } catch (e) {
                        return { data: [], error: null };
                    }
                })()
            ];

            const [
                tempClassesRes,
                activeRoomsRes,
                classmatesRes,
                notesRes,
                caRes,
                iaRes,
                logsRes,
                schedulesRes,
                cmRes,
                allocationsRes,
                spotlightsRes
            ] = await Promise.all(promisesPhase2B);

            setStudentAllocations(allocationsRes.data || []);

            const spotlightsData = spotlightsRes?.data || [];
            setStudentSpotlights({
                teacherSpotlight: spotlightsData.find((s: any) => s.spotlight_type === 'teacher') || null,
                studentSpotlight: spotlightsData.find((s: any) => s.spotlight_type === 'student') || null,
            });

            const tempClasses = tempClassesRes.data || [];
            const activeRooms = (activeRoomsRes.data || []).filter((r: any) => r.status !== 'inactive' && r.status !== 'archived');

            // 1. Identify classrooms missing teacher details in PostgREST join
            const missingTeacherIds = activeRooms
                .filter((r: any) => {
                    const teacherUser = Array.isArray(r.users) ? r.users[0] : r.users;
                    return !teacherUser && r.teacher_id;
                })
                .map((r: any) => r.teacher_id);

            // 2. Fetch missing teacher profiles in one bulk query
            const teacherMap = new Map<string, { name: string; email: string }>();
            if (missingTeacherIds.length > 0) {
                const { data: teachersData } = await supabaseAuth
                    .from('users')
                    .select('id, name, email')
                    .in('id', missingTeacherIds);
                teachersData?.forEach((t: any) => {
                    teacherMap.set(t.id, { name: t.name, email: t.email });
                });
            }

            // 3. Map activeRooms synchronously
            const enrichedActiveRooms = activeRooms.map((r: any) => {
                let teacherUser = Array.isArray(r.users) ? r.users[0] : r.users;
                if (!teacherUser && r.teacher_id) {
                    teacherUser = teacherMap.get(r.teacher_id);
                }
                return {
                    id: r.id,
                    name: r.name,
                    type: r.type || 'permanent',
                    description: r.description || '',
                    teacher_id: r.teacher_id,
                    teacher_name: teacherUser?.name || 'Academy Instructor',
                    teacher_email: teacherUser?.email || '',
                    is_live: r.is_live,
                    live_meeting_link: r.live_meeting_link || null,
                    live_session_started_at: r.live_session_started_at || null,
                    live_classroom_name: r.is_live ? r.name : null
                };
            });
            // Include permanent rooms and active/scheduled/completed special sessions
            setActiveRooms(enrichedActiveRooms);

            const liveRoom = enrichedActiveRooms.find(r =>
                isRoomLiveEligibleForStudent(r, activeOverrides, resolvedMemberClassroomIds)
            );
            const primaryRoom = cls ? (enrichedActiveRooms.find(r => r.id === cls.id) || enrichedActiveRooms[0]) : enrichedActiveRooms[0];
            const defaultRoom = liveRoom || primaryRoom;

            if (defaultRoom) {
                setClassroom(prev => {
                    if (prev) {
                        const stillExists = enrichedActiveRooms.find(r => r.id === prev.id);
                        if (stillExists) {
                            // If a makeup/special classroom is currently live and the currently selected room is not live, switch to the live room
                            if (liveRoom && !stillExists.is_live) {
                                return liveRoom;
                            }
                            return stillExists;
                        }
                    }
                    return defaultRoom;
                });
            } else {
                setClassroom(null);
            }

            // Process classmates
            const classmatesList = classmatesRes.data || [];
            const formattedClassmates = (cls && classroomId === 'synthetic-classroom')
                ? classmatesList.map((u: any) => ({
                    id: u.id,
                    name: u.name || 'Classmate',
                    level: u.level || 'Beginner',
                    profile_pic_url: u.profile_pic_url || null
                }))
                : classmatesList.map((c: any) => ({
                    id: c.users?.id || c.student_id,
                    name: c.users?.name || 'Classmate',
                    level: c.users?.level || 'Beginner',
                    profile_pic_url: c.users?.profile_pic_url || null
                }));
            setClassmates(formattedClassmates);

            // Process class notes
            const notes = notesRes.data || [];
            const enrichedNotes = notes.map((note: any) => {
                const room = activeRooms.find(r => r.id === note.classroom_id);
                return {
                    ...note,
                    classroom_name: room?.name || 'Classroom',
                    classroom_status: room?.status || 'Active'
                };
            });
            setClassNotes(enrichedNotes);

            // Process assignments enrichment
            const classroomAssignments = caRes.data || [];
            const individualAssignments = iaRes.data || [];

            const assignmentMap = new Map<string, any>();
            classroomAssignments.forEach(a => assignmentMap.set(a.id, a));
            individualAssignments.forEach(a => assignmentMap.set(a.id, a));

            const allAssignmentIds = Array.from(assignmentMap.keys());
            let attachmentsByAssignmentId = new Map<string, any[]>();
            if (allAssignmentIds.length > 0) {
                try {
                    const { data: studentAtts } = await supabaseAuth
                        .from('assignment_attachments')
                        .select('*')
                        .in('assignment_id', allAssignmentIds);
                    if (studentAtts) {
                        studentAtts.forEach((att: any) => {
                            const list = attachmentsByAssignmentId.get(att.assignment_id) || [];
                            list.push(att);
                            attachmentsByAssignmentId.set(att.assignment_id, list);
                        });
                    }
                } catch (e) {
                    console.warn('[StudentDashboard] assignment_attachments fetch warning:', e);
                }
            }

            const enriched = Array.from(assignmentMap.values())
                .filter((asg: any) => {
                    if (asg.target_type === 'individual') {
                        return studentAssignmentMap.has(asg.id);
                    }
                    return true;
                })
                .map((asg: any) => {
                    const studentAsg = studentAssignmentMap.get(asg.id);
                    const room = activeRooms.find(r => r.id === asg.classroom_id);
                    return {
                        id: asg.id,
                        title: asg.title || 'Assignment',
                        description: asg.description || '',
                        due_date: asg.due_date || '',
                        file_url: asg.file_url,
                        file_name: asg.file_name,
                        file_size: asg.file_size,
                        inventory_ref_id: asg.inventory_ref_id || null,
                        inventory_ref_title: asg.inventory_ref_title || null,
                        inventory_ref_type: asg.inventory_ref_type || null,
                        attachments: attachmentsByAssignmentId.get(asg.id) || [],
                        status: studentAsg?.status || 'pending',
                        score: studentAsg?.score ?? null,
                        feedback_text: studentAsg?.feedback_text ?? null,
                        submitted_at: studentAsg?.submitted_at ?? null,
                        video_url: studentAsg?.video_url ?? '',
                        created_at: asg.created_at || '',
                        classroom_id: asg.classroom_id || '',
                        classroom_name: room?.name || 'Classroom',
                    };
                });

            enriched.sort((a, b) => {
                if (a.status === 'pending' && b.status !== 'pending') return -1;
                if (a.status !== 'pending' && b.status === 'pending') return 1;
                return new Date(a.due_date || 0).getTime() - new Date(b.due_date || 0).getTime();
            });
            setAssignments(enriched);

            // Process logs
            setSessionLogs(logsRes.data || []);

            // Process broadcasts filtering
            const broadcastsData = broadcastsRes.data || [];
            const studentBroadcasts = broadcastsData.filter((b: any) => {
                return b.recipients?.some((r: any) =>
                    (r.type === 'global') ||
                    (r.type === 'student' && r.id === userId) ||
                    (r.type === 'class' && allClassroomIds.includes(r.id))
                );
            });
            setBroadcasts(studentBroadcasts);

            // Set schedules & overrides
            setBatchSchedules(schedulesRes.data || []);

            // Enrich makeup overrides
            const enrichedOverrides = activeOverrides.map(o => {
                const tc = tempClasses.find(t => t.classroom_id === o.target_classroom_id);
                const roomInfo = Array.isArray(o.classrooms) ? o.classrooms[0] : o.classrooms;
                return {
                    ...o,
                    title: tc?.title || roomInfo?.name || 'Temporary Class',
                    start_time: tc?.start_time || null,
                    end_time: tc?.end_time || null,
                };
            });
            setMakeupSchedules(enrichedOverrides);

            // Classroom messages (Reversed for chronological order)
            setClassroomMessages([...(cmRes.data || [])].reverse());



        } catch (err) {
            console.error('Error fetching secondary dashboard data:', err);
        } finally {
            lastRefreshAtRef.current = Date.now();
            isRefreshingRef.current = false;
        }
    };

    useEffect(() => {
        const init = async () => {
            setLoading(true);
            try {
                await refreshData();
            } catch (err) {
                console.error('Error initializing student dashboard:', err);
                setLoading(false);
            }
        };
        init();
    }, []);

    // Check and update notification permission status on mount
    useEffect(() => {
        if (typeof window !== 'undefined' && 'Notification' in window) {
            setPushPermission(Notification.permission === 'granted');
        } else {
            setPushPermission(false);
        }
    }, []);

    // Register and update Web Push Service Worker on mount
    useEffect(() => {
        if (process.env.NODE_ENV === 'development') {
            return;
        }

        if (profile?.id && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
            const initSW = async () => {
                try {
                    const registration = await navigator.serviceWorker.register('/sw.js');
                    await registration.update();

                    // If permission is already granted, verify/sync subscription in DB
                    if (Notification.permission === 'granted') {
                        await subscribeToWebPush(registration, profile.id);
                    }
                } catch (err) {
                    console.error('[Web Push] Service Worker registration failed:', err);
                }
            };
            initSW();
        }
    }, [profile?.id]);

    const refreshClassroomLiveState = useCallback(async () => {
        const ids = classroomIdsRef.current.length > 0 
            ? classroomIdsRef.current 
            : (classroom?.id ? [classroom.id] : []);
        if (ids.length === 0) return;
        try {
            const { data: rooms, error } = await supabaseAuth
                .from('classrooms')
                .select('id, name, type, status, description, teacher_id, is_live, live_meeting_link, live_session_started_at, users!classrooms_teacher_id_fkey(name, email)')
                .in('id', ids);

            if (error || !rooms) return;

            setActiveRooms(prev => {
                return prev.map(existingRoom => {
                    const updated = rooms.find(r => r.id === existingRoom.id);
                    if (!updated) return existingRoom;
                    const teacherUser = Array.isArray(updated.users) ? updated.users[0] : updated.users;
                    return {
                        ...existingRoom,
                        name: updated.name || existingRoom.name,
                        is_live: Boolean(updated.is_live),
                        live_meeting_link: updated.live_meeting_link || null,
                        live_session_started_at: updated.live_session_started_at || null,
                        live_classroom_name: updated.is_live ? updated.name : null,
                        teacher_name: teacherUser?.name || existingRoom.teacher_name
                    };
                });
            });

            setClassroom(prev => {
                if (!prev) return prev;
                const updated = rooms.find(r => r.id === prev.id);
                if (!updated) return prev;
                const teacherUser = Array.isArray(updated.users) ? updated.users[0] : updated.users;
                return {
                    ...prev,
                    is_live: Boolean(updated.is_live),
                    live_meeting_link: updated.live_meeting_link || null,
                    live_session_started_at: updated.live_session_started_at || null,
                    live_classroom_name: updated.is_live ? updated.name : null,
                    teacher_name: teacherUser?.name || prev.teacher_name
                };
            });
        } catch (err) {
            console.error('Error refreshing classroom live state:', err);
        }
    }, [classroom?.id]);

    const activeRoomIdsKey = useMemo(
        () => activeRooms.map(r => r.id).filter(Boolean).sort().join(','),
        [activeRooms]
    );

    // Realtime subscription for live classroom status changes
    useEffect(() => {
        const ids = classroomIdsRef.current.length > 0
            ? classroomIdsRef.current
            : (classroom?.id ? [classroom.id] : []);

        if (ids.length === 0) return;

        const channel = supabaseAuth
            .channel(`student-classrooms-realtime-${ids.slice(0, 3).join('-')}`)
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'classrooms'
                },
                (payload: any) => {
                    const updatedRoom = payload.new;
                    const trackedIds = classroomIdsRef.current.length > 0 ? classroomIdsRef.current : ids;
                    if (updatedRoom && trackedIds.includes(updatedRoom.id)) {
                        refreshClassroomLiveState();
                    }
                }
            )
            .subscribe();

        return () => {
            supabaseAuth.removeChannel(channel);
        };
    }, [classroom?.id, activeRoomIdsKey, refreshClassroomLiveState]);

    // Realtime subscription for makeup / temporary session overrides assigned to this student
    useEffect(() => {
        if (!profile?.id) return;

        const overridesChannel = supabaseAuth
            .channel(`student-overrides-realtime-${profile.id}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'session_student_overrides',
                    filter: `student_id=eq.${profile.id}`
                },
                () => {
                    if (refreshDataRef.current) {
                        refreshDataRef.current();
                    }
                }
            )
            .subscribe();

        return () => {
            supabaseAuth.removeChannel(overridesChannel);
        };
    }, [profile?.id]);

    // Realtime subscriptions for live classrooms & notifications
    useEffect(() => {
        if (!profile?.id) return;

        // 1. Subscribe to new notifications
        const notifChannel = supabaseAuth
            .channel(`public:notifications:user_id=eq.${profile.id}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${profile.id}`
                },
                (payload) => {
                    if (payload.eventType === 'INSERT') {
                        const newNotif = payload.new;
                        setNotifications(prev => {
                            if (prev.some(n => n.id === newNotif.id)) return prev;
                            return [newNotif, ...prev];
                        });

                        // Targeted refresh of fee and payment data if notification is related to fees/payments
                        const notifTitle = (newNotif.title || '').toLowerCase();
                        const notifMsg = (newNotif.message || '').toLowerCase();
                        if (notifTitle.includes('fee') || notifTitle.includes('payment') || notifMsg.includes('fee') || notifMsg.includes('payment')) {
                            fetchStudentFeeData();
                        }

                        // Targeted prompt refresh of classroom messages if notification is related to classroom or messages
                        if (newNotif.type === 'classroom' || newNotif.type === 'messages' || notifTitle.includes('message') || notifTitle.includes('classroom') || notifMsg.includes('classroom')) {
                            fetchClassroomMessages();
                        }

                        // Targeted refresh of live class status if notification announces class start
                        if (newNotif.type === 'live_class' || notifTitle.includes('class started') || notifMsg.includes('has started') || notifMsg.includes('live')) {
                            refreshClassroomLiveState();
                        }

                        // Play a soft flute-like chime sound using the browser's Web Audio API
                        try {
                            const ctx = audioCtxRef.current;
                            if (ctx) {
                                if (ctx.state === 'suspended') ctx.resume();
                                const now = ctx.currentTime;

                                // Fundamental note (pleasant triangle wave)
                                const osc1 = ctx.createOscillator();
                                osc1.type = 'triangle';
                                osc1.frequency.setValueAtTime(587.33, now); // D5
                                osc1.frequency.exponentialRampToValueAtTime(880.00, now + 0.15); // slide up to A5

                                const gainNode = ctx.createGain();
                                gainNode.gain.setValueAtTime(0, now);
                                gainNode.gain.linearRampToValueAtTime(0.25, now + 0.05); // fade in
                                gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.65); // fade out

                                osc1.connect(gainNode);
                                gainNode.connect(ctx.destination);

                                osc1.start(now);
                                osc1.stop(now + 0.7);
                            }
                        } catch (e) {
                            console.warn('Web Audio chime playback failed:', e);
                        }

                        // Show native browser notification if allowed
                        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                            new Notification(newNotif.title, {
                                body: htmlToPlainText(newNotif.message),
                                icon: '/favicon.png'
                            });
                        }
                    } else if (payload.eventType === 'UPDATE') {
                        const updatedNotif = payload.new;
                        setNotifications(prev => prev.map(n => n.id === updatedNotif.id ? updatedNotif : n));
                    } else if (payload.eventType === 'DELETE') {
                        const deletedNotif = payload.old;
                        setNotifications(prev => prev.filter(n => n.id !== deletedNotif.id));
                    }
                }
            )
            .subscribe();

        return () => {
            supabaseAuth.removeChannel(notifChannel);
        };
    }, [profile?.id, fetchStudentFeeData, refreshClassroomLiveState]);

    const fetchClassroomMessages = useCallback(async () => {
        const ids = classroomIdsRef.current.length > 0 
            ? classroomIdsRef.current 
            : (classroom?.id ? [classroom.id] : []);
        if (ids.length === 0) return;
        try {
            const { data, error } = await supabaseAuth
                .from('classroom_messages')
                .select('*, sender:users!classroom_messages_sender_id_fkey(name, role, profile_pic_url)')
                .in('classroom_id', ids)
                .order('created_at', { ascending: false })
                .limit(100);
            if (!error && data) {
                setClassroomMessages([...data].reverse());
            }
        } catch (err) {
            console.error('Error fetching classroom messages:', err);
        }
    }, [classroom?.id]);

    // Realtime subscription for classroom messages (chat tab)
    useEffect(() => {
        const cIds = classroomIdsRef.current.length > 0
            ? classroomIdsRef.current
            : (classroom?.id ? [classroom.id] : []);

        if (!profile?.id || cIds.length === 0) return;

        const channels = cIds.map(cId => {
            return supabaseAuth
                .channel(`student-classroom-messages-${cId}`)
                .on(
                    'postgres_changes',
                    {
                        event: '*',
                        schema: 'public',
                        table: 'classroom_messages',
                        filter: `classroom_id=eq.${cId}`
                    },
                    (payload) => {
                        if (payload.eventType === 'DELETE') {
                            const deletedId = (payload.old as any)?.id;
                            if (deletedId) {
                                setClassroomMessages(prev => prev.filter(m => m.id !== deletedId));
                            }
                            return;
                        }

                        if (payload.eventType === 'UPDATE') {
                            const updatedRawMsg = payload.new as any;
                            if (updatedRawMsg?.id) {
                                setClassroomMessages(prev => prev.map(m => {
                                    if (m.id === updatedRawMsg.id) {
                                        return {
                                            ...m,
                                            ...updatedRawMsg,
                                            sender: m.sender || updatedRawMsg.sender
                                        };
                                    }
                                    return m;
                                }));
                            }
                            return;
                        }

                        if (payload.eventType === 'INSERT') {
                            const newRawMsg = payload.new as any;
                            if (!newRawMsg?.id) return;

                            const appendMessage = (enrichedMsg: any) => {
                                setClassroomMessages(prev => {
                                    if (prev.some(m => m.id === enrichedMsg.id)) {
                                        return prev.map(m => m.id === enrichedMsg.id ? { ...m, ...enrichedMsg, sender: m.sender || enrichedMsg.sender } : m);
                                    }
                                    const updated = [...prev, enrichedMsg];
                                    return updated.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                                });
                            };

                            // Check if sender is self
                            if (newRawMsg.sender_id === profile.id) {
                                appendMessage({
                                    ...newRawMsg,
                                    sender: {
                                        name: profile.name,
                                        role: profile.role || 'student',
                                        profile_pic_url: profile.profile_pic_url || null
                                    }
                                });
                                return;
                            }

                            // Check if sender is teacher
                            if (newRawMsg.sender_id === classroom?.teacher_id) {
                                appendMessage({
                                    ...newRawMsg,
                                    sender: {
                                        name: classroom.teacher_name || 'Academy Instructor',
                                        role: 'teacher',
                                        profile_pic_url: null
                                    }
                                });
                                return;
                            }

                            // Check if sender is classmate
                            const matchedMate = classmates.find(c => c.id === newRawMsg.sender_id);
                            if (matchedMate) {
                                appendMessage({
                                    ...newRawMsg,
                                    sender: {
                                        name: matchedMate.name,
                                        role: 'student',
                                        profile_pic_url: matchedMate.profile_pic_url
                                    }
                                });
                                return;
                            }

                            // Fallback: fetch sender profile asynchronously
                            (async () => {
                                let senderObj = { name: 'Class member', role: 'student', profile_pic_url: null };
                                try {
                                    const { data } = await supabaseAuth
                                        .from('users')
                                        .select('name, role, profile_pic_url')
                                        .eq('id', newRawMsg.sender_id)
                                        .maybeSingle();
                                    if (data) senderObj = data;
                                } catch (e) {
                                    console.warn('Failed to fetch sender profile for message:', e);
                                }
                                appendMessage({ ...newRawMsg, sender: senderObj });
                            })();
                        }
                    }
                )
                .subscribe();
        });

        return () => {
            channels.forEach(ch => supabaseAuth.removeChannel(ch));
        };
    }, [profile?.id, classroom?.id, classroom?.teacher_id, classroom?.teacher_name, profile?.name, profile?.role, profile?.profile_pic_url, classmates]);



    // Note: The unified realtime channel has been replaced by background polling
    // to significantly reduce PostgreSQL connection/RAM overhead on the micro tier.
    // Realtime is now ONLY used for push notifications and leave requests.

    // Re-sync data on window focus or visibility change ONLY if at least 5 minutes have elapsed since the last sync.
    // Realtime subscriptions keep data live for shorter absences — no need to hammer the DB on rapid tab switches.
    useEffect(() => {
        const REFRESH_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

        const handleFocusOrVisible = () => {
            const now = Date.now();
            if (
                now - lastRefreshAtRef.current >= REFRESH_THRESHOLD_MS &&
                !isRefreshingRef.current &&
                document.visibilityState !== 'hidden'
            ) {
                if (refreshDataRef.current) {
                    refreshDataRef.current();
                }
            }
        };

        window.addEventListener('focus', handleFocusOrVisible);
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                handleFocusOrVisible();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('focus', handleFocusOrVisible);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target as Node)) {
                setShowNotificationsDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Dismiss keys
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setShowMaterialPopup(false);
                setShowExcuseModal(false);
                setSelectedAssignment(null);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    // Load dismissed alerts
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const dismissed = JSON.parse(localStorage.getItem('kfa_dismissed_admin_messages') || '[]');
            setDismissedAdminBroadcasts(dismissed);
        }
    }, []);

    // Auto-mark loaded broadcasts as read in the DB for the student
    useEffect(() => {
        if (broadcasts.length > 0 && profile?.id) {
            const markBroadcastsAsRead = async () => {
                try {
                    // Fetch existing read receipts for this student
                    const { data: readData, error } = await supabaseAuth
                        .from('broadcast_reads')
                        .select('broadcast_id')
                        .eq('user_id', profile.id);
                    if (error) {
                        return; // Gracefully ignore if the table is not created yet
                    }

                    const readIds = new Set(readData?.map((r: any) => r.broadcast_id) || []);
                    const unreadBroadcasts = broadcasts.filter((b: any) => !readIds.has(b.id));

                    if (unreadBroadcasts.length > 0) {
                        const insertData = unreadBroadcasts.map((b: any) => ({
                            broadcast_id: b.id,
                            user_id: profile.id
                        }));
                        await supabaseAuth
                            .from('broadcast_reads')
                            .insert(insertData);
                    }
                } catch (e) {
                    console.error('Failed to mark broadcasts as read in DB:', e);
                }
            };
            markBroadcastsAsRead();
        }
    }, [broadcasts, profile?.id]);

    // Dynamically refresh classmates for the currently active/selected classroom
    useEffect(() => {
        if (!classroom?.id || classroom.id === 'synthetic-classroom' || !profile?.id) return;

        let isMounted = true;
        const loadClassmatesForRoom = async () => {
            try {
                const res = await fetchEffectiveClassroomParticipants(supabaseAuth, classroom.id);
                if (!isMounted) return;
                const filtered = res.students
                    .filter(s => s.student_id !== profile.id)
                    .map(s => ({
                        id: s.student_id,
                        name: s.name || 'Classmate',
                        level: s.level || 'Beginner',
                        profile_pic_url: s.profile_pic_url || null
                    }));
                setClassmates(filtered);
            } catch (err) {
                console.warn('[StudentDashboard] Failed to fetch participants for room:', classroom.id, err);
            }
        };

        loadClassmatesForRoom();
        return () => { isMounted = false; };
    }, [classroom?.id, profile?.id]);

    // Merged classroom session/attendance logs
    const mergedLogs = useMemo(() => {
        const logsMap = new Map<string, any>();
        sessionLogs.forEach(log => {
            if (log.session_date) {
                const cleanDate = log.session_date.split('T')[0].split(' ')[0];
                logsMap.set(cleanDate, log);
            }
        });

        const allDates = new Set<string>();
        sessionLogs.forEach(log => {
            if (log.session_date) {
                allDates.add(log.session_date.split('T')[0].split(' ')[0]);
            }
        });
        attendance.forEach(a => {
            if (a.date) {
                allDates.add(a.date.split('T')[0].split(' ')[0]);
            }
        });

        const sortedDates = Array.from(allDates).sort((a, b) => b.localeCompare(a));

        const roomNameMap = new Map<string, string>();
        activeRooms.forEach(r => {
            roomNameMap.set(r.id, r.name);
        });

        return sortedDates.map(dateStr => {
            const log = logsMap.get(dateStr);
            const att = attendance.find(a => a.date && a.date.split('T')[0].split(' ')[0] === dateStr);
            const targetClassroomId = log?.classroom_id || att?.classroom_id;
            return {
                date: dateStr,
                id: log?.id || att?.id || dateStr,
                started_at: log?.started_at || null,
                duration_seconds: log?.duration_seconds || null,
                session_type: log?.session_type || null,
                status: att?.status || 'unmarked',
                classroom_id: targetClassroomId || null,
                classroom_name: targetClassroomId ? (roomNameMap.get(targetClassroomId) || 'Classroom') : 'Classroom',
                on_behalf_of_date: att?.on_behalf_of_date || null
            };
        });
    }, [sessionLogs, attendance, activeRooms]);

    const handleSelectAssignmentFromOtherTab = (asg: any) => {
        setSelectedAssignment(asg);
        setActiveTab('tasks');
    };

    const handleLogout = async () => {
        if (audioRef.current) {
            audioRef.current.pause();
        }
        if (typeof window !== 'undefined') {
            localStorage.removeItem('kfa-user-role');
        }
        await supabaseAuth.auth.signOut();
        router.push('/');
    };

    const handleSendDirectMessage = async (receiverId: string, text: string) => {
        if (!profile?.id || !text.trim()) return;
        try {
            const payload = {
                sender_id: profile.id,
                receiver_id: receiverId,
                message_text: text.trim(),
                status: 'sent',
                created_at: new Date().toISOString()
            };
            const { data, error } = await supabaseAuth
                .from('messages')
                .insert([payload])
                .select();

            if (error) throw error;
            if (data) {
                setDirectMessages(prev => prev.some(m => m.id === data[0].id) ? prev : [...prev, data[0]]);

                // Send notification to the recipient of the message
                try {
                    await supabaseAuth.from('notifications').insert({
                        user_id: receiverId,
                        title: `New Message: ${profile.name}`,
                        message: truncatePlainText(text, 60),
                        type: 'messages',
                        is_read: false
                    });
                } catch (err) {
                    console.error('Failed to create notification for direct message:', err);
                }
            }
        } catch (e) {
            console.error('Failed to send direct message:', e);
            alert('Failed to send message.');
        }
    };

    const handleSendClassroomMessage = async (messageText: string) => {
        if (!profile?.id || !classroom?.id || !messageText.trim()) return;

        setIsSendingClassroomMessage(true);
        try {
            const { data: insertedMsg, error } = await supabaseAuth
                .from('classroom_messages')
                .insert({
                    classroom_id: classroom.id,
                    sender_id: profile.id,
                    message_text: messageText.trim()
                })
                .select('id, classroom_id, sender_id, message_text, created_at')
                .single();

            if (error) throw error;

            // Immediately update local state with sender details and deduplication
            if (insertedMsg) {
                const newMsg = {
                    ...insertedMsg,
                    sender: {
                        name: profile.name,
                        role: profile.role,
                        profile_pic_url: profile.profile_pic_url
                    }
                };
                setClassroomMessages(prev => {
                    if (prev.some(m => m.id === newMsg.id)) return prev;
                    return [...prev, newMsg];
                });
            }

            // Send notification to teacher and admins
            try {
                const { data: admins } = await supabaseAuth
                    .from('users')
                    .select('id')
                    .eq('role', 'admin');

                const recipientIds = new Set<string>();
                if (classroom.teacher_id) {
                    recipientIds.add(classroom.teacher_id);
                }
                if (admins) {
                    admins.forEach((admin: any) => recipientIds.add(admin.id));
                }
                recipientIds.delete(profile.id); // Don't notify the sender

                if (recipientIds.size > 0) {
                    const notificationsToInsert = Array.from(recipientIds).map(uid => ({
                        user_id: uid,
                        title: `New Classroom Message: ${profile.name}`,
                        message: truncatePlainText(messageText, 60),
                        type: 'messages',
                        is_read: false
                    }));

                    await supabaseAuth.from('notifications').insert(notificationsToInsert);
                }
            } catch (notifErr) {
                console.error('Failed to create notifications for classroom message:', notifErr);
            }
        } catch (error) {
            console.error('Failed to send classroom message:', error);
            alert('Failed to send classroom message.');
            throw error;
        } finally {
            setIsSendingClassroomMessage(false);
        }
    };

    // Voice player methods
    const playVoiceNote = (id: string, audioAttachment: string) => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.onplay = null;
            audioRef.current.onpause = null;
            audioRef.current.ontimeupdate = null;
            audioRef.current.onloadedmetadata = null;
            audioRef.current.onended = null;
        }

        if (playingAudioId === id) {
            setPlayingAudioId(null);
            setIsAudioPaused(false);
            setAudioCurrentTime(0);
            return;
        }

        const audio = new Audio(audioAttachment);
        audio.volume = audioVolume;
        audioRef.current = audio;
        setPlayingAudioId(id);
        setIsAudioPaused(false);

        audio.play().catch(err => {
            console.error('Error playing audio note:', err);
            setPlayingAudioId(null);
        });

        audio.onloadedmetadata = () => {
            setAudioDuration(audio.duration);
        };

        audio.ontimeupdate = () => {
            setAudioCurrentTime(audio.currentTime);
        };

        audio.onplay = () => {
            setIsAudioPaused(false);
        };

        audio.onpause = () => {
            setIsAudioPaused(true);
        };

        audio.onended = () => {
            setPlayingAudioId(null);
            setIsAudioPaused(false);
            setAudioCurrentTime(0);
        };
    };

    const togglePlayback = () => {
        if (!audioRef.current) return;
        if (audioRef.current.paused) {
            audioRef.current.play().catch(err => console.error(err));
        } else {
            audioRef.current.pause();
        }
    };

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!audioRef.current) return;
        const newTime = parseFloat(e.target.value);
        audioRef.current.currentTime = newTime;
        setAudioCurrentTime(newTime);
    };

    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseFloat(e.target.value);
        setAudioVolume(val);
        if (audioRef.current) {
            audioRef.current.volume = val;
        }
    };

    const formatAudioTime = (secs: number) => {
        if (isNaN(secs) || !isFinite(secs)) return '00:00';
        const mins = Math.floor(secs / 60);
        const remainSecs = Math.floor(secs % 60);
        return `${mins.toString().padStart(2, '0')}:${remainSecs.toString().padStart(2, '0')}`;
    };

    // Toggle Complete Syllabus lesson
    const handleToggleLessonComplete = async (lessonId: string, currentStatus: string) => {
        if (!profile || !classroom) return;

        if (!lifecycleAccess.canModifyCurriculum) {
            alert('Your learning is currently paused or concluded. Curriculum is available in read-only mode.');
            return;
        }

        const nextStatus = currentStatus === 'completed' ? 'unlocked' : 'completed';
        const completedAt = nextStatus === 'completed' ? new Date().toISOString() : null;

        try {
            const { error } = await supabaseAuth
                .from('student_topic_progress')
                .upsert({
                    student_id: profile.id,
                    classroom_id: classroom.id,
                    lesson_id: lessonId,
                    status: nextStatus,
                    unlocked_by: 'student',
                    completed_at: completedAt
                }, { onConflict: 'student_id, lesson_id' });

            if (error) throw error;

            setStudentProgress(prev => {
                const existing = prev.find(p => p.lesson_id === lessonId);
                if (existing) {
                    return prev.map(p => p.lesson_id === lessonId ? { ...p, status: nextStatus, completed_at: completedAt } : p);
                } else {
                    return [...prev, { student_id: profile.id, classroom_id: classroom.id, lesson_id: lessonId, status: nextStatus, completed_at: completedAt }];
                }
            });
        } catch (err: any) {
            console.error('Error toggling topic progress:', err);
            alert(`Failed to update progress: ${err.message}`);
        }
    };

    // Toggle Student My Spotlight (Personal Learning Focus)
    const handleToggleStudentSpotlight = async (lessonId: string) => {
        if (!profile?.id) return;
        const isCurrentlySet = studentSpotlights.studentSpotlight?.lesson_id === lessonId;

        if (isCurrentlySet) {
            setStudentSpotlights(prev => ({ ...prev, studentSpotlight: null }));
            try {
                const { error } = await supabaseAuth
                    .from('student_curriculum_spotlights')
                    .delete()
                    .eq('student_id', profile.id)
                    .eq('spotlight_type', 'student');
                if (error) throw error;
            } catch (err: any) {
                console.error('Error removing student spotlight:', err);
            }
        } else {
            const newSpotlight = {
                student_id: profile.id,
                lesson_id: lessonId,
                spotlight_type: 'student',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            setStudentSpotlights(prev => ({ ...prev, studentSpotlight: newSpotlight }));

            try {
                const { data, error } = await supabaseAuth
                    .from('student_curriculum_spotlights')
                    .upsert({
                        student_id: profile.id,
                        lesson_id: lessonId,
                        spotlight_type: 'student',
                        updated_at: new Date().toISOString()
                    }, { onConflict: 'student_id, spotlight_type' })
                    .select('*')
                    .maybeSingle();

                if (error) throw error;
                if (data) {
                    setStudentSpotlights(prev => ({ ...prev, studentSpotlight: data }));
                }
            } catch (err: any) {
                console.error('Error setting student spotlight:', err);
                alert(`Failed to set My Spotlight: ${err.message}`);
            }
        }
    };

    // Submit assignment
    const handleSubmitTask = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile || !selectedAssignment || isSubmittingTask) return;

        const videoUrlStr = submitVideoUrl.trim();
        if (!videoUrlStr) {
            alert(submissionType === 'upload' ? 'Please select a video from Google Drive!' : 'Please provide a valid video link!');
            return;
        }

        const finalSubmissionUrl = videoUrlStr;
        setIsSubmittingTask(true);

        try {

            const { data: existingMapping } = await supabaseAuth
                .from('assignment_students')
                .select('*')
                .eq('assignment_id', selectedAssignment.id)
                .eq('student_id', profile.id)
                .maybeSingle();

            let dbError = null;

            if (existingMapping) {
                const { error } = await supabaseAuth
                    .from('assignment_students')
                    .update({
                        status: 'submitted',
                        video_url: finalSubmissionUrl,
                        submitted_at: new Date().toISOString()
                    })
                    .eq('id', existingMapping.id);
                dbError = error;
            } else {
                const { error } = await supabaseAuth
                    .from('assignment_students')
                    .insert({
                        assignment_id: selectedAssignment.id,
                        student_id: profile.id,
                        status: 'submitted',
                        video_url: finalSubmissionUrl,
                        submitted_at: new Date().toISOString()
                    });
                dbError = error;
            }

            if (dbError) throw dbError;

            // Send notification to teacher and admins
            try {
                let teacherId = classroom?.id === selectedAssignment.classroom_id ? classroom.teacher_id : null;
                if (!teacherId && selectedAssignment.classroom_id) {
                    const { data: classData } = await supabaseAuth
                        .from('classrooms')
                        .select('teacher_id')
                        .eq('id', selectedAssignment.classroom_id)
                        .maybeSingle();
                    teacherId = classData?.teacher_id || null;
                }

                const { data: admins } = await supabaseAuth
                    .from('users')
                    .select('id')
                    .eq('role', 'admin');

                const notificationTitle = `Task Submission: ${profile.name}`;
                const notificationMsg = `${profile.name} submitted their response for task "${selectedAssignment.title}".`;

                const notificationInserts: any[] = [];

                if (teacherId) {
                    notificationInserts.push({
                        user_id: teacherId,
                        title: notificationTitle,
                        message: notificationMsg,
                        type: 'tasks'
                    });
                }

                (admins || []).forEach((adm: any) => {
                    if (adm.id !== teacherId) {
                        notificationInserts.push({
                            user_id: adm.id,
                            title: notificationTitle,
                            message: notificationMsg,
                            type: 'tasks'
                        });
                    }
                });

                if (notificationInserts.length > 0) {
                    const { error: notifError } = await supabaseAuth
                        .from('notifications')
                        .insert(notificationInserts);
                    if (notifError) {
                        console.error('Error writing task submission notifications:', notifError);
                    }
                }
            } catch (notifErr) {
                console.error('Failed to create notifications for task submission:', notifErr);
            }

            alert('Practice recording submitted successfully!');

            await refreshData();

            setSelectedAssignment(null);
            setSubmitVideoUrl('');
            setSubmitVideoFile(null);
        } catch (err: any) {
            console.error('Error submitting assignment:', err);
            alert(`Failed to submit practice recording: ${err.message}`);
        } finally {
            setIsSubmittingTask(false);
        }
    };

    // Excuse absence request
    const handleSubmitExcuse = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile || !classroom || isSubmittingExcuse) return;

        const dateStr = excuseDate.trim();
        if (!dateStr) {
            setExcuseError('Please select an absence date!');
            return;
        }

        setExcuseError(null);
        setIsSubmittingExcuse(true);

        try {
            // Check if this date was already fulfilled early as an alternative class
            const fulfilledEarly = attendance.find(a => {
                if (!a.on_behalf_of_date || !a.date) return false;
                const actClean = a.date.split('T')[0].split(' ')[0];
                const behalfClean = a.on_behalf_of_date.split('T')[0].split(' ')[0];
                return behalfClean === dateStr && actClean !== dateStr && ['present', 'late', 'absent', 'excused'].includes((a.status || '').toLowerCase());
            });

            if (fulfilledEarly) {
                const actDateClean = fulfilledEarly.date.split('T')[0].split(' ')[0];
                setExcuseError(`This class was already fulfilled early on ${actDateClean} as an alternative class. No attendance is required and no leave request is needed.`);
                setIsSubmittingExcuse(false);
                return;
            }

            // Get student's active classroom IDs
            const currentAllIds = classroomIdsRef.current.length > 0
                ? classroomIdsRef.current
                : [classroom.id].filter(id => id && id !== 'synthetic-classroom');

            // 1. Fetch permanent batch schedules for student's classrooms on dayOfWeek
            const [year, month, day] = dateStr.split('-').map(Number);
            const selectedClassDate = new Date(year, month - 1, day);
            const dayOfWeek = selectedClassDate.getDay();

            const { data: permSchedules } = currentAllIds.length > 0
                ? await supabaseAuth
                    .from('batch_schedules')
                    .select('classroom_id, day_of_week, start_time')
                    .in('classroom_id', currentAllIds)
                    .eq('day_of_week', dayOfWeek)
                : { data: [] };

            // 2. Fetch temporary classes for dateStr
            const { data: tempClasses } = await supabaseAuth
                .from('temporary_classes')
                .select('id, classroom_id, class_date, start_time')
                .eq('class_date', dateStr);

            // Filter temp classes relevant to this student
            const studentTempClasses = (tempClasses || []).filter(tc => 
                currentAllIds.includes(tc.classroom_id) || currentAllIds.includes(tc.id)
            );

            // 3. Fetch session student overrides (makeup classes) for student on dateStr
            const { data: sessionOverrides } = await supabaseAuth
                .from('session_student_overrides')
                .select('id, target_classroom_id, override_date')
                .eq('student_id', profile.id)
                .eq('override_date', dateStr);

            // 4. Fetch active classroom holidays matching dateStr (either as holiday_date or as scheduled alternative_date)
            const { data: relevantHolidays } = currentAllIds.length > 0
                ? await supabaseAuth
                    .from('classroom_holidays')
                    .select('id, classroom_id, holiday_date, holiday_type, alternative_date, reason, status')
                    .in('classroom_id', currentAllIds)
                    .eq('status', 'active')
                    .or(`holiday_date.eq.${dateStr},alternative_date.eq.${dateStr}`)
                : { data: [] };

            const matchingHolidayOff = (relevantHolidays || []).find(
                (h: any) => String(h.holiday_date || '').split('T')[0] === dateStr
            );
            const matchingAltHoliday = (relevantHolidays || []).find(
                (h: any) =>
                    String(h.alternative_date || '').split('T')[0] === dateStr &&
                    ['with_alternative', 'alternative_scheduled'].includes(h.holiday_type)
            );

            if (matchingHolidayOff) {
                const altDateClean = matchingHolidayOff.alternative_date
                    ? String(matchingHolidayOff.alternative_date).split('T')[0]
                    : null;
                if (
                    altDateClean &&
                    ['with_alternative', 'alternative_scheduled'].includes(matchingHolidayOff.holiday_type)
                ) {
                    setExcuseDate(altDateClean);
                    setExcuseError(
                        `${dateStr} is declared as a Class Off (holiday). Your replacement class is scheduled on ${altDateClean}. We have selected ${altDateClean} for you — please submit again to request leave for the alternative class.`
                    );
                } else {
                    setExcuseError(
                        `${dateStr} is declared as a Class Off (holiday) for this classroom. No leave request is needed.`
                    );
                }
                setIsSubmittingExcuse(false);
                return;
            }

            const matchingPermSched = (permSchedules || [])[0];
            const matchingTempClass = (studentTempClasses || [])[0];
            const matchingOverride = (sessionOverrides || [])[0];

            const hasClassOnDate = Boolean(matchingPermSched || matchingTempClass || matchingOverride || matchingAltHoliday);

            if (!hasClassOnDate) {
                setExcuseError(`Leave can only be requested for dates on which you have a scheduled class (Permanent, Alternative, or Temporary). You have no class scheduled on ${dateStr}.`);
                setIsSubmittingExcuse(false);
                return;
            }

            // Future calendar date check in Asia/Kolkata timezone
            const todayKolkata = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
            if (dateStr <= todayKolkata) {
                setExcuseError('Leave requests must be submitted for future class dates in Asia/Kolkata timezone.');
                setIsSubmittingExcuse(false);
                return;
            }

            const resolvedClassroomId =
                matchingAltHoliday?.classroom_id ||
                matchingPermSched?.classroom_id ||
                matchingTempClass?.classroom_id ||
                matchingOverride?.target_classroom_id ||
                classroom.id;

            // Insert leave request
            const { error: leaveError } = await supabaseAuth
                .from('leave_requests')
                .insert({
                    student_id: profile.id,
                    classroom_id: resolvedClassroomId,
                    class_date: dateStr,
                    reason: excuseReason.trim() || null,
                    status: 'pending'
                });

            if (leaveError) throw leaveError;

            const { data: admins, error: adminsError } = await supabaseAuth
                .from('users')
                .select('id')
                .eq('role', 'admin');

            if (adminsError) {
                console.error('Error fetching admin users:', adminsError);
            }

            const notificationTitle = `Leave Request: ${profile.name}`;
            const notificationMsg = `${profile.name} requested leave for class on ${dateStr}.${excuseReason.trim() ? ` Reason: ${excuseReason.trim()}` : ''}`;

            const notificationInserts: any[] = [];

            if (classroom.teacher_id) {
                notificationInserts.push({
                    user_id: classroom.teacher_id,
                    title: notificationTitle,
                    message: notificationMsg,
                    type: 'reminder'
                });
            }

            (admins || []).forEach((adm: any) => {
                if (adm.id !== classroom.teacher_id) {
                    notificationInserts.push({
                        user_id: adm.id,
                        title: notificationTitle,
                        message: notificationMsg,
                        type: 'reminder'
                    });
                }
            });

            if (notificationInserts.length > 0) {
                const { error: notifError } = await supabaseAuth
                    .from('notifications')
                    .insert(notificationInserts);
                if (notifError) {
                    console.error('Error writing notifications:', notifError);
                }
            }

            alert('Leave request submitted successfully! Your teacher will review and approve/reject it.');

            await refreshData();
            await fetchStudentLeaveRequests();

            setExcuseDate('');
            setExcuseReason('');
            setExcuseError(null);
            setShowExcuseModal(false);
        } catch (err: any) {
            console.error('Error submitting leave request:', err);
            setExcuseError(`Failed to submit leave request: ${err.message}`);
        } finally {
            setIsSubmittingExcuse(false);
        }
    };

    const handleDismissAdminBroadcast = (id: string) => {
        const updated = [...dismissedAdminBroadcasts, id];
        setDismissedAdminBroadcasts(updated);
        localStorage.setItem('kfa_dismissed_admin_messages', JSON.stringify(updated));
        handleMarkClassroomBroadcastAsRead([id]);
    };

    // Helpers
    const lessonStatusMap = useMemo(() => {
        const statusMap = new Map<string, 'locked' | 'unlocked' | 'completed'>();
        
        // 1. Explicit status overrides from student_topic_progress
        studentProgress.forEach(p => {
            if (p.lesson_id && p.status) {
                statusMap.set(p.lesson_id, p.status as 'locked' | 'unlocked' | 'completed');
            }
        });

        // 2. Sequential auto-unlock for allocated modules/chapters
        courseModules.forEach(mod => {
            const chaps = courseChapters
                .filter(c => c.module_id === mod.id)
                .sort((a, b) => a.chapter_number - b.chapter_number);
            
            const levelLessons = courseLessons
                .filter(l => chaps.some(c => c.id === l.chapter_id))
                .sort((a, b) => {
                    const chapA = chaps.find(c => c.id === a.chapter_id)!;
                    const chapB = chaps.find(c => c.id === b.chapter_id)!;
                    if (chapA.chapter_number !== chapB.chapter_number) {
                        return chapA.chapter_number - chapB.chapter_number;
                    }
                    return a.lesson_number - b.lesson_number;
                });

            for (let i = 0; i < levelLessons.length; i++) {
                const lesson = levelLessons[i];
                const currentStatus = statusMap.get(lesson.id);

                // If explicitly set in student_topic_progress, keep it
                if (currentStatus) continue;

                // Check if this lesson is allocated
                const isAllocated = allocatedLessonIds.has(lesson.id);
                if (!isAllocated) continue;

                if (i === 0) {
                    statusMap.set(lesson.id, 'unlocked');
                } else {
                    const prevLesson = levelLessons[i - 1];
                    const prevStatus = statusMap.get(prevLesson.id);
                    if (prevStatus === 'completed') {
                        statusMap.set(lesson.id, 'unlocked');
                    }
                }
            }
        });

        return statusMap;
    }, [studentProgress, courseModules, courseChapters, courseLessons, allocatedLessonIds]);

    const getLessonStatus = useCallback((lessonId: string, chapterId: string, moduleId?: string): 'locked' | 'unlocked' | 'completed' => {
        return lessonStatusMap.get(lessonId) || 'locked';
    }, [lessonStatusMap]);

    const attendanceStats = useMemo(() => ({
        total: attendance.length,
        present: attendance.filter(a => a.status === 'present').length,
        late: attendance.filter(a => a.status === 'late').length,
        absent: attendance.filter(a => a.status === 'absent').length,
        excused: attendance.filter(a => a.status === 'excused').length,
    }), [attendance]);

    const attendancePct = useMemo(() => {
        const eligibleTotal = attendanceStats.present + attendanceStats.late + attendanceStats.absent;
        return eligibleTotal > 0
            ? Math.round(((attendanceStats.present + attendanceStats.late) / eligibleTotal) * 100)
            : null;
    }, [attendanceStats]);

    const levelLabel = useMemo(() => {
        return profile?.level
            ? profile.level.charAt(0).toUpperCase() + profile.level.slice(1)
            : 'Beginner';
    }, [profile]);

    const totalAllocatedLessons = useMemo(() => {
        return allocatedLessons.length;
    }, [allocatedLessons]);

    const completedLessonsCount = useMemo(() => {
        return studentProgress.filter(p => p.status === 'completed').length;
    }, [studentProgress]);

    const sortedAllocatedLessons = useMemo(() => {
        const lessons = allocatedLessons.length > 0 ? allocatedLessons : courseLessons;
        return [...lessons].sort((a, b) => {
            const chapA = courseChapters.find(c => c.id === a.chapter_id);
            const chapB = courseChapters.find(c => c.id === b.chapter_id);
            const modA = courseModules.find(m => m.id === chapA?.module_id);
            const modB = courseModules.find(m => m.id === chapB?.module_id);

            const modNumA = modA?.module_number ?? 0;
            const modNumB = modB?.module_number ?? 0;
            if (modNumA !== modNumB) return modNumA - modNumB;

            const chapNumA = chapA?.chapter_number ?? 0;
            const chapNumB = chapB?.chapter_number ?? 0;
            if (chapNumA !== chapNumB) return chapNumA - chapNumB;

            const lessonNumA = a.lesson_number ?? 0;
            const lessonNumB = b.lesson_number ?? 0;
            return lessonNumA - lessonNumB;
        });
    }, [allocatedLessons, courseLessons, courseChapters, courseModules]);

    const learningFocus = useMemo(() => {
        if (sortedAllocatedLessons.length === 0) return null;

        // 1. Teacher Spotlight (Highest Priority)
        if (studentSpotlights.teacherSpotlight) {
            const tLesson = sortedAllocatedLessons.find(l => l.id === studentSpotlights.teacherSpotlight.lesson_id) || courseLessons.find(l => l.id === studentSpotlights.teacherSpotlight.lesson_id);
            if (tLesson) {
                const tStatus = getLessonStatus(tLesson.id, tLesson.chapter_id);
                let secSpotlight: any = null;
                if (studentSpotlights.studentSpotlight && studentSpotlights.studentSpotlight.lesson_id !== tLesson.id) {
                    const sLesson = sortedAllocatedLessons.find(l => l.id === studentSpotlights.studentSpotlight.lesson_id) || courseLessons.find(l => l.id === studentSpotlights.studentSpotlight.lesson_id);
                    if (sLesson) {
                        secSpotlight = {
                            lesson: sLesson,
                            type: 'student',
                            status: getLessonStatus(sLesson.id, sLesson.chapter_id)
                        };
                    }
                }

                return {
                    type: 'teacher_spotlight' as const,
                    badgeLabel: '⭐ Teacher Spotlight',
                    badgeType: 'teacher' as const,
                    lesson: tLesson,
                    status: tStatus,
                    recommendedBy: studentSpotlights.teacherSpotlight.recommended_by_name || 'Instructor',
                    actionLabel: tStatus === 'completed' ? 'Practice Again' : 'Practice Now',
                    secondarySpotlight: secSpotlight
                };
            }
        }

        // 2. My Spotlight (Student Focus)
        if (studentSpotlights.studentSpotlight) {
            const sLesson = sortedAllocatedLessons.find(l => l.id === studentSpotlights.studentSpotlight.lesson_id) || courseLessons.find(l => l.id === studentSpotlights.studentSpotlight.lesson_id);
            if (sLesson) {
                const sStatus = getLessonStatus(sLesson.id, sLesson.chapter_id);
                return {
                    type: 'student_spotlight' as const,
                    badgeLabel: '★ My Spotlight',
                    badgeType: 'student' as const,
                    lesson: sLesson,
                    status: sStatus,
                    actionLabel: sStatus === 'completed' ? 'Practice Again' : 'Continue Learning',
                    secondarySpotlight: null
                };
            }
        }

        // 3. Find highest / last completed lesson in sequential order
        let lastCompletedIndex = -1;
        for (let i = sortedAllocatedLessons.length - 1; i >= 0; i--) {
            if (getLessonStatus(sortedAllocatedLessons[i].id, sortedAllocatedLessons[i].chapter_id) === 'completed') {
                lastCompletedIndex = i;
                break;
            }
        }

        // Next lesson is the one right after the highest completed lesson (or first incomplete)
        let nextLesson: any = null;
        if (lastCompletedIndex >= 0 && lastCompletedIndex < sortedAllocatedLessons.length - 1) {
            nextLesson = sortedAllocatedLessons[lastCompletedIndex + 1];
        } else if (lastCompletedIndex === -1) {
            nextLesson = sortedAllocatedLessons[0];
        }

        if (nextLesson) {
            const nextStatus = getLessonStatus(nextLesson.id, nextLesson.chapter_id);
            return {
                type: 'continue_learning' as const,
                badgeLabel: nextStatus === 'unlocked' ? '▶ Continue Learning' : '🎯 Up Next',
                badgeType: nextStatus === 'unlocked' ? ('continue' as const) : ('up_next' as const),
                lesson: nextLesson,
                status: nextStatus,
                actionLabel: nextStatus === 'unlocked' ? 'Continue Lesson' : 'Start Lesson',
                secondarySpotlight: null
            };
        }

        // 4. All Caught Up
        return {
            type: 'all_caught_up' as const,
            badgeLabel: '✅ All Caught Up',
            badgeType: 'all_caught_up' as const,
            lesson: null,
            status: 'completed' as const,
            actionLabel: 'Review Syllabus',
            secondarySpotlight: null
        };
    }, [studentSpotlights, sortedAllocatedLessons, courseLessons, studentProgress, getLessonStatus]);

    const featuredLesson = useMemo(() => {
        if (learningFocus?.lesson) return learningFocus.lesson;
        if (sortedAllocatedLessons.length === 0) return null;
        return sortedAllocatedLessons[0] || null;
    }, [learningFocus, sortedAllocatedLessons]);

    useEffect(() => {
        setSelectedTopic((prev: any | null) => {
            if (!prev) return featuredLesson || null;
            const refreshed = courseLessons.find((l: any) => l.id === prev.id);
            if (!refreshed) return prev;
            if (
                refreshed.title === prev.title &&
                refreshed.material_url === prev.material_url &&
                refreshed.material_type === prev.material_type &&
                refreshed.audio_url === prev.audio_url &&
                refreshed.link_url === prev.link_url
            ) {
                return prev;
            }
            return refreshed;
        });
    }, [featuredLesson, courseLessons]);

    // Automatically expand the parent module and chapter for the active selected topic
    useEffect(() => {
        if (selectedTopic && courseChapters.length > 0) {
            const chap = courseChapters.find(c => c.id === selectedTopic.chapter_id);
            if (chap) {
                setExpandedChapters(prev => ({ ...prev, [chap.id]: true }));
                if (chap.module_id) {
                    setExpandedModules(prev => ({ ...prev, [chap.module_id]: true }));
                }
            }
        }
    }, [selectedTopic?.id, selectedTopic?.chapter_id, courseChapters]);

    const getTopicBreadcrumbs = (topic: any) => {
        const chap = courseChapters.find(c => c.id === topic.chapter_id);
        const mod = courseModules.find(m => m.id === chap?.module_id);
        if (mod && chap) {
            const parsedCat = parseModuleCategory(mod, courseCategories);
            return `${parsedCat.categoryName} · Module ${mod.module_number} · Chapter ${chap.chapter_number}`;
        }
        if (chap) {
            return `Chapter ${chap.chapter_number}`;
        }
        return '';
    };

    const getYouTubeEmbedUrl = (url: string) => {
        if (!url) return '';
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
        const match = url.match(regExp);
        if (match && match[2].length === 11) {
            return `https://www.youtube.com/embed/${match[2]}`;
        }
        return url;
    };

    const isVideoOrBlogRelease = (item: any) => {
        if (!item) return false;
        const titleLower = String(item.title || item.subject || '').toLowerCase();
        const msgLower = String(item.message || item.content || '').toLowerCase();
        const channelLower = String(item.channel || '').toLowerCase();

        if (channelLower === 'blog' || channelLower === 'video') return true;
        if (titleLower.startsWith('new video:') || titleLower.startsWith('new blog:')) return true;
        if (titleLower.includes('new video') || titleLower.includes('new blog') || titleLower.includes('blog article') || titleLower.includes('video release') || titleLower.includes('blog release')) return true;
        if (msgLower.includes('new video') || msgLower.includes('new blog') || msgLower.includes('blog article') || msgLower.includes('video release') || msgLower.includes('blog release')) return true;

        if (Array.isArray(item.recipients)) {
            if (item.recipients.some((r: any) => r._meta && (r.type === 'blog' || r.type === 'video'))) {
                return true;
            }
        }

        return false;
    };

    const unreadAdminBroadcasts = useMemo(() => {
        return broadcasts.filter(b => b.sender?.role === 'admin' && !dismissedAdminBroadcasts.includes(b.id) && !isVideoOrBlogRelease(b));
    }, [broadcasts, dismissedAdminBroadcasts]);

    const activeFeeReminderNotification = useMemo(() => {
        if (!lifecycleAccess.canViewFees || !lifecycleAccess.canReceiveOperationalNotifications) return null;
        return notifications.find(n => 
            !n.is_read && 
            !snoozedFeeNotifIds.includes(n.id) &&
            !n.title?.toLowerCase().includes('approved') &&
            (n.type === 'fee_reminder' || n.title?.toLowerCase().includes('fees due') || n.title?.toLowerCase().includes('billing reminder') || n.title?.toLowerCase().includes('classes completed'))
        );
    }, [notifications, snoozedFeeNotifIds, lifecycleAccess]);

    const [readClassroomMsgIds, setReadClassroomMsgIds] = useState<Set<string>>(() => {
        if (typeof window !== 'undefined') {
            try {
                const stored = localStorage.getItem('kfa_read_classroom_msg_ids');
                if (stored) return new Set(JSON.parse(stored));
            } catch (e) {
                console.error(e);
            }
        }
        return new Set();
    });

    const handleMarkClassroomChatAsRead = useCallback(() => {
        if (!classroomMessages || classroomMessages.length === 0) return;
        const unreadIds = classroomMessages
            .filter((m: any) => m.sender_id !== profile?.id)
            .map((m: any) => m.id);

        if (unreadIds.length === 0) return;

        setReadClassroomMsgIds(prev => {
            const updated = new Set([...Array.from(prev), ...unreadIds]);
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('kfa_read_classroom_msg_ids', JSON.stringify(Array.from(updated)));
                } catch (e) {
                    console.error(e);
                }
            }
            return updated;
        });

        if (profile?.id) {
            setNotifications(prev => prev.map(n => {
                if (n.is_read || (n.type !== 'classroom' && !n.title?.includes('New Message in'))) return n;
                return { ...n, is_read: true };
            }));

            supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', profile.id)
                .eq('type', 'classroom')
                .eq('is_read', false)
                .then(() => {});
        }
    }, [classroomMessages, profile?.id]);

    const unreadClassroomChatCount = useMemo(() => {
        if (!profile?.id || !classroomMessages || classroomMessages.length === 0) return 0;

        return classroomMessages.filter((m: any) => {
            if (m.sender_id === profile.id) return false;
            return !readClassroomMsgIds.has(m.id);
        }).length;
    }, [classroomMessages, profile?.id, readClassroomMsgIds]);

    const [readClassroomBroadcastIds, setReadClassroomBroadcastIds] = useState<Set<string>>(() => {
        if (typeof window !== 'undefined') {
            try {
                const stored = localStorage.getItem('kfa_read_classroom_broadcast_ids');
                if (stored) return new Set(JSON.parse(stored));
            } catch (e) {
                console.error(e);
            }
        }
        return new Set();
    });

    const handleMarkClassroomBroadcastAsRead = useCallback((ids: string[]) => {
        if (!ids || ids.length === 0) return;
        setReadClassroomBroadcastIds(prev => {
            const updated = new Set([...Array.from(prev), ...ids]);
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('kfa_read_classroom_broadcast_ids', JSON.stringify(Array.from(updated)));
                } catch (e) {
                    console.error(e);
                }
            }
            return updated;
        });

        if (profile?.id) {
            setNotifications(prev => prev.map(n => {
                if (n.is_read || (n.type !== 'classroom' && !n.title?.toLowerCase().includes('new message in') && !n.title?.toLowerCase().includes('group update'))) return n;
                return { ...n, is_read: true };
            }));

            supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', profile.id)
                .eq('type', 'classroom')
                .eq('is_read', false)
                .then(() => {});
        }
    }, [profile?.id]);

    const unreadClassroomBroadcastCount = useMemo(() => {
        if (!classroom?.id || !broadcasts || broadcasts.length === 0) return 0;

        const classBroadcasts = broadcasts.filter((b: any) =>
            b.recipients?.some((r: any) => (r.type === 'class' && String(r.id) === String(classroom.id)) || r.type === 'global')
        );

        return classBroadcasts.filter((b: any) => !readClassroomBroadcastIds.has(b.id)).length;
    }, [broadcasts, classroom?.id, readClassroomBroadcastIds]);

    // Auto mark classroom announcements and messages as read when viewing My Classroom tab
    useEffect(() => {
        if (activeTab === 'classroom') {
            if (classroom?.id && broadcasts && broadcasts.length > 0) {
                const classBroadcasts = broadcasts.filter((b: any) =>
                    b.recipients?.some((r: any) => (r.type === 'class' && String(r.id) === String(classroom.id)) || r.type === 'global')
                );
                if (classBroadcasts.length > 0) {
                    handleMarkClassroomBroadcastAsRead(classBroadcasts.map((b: any) => b.id));
                }
            }
            handleMarkClassroomChatAsRead();
        }
    }, [activeTab, classroom?.id, broadcasts, handleMarkClassroomBroadcastAsRead, handleMarkClassroomChatAsRead]);

    const unreadClassroomTotalCount = useMemo(() => {
        const chatCount = unreadClassroomChatCount;
        const broadcastCount = unreadClassroomBroadcastCount;
        const notifCount = notifications.filter(n => !n.is_read && (n.type === 'classroom' || n.title?.toLowerCase().includes('new message in'))).length;

        const sum = chatCount + broadcastCount;
        if (sum > 0) return sum;
        if (notifCount > 0) return notifCount;
        return 0;
    }, [unreadClassroomChatCount, unreadClassroomBroadcastCount, notifications]);

    const handleMarkMessagesAsRead = useCallback((contactId: string) => {
        if (!profile?.id || !contactId) return;

        setDirectMessages(prev => prev.map(m =>
            (m.sender_id === contactId && m.receiver_id === profile.id && m.status !== 'read')
                ? { ...m, status: 'read' }
                : m
        ));

        setNotifications(prev => prev.map(n => {
            if (n.is_read || n.type !== 'messages') return n;
            return { ...n, is_read: true };
        }));
    }, [profile?.id]);

    const unreadMessageCount = useMemo(() => {
        const unreadDirectCount = directMessages.filter(m => m.receiver_id === profile?.id && m.status !== 'read').length;

        const unreadBroadcastCount = notifications.filter(n => {
            if (n.is_read) return false;
            if (isVideoOrBlogRelease(n)) return false;
            if (n.type === 'messages') return false;

            const matchingBroadcast = broadcasts.find(b => n.title === b.subject || n.message === b.content);
            if (matchingBroadcast) {
                if (isVideoOrBlogRelease(matchingBroadcast)) return false;
                return true;
            }

            return false;
        }).length;

        return unreadDirectCount + unreadBroadcastCount;
    }, [notifications, broadcasts, directMessages, profile?.id]);

    const handleNotificationItemClick = useCallback(async (notif: any) => {
        setShowNotificationsDropdown(false);

        if (!notif.is_read) {
            setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n));
            try {
                await supabaseAuth.from('notifications').update({ is_read: true }).eq('id', notif.id);
            } catch (e) {
                console.error('Failed to mark notification read:', e);
            }
        }

        const typeLower = String(notif.type || '').toLowerCase();
        const titleLower = String(notif.title || '').toLowerCase();
        const messageLower = String(notif.message || '').toLowerCase();
        const fullText = `${titleLower} ${messageLower}`;

        // 0. Direct link / Community notification routing
        if (notif.link) {
            router.push(notif.link);
            return;
        }

        const targetSlug = notif.metadata?.slug || notif.metadata?.post_id;
        if (targetSlug) {
            router.push(`/community/discussion/${targetSlug}${notif.metadata?.reply_id ? `#reply-${notif.metadata.reply_id}` : ''}`);
            return;
        }

        if (typeLower === 'community' || titleLower.includes('community') || titleLower.includes('discussion') || fullText.includes('community post') || fullText.includes('replied to your comment')) {
            router.push('/community');
            return;
        }

        // 1. Explicit notification type routing
        if (['task', 'assignment', 'submission', 'feedback', 'grade', 'task_review', 'task_submission'].includes(typeLower)) {
            setActiveTab('tasks');
            return;
        }
        if (['curriculum', 'chapter', 'lesson', 'course', 'module'].includes(typeLower)) {
            setActiveTab('curriculum');
            return;
        }
        if (['attendance', 'attendance_log', 'schedule', 'session', 'override', 'presence'].includes(typeLower)) {
            setActiveTab('attendance');
            return;
        }
        if (['fees', 'fee_reminder', 'payment', 'billing', 'invoice'].includes(typeLower)) {
            setActiveTab('fees');
            return;
        }
        if (['mentor', 'mentor_hub', 'mentee', 'learning_circle'].includes(typeLower)) {
            setActiveTab('mentor_hub');
            return;
        }
        if (['classroom', 'class_broadcast', 'batch'].includes(typeLower)) {
            setActiveTab('classroom');
            return;
        }
        if (['policy', 'policies'].includes(typeLower)) {
            setActiveTab('policies');
            return;
        }
        if (['tools', 'library', 'resource'].includes(typeLower)) {
            setActiveTab('library');
            return;
        }

        // 2. Broadcast matching lookup
        const matchingBroadcast = broadcasts.find(b => notif.title === b.subject || notif.message === b.content);
        if (matchingBroadcast) {
            if (matchingBroadcast.channel === 'fee_management') {
                setActiveTab('fees');
                return;
            }
            if (matchingBroadcast.channel === 'classroom') {
                setActiveTab('classroom');
                return;
            }

            let feedId = 'announcements';
            let feedName = 'Announcements';
            if (matchingBroadcast.channel === 'custom_groups') {
                feedId = 'custom_groups';
                feedName = 'Group Announcements';
            } else if (!matchingBroadcast.channel && matchingBroadcast.sender?.role !== 'admin') {
                feedId = 'classroom';
                feedName = 'Class Announcements';
            } else if (matchingBroadcast.channel === 'new_joiners') {
                feedId = 'new_joiners';
                feedName = 'New Joiners Notices';
            } else if (matchingBroadcast.channel === 'voice') {
                feedId = 'voice';
                feedName = 'Voice Notes & Tones';
            }

            setSelectedMessagesFeed({ type: 'category', id: feedId, name: feedName });
            setActiveTab('messages');
            return;
        }

        // 3. Keyword / Content Smart Fallback Routing
        if (fullText.includes('task') || fullText.includes('assignment') || fullText.includes('submission') || fullText.includes('homework') || fullText.includes('practice log') || fullText.includes('review') || fullText.includes('evaluated') || fullText.includes('submitted')) {
            setActiveTab('tasks');
            return;
        }

        if (fullText.includes('curriculum') || fullText.includes('chapter') || fullText.includes('lesson') || fullText.includes('module') || fullText.includes('unlocked') || fullText.includes('course')) {
            setActiveTab('curriculum');
            return;
        }

        if (fullText.includes('attendance') || fullText.includes('absent') || fullText.includes('present') || fullText.includes('presence log') || fullText.includes('session override') || fullText.includes('makeup class') || fullText.includes('rescheduled')) {
            setActiveTab('attendance');
            return;
        }

        if (fullText.includes('fee') || fullText.includes('payment') || fullText.includes('billing') || fullText.includes('invoice') || fullText.includes('receipt') || fullText.includes('due') || fullText.includes('overdue') || fullText.includes('classes completed')) {
            setActiveTab('fees');
            return;
        }

        if (fullText.includes('mentor') || fullText.includes('mentee') || fullText.includes('learning circle') || fullText.includes('guidance')) {
            setActiveTab('mentor_hub');
            return;
        }

        if (fullText.includes('classroom') || fullText.includes('batch') || fullText.includes('live class') || fullText.includes('class started') || fullText.includes('meeting')) {
            setActiveTab('classroom');
            return;
        }

        if (fullText.includes('policy') || fullText.includes('policies') || fullText.includes('rule')) {
            setActiveTab('policies');
            return;
        }

        if (fullText.includes('tanpura') || fullText.includes('metronome') || fullText.includes('tuner') || fullText.includes('tool') || fullText.includes('practice suite') || fullText.includes('notation') || fullText.includes('sur to notation') || fullText.includes('flute to notes')) {
            setActiveTab('library');
            return;
        }

        // 4. Direct Chat Contact match
        const contactTitle = titleLower.replace(/^new message:\s*/i, '').trim();
        const contact = [
            ...(classroom?.teacher_id ? [{ id: classroom.teacher_id, name: classroom.teacher_name || 'Academy Instructor' }] : []),
            ...admins.map((a: any) => ({ id: a.id, name: a.name })),
            ...classmates.map((c: any) => ({ id: c.id, name: c.name }))
        ].find(c => c.name.toLowerCase() === contactTitle || c.name.toLowerCase().includes(contactTitle) || (contactTitle && contactTitle.includes(c.name.toLowerCase())));

        if (contact) {
            setSelectedMessagesFeed({ type: 'chat', id: contact.id, name: contact.name });
            setActiveTab('messages');
            return;
        }

        // Default fallback to messages tab
        setActiveTab('messages');
    }, [broadcasts, classroom?.teacher_id, classroom?.teacher_name, admins, classmates]);

    if (loading) {
        return (
            <div className="h-screen w-full flex flex-col items-center justify-center bg-[#f8fafc]">
                <Loader2 className="w-10 h-10 animate-spin text-[#d46211] mb-4" />
                <p className="font-semibold text-slate-655 animate-pulse" style={{ fontFamily: 'Lexend, sans-serif' }}>Syncing Academy Files...</p>
            </div>
        );
    }

    if (!classroom) {
        return (
            <div className="h-screen w-full flex flex-col items-center justify-center bg-[#f8fafc] text-center p-6" style={{ fontFamily: 'Lexend, sans-serif' }}>
                <div className="w-24 h-24 bg-amber-50 rounded-full flex items-center justify-center mb-6 border border-amber-100 shadow-sm">
                    <Clock className="w-12 h-12 text-amber-500" />
                </div>
                <h1 className="text-2xl md:text-3xl font-black text-slate-800 mb-3 tracking-tight">Account Pending Assignment</h1>
                <p className="text-slate-600 max-w-md font-medium leading-relaxed">
                    Welcome to the Krishna Flute Academy! You have successfully created your account.
                    Please wait for your instructor to assign you to a batch. You will have full access to your curriculum and dashboard once assigned.
                </p>
                <button onClick={handleLogout} className="mt-8 px-6 py-3 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2">
                    <LogOut className="w-5 h-5" /> Sign Out
                </button>
            </div>
        );
    }

    return (
        <>
            {showPracticeSuite && (
                <PracticeSuiteModal
                    defaultTab={practiceSuiteTab}
                    isComboMode={practiceSuiteTab === 'combosetup'}
                    onClose={() => setShowPracticeSuite(false)}
                />
            )}

            {showFluteTuner && (
                <FluteTunerModal
                    onClose={() => setShowFluteTuner(false)}
                />
            )}

            {showSurToNotation && (
                <SurToNotationModal
                    onClose={() => setShowSurToNotation(false)}
                />
            )}

            <div className="flex min-h-screen bg-[#FAF6F0]" style={{ fontFamily: 'Lexend, sans-serif' }}>
                {/* Google Fonts */}
                <link href="https://fonts.googleapis.com/css2?family=Lexend:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet" />
                <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0" rel="stylesheet" />

                {/* Sidebar Overlay Backdrop for Mobile */}
                {mobileSidebarOpen && (
                    <div
                        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs md:hidden"
                        onClick={() => setMobileSidebarOpen(false)}
                    />
                )}

                {/* Sidebar Navigation */}
                <aside className={`
                    w-72 border-r border-[#E6E1DA] bg-white flex flex-col shrink-0 z-40 transition-transform duration-300
                    fixed md:sticky top-0 left-0 h-screen
                    ${mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
                `}>
                    <div 
                        onClick={() => { setActiveTab('overview'); setMobileSidebarOpen(false); }}
                        className="p-6 flex flex-col justify-center border-b border-slate-150 cursor-pointer select-none"
                        role="button"
                        tabIndex={0}
                        title="Academy Portal Overview"
                    >
                        <h1 className="font-black text-xl leading-tight text-slate-950">
                            Krishna Flute
                        </h1>
                        <p className="text-xs font-semibold text-[#b45309] mt-0.5 uppercase tracking-wider">
                            Academy Portal
                        </p>
                    </div>

                    {/* Sidebar Profile Card */}
                    <div className="p-4 border-b border-slate-150 bg-slate-50/55">
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#ecb613]/25 to-amber-50 flex items-center justify-center overflow-hidden border border-slate-100 shadow-xs">
                                {profile?.profile_pic_url ? (
                                    <img src={profile.profile_pic_url} alt={profile.name} className="w-full h-full object-cover" />
                                ) : (
                                    <span className="text-[#d46211] text-base font-extrabold">{profile?.name?.charAt(0)}</span>
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="font-extrabold text-xs text-slate-800 truncate">{profile?.name}</p>
                                <p className="text-[10px] font-semibold text-slate-400 truncate mt-0.5">{profile?.email}</p>
                            </div>
                        </div>
                    </div>

                    {/* Sidebar Navigation Options */}
                    <nav className="p-4 flex-1 space-y-1.5 overflow-y-auto">
                        {[
                            { id: 'overview', label: 'Overview', icon: BarChart2 },
                            { id: 'classroom', label: 'My Classroom', icon: Users },
                            { id: 'curriculum', label: 'Curriculum Progress', icon: BookOpen },
                            { id: 'tasks', label: 'Tasks & Submissions', icon: ClipboardList },
                            { id: 'messages', label: 'Message Center', icon: Mail },
                            { id: 'attendance', label: 'Attendance & Leave', icon: Calendar },
                            { id: 'library', label: 'Tools', icon: FileText },
                            { id: 'fees', label: 'Fees & Payments', icon: CreditCard },
                            { id: 'mentor_hub', label: 'Mentor Hub', icon: Sparkles },
                            { id: 'policies', label: 'Policies & How-To', icon: Scroll },
                            { id: 'settings', label: 'Profile Settings', icon: User },
                        ].filter(item => {
                            if (!lifecycleAccess.canAccessClassroom) {
                                return ['overview', 'curriculum', 'library', 'policies', 'settings'].includes(item.id);
                            }
                            return true;
                        }).map((item) => {
                            const Icon = item.icon;
                            const active = activeTab === item.id;
                            const isClassroomItem = item.id === 'classroom';
                            const isMessagesItem = item.id === 'messages';

                            const hasClassroomUnread = isClassroomItem && unreadClassroomTotalCount > 0;
                            const hasDirectUnread = isMessagesItem && unreadMessageCount > 0;
                            const hasUnreadItem = hasClassroomUnread || hasDirectUnread;

                            return (
                                <button
                                    key={item.id}
                                    onClick={() => {
                                        setActiveTab(item.id as any);
                                        setMobileSidebarOpen(false);
                                    }}
                                    className={`w-full flex items-center gap-3 py-3 transition-all relative ${
                                        active
                                            ? hasClassroomUnread
                                                ? 'bg-amber-500/15 text-amber-900 font-black border-l-4 border-amber-500 pl-3.5 pr-4 rounded-r-2xl shadow-xs'
                                                : 'bg-[#FAF5EE] text-[#7C5E3F] font-black border-l-4 border-[#7C5E3F] pl-3.5 pr-4 rounded-r-2xl'
                                            : hasUnreadItem
                                                ? 'bg-amber-500/15 text-amber-900 font-bold border-l-4 border-amber-500 pl-3.5 pr-4 rounded-r-2xl shadow-xs animate-pulse'
                                                : 'text-[#5C5852] hover:bg-[#FAF5EE]/50 hover:text-[#7C5E3F] px-4 rounded-xl'
                                    }`}
                                >
                                    <Icon className={`w-[22px] h-[22px] shrink-0 ${
                                        hasClassroomUnread
                                            ? 'text-amber-600 animate-bounce'
                                            : active
                                                ? 'text-[#7C5E3F]'
                                                : hasDirectUnread
                                                    ? 'text-amber-500'
                                                    : 'text-slate-400'
                                    }`} />
                                    <span className="text-sm font-semibold">{item.label}</span>
                                    {item.id === 'tasks' && assignments.filter(a => a.status === 'pending').length > 0 && (
                                        <span className="ml-auto w-5 h-5 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center shrink-0 animate-in scale-in duration-200">
                                            {assignments.filter(a => a.status === 'pending').length}
                                        </span>
                                    )}
                                    {item.id === 'classroom' && classroom?.is_live && (
                                        <span className="ml-auto px-2 py-0.5 text-[8px] font-black uppercase bg-red-500 text-white rounded-full animate-pulse tracking-wide shadow-xs shrink-0 select-none">
                                            Live
                                        </span>
                                    )}
                                    {item.id === 'classroom' && !classroom?.is_live && unreadClassroomTotalCount > 0 && (
                                        <span className="ml-auto w-5 h-5 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center shrink-0 animate-in scale-in duration-200 shadow-2xs">
                                            {unreadClassroomTotalCount}
                                        </span>
                                    )}
                                    {item.id === 'messages' && unreadMessageCount > 0 && (
                                        <span className="ml-auto w-5 h-5 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center shrink-0 animate-in scale-in duration-200">
                                            {unreadMessageCount}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </nav>

                    {/* KFA Community Link */}
                    <div className="px-4 py-2 border-t border-slate-150">
                        <Link
                            href="/community"
                            target="_blank"
                            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-amber-500/10 text-amber-900 font-bold text-xs hover:bg-amber-500/20 transition-all border border-amber-300/40"
                        >
                            <span className="flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-amber-600" />
                                <span>KFA Community</span>
                            </span>
                            <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-200/60 text-amber-900">
                                Forum
                            </span>
                        </Link>
                    </div>

                    {/* Visit Main Website (Outside Academy Portal) */}
                    <div className="px-4 py-1.5 border-t border-slate-150">
                        <Link
                            href="/"
                            onClick={() => setMobileSidebarOpen(false)}
                            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors group"
                            title="Visit Main Website"
                        >
                            <Globe className="w-[18px] h-[18px] shrink-0 text-slate-400 group-hover:text-[#d46211] transition-colors" />
                            <span className="text-xs font-semibold">Visit Main Website</span>
                        </Link>
                    </div>

                    {/* Logout Button Footer */}
                    <div className="p-4 border-t border-slate-150">
                        <button
                            onClick={handleLogout}
                            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-red-600 hover:bg-red-50 transition-colors"
                        >
                            <LogOut className="w-[22px] h-[22px] shrink-0 text-red-500" />
                            <span className="text-sm font-semibold">Logout</span>
                        </button>
                    </div>
                </aside>

                {/* Mobile Header */}
                <div className="flex-1 flex flex-col min-w-0">
                    <header className="h-16 bg-[#FAF6F0]/85 backdrop-blur-md border-b border-[#E6E1DA] flex items-center justify-between px-4 sm:px-6 md:px-8 sticky top-0 z-30">
                        <div className="flex items-center gap-2 sm:gap-3">
                            <button
                                onClick={() => setMobileSidebarOpen(true)}
                                className="md:hidden p-2 -ml-2 rounded-lg text-slate-700 hover:bg-[#FAF5EE] transition-colors"
                                aria-label="Open Menu"
                            >
                                <Menu className="w-5.5 h-5.5 text-[#5C5852]" />
                            </button>
                            <div className="hidden md:flex text-[#7C5E3F]">
                                <Music className="w-5 h-5" />
                            </div>
                            <h2 className="text-[#3E3A35] font-extrabold tracking-tight capitalize text-sm md:text-base">
                                {activeTab === 'library' ? 'Tools' : activeTab === 'tasks' ? 'Tasks & Submissions' : activeTab === 'settings' ? 'Profile Settings' : activeTab === 'policies' ? 'Policies & How-To' : activeTab}
                            </h2>
                        </div>

                        <div className="flex items-center gap-4 text-[#5C5852]">
                            <div className="relative flex" ref={notifDropdownRef}>
                                <button
                                    onClick={() => setShowNotificationsDropdown(!showNotificationsDropdown)}
                                    className="p-1.5 hover:bg-[#FAF5EE] rounded-full transition-colors relative focus:outline-hidden"
                                >
                                    <span className="material-symbols-outlined text-xl text-[#5C5852]">notifications</span>
                                    {notifications.filter(n => !n.is_read && !isVideoOrBlogRelease(n)).length > 0 && (
                                        <span className="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-[#d49900] text-white text-[9px] font-black leading-none shadow-sm animate-in scale-in duration-200">
                                            {notifications.filter(n => !n.is_read && !isVideoOrBlogRelease(n)).length}
                                        </span>
                                    )}
                                </button>

                                {showNotificationsDropdown && (
                                    <div className="fixed right-4 top-16 w-[calc(100vw-2rem)] max-w-[320px] sm:max-w-sm md:absolute md:-right-2 md:top-full md:mt-2 md:w-96 bg-[#FAF6F0] rounded-xl border border-[#E6E1DA] shadow-xl py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                                        <div className="px-4 py-2 border-b border-[#E6E1DA] flex items-center justify-between">
                                            <span className="font-bold text-sm text-[#3E3A35]">Notifications</span>
                                            {notifications.filter(n => !n.is_read && !isVideoOrBlogRelease(n)).length > 0 && (
                                                <button
                                                    onClick={markAllNotificationsAsRead}
                                                    className="text-xs text-[#7C5E3F] hover:underline font-semibold"
                                                >
                                                    Mark all as read
                                                </button>
                                            )}
                                        </div>

                                        {pushPermission === false && (
                                            <div className="mx-4 my-2 p-3 bg-[#FAF5EE] rounded-lg border border-[#d49900]/20 flex flex-col gap-1.5">
                                                <div className="flex gap-2">
                                                    <span className="material-symbols-outlined text-base text-[#d49900] shrink-0">notifications_active</span>
                                                    <div className="flex flex-col text-left">
                                                        <span className="text-[11px] font-bold text-[#3E3A35]">Enable Web Alerts</span>
                                                        <span className="text-[9px] text-slate-500 leading-normal">Get pop-up and sound alerts on this device when classes start.</span>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={requestPushPermission}
                                                    className="w-full py-1 text-center bg-[#7C5E3F] hover:bg-[#6A4E31] text-white font-semibold text-[10px] rounded-md transition-colors"
                                                >
                                                    Allow Alerts
                                                </button>
                                            </div>
                                        )}

                                        <div className="max-h-64 overflow-y-auto">
                                            {notifications.filter(n => !isVideoOrBlogRelease(n)).length === 0 ? (
                                                <div className="px-4 py-6 text-center text-slate-400 text-xs">
                                                    No notifications yet.
                                                </div>
                                            ) : (
                                                notifications.filter(n => !isVideoOrBlogRelease(n)).map((notif) => (
                                                    <div
                                                        key={notif.id}
                                                        onClick={() => handleNotificationItemClick(notif)}
                                                        className={`px-4 py-2.5 hover:bg-[#FAF1E6]/80 transition-colors border-b border-[#F5EFE6] last:border-b-0 flex flex-col gap-0.5 text-left cursor-pointer ${!notif.is_read ? 'bg-[#FAF5EE] font-medium' : ''}`}
                                                    >
                                                        <div className="flex justify-between items-start gap-1">
                                                            <span className={`text-xs text-[#3E3A35] ${!notif.is_read ? 'font-bold' : ''}`}>{notif.title}</span>
                                                            <span className="text-[10px] text-slate-400 shrink-0">
                                                                {new Date(notif.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                                                            </span>
                                                        </div>
                                                        <span className="text-xs text-slate-655 line-clamp-2 leading-relaxed">{htmlToPlainText(notif.message)}</span>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="h-6 w-[1px] bg-[#E6E1DA] hidden sm:block"></div>

                            {profile?.profile_pic_url ? (
                                <img src={profile.profile_pic_url} alt={profile.name} className="w-8 h-8 rounded-xl object-cover border border-[#E6E1DA] shadow-xs" />
                            ) : (
                                <div className="w-8 h-8 rounded-xl bg-[#FAF5EE] border border-[#E6E1DA] flex items-center justify-center text-[#7C5E3F] font-bold text-xs">
                                    {profile?.name?.charAt(0) || 'S'}
                                </div>
                            )}

                            <button onClick={handleLogout} className="md:hidden text-rose-500 p-2">
                                <LogOut className="w-4 h-4" />
                            </button>
                        </div>
                    </header>

                    {/* Main Content Area */}
                    <main className="flex-1 p-3 sm:p-6 md:p-8 w-full max-w-[1400px]">
                        {/* Fee Notification Banner */}
                        {feeDataLoaded && feeStatus && activeTab !== 'fees' && profile && profile.status !== 'archived' && profile.status !== 'inactive' && (
                            <div className="mb-6 animate-in fade-in slide-in-from-top-4 duration-300">
                                {(() => {
                                    const classesLeft = profile.fees_classes_paid || 0;

                                    // Hide notifications if there is a pending payment reported by the student
                                    if (feeStatus?.hasPendingPayment) return null;

                                    let bannerType: 'overdue' | 'due' | null = null;
                                    let bannerTitle = '';
                                    let bannerMessage: React.ReactNode = '';
                                    let buttonText = 'PAY FEES';

                                    const authFinState = authoritativeFeeStatus?.financialState;
                                    const effectiveBal = authoritativeFeeStatus !== null && authoritativeFeeStatus !== undefined
                                        ? authoritativeFeeStatus.effectiveBalance
                                        : classesLeft;

                                    // Canonical State Rules:
                                    // balance < 0 -> PAYMENT_OVERDUE (red warning, live class blocked)
                                    // balance = 0 -> FEE_DUE (amber warning, live class allowed)
                                    // balance > 0 -> GOOD_STANDING (no warning banner)
                                    if (authFinState === 'PAYMENT_OVERDUE' || effectiveBal < 0) {
                                        bannerType = 'overdue';
                                        bannerTitle = 'Fee Payment Pending';
                                        bannerMessage = 'Your fee payment is pending. Please complete the payment to continue your classes. Live class access is paused until payment is completed.';
                                    } else if (authFinState === 'FEE_DUE' || effectiveBal === 0) {
                                        bannerType = 'due';
                                        bannerTitle = 'Fee Payment Due';
                                        bannerMessage = 'Your current class package has been completed. Please complete your next fee payment to continue your classes. You can still join your upcoming class.';
                                    }

                                    if (!bannerType) return null;

                                    let bgClass = '';
                                    let borderClass = '';
                                    let titleColor = '';
                                    let msgColor = '';
                                    let btnClass = '';
                                    let iconColor = '';
                                    let Icon = Clock;

                                    if (bannerType === 'overdue') {
                                        bgClass = 'bg-rose-50';
                                        borderClass = 'border-rose-500';
                                        titleColor = 'text-rose-800';
                                        msgColor = 'text-rose-600/90';
                                        btnClass = 'bg-rose-600 hover:bg-rose-700 text-white';
                                        iconColor = 'text-rose-600 bg-rose-100';
                                        Icon = AlertTriangle;
                                    } else { // due (amber)
                                        bgClass = 'bg-amber-50';
                                        borderClass = 'border-amber-500';
                                        titleColor = 'text-amber-800';
                                        msgColor = 'text-amber-700/90';
                                        btnClass = 'bg-amber-600 hover:bg-amber-700 text-white';
                                        iconColor = 'text-amber-600 bg-amber-100';
                                        Icon = Clock;
                                    }

                                    return (
                                        <div className={`${bgClass} border border-l-4 ${borderClass} p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs relative overflow-hidden`}>
                                            <div className="flex items-start sm:items-center gap-3.5 min-w-0 text-left">
                                                <div className={`p-2 sm:p-2.5 ${iconColor} rounded-xl shrink-0 relative z-10 mt-0.5 sm:mt-0`}>
                                                    <Icon className="w-5 h-5" />
                                                </div>
                                                <div className="min-w-0 space-y-1">
                                                    <p className={`text-lg sm:text-xl font-semibold ${titleColor} leading-snug`}>{bannerTitle}</p>
                                                    <p className={`text-sm sm:text-base font-normal leading-relaxed ${msgColor} break-words`}>
                                                        {bannerMessage}
                                                    </p>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => setActiveTab('fees')}
                                                className={`w-full sm:w-auto min-h-[44px] text-[15px] sm:text-base font-semibold px-5 py-2.5 rounded-xl transition-all active:scale-95 shadow-xs shrink-0 inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer ${btnClass}`}
                                            >
                                                {buttonText} <ChevronRight className="w-4 h-4" />
                                            </button>
                                        </div>
                                    );
                                })()}
                            </div>
                        )}

                        {/* ── Layer 2: Persistent Live Class Bar ── */}
                        {liveClassroom && (
                            <div className="mb-6 bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in slide-in-from-top-3 duration-300 text-left">
                                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                                    <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs text-white flex items-center justify-center shrink-0 shadow-xs">
                                        <span className="relative flex h-3 w-3">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-200 opacity-75"></span>
                                            <span className="relative inline-flex rounded-full h-3 w-3 bg-white"></span>
                                        </span>
                                    </div>
                                    <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-[9px] font-black uppercase tracking-wider bg-black/30 text-white px-2.5 py-0.5 rounded-full font-mono flex items-center gap-1.5">
                                                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse"></span>
                                                LIVE NOW
                                            </span>
                                            <span className="text-xs font-extrabold text-white/95">
                                                {liveClassroom.name || 'Live Class'} • Online
                                            </span>
                                            {liveClassroom.live_session_started_at && (
                                                <span className="text-[10px] text-white/75 font-mono">
                                                    (Started at {new Date(liveClassroom.live_session_started_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })})
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-white/90 font-medium">
                                            Your class has started. Instructor: {liveClassroom.teacher_name || 'Academy Instructor'}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 sm:self-center w-full sm:w-auto shrink-0">
                                    {authoritativeFeeStatus && !authoritativeFeeStatus.canJoinLiveClass ? (
                                        <button
                                            type="button"
                                            onClick={() => setShowPaymentPendingModal(true)}
                                            className="w-full sm:w-auto px-6 py-3 bg-white/90 text-amber-800 hover:bg-white transition-all font-black rounded-xl text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 font-sans tracking-wide cursor-pointer min-h-[44px]"
                                        >
                                            <AlertCircle className="w-4 h-4 text-amber-600" />
                                            <span>Payment Overdue</span>
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleJoinLiveClass}
                                            className="w-full sm:w-auto px-6 py-3 bg-white text-red-600 hover:bg-slate-50 hover:text-red-700 transition-all font-black rounded-xl text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 font-sans tracking-wide cursor-pointer min-h-[44px]"
                                        >
                                            <span>Join Class</span>
                                            <ArrowRight className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'overview') && (
                            <div style={{ display: activeTab === 'overview' ? 'block' : 'none' }}>
                                <OverviewTab
                                    profile={profile}
                                    payments={payments}
                                    classroom={classroom}
                                    assignments={assignments}
                                    broadcasts={broadcasts}
                                    unreadAdminBroadcasts={unreadAdminBroadcasts}
                                    setActiveTab={setActiveTab}
                                    onNavigateToFeed={setSelectedMessagesFeed}
                                    handleDismissAdminBroadcast={handleDismissAdminBroadcast}
                                    levelLabel={levelLabel}
                                    attendancePct={attendancePct}
                                    attendanceStats={attendanceStats}
                                    featuredLesson={featuredLesson}
                                    setSelectedTopic={setSelectedTopic}
                                    setShowMaterialPopup={setShowMaterialPopup}
                                    setPracticeSuiteTab={setPracticeSuiteTab}
                                    setShowPracticeSuite={setShowPracticeSuite}
                                    classmates={classmates}
                                    studentAllocations={studentAllocations}
                                    studentProgress={studentProgress}
                                    courseLessons={allocatedLessons}
                                    courseChapters={allocatedChapters}
                                    courseModules={allocatedModules}
                                    attendance={attendance}
                                    batchSchedules={batchSchedules}
                                    makeupSchedules={makeupSchedules}
                                    learningFocus={learningFocus}
                                    studentSpotlights={studentSpotlights}
                                    onToggleStudentSpotlight={handleToggleStudentSpotlight}
                                    onOpenGuideModal={handleOpenGuideModal}
                                    onOpenTuner={() => handleOpenFluteTuner('student_dashboard_overview')}
                                    onOpenSurToNotation={() => handleOpenSurToNotation('student_dashboard_overview')}
                                    onNavigateToTopic={handleNavigateToTopicFromOverview}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'classroom') && (
                            <div style={{ display: activeTab === 'classroom' ? 'block' : 'none' }}>
                                <ClassroomTab
                                    classroom={classroom}
                                    activeRooms={activeRooms}
                                    setClassroom={setClassroom}
                                    classmates={classmates}
                                    mergedLogs={mergedLogs}
                                    profile={profile}
                                    batchSchedules={batchSchedules}
                                    makeupSchedules={makeupSchedules}
                                    refreshData={refreshData}
                                    classNotes={classNotes}
                                    assignments={assignments}
                                    broadcasts={broadcasts}
                                    classroomMessages={classroomMessages.filter(message => message.classroom_id === classroom?.id)}
                                    isSendingClassroomMessage={isSendingClassroomMessage}
                                    onSendClassroomMessage={handleSendClassroomMessage}
                                    onSelectAssignment={(asg) => {
                                        setSelectedAssignment(asg);
                                        setSubmitVideoUrl(asg?.video_url || '');
                                    }}
                                    hasUnreadClassroomMessages={unreadClassroomChatCount > 0}
                                    onMarkClassroomChatAsRead={handleMarkClassroomChatAsRead}
                                    onMarkClassroomBroadcastAsRead={handleMarkClassroomBroadcastAsRead}
                                    attendance={attendance}
                                    canJoinLiveClass={authoritativeFeeStatus?.canJoinLiveClass ?? true}
                                    onRestrictedLiveAccessClick={() => setShowPaymentPendingModal(true)}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'curriculum') && (
                            <div style={{ display: activeTab === 'curriculum' ? 'block' : 'none' }}>
                                <CurriculumTab
                                    classroom={classroom}
                                    courseCategories={courseCategories}
                                    courseModules={allocatedModules}
                                    courseChapters={allocatedChapters}
                                    courseLessons={allocatedLessons}
                                    completedLessonsCount={completedLessonsCount}
                                    totalAllocatedLessons={totalAllocatedLessons}
                                    expandedModules={expandedModules}
                                    setExpandedModules={setExpandedModules}
                                    expandedChapters={expandedChapters}
                                    setExpandedChapters={setExpandedChapters}
                                    getLessonStatus={getLessonStatus}
                                    selectedTopic={selectedTopic}
                                    setSelectedTopic={setSelectedTopic}
                                    handleToggleLessonComplete={handleToggleLessonComplete}
                                    getTopicBreadcrumbs={getTopicBreadcrumbs}
                                    setShowMaterialPopup={setShowMaterialPopup}
                                    classmates={classmates}
                                    onRefreshCurriculum={refreshData}
                                    studentSpotlights={studentSpotlights}
                                    onToggleStudentSpotlight={handleToggleStudentSpotlight}
                                    lessonDescriptions={lessonDescriptions}
                                    loadingDescriptionLessonId={loadingDescriptionLessonId}
                                    descriptionErrorLessonId={descriptionErrorLessonId}
                                    onRetryLessonDescription={fetchLessonDescription}
                                    isReadOnly={!lifecycleAccess.canModifyCurriculum}
                                    curriculumMode={lifecycleAccess.curriculumMode}
                                    openMobileViewerRequested={openMobileViewerOnCurriculum}
                                    onResetMobileViewerRequest={() => setOpenMobileViewerOnCurriculum(false)}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'tasks') && (
                            <div style={{ display: activeTab === 'tasks' ? 'block' : 'none' }}>
                                <TasksTab
                                    assignments={assignments}
                                    selectedAssignment={selectedAssignment}
                                    setSelectedAssignment={setSelectedAssignment}
                                    submitVideoUrl={submitVideoUrl}
                                    setSubmitVideoUrl={setSubmitVideoUrl}
                                    submissionType={submissionType}
                                    setSubmissionType={setSubmissionType}
                                    isSubmittingTask={isSubmittingTask}
                                    handleSubmitTask={handleSubmitTask}
                                    onNavigateToGuide={handleNavigateToGuide}
                                    onOpenGuideModal={handleOpenGuideModal}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'messages') && (
                            <div style={{ display: activeTab === 'messages' ? 'block' : 'none' }}>
                                <MessagesTab
                                    broadcasts={broadcasts}
                                    playVoiceNote={playVoiceNote}
                                    playingAudioId={playingAudioId}
                                    classroom={classroom}
                                    classmates={classmates}
                                    directMessages={directMessages}
                                    onSendDirectMessage={handleSendDirectMessage}
                                    profile={profile}
                                    admins={admins}
                                    notifications={notifications}
                                    setNotifications={setNotifications}
                                    onMarkMessagesAsRead={handleMarkMessagesAsRead}
                                    selectedFeedProp={selectedMessagesFeed}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'attendance') && (
                            <div style={{ display: activeTab === 'attendance' ? 'block' : 'none' }}>
                                <AttendanceTab
                                    attendanceStats={attendanceStats}
                                    mergedLogs={mergedLogs}
                                    attendanceRecords={attendance}
                                    myLeaveRequests={myLeaveRequests}
                                    showExcuseModal={showExcuseModal}
                                    setShowExcuseModal={setShowExcuseModal}
                                    excuseDate={excuseDate}
                                    setExcuseDate={setExcuseDate}
                                    excuseReason={excuseReason}
                                    setExcuseReason={setExcuseReason}
                                    excuseError={excuseError}
                                    setExcuseError={setExcuseError}
                                    isSubmittingExcuse={isSubmittingExcuse}
                                    handleSubmitExcuse={handleSubmitExcuse}
                                    onNavigateToGuide={handleNavigateToGuide}
                                    onOpenGuideModal={handleOpenGuideModal}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'library') && (
                            <div style={{ display: activeTab === 'library' ? 'block' : 'none' }}>
                                <LibraryTab
                                    setPracticeSuiteTab={setPracticeSuiteTab}
                                    setShowPracticeSuite={setShowPracticeSuite}
                                    onOpenTuner={() => handleOpenFluteTuner('student_dashboard_tools')}
                                    onOpenSurToNotation={() => handleOpenSurToNotation('student_dashboard_tools')}
                                />
                            </div>
                        )}

                        {profile && profile.status !== 'archived' && profile.status !== 'inactive' && (renderBackgroundTabs || activeTab === 'fees') && (
                            <div style={{ display: activeTab === 'fees' ? 'block' : 'none' }}>
                                <FeesTab
                                    profile={profile}
                                    payments={payments}
                                    authoritativeFeeStatus={authoritativeFeeStatus}
                                    notifications={notifications}
                                    directMessages={directMessages}
                                    refreshData={refreshData}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'policies') && (
                            <div style={{ display: activeTab === 'policies' ? 'block' : 'none' }}>
                                <AcademyPolicies 
                                    initialSubTab={policiesInitialSubTab}
                                    targetGuideId={policiesTargetGuideId}
                                    onClearTargetGuide={() => setPoliciesTargetGuideId(null)}
                                />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'settings') && (
                            <div style={{ display: activeTab === 'settings' ? 'block' : 'none' }}>
                                <SettingsTab profile={profile} refreshData={refreshData} />
                            </div>
                        )}

                        {(renderBackgroundTabs || activeTab === 'mentor_hub') && (
                            <div style={{ display: activeTab === 'mentor_hub' ? 'block' : 'none' }}>
                                <MentorHubTab profile={profile} />
                            </div>
                        )}
                    </main>
                </div>
            </div>

            {/* Topic Material Popup Modal */}
            {showMaterialPopup && selectedTopic && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 md:p-6 animate-in fade-in duration-200"
                    onClick={() => setShowMaterialPopup(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-5xl w-full h-[80vh] md:h-[85vh] overflow-hidden flex flex-col animate-in zoom-in-95 duration-200 text-left select-none"
                        onClick={(e) => e.stopPropagation()}
                        onCopy={(e) => e.preventDefault()}
                        onCut={(e) => e.preventDefault()}
                        onContextMenu={(e) => e.preventDefault()}
                    >
                        {/* Header */}
                        <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-850/40">
                            <div>
                                <span className="text-[9px] font-black text-amber-600 uppercase tracking-widest block">Topic Material</span>
                                <h3 className="text-sm md:text-lg font-black text-slate-900 dark:text-white mt-1">
                                    Topic {selectedTopic.lesson_number}: {selectedTopic.title}
                                </h3>
                            </div>
                            <div className="flex items-center gap-3">
                                {selectedTopic.link_url && (
                                    <a
                                        href={selectedTopic.link_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#7C5E3F] hover:bg-[#634a31] text-white text-[10px] md:text-xs font-bold rounded-lg transition-colors shadow-sm"
                                    >
                                        <BookOpen className="w-3.5 h-3.5" />
                                        Open Reference Link
                                    </a>
                                )}
                                <button
                                    onClick={() => setShowMaterialPopup(false)}
                                    className="p-1.5 hover:bg-slate-200/50 dark:hover:bg-slate-800 rounded-full transition-colors"
                                >
                                    <X className="w-5 h-5 text-slate-400" />
                                </button>
                            </div>
                        </div>

                        {/* Content Viewer */}
                        <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center overflow-hidden relative">
                            {(() => {
                                return <SecureCurriculumMaterial url={selectedTopic.material_url || selectedTopic.link_url} title={selectedTopic.title} materialType={selectedTopic.material_type} viewerName={profile?.name} viewerEmail={profile?.email} getYouTubeEmbedUrl={getYouTubeEmbedUrl} showWatermark={false} />;
                                /* Legacy renderer retained temporarily for data-shape compatibility. */
                                const url = selectedTopic.material_url || selectedTopic.link_url;
                                if (!url) {
                                    return (
                                        <div className="text-center p-6 text-slate-400">
                                            <Info className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                                            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">No URL or material file available for this topic.</p>
                                        </div>
                                    );
                                }

                                const lowerUrl = url.toLowerCase();
                                const isYouTube = lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be');
                                const isPdf = selectedTopic.material_type === 'pdf' || lowerUrl.endsWith('.pdf');
                                const isAudio = selectedTopic.material_type === 'audio' || lowerUrl.endsWith('.mp3') || lowerUrl.endsWith('.wav') || lowerUrl.endsWith('.m4a') || lowerUrl.endsWith('.ogg');
                                const isVideo = selectedTopic.material_type === 'video' || lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.webm') || lowerUrl.endsWith('.ogv');
                                const isImage = lowerUrl.endsWith('.png') || lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.gif') || lowerUrl.endsWith('.svg') || lowerUrl.endsWith('.webp');

                                if (isYouTube) {
                                    return (
                                        <iframe
                                            src={getYouTubeEmbedUrl(url)}
                                            className="w-full h-full border-0"
                                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                            allowFullScreen
                                            title={selectedTopic.title}
                                        />
                                    );
                                }

                                if (isPdf) {
                                    return (
                                        <iframe
                                            src={`${url}#toolbar=1`}
                                            className="w-full h-full border-0 bg-white"
                                            title={selectedTopic.title}
                                        />
                                    );
                                }

                                if (isAudio) {
                                    return (
                                        <div className="w-full max-w-xl p-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col items-center gap-6 mx-4">
                                            <div className="w-16 h-16 bg-amber-50 dark:bg-amber-955 rounded-full flex items-center justify-center border border-amber-100 dark:border-amber-900 shadow-sm animate-pulse">
                                                <Music className="w-8 h-8 text-amber-550" />
                                            </div>
                                            <div className="text-center">
                                                <h4 className="font-bold text-slate-800 dark:text-white text-base">{selectedTopic.title}</h4>
                                                <p className="text-xs text-slate-500 mt-1">Audio Material Player</p>
                                            </div>
                                            <audio src={url} controls className="w-full" controlsList="nodownload" />
                                        </div>
                                    );
                                }

                                if (isVideo) {
                                    return (
                                        <video src={url} controls className="w-full h-full object-contain bg-black" controlsList="nodownload" />
                                    );
                                }

                                if (isImage) {
                                    return (
                                        <div className="w-full h-full p-4 flex items-center justify-center overflow-auto bg-slate-900/5 dark:bg-slate-950">
                                            <img src={url} alt={selectedTopic.title} className="max-w-full max-h-full object-contain rounded-lg shadow-md" />
                                        </div>
                                    );
                                }

                                return (
                                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-white dark:bg-slate-900">
                                        <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center border border-slate-100 dark:border-slate-700 shadow-sm mb-4">
                                            <FileText className="w-8 h-8 text-slate-400" />
                                        </div>
                                        <h4 className="font-bold text-slate-800 dark:text-white text-base mb-2">Generic File Link</h4>
                                        <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
                                            This file material cannot be securely previewed inside the dashboard popup. Click below to open/download it in a new window.
                                        </p>
                                        <a
                                            href={url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-2 px-6 py-3 bg-[#7C5E3F] hover:bg-[#634a31] text-white text-xs font-black rounded-xl transition-all shadow-md hover:shadow-lg"
                                        >
                                            <Download className="w-4 h-4" />
                                            Open Material File
                                        </a>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Bottom Audio Demo bar if audio_url is attached */}
                        {(selectedTopic.audio_url || (selectedTopic.material_type === 'audio' && selectedTopic.material_url)) && (
                            <div className="px-5 py-3 bg-amber-500/10 dark:bg-slate-900 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-3 shrink-0">
                                <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                                    <Music className="w-4 h-4 text-amber-600 shrink-0" />
                                    <span>Teacher Voice / Audio Guide:</span>
                                </div>
                                <audio 
                                    controls 
                                    src={selectedTopic.audio_url || selectedTopic.material_url} 
                                    preload="metadata"
                                    aria-label="Teacher Voice / Audio Guide"
                                    className="h-8 max-w-md w-full" 
                                />
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Floating Audio Player Bar */}
            {playingAudioId && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#E6E1DA] rounded-full py-3 px-6 shadow-xl flex items-center justify-between gap-4 animate-in slide-in-from-bottom-10 duration-300">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                            type="button"
                            onClick={togglePlayback}
                            className="w-10 h-10 rounded-full bg-[#7C5E3F] text-white hover:bg-[#634a31] flex items-center justify-center shrink-0 shadow-md transition-colors"
                        >
                            {isAudioPaused ? (
                                <Play className="w-4 h-4 fill-white translate-x-0.5" />
                            ) : (
                                <span className="material-symbols-outlined text-lg">pause</span>
                            )}
                        </button>
                        <div className="min-w-0 text-left">
                            <p className="text-[8px] font-extrabold text-[#7C5E3F] uppercase tracking-widest leading-none">Now Practicing</p>
                            <h4 className="text-xs font-black text-[#3E3A35] truncate mt-1">
                                {broadcasts.find(b => b.id === playingAudioId)?.subject || 'Bansuri Audio Rehearsal'}
                            </h4>
                        </div>
                    </div>

                    <div className="hidden sm:flex items-center gap-3 flex-2 px-4 w-full">
                        <span className="text-[9px] font-bold text-slate-400 shrink-0">
                            {formatAudioTime(audioCurrentTime)}
                        </span>
                        <input
                            type="range"
                            min={0}
                            max={audioDuration || 100}
                            value={audioCurrentTime}
                            onChange={handleSeek}
                            className="w-full h-1 bg-[#F1EFEB] hover:bg-[#E6E1DA] rounded-lg appearance-none cursor-pointer accent-[#7C5E3F] transition-all"
                        />
                        <span className="text-[9px] font-bold text-slate-400 shrink-0">
                            {formatAudioTime(audioDuration)}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <span className="material-symbols-outlined text-[#7C5E3F] text-lg select-none">
                            {audioVolume === 0 ? 'volume_off' : audioVolume < 0.5 ? 'volume_down' : 'volume_up'}
                        </span>
                        <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={audioVolume}
                            onChange={handleVolumeChange}
                            className="w-16 h-1 bg-[#E6E1DA] rounded-lg appearance-none cursor-pointer accent-[#7C5E3F]"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                if (audioRef.current) {
                                    audioRef.current.pause();
                                }
                                setPlayingAudioId(null);
                                setIsAudioPaused(false);
                            }}
                            className="p-1 text-[#9A958E] hover:text-[#7C5E3F] transition-colors ml-1"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}

            {/* Blog Post Notification — popup on first login for new posts, then corner banner */}
            {profile && (
                <>
                    <BlogNotification studentId={profile.id} broadcasts={broadcasts} />
                    <ForcePasswordChangeModal
                        isOpen={showForcePasswordModal}
                        userEmail={profile.email}
                        onComplete={() => setShowForcePasswordModal(false)}
                    />
                    <ProfileCompletionModal
                        isOpen={showProfileModal && !showForcePasswordModal}
                        userId={profile.id}
                        initialName={profile.name || ''}
                        initialPhone={profile.phone || ''}
                        initialPic={profile.profile_pic_url || ''}
                        onComplete={(updated) => {
                            setProfile(prev => prev ? { ...prev, name: updated.name, phone: updated.phone, profile_pic_url: updated.profile_pic_url } : null);
                            setShowProfileModal(false);
                        }}
                    />
                </>
            )}

            {/* ─── Fee Reminder Login Popup Modal ─────────────────────────────────────── */}
            {activeFeeReminderNotification && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-amber-200 dark:border-amber-900/50 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500 p-6 text-white text-center relative overflow-hidden">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none" />
                            <div className="size-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mx-auto mb-3 shadow-inner">
                                <span className="material-symbols-outlined text-3xl text-white">payments</span>
                            </div>
                            <span className="inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-white/20 text-white mb-1 backdrop-blur-xs">
                                Fee Payment Reminder
                            </span>
                            <h3 className="text-xl font-display font-black tracking-tight">{activeFeeReminderNotification.title}</h3>
                        </div>

                        {/* Body */}
                        <div className="p-6 space-y-4 text-center">
                            <p className="text-sm font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                                {htmlToPlainText(activeFeeReminderNotification.message)}
                            </p>

                            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-150 dark:border-amber-900/30 rounded-2xl p-4 text-left flex items-start gap-3">
                                <AlertTriangle className="size-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <div className="text-xs text-amber-900 dark:text-amber-200 leading-snug">
                                    <strong>Important Note:</strong> You can submit or report your fee payment directly in your portal.
                                </div>
                            </div>

                            {/* Actions */}
                            <div className="pt-2 flex flex-col gap-2.5">
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const notifId = activeFeeReminderNotification.id;
                                        if (typeof window !== 'undefined') {
                                            localStorage.removeItem(`kfa_fee_snooze_${notifId}`);
                                        }
                                        setNotifications(prev => prev.map(n => n.id === notifId ? { ...n, is_read: true } : n));
                                        setActiveTab('fees');
                                        await supabaseAuth
                                            .from('notifications')
                                            .update({ is_read: true })
                                            .eq('id', notifId);
                                    }}
                                    className="w-full py-3.5 px-4 bg-[#ecb613] hover:bg-[#ecb613]/90 text-slate-950 font-black rounded-xl text-sm shadow-md shadow-[#ecb613]/25 transition-all flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider"
                                >
                                    <span>Pay / Report Fees Now</span>
                                    <ChevronRight className="size-4" />
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        const notifId = activeFeeReminderNotification.id;
                                        const snoozeExpiry = Date.now() + 24 * 60 * 60 * 1000;
                                        if (typeof window !== 'undefined') {
                                            localStorage.setItem(`kfa_fee_snooze_${notifId}`, String(snoozeExpiry));
                                        }
                                        setSnoozedFeeNotifIds(prev => [...prev, notifId]);
                                    }}
                                    className="w-full py-2.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                                >
                                    <Clock className="size-3.5" />
                                    <span>Remind Me Later (Snooze 24 hrs)</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Submit Task Modal */}
            {Boolean(selectedAssignment) && (
                <SubmitTaskModal
                    selectedAssignment={selectedAssignment}
                    setSelectedAssignment={setSelectedAssignment}
                    submitVideoUrl={submitVideoUrl}
                    setSubmitVideoUrl={setSubmitVideoUrl}
                    submitVideoFile={submitVideoFile}
                    setSubmitVideoFile={setSubmitVideoFile}
                    submissionType={submissionType}
                    setSubmissionType={setSubmissionType}
                    isSubmittingTask={isSubmittingTask}
                    handleSubmitTask={handleSubmitTask}
                    onNavigateToGuide={handleNavigateToGuide}
                    onOpenGuideModal={handleOpenGuideModal}
                />
            )}

            {/* Contextual How-To Guide Modal (Surface tutorial without navigating away) */}
            {Boolean(activeGuideModalSlug) && (
                <HowToGuideViewer
                    isOpen={Boolean(activeGuideModalSlug)}
                    guideSlug={activeGuideModalSlug}
                    onClose={handleCloseGuideModal}
                    onNavigateToPolicy={handleNavigateToPolicy}
                    mode="modal"
                    returnActionLabel="Got it"
                />
            )}

            {/* ─── Layer 1: Class Started Live Popup Modal ────────────────────── */}
            {showLiveClassPopup && liveClassroom && (
                <div 
                    className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) handleDismissLivePopup();
                    }}
                >
                    <div 
                        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-red-500/20 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200 text-left relative"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header Banner */}
                        <div className="bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 p-6 text-white text-center relative overflow-hidden">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none" />
                            
                            <button
                                type="button"
                                onClick={handleDismissLivePopup}
                                className="absolute top-4 right-4 p-1.5 text-white/80 hover:text-white bg-black/20 hover:bg-black/30 rounded-full transition-colors cursor-pointer"
                                title="Close notification"
                                aria-label="Close"
                            >
                                <X className="size-4" />
                            </button>

                            <div className="size-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mx-auto mb-3 shadow-inner">
                                <span className="relative flex h-6 w-6 items-center justify-center">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-200 opacity-75"></span>
                                    <PlayCircle className="relative size-6 text-white fill-white/20" />
                                </span>
                            </div>
                            
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-black/30 text-white mb-2 backdrop-blur-xs font-mono">
                                <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse"></span>
                                CLASS IS LIVE
                            </div>
                            <h3 className="text-xl font-display font-black tracking-tight text-white">{liveClassroom.name || 'Your Class'}</h3>
                            {liveClassroom.teacher_name && (
                                <p className="text-xs text-white/85 font-medium mt-0.5">Instructor: {liveClassroom.teacher_name}</p>
                            )}
                        </div>

                        {/* Body Content */}
                        <div className="p-6 space-y-4 text-center">
                            <div className="space-y-1">
                                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                    Your online class has started.
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Join the live session now to participate in instructions, ragas, and real-time guidance.
                                </p>
                            </div>

                            {/* Actions */}
                            <div className="pt-2 flex flex-col gap-2.5">
                                {authoritativeFeeStatus && !authoritativeFeeStatus.canJoinLiveClass ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleDismissLivePopup();
                                            setShowPaymentPendingModal(true);
                                        }}
                                        className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-600 via-rose-600 to-amber-700 hover:brightness-105 text-white font-black rounded-xl text-sm shadow-lg shadow-amber-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider min-h-[44px]"
                                    >
                                        <AlertCircle className="size-4" />
                                        <span>Payment Overdue — View Details</span>
                                        <ArrowRight className="size-4" />
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={handleJoinLiveClass}
                                        className="w-full py-3.5 px-4 bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 hover:brightness-105 text-white font-black rounded-xl text-sm shadow-lg shadow-red-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider min-h-[44px]"
                                    >
                                        <PlayCircle className="size-4" />
                                        <span>Join Class</span>
                                        <ArrowRight className="size-4" />
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={handleDismissLivePopup}
                                    className="w-full py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer min-h-[40px]"
                                >
                                    Maybe Later
                                </button>
                            </div>

                            {/* Subtle Copy Meeting Link Action */}
                            <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={handleCopyLiveMeetingLink}
                                    className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 flex items-center justify-center gap-1.5 mx-auto transition-colors cursor-pointer py-1"
                                >
                                    {copiedMeetingLink ? (
                                        <>
                                            <Check className="size-3 text-emerald-500" />
                                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">Meeting link copied to clipboard!</span>
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="size-3" />
                                            <span>Copy Meeting Link</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Payment Overdue Restriction Modal ────────────────────── */}
            {showPaymentPendingModal && (
                <div 
                    className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) handleClosePaymentPendingModal();
                    }}
                >
                    <div 
                        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-amber-500/30 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200 text-left relative"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="bg-gradient-to-r from-amber-600 to-rose-600 p-6 text-white text-center relative overflow-hidden">
                            <button
                                type="button"
                                onClick={handleClosePaymentPendingModal}
                                className="absolute top-4 right-4 p-1.5 text-white/80 hover:text-white bg-black/20 hover:bg-black/30 rounded-full transition-colors cursor-pointer"
                                title="Close"
                                aria-label="Close"
                            >
                                <X className="size-4" />
                            </button>

                            <div className="size-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mx-auto mb-3 shadow-inner">
                                <AlertCircle className="size-8 text-white" />
                            </div>

                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-black/30 text-white mb-2 backdrop-blur-xs font-mono">
                                PAYMENT PENDING
                            </div>
                            <h3 className="text-xl font-display font-black tracking-tight text-white">Live Class Access Restricted</h3>
                        </div>

                        <div className="p-6 space-y-4 text-center">
                            <div className="space-y-1.5">
                                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                    Your fee payment is pending.
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Please complete your fee payment to continue attending live classes. Your dashboard, recordings, and learning materials remain accessible.
                                </p>
                            </div>

                            <div className="pt-2 flex flex-col gap-2.5">
                                <button
                                    type="button"
                                    onClick={handleOpenPaymentFromModal}
                                    className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-600 to-rose-600 hover:brightness-105 text-white font-black rounded-xl text-sm shadow-lg shadow-amber-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider min-h-[44px]"
                                >
                                    <span>Pay Fees Now</span>
                                    <ArrowRight className="size-4" />
                                </button>

                                <button
                                    type="button"
                                    onClick={handleClosePaymentPendingModal}
                                    className="w-full py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer min-h-[40px]"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
