'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    Play,
    Laptop,
    Video,
    Link2,
    CheckCircle2,
    Loader2,
    AlertCircle,
    Users,
    Check
} from 'lucide-react';
import { supabaseAuth } from '../../lib/supabase-auth';
import { startActiveClass } from '../../lib/class-session-lifecycle';
import { extractClassroomMetadata, isValidMeetingUrl } from '../../lib/meeting-utils';
import { CoveredAttendanceRecord, buildCoveredAttendanceMap } from '../../lib/on-behalf-attendance';
import { sendClassroomNotification } from '../../lib/notifications';
import { handleFeeBalanceTransitionNotifications } from '../../lib/fee-notifications';

type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | null;

export interface StartClassStudentInput {
    id: string;
    name: string;
    isIncomingReschedule?: boolean;
    missedSessionDate?: string | null;
}

interface StartClassModalProps {
    isOpen: boolean;
    onClose: () => void;
    classroomId: string;
    classroomName: string;
    classroomDescription?: string;
    existingLiveLink?: string | null;
    defaultIsOnline: boolean;
    sessionDate: string; // YYYY-MM-DD
    initialStudents: StartClassStudentInput[];
    rescheduledOutNames?: string[];
    teacherId?: string;
    onStarted: (meetingLink: string | null, startedAtIso: string) => void;
}

interface RosterRow {
    id: string;
    name: string;
    attendance: AttendanceStatus;
    isApprovedLeave?: boolean;
    isIncomingReschedule?: boolean;
    missedSessionDate?: string | null;
}

export default function StartClassModal({
    isOpen,
    onClose,
    classroomId,
    classroomName,
    classroomDescription = '',
    existingLiveLink = null,
    defaultIsOnline,
    sessionDate,
    initialStudents,
    rescheduledOutNames = [],
    teacherId,
    onStarted
}: StartClassModalProps) {
    const modalRef = useRef<HTMLDivElement>(null);

    const parsedMeta = useMemo(
        () => extractClassroomMetadata(classroomDescription || ''),
        [classroomDescription]
    );

    const [sessionType, setSessionType] = useState<'online' | 'offline'>(defaultIsOnline ? 'online' : 'offline');
    const [meetingLink, setMeetingLink] = useState<string>('');
    const [roster, setRoster] = useState<RosterRow[]>([]);
    const [excusedExcludedNames, setExcusedExcludedNames] = useState<string[]>([]);
    const [coveredMap, setCoveredMap] = useState<Record<string, CoveredAttendanceRecord>>({});
    const [loadingRoster, setLoadingRoster] = useState(false);
    const [starting, setStarting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Close on Escape
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !starting) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [isOpen, starting, onClose]);

    // Initialize state and fetch today's existing attendance, covered records, and approved leaves in parallel
    useEffect(() => {
        if (!isOpen || !classroomId) return;
        let isMounted = true;

        setErrorMsg(null);
        setSessionType(defaultIsOnline ? 'online' : 'offline');
        setMeetingLink(existingLiveLink || parsedMeta.reusableMeetingLink || '');
        setRoster(initialStudents.map(s => ({
            id: s.id,
            name: s.name,
            attendance: null,
            isIncomingReschedule: s.isIncomingReschedule,
            missedSessionDate: s.missedSessionDate || null
        })));
        setCoveredMap({});

        const loadTodayAttendanceState = async () => {
            setLoadingRoster(true);
            try {
                const [attRes, coveredRes, leavesRes] = await Promise.all([
                    supabaseAuth
                        .from('attendance')
                        .select('student_id, status')
                        .eq('classroom_id', classroomId)
                        .eq('date', sessionDate),
                    supabaseAuth
                        .from('attendance')
                        .select('id, student_id, classroom_id, date, status, on_behalf_of_date')
                        .eq('on_behalf_of_date', sessionDate)
                        .neq('date', sessionDate)
                        .in('status', ['present', 'late', 'absent', 'excused']),
                    supabaseAuth
                        .from('leave_requests')
                        .select('student_id')
                        .eq('class_date', sessionDate)
                        .eq('status', 'approved')
                ]);

                if (!isMounted) return;

                const dateCovered = buildCoveredAttendanceMap(coveredRes.data || [], sessionDate);
                setCoveredMap(dateCovered);

                const existingAttMap: Record<string, AttendanceStatus> = {};
                (attRes.data || []).forEach((r: any) => {
                    existingAttMap[r.student_id] = (r.status || '').toLowerCase() as AttendanceStatus;
                });

                const approvedLeaveSet = new Set<string>(
                    (leavesRes.data || []).map((l: any) => l.student_id)
                );

                // Exclude already-excused students (approved leave or excused attendance) so they cannot be double-marked
                const autoExcluded: string[] = [];
                const nextRoster: RosterRow[] = [];

                initialStudents.forEach(s => {
                    const isExcusedAlready = !s.isIncomingReschedule && (existingAttMap[s.id] === 'excused' || approvedLeaveSet.has(s.id));
                    if (isExcusedAlready) {
                        autoExcluded.push(`${s.name} (Excused)`);
                        return;
                    }

                    const base = {
                        id: s.id,
                        name: s.name,
                        isIncomingReschedule: s.isIncomingReschedule,
                        missedSessionDate: s.missedSessionDate || null
                    };
                    if (dateCovered[s.id]) {
                        nextRoster.push({
                            ...base,
                            attendance: dateCovered[s.id].status as AttendanceStatus,
                            isApprovedLeave: false
                        });
                    } else if (existingAttMap[s.id]) {
                        nextRoster.push({
                            ...base,
                            attendance: existingAttMap[s.id],
                            isApprovedLeave: false
                        });
                    } else {
                        nextRoster.push({
                            ...base,
                            attendance: null,
                            isApprovedLeave: false
                        });
                    }
                });

                setExcusedExcludedNames(autoExcluded);
                setRoster(nextRoster);
            } catch (err) {
                console.error('Error loading attendance state for StartClassModal:', err);
            } finally {
                if (isMounted) setLoadingRoster(false);
            }
        };

        loadTodayAttendanceState();
        return () => {
            isMounted = false;
        };
    }, [isOpen, classroomId, sessionDate, defaultIsOnline, existingLiveLink, parsedMeta.reusableMeetingLink, initialStudents]);

    const markStudent = (studentId: string, status: Exclude<AttendanceStatus, null>) => {
        if (coveredMap[studentId]) return;
        setRoster(prev =>
            prev.map(s =>
                s.id === studentId
                    ? { ...s, attendance: s.attendance === status ? null : status }
                    : s
            )
        );
    };

    const markAllPresent = () => {
        setRoster(prev =>
            prev.map(s => {
                if (coveredMap[s.id]) return s;
                // Keep pre-marked approved leave students as excused unless explicitly toggled
                if (s.isApprovedLeave && s.attendance === 'excused') return s;
                return { ...s, attendance: 'present' };
            })
        );
    };

    const unmarkedCount = useMemo(
        () => roster.filter(s => !s.attendance).length,
        [roster]
    );

    const allMarked = unmarkedCount === 0;
    const trimmedLink = meetingLink.trim();
    const isLinkValid = sessionType === 'offline' || isValidMeetingUrl(trimmedLink);
    const canStart = !starting && !loadingRoster && allMarked && isLinkValid;

    const handleConfirmStart = async () => {
        setErrorMsg(null);
        if (sessionType === 'online' && !isValidMeetingUrl(trimmedLink)) {
            setErrorMsg('Please enter a valid online meeting URL (starting with http:// or https://).');
            return;
        }
        if (!allMarked) {
            setErrorMsg(`Please mark attendance for all ${roster.length} students before starting the class.`);
            return;
        }

        setStarting(true);
        try {
            const effectiveTeacherId = teacherId || (await supabaseAuth.auth.getUser()).data.user?.id;

            // Prepare attendance rows (excluding covered on-behalf students; preserve on_behalf_of_date for rescheduled guests)
            const rowsToUpsert = roster
                .filter(s => s.attendance !== null && !coveredMap[s.id])
                .map(s => ({
                    student_id: s.id,
                    classroom_id: classroomId,
                    date: sessionDate,
                    status: s.attendance!.toLowerCase(),
                    marked_by: effectiveTeacherId,
                    ...(s.missedSessionDate ? { on_behalf_of_date: s.missedSessionDate } : {})
                }));

            // Never overwrite existing attendance rows (mirrors meeting/page.tsx rule)
            const { data: existingRows } = await supabaseAuth
                .from('attendance')
                .select('student_id')
                .eq('classroom_id', classroomId)
                .eq('date', sessionDate);

            const existingIds = new Set((existingRows || []).map((r: any) => r.student_id));
            const rowsToInsert = rowsToUpsert.filter(r => !existingIds.has(r.student_id));

            const nowMs = Date.now();
            const finalMeetingLink = sessionType === 'online' ? trimmedLink : null;

            const dbOps: Promise<any>[] = [];
            if (rowsToInsert.length > 0) {
                dbOps.push(
                    (async () => {
                        const { error } = await supabaseAuth
                            .from('attendance')
                            .insert(rowsToInsert);
                        if (error) throw error;
                    })()
                );
            }

            dbOps.push(
                startActiveClass({
                    classroomId,
                    classroomName,
                    meetingLink: finalMeetingLink,
                    sessionType,
                    sessionDate,
                    startedAt: nowMs
                })
            );

            await Promise.all(dbOps);

            // Non-blocking notifications & fee balance transition checks
            const targetStudentIds = roster.map(s => s.id);
            if (effectiveTeacherId && targetStudentIds.length > 0) {
                sendClassroomNotification({
                    teacherId: effectiveTeacherId,
                    recipients: [{ id: classroomId, name: classroomName, type: 'class' }],
                    title: `Class Started: ${classroomName}`,
                    message: sessionType === 'online'
                        ? `The online class for "${classroomName}" has started. Open your student classroom to join the live session.`
                        : `The class for "${classroomName}" has started.`,
                    studentIds: targetStudentIds,
                    type: 'live_class'
                }).catch(err => console.error('Failed to send class started notification:', err));

                rowsToInsert.forEach(r => {
                    handleFeeBalanceTransitionNotifications({
                        studentId: r.student_id,
                        teacherId: effectiveTeacherId,
                        supabase: supabaseAuth
                    }).catch(err => console.error('Error checking fee balance transition:', err));
                });
            }

            onStarted(finalMeetingLink, new Date(nowMs).toISOString());
            onClose();
        } catch (err: any) {
            console.error('Error starting class from modal:', err);
            setErrorMsg(err?.message || 'Failed to start class. Please try again.');
        } finally {
            setStarting(false);
        }
    };

    if (!isOpen) return null;

    return createPortal(
        <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-6 overflow-y-auto bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
                if (!starting && modalRef.current && !modalRef.current.contains(e.target as Node)) {
                    onClose();
                }
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`Start Class: ${classroomName}`}
        >
            <div
                ref={modalRef}
                className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0 flex-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                            Start Class: {classroomName}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Session Date: <span className="font-semibold text-slate-700 dark:text-slate-300">{sessionDate}</span>
                        </p>
                    </div>
                    <button
                        type="button"
                        disabled={starting}
                        onClick={onClose}
                        className="size-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                        aria-label="Close start class modal"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                    {errorMsg && (
                        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
                            <AlertCircle className="size-4 shrink-0 mt-0.5" />
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    {/* 1. Delivery Format & Online Meeting URL */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                1. Class Format
                            </label>
                            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                                <button
                                    type="button"
                                    onClick={() => setSessionType('online')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        sessionType === 'online'
                                            ? 'bg-blue-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                                    }`}
                                >
                                    <Laptop className="size-3.5" /> Online
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSessionType('offline')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        sessionType === 'offline'
                                            ? 'bg-emerald-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                                    }`}
                                >
                                    <Video className="size-3.5" /> Offline
                                </button>
                            </div>
                        </div>

                        {sessionType === 'online' && (
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                    <Link2 className="size-3.5 text-blue-500" />
                                    Online Meeting URL <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="url"
                                    value={meetingLink}
                                    onChange={(e) => setMeetingLink(e.target.value)}
                                    placeholder="https://meet.google.com/... or https://zoom.us/j/..."
                                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border outline-none transition-all ${
                                        trimmedLink && !isValidMeetingUrl(trimmedLink)
                                            ? 'border-rose-400 focus:ring-2 focus:ring-rose-400'
                                            : 'border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-[#ecb613]'
                                    }`}
                                />
                                {!trimmedLink && (
                                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                                        Enter the Google Meet / Zoom link students will join.
                                    </p>
                                )}
                                {trimmedLink && !isValidMeetingUrl(trimmedLink) && (
                                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                                        Please enter a valid URL starting with https:// or http://
                                    </p>
                                )}
                            </div>
                        )}

                        {(rescheduledOutNames.length > 0 || excusedExcludedNames.length > 0) && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 rounded-lg px-3 py-2">
                                <span className="font-bold text-amber-700 dark:text-amber-400">Already Excused / Rescheduled today</span> (excluded to prevent duplicate marking):{' '}
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {Array.from(new Set([...rescheduledOutNames, ...excusedExcludedNames])).join(', ')}
                                </span>
                            </p>
                        )}
                    </div>

                    {/* 2. Attendance Marking */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <Users className="size-3.5" />
                                2. Mark Attendance ({roster.length - unmarkedCount}/{roster.length})
                            </label>
                            {roster.length > 0 && (
                                <button
                                    type="button"
                                    onClick={markAllPresent}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                                >
                                    <Check className="size-3" />
                                    Mark All Present
                                </button>
                            )}
                        </div>

                        {loadingRoster ? (
                            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                                <Loader2 className="size-4 animate-spin text-[#ecb613]" />
                                Loading today&apos;s attendance &amp; leaves...
                            </div>
                        ) : roster.length === 0 ? (
                            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs text-slate-500 text-center">
                                No students enrolled in this classroom yet. You can still start the session.
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                                {roster.map(s => {
                                    const covered = coveredMap[s.id];
                                    return (
                                        <div
                                            key={s.id}
                                            className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-slate-900/50"
                                        >
                                            <div className="min-w-0 flex items-center gap-2">
                                                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                                    {s.name}
                                                </span>
                                                {s.isIncomingReschedule && (
                                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                                                        Rescheduled
                                                    </span>
                                                )}
                                                {s.isApprovedLeave && (
                                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0">
                                                        Approved Leave
                                                    </span>
                                                )}
                                                {covered && (
                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 shrink-0">
                                                        Covered ({covered.status})
                                                    </span>
                                                )}
                                            </div>

                                            <div className="grid grid-cols-4 sm:flex sm:items-center gap-1.5 sm:gap-1 shrink-0 w-full sm:w-auto">
                                                {(['present', 'absent', 'late', 'excused'] as const).map(st => {
                                                    const active = s.attendance === st;
                                                    const label = st === 'present' ? 'Present' : st === 'absent' ? 'Absent' : st === 'late' ? 'Late' : 'Excused';
                                                    const activeClass =
                                                        st === 'present'
                                                            ? 'bg-emerald-600 text-white border-emerald-600'
                                                            : st === 'absent'
                                                            ? 'bg-rose-600 text-white border-rose-600'
                                                            : st === 'late'
                                                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                                                            : 'bg-blue-600 text-white border-blue-600';
                                                    return (
                                                        <button
                                                            key={st}
                                                            type="button"
                                                            disabled={Boolean(covered)}
                                                            onClick={() => markStudent(s.id, st)}
                                                            className={`px-1.5 sm:px-2 py-2 sm:py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-center ${
                                                                active
                                                                    ? activeClass
                                                                    : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                            }`}
                                                        >
                                                            {label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {(rescheduledOutNames.length > 0 || excusedExcludedNames.length > 0) && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 rounded-lg px-3 py-2">
                                <span className="font-bold text-amber-700 dark:text-amber-400">Already Excused / Rescheduled today</span> (excluded to prevent duplicate marking):{' '}
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {Array.from(new Set([...rescheduledOutNames, ...excusedExcludedNames])).join(', ')}
                                </span>
                            </p>
                        )}
                    </div>
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {!isLinkValid ? (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">Valid meeting URL required</span>
                        ) : !allMarked ? (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">{unmarkedCount} student{unmarkedCount === 1 ? '' : 's'} unmarked</span>
                        ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                                <CheckCircle2 className="size-3.5" /> Ready to start
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                            type="button"
                            disabled={starting}
                            onClick={onClose}
                            className="px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={!canStart}
                            onClick={handleConfirmStart}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-all shadow-sm cursor-pointer"
                        >
                            {starting ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5 fill-current" />}
                            {starting ? 'Starting...' : 'Save & Start Class'}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}
