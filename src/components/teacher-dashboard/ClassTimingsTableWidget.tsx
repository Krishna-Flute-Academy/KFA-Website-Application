'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { Search, Clock, Calendar, Video, Laptop, CalendarDays, ArrowRight, X, Users, Play, Square, Loader2, Radio } from 'lucide-react';

import { parseDayAndStartFromClassroom } from '../../lib/classroomSort';
import { endActiveClass } from '../../lib/class-session-lifecycle';
import { revertStudentRescheduleToOriginalClass } from '../../lib/makeup-sessions';
import { supabaseAuth } from '../../lib/supabase-auth';
import StudentProfilePopupModal from './students/StudentProfilePopupModal';
import { ArrangeMakeupModal } from '../makeup/ArrangeMakeupModal';
import StartClassModal from './StartClassModal';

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
}

interface StudentChipItem {
    id?: string;
    name: string;
    isIncomingReschedule?: boolean;
    missedSessionDate?: string | null;
}

interface ClassroomHolidayItem {
    id: string;
    classroom_id: string;
    holiday_date: string;
    holiday_type: string;
    alternative_date?: string | null;
    alternative_start_time?: string | null;
    alternative_end_time?: string | null;
    reason?: string;
    status: string;
}

interface ClassTimingsTableWidgetProps {
    classroomSchedules: BatchSchedule[];
    temporaryClasses: TemporaryClass[];
    classroomStudents: Record<string, string[]>;
    classroomStudentDetails?: Record<string, { id: string; name: string }[]>;
    tempClassOverrides: Record<string, { override_date: string, student_name: string, student_id?: string, missed_session_date?: string | null, booking_status?: string | null, created_at?: string | null }[]>;
    rescheduledOutByDateMap?: Record<string, { student_id: string; target_classroom_id: string; override_date: string; created_at?: string | null }[]>;
    classrooms?: any[];
    classroomHolidays?: ClassroomHolidayItem[];
    excusedByDateMap?: Record<string, string[]>;
    currentTeacherId?: string;
    isAdmin?: boolean;
    teachers?: Array<{ id: string; name: string; profile_pic_url?: string | null }>;
    onClassroomLiveStatusChange?: (classroomId: string, isLive: boolean, liveLink: string | null, startedAt: string | null) => void;
    onDataRefresh?: () => void;
}

const DAYS_OF_WEEK = [
    { value: 1, label: 'Monday', short: 'Mon' },
    { value: 2, label: 'Tuesday', short: 'Tue' },
    { value: 3, label: 'Wednesday', short: 'Wed' },
    { value: 4, label: 'Thursday', short: 'Thu' },
    { value: 5, label: 'Friday', short: 'Fri' },
    { value: 6, label: 'Saturday', short: 'Sat' },
    { value: 0, label: 'Sunday', short: 'Sun' }
];

// Local 12hr time formatter
function formatTime12hr(time24: string) {
    if (!time24) return '';
    const [h, m] = time24.split(':');
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${m} ${ampm}`;
}

// Local date parser to get day of week in local time (avoiding UTC offset bugs)
function getDayOfWeekFromDate(dateStr: string) {
    if (!dateStr) return -1;
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getDay();
}

// Local YYYY-MM-DD formatter
function formatLocalYMD(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// Compute the current/upcoming YYYY-MM-DD date within the rolling 7-day window (today..today+6) for a day of week
function getUpcomingDateForDow(dow: number): string {
    const now = new Date();
    const diff = (dow - now.getDay() + 7) % 7;
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
    return formatLocalYMD(target);
}

export default function ClassTimingsTableWidget({
    classroomSchedules = [],
    temporaryClasses = [],
    classroomStudents = {},
    classroomStudentDetails = {},
    tempClassOverrides = {},
    rescheduledOutByDateMap = {},
    classrooms = [],
    classroomHolidays = [],
    excusedByDateMap = {},
    currentTeacherId,
    isAdmin = true,
    teachers = [],
    onClassroomLiveStatusChange,
    onDataRefresh
}: ClassTimingsTableWidgetProps) {
    const todayDow = new Date().getDay();
    const todayDateStr = formatLocalYMD(new Date());
    const [selectedDay, setSelectedDay] = useState<number>(todayDow);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchDayFilter, setSearchDayFilter] = useState<number | 'all'>('all');
    const [formatFilter, setFormatFilter] = useState<'all' | 'online' | 'offline'>('all');
    const [typeFilter, setTypeFilter] = useState<'all' | 'permanent' | 'temporary'>('all');

    // Live class Start/End state (with inline 2-click confirm — never blocked by browser confirm dialogs)
    const [busyClassroomId, setBusyClassroomId] = useState<string | null>(null);
    const [confirmEndClassroomId, setConfirmEndClassroomId] = useState<string | null>(null);
    const [sessionToast, setSessionToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [localLiveOverrides, setLocalLiveOverrides] = useState<Record<string, { isLive: boolean; startedAt: string | null }>>({});
    const [startModalRow, setStartModalRow] = useState<any | null>(null);

    // Auto-reset 2-click End confirmation after 4 seconds
    useEffect(() => {
        if (!confirmEndClassroomId) return;
        const t = setTimeout(() => setConfirmEndClassroomId(null), 4000);
        return () => clearTimeout(t);
    }, [confirmEndClassroomId]);

    // Auto-clear inline session toast after 3.5 seconds
    useEffect(() => {
        if (!sessionToast) return;
        const t = setTimeout(() => setSessionToast(null), 3500);
        return () => clearTimeout(t);
    }, [sessionToast]);

    // Keep live indicators in instant sync when started/ended from Sidebar or Classroom pages
    useEffect(() => {
        const handleStarted = (e: Event) => {
            const cid = (e as CustomEvent)?.detail?.classroomId;
            if (cid) {
                setLocalLiveOverrides(prev => ({
                    ...prev,
                    [cid]: { isLive: true, startedAt: new Date().toISOString() }
                }));
            }
        };
        const handleEnded = (e: Event) => {
            const cid = (e as CustomEvent)?.detail?.classroomId;
            if (cid) {
                setLocalLiveOverrides(prev => ({
                    ...prev,
                    [cid]: { isLive: false, startedAt: null }
                }));
            }
        };
        window.addEventListener('class_session_started', handleStarted);
        window.addEventListener('class_session_ended', handleEnded);
        return () => {
            window.removeEventListener('class_session_started', handleStarted);
            window.removeEventListener('class_session_ended', handleEnded);
        };
    }, []);

    // Student Profile Popup + Reschedule (ArrangeMakeupModal) + 1-click Return to Original Class state
    const [selectedStudentContext, setSelectedStudentContext] = useState<{
        id: string;
        name: string;
        batchName: string;
        classroomId: string | null;
        targetDate: string;
        isIncomingReschedule?: boolean;
        isTemporaryRow?: boolean;
    } | null>(null);
    const [showProfilePopup, setShowProfilePopup] = useState(false);
    const [showRescheduleModal, setShowRescheduleModal] = useState(false);
    const [isReturningToOriginal, setIsReturningToOriginal] = useState(false);

    const handleReturnToOriginalClass = async () => {
        if (!selectedStudentContext?.id || !selectedStudentContext.classroomId || !selectedStudentContext.targetDate || isReturningToOriginal) return;
        setIsReturningToOriginal(true);
        try {
            const res = await revertStudentRescheduleToOriginalClass(supabaseAuth, {
                studentId: selectedStudentContext.id,
                targetClassroomId: selectedStudentContext.classroomId,
                overrideDate: selectedStudentContext.targetDate,
                isTemporaryClassroom: Boolean(selectedStudentContext.isTemporaryRow)
            });
            setShowProfilePopup(false);
            setSessionToast({
                type: 'success',
                text: res.cancelledEmptyTempSession
                    ? `Returned ${selectedStudentContext.name} to their original class and removed the empty makeup session.`
                    : `Returned ${selectedStudentContext.name} to their original class.`
            });
            onDataRefresh?.();
        } catch (err: any) {
            console.error('Error returning student to original class:', err);
            setSessionToast({
                type: 'error',
                text: err?.message || 'Failed to return student to original class.'
            });
        } finally {
            setIsReturningToOriginal(false);
        }
    };

    const isSearching = searchQuery.trim().length > 0;

    // Fast classroom metadata lookup (for live status & description/meeting link)
    const classroomById = useMemo(() => {
        const map = new Map<string, any>();
        (classrooms || []).forEach((c: any) => {
            if (c?.id) map.set(c.id, c);
        });
        return map;
    }, [classrooms]);

    // Build complete schedule rows across ALL 7 days of the week (enables global search & day highlighting)
    const allRowsByDay = useMemo(() => {
        const byDay: Record<number, any[]> = {};
        DAYS_OF_WEEK.forEach(d => {
            byDay[d.value] = [];
        });

        const getRosterItems = (classroomId: string | null | undefined, targetDate: string): StudentChipItem[] => {
            if (!classroomId) return [];
            const detailed = classroomStudentDetails[classroomId];
            const base: StudentChipItem[] = (detailed && detailed.length > 0)
                ? detailed.map(s => ({ id: s.id, name: s.name }))
                : (classroomStudents[classroomId] || []).map(name => ({ name }));

            // Merge incoming rescheduled/makeup students scheduled into this classroom on targetDate
            const incomingOverrides = (tempClassOverrides[classroomId] || []).filter(ov => {
                const st = (ov.booking_status || '').toLowerCase();
                return ov.override_date === targetDate && st !== 'cancelled' && st !== 'expired';
            });

            if (incomingOverrides.length === 0) return base;

            const existingIds = new Set(base.map(s => s.id).filter(Boolean));
            const merged = [...base];
            incomingOverrides.forEach(ov => {
                if (ov.student_id && existingIds.has(ov.student_id)) return;
                if (ov.student_id) existingIds.add(ov.student_id);
                merged.push({
                    id: ov.student_id,
                    name: ov.student_name,
                    isIncomingReschedule: true,
                    missedSessionDate: ov.missed_session_date || null
                });
            });
            return merged;
        };

        // Index active classroom_holidays by (classroom_id, holiday_date) and by alternative_date
        const holidayOffByKey = new Map<string, ClassroomHolidayItem>();
        const altHolidaysByDate = new Map<string, ClassroomHolidayItem[]>();
        (classroomHolidays || []).forEach(hol => {
            if (!hol || hol.status !== 'active') return;
            const hDate = hol.holiday_date ? String(hol.holiday_date).split('T')[0] : '';
            if (hDate && hol.classroom_id) {
                holidayOffByKey.set(`${hol.classroom_id}_${hDate}`, hol);
            }
            const altDate = hol.alternative_date ? String(hol.alternative_date).split('T')[0] : '';
            if (altDate && hol.holiday_type !== 'no_alternative') {
                const list = altHolidaysByDate.get(altDate) || [];
                list.push(hol);
                altHolidaysByDate.set(altDate, list);
            }
        });

        DAYS_OF_WEEK.forEach(dayObj => {
            const dow = dayObj.value;
            const targetDateForDow = getUpcomingDateForDow(dow);
            const processedRoomIds = new Set<string>();
            const recurringRows: any[] = [];

            // 1. Recurring schedules for this day (permanent operational classrooms only)
            classroomSchedules.forEach(sch => {
                const roomMeta = classroomById.get(sch.classroom_id);
                if (roomMeta?.type === 'temporary' || roomMeta?.type === 'learning_circle') return;
                const parsed = parseDayAndStartFromClassroom({ name: sch.classroom_name, day_of_week: sch.day_of_week, start_time: sch.start_time });
                if (sch.day_of_week === dow || parsed.dayOfWeek === dow) {
                    processedRoomIds.add(sch.classroom_id);
                    const holidayOff = holidayOffByKey.get(`${sch.classroom_id}_${targetDateForDow}`) || null;
                    if (holidayOff) return; // Do not show Class Off / shifted classes on their original day (prevents repeat rows)
                    const desc = roomMeta?.description || sch.classroom_description || '';
                    const isOnline = desc.includes('[delivery_format:online]');
                    const students = getRosterItems(sch.classroom_id, targetDateForDow);
                    const startTimeStr = (parsed.startTimeMinutes < 24 * 60)
                        ? `${String(Math.floor(parsed.startTimeMinutes / 60)).padStart(2, '0')}:${String(parsed.startTimeMinutes % 60).padStart(2, '0')}:00`
                        : sch.start_time;
                    recurringRows.push({
                        id: `rec-${dow}-${sch.id}`,
                        classroom_id: sch.classroom_id,
                        name: sch.classroom_name,
                        description: desc,
                        start_time: startTimeStr,
                        end_time: sch.end_time,
                        isOnline,
                        isPermanent: true,
                        isHolidayOff: Boolean(holidayOff),
                        holidayOffInfo: holidayOff,
                        students,
                        displayType: 'Permanent',
                        displayDate: null,
                        targetDate: targetDateForDow,
                        dayOfWeek: dow,
                        dayLabel: dayObj.label,
                        dayShort: dayObj.short
                    });
                }
            });

            // 2. Classrooms list title day match if not yet processed (permanent operational classrooms only; exclude temporary shadow rooms)
            (classrooms || []).forEach((room: any) => {
                if (room.type === 'temporary' || room.type === 'learning_circle') return;
                if (!processedRoomIds.has(room.id)) {
                    const parsed = parseDayAndStartFromClassroom(room);
                    if (parsed.dayOfWeek === dow) {
                        processedRoomIds.add(room.id);
                        const holidayOff = holidayOffByKey.get(`${room.id}_${targetDateForDow}`) || null;
                        if (holidayOff) return; // Do not show Class Off / shifted classes on their original day (prevents repeat rows)
                        const desc = room.description || '';
                        const isOnline = desc.includes('[delivery_format:online]');
                        const students = getRosterItems(room.id, targetDateForDow);
                        const startTimeStr = parsed.startTimeMinutes < 24 * 60
                            ? `${String(Math.floor(parsed.startTimeMinutes / 60)).padStart(2, '0')}:${String(parsed.startTimeMinutes % 60).padStart(2, '0')}:00`
                            : '00:00:00';
                        const endMin = (parsed.startTimeMinutes + 60) % (24 * 60);
                        const endTimeStr = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}:00`;
                        recurringRows.push({
                            id: `rec-parsed-${dow}-${room.id}`,
                            classroom_id: room.id,
                            name: room.name,
                            description: desc,
                            start_time: startTimeStr,
                            end_time: endTimeStr,
                            isOnline,
                            isPermanent: true,
                            isHolidayOff: Boolean(holidayOff),
                            holidayOffInfo: holidayOff,
                            students,
                            displayType: 'Permanent',
                            displayDate: null,
                            targetDate: targetDateForDow,
                            dayOfWeek: dow,
                            dayLabel: dayObj.label,
                            dayShort: dayObj.short
                        });
                    }
                }
            });

            // 2b. Alternative classes shifted onto this date via classroom_holidays (e.g. Friday classes shifted to Thursday)
            const altHolsToday = altHolidaysByDate.get(targetDateForDow) || [];
            altHolsToday.forEach(hol => {
                if (!hol.classroom_id || processedRoomIds.has(hol.classroom_id)) return;
                const roomMeta = classroomById.get(hol.classroom_id);
                if (!roomMeta) return;
                processedRoomIds.add(hol.classroom_id);

                const desc = roomMeta.description || '';
                const isOnline = desc.includes('[delivery_format:online]');
                const students = getRosterItems(hol.classroom_id, targetDateForDow);
                const regSched = classroomSchedules.find(s => s.classroom_id === hol.classroom_id);
                const parsed = parseDayAndStartFromClassroom({
                    name: roomMeta.name,
                    day_of_week: regSched?.day_of_week,
                    start_time: regSched?.start_time
                });
                const fallbackStart = parsed.startTimeMinutes < 24 * 60
                    ? `${String(Math.floor(parsed.startTimeMinutes / 60)).padStart(2, '0')}:${String(parsed.startTimeMinutes % 60).padStart(2, '0')}:00`
                    : (regSched?.start_time || '00:00:00');
                const fallbackEnd = regSched?.end_time || fallbackStart;

                const hDateStr = String(hol.holiday_date).split('T')[0];
                const [hy, hm, hd] = hDateStr.split('-').map(Number);
                const origDateLabel = new Date(hy, hm - 1, hd).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

                recurringRows.push({
                    id: `alt-hol-${dow}-${hol.id}`,
                    classroom_id: hol.classroom_id,
                    name: roomMeta.name,
                    description: desc,
                    start_time: hol.alternative_start_time || fallbackStart,
                    end_time: hol.alternative_end_time || fallbackEnd,
                    isOnline,
                    isPermanent: false,
                    isAlternativeShift: true,
                    holidayDate: hDateStr,
                    shiftedFromLabel: origDateLabel,
                    students,
                    displayType: 'Alternative',
                    displayDate: `from ${origDateLabel}`,
                    targetDate: targetDateForDow,
                    dayOfWeek: dow,
                    dayLabel: dayObj.label,
                    dayShort: dayObj.short
                });
            });

            // 3. Temporary / special sessions scheduled strictly for THIS exact date (targetDateForDow — never past or future weeks)
            const tempRows = temporaryClasses
                .filter(t => {
                    if (!t.class_date) return false;
                    const cleanDate = String(t.class_date).split('T')[0];
                    const lifecycle = ((t as any).lifecycle_status || '').toLowerCase();
                    if (lifecycle === 'cancelled') return false;
                    return cleanDate === targetDateForDow;
                })
                .map(t => {
                    const roomMeta = t.classroom_id ? classroomById.get(t.classroom_id) : null;
                    const desc = roomMeta?.description || t.classroom_description || '';
                    const isOnline = desc.includes('[delivery_format:online]');

                    let students: StudentChipItem[] = [];
                    if (t.classroom_id) {
                        const overrides = tempClassOverrides[t.classroom_id] || [];
                        students = overrides
                            .filter(ov => {
                                const st = (ov.booking_status || '').toLowerCase();
                                return ov.override_date === t.class_date && st !== 'cancelled' && st !== 'expired';
                            })
                            .map(ov => ({
                                id: ov.student_id,
                                name: ov.student_name,
                                isIncomingReschedule: true,
                                missedSessionDate: ov.missed_session_date || null
                            }));

                        if (students.length === 0) {
                            students = getRosterItems(t.classroom_id, t.class_date || targetDateForDow);
                        }
                    }

                    let dateLabel = '';
                    if (t.class_date) {
                        const [y, m, d] = t.class_date.split('-').map(Number);
                        const dateObj = new Date(y, m - 1, d);
                        dateLabel = dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
                    }

                    return {
                        id: `temp-${dow}-${t.id}`,
                        classroom_id: t.classroom_id,
                        name: t.classroom_name || t.title,
                        description: desc,
                        start_time: t.start_time,
                        end_time: t.end_time,
                        isOnline,
                        isPermanent: false,
                        students,
                        displayType: 'Temporary',
                        displayDate: dateLabel,
                        targetDate: t.class_date || targetDateForDow,
                        dayOfWeek: dow,
                        dayLabel: dayObj.label,
                        dayShort: dayObj.short
                    };
                });

            const combined = [...recurringRows, ...tempRows];
            combined.sort((a, b) => {
                const parsedA = parseDayAndStartFromClassroom({ name: a.name, start_time: a.start_time });
                const parsedB = parseDayAndStartFromClassroom({ name: b.name, start_time: b.start_time });
                if (parsedA.startTimeMinutes !== parsedB.startTimeMinutes) {
                    return parsedA.startTimeMinutes - parsedB.startTimeMinutes;
                }
                return (a.start_time || '').localeCompare(b.start_time || '');
            });

            byDay[dow] = combined;
        });

        return byDay;
    }, [classroomSchedules, temporaryClasses, classroomStudents, classroomStudentDetails, tempClassOverrides, classrooms, classroomById, classroomHolidays]);

    // Helper: effective dates for a row (includes original holiday_date for shifted Alternative classes)
    const getRowEffectiveDates = (row: any): string[] => {
        const dates: string[] = [];
        if (row?.targetDate) dates.push(String(row.targetDate).split('T')[0]);
        if (row?.holidayDate) {
            const hd = String(row.holidayDate).split('T')[0];
            if (hd && !dates.includes(hd)) dates.push(hd);
        }
        return dates;
    };

    // Helper: find latest active incoming override for (studentId, classroomId, targetDate)
    const getLatestIncomingOverrideForRow = (studentId: string, classroomId: string | null | undefined, targetDate: string) => {
        if (!classroomId || !targetDate) return null;
        const cleanDate = String(targetDate).split('T')[0];
        const matching = (tempClassOverrides[classroomId] || []).filter(ov => {
            const st = (ov.booking_status || '').toLowerCase();
            return ov.student_id === studentId && String(ov.override_date || '').split('T')[0] === cleanDate && st !== 'cancelled' && st !== 'expired';
        });
        if (matching.length === 0) return null;
        return matching.reduce((latest, cur) =>
            (cur.created_at || '') > (latest.created_at || '') ? cur : latest
        );
    };

    // Helper: check if student has been rescheduled OUT of this class on row.targetDate (or original holidayDate for Alternative classes)
    // Handles forward AND backward reschedules using override timestamps: a newer incoming override into (row.classroom_id, row.targetDate) supersedes an older outgoing reschedule!
    const getStudentOutgoingReschedule = (student: StudentChipItem, row: any) => {
        if (!student.id || !row.targetDate) return null;
        const incomingOv = getLatestIncomingOverrideForRow(student.id, row.classroom_id, row.targetDate);
        const effectiveDates = getRowEffectiveDates(row);
        for (const d of effectiveDates) {
            const entries = (rescheduledOutByDateMap[d] || []).filter(e =>
                e.student_id === student.id &&
                !(e.target_classroom_id === row.classroom_id && e.override_date === row.targetDate)
            );
            if (entries.length === 0) continue;
            const latestOutgoing = entries.reduce((latest, cur) =>
                (cur.created_at || '') > (latest.created_at || '') ? cur : latest
            );
            if (incomingOv && incomingOv.created_at && (!latestOutgoing.created_at || incomingOv.created_at > latestOutgoing.created_at)) {
                continue; // Student was rescheduled BACK into this slot after the older outgoing reschedule
            }
            return latestOutgoing;
        }
        return null;
    };

    // Helper: check if student is excused on this row's date (or original holidayDate for Alternative classes)
    const isStudentExcusedOnRow = (student: StudentChipItem, row: any): boolean => {
        if (!student.id || !row.targetDate) return false;
        const effectiveDates = getRowEffectiveDates(row);
        for (const d of effectiveDates) {
            const roomKey = row.classroom_id ? `${d}_${row.classroom_id}` : null;
            if (roomKey && excusedByDateMap[roomKey]?.includes(student.id)) return true;
            // For incoming guest/makeup rows, only classroom-specific excuses apply (not date-level excuses from their home batch)
            if (!student.isIncomingReschedule && excusedByDateMap[d]?.includes(student.id)) return true;
        }
        return false;
    };

    const getVisibleRowStudents = (row: any): StudentChipItem[] => {
        return (row.students || []).filter((s: StudentChipItem) =>
            !getStudentOutgoingReschedule(s, row) && !isStudentExcusedOnRow(s, row)
        );
    };

    // Helper: check if a row matches format, type, and search query
    const rowMatchesFilters = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        return (row: any) => {
            if (formatFilter === 'online' && !row.isOnline) return false;
            if (formatFilter === 'offline' && row.isOnline) return false;
            if (typeFilter === 'permanent' && !row.isPermanent) return false;
            if (typeFilter === 'temporary' && row.isPermanent) return false;

            if (query) {
                const visibleStudents = getVisibleRowStudents(row);
                const matchesClass = row.name.toLowerCase().includes(query);
                const matchesStudents = visibleStudents.some((s: StudentChipItem) => s.name.toLowerCase().includes(query));
                const matchesDay = row.dayLabel.toLowerCase().includes(query);
                if (!matchesClass && !matchesStudents && !matchesDay) return false;
            }
            return true;
        };
    }, [formatFilter, typeFilter, searchQuery, rescheduledOutByDateMap, excusedByDateMap]);

    // Per-day student counts and search match counts (used to highlight days that have students / matches)
    const dayHighlights = useMemo(() => {
        const map: Record<number, { hasStudents: boolean; studentCount: number; matchCount: number }> = {};
        DAYS_OF_WEEK.forEach(d => {
            const rows = allRowsByDay[d.value] || [];
            const uniqueStudents = new Set<string>();
            let matchCount = 0;

            rows.forEach(row => {
                getVisibleRowStudents(row).forEach((s: StudentChipItem) => uniqueStudents.add(s.id || s.name));
                if (rowMatchesFilters(row)) {
                    matchCount++;
                }
            });

            map[d.value] = {
                hasStudents: uniqueStudents.size > 0,
                studentCount: uniqueStudents.size,
                matchCount
            };
        });
        return map;
    }, [allRowsByDay, rowMatchesFilters, rescheduledOutByDateMap, excusedByDateMap]);

    // Check if a classroom is currently live
    const getRowLiveState = (classroomId: string | null | undefined) => {
        if (!classroomId) return { isLive: false, startedAt: null as string | null };
        if (localLiveOverrides[classroomId] !== undefined) {
            return localLiveOverrides[classroomId];
        }
        const room = classroomById.get(classroomId);
        return {
            isLive: Boolean(room?.is_live),
            startedAt: room?.live_session_started_at || null
        };
    };

    // Open Start Class popup modal (requires attendance + online URL for online classes)
    const handleStartClass = (row: any) => {
        if (!row.classroom_id || busyClassroomId) return;
        setStartModalRow(row);
    };

    // End class using canonical class-session-lifecycle RPC (inline 2-click confirmation)
    const handleEndClass = async (row: any) => {
        if (!row.classroom_id || busyClassroomId) return;
        if (confirmEndClassroomId !== row.classroom_id) {
            setConfirmEndClassroomId(row.classroom_id);
            return;
        }

        setConfirmEndClassroomId(null);
        setBusyClassroomId(row.classroom_id);
        try {
            const liveState = getRowLiveState(row.classroom_id);
            const startedAtMs = liveState.startedAt ? new Date(liveState.startedAt).getTime() : Date.now() - 60000;
            const endedAtMs = Date.now();
            const durationSeconds = Math.max(1, Math.floor((endedAtMs - startedAtMs) / 1000));

            await endActiveClass({
                classroomId: row.classroom_id,
                sessionDate: todayDateStr,
                sessionType: row.isOnline ? 'online' : 'offline',
                startedAt: startedAtMs,
                endedAt: endedAtMs,
                durationSeconds
            });

            setLocalLiveOverrides(prev => ({ ...prev, [row.classroom_id]: { isLive: false, startedAt: null } }));
            onClassroomLiveStatusChange?.(row.classroom_id, false, null, null);
            setSessionToast({ type: 'success', text: `Ended "${row.name}"` });
        } catch (err: any) {
            console.error('Error ending class from dashboard:', err);
            setSessionToast({ type: 'error', text: `Failed to end class: ${err?.message || 'Please try again.'}` });
        } finally {
            setBusyClassroomId(null);
        }
    };

    // Filtered rows:
    // - When searching: searches across the ENTIRE week (all days), or a specific day if the user clicked one while searching
    // - When not searching: shows classes for selectedDay
    const filteredRows = useMemo(() => {
        if (isSearching) {
            const sourceRows = searchDayFilter === 'all'
                ? DAYS_OF_WEEK.flatMap(d => allRowsByDay[d.value] || [])
                : (allRowsByDay[searchDayFilter] || []);
            return sourceRows.filter(rowMatchesFilters);
        }
        return (allRowsByDay[selectedDay] || []).filter(rowMatchesFilters);
    }, [isSearching, searchDayFilter, selectedDay, allRowsByDay, rowMatchesFilters]);

    const matchedDaysCount = useMemo(() => {
        if (!isSearching) return 0;
        return DAYS_OF_WEEK.filter(d => (dayHighlights[d.value]?.matchCount || 0) > 0).length;
    }, [isSearching, dayHighlights]);

    // Renders active students for this day/slot (hides excused/rescheduled-out students from original slot; highlights incoming rescheduled students by color only)
    const renderStudentsList = (students: StudentChipItem[], row: any) => {
        const visibleStudents = students.filter(s =>
            !getStudentOutgoingReschedule(s, row) && !isStudentExcusedOnRow(s, row)
        );

        if (visibleStudents.length === 0) {
            return <span className="text-xs text-slate-400 dark:text-slate-500 italic">No students assigned</span>;
        }

        const query = searchQuery.trim().toLowerCase();

        return (
            <div className="flex flex-wrap gap-1.5 lg:min-w-[240px]">
                {visibleStudents.map((s, i) => {
                    const isMatch = Boolean(query && s.name.toLowerCase().includes(query));
                    const isIncoming = Boolean(s.isIncomingReschedule);
                    const isClickable = Boolean(s.id);

                    const chipClass = isMatch
                        ? 'bg-[#ecb613] text-slate-950 font-extrabold ring-2 ring-[#ecb613]/40 shadow-xs'
                        : isIncoming
                        ? 'bg-indigo-100 hover:bg-indigo-200/80 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-300 dark:border-indigo-700'
                        : 'bg-slate-100 hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-amber-950/30 text-slate-700 dark:text-slate-200 hover:text-amber-900 dark:hover:text-amber-200 font-semibold border border-slate-200/70 dark:border-slate-700/70 hover:border-amber-300 dark:hover:border-amber-700';

                    if (!isClickable) {
                        return (
                            <span
                                key={`${s.name}-${i}`}
                                className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs leading-snug transition-all ${chipClass}`}
                            >
                                {s.name}
                            </span>
                        );
                    }

                    return (
                        <button
                            key={`${s.id}-${i}`}
                            type="button"
                            onClick={() => {
                                setSelectedStudentContext({
                                    id: s.id!,
                                    name: s.name,
                                    batchName: row.name,
                                    classroomId: row.classroom_id,
                                    targetDate: row.targetDate,
                                    isIncomingReschedule: Boolean(s.isIncomingReschedule),
                                    isTemporaryRow: !row.isPermanent && !row.isAlternativeShift
                                });
                                setShowProfilePopup(true);
                            }}
                            title={
                                isIncoming
                                    ? `${s.name} — Rescheduled into this class${s.missedSessionDate ? ` (for ${s.missedSessionDate})` : ''}`
                                    : `Click to view ${s.name}'s profile or reschedule class`
                            }
                            className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs leading-snug transition-all cursor-pointer ${chipClass}`}
                        >
                            {s.name}
                        </button>
                    );
                })}
            </div>
        );
    };

    return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs text-left flex flex-col transition-all">
            {/* Header Area */}
            <div className="p-4 sm:p-6 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500/5 to-orange-500/5 dark:from-amber-500/10 dark:to-orange-500/5">
                <div className="flex items-center gap-3">
                    <div className="size-9 bg-[#ecb613]/10 dark:bg-[#ecb613]/20 text-[#ecb613] rounded-xl flex items-center justify-center shadow-xs">
                        <CalendarDays className="size-5" />
                    </div>
                    <div>
                        <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">Class Timings & Student Rosters</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Search daily class timings, delivery formats, and student assignments by day of the week.
                        </p>
                    </div>
                </div>
            </div>

            {/* Content Area */}
            <div className="p-4 sm:p-6 space-y-6">
                {/* Segmented Day Tabs (Highlights days with students / search matches) */}
                <div className="flex overflow-x-auto scrollbar-none gap-1.5 border-b border-slate-100 dark:border-slate-800/50 pb-4 w-full snap-x">
                    {isSearching && (
                        <button
                            type="button"
                            onClick={() => setSearchDayFilter('all')}
                            className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shrink-0 snap-start ${
                                searchDayFilter === 'all'
                                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm font-extrabold'
                                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                        >
                            <span>All Days</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                                searchDayFilter === 'all'
                                    ? 'bg-[#ecb613] text-slate-950'
                                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                            }`}>
                                {DAYS_OF_WEEK.reduce((acc, d) => acc + (dayHighlights[d.value]?.matchCount || 0), 0)}
                            </span>
                        </button>
                    )}
                    {DAYS_OF_WEEK.map((day) => {
                        const info = dayHighlights[day.value] || { hasStudents: false, studentCount: 0, matchCount: 0 };
                        const isActive = isSearching ? searchDayFilter === day.value : selectedDay === day.value;
                        const isToday = todayDow === day.value;
                        const hasSearchMatch = isSearching && info.matchCount > 0;
                        const isDimmedSearch = isSearching && info.matchCount === 0;

                        return (
                            <button
                                key={day.value}
                                type="button"
                                onClick={() => {
                                    if (isSearching) {
                                        setSearchDayFilter(prev => prev === day.value ? 'all' : day.value);
                                    } else {
                                        setSelectedDay(day.value);
                                    }
                                }}
                                className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shrink-0 snap-start border ${
                                    isActive
                                        ? 'bg-[#ecb613] text-slate-900 border-[#ecb613] shadow-md shadow-[#ecb613]/15 font-extrabold'
                                        : hasSearchMatch
                                        ? 'bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/30 font-extrabold'
                                        : isDimmedSearch
                                        ? 'bg-slate-50/60 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600 border-transparent opacity-50 hover:opacity-80'
                                        : info.hasStudents
                                        ? 'bg-emerald-50/70 hover:bg-emerald-100/70 dark:bg-emerald-950/25 dark:hover:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/60'
                                        : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 border-transparent opacity-70'
                                }`}
                                title={
                                    isSearching
                                        ? `${info.matchCount} matching class${info.matchCount === 1 ? '' : 'es'} on ${day.label}`
                                        : `${info.studentCount} active student${info.studentCount === 1 ? '' : 's'} on ${day.label}`
                                }
                            >
                                <span>
                                    <span className="sm:hidden">{day.short}</span>
                                    <span className="hidden sm:inline">{day.label}</span>
                                </span>
                                {isSearching ? (
                                    info.matchCount > 0 && (
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                                            isActive
                                                ? 'bg-slate-900 text-[#ecb613]'
                                                : 'bg-[#ecb613] text-slate-950'
                                        }`}>
                                            {info.matchCount}
                                        </span>
                                    )
                                ) : (
                                    info.hasStudents && (
                                        <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                                            isActive
                                                ? 'bg-slate-900/15 text-slate-900'
                                                : 'bg-emerald-600/15 dark:bg-emerald-400/20 text-emerald-800 dark:text-emerald-300'
                                        }`}>
                                            <Users className="size-2.5" />
                                            {info.studentCount}
                                        </span>
                                    )
                                )}
                                {isToday && (
                                    <span className={`size-1.5 rounded-full ${isActive ? 'bg-slate-900' : 'bg-[#ecb613] animate-pulse'}`} />
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Filters Row */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
                    {/* Search Input (Global across all days) */}
                    <div className="relative md:col-span-2">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 size-4.5" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setSearchDayFilter('all');
                            }}
                            placeholder="Search student, class, or day across the whole week..."
                            className="w-full pl-10 pr-9 py-2.5 border border-slate-200 dark:border-slate-800 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-[#ecb613] focus:border-transparent outline-none transition-all shadow-xs"
                        />
                        {isSearching && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchQuery('');
                                    setSearchDayFilter('all');
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                aria-label="Clear search"
                            >
                                <X className="size-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Class Format Selector */}
                    <div>
                        <select
                            value={formatFilter}
                            onChange={(e) => setFormatFilter(e.target.value as any)}
                            className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-800 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-[#ecb613] outline-none shadow-xs"
                        >
                            <option value="all">All Delivery Formats</option>
                            <option value="online">Online Classes</option>
                            <option value="offline">Offline (In-Person)</option>
                        </select>
                    </div>

                    {/* Class Type Selector */}
                    <div>
                        <select
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value as any)}
                            className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-800 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-[#ecb613] outline-none shadow-xs"
                        >
                            <option value="all">All Schedules</option>
                            <option value="permanent">Permanent Slots</option>
                            <option value="temporary">Temporary / Makeup</option>
                        </select>
                    </div>
                </div>

                {/* Inline Session Start/End Feedback Toast */}
                {sessionToast && (
                    <div className={`flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                        sessionToast.type === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                    }`}>
                        <span>{sessionToast.text}</span>
                        <button
                            type="button"
                            onClick={() => setSessionToast(null)}
                            className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
                            aria-label="Dismiss"
                        >
                            <X className="size-3.5" />
                        </button>
                    </div>
                )}

                {/* Search Scope Banner */}
                {isSearching && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 text-xs">
                        <span className="font-semibold text-amber-900 dark:text-amber-200">
                            Showing <strong>{filteredRows.length}</strong> matching class{filteredRows.length === 1 ? '' : 'es'} across <strong>{matchedDaysCount}</strong> day{matchedDaysCount === 1 ? '' : 's'} for <span className="font-extrabold">“{searchQuery.trim()}”</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery('');
                                setSearchDayFilter('all');
                            }}
                            className="text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                        >
                            Clear search
                        </button>
                    </div>
                )}

                {/* Mobile & Tablet Card View */}
                <div className="lg:hidden space-y-3">
                    {filteredRows.map((row) => {
                        const liveState = getRowLiveState(row.classroom_id);
                        const isTodayRow = row.dayOfWeek === todayDow;
                        const isBusy = busyClassroomId === row.classroom_id;

                        return (
                            <div
                                key={`mob-${row.id}`}
                                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 p-3.5 space-y-3"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {isSearching && (
                                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/60 shrink-0">
                                                    {row.dayShort}
                                                </span>
                                            )}
                                            {row.classroom_id ? (
                                                <Link
                                                    href={`/teacher-dashboard/classrooms/${row.classroom_id}`}
                                                    className="font-bold text-sm text-slate-900 dark:text-white hover:text-[#ecb613] transition-colors inline-flex items-center gap-1"
                                                >
                                                    <span className="break-words">{row.name}</span>
                                                    <ArrowRight className="size-3.5 text-[#ecb613] shrink-0" />
                                                </Link>
                                            ) : (
                                                <span className="font-bold text-sm text-slate-900 dark:text-white">{row.name}</span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 mt-1">
                                            <Clock className="size-3.5 text-slate-400 shrink-0" />
                                            <span>{formatTime12hr(row.start_time.slice(0, 5))} - {formatTime12hr(row.end_time.slice(0, 5))}</span>
                                        </div>
                                    </div>

                                    <div className="flex flex-col items-end gap-1 shrink-0">
                                        {row.isOnline ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border border-blue-200/70 dark:border-blue-800/40">
                                                <Laptop className="size-3 shrink-0" /> Online
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/40">
                                                <Video className="size-3 shrink-0" /> Offline
                                            </span>
                                        )}
                                        {row.isAlternativeShift ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50">
                                                Alt {row.displayDate ? `• ${row.displayDate}` : ''}
                                            </span>
                                        ) : row.isPermanent ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-400 border border-purple-200/70 dark:border-purple-800/40">
                                                Permanent
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/40">
                                                Temp {row.displayDate ? `• ${row.displayDate}` : ''}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Students Roster</p>
                                    {renderStudentsList(row.students, row)}
                                </div>

                                {row.isHolidayOff ? (
                                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                            Class Off
                                        </span>
                                    </div>
                                ) : row.classroom_id && (liveState.isLive || isTodayRow) ? (
                                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center gap-2">
                                        {liveState.isLive ? (
                                            <>
                                                <Link
                                                    href={`/teacher-dashboard/classrooms/${row.classroom_id}/meeting`}
                                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                                                >
                                                    <Radio className="size-3.5 animate-pulse text-emerald-600 dark:text-emerald-400" />
                                                    Open Live
                                                </Link>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleEndClass(row)}
                                                    className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold disabled:opacity-60 text-white transition-colors cursor-pointer shadow-xs ${
                                                        confirmEndClassroomId === row.classroom_id
                                                            ? 'bg-amber-600 hover:bg-amber-700 animate-pulse'
                                                            : 'bg-rose-600 hover:bg-rose-700'
                                                    }`}
                                                >
                                                    {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Square className="size-3.5 fill-current" />}
                                                    {confirmEndClassroomId === row.classroom_id ? 'Confirm End?' : 'End Class'}
                                                </button>
                                            </>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => handleStartClass(row)}
                                                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition-colors cursor-pointer shadow-xs"
                                            >
                                                {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5 fill-current" />}
                                                Start Class
                                            </button>
                                        )}
                                    </div>
                                ) : null}
                            </div>
                        );
                    })}

                    {filteredRows.length === 0 && (
                        <div className="px-4 py-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                            <Calendar className="size-9 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No classes scheduled</p>
                            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                                {isSearching
                                    ? `No classes or students matched "${searchQuery.trim()}".`
                                    : `No classes matching filters for ${DAYS_OF_WEEK.find(d => d.value === selectedDay)?.label}.`}
                            </p>
                        </div>
                    )}
                </div>

                {/* Desktop Table Container */}
                <div className="hidden lg:block border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-slate-900 dark:text-slate-100">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-slate-955/50 border-b border-slate-150 dark:border-slate-800 text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider select-none">
                                    <th className="px-4 py-3.5 w-14 text-center">SlNo.</th>
                                    <th className="px-4 py-3.5 min-w-[200px]">Class Details</th>
                                    <th className="px-4 py-3.5 min-w-[180px] whitespace-nowrap">Class Timings</th>
                                    <th className="px-4 py-3.5 w-32 whitespace-nowrap">Delivery Format</th>
                                    <th className="px-4 py-3.5 w-36 whitespace-nowrap">Schedule Type</th>
                                    <th className="px-4 py-3.5 min-w-[260px]">Students Roster</th>
                                    <th className="px-4 py-3.5 w-40 text-right whitespace-nowrap">Session</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-slate-900/40">
                                {filteredRows.map((row, index) => {
                                    const serialNum = String(index + 1).padStart(2, '0');
                                    const liveState = getRowLiveState(row.classroom_id);
                                    const isTodayRow = row.dayOfWeek === todayDow;
                                    const isBusy = busyClassroomId === row.classroom_id;
                                    return (
                                        <tr 
                                            key={row.id} 
                                            className="hover:bg-slate-50/50 dark:hover:bg-slate-850/10 transition-colors group"
                                        >
                                            {/* Serial Number */}
                                            <td className="px-5 py-4 text-center font-mono text-xs font-semibold text-slate-400 dark:text-slate-500">
                                                {serialNum}
                                            </td>

                                            {/* Class Details */}
                                            <td className="px-5 py-4 font-bold text-slate-900 dark:text-white text-sm">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {isSearching && (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/60 shrink-0">
                                                            {row.dayShort}
                                                        </span>
                                                    )}
                                                    {row.classroom_id ? (
                                                        <Link 
                                                            href={`/teacher-dashboard/classrooms/${row.classroom_id}`}
                                                            className="hover:text-[#ecb613] transition-colors flex items-center gap-1.5"
                                                        >
                                                            <span>{row.name}</span>
                                                            <ArrowRight className="size-3.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all text-[#ecb613]" />
                                                        </Link>
                                                    ) : (
                                                        <span>{row.name}</span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Class Timings */}
                                            <td className="px-5 py-4 whitespace-nowrap">
                                                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-bold text-xs">
                                                    <Clock className="size-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                                                    <span>
                                                        {formatTime12hr(row.start_time.slice(0, 5))} - {formatTime12hr(row.end_time.slice(0, 5))}
                                                    </span>
                                                </div>
                                            </td>

                                            {/* Delivery Format */}
                                            <td className="px-5 py-4 whitespace-nowrap">
                                                {row.isOnline ? (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400 border border-blue-100 dark:border-blue-800/30">
                                                        <Laptop className="size-3 shrink-0" /> Online
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/30">
                                                        <Video className="size-3 shrink-0" /> Offline
                                                    </span>
                                                )}
                                            </td>

                                            {/* Schedule Type */}
                                            <td className="px-5 py-4 whitespace-nowrap">
                                                {row.isAlternativeShift ? (
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="inline-flex items-center w-fit px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50">
                                                            Alternative
                                                        </span>
                                                        {row.displayDate && (
                                                            <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold ml-1">
                                                                {row.displayDate}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : row.isPermanent ? (
                                                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-50 dark:bg-purple-950/20 text-purple-700 dark:text-purple-400 border border-purple-100 dark:border-purple-800/30">
                                                        Permanent
                                                    </span>
                                                ) : (
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="inline-flex items-center w-fit px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-800/30">
                                                            Temporary
                                                        </span>
                                                        {row.displayDate && (
                                                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold ml-1.5">
                                                                on {row.displayDate}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </td>

                                            {/* Students Roster */}
                                            <td className="px-5 py-4">
                                                {renderStudentsList(row.students, row)}
                                            </td>

                                            {/* Live Session Start / End Controls */}
                                            <td className="px-5 py-4 whitespace-nowrap text-right">
                                                {row.isHolidayOff ? (
                                                    <span
                                                        className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                                                        title={row.holidayOffInfo?.alternative_date ? `Shifted to ${row.holidayOffInfo.alternative_date}` : 'Declared Class Off'}
                                                    >
                                                        Class Off
                                                    </span>
                                                ) : row.classroom_id ? (
                                                    liveState.isLive ? (
                                                        <div className="inline-flex items-center justify-end gap-1.5">
                                                            <Link
                                                                href={`/teacher-dashboard/classrooms/${row.classroom_id}/meeting`}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                                                                title="Open live classroom meeting"
                                                            >
                                                                <Radio className="size-3 animate-pulse text-emerald-600 dark:text-emerald-400" />
                                                                Live
                                                            </Link>
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => handleEndClass(row)}
                                                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold disabled:opacity-60 text-white transition-colors cursor-pointer shadow-xs ${
                                                                    confirmEndClassroomId === row.classroom_id
                                                                        ? 'bg-amber-600 hover:bg-amber-700 animate-pulse'
                                                                        : 'bg-rose-600 hover:bg-rose-700'
                                                                }`}
                                                                title={confirmEndClassroomId === row.classroom_id ? 'Click again to confirm ending class' : 'End live class session'}
                                                            >
                                                                {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Square className="size-3 fill-current" />}
                                                                {confirmEndClassroomId === row.classroom_id ? 'Confirm End?' : 'End'}
                                                            </button>
                                                        </div>
                                                    ) : isTodayRow ? (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() => handleStartClass(row)}
                                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition-colors cursor-pointer shadow-xs"
                                                            title={`Start ${row.name} (${row.isOnline ? 'Online' : 'Offline'})`}
                                                        >
                                                            {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5 fill-current" />}
                                                            Start Class
                                                        </button>
                                                    ) : (
                                                        <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                                            {row.dayShort}
                                                        </span>
                                                    )
                                                ) : (
                                                    <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}

                                {filteredRows.length === 0 && (
                                    <tr>
                                        <td colSpan={7} className="px-5 py-12 text-center">
                                            <div className="flex flex-col items-center justify-center space-y-3">
                                                <Calendar className="size-10 text-slate-300 dark:text-slate-700" />
                                                <div className="space-y-1">
                                                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-350">No classes scheduled</p>
                                                    <p className="text-xs text-slate-400 dark:text-slate-500">
                                                        {isSearching
                                                            ? `No classes or students matched "${searchQuery.trim()}" across the weekly schedule.`
                                                            : `There are no classes matching the current filters for ${DAYS_OF_WEEK.find(d => d.value === selectedDay)?.label}.`}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Student Profile Popup Modal (with Reschedule / Makeup button) */}
            <StudentProfilePopupModal
                isOpen={showProfilePopup && Boolean(selectedStudentContext)}
                onClose={() => setShowProfilePopup(false)}
                student={selectedStudentContext ? {
                    id: selectedStudentContext.id,
                    name: selectedStudentContext.name,
                    batch_name: selectedStudentContext.batchName
                } : null}
                onRescheduleClass={selectedStudentContext ? () => {
                    setShowRescheduleModal(true);
                } : undefined}
                onReturnToOriginalClass={selectedStudentContext?.isIncomingReschedule && selectedStudentContext.classroomId
                    ? handleReturnToOriginalClass
                    : undefined}
                isReturningToOriginal={isReturningToOriginal}
            />

            {/* Reschedule / Arrange Makeup Popup Modal */}
            {showRescheduleModal && selectedStudentContext && (
                <ArrangeMakeupModal
                    isOpen={showRescheduleModal}
                    onClose={() => setShowRescheduleModal(false)}
                    onSuccess={() => {
                        setShowRescheduleModal(false);
                        onDataRefresh?.();
                    }}
                    student={{
                        id: selectedStudentContext.id,
                        name: selectedStudentContext.name
                    }}
                    missedSession={{
                        date: selectedStudentContext.targetDate,
                        classroomId: selectedStudentContext.classroomId || undefined,
                        classroomName: selectedStudentContext.batchName
                    }}
                    currentTeacherId={currentTeacherId}
                    isAdmin={isAdmin}
                    teachers={teachers}
                />
            )}

            {/* Start Class Popup Modal (Attendance + Online Meeting URL) */}
            {startModalRow && startModalRow.classroom_id && (
                <StartClassModal
                    isOpen={Boolean(startModalRow)}
                    onClose={() => setStartModalRow(null)}
                    classroomId={startModalRow.classroom_id}
                    classroomName={startModalRow.name}
                    classroomDescription={startModalRow.description || classroomById.get(startModalRow.classroom_id)?.description || ''}
                    existingLiveLink={classroomById.get(startModalRow.classroom_id)?.live_meeting_link || null}
                    defaultIsOnline={Boolean(startModalRow.isOnline)}
                    sessionDate={todayDateStr}
                    initialStudents={(startModalRow.students || [])
                        .filter((s: StudentChipItem) => Boolean(s.id) && !getStudentOutgoingReschedule(s, startModalRow) && !isStudentExcusedOnRow(s, startModalRow))
                        .map((s: StudentChipItem) => ({
                            id: s.id!,
                            name: s.name,
                            isIncomingReschedule: s.isIncomingReschedule,
                            missedSessionDate: s.missedSessionDate || null
                        }))}
                    rescheduledOutNames={(startModalRow.students || [])
                        .filter((s: StudentChipItem) => Boolean(s.id) && (Boolean(getStudentOutgoingReschedule(s, startModalRow)) || isStudentExcusedOnRow(s, startModalRow)))
                        .map((s: StudentChipItem) => {
                            if (isStudentExcusedOnRow(s, startModalRow)) return `${s.name} (Excused)`;
                            return `${s.name} (Rescheduled)`;
                        })}
                    teacherId={currentTeacherId}
                    onStarted={(meetingLink, startedAtIso) => {
                        const cid = startModalRow.classroom_id;
                        const cname = startModalRow.name;
                        setLocalLiveOverrides(prev => ({
                            ...prev,
                            [cid]: { isLive: true, startedAt: startedAtIso }
                        }));
                        onClassroomLiveStatusChange?.(cid, true, meetingLink, startedAtIso);
                        setSessionToast({ type: 'success', text: `Attendance saved & started "${cname}"` });
                    }}
                />
            )}
        </div>
    );
}
