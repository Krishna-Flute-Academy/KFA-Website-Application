'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../../../src/lib/supabase-auth';
import { Loader2, Plus, Users, Clock, ArrowRight, Lightbulb, Video, Search, ChevronLeft, ChevronRight, PlusCircle, Filter, Calendar, List, MapPin, Activity, Link as LinkIcon, Mic, Disc, Music, Trash2, Check, Info, Edit, Square, Play } from 'lucide-react';
import Link from 'next/link';
import TeacherSidebar from '../../../src/components/TeacherSidebar';
import TeacherHeader from '../../../src/components/TeacherHeader';
import StudentProfilePopupModal from '../../../src/components/teacher-dashboard/students/StudentProfilePopupModal';
import { fetchAcademyTeachers } from '../../../src/lib/teachers';
import { isStudentOperationallyActive } from '../../../src/lib/student-lifecycle';
import { startActiveClass, endActiveClass } from '../../../src/lib/class-session-lifecycle';
import { sortClassroomsChronologically } from '../../../src/lib/classroom-sort';

function formatTime12hr(time24: string) {
    if (!time24) return '';
    const [h, m] = time24.split(':');
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${m} ${ampm}`;
}

function parseClassDate(dateStr?: string): Date | null {
    if (!dateStr) return null;
    const parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    const yr = parseInt(parts[0], 10);
    const mo = parseInt(parts[1], 10);
    const dy = parseInt(parts[2], 10);
    if (isNaN(yr) || isNaN(mo) || isNaN(dy)) return null;
    return new Date(yr, mo - 1, dy);
}

function calculateDuration(startTime: string, endTime: string) {
    if (!startTime || !endTime) return '';
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return '';
    let diffMins = (eh * 60 + em) - (sh * 60 + sm);
    if (diffMins < 0) diffMins += 24 * 60; // handle overnight transition
    
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    
    if (hrs > 0) {
        return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    }
    return `${mins} mins`;
}

function getCleanDescription(desc: string) {
    if (!desc) return '';
    return desc
        .replace(/\[delivery_format:(online|offline)\]/g, '')
        .replace(/\[class_logs:[\s\S]*?\]/g, '')
        .trim();
}

interface Classroom {
    id: string;
    name: string;
    description: string;
    schedule?: string;
    student_count: number;
    status: string;
    type?: 'permanent' | 'temporary';
    classroom_id?: string | null;
    is_live?: boolean;
    live_meeting_link?: string | null;
    live_session_started_at?: string | null;
}

const DAY_ORDER: Record<string, number> = {
    'monday': 1, 'mon': 1,
    'tuesday': 2, 'tue': 2,
    'wednesday': 3, 'wed': 3,
    'thursday': 4, 'thu': 4,
    'friday': 5, 'fri': 5,
    'saturday': 6, 'sat': 6,
    'sunday': 7, 'sun': 7
};

function parseSlotNumber(name: string): number {
    if (!name) return 99;
    const match = name.match(/slot\s*(\d+)/i);
    return match ? parseInt(match[1], 10) : 99;
}

function parseTimeFromName(name: string): string | null {
    if (!name) return null;
    const match = name.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)/i);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2] || '0', 10);
    if (hours < 1 || hours > 12 || minutes < 0 || minutes >= 60) return null;
    const ampm = match[3].toLowerCase();
    if (ampm === 'pm' && hours < 12) hours += 12;
    if (ampm === 'am' && hours === 12) hours = 0;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function getClassroomSortKeys(room: any, rawSchedules: any[]) {
    const nameLower = (room.name || '').toLowerCase();
    let nameDayVal = 99;
    for (const [dayName, orderVal] of Object.entries(DAY_ORDER)) {
        if (nameLower.includes(dayName)) {
            nameDayVal = orderVal;
            break;
        }
    }

    const slotNum = parseSlotNumber(room.name || '');
    const parsedTimeFromName = parseTimeFromName(room.name || '');

    // 1. Try rawSchedules first
    const targetId = room.id || room.classroom_id;
    const schedules = rawSchedules.filter(s => s.classroom_id === targetId || (room.id && s.classroom_id === room.id));
    
    let dayVal = 99;
    let timeStr = '99:99';

    if (nameDayVal !== 99) {
        dayVal = nameDayVal;
    }

    if (schedules.length > 0) {
        const sortedScheds = [...schedules].sort((a, b) => {
            const dayA = a.day_of_week === 0 ? 7 : a.day_of_week;
            const dayB = b.day_of_week === 0 ? 7 : b.day_of_week;
            if (dayA !== dayB) return dayA - dayB;
            return (a.start_time || '').localeCompare(b.start_time || '');
        });
        const first = sortedScheds[0];
        if (dayVal === 99) {
            dayVal = first.day_of_week === 0 ? 7 : first.day_of_week;
        }
        timeStr = (first.start_time || '').slice(0, 5);
    } else if ((room as any).class_date) {
        const d = parseClassDate((room as any).class_date);
        if (dayVal === 99) {
            dayVal = d ? (d.getDay() === 0 ? 7 : d.getDay()) : 99;
        }
        timeStr = ((room as any).start_time || '').slice(0, 5);
    }

    // Always prefer explicit 24hr time parsed from title if available (e.g. 5:30 PM -> 17:30)
    if (parsedTimeFromName) {
        timeStr = parsedTimeFromName;
    } else if (!timeStr || timeStr === '99:99') {
        timeStr = '99:99';
    }

    return {
        dayOrder: dayVal,
        timeStr: timeStr,
        slotNum: slotNum
    };
}

export default function ClassroomsPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [teacherProfile, setTeacherProfile] = useState<{ id: string; name: string; email: string; phone?: string | null; role?: string; profile_pic_url?: string | null } | null>(null);
    const [classrooms, setClassrooms] = useState<Classroom[]>([]);
    const [tempClassrooms, setTempClassrooms] = useState<Classroom[]>([]);
    const [activeView, setActiveView] = useState<'today' | 'permanent' | 'temporary' | 'all' | 'inactive'>('today');

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const v = params.get('view') || params.get('tab');
            if (v === 'temporary' || v === 'permanent' || v === 'today' || v === 'all' || v === 'inactive') {
                setActiveView(v);
            }
        }
    }, []);
    const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
    const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
    const [viewDate, setViewDate] = useState(new Date());
    const [searchQuery, setSearchQuery] = useState('');
    const [rawSchedules, setRawSchedules] = useState<any[]>([]);
    const [activeSession, setActiveSession] = useState<{ classroomId: string } | null>(null);
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
    const [formatFilter, setFormatFilter] = useState<'all' | 'online' | 'offline'>('all');
    const [showFilterDropdown, setShowFilterDropdown] = useState(false);
    const [classroomHolidays, setClassroomHolidays] = useState<any[]>([]);
    const [todayIncomingByRoom, setTodayIncomingByRoom] = useState<Record<string, { id: string; name: string }[]>>({});
    const [todayRescheduledOutIds, setTodayRescheduledOutIds] = useState<string[]>([]);
    const [todayExcusedKeys, setTodayExcusedKeys] = useState<string[]>([]);
    const [selectedStudentForPopup, setSelectedStudentForPopup] = useState<{ id: string; name: string; batch_name?: string } | null>(null);
    const [mobileActionMenuId, setMobileActionMenuId] = useState<string | null>(null);

    useEffect(() => {
        if (!mobileActionMenuId) return;
        const handleClickOutside = () => setMobileActionMenuId(null);
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMobileActionMenuId(null);
        };
        document.addEventListener('click', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('click', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [mobileActionMenuId]);

    interface TodoItem {
        id: string;
        title: string;
        date: string;
        dueText: string;
        completed: boolean;
    }
    const [todos, setTodos] = useState<TodoItem[]>([]);
    const [showAddTodo, setShowAddTodo] = useState(false);
    const [newTodoTitle, setNewTodoTitle] = useState('');
    const [newTodoDate, setNewTodoDate] = useState(new Date().toISOString().split('T')[0]);

    const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
    const [editingTodoTitle, setEditingTodoTitle] = useState('');
    const [editingTodoDate, setEditingTodoDate] = useState('');

    const formatDueDate = (dateStr: string) => {
        if (!dateStr) return 'No due date';
        const parts = dateStr.split('-');
        if (parts.length !== 3) return dateStr;
        const yr = parseInt(parts[0], 10);
        const mo = parseInt(parts[1], 10);
        const dy = parseInt(parts[2], 10);
        const date = new Date(yr, mo - 1, dy);
        
        const today = new Date();
        const tomorrow = new Date();
        tomorrow.setDate(today.getDate() + 1);
        
        const isToday = date.getFullYear() === today.getFullYear() &&
                        date.getMonth() === today.getMonth() &&
                        date.getDate() === today.getDate();
                        
        const isTomorrow = date.getFullYear() === tomorrow.getFullYear() &&
                           date.getMonth() === tomorrow.getMonth() &&
                           date.getDate() === tomorrow.getDate();
                           
        if (isToday) return 'Due today';
        if (isTomorrow) return 'Due tomorrow';
        
        return `Due ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    };

    useEffect(() => {
        const saved = localStorage.getItem('instructor_todos');
        if (saved) {
            try {
                setTodos(JSON.parse(saved));
            } catch (e) {
                console.error(e);
            }
        } else {
            const today = new Date().toISOString().split('T')[0];
            const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
            setTodos([
                { id: '1', title: 'Review Piano Exam Recitals', date: today, dueText: 'Due today', completed: false },
                { id: '2', title: 'Update Flute Theory Syllabus', date: tomorrow, dueText: 'Due tomorrow', completed: false }
            ]);
        }
    }, []);

    const saveTodos = (newTodos: TodoItem[]) => {
        setTodos(newTodos);
        localStorage.setItem('instructor_todos', JSON.stringify(newTodos));
    };

    const handleToggleTodo = (id: string) => {
        const updated = todos.map(todo => 
            todo.id === id ? { ...todo, completed: !todo.completed } : todo
        );
        saveTodos(updated);
    };

    const handleDeleteTodo = (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        const updated = todos.filter(todo => todo.id !== id);
        saveTodos(updated);
    };

    useEffect(() => {
        const checkActiveSession = () => {
            const liveRoom = classrooms.find(c => c.is_live) || tempClassrooms.find(c => c.is_live);
            if (liveRoom) {
                const targetId = liveRoom.type === 'permanent' ? liveRoom.id : (liveRoom.classroom_id || liveRoom.id);
                setActiveSession({ classroomId: targetId });
                return;
            }

            if (typeof window !== 'undefined') {
                const sessionStr = localStorage.getItem('active_class_session');
                if (sessionStr) {
                    try {
                        const session = JSON.parse(sessionStr);
                        // If classrooms data has loaded and confirms no room is live, purge stale cache
                        if (!loading && (classrooms.length > 0 || tempClassrooms.length > 0)) {
                            const isStillLiveInDb = classrooms.some(c => c.id === session.classroomId && c.is_live) ||
                                tempClassrooms.some(t => (t.id === session.classroomId || t.classroom_id === session.classroomId) && t.is_live);
                            if (!isStillLiveInDb) {
                                localStorage.removeItem('active_class_session');
                                setActiveSession(null);
                                return;
                            }
                        }
                        setActiveSession(session);
                    } catch (e) {
                        console.error(e);
                    }
                } else {
                    setActiveSession(null);
                }
            }
        };
        checkActiveSession();
        const interval = setInterval(checkActiveSession, 2000);
        return () => clearInterval(interval);
    }, [classrooms, tempClassrooms, loading]);

    const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isDeletingMultiple, setIsDeletingMultiple] = useState(false);

    // Auto-dismiss toast notification after 3 seconds
    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => setToast(null), 3000);
            return () => clearTimeout(timer);
        }
    }, [toast]);

    interface DeletedClassroomItem {
        id: string;
        name: string;
        type: 'permanent' | 'temporary';
        deletedAt: string;
        classroom: any;
    }
    const [recycleBin, setRecycleBin] = useState<DeletedClassroomItem[]>([]);
    const [showRecycleBin, setShowRecycleBin] = useState(false);

    const deduplicateRecycleBin = (bin: DeletedClassroomItem[]): DeletedClassroomItem[] => {
        const seen = new Set<string>();
        const unique: DeletedClassroomItem[] = [];
        for (const item of bin) {
            if (!item || !item.id || seen.has(item.id)) continue;
            seen.add(item.id);
            unique.push(item);
        }
        return unique;
    };

    useEffect(() => {
        const savedBin = localStorage.getItem('classrooms_recycle_bin');
        if (savedBin) {
            try {
                const parsed = JSON.parse(savedBin);
                const clean = Array.isArray(parsed) ? deduplicateRecycleBin(parsed) : [];
                setRecycleBin(clean);
                localStorage.setItem('classrooms_recycle_bin', JSON.stringify(clean));
            } catch (e) {
                console.error(e);
            }
        }
    }, []);

    const saveRecycleBin = (bin: DeletedClassroomItem[]) => {
        const clean = deduplicateRecycleBin(bin);
        setRecycleBin(clean);
        localStorage.setItem('classrooms_recycle_bin', JSON.stringify(clean));
    };

    const handleDeleteClassroom = async (room: any) => {
        const confirmMsg = `Are you sure you want to ${room.type === 'permanent' ? 'delete the permanent class' : 'cancel the special session'} "${room.name}"? This will move it to the Recycle Bin, from which you can restore it later.`;
        if (!window.confirm(confirmMsg)) return;

        setIsDeletingId(room.id);
        try {
            if (room.type === 'permanent') {
                // 1. Fetch full details for archiving
                const { data: fullClassroom, error: fetchErr } = await supabaseAuth
                    .from('classrooms')
                    .select('*')
                    .eq('id', room.id)
                    .single();

                if (fetchErr) throw fetchErr;

                // 2. Delete from database
                const { error } = await supabaseAuth
                    .from('classrooms')
                    .delete()
                    .eq('id', room.id);

                if (error) throw error;

                // 3. Put into Recycle Bin local storage
                const newBinItem: DeletedClassroomItem = {
                    id: room.id,
                    name: room.name,
                    type: room.type,
                    deletedAt: new Date().toISOString(),
                    classroom: fullClassroom
                };
                saveRecycleBin([newBinItem, ...recycleBin]);
                setClassrooms(prev => prev.filter(c => c.id !== room.id));
            } else {
                // Special Session: soft cancel
                const { data: fullClassroom, error: fetchErr } = await supabaseAuth
                    .from('temporary_classes')
                    .select('*')
                    .eq('id', room.id)
                    .single();

                if (fetchErr) throw fetchErr;

                const { error } = await supabaseAuth
                    .from('temporary_classes')
                    .update({ lifecycle_status: 'cancelled' })
                    .eq('id', room.id);

                if (error) throw error;

                if (room.classroom_id) {
                    await Promise.all([
                        supabaseAuth
                            .from('classrooms')
                            .update({ status: 'archived' })
                            .eq('id', room.classroom_id),
                        supabaseAuth
                            .from('session_student_overrides')
                            .update({ booking_status: 'cancelled' })
                            .eq('target_classroom_id', room.classroom_id)
                            .in('booking_status', ['scheduled'])
                    ]);
                }

                if (typeof window !== 'undefined') {
                    try {
                        localStorage.removeItem('kfa_classrooms_cache');
                        localStorage.removeItem('kfa_admin_dashboard_cache');
                    } catch {}
                }

                const newBinItem: DeletedClassroomItem = {
                    id: room.id,
                    name: room.name || fullClassroom.title || 'Special Session',
                    type: room.type,
                    deletedAt: new Date().toISOString(),
                    classroom: fullClassroom
                };
                saveRecycleBin([newBinItem, ...recycleBin]);
                setTempClassrooms(prev => prev.filter(c => c.id !== room.id));
            }

            setToast({
                type: 'success',
                message: `${room.type === 'permanent' ? 'Classroom' : 'Special Session'} "${room.name}" moved to Recycle Bin.`
            });
        } catch (err: any) {
            console.error('Error deleting classroom:', err);
            setToast({
                type: 'error',
                message: `Failed to delete classroom: ${err.message || err}`
            });
        } finally {
            setIsDeletingId(null);
        }
    };

    const [endingSessionId, setEndingSessionId] = useState<string | null>(null);
    const [confirmEndRoomId, setConfirmEndRoomId] = useState<string | null>(null);
    const [startingClassroomId, setStartingClassroomId] = useState<string | null>(null);

    useEffect(() => {
        if (!confirmEndRoomId) return;
        const t = setTimeout(() => setConfirmEndRoomId(null), 4000);
        return () => clearTimeout(t);
    }, [confirmEndRoomId]);

    const isClassLive = (room: any) => {
        if (room.is_live) return true;
        const targetRoomId = room.type === 'permanent' ? room.id : (room.classroom_id || room.id);
        if (activeSession && (activeSession.classroomId === room.id || activeSession.classroomId === targetRoomId)) {
            return true;
        }
        return false;
    };

    const handleStartClassSession = (room: any) => {
        const targetRoomId = room.type === 'permanent' ? room.id : (room.classroom_id || room.id);
        if (startingClassroomId || endingSessionId) return;
        setStartingClassroomId(room.id);
        router.push(`/teacher-dashboard/classrooms/${targetRoomId}/meeting`);
    };

    const handleEndClassSession = async (room: any) => {
        const targetRoomId = room.type === 'permanent' ? room.id : (room.classroom_id || room.id);
        const roomName = room.name || room.title || 'this class';

        if (startingClassroomId || endingSessionId) return;

        // Inline 2-click confirm (never blocked by webview/iframe confirm dialogs)
        if (confirmEndRoomId !== room.id) {
            setConfirmEndRoomId(room.id);
            return;
        }
        setConfirmEndRoomId(null);

        setEndingSessionId(room.id);
        try {
            await endActiveClass({
                classroomId: targetRoomId,
                sessionDate: room.class_date || undefined,
                startedAt: room.live_session_started_at || undefined
            });

            setActiveSession(null);

            setClassrooms(prev => prev.map(c => {
                if (c.id === room.id || c.id === targetRoomId) {
                    return { ...c, is_live: false, live_meeting_link: null, live_session_started_at: null };
                }
                return c;
            }));
            setTempClassrooms(prev => prev.map(t => {
                if (t.id === room.id || t.classroom_id === targetRoomId) {
                    return { ...t, is_live: false, live_meeting_link: null, live_session_started_at: null, lifecycle_status: 'completed' };
                }
                return t;
            }));

            try {
                const cached = localStorage.getItem('kfa_classrooms_cache');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (parsed.classrooms) {
                        parsed.classrooms = parsed.classrooms.map((c: any) => 
                            (c.id === room.id || c.id === targetRoomId) ? { ...c, is_live: false, live_meeting_link: null, live_session_started_at: null } : c
                        );
                    }
                    if (parsed.tempClassrooms) {
                        parsed.tempClassrooms = parsed.tempClassrooms.map((t: any) => 
                            (t.id === room.id || t.classroom_id === targetRoomId) ? { ...t, is_live: false, live_meeting_link: null, live_session_started_at: null } : t
                        );
                    }
                    localStorage.setItem('kfa_classrooms_cache', JSON.stringify(parsed));
                }
            } catch (e) { console.error(e); }

            setToast({
                type: 'success',
                message: `Live class session for "${roomName}" has been stopped.`
            });
        } catch (err: any) {
            console.error('Error ending class session:', err);
            setToast({
                type: 'error',
                message: `Failed to end session: ${err.message || 'Please try again.'}`
            });
            await fetchData();
        } finally {
            setEndingSessionId(null);
        }
    };

    const handleDeleteMultiple = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        const confirmMsg = `Are you sure you want to delete the ${count} selected classrooms? This will move them to the Recycle Bin, from which you can restore them later.`;
        if (!window.confirm(confirmMsg)) return;

        setIsDeletingMultiple(true);
        try {
            // Find which selected IDs are permanent and which are temporary
            const permanentObjects = classrooms.filter(c => selectedIds.includes(c.id));
            const temporaryObjects = tempClassrooms.filter(tc => selectedIds.includes(tc.id));

            const permanentIds = permanentObjects.map(c => c.id);
            const temporaryIds = temporaryObjects.map(tc => tc.id);

            const newBinItems: DeletedClassroomItem[] = [];

            // Fetch and delete permanent
            if (permanentIds.length > 0) {
                const { data: fullPerms, error: fetchErr } = await supabaseAuth
                    .from('classrooms')
                    .select('*')
                    .in('id', permanentIds);
                if (fetchErr) throw fetchErr;

                const { error: permErr } = await supabaseAuth
                    .from('classrooms')
                    .delete()
                    .in('id', permanentIds);
                if (permErr) throw permErr;

                fullPerms?.forEach(p => {
                    newBinItems.push({
                        id: p.id,
                        name: p.name,
                        type: 'permanent',
                        deletedAt: new Date().toISOString(),
                        classroom: p
                    });
                });
            }

            // Fetch and soft-cancel temporary classes
            if (temporaryIds.length > 0) {
                const { data: fullTemps, error: fetchErr } = await supabaseAuth
                    .from('temporary_classes')
                    .select('*')
                    .in('id', temporaryIds);
                if (fetchErr) throw fetchErr;

                const { error: tempErr } = await supabaseAuth
                    .from('temporary_classes')
                    .update({ lifecycle_status: 'cancelled' })
                    .in('id', temporaryIds);
                if (tempErr) throw tempErr;

                const linkedClassroomIds = fullTemps?.map(t => t.classroom_id).filter(Boolean) || [];
                if (linkedClassroomIds.length > 0) {
                    await supabaseAuth
                        .from('classrooms')
                        .update({ status: 'archived' })
                        .in('id', linkedClassroomIds);
                }

                fullTemps?.forEach(t => {
                    newBinItems.push({
                        id: t.id,
                        name: t.title || 'Special Session',
                        type: 'temporary',
                        deletedAt: new Date().toISOString(),
                        classroom: t
                    });
                });
            }

            saveRecycleBin([...newBinItems, ...recycleBin]);

            // Sync local React states
            setClassrooms(prev => prev.filter(c => !selectedIds.includes(c.id)));
            setTempClassrooms(prev => prev.filter(tc => !selectedIds.includes(tc.id)));

            setToast({
                type: 'success',
                message: `Successfully moved ${count} classrooms to Recycle Bin.`
            });
            setSelectedIds([]);
        } catch (err: any) {
            console.error('Error deleting multiple classrooms:', err);
            setToast({
                type: 'error',
                message: `Failed to delete classrooms: ${err.message || err}`
            });
        } finally {
            setIsDeletingMultiple(false);
        }
    };

    const handleRestoreClassroom = async (item: DeletedClassroomItem) => {
        try {
            if (item.type === 'permanent') {
                const payload = { ...item.classroom, status: 'active' };
                const { error } = await supabaseAuth
                    .from('classrooms')
                    .upsert([payload]);

                if (error) {
                    console.error("Supabase restore error:", error);
                    setToast({
                        type: 'error',
                        message: `Failed to restore classroom: ${error.message}`
                    });
                    return;
                }
            } else {
                const tempPayload = {
                    ...item.classroom,
                    lifecycle_status: 'scheduled'
                };
                if (tempPayload.classroom_id) {
                    await supabaseAuth
                        .from('classrooms')
                        .update({ status: 'active' })
                        .eq('id', tempPayload.classroom_id);
                }
                const { error } = await supabaseAuth
                    .from('temporary_classes')
                    .upsert([tempPayload]);

                if (error) {
                    console.error("Supabase restore error:", error);
                    setToast({
                        type: 'error',
                        message: `Failed to restore special session: ${error.message}`
                    });
                    return;
                }
            }

            // Remove from local recycle bin state & local storage
            const updatedBin = recycleBin.filter(b => b.id !== item.id);
            saveRecycleBin(updatedBin);

            // Re-fetch data to sync all views
            await fetchData();

            setToast({
                type: 'success',
                message: `Classroom "${item.name}" restored successfully!`
            });
        } catch (err: any) {
            console.error('Error restoring classroom:', err);
            setToast({
                type: 'error',
                message: `An unexpected error occurred: ${err.message || err}`
            });
        }
    };

    const permanentlyDeleteBinItemsFromDb = async (items: DeletedClassroomItem[]) => {
        const tempItems = items.filter(i => i.type === 'temporary');
        const tempIds = tempItems.map(i => i.id).filter(Boolean);
        const shadowIds = tempItems
            .map(i => i.classroom?.classroom_id)
            .filter(Boolean);

        try {
            if (shadowIds.length > 0) {
                await supabaseAuth
                    .from('session_student_overrides')
                    .delete()
                    .in('target_classroom_id', shadowIds);
            }
            if (tempIds.length > 0) {
                await supabaseAuth
                    .from('temporary_classes')
                    .delete()
                    .in('id', tempIds);
            }
            if (shadowIds.length > 0) {
                await supabaseAuth
                    .from('classrooms')
                    .delete()
                    .in('id', shadowIds);
            }
        } catch (err) {
            console.error('Error cleaning up deleted temporary classes in DB:', err);
        }
    };

    const handlePermanentDeleteClassroom = async (itemId: string) => {
        if (!window.confirm("Are you sure you want to permanently delete this classroom from the Recycle Bin? This action is permanent and cannot be undone.")) return;
        const targetItems = recycleBin.filter(b => b.id === itemId);
        const updatedBin = recycleBin.filter(b => b.id !== itemId);
        saveRecycleBin(updatedBin);
        await permanentlyDeleteBinItemsFromDb(targetItems);
        await fetchData();
    };

    const handleClearRecycleBin = async () => {
        if (!window.confirm("Are you sure you want to empty the Recycle Bin? All deleted classrooms will be permanently lost.")) return;
        const itemsToPurge = [...recycleBin];
        saveRecycleBin([]);
        await permanentlyDeleteBinItemsFromDb(itemsToPurge);
        await fetchData();
    };

    const fetchData = React.useCallback(async () => {
        try {
            const { data: { session } } = await supabaseAuth.auth.getSession();
            if (!session) {
                router.push('/login?type=teacher');
                return;
            }

            const profileReq = supabaseAuth
                .from('users')
                .select('id, name, email, phone, role, profile_pic_url')
                .eq('id', session.user.id)
                .single();

            const cachedRoleHint = typeof window !== 'undefined' ? localStorage.getItem('kfa-user-role') : null;
            let profile: any = null;
            let isAdminUser = cachedRoleHint === 'admin';
            if (!isAdminUser) {
                const { data: fetchedProfile } = await profileReq;
                profile = fetchedProfile;
                setTeacherProfile(profile);
                if (!profile) return;
                isAdminUser = profile.role === 'admin';
            }

            const nowLocal = new Date();
            const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
            const recentCutoffDate = new Date(nowLocal);
            recentCutoffDate.setDate(nowLocal.getDate() - 30);
            const recentCutoffStr = `${recentCutoffDate.getFullYear()}-${String(recentCutoffDate.getMonth() + 1).padStart(2, '0')}-${String(recentCutoffDate.getDate()).padStart(2, '0')}`;
            const excuseWindowStart = new Date(nowLocal);
            excuseWindowStart.setDate(nowLocal.getDate() - 7);
            const excuseWindowStartStr = `${excuseWindowStart.getFullYear()}-${String(excuseWindowStart.getMonth() + 1).padStart(2, '0')}-${String(excuseWindowStart.getDate()).padStart(2, '0')}`;
            const excuseWindowEnd = new Date(nowLocal);
            excuseWindowEnd.setDate(nowLocal.getDate() + 14);
            const excuseWindowEndStr = `${excuseWindowEnd.getFullYear()}-${String(excuseWindowEnd.getMonth() + 1).padStart(2, '0')}-${String(excuseWindowEnd.getDate()).padStart(2, '0')}`;

            const classroomColumns = 'id, name, description, teacher_id, status, type, is_live, live_session_started_at, live_meeting_link, created_at';
            const tempClassColumns = 'id, title, classroom_id, teacher_id, class_date, start_time, end_time, purpose, credit_treatment, lifecycle_status';
            const holidayColumns = 'id, classroom_id, holiday_date, holiday_type, alternative_date, alternative_start_time, alternative_end_time, reason, status';

            // Stage 1: Fetch profile (if admin hint), teachers, classrooms, temporary classes, holidays, today's leaves/excused, and scoped rosters in ONE parallel round-trip!
            const teachersReq = fetchAcademyTeachers(supabaseAuth, session.user.id);
            const classroomsQuery = supabaseAuth.from('classrooms').select(classroomColumns);
            const roomsReq = isAdminUser ? classroomsQuery : classroomsQuery.eq('teacher_id', session.user.id);
            const tempQuery = supabaseAuth.from('temporary_classes').select(tempClassColumns).order('class_date', { ascending: false }).limit(100);
            const tempReq = isAdminUser ? tempQuery : tempQuery.eq('teacher_id', session.user.id);
            const holidaysReq = supabaseAuth
                .from('classroom_holidays')
                .select(holidayColumns)
                .eq('status', 'active')
                .or(`holiday_date.gte.${recentCutoffStr},alternative_date.gte.${recentCutoffStr}`);
            const todayApprovedLeavesReq = supabaseAuth
                .from('leave_requests')
                .select('student_id, classroom_id, class_date')
                .eq('status', 'approved')
                .gte('class_date', excuseWindowStartStr)
                .lte('class_date', excuseWindowEndStr);
            const todayExcusedAttReq = supabaseAuth
                .from('attendance')
                .select('student_id, classroom_id, date')
                .eq('status', 'excused')
                .gte('date', excuseWindowStartStr)
                .lte('date', excuseWindowEndStr);

            let teachersData: any[] | null = null;
            let roomsData: any[] | null = null;
            let roomsError: any = null;
            let tempRoomsData: any[] | null = null;
            let holidaysData: any[] | null = null;
            let allSchedules: any[] | null = null;
            let permStudentsData: any[] | null = null;
            let tempStudentsData: any[] | null = null;
            let tempOverridesData: any[] | null = null;
            let todayLeavesData: any[] | null = null;
            let todayExcusedAttData: any[] | null = null;

            if (isAdminUser) {
                const [
                    profileRes,
                    tData,
                    roomsRes,
                    tempRes,
                    holRes,
                    schedRes,
                    permRes,
                    tempStuRes,
                    tempOvRes,
                    leavesRes,
                    excusedRes
                ] = await Promise.all([
                    profile ? Promise.resolve({ data: profile }) : profileReq,
                    teachersReq,
                    roomsReq,
                    tempReq,
                    holidaysReq,
                    supabaseAuth.from('batch_schedules').select('classroom_id, day_of_week, start_time, end_time').order('day_of_week', { ascending: true }).order('start_time', { ascending: true }),
                    supabaseAuth.from('classroom_students').select('classroom_id, student_id, users!student_id(id, name, status)'),
                    supabaseAuth.from('temporary_class_students').select('temporary_class_id, student_id, users!student_id(id, name, status)').limit(100),
                    supabaseAuth.from('session_student_overrides').select('target_classroom_id, student_id, override_date, missed_session_date, reason, booking_status, created_at, users!student_id(id, name, status)').or(`override_date.gte.${recentCutoffStr},missed_session_date.gte.${recentCutoffStr}`),
                    todayApprovedLeavesReq,
                    todayExcusedAttReq
                ]);
                if (!profile) {
                    profile = profileRes.data;
                    setTeacherProfile(profile);
                    if (!profile) return;
                }
                teachersData = tData;
                roomsData = roomsRes.data;
                roomsError = roomsRes.error;
                tempRoomsData = tempRes.data;
                holidaysData = holRes.data;
                allSchedules = schedRes.data;
                permStudentsData = permRes.data;
                tempStudentsData = tempStuRes.data;
                tempOverridesData = tempOvRes.data;
                todayLeavesData = leavesRes.data;
                todayExcusedAttData = excusedRes.data;
            } else {
                const [
                    tData,
                    roomsRes,
                    tempRes,
                    holRes,
                    leavesRes,
                    excusedRes
                ] = await Promise.all([
                    teachersReq,
                    roomsReq,
                    tempReq,
                    holidaysReq,
                    todayApprovedLeavesReq,
                    todayExcusedAttReq
                ]);
                teachersData = tData;
                roomsData = roomsRes.data;
                roomsError = roomsRes.error;
                tempRoomsData = tempRes.data;
                holidaysData = holRes.data;
                todayLeavesData = leavesRes.data;
                todayExcusedAttData = excusedRes.data;
            }

            const teacherMap: Record<string, string> = {};
            if (teachersData) {
                teachersData.forEach(t => {
                    teacherMap[t.id] = t.name;
                });
            }

            if (roomsError) throw roomsError;

            const missingRoomTeacherIds = Array.from(new Set(
                (roomsData || []).map((r: any) => r.teacher_id).filter((id: any) => id && !teacherMap[id])
            ));

            // Ensure shadow rooms for temporary classes are fetched even if assigned teacher differs
            const missingShadowIds = (tempRoomsData || [])
                .map((r: any) => r.classroom_id)
                .filter((cid: string) => cid && !(roomsData || []).some((rd: any) => rd.id === cid));

            if (isAdminUser) {
                // Only fetch any missing teacher names or missing shadow rooms in parallel if needed
                if (missingRoomTeacherIds.length > 0 || missingShadowIds.length > 0) {
                    const [missingUsersRes, missingShadowsRes] = await Promise.all([
                        missingRoomTeacherIds.length > 0
                            ? supabaseAuth.from('users').select('id, name, email').in('id', missingRoomTeacherIds)
                            : Promise.resolve({ data: null }),
                        missingShadowIds.length > 0
                            ? supabaseAuth.from('classrooms').select(classroomColumns).in('id', missingShadowIds)
                            : Promise.resolve({ data: null })
                    ]);
                    (missingUsersRes.data || []).forEach((u: any) => {
                        teacherMap[u.id] = u.name?.trim() || u.email?.split('@')[0]?.trim() || 'Instructor';
                    });
                    if (missingShadowsRes.data && missingShadowsRes.data.length > 0 && roomsData) {
                        roomsData.push(...missingShadowsRes.data);
                    }
                }
            } else {
                // Non-admin: fetch missing shadows (if any) first, then Stage 2 + missing teachers in parallel
                if (missingShadowIds.length > 0) {
                    const { data: missingShadows } = await supabaseAuth
                        .from('classrooms')
                        .select(classroomColumns)
                        .in('id', missingShadowIds);
                    if (missingShadows && missingShadows.length > 0 && roomsData) {
                        roomsData.push(...missingShadows);
                    }
                }

                const roomIds = (roomsData || []).map(r => r.id);
                const tempRoomIds = (tempRoomsData || []).map(r => r.classroom_id || r.id).filter(Boolean);
                const tempClassIds = (tempRoomsData || []).map(r => r.id);

                const [
                    schedRes,
                    permRes,
                    tempStuRes,
                    tempOvRes,
                    missingUsersRes
                ] = await Promise.all([
                    roomIds.length > 0
                        ? supabaseAuth.from('batch_schedules').select('classroom_id, day_of_week, start_time, end_time').in('classroom_id', roomIds).order('day_of_week', { ascending: true }).order('start_time', { ascending: true })
                        : Promise.resolve({ data: [] }),
                    roomIds.length > 0
                        ? supabaseAuth.from('classroom_students').select('classroom_id, student_id, users!student_id(id, name, status)').in('classroom_id', roomIds)
                        : Promise.resolve({ data: [] }),
                    tempClassIds.length > 0
                        ? supabaseAuth.from('temporary_class_students').select('temporary_class_id, student_id, users!student_id(id, name, status)').in('temporary_class_id', tempClassIds)
                        : Promise.resolve({ data: [] }),
                    roomIds.length > 0 || tempRoomIds.length > 0
                        ? supabaseAuth
                            .from('session_student_overrides')
                            .select('target_classroom_id, student_id, override_date, missed_session_date, reason, booking_status, users!student_id(id, name, status)')
                            .or(`override_date.eq.${todayLocalStr},missed_session_date.eq.${todayLocalStr}${tempRoomIds.length > 0 ? `,target_classroom_id.in.(${tempRoomIds.join(',')})` : ''}`)
                        : Promise.resolve({ data: [] }),
                    missingRoomTeacherIds.length > 0
                        ? supabaseAuth.from('users').select('id, name, email').in('id', missingRoomTeacherIds)
                        : Promise.resolve({ data: null })
                ]);

                allSchedules = schedRes.data;
                permStudentsData = permRes.data;
                tempStudentsData = tempStuRes.data;
                tempOverridesData = tempOvRes.data;
                (missingUsersRes.data || []).forEach((u: any) => {
                    teacherMap[u.id] = u.name?.trim() || u.email?.split('@')[0]?.trim() || 'Instructor';
                });
            }

            setRawSchedules(allSchedules || []);
            setClassroomHolidays(holidaysData || []);

            // Build today-only incoming rescheduled students, outgoing rescheduled students, and excused keys
            // Include linked holiday_dates for any Alternative classes running today (e.g. Thu 17 Dec on behalf of Fri 18 Dec)
            const todayEffectiveDates = new Set<string>([todayLocalStr]);
            const todayAltHolidayByRoom = new Map<string, string>();
            (holidaysData || []).forEach((h: any) => {
                if (h?.status === 'active' && h.alternative_date && String(h.alternative_date).split('T')[0] === todayLocalStr && h.holiday_date) {
                    const hd = String(h.holiday_date).split('T')[0];
                    todayEffectiveDates.add(hd);
                    if (h.classroom_id) todayAltHolidayByRoom.set(h.classroom_id, hd);
                }
            });

            const incomingMap: Record<string, { id: string; name: string }[]> = {};
            const rescheduledOutSet = new Set<string>();
            (tempOverridesData || []).forEach((ov: any) => {
                const bStatus = (ov.booking_status || '').toLowerCase();
                if (bStatus === 'cancelled' || bStatus === 'expired') return;
                if (ov.users && !isStudentOperationallyActive(ov.users.status)) return;

                const ovDate = ov.override_date ? String(ov.override_date).split('T')[0] : '';
                const missedDate = ov.missed_session_date
                    ? String(ov.missed_session_date).split('T')[0]
                    : (typeof ov.reason === 'string' ? (ov.reason.match(/\[MissedDate:(\d{4}-\d{2}-\d{2})\]/)?.[1] || '') : '');
                const sid = ov.users?.id || ov.student_id;

                if (ovDate === todayLocalStr && ov.target_classroom_id && sid && ov.users?.name) {
                    if (!incomingMap[ov.target_classroom_id]) incomingMap[ov.target_classroom_id] = [];
                    if (!incomingMap[ov.target_classroom_id].some(s => s.id === sid)) {
                        incomingMap[ov.target_classroom_id].push({ id: sid, name: ov.users.name });
                    }
                }
                if (missedDate && todayEffectiveDates.has(missedDate) && sid) {
                    rescheduledOutSet.add(sid);
                }
            });
            setTodayIncomingByRoom(incomingMap);
            setTodayRescheduledOutIds(Array.from(rescheduledOutSet));

            const excusedSet = new Set<string>();
            (todayLeavesData || []).forEach((lv: any) => {
                const lvDate = lv.class_date ? String(lv.class_date).split('T')[0] : '';
                const matchesToday = lvDate === todayLocalStr || (lv.classroom_id ? todayAltHolidayByRoom.get(lv.classroom_id) === lvDate : todayEffectiveDates.has(lvDate));
                if (lv.student_id && matchesToday) {
                    excusedSet.add(lv.student_id);
                    if (lv.classroom_id) excusedSet.add(`${lv.classroom_id}_${lv.student_id}`);
                }
            });
            (todayExcusedAttData || []).forEach((att: any) => {
                const attDate = att.date ? String(att.date).split('T')[0] : '';
                const matchesToday = attDate === todayLocalStr || (att.classroom_id ? todayAltHolidayByRoom.get(att.classroom_id) === attDate : todayEffectiveDates.has(attDate));
                if (att.student_id && matchesToday) {
                    excusedSet.add(att.student_id);
                    if (att.classroom_id) excusedSet.add(`${att.classroom_id}_${att.student_id}`);
                }
            });
            setTodayExcusedKeys(Array.from(excusedSet));

            const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            const scheduleMap: Record<string, string> = {};
            if (allSchedules) {
                const grouped: Record<string, typeof allSchedules> = {};
                allSchedules.forEach(s => {
                    if (!grouped[s.classroom_id]) grouped[s.classroom_id] = [];
                    grouped[s.classroom_id].push(s);
                });
                for (const [cid, entries] of Object.entries(grouped)) {
                    const roomObj = (roomsData || []).find(r => r.id === cid);
                    const nameLower = (roomObj?.name || '').toLowerCase();
                    let nameDayIndex = -1;
                    if (nameLower.includes('sunday') || nameLower.includes('sun')) nameDayIndex = 0;
                    else if (nameLower.includes('monday') || nameLower.includes('mon')) nameDayIndex = 1;
                    else if (nameLower.includes('tuesday') || nameLower.includes('tue')) nameDayIndex = 2;
                    else if (nameLower.includes('wednesday') || nameLower.includes('wed')) nameDayIndex = 3;
                    else if (nameLower.includes('thursday') || nameLower.includes('thu')) nameDayIndex = 4;
                    else if (nameLower.includes('friday') || nameLower.includes('fri')) nameDayIndex = 5;
                    else if (nameLower.includes('saturday') || nameLower.includes('sat')) nameDayIndex = 6;

                    const days = nameDayIndex !== -1 
                        ? DAY_SHORT[nameDayIndex] 
                        : Array.from(new Set(entries.map(e => DAY_SHORT[e.day_of_week]))).join(', ');
                    
                    const first = entries[0];
                    if (first) {
                        const parsedT = parseTimeFromName(roomObj?.name || '');
                        const startStr = parsedT ? formatTime12hr(parsedT) : formatTime12hr(first.start_time.slice(0, 5));
                        const endStr = formatTime12hr(first.end_time.slice(0, 5));
                        scheduleMap[cid] = `${days} • ${startStr} - ${endStr}`;
                    } else {
                        scheduleMap[cid] = `${days}`;
                    }
                }
            }

            const studentMap: Record<string, { id: string; name: string }[]> = {};
            (permStudentsData || []).forEach((row: any) => {
                const cid = row.classroom_id;
                if (!studentMap[cid]) studentMap[cid] = [];
                // Only operationally active students count and show on classroom cards
                if (row.users && isStudentOperationallyActive(row.users.status)) {
                    studentMap[cid].push({
                        id: row.users.id || row.student_id,
                        name: row.users.name || 'Student'
                    });
                }
            });

            const roomsWithCounts = (roomsData || []).map((room) => {
                const roomStudents = studentMap[room.id] || [];
                return {
                    ...room,
                    teacher: room.teacher_id ? { name: teacherMap[room.teacher_id] } : null,
                    schedule: scheduleMap[room.id] || room.schedule || 'No schedule set',
                    students: roomStudents,
                    student_count: roomStudents.length,
                    status: room.status || 'Active',
                    type: room.type || 'permanent'
                };
            });

            setClassrooms(roomsWithCounts.filter(r => r.type === 'permanent'));

            const tempStudentMap: Record<string, { id: string; name: string }[]> = {};
            (tempStudentsData || []).forEach((row: any) => {
                const tcid = row.temporary_class_id;
                if (!tempStudentMap[tcid]) tempStudentMap[tcid] = [];
                if (row.users && isStudentOperationallyActive(row.users.status) && !tempStudentMap[tcid].some(s => s.id === (row.users.id || row.student_id))) {
                    tempStudentMap[tcid].push({
                        id: row.users.id || row.student_id,
                        name: row.users.name || 'Student'
                    });
                }
            });
            (tempOverridesData || []).forEach((row: any) => {
                const targetId = row.target_classroom_id;
                if (targetId) {
                    if (!tempStudentMap[targetId]) tempStudentMap[targetId] = [];
                    if (row.users && isStudentOperationallyActive(row.users.status) && !tempStudentMap[targetId].some(s => s.id === (row.users.id || row.student_id))) {
                        tempStudentMap[targetId].push({
                            id: row.users.id || row.student_id,
                            name: row.users.name || 'Student'
                        });
                    }
                }
            });

            const activeTempRoomsData = (tempRoomsData || []).filter((room: any) => {
                const lifecycle = (room.lifecycle_status || 'scheduled').toLowerCase();
                if (lifecycle === 'cancelled') return false;
                const shadowRoom = (roomsData || []).find(c => c.id === room.classroom_id);
                const shadowStatus = (shadowRoom?.status || 'active').toLowerCase();
                if ((shadowStatus === 'archived' || shadowStatus === 'inactive') && lifecycle !== 'completed') {
                    return false;
                }
                return true;
            });

            const tempRoomsWithCounts = activeTempRoomsData.map((room) => {
                const tStudents = tempStudentMap[room.id] || tempStudentMap[room.classroom_id] || [];
                const shadowRoom = (roomsData || []).find(c => c.id === room.classroom_id);
                return {
                    id: room.id,
                    name: room.title || 'Special Session',
                    description: shadowRoom?.description || `Special Session on ${room.class_date}`,
                    schedule: (() => {
                        const parsed = parseClassDate(room.class_date);
                        const dayName = parsed ? parsed.toLocaleDateString('en-US', { weekday: 'short' }) : 'Invalid Date';
                        return `${dayName} • ${formatTime12hr(room.start_time.slice(0,5))} - ${formatTime12hr(room.end_time.slice(0,5))}`;
                    })(),
                    teacher: room.teacher_id ? { name: teacherMap[room.teacher_id] } : null,
                    students: tStudents,
                    student_count: tStudents.length,
                    status: shadowRoom ? (shadowRoom.status || 'Active') : 'Active',
                    class_date: room.class_date,
                    classroom_id: room.classroom_id,
                    start_time: room.start_time,
                    end_time: room.end_time,
                    purpose: room.purpose || 'makeup',
                    credit_treatment: room.credit_treatment || 'makeup',
                    lifecycle_status: room.lifecycle_status || 'scheduled',
                    is_live: Boolean(shadowRoom?.is_live),
                    live_session_started_at: shadowRoom?.live_session_started_at || null,
                    live_meeting_link: shadowRoom?.live_meeting_link || null,
                    type: 'temporary' as const
                };
            });
            
            setTempClassrooms(tempRoomsWithCounts);

        } catch (err) {
            console.error('Error fetching classrooms:', err);
        } finally {
            setLoading(false);
        }
    }, [router]);

    // SWR Cache Saver for Classrooms (compact payload — strips large base64 avatars & class_logs so localStorage quota is never exceeded)
    useEffect(() => {
        if (classrooms.length === 0 && tempClassrooms.length === 0) return;
        const timer = setTimeout(() => {
            try {
                const nowLocal = new Date();
                const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
                const stripLargeFields = (room: any) => ({
                    ...room,
                    description: typeof room.description === 'string'
                        ? room.description.replace(/\[class_logs:[\s\S]*?\]/g, '').trim()
                        : room.description,
                    students: Array.isArray(room.students)
                        ? room.students.map((s: any) => ({ id: s.id, name: s.name }))
                        : []
                });
                const compactProfile = teacherProfile
                    ? {
                        ...teacherProfile,
                        profile_pic_url: teacherProfile.profile_pic_url?.startsWith('data:')
                            ? null
                            : teacherProfile.profile_pic_url
                    }
                    : null;
                const cacheData = {
                    classrooms: classrooms.map(stripLargeFields),
                    tempClassrooms: tempClassrooms.slice(0, 50).map(stripLargeFields),
                    rawSchedules,
                    classroomHolidays,
                    teacherProfile: compactProfile,
                    todayDateStr: todayLocalStr,
                    todayIncomingByRoom,
                    todayRescheduledOutIds,
                    todayExcusedKeys
                };
                localStorage.setItem('kfa_classrooms_cache', JSON.stringify(cacheData));
            } catch {
                // If storage quota is tight, drop stale cache quietly instead of throwing
                try { localStorage.removeItem('kfa_classrooms_cache'); } catch {}
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [classrooms, tempClassrooms, rawSchedules, classroomHolidays, teacherProfile, todayIncomingByRoom, todayRescheduledOutIds, todayExcusedKeys]);

    useEffect(() => {
        let hasCachedData = false;
        try {
            const cached = localStorage.getItem('kfa_classrooms_cache');
            if (cached) {
                const data = JSON.parse(cached);
                if (data.classrooms) setClassrooms(data.classrooms);
                if (data.tempClassrooms) {
                    setTempClassrooms(
                        data.tempClassrooms.filter((t: any) => (t.lifecycle_status || 'scheduled').toLowerCase() !== 'cancelled')
                    );
                }
                if (data.rawSchedules) setRawSchedules(data.rawSchedules);
                if (Array.isArray(data.classroomHolidays)) setClassroomHolidays(data.classroomHolidays);
                if (data.teacherProfile) setTeacherProfile(data.teacherProfile);
                const nowLocal = new Date();
                const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
                if (data.todayDateStr === todayLocalStr) {
                    if (data.todayIncomingByRoom) setTodayIncomingByRoom(data.todayIncomingByRoom);
                    if (Array.isArray(data.todayRescheduledOutIds)) setTodayRescheduledOutIds(data.todayRescheduledOutIds);
                    if (Array.isArray(data.todayExcusedKeys)) setTodayExcusedKeys(data.todayExcusedKeys);
                }
                setLoading(false);
                hasCachedData = true;
            }
        } catch (e) { console.error('Classrooms cache load error:', e); }

        fetchData();

        let debounceTimer: NodeJS.Timeout | null = null;
        const debouncedFetchData = () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                fetchData();
            }, 300);
        };

        const channel = supabaseAuth
            .channel('classrooms-page-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'classrooms' },
                () => {
                    debouncedFetchData();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'classroom_session_logs' },
                () => {
                    debouncedFetchData();
                }
            )
            .subscribe();

        const handleStorageOrCustomEvent = () => {
            debouncedFetchData();
        };
        window.addEventListener('storage', handleStorageOrCustomEvent);
        window.addEventListener('class_session_started', handleStorageOrCustomEvent);
        window.addEventListener('class_session_ended', handleStorageOrCustomEvent);

        return () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            supabaseAuth.removeChannel(channel);
            window.removeEventListener('storage', handleStorageOrCustomEvent);
            window.removeEventListener('class_session_started', handleStorageOrCustomEvent);
            window.removeEventListener('class_session_ended', handleStorageOrCustomEvent);
        };
    }, []);

    const handleLogout = async () => {
        await supabaseAuth.auth.signOut();
        router.push('/');
    };

    const formatDate = (date: Date) => {
        const d = new Date(date);
        let month = '' + (d.getMonth() + 1);
        let day = '' + d.getDate();
        const year = d.getFullYear();

        if (month.length < 2) month = '0' + month;
        if (day.length < 2) day = '0' + day;

        return [year, month, day].join('-');
    };

    const getDaysInMonth = (date: Date) => {
        const year = date.getFullYear();
        const month = date.getMonth();
        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        
        const days = [];
        for (let i = 0; i < firstDay; i++) days.push(null);
        for (let i = 1; i <= daysInMonth; i++) days.push(new Date(year, month, i));
        return days;
    };

    const nextMonth = () => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1));
    const prevMonth = () => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1));

    const scheduledDatesSet = React.useMemo(() => {
        let filteredPerm = classrooms;
        let filteredTemp = tempClassrooms;

        // Apply status filter / default active filtering
        if (statusFilter === 'all') {
            filteredPerm = filteredPerm.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return status !== 'inactive' && status !== 'archived';
            });
            filteredTemp = filteredTemp.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return status !== 'inactive' && status !== 'archived';
            });
        } else {
            filteredPerm = filteredPerm.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return statusFilter === 'active' ? (status === 'active') : (status === 'inactive' || status === 'archived');
            });
            filteredTemp = filteredTemp.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return statusFilter === 'active' ? (status === 'active') : (status === 'inactive' || status === 'archived');
            });
        }

        // Apply delivery format filter
        if (formatFilter !== 'all') {
            filteredPerm = filteredPerm.filter(room => {
                const isOnline = room.description?.includes('[delivery_format:online]');
                return formatFilter === 'online' ? isOnline : !isOnline;
            });
            filteredTemp = filteredTemp.filter(room => {
                const isOnline = room.description?.includes('[delivery_format:online]');
                return formatFilter === 'online' ? isOnline : !isOnline;
            });
        }

        // Apply search query
        if (searchQuery.trim() !== '') {
            const lowerQ = searchQuery.toLowerCase();
            const matchRoom = (room: any) => 
                room.name.toLowerCase().includes(lowerQ) || 
                (room.description && room.description.toLowerCase().includes(lowerQ)) ||
                (room.teacher && room.teacher.name && room.teacher.name.toLowerCase().includes(lowerQ)) ||
                (room.students && room.students.some((s: any) => s.name && s.name.toLowerCase().includes(lowerQ)));

            filteredPerm = filteredPerm.filter(matchRoom);
            filteredTemp = filteredTemp.filter(matchRoom);
        }

        const activePermIds = new Set(filteredPerm.map(c => c.id));
        const activeSchedules = rawSchedules.filter(s => activePermIds.has(s.classroom_id));

        const scheduledDaysOfWeek = new Set(activeSchedules.map(s => s.day_of_week));
        const tempDates = new Set(filteredTemp.map(tc => (tc as any).class_date));
        const altDates = new Set(
            (classroomHolidays || [])
                .filter((h: any) => h.status === 'active' && h.alternative_date && activePermIds.has(h.classroom_id))
                .map((h: any) => h.alternative_date)
        );
        return { scheduledDaysOfWeek, tempDates, altDates };
    }, [rawSchedules, classrooms, tempClassrooms, classroomHolidays, statusFilter, formatFilter, searchQuery]);

    const hasClassesOnDate = React.useCallback((dateStr: string) => {
        const dateObj = parseClassDate(dateStr);
        if (!dateObj) return false;
        const dayOfWeek = dateObj.getDay();
        return scheduledDatesSet.scheduledDaysOfWeek.has(dayOfWeek) || 
               scheduledDatesSet.tempDates.has(dateStr) ||
               scheduledDatesSet.altDates.has(dateStr);
    }, [scheduledDatesSet]);

    const getClassesForDate = React.useCallback((dateStr: string) => {
        if (!dateStr) return [];
        const dateObj = parseClassDate(dateStr);
        if (!dateObj) return [];
        const dayOfWeek = dateObj.getDay();

        // Filter alternative classes scheduled on this date
        const matchingAltHolidays = (classroomHolidays || []).filter((h: any) =>
            h.status === 'active' &&
            h.alternative_date === dateStr &&
            ['with_alternative', 'alternative_scheduled'].includes(h.holiday_type)
        );
        const altHolidayByRoomId = new Map<string, any>();
        matchingAltHolidays.forEach((h: any) => {
            if (h.classroom_id && !altHolidayByRoomId.has(h.classroom_id)) {
                altHolidayByRoomId.set(h.classroom_id, h);
            }
        });

        const resolveAltTimes = (h: any, regSched?: any) => {
            const parseMins = (t?: string | null) => {
                if (!t) return null;
                const [hh, mm] = t.slice(0, 5).split(':').map(Number);
                return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null;
            };
            const formatMins = (total: number) => {
                const clamped = ((total % (24 * 60)) + (24 * 60)) % (24 * 60);
                return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
            };

            const startTime = (h.alternative_start_time || regSched?.start_time || '18:00:00').slice(0, 5);
            if (h.alternative_end_time) {
                return { startTime, endTime: h.alternative_end_time.slice(0, 5) };
            }
            if (regSched?.start_time && regSched?.end_time) {
                const regStart = parseMins(regSched.start_time);
                const regEnd = parseMins(regSched.end_time);
                const altStart = parseMins(startTime);
                if (regStart !== null && regEnd !== null && altStart !== null) {
                    const duration = regEnd > regStart ? (regEnd - regStart) : 60;
                    return { startTime, endTime: formatMins(altStart + duration) };
                }
            }
            const altStart = parseMins(startTime);
            return {
                startTime,
                endTime: altStart !== null ? formatMins(altStart + 60) : '19:00'
            };
        };

        // Filter permanent classes with matching day_of_week (check holiday status)
        const matchingSchedules = rawSchedules.filter(s => s.day_of_week === dayOfWeek);
        const permanentRoomIds = new Set<string>();
        const activePermanent = matchingSchedules.map(s => {
            const room = classrooms.find(c => c.id === s.classroom_id);
            if (!room) return null;
            permanentRoomIds.add(room.id);

            const holiday = (classroomHolidays || []).find((h: any) =>
                h.status === 'active' &&
                h.classroom_id === room.id &&
                h.holiday_date === dateStr
            );

            if (holiday) {
                return {
                    ...room,
                    type: 'permanent' as const,
                    isHoliday: true,
                    holidayInfo: holiday,
                    displayTime: `${formatTime12hr(s.start_time.slice(0, 5))} - ${formatTime12hr(s.end_time.slice(0, 5))}`,
                    start_time: s.start_time,
                    end_time: s.end_time
                };
            }

            // If an alternative holiday for this same classroom falls on its regular day of week,
            // merge the alternative badge onto this single row instead of duplicating the class.
            const altHol = altHolidayByRoomId.get(room.id);
            if (altHol) {
                const { startTime, endTime } = resolveAltTimes(altHol, s);
                return {
                    ...room,
                    type: 'permanent' as const,
                    isAlternative: true,
                    holidayInfo: altHol,
                    displayTime: `${formatTime12hr(startTime)} - ${formatTime12hr(endTime)}`,
                    start_time: startTime,
                    end_time: endTime
                };
            }

            return {
                ...room,
                type: 'permanent' as const,
                displayTime: `${formatTime12hr(s.start_time.slice(0, 5))} - ${formatTime12hr(s.end_time.slice(0, 5))}`,
                start_time: s.start_time,
                end_time: s.end_time
            };
        }).filter(Boolean);

        // Only add separate alternative rows for classrooms that do NOT already have a regular class on dateStr
        const activeAlternative = matchingAltHolidays
            .filter((h: any) => !permanentRoomIds.has(h.classroom_id))
            .map((h: any) => {
                const room = classrooms.find(c => c.id === h.classroom_id);
                if (!room) return null;
                const regSched = rawSchedules.find(s => s.classroom_id === h.classroom_id);
                const { startTime, endTime } = resolveAltTimes(h, regSched);
                return {
                    ...room,
                    type: 'permanent' as const,
                    isAlternative: true,
                    holidayInfo: h,
                    displayTime: `${formatTime12hr(startTime)} - ${formatTime12hr(endTime)}`,
                    start_time: startTime,
                    end_time: endTime
                };
            }).filter(Boolean);

        // Filter temporary classes with matching class_date
        const activeTemporary = tempClassrooms.filter(tc => (tc as any).class_date === dateStr).map(tc => ({
            ...tc,
            type: 'temporary' as const,
            displayTime: tc.schedule ? (tc.schedule.includes('•') ? tc.schedule.split('•')[1]?.trim() : tc.schedule) : '',
            start_time: (tc as any).start_time,
            end_time: (tc as any).end_time
        }));

        const combined = [...activePermanent, ...activeTemporary, ...activeAlternative] as any[];
        combined.sort((a, b) => {
            const timeA = parseTimeFromName(a.name) || (a.start_time || '00:00:00').slice(0, 5);
            const timeB = parseTimeFromName(b.name) || (b.start_time || '00:00:00').slice(0, 5);
            if (timeA !== timeB) return timeA.localeCompare(timeB);
            const slotA = parseSlotNumber(a.name);
            const slotB = parseSlotNumber(b.name);
            if (slotA !== slotB) return slotA - slotB;
            return (a.name || '').localeCompare(b.name || '');
        });
        return combined;
    }, [rawSchedules, classrooms, tempClassrooms, classroomHolidays]);

    const getFilteredClassesForDate = React.useCallback((dateStr: string) => {
        const baseClasses = getClassesForDate(dateStr);
        let filtered = baseClasses;

        // Apply status filter / default active filtering
        if (statusFilter === 'all') {
            filtered = filtered.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return status !== 'inactive' && status !== 'archived';
            });
        } else {
            filtered = filtered.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return statusFilter === 'active' ? (status === 'active') : (status === 'inactive' || status === 'archived');
            });
        }

        // Apply delivery format filter
        if (formatFilter !== 'all') {
            filtered = filtered.filter(room => {
                const isOnline = room.description?.includes('[delivery_format:online]');
                return formatFilter === 'online' ? isOnline : !isOnline;
            });
        }

        // Apply search query
        if (searchQuery.trim() !== '') {
            const lowerQ = searchQuery.toLowerCase();
            filtered = filtered.filter(room => 
                room.name.toLowerCase().includes(lowerQ) || 
                (room.description && room.description.toLowerCase().includes(lowerQ)) ||
                (room.teacher && room.teacher.name && room.teacher.name.toLowerCase().includes(lowerQ)) ||
                (room.students && room.students.some((s: any) => s.name && s.name.toLowerCase().includes(lowerQ)))
            );
        }

        // Sort active ongoing classes above all others
        filtered = [...filtered].sort((a, b) => {
            const isOngoingA = activeSession && activeSession.classroomId === a.id;
            const isOngoingB = activeSession && activeSession.classroomId === b.id;
            if (isOngoingA && !isOngoingB) return -1;
            if (!isOngoingA && isOngoingB) return 1;
            return 0;
        });

        return filtered;
    }, [getClassesForDate, statusFilter, formatFilter, searchQuery, activeSession]);

    const weeklyUtilization = React.useMemo(() => {
        const counts = [0, 0, 0, 0, 0, 0, 0];
        
        rawSchedules.forEach(s => {
            const dow = s.day_of_week;
            if (dow >= 0 && dow <= 6) {
                counts[dow]++;
            }
        });
        
        const orderedDays = [
            { label: 'Mon', count: counts[1] },
            { label: 'Tue', count: counts[2] },
            { label: 'Wed', count: counts[3] },
            { label: 'Thu', count: counts[4] },
            { label: 'Fri', count: counts[5] },
            { label: 'Sat', count: counts[6] },
            { label: 'Sun', count: counts[0] }
        ];
        
        const maxCount = Math.max(...orderedDays.map(d => d.count), 1);
        
        return orderedDays.map(d => ({
            ...d,
            percentage: (d.count / maxCount) * 100
        }));
    }, [rawSchedules]);

    if (loading) {
        return (
            <div className="h-screen w-full flex flex-col items-center justify-center bg-[#f8f8f6]">
                <Loader2 className="w-10 h-10 animate-spin text-[#ecb613] mb-4" />
                <p className="font-medium text-slate-600 tracking-wide uppercase text-xs">Loading Classrooms...</p>
            </div>
        );
    }

    const todayStr = formatDate(new Date());

    let displayedClassrooms = activeView === 'today' 
        ? getClassesForDate(todayStr) 
        : activeView === 'permanent' 
            ? classrooms 
            : activeView === 'temporary' 
                ? tempClassrooms 
                : activeView === 'inactive'
                    ? [...classrooms, ...tempClassrooms]
                    : [...classrooms, ...tempClassrooms];

    // Apply status filter / default active/inactive tab partitioning
    if (statusFilter === 'all') {
        if (activeView === 'inactive') {
            displayedClassrooms = displayedClassrooms.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return status === 'inactive' || status === 'archived';
            });
        } else {
            // Exclude inactive/archived classes from Today, Permanent, Temporary, and All tabs
            displayedClassrooms = displayedClassrooms.filter(room => {
                const status = (room.status || 'active').toLowerCase();
                return status !== 'inactive' && status !== 'archived';
            });
        }
    } else {
        // If status filter is explicitly selected, override the tab default partitioning
        displayedClassrooms = displayedClassrooms.filter(room => {
            const status = (room.status || 'active').toLowerCase();
            return statusFilter === 'active' ? (status === 'active') : (status === 'inactive' || status === 'archived');
        });
    }

    // Apply delivery format filter (Online / Offline)
    if (formatFilter !== 'all') {
        displayedClassrooms = displayedClassrooms.filter(room => {
            const isOnline = room.description?.includes('[delivery_format:online]');
            return formatFilter === 'online' ? isOnline : !isOnline;
        });
    }

    if (searchQuery.trim() !== '') {
        const lowerQ = searchQuery.toLowerCase();
        displayedClassrooms = displayedClassrooms.filter(room => 
            room.name.toLowerCase().includes(lowerQ) || 
            (room.description && room.description.toLowerCase().includes(lowerQ)) ||
            (room.teacher && room.teacher.name && room.teacher.name.toLowerCase().includes(lowerQ)) ||
            (room.students && room.students.some((s: any) => s.name && s.name.toLowerCase().includes(lowerQ)))
        );
    }

    // Sort classrooms strictly in chronological order: Day of Week (Mon->Sun) -> Start Time (AM->PM) -> Name
    displayedClassrooms = sortClassroomsChronologically(displayedClassrooms, rawSchedules);

    return (
        <div className="flex min-h-screen bg-[#f8f8f6] dark:bg-[#221d10] text-[#0f172a] dark:text-slate-100 font-sans">
            <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />

            <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
                {/* TopAppBar */}
                <TeacherHeader 
                    title="Classrooms" 
                    avatarUrl={teacherProfile?.profile_pic_url}
                    userName={teacherProfile?.name}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    placeholder="Search classes..."
                    backLink={teacherProfile?.role === 'admin' ? '/admin-dashboard' : '/teacher-dashboard'}
                />

                <div className="p-3 sm:p-5 lg:p-6 w-full flex-1 overflow-y-auto">
                    <div className="max-w-[1680px] mx-auto w-full">
                    <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 sm:mb-8 gap-3 sm:gap-4">
                        <div>
                            <h1 className="admin-page-title">Classroom Management</h1>
                            <p className="admin-page-subtitle">Manage your active music sessions, schedules, and student enrollment.</p>
                        </div>
                        {teacherProfile?.role === 'admin' && (
                            <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
                                <button
                                    onClick={() => setShowRecycleBin(true)}
                                    className="admin-btn admin-btn-secondary justify-center min-h-[42px] text-xs sm:text-sm"
                                    title={`Recycle Bin (${recycleBin.length} deleted classrooms)`}
                                >
                                    <span className="material-symbols-outlined text-lg shrink-0">delete_sweep</span>
                                    <span>Trash ({recycleBin.length})</span>
                                </button>
                                <Link href={activeView === 'temporary' ? '/teacher-dashboard/classrooms/add?type=temporary' : '/teacher-dashboard/classrooms/add'} className="w-full sm:w-auto">
                                    <button className="admin-btn admin-btn-primary w-full justify-center min-h-[42px] text-xs sm:text-sm" title="Configure New Class">
                                        <PlusCircle className="size-4 sm:size-5 shrink-0" />
                                        <span className="sm:hidden">New Class</span>
                                        <span className="hidden sm:inline">Configure New Class</span>
                                    </button>
                                </Link>
                            </div>
                        )}
                    </div>

                    {/* Filter Bar */}
                    <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm mb-5 sm:mb-8 flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3 sm:gap-4">
                        <div className="flex overflow-x-auto scrollbar-none whitespace-nowrap bg-slate-100 dark:bg-slate-800 rounded-xl p-1 w-full md:w-auto gap-1 snap-x">
                            {viewMode === 'list' ? (
                                <>
                                    <button 
                                        onClick={() => setActiveView('today')}
                                        className={`px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold rounded-lg shadow-sm shrink-0 text-center transition-colors ${activeView === 'today' ? 'bg-white dark:bg-slate-700 text-[#451a03] dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-transparent shadow-none'}`}
                                    >
                                        Today's Classes
                                    </button>
                                    <button 
                                        onClick={() => setActiveView('permanent')}
                                        className={`px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold rounded-lg shadow-sm shrink-0 text-center transition-colors ${activeView === 'permanent' ? 'bg-white dark:bg-slate-700 text-[#451a03] dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-transparent shadow-none'}`}
                                    >
                                        Permanent Classes
                                    </button>
                                    <button 
                                        onClick={() => setActiveView('temporary')}
                                        className={`px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold rounded-lg shadow-sm shrink-0 text-center transition-colors ${activeView === 'temporary' ? 'bg-white dark:bg-slate-700 text-[#451a03] dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-transparent shadow-none'}`}
                                    >
                                        Special Sessions
                                    </button>
                                    <button 
                                        onClick={() => setActiveView('all')}
                                        className={`px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold rounded-lg shadow-sm shrink-0 text-center transition-colors ${activeView === 'all' ? 'bg-white dark:bg-slate-700 text-[#451a03] dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-transparent shadow-none'}`}
                                    >
                                        All Classes
                                    </button>
                                    <button 
                                        onClick={() => setActiveView('inactive')}
                                        className={`px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold rounded-lg shadow-sm shrink-0 text-center transition-colors ${activeView === 'inactive' ? 'bg-white dark:bg-slate-700 text-rose-600 dark:text-rose-400' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-transparent shadow-none'}`}
                                    >
                                        Inactive / Archived
                                    </button>
                                </>
                            ) : (
                                <div className="px-4 py-2 text-sm font-extrabold text-[#92400e] dark:text-[#ecb613] flex items-center gap-2">
                                    <Calendar className="size-4" />
                                    <span>Interactive Schedule Calendar</span>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
                            <div className="relative flex-1 md:w-64">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 size-4 sm:size-5" />
                                <input 
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full pl-9 sm:pl-10 pr-3 py-2 min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-[#fef3c7] outline-none" 
                                    placeholder="Search classroom, teacher, student..." 
                                    type="text"
                                />
                            </div>
                            <div className="inline-flex rounded-xl shadow-sm bg-white dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 min-h-[40px] shrink-0">
                                <button 
                                    onClick={() => setViewMode('list')}
                                    className={`px-2.5 sm:px-3 py-1 text-sm rounded-lg flex items-center justify-center transition-colors cursor-pointer ${viewMode === 'list' ? 'bg-[#fef3c7] dark:bg-[#ecb613]/20 text-[#92400e] dark:text-[#ecb613] font-bold' : 'text-slate-400 hover:text-slate-600 dark:hover:text-[#ecb613] bg-transparent'}`}
                                    title="List View"
                                    aria-label="List View"
                                >
                                    <List className="size-4" />
                                </button>
                                <button 
                                    onClick={() => setViewMode('calendar')}
                                    className={`px-2.5 sm:px-3 py-1 text-sm rounded-lg flex items-center justify-center transition-colors cursor-pointer ${viewMode === 'calendar' ? 'bg-[#fef3c7] dark:bg-[#ecb613]/20 text-[#92400e] dark:text-[#ecb613] font-bold' : 'text-slate-400 hover:text-slate-600 dark:hover:text-[#ecb613] bg-transparent'}`}
                                    title="Calendar View"
                                    aria-label="Calendar View"
                                >
                                    <Calendar className="size-4" />
                                </button>
                            </div>
                            <div className="relative shrink-0">
                                <button 
                                    onClick={() => setShowFilterDropdown(!showFilterDropdown)}
                                    className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 border rounded-xl text-xs sm:text-sm font-bold transition-all min-h-[40px] cursor-pointer ${
                                        statusFilter !== 'all' || formatFilter !== 'all'
                                            ? 'bg-amber-50 border-amber-300 text-[#b45309] dark:bg-amber-950/30 dark:border-amber-900/50 dark:text-amber-400'
                                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Filter className="size-4" />
                                    <span className="hidden xs:inline sm:inline">Filter</span>
                                    {(statusFilter !== 'all' || formatFilter !== 'all') && (
                                        <span className="size-2 rounded-full bg-rose-500 animate-pulse" />
                                    )}
                                </button>
                                
                                {showFilterDropdown && (
                                    <>
                                        <div className="fixed inset-0 z-45" onClick={() => setShowFilterDropdown(false)} />
                                        <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 z-50 p-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200 text-left">
                                            <div>
                                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1.5 px-1">Status</label>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    {(['all', 'active', 'inactive'] as const).map(s => (
                                                        <button
                                                            key={s}
                                                            onClick={() => setStatusFilter(s)}
                                                            className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border text-center uppercase tracking-wider transition-all cursor-pointer ${
                                                                statusFilter === s
                                                                    ? 'bg-[#ecb613] text-slate-900 border-transparent shadow-sm'
                                                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                                                            }`}
                                                        >
                                                            {s}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3">
                                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1.5 px-1">Delivery Format</label>
                                                <div className="grid grid-cols-3 gap-1.5">
                                                    {(['all', 'online', 'offline'] as const).map(f => (
                                                        <button
                                                            key={f}
                                                            onClick={() => setFormatFilter(f)}
                                                            className={`px-2 py-1.5 text-[10px] font-black rounded-lg border text-center uppercase tracking-wider transition-all cursor-pointer ${
                                                                formatFilter === f
                                                                    ? 'bg-[#ecb613] text-slate-900 border-transparent shadow-sm'
                                                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                                                            }`}
                                                        >
                                                            {f}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            {(statusFilter !== 'all' || formatFilter !== 'all') && (
                                                <button
                                                    onClick={() => {
                                                        setStatusFilter('all');
                                                        setFormatFilter('all');
                                                        setShowFilterDropdown(false);
                                                    }}
                                                    className="w-full text-center py-1.5 text-[11px] font-black text-rose-500 dark:text-rose-455 hover:underline transition-all cursor-pointer border-t border-slate-100 dark:border-slate-800/80 pt-3 block"
                                                >
                                                    Clear All Filters
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    {viewMode === 'calendar' ? (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-12 animate-fadeIn">
                            {/* Calendar Card (Left) */}
                            <div className="col-span-12 lg:col-span-4 space-y-4">
                                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-all">
                                    <div className="flex items-center justify-between mb-4">
                                        <h4 className="font-extrabold text-slate-900 dark:text-white tracking-tight">
                                            {viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                                        </h4>
                                        <div className="flex gap-1">
                                            <button onClick={prevMonth} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"><ChevronLeft className="w-4 h-4 text-slate-600 dark:text-slate-400" /></button>
                                            <button onClick={nextMonth} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"><ChevronRight className="w-4 h-4 text-slate-600 dark:text-slate-400" /></button>
                                        </div>
                                    </div>
                                    
                                    <div className="grid grid-cols-7 gap-1 text-center mb-4">
                                        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => (
                                            <div key={day} className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">{day}</div>
                                        ))}
                                    </div>
                                    
                                    <div className="grid grid-cols-7 gap-1">
                                        {getDaysInMonth(viewDate).map((day, idx) => {
                                            if (!day) return <div key={`empty-${idx}`} className="aspect-square" />;
                                            
                                            const dateStr = formatDate(day);
                                            const isSelected = selectedDate === dateStr;
                                            const hasClasses = hasClassesOnDate(dateStr);
                                            
                                            return (
                                                <div key={dateStr} className="flex flex-col items-center justify-center">
                                                    <button 
                                                        onClick={() => setSelectedDate(dateStr)}
                                                        className={`aspect-square w-full flex items-center justify-center text-xs font-bold rounded-xl transition-all relative ${
                                                            isSelected
                                                            ? 'bg-[#ecb613] text-slate-900 shadow-md shadow-[#ecb613]/25 font-black scale-105'
                                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {day.getDate()}
                                                        {hasClasses && !isSelected && (
                                                            <span className="absolute bottom-1 w-1.5 h-1.5 bg-[#ecb613] rounded-full"></span>
                                                        )}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                
                                <div className="bg-[#ecb613]/10 dark:bg-[#ecb613]/5 p-5 rounded-2xl border border-[#ecb613]/20 relative overflow-hidden group">
                                    <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:scale-110 transition-transform">
                                        <Lightbulb className="w-16 h-16 text-[#ecb613]" />
                                    </div>
                                    <h4 className="font-black text-[#ecb613] mb-3 flex items-center gap-2 tracking-tight">
                                        <Lightbulb className="w-5 h-5" />
                                        Calendar Schedule View
                                    </h4>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 font-medium leading-relaxed">
                                        Select a date on the calendar to view all permanent recurring and temporary sessions scheduled for that day.
                                    </p>
                                </div>
                            </div>

                            {/* Classes List (Right) */}
                            <div className="col-span-12 lg:col-span-8 space-y-4">
                                <div className="flex items-center justify-between px-2">
                                    <h3 className="font-extrabold text-slate-900 dark:text-white text-lg tracking-tight">
                                        Classes on {new Date(selectedDate).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                                    </h3>
                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">
                                        {getFilteredClassesForDate(selectedDate).length} Scheduled
                                    </span>
                                </div>

                                <div className="space-y-4">
                                    {getFilteredClassesForDate(selectedDate).map((room, idx) => {
                                        const statusLower = (room.status || 'active').toLowerCase();
                                        const isInactive = statusLower === 'inactive';
                                        const isArchived = statusLower === 'archived';
                                        const isDisabled = isInactive || isArchived;

                                        const iconColors = [
                                            { bg: 'bg-[#fef3c7]/60 dark:bg-[#ecb613]/20', text: 'text-[#ecb613]', icon: Music },
                                            { bg: 'bg-blue-100/30 dark:bg-blue-900/20', text: 'text-blue-600 dark:text-blue-400', icon: Activity },
                                            { bg: 'bg-orange-100/30 dark:bg-orange-900/20', text: 'text-orange-600 dark:text-orange-400', icon: Mic },
                                            { bg: 'bg-purple-100/30 dark:bg-purple-900/20', text: 'text-purple-600 dark:text-purple-400', icon: Disc }
                                        ];
                                        const styleConfig = iconColors[idx % iconColors.length];
                                        const IconComponent = styleConfig.icon;
                                        const isOngoing = isClassLive(room);
                                        const roomDetailUrl = room.type === 'permanent' 
                                            ? `/teacher-dashboard/classrooms/${room.id}` 
                                            : `/teacher-dashboard/classrooms/${room.classroom_id || room.id}`;

                                        return (
                                            <div 
                                                key={`${room.id}-${idx}`}
                                                onClick={() => router.push(roomDetailUrl)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        router.push(roomDetailUrl);
                                                    }
                                                }}
                                                tabIndex={0}
                                                role="button"
                                                className={`p-4 sm:p-5 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 group cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#ecb613]/50 ${
                                                    isOngoing
                                                        ? 'bg-rose-50/15 dark:bg-rose-950/10 border-rose-200 dark:border-rose-800 shadow-md shadow-rose-500/5'
                                                        : isDisabled
                                                        ? 'bg-slate-50/60 dark:bg-slate-900/20 border-dashed border-slate-300 dark:border-slate-850 opacity-75 hover:opacity-100'
                                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md'
                                                }`}
                                            >
                                                <div className="flex items-center gap-3 sm:gap-4">
                                                    {teacherProfile?.role === 'admin' && (
                                                        <input 
                                                            type="checkbox"
                                                            checked={selectedIds.includes(room.id)}
                                                            onClick={(e) => e.stopPropagation()}
                                                            onChange={(e) => {
                                                                if (e.target.checked) {
                                                                    setSelectedIds(prev => [...prev, room.id]);
                                                                } else {
                                                                    setSelectedIds(prev => prev.filter(id => id !== room.id));
                                                                }
                                                            }}
                                                            className="rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]/50 cursor-pointer size-4 mr-1 sm:mr-2 shrink-0"
                                                        />
                                                    )}
                                                    <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl ${isDisabled ? 'bg-slate-200/50 dark:bg-slate-800 text-slate-400 dark:text-slate-550' : styleConfig.bg} flex items-center justify-center ${isDisabled ? '' : styleConfig.text} shrink-0`}>
                                                        <IconComponent className="size-5 sm:size-6" />
                                                    </div>
                                                    <div>
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <Link 
                                                                href={roomDetailUrl} 
                                                                onClick={(e) => e.stopPropagation()} 
                                                                className="font-bold text-base sm:text-lg text-slate-900 dark:text-white group-hover:text-[#ecb613] transition-colors"
                                                            >
                                                                {room.name}
                                                            </Link>
                                                            {(room as any).isAlternative && (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-300">
                                                                    Alternative Session
                                                                </span>
                                                            )}
                                                            {(room as any).isHoliday && (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400 border border-rose-300">
                                                                    Class Off
                                                                </span>
                                                            )}
                                                            {room.type === 'temporary' ? (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
                                                                    Temp
                                                                </span>
                                                            ) : (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400">
                                                                    Perm
                                                                </span>
                                                            )}
                                                            {isInactive && (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-405">
                                                                    Inactive
                                                                </span>
                                                            )}
                                                            {isArchived && (
                                                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase bg-slate-205 text-slate-700 dark:bg-slate-800 dark:text-slate-400">
                                                                    Archived
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1">
                                                            {getCleanDescription(room.description)}
                                                            {(room as any).teacher?.name && ` • ${(room as any).teacher.name}`}
                                                        </p>
                                                        <div className="flex items-center gap-3 sm:gap-4 mt-1 sm:mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                                                            <span className="flex items-center gap-1"><Users className="size-3.5 text-slate-400" /> {room.student_count}</span>
                                                            <span className="flex items-center gap-1 truncate max-w-[150px] sm:max-w-none">
                                                                <Clock className="size-3.5 text-slate-400" />
                                                                {room.displayTime}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div 
                                                    className="flex items-center gap-2 mt-2 md:mt-0 justify-end w-full md:w-auto shrink-0"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {isOngoing ? (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleEndClassSession(room);
                                                            }}
                                                            disabled={endingSessionId === room.id || startingClassroomId === room.id}
                                                            className="px-4 min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-rose-500 outline-none"
                                                            title="Stop / End Live Class Session"
                                                            aria-label={`End active class session for ${room.name}`}
                                                        >
                                                            {endingSessionId === room.id ? (
                                                                <>
                                                                    <Loader2 className="size-3.5 animate-spin" />
                                                                    <span>Ending...</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Square className="size-3 fill-current" />
                                                                    <span>{confirmEndRoomId === room.id ? 'Confirm End?' : 'End Class'}</span>
                                                                </>
                                                            )}
                                                        </button>
                                                    ) : (room as any).isHoliday ? (
                                                        <span 
                                                            className="px-4 min-h-[44px] text-xs font-bold rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800 flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-not-allowed"
                                                            title={`Class Off declared. Rescheduled to ${(room as any).holidayInfo?.alternative_date || 'later'}.`}
                                                        >
                                                            Class Off
                                                        </span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleStartClassSession(room);
                                                            }}
                                                            disabled={isDisabled || startingClassroomId === room.id || endingSessionId === room.id}
                                                            className={`px-4 min-h-[44px] text-xs font-bold rounded-xl transition-colors shadow-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 outline-none ${
                                                                isDisabled 
                                                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed' 
                                                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                            }`}
                                                            title={isDisabled ? 'Class is inactive' : 'Start Class Session'}
                                                            aria-label={`Start class session for ${room.name}`}
                                                        >
                                                            {startingClassroomId === room.id ? (
                                                                <>
                                                                    <Loader2 className="size-3.5 animate-spin" />
                                                                    <span>Starting...</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Play className="size-3 fill-current" />
                                                                    <span>Start Class</span>
                                                                </>
                                                            )}
                                                        </button>
                                                    )}

                                                    {teacherProfile?.role === 'admin' && (
                                                        isOngoing ? (
                                                            <button
                                                                type="button"
                                                                disabled
                                                                className="min-w-[44px] min-h-[44px] border border-slate-200 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-800/40 text-slate-350 dark:text-slate-600 rounded-xl flex items-center justify-center shrink-0 cursor-not-allowed opacity-30"
                                                                title="Cannot delete an active classroom"
                                                                aria-label={`Cannot delete active classroom ${room.name}`}
                                                            >
                                                                <Trash2 className="size-4" />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleDeleteClassroom(room);
                                                                }}
                                                                disabled={isDeletingId === room.id || startingClassroomId === room.id || endingSessionId === room.id}
                                                                className="min-w-[44px] min-h-[44px] border border-rose-200 dark:border-rose-900/60 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl hover:scale-105 transition-all shadow-xs flex items-center justify-center shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-500 outline-none"
                                                                title="Delete class"
                                                                aria-label={`Delete classroom ${room.name}`}
                                                            >
                                                                <Trash2 className="size-4" />
                                                            </button>
                                                        )
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {getFilteredClassesForDate(selectedDate).length === 0 && (
                                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center flex flex-col items-center justify-center">
                                            <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-4">
                                                <Calendar className="size-8 text-amber-500 animate-bounce" />
                                            </div>
                                            <p className="text-lg font-bold text-slate-900 dark:text-white">No classes scheduled</p>
                                            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                                                There are no classes scheduled for this date. Select another day or schedule a special session.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Stats Overview */}
                            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-5">
                                <div className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
                                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                                        <Users className="size-4.5 sm:size-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-slate-500 dark:text-slate-400 text-[10px] sm:text-xs font-semibold truncate leading-tight">Total Students</p>
                                        <p className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-snug mt-0.5">{displayedClassrooms.reduce((acc, r) => acc + r.student_count, 0)}</p>
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
                                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                                        <Video className="size-4.5 sm:size-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-slate-500 dark:text-slate-400 text-[10px] sm:text-xs font-semibold truncate leading-tight">Online Classes</p>
                                        <p className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-snug mt-0.5">{displayedClassrooms.filter(r => r.description?.includes('[delivery_format:online]')).length}</p>
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
                                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                                        <MapPin className="size-4.5 sm:size-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-slate-500 dark:text-slate-400 text-[10px] sm:text-xs font-semibold truncate leading-tight">Offline Classes</p>
                                        <p className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-snug mt-0.5">{displayedClassrooms.filter(r => !r.description?.includes('[delivery_format:online]')).length}</p>
                                    </div>
                                </div>
                                <div className="bg-[#ecb613] p-3 sm:p-3.5 rounded-xl border border-[#ecb613] shadow-xs flex items-center gap-3 text-slate-900">
                                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-white/30 flex items-center justify-center text-slate-900 shrink-0">
                                        <Clock className="size-4.5 sm:size-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-slate-900/80 text-[10px] sm:text-xs font-semibold truncate leading-tight">Total Classes</p>
                                        <p className="text-base sm:text-xl font-black leading-snug mt-0.5">{displayedClassrooms.length}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Class Management List Table */}
                            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-md mb-10">
                                {/* Mobile view of list */}
                                <div className="block md:hidden p-3 space-y-3">
                                    {displayedClassrooms.map((room, idx) => {
                                        const statusLower = (room.status || 'active').toLowerCase();
                                        const isInactive = statusLower === 'inactive';
                                        const isArchived = statusLower === 'archived';
                                        const isDisabled = isInactive || isArchived;

                                        const iconColors = [
                                            { bg: 'bg-[#fef3c7]/60 dark:bg-[#ecb613]/20', text: 'text-[#ecb613]', icon: Music },
                                            { bg: 'bg-blue-100/30 dark:bg-blue-900/20', text: 'text-blue-600 dark:text-blue-400', icon: Activity },
                                            { bg: 'bg-orange-100/30 dark:bg-orange-900/20', text: 'text-orange-600 dark:text-orange-400', icon: Mic },
                                            { bg: 'bg-purple-100/30 dark:bg-purple-900/20', text: 'text-purple-600 dark:text-purple-400', icon: Disc }
                                        ];
                                        const styleConfig = iconColors[idx % iconColors.length];
                                        const IconComponent = styleConfig.icon;
                                        const isOngoing = isClassLive(room);
                                        const roomDetailUrl = room.type === 'permanent' 
                                            ? `/teacher-dashboard/classrooms/${room.id}` 
                                            : `/teacher-dashboard/classrooms/${room.classroom_id || room.id}`;

                                        return (
                                            <div 
                                                key={room.id} 
                                                onClick={() => router.push(roomDetailUrl)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        router.push(roomDetailUrl);
                                                    }
                                                }}
                                                tabIndex={0}
                                                role="button"
                                                className={`p-3.5 rounded-xl border transition-all flex flex-col gap-3 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#ecb613]/50 ${
                                                    isOngoing
                                                        ? 'bg-rose-50/15 dark:bg-rose-950/10 border-rose-200 dark:border-rose-800 shadow-sm'
                                                        : isDisabled
                                                        ? 'bg-slate-50/60 dark:bg-slate-900/20 border-dashed border-slate-300 dark:border-slate-850 opacity-75 hover:opacity-100'
                                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                        {teacherProfile?.role === 'admin' && (
                                                            <input 
                                                                type="checkbox"
                                                                checked={selectedIds.includes(room.id)}
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => {
                                                                    if (e.target.checked) {
                                                                        setSelectedIds(prev => [...prev, room.id]);
                                                                    } else {
                                                                        setSelectedIds(prev => prev.filter(id => id !== room.id));
                                                                    }
                                                                }}
                                                                className="rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]/50 cursor-pointer size-4 shrink-0"
                                                            />
                                                        )}
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <Link 
                                                                    href={roomDetailUrl} 
                                                                    onClick={(e) => e.stopPropagation()} 
                                                                    className="font-bold text-sm text-slate-900 dark:text-white hover:text-[#ecb613] transition-colors truncate block max-w-[150px] sm:max-w-none"
                                                                >
                                                                    {room.name}
                                                                </Link>
                                                                {isInactive && (
                                                                    <span className="px-1.5 py-0.5 rounded-full text-[7px] font-black uppercase bg-rose-105 text-rose-800 dark:bg-rose-950/20 dark:text-rose-400 tracking-wider shrink-0">
                                                                        Inactive
                                                                    </span>
                                                                )}
                                                                {isArchived && (
                                                                    <span className="px-1.5 py-0.5 rounded-full text-[7px] font-black uppercase bg-slate-205 text-slate-700 dark:bg-slate-800 dark:text-slate-400 tracking-wider shrink-0">
                                                                        Archived
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-col gap-0.5">
                                                                <div className="flex flex-wrap items-center gap-1">
                                                                    {(() => {
                                                                        const regularStudents = (room as any).students || [];
                                                                        const roomKey = room.type === 'permanent' ? room.id : (room.classroom_id || room.id);
                                                                        const isTodayTab = activeView === 'today';
                                                                        const regularIds = new Set(regularStudents.map((s: any) => s.id));
                                                                        const incomingToday = isTodayTab
                                                                            ? (todayIncomingByRoom[roomKey] || []).filter(s => !regularIds.has(s.id))
                                                                            : [];

                                                                        if (regularStudents.length === 0 && incomingToday.length === 0) {
                                                                            return <span className="italic text-slate-400">No students enrolled</span>;
                                                                        }

                                                                        return (
                                                                            <>
                                                                                {regularStudents.map((st: any) => {
                                                                                    const isExcused = isTodayTab && (todayExcusedKeys.includes(`${roomKey}_${st.id}`) || todayExcusedKeys.includes(st.id));
                                                                                    const isRescheduledOut = isTodayTab && todayRescheduledOutIds.includes(st.id);
                                                                                    const isAbsentToday = isExcused || isRescheduledOut;
                                                                                    const tooltip = isExcused
                                                                                        ? `${st.name} — Excused today (click for profile)`
                                                                                        : isRescheduledOut
                                                                                        ? `${st.name} — Rescheduled to another class today (click for profile)`
                                                                                        : `View ${st.name}'s profile`;

                                                                                    return (
                                                                                        <button
                                                                                            key={st.id}
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                setSelectedStudentForPopup({
                                                                                                    id: st.id,
                                                                                                    name: st.name,
                                                                                                    batch_name: room.name
                                                                                                });
                                                                                            }}
                                                                                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all cursor-pointer ${
                                                                                                isAbsentToday
                                                                                                    ? 'opacity-75 hover:opacity-100 line-through decoration-slate-400 bg-slate-100/90 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700'
                                                                                                    : 'bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-800 border-slate-200/80 hover:border-amber-300 dark:bg-slate-800 dark:hover:bg-amber-950/30 dark:text-slate-200 dark:hover:text-[#ecb613] dark:border-slate-700'
                                                                                            }`}
                                                                                            title={tooltip}
                                                                                        >
                                                                                            {st.name}
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                                {incomingToday.map((st: any) => (
                                                                                    <button
                                                                                        key={`in_${st.id}`}
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            setSelectedStudentForPopup({
                                                                                                id: st.id,
                                                                                                name: st.name,
                                                                                                batch_name: room.name
                                                                                            });
                                                                                        }}
                                                                                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 dark:text-indigo-300 dark:border-indigo-800/60 transition-colors cursor-pointer"
                                                                                        title={`${st.name} — Rescheduled / Makeup into this class today (click for profile)`}
                                                                                    >
                                                                                        {st.name}
                                                                                    </button>
                                                                                ))}
                                                                            </>
                                                                        );
                                                                    })()}
                                                                </div>
                                                                <span className="text-[9px] text-slate-400 font-semibold">{room.student_count} Enrolled • {room.schedule || 'No schedule'}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <span className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-wider shrink-0 ${
                                                        room.type === 'temporary'
                                                            ? 'bg-amber-50 dark:bg-amber-955/30 text-amber-600'
                                                            : 'bg-emerald-50 dark:bg-emerald-955/30 text-emerald-600'
                                                    }`}>
                                                        {room.type === 'temporary' ? 'Temp' : 'Perm'}
                                                    </span>
                                                </div>

                                                <div 
                                                    className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/60 pt-2.5 text-[11px]"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <div className="text-[10px] text-slate-400 font-mono">
                                                        ID: {room.id.substring(0, 4).toUpperCase()}
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        {isOngoing ? (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleEndClassSession(room);
                                                                }}
                                                                disabled={endingSessionId === room.id || startingClassroomId === room.id}
                                                                className="px-4 min-h-[44px] h-11 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition-colors text-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-rose-500 outline-none"
                                                                title="Stop / End Live Class Session"
                                                                aria-label={`End active class session for ${room.name}`}
                                                            >
                                                                {endingSessionId === room.id ? (
                                                                    <>
                                                                        <Loader2 className="size-3.5 animate-spin" />
                                                                        <span>Ending...</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Square className="size-3 fill-current" />
                                                                        <span>{confirmEndRoomId === room.id ? 'Confirm End?' : 'End Class'}</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        ) : (
                                                            <button 
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleStartClassSession(room);
                                                                }}
                                                                disabled={isDisabled || startingClassroomId === room.id || endingSessionId === room.id}
                                                                className={`px-4 min-h-[44px] h-11 font-bold rounded-xl transition-colors text-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 outline-none ${
                                                                    isDisabled
                                                                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                                                                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                                }`}
                                                                title={isDisabled ? 'Class is inactive' : 'Start Class Session'}
                                                                aria-label={`Start class session for ${room.name}`}
                                                            >
                                                                {startingClassroomId === room.id ? (
                                                                    <>
                                                                        <Loader2 className="size-3.5 animate-spin" />
                                                                        <span>Starting...</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Play className="size-3 fill-current" />
                                                                        <span>Start Class</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        )}

                                                        {teacherProfile?.role === 'admin' && (
                                                            <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setMobileActionMenuId(mobileActionMenuId === room.id ? null : room.id)}
                                                                    className="min-w-[44px] min-h-[44px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-amber-500 outline-none"
                                                                    title="Classroom options"
                                                                    aria-label={`Classroom options for ${room.name}`}
                                                                >
                                                                    <span className="material-symbols-outlined text-lg">more_vert</span>
                                                                </button>
                                                                {mobileActionMenuId === room.id && (
                                                                    <div 
                                                                        className="absolute right-0 bottom-full mb-1.5 w-48 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 py-1 z-50 animate-in fade-in zoom-in-95 duration-150 text-left"
                                                                    >
                                                                        {isOngoing ? (
                                                                            <button
                                                                                type="button"
                                                                                disabled
                                                                                className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-400 cursor-not-allowed opacity-50"
                                                                                title="Cannot delete an active classroom"
                                                                                aria-label={`Cannot delete active classroom ${room.name}`}
                                                                            >
                                                                                <Trash2 className="size-3.5" />
                                                                                <span>Delete Classroom (Active)</span>
                                                                            </button>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setMobileActionMenuId(null);
                                                                                    handleDeleteClassroom(room);
                                                                                }}
                                                                                disabled={isDeletingId === room.id || startingClassroomId === room.id || endingSessionId === room.id}
                                                                                className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                                                                                aria-label={`Delete classroom ${room.name}`}
                                                                            >
                                                                                <Trash2 className="size-3.5" />
                                                                                <span>Delete Classroom</span>
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {displayedClassrooms.length === 0 && (
                                        <p className="text-center text-slate-400 text-xs py-8">No classrooms found.</p>
                                    )}
                                </div>
                                <div className="overflow-x-auto hidden md:block">
                                    <table className="w-full text-left border-collapse min-w-[980px]">
                                        <thead>
                                            <tr className="bg-slate-100/50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                                                <th className="px-4 py-3 w-10 text-center">
                                                    {teacherProfile?.role === 'admin' && (
                                                        <input 
                                                            type="checkbox"
                                                            checked={displayedClassrooms.length > 0 && selectedIds.length === displayedClassrooms.length}
                                                            onChange={(e) => {
                                                                if (e.target.checked) {
                                                                    setSelectedIds(displayedClassrooms.map(c => c.id));
                                                                } else {
                                                                    setSelectedIds([]);
                                                                }
                                                            }}
                                                            className="rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]/50 cursor-pointer size-4"
                                                        />
                                                    )}
                                                </th>
                                                <th className="px-4 py-3 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider min-w-[240px]">Class Name</th>
                                                <th className="px-4 py-3 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider min-w-[300px]">Students Roster</th>
                                                <th className="px-4 py-3 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">Schedule</th>
                                                <th className="px-4 py-3 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider w-[95px]">Type</th>
                                                <th className="px-4 py-3 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider text-right whitespace-nowrap">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                                            {displayedClassrooms.map((room, idx) => {
                                                const statusLower = (room.status || 'active').toLowerCase();
                                                const isInactive = statusLower === 'inactive';
                                                const isArchived = statusLower === 'archived';
                                                const isDisabled = isInactive || isArchived;

                                                const iconColors = [
                                                    { bg: 'bg-[#fef3c7]/60 dark:bg-[#ecb613]/20', text: 'text-[#ecb613]', icon: Music },
                                                    { bg: 'bg-blue-100/30 dark:bg-blue-900/20', text: 'text-blue-600 dark:text-blue-400', icon: Activity },
                                                    { bg: 'bg-orange-100/30 dark:bg-orange-900/20', text: 'text-orange-600 dark:text-orange-400', icon: Mic },
                                                    { bg: 'bg-purple-100/30 dark:bg-purple-900/20', text: 'text-purple-600 dark:text-purple-400', icon: Disc }
                                                ];
                                                const styleConfig = iconColors[idx % iconColors.length];
                                                const IconComponent = styleConfig.icon;
                                                const isOnline = room.description?.includes('[delivery_format:online]');

                                                const mockTime = room.schedule && room.schedule.includes('•') ? room.schedule.split('•') : [room.schedule || 'Days Not Set', '09:00 AM - 10:30 AM'];
                                                const days = mockTime[0]?.trim() || 'Mon, Wed';
                                                const times = mockTime[1]?.trim() || '10:00 AM - 11:30 AM';
                                                const isOngoing = isClassLive(room);
                                                const roomDetailUrl = room.type === 'permanent' 
                                                    ? `/teacher-dashboard/classrooms/${room.id}` 
                                                    : `/teacher-dashboard/classrooms/${room.classroom_id || room.id}`;

                                                return (
                                                    <tr
                                                        key={`${room.id}-${(room as any).isAlternative ? 'alt' : room.type}`}
                                                        onClick={() => router.push(roomDetailUrl)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' || e.key === ' ') {
                                                                e.preventDefault();
                                                                router.push(roomDetailUrl);
                                                            }
                                                        }}
                                                        tabIndex={0}
                                                        role="button"
                                                        className={`transition-colors group border-b border-slate-100 dark:border-slate-800/50 cursor-pointer focus:outline-none focus:bg-slate-100/50 dark:focus:bg-slate-800/50 ${
                                                            isOngoing
                                                                ? 'bg-rose-50/15 dark:bg-rose-950/10 hover:bg-rose-50/20 dark:hover:bg-rose-955/15'
                                                                : isDisabled
                                                                ? 'bg-slate-50/40 dark:bg-slate-900/20 hover:bg-slate-100/40 dark:hover:bg-slate-800/30 opacity-75 hover:opacity-100'
                                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 even:bg-slate-50/30 dark:even:bg-slate-800/20'
                                                        }`}
                                                    >
                                                        <td className="px-4 py-3 w-10 text-center">
                                                            {teacherProfile?.role === 'admin' && (
                                                                <input 
                                                                    type="checkbox"
                                                                    checked={selectedIds.includes(room.id)}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    onChange={(e) => {
                                                                        if (e.target.checked) {
                                                                            setSelectedIds(prev => [...prev, room.id]);
                                                                        } else {
                                                                            setSelectedIds(prev => prev.filter(id => id !== room.id));
                                                                        }
                                                                    }}
                                                                    className="rounded border-slate-300 text-[#ecb613] focus:ring-[#ecb613]/50 cursor-pointer size-4"
                                                                />
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            <div className="flex items-center gap-3">
                                                                <div className={`w-8 h-8 rounded-lg shrink-0 ${isDisabled ? 'bg-slate-200/50 dark:bg-slate-800 text-slate-400 dark:text-slate-550' : styleConfig.bg} flex items-center justify-center ${isDisabled ? '' : styleConfig.text}`}>
                                                                    <IconComponent className="size-4" />
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                                                                        <Link 
                                                                            href={roomDetailUrl} 
                                                                            onClick={(e) => e.stopPropagation()} 
                                                                            className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-[#ecb613] transition-colors"
                                                                        >
                                                                            {room.name}
                                                                        </Link>
                                                                        {(room as any).isAlternative && (
                                                                            <span
                                                                                title={`Alternative class on behalf of ${(room as any).holidayInfo?.holiday_date || 'Class Off'}`}
                                                                                className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-300 dark:border-amber-700 tracking-wider"
                                                                            >
                                                                                Alt{(room as any).holidayInfo?.holiday_date ? `: ${(room as any).holidayInfo.holiday_date}` : ''}
                                                                            </span>
                                                                        )}
                                                                        {(room as any).isHoliday && (
                                                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400 border border-rose-300 tracking-wider">
                                                                                Class Off
                                                                            </span>
                                                                        )}
                                                                        {room.type === 'temporary' ? (
                                                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400 tracking-wider">
                                                                                Special
                                                                            </span>
                                                                        ) : (
                                                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-purple-50 text-purple-700 dark:bg-purple-950/30 dark:text-purple-300 tracking-wider">
                                                                                Permanent
                                                                            </span>
                                                                        )}
                                                                        {isInactive && (
                                                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-rose-100 text-rose-800 dark:bg-rose-950/20 dark:text-rose-400 tracking-wider">
                                                                                Inactive
                                                                            </span>
                                                                        )}
                                                                        {isArchived && (
                                                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400 tracking-wider">
                                                                                Archived
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {(room as any).teacher?.name && (
                                                                        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                                                            Instructor: {(room as any).teacher.name}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            {(() => {
                                                                const enrolledStudents = (room as any).students || [];
                                                                const roomKey = room.type === 'permanent' ? room.id : (room.classroom_id || room.id);
                                                                const isTodayTab = activeView === 'today';
                                                                const regularIds = new Set(enrolledStudents.map((s: any) => s.id));
                                                                const incomingToday = isTodayTab
                                                                    ? (todayIncomingByRoom[roomKey] || []).filter(s => !regularIds.has(s.id))
                                                                    : [];

                                                                if (enrolledStudents.length === 0 && incomingToday.length === 0) {
                                                                    return (
                                                                        <span className="text-xs font-medium text-slate-400 dark:text-slate-500 italic">
                                                                            No students
                                                                        </span>
                                                                    );
                                                                }

                                                                return (
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        {enrolledStudents.map((st: any) => {
                                                                            const isExcused = isTodayTab && (todayExcusedKeys.includes(`${roomKey}_${st.id}`) || todayExcusedKeys.includes(st.id));
                                                                            const isRescheduledOut = isTodayTab && todayRescheduledOutIds.includes(st.id);
                                                                            const isAbsentToday = isExcused || isRescheduledOut;
                                                                            const tooltip = isExcused
                                                                                ? `${st.name} — Excused today (click for profile)`
                                                                                : isRescheduledOut
                                                                                ? `${st.name} — Rescheduled to another class today (click for profile)`
                                                                                : `View ${st.name}'s profile`;

                                                                            return (
                                                                                <button
                                                                                    key={st.id}
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        setSelectedStudentForPopup({
                                                                                            id: st.id,
                                                                                            name: st.name,
                                                                                            batch_name: room.name
                                                                                        });
                                                                                    }}
                                                                                    className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold border transition-all whitespace-nowrap cursor-pointer ${
                                                                                        isAbsentToday
                                                                                            ? 'opacity-75 hover:opacity-100 line-through decoration-slate-400 bg-slate-100/90 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700'
                                                                                            : 'bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-800 border-slate-200/80 hover:border-amber-300 dark:bg-slate-800 dark:hover:bg-amber-950/30 dark:text-slate-200 dark:hover:text-[#ecb613] dark:border-slate-700'
                                                                                    }`}
                                                                                    title={tooltip}
                                                                                >
                                                                                    {st.name}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                        {incomingToday.map((st: any) => (
                                                                            <button
                                                                                key={`in_${st.id}`}
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setSelectedStudentForPopup({
                                                                                        id: st.id,
                                                                                        name: st.name,
                                                                                        batch_name: room.name
                                                                                    });
                                                                                }}
                                                                                className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 dark:text-indigo-300 dark:border-indigo-800/60 transition-colors whitespace-nowrap cursor-pointer"
                                                                                title={`${st.name} — Rescheduled / Makeup into this class today (click for profile)`}
                                                                            >
                                                                                {st.name}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {activeView === 'today' ? (
                                                                <div className="flex flex-col text-left">
                                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                                        {room.start_time ? formatTime12hr(room.start_time.slice(0, 5)) : ''} - {room.end_time ? formatTime12hr(room.end_time.slice(0, 5)) : ''}
                                                                    </span>
                                                                    <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                                                        Today {room.start_time && room.end_time ? `• ${calculateDuration(room.start_time, room.end_time)}` : ''}
                                                                    </span>
                                                                </div>
                                                            ) : room.type === 'temporary' ? (
                                                                <div className="flex flex-col text-left">
                                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                                        {room.start_time ? formatTime12hr(room.start_time.slice(0, 5)) : ''} - {room.end_time ? formatTime12hr(room.end_time.slice(0, 5)) : ''}
                                                                    </span>
                                                                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                                                        {(() => {
                                                                            const parsed = parseClassDate(room.class_date);
                                                                            return parsed ? parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Invalid Date';
                                                                        })()}
                                                                    </span>
                                                                </div>
                                                            ) : (
                                                                <div className="flex flex-col gap-0.5 text-left">
                                                                    {rawSchedules.filter(s => s.classroom_id === room.id).sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time)).map((sched, sIdx) => {
                                                                        const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][sched.day_of_week];
                                                                        const start = formatTime12hr(sched.start_time.slice(0, 5));
                                                                        const end = formatTime12hr(sched.end_time.slice(0, 5));
                                                                        return (
                                                                            <div key={sIdx} className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                                                                <span className="text-[10px] font-black uppercase text-amber-700 dark:text-[#ecb613] mr-1.5">{dayName}</span>
                                                                                <span>{start} - {end}</span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                    {rawSchedules.filter(s => s.classroom_id === room.id).length === 0 && (
                                                                        <span className="text-slate-400 dark:text-slate-600 text-xs font-medium">No schedule</span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {isOnline ? (
                                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/70 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800/40">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                                                                    Online
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800/40">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                    Offline
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                {isOngoing ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleEndClassSession(room);
                                                                        }}
                                                                        disabled={endingSessionId === room.id || startingClassroomId === room.id}
                                                                        className="px-3 h-8 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition-colors shadow-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                                                        title="Stop / End Live Class Session"
                                                                    >
                                                                        {endingSessionId === room.id ? (
                                                                            <>
                                                                                <Loader2 className="size-3.5 animate-spin" />
                                                                                <span>Ending...</span>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <Square className="size-3 fill-current" />
                                                                                <span>{confirmEndRoomId === room.id ? 'Confirm End?' : 'End Class'}</span>
                                                                            </>
                                                                        )}
                                                                    </button>
                                                                ) : (
                                                                    <button 
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleStartClassSession(room);
                                                                        }}
                                                                        disabled={isDisabled || startingClassroomId === room.id || endingSessionId === room.id}
                                                                        className={`px-3 h-8 text-xs font-bold rounded-lg transition-colors shadow-xs flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
                                                                            isDisabled
                                                                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                                                                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                                        }`}
                                                                        title={isDisabled ? 'Class is inactive' : 'Start Class Session'}
                                                                    >
                                                                        {startingClassroomId === room.id ? (
                                                                            <>
                                                                                <Loader2 className="size-3.5 animate-spin" />
                                                                                <span>Starting...</span>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <Play className="size-3 fill-current" />
                                                                                <span>Start Class</span>
                                                                            </>
                                                                        )}
                                                                    </button>
                                                                )}

                                                                {teacherProfile?.role === 'admin' && (
                                                                    isOngoing ? (
                                                                        <button
                                                                            type="button"
                                                                            disabled
                                                                            className="w-8 h-8 border border-slate-200 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-800/40 text-slate-350 dark:text-slate-600 rounded-lg flex items-center justify-center shrink-0 cursor-not-allowed opacity-30"
                                                                            title="Cannot delete an active classroom"
                                                                        >
                                                                            <Trash2 className="size-3.5" />
                                                                        </button>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleDeleteClassroom(room);
                                                                            }}
                                                                            disabled={isDeletingId === room.id || startingClassroomId === room.id || endingSessionId === room.id}
                                                                            className="w-9 h-9 border border-rose-200 dark:border-rose-900/60 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg hover:scale-105 transition-all shadow-xs flex items-center justify-center shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                                                            title="Delete class"
                                                                        >
                                                                            <Trash2 className="size-4" />
                                                                        </button>
                                                                    )
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {displayedClassrooms.length === 0 && (
                                                <tr>
                                                    <td colSpan={6} className="px-6 py-12 text-center">
                                                        {activeView === 'today' ? (
                                                            <div className="flex flex-col items-center justify-center py-6">
                                                                <div className="w-16 h-16 rounded-full bg-amber-50 dark:bg-amber-950/20 flex items-center justify-center text-[#ecb613] mb-3">
                                                                    <Calendar className="size-8 animate-pulse" />
                                                                </div>
                                                                <p className="text-base font-extrabold text-slate-900 dark:text-white">No class today</p>
                                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Enjoy your day or configure a temporary session!</p>
                                                            </div>
                                                        ) : (
                                                            <p className="text-slate-500 py-6">No classes found. Click "Configure New Class" to get started.</p>
                                                        )}
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-800/30 px-6 py-4 flex items-center justify-between border-t border-slate-200 dark:border-slate-800">
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Showing {displayedClassrooms.length} classes</p>
                                    <div className="flex gap-2">
                                        <button className="p-2 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-white dark:hover:bg-slate-700 disabled:opacity-50 transition-colors text-slate-500" disabled>
                                            <ChevronLeft className="size-4" />
                                        </button>
                                        <button className="p-2 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-white dark:hover:bg-slate-700 transition-colors text-slate-500">
                                            <ChevronRight className="size-4" />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Recent Activity / Classroom Insights Section */}
                            <div className="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-8 mb-12">
                                <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
                                    <div className="flex items-center justify-between mb-6">
                                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">Weekly Class Utilization</h3>
                                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400 px-3 py-1 bg-amber-50 dark:bg-amber-900/20 rounded-full">Report</span>
                                    </div>
                                    <div className="h-64 flex items-end justify-between gap-4 px-2">
                                        {weeklyUtilization.map((dayData, idx) => (
                                            <div key={idx} className="flex-1 flex flex-col items-center gap-2" title={`${dayData.count} classes scheduled`}>
                                                <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-t-lg relative h-48 overflow-hidden group">
                                                    <div 
                                                        className="absolute bottom-0 w-full bg-[#ecb613] rounded-t-lg group-hover:opacity-80 transition-all duration-300"
                                                        style={{ height: `${dayData.percentage}%` }}
                                                    ></div>
                                                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                                        <span className="bg-slate-900/90 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow">
                                                            {dayData.count}
                                                        </span>
                                                    </div>
                                                </div>
                                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{dayData.label}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div className="bg-[#f8f8f6] dark:bg-slate-800/50 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
                                    <div>
                                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-6">Instructor To-Do</h3>
                                        <div className="space-y-4 max-h-[300px] overflow-y-auto pr-1">
                                            {todos.map(todo => (
                                                <div key={todo.id} className="w-full flex">
                                                    {editingTodoId === todo.id ? (
                                                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-[#ecb613] space-y-2 w-full" onClick={e => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editingTodoTitle}
                                                                onChange={e => setEditingTodoTitle(e.target.value)}
                                                                className="w-full bg-transparent border-0 focus:ring-0 text-sm font-bold text-slate-900 dark:text-white p-0 focus:outline-none"
                                                                autoFocus
                                                            />
                                                            <div className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2">
                                                                <div className="flex items-center gap-1 w-2/3">
                                                                    <span className="text-[10px] text-slate-400 font-semibold whitespace-nowrap">Due:</span>
                                                                    <input
                                                                        type="date"
                                                                        value={editingTodoDate}
                                                                        onChange={e => setEditingTodoDate(e.target.value)}
                                                                        className="bg-transparent border-0 focus:ring-0 text-xs text-slate-500 font-medium p-0 focus:outline-none cursor-pointer"
                                                                    />
                                                                </div>
                                                                <div className="flex gap-1.5">
                                                                    <button 
                                                                        onClick={() => setEditingTodoId(null)}
                                                                        className="px-2 py-1 text-[10px] font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-350 transition-colors"
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                    <button 
                                                                        onClick={() => {
                                                                            if (!editingTodoTitle.trim()) return;
                                                                            const updated = todos.map(t => 
                                                                                t.id === todo.id 
                                                                                    ? { 
                                                                                        ...t, 
                                                                                        title: editingTodoTitle.trim(), 
                                                                                        date: editingTodoDate, 
                                                                                        dueText: formatDueDate(editingTodoDate) 
                                                                                      } 
                                                                                    : t
                                                                            );
                                                                            saveTodos(updated);
                                                                            setEditingTodoId(null);
                                                                        }}
                                                                        className="px-2 py-1 bg-[#ecb613] text-slate-900 rounded-md text-[10px] font-bold shadow hover:bg-[#ecb613]/90 transition-colors"
                                                                    >
                                                                        Save
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div 
                                                            onClick={() => handleToggleTodo(todo.id)}
                                                            className={`flex items-start gap-3 p-3 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 cursor-pointer hover:border-[#ecb613] transition-all group w-full ${todo.completed ? 'opacity-60' : ''}`}
                                                        >
                                                            <div className="mt-1">
                                                                <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${todo.completed ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-[#fef3c7] dark:border-[#ecb613]/50'}`}>
                                                                    {todo.completed && <Check className="size-3 stroke-[4]" />}
                                                                </div>
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <p className={`text-sm font-bold text-slate-900 dark:text-white truncate ${todo.completed ? 'line-through text-slate-400 dark:text-slate-500' : ''}`}>{todo.title}</p>
                                                                <p className="text-xs text-slate-500 font-medium mt-0.5">{todo.dueText}</p>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100">
                                                                <button 
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setEditingTodoId(todo.id);
                                                                        setEditingTodoTitle(todo.title);
                                                                        setEditingTodoDate(todo.date || new Date().toISOString().split('T')[0]);
                                                                    }}
                                                                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-all text-slate-450 hover:text-[#ecb613]"
                                                                >
                                                                    <Edit className="size-3.5" />
                                                                </button>
                                                                <button 
                                                                    onClick={(e) => handleDeleteTodo(todo.id, e)}
                                                                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-all text-slate-400 hover:text-rose-500"
                                                                >
                                                                    <Trash2 className="size-3.5" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                            {todos.length === 0 && (
                                                <p className="text-center text-xs text-slate-400 dark:text-slate-500 py-6">No tasks. Great job!</p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-4">
                                        {showAddTodo ? (
                                            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-[#ecb613] space-y-2">
                                                <input
                                                    type="text"
                                                    placeholder="Task title..."
                                                    value={newTodoTitle}
                                                    onChange={e => setNewTodoTitle(e.target.value)}
                                                    className="w-full bg-transparent border-0 focus:ring-0 text-sm font-bold text-slate-900 dark:text-white p-0 focus:outline-none"
                                                    autoFocus
                                                />
                                                <div className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2">
                                                    <div className="flex items-center gap-1 w-2/3">
                                                        <span className="text-[10px] text-slate-400 font-semibold whitespace-nowrap">Due:</span>
                                                        <input
                                                            type="date"
                                                            value={newTodoDate}
                                                            onChange={e => setNewTodoDate(e.target.value)}
                                                            className="bg-transparent border-0 focus:ring-0 text-xs text-slate-500 font-medium p-0 focus:outline-none cursor-pointer"
                                                        />
                                                    </div>
                                                    <div className="flex gap-1.5">
                                                        <button 
                                                            onClick={() => {
                                                                setShowAddTodo(false);
                                                                setNewTodoTitle('');
                                                            }}
                                                            className="px-2 py-1 text-[10px] font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-350 transition-colors"
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button 
                                                            onClick={() => {
                                                                if (!newTodoTitle.trim()) return;
                                                                const newTodo: TodoItem = {
                                                                    id: Date.now().toString(),
                                                                    title: newTodoTitle.trim(),
                                                                    date: newTodoDate,
                                                                    dueText: formatDueDate(newTodoDate),
                                                                    completed: false
                                                                };
                                                                saveTodos([...todos, newTodo]);
                                                                setShowAddTodo(false);
                                                                setNewTodoTitle('');
                                                                setNewTodoDate(new Date().toISOString().split('T')[0]);
                                                            }}
                                                            className="px-2 py-1 bg-[#ecb613] text-slate-900 rounded-md text-[10px] font-bold shadow hover:bg-[#ecb613]/90 transition-colors"
                                                        >
                                                            Save
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <div 
                                                className="flex items-start gap-3 p-3 bg-white/50 dark:bg-slate-900/50 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#ecb613] transition-colors cursor-pointer group" 
                                                onClick={() => setShowAddTodo(true)}
                                            >
                                                <button className="w-full flex items-center justify-center gap-2 py-1 text-slate-500 group-hover:text-[#ecb613] text-xs font-bold transition-colors">
                                                    <Plus className="size-4" />
                                                    Add Quick Task
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                </div>
                        </>
                    )}
                    </div>
                </div>
                {/* Floating bulk actions bar */}
                {selectedIds.length > 0 && teacherProfile?.role === 'admin' && (
                    <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-[250] bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-2xl px-6 py-4 rounded-full flex items-center gap-6 animate-in fade-in slide-in-from-bottom-6 duration-300 backdrop-blur-md">
                        <span className="text-sm font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            <span className="text-[#ecb613] font-black mr-1">{selectedIds.length}</span> classes selected
                        </span>
                        <div className="h-5 w-px bg-slate-200 dark:bg-slate-700"></div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={handleDeleteMultiple}
                                disabled={isDeletingMultiple}
                                className="px-4 py-2 bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-bold rounded-full transition-all flex items-center gap-1.5 shadow-sm active:scale-95"
                            >
                                {isDeletingMultiple ? (
                                    <Loader2 className="size-3 animate-spin" />
                                ) : (
                                    <Trash2 className="size-3.5" />
                                )}
                                Delete Selected
                            </button>
                            <button
                                onClick={() => setSelectedIds([])}
                                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold rounded-full transition-all active:scale-95"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
                {/* Global floating toast notification */}
                {toast && (
                    <div className="fixed bottom-6 right-6 z-[300] bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 border border-slate-800 dark:border-slate-100 animate-in fade-in slide-in-from-bottom-4 duration-300 max-w-sm select-text">
                        {toast.type === 'success' ? (
                            <Check className="w-5 h-5 text-emerald-500 shrink-0" />
                        ) : (
                            <Info className="w-5 h-5 text-red-500 shrink-0" />
                        )}
                        <p className="text-xs font-bold leading-relaxed">{toast.message}</p>
                    </div>
                )}
            {/* ─── Recycle Bin Modal ──────────────────────────────────────────────── */}
            {showRecycleBin && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[#ecb613] text-2xl">delete_sweep</span>
                                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Classrooms Recycle Bin</h3>
                            </div>
                            <div className="flex items-center gap-2">
                                {recycleBin.length > 0 && (
                                    <button
                                        onClick={handleClearRecycleBin}
                                        className="px-3 py-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/20 dark:text-rose-450 dark:hover:bg-rose-900/30 rounded-lg text-xs font-bold transition-colors flex items-center gap-1"
                                    >
                                        <span className="material-symbols-outlined text-sm">delete_forever</span>
                                        Empty Bin
                                    </button>
                                )}
                                <button
                                    onClick={() => setShowRecycleBin(false)}
                                    className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-650 transition-colors"
                                >
                                    <span className="material-symbols-outlined">close</span>
                                </button>
                            </div>
                        </div>
                        <div className="p-6 max-h-[400px] overflow-y-auto space-y-3">
                            {recycleBin.length === 0 ? (
                                <div key="empty-recycle-bin" className="text-center py-12 text-slate-400">
                                    <span className="material-symbols-outlined text-5xl mb-2 text-slate-300 dark:text-slate-700">delete_outline</span>
                                    <p className="text-sm font-semibold">Your recycle bin is empty.</p>
                                    <p className="text-xs text-slate-400 mt-1">Deleted classrooms will show up here to be restored if needed.</p>
                                </div>
                            ) : (
                                <div key="populated-recycle-bin" className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {recycleBin.map((item, idx) => (
                                        <div key={`${item.id}-${idx}`} className="py-3 flex items-center justify-between gap-4">
                                            <div className="min-w-0">
                                                <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                                                <p className="text-xs text-slate-450 mt-0.5">
                                                    Type: <span className="capitalize font-semibold text-slate-650 dark:text-slate-350">{item.type}</span> • Deleted: {new Date(item.deletedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => handleRestoreClassroom(item)}
                                                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
                                                    title="Restore Classroom"
                                                >
                                                    <span className="material-symbols-outlined text-sm">settings_backup_restore</span>
                                                    Restore
                                                </button>
                                                <button
                                                    onClick={() => handlePermanentDeleteClassroom(item.id)}
                                                    className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-lg transition-all"
                                                    title="Delete Permanently"
                                                >
                                                    <span className="material-symbols-outlined text-lg">delete</span>
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 flex justify-end border-t border-slate-100 dark:border-slate-800">
                            <button
                                onClick={() => setShowRecycleBin(false)}
                                className="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
            <StudentProfilePopupModal
                isOpen={Boolean(selectedStudentForPopup)}
                onClose={() => setSelectedStudentForPopup(null)}
                student={selectedStudentForPopup}
            />
            </main>
        </div>
    );
}
