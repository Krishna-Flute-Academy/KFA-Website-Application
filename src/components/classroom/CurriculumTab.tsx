'use client';

import React, { useMemo, useState } from 'react';
import {
    Sparkles, Plus, BookOpen, Search, X,
    ChevronDown, ChevronUp, Trash2, Loader2, Film, Music,
    FileText, Lock, Unlock, CheckCircle, Users, Eye
} from 'lucide-react';
import { getCurriculumMediaInfo } from '../../lib/curriculum-media';

interface CurriculumTabProps {
    curriculumTab: 'classwide' | 'individual';
    setCurriculumTab: (tab: 'classwide' | 'individual') => void;
    activeAttendanceRoster: any[];
    selectedStudentForCurriculum: any;
    setSelectedStudentForCurriculum: (student: any) => void;
    allocatedInventoryItems: any[];
    hasAssignedCurriculum?: boolean;
    hasAnyVisibleModule: boolean;
    curriculumSearchQuery: string;
    setCurriculumSearchQuery: (query: string) => void;
    handleExpandAllCurriculum: () => void;
    handleCollapseAllCurriculum: () => void;
    visibleCurriculum: any[];
    expandedHeadlines: Record<string, boolean>;
    setExpandedHeadlines: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
    expandedModules: Record<string, boolean>;
    setExpandedModules: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
    expandedChapters: Record<string, boolean>;
    setExpandedChapters: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
    handleDeallocateItem: (type: 'level' | 'chapter' | 'topic', item: any) => Promise<void>;
    deletingAssignmentId: string | null;
    isUpdatingProgress: string | null;
    getLessonPacingStatus: (lessonId: string) => {
        cardBorder: string;
        textStyle: string;
        badgeStyle: string;
        isLocked: boolean;
        isUnlocked: boolean;
        isCompleted: boolean;
        statusLabel: string;
    };
    setSelectedTopic: (lesson: any) => void;
    openAllocationDrawer: (type: 'level' | 'chapter' | 'topic', item: any) => void;
    livePreviewData: any;
    selectedStudentPermissions: any;
    syllabusLessons: any[];
    setIsInventoryDrawerOpen: (open: boolean) => void;
    handleUpdatePacingState: (
        targetType: 'level' | 'chapter' | 'topic',
        targetId: string,
        newStatus: 'locked' | 'unlocked' | 'completed',
        forcedScope?: 'classwide' | 'individual',
        specificStudentIds?: string[]
    ) => Promise<void>;
    handleToggleStudentLessonLock?: (
        studentId: string,
        lessonId: string,
        newStatus: 'locked' | 'unlocked' | 'completed'
    ) => Promise<void>;
    studentProgress?: any[];
    getClassSummary: (itemType: 'level' | 'chapter' | 'topic', itemId: string) => string;
    getStudentStatuses: (itemType: 'level' | 'chapter' | 'topic', itemId: string) => any[];
    getIsLocked: (itemType: 'level' | 'chapter' | 'topic', itemId: string) => boolean;
    openUnlockModal?: (targetType: 'level' | 'chapter' | 'topic', targetItem: any) => void;
    classroomType?: 'permanent' | 'temporary' | string;
    relevantStudentsCount?: number;
    cohortMetrics?: {
        studentCount: number;
        activeTopicsCount: number;
        completedCount: number;
        inProgressCount: number;
        spotlightCount: number;
    };
    getTopicSpotlights?: (lessonId: string) => {
        count: number;
        studentNames: string[];
        hasSpotlight: boolean;
    };
}

export default function CurriculumTab({
    activeAttendanceRoster,
    hasAssignedCurriculum,
    curriculumSearchQuery,
    setCurriculumSearchQuery,
    handleExpandAllCurriculum,
    handleCollapseAllCurriculum,
    visibleCurriculum,
    expandedHeadlines,
    setExpandedHeadlines,
    expandedModules,
    setExpandedModules,
    expandedChapters,
    setExpandedChapters,
    handleDeallocateItem,
    deletingAssignmentId,
    isUpdatingProgress,
    setSelectedTopic,
    setIsInventoryDrawerOpen,
    handleUpdatePacingState,
    handleToggleStudentLessonLock,
    studentProgress = [],
}: CurriculumTabProps) {
    // Simple student filter ('all' or a specific student_id)
    const [selectedStudentFilterId, setSelectedStudentFilterId] = useState<string>('all');
    // Inline 2-click confirm for removing an item (never uses blocked window.confirm)
    const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);

    // Deduplicated roster list for clean student pills
    const rosterStudents = useMemo(() => {
        const map = new Map<string, any>();
        (activeAttendanceRoster || []).forEach(s => {
            const sid = s.student_id || s.id;
            if (sid && !map.has(sid)) {
                map.set(sid, {
                    student_id: sid,
                    name: s.name || 'Student',
                    profile_pic_url: s.profile_pic_url || null
                });
            }
        });
        return Array.from(map.values());
    }, [activeAttendanceRoster]);

    const visibleStudents = useMemo(() => {
        if (selectedStudentFilterId === 'all') return rosterStudents;
        const match = rosterStudents.filter(s => s.student_id === selectedStudentFilterId);
        return match.length > 0 ? match : rosterStudents;
    }, [rosterStudents, selectedStudentFilterId]);

    const visibleStudentIds = useMemo(
        () => visibleStudents.map(s => s.student_id),
        [visibleStudents]
    );

    // Fast O(1) lookup for student lesson status: key = `${student_id}_${lesson_id}`
    const progressMap = useMemo(() => {
        const map = new Map<string, 'locked' | 'unlocked' | 'completed'>();
        (studentProgress || []).forEach(p => {
            if (p?.student_id && p?.lesson_id && p?.status) {
                const st = String(p.status).toLowerCase();
                if (st === 'unlocked' || st === 'completed' || st === 'locked') {
                    map.set(`${p.student_id}_${p.lesson_id}`, st as 'locked' | 'unlocked' | 'completed');
                }
            }
        });
        return map;
    }, [studentProgress]);

    const getStudentLessonStatus = (studentId: string, lessonId: string): 'locked' | 'unlocked' | 'completed' => {
        return progressMap.get(`${studentId}_${lessonId}`) || 'locked';
    };

    const handleConfirmRemove = async (type: 'level' | 'chapter' | 'topic', item: any) => {
        const key = `${type}_${item.id}`;
        if (confirmRemoveKey !== key) {
            setConfirmRemoveKey(key);
            return;
        }
        setConfirmRemoveKey(null);
        await handleDeallocateItem(type, item);
    };

    const handleBulkAction = async (
        targetType: 'level' | 'chapter' | 'topic',
        targetId: string,
        action: 'unlocked' | 'locked'
    ) => {
        if (visibleStudentIds.length === 0) return;
        await handleUpdatePacingState(targetType, targetId, action, 'classwide', visibleStudentIds);
    };

    const handlePillClick = async (studentId: string, lessonId: string) => {
        const current = getStudentLessonStatus(studentId, lessonId);
        const next: 'locked' | 'unlocked' = current === 'locked' ? 'unlocked' : 'locked';
        if (handleToggleStudentLessonLock) {
            await handleToggleStudentLessonLock(studentId, lessonId, next);
        } else {
            await handleUpdatePacingState('topic', lessonId, next, 'classwide', [studentId]);
        }
    };

    const isEmpty = hasAssignedCurriculum !== undefined
        ? !hasAssignedCurriculum
        : (visibleCurriculum.length === 0 && !curriculumSearchQuery.trim());

    return (
        <div className="max-w-7xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-300 text-left space-y-5">
            {/* Header Card */}
            <section className="relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-amber-500/10 border border-amber-500/20 rounded-full text-[10px] text-amber-600 dark:text-amber-400 font-extrabold tracking-widest uppercase">
                            <Sparkles className="size-3 text-amber-500" />
                            <span>Classroom Curriculum</span>
                        </div>
                        <h1 className="text-xl md:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                            Materials &amp; <span className="text-[#ecb613]">Student Access</span>
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium max-w-2xl">
                            Add materials from Inventory (locked by default for everyone). Click any student&apos;s name below a topic to unlock or lock it for them — students only see items unlocked for them.
                        </p>
                    </div>
                    <button
                        onClick={() => setIsInventoryDrawerOpen(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-black text-xs tracking-wider uppercase transition-all shadow-sm hover:-translate-y-0.5 active:translate-y-0 shrink-0 cursor-pointer"
                        type="button"
                    >
                        <Plus className="size-4 stroke-[3]" />
                        <span>Add from Inventory</span>
                    </button>
                </div>

                {/* Simple Student Filter Bar */}
                {rosterStudents.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 overflow-x-auto pb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 mr-1">
                            Focus Student:
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedStudentFilterId('all')}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 border cursor-pointer ${
                                selectedStudentFilterId === 'all'
                                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            All Students ({rosterStudents.length})
                        </button>
                        {rosterStudents.map(s => {
                            const isSelected = selectedStudentFilterId === s.student_id;
                            return (
                                <button
                                    key={s.student_id}
                                    type="button"
                                    onClick={() => setSelectedStudentFilterId(s.student_id)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 border cursor-pointer ${
                                        isSelected
                                            ? 'bg-[#ecb613]/15 border-[#ecb613] text-amber-800 dark:text-[#ecb613] shadow-xs'
                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                                    }`}
                                >
                                    <span className="size-4 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center text-[9px] font-black overflow-hidden shrink-0">
                                        {s.profile_pic_url ? (
                                            <img src={s.profile_pic_url} alt={s.name} className="w-full h-full object-cover" />
                                        ) : (
                                            s.name.charAt(0).toUpperCase()
                                        )}
                                    </span>
                                    <span>{s.name}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Gentle notice if no students enrolled yet (never blocks adding/viewing curriculum!) */}
            {rosterStudents.length === 0 && !isEmpty && (
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/40 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <Users className="size-4 shrink-0" />
                    <span>No students are enrolled in this classroom yet. Materials added here are saved and will remain locked until you unlock them per student.</span>
                </div>
            )}

            {/* Empty State */}
            {isEmpty ? (
                <div className="p-12 md:p-16 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl flex flex-col items-center justify-center">
                    <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 mb-4">
                        <BookOpen className="size-8" />
                    </div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">No Curriculum Added Yet</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md leading-relaxed">
                        Pick modules, chapters, or topics from your Inventory Library to add them to this classroom. Everything added starts locked for students until you unlock it.
                    </p>
                    <button
                        type="button"
                        onClick={() => setIsInventoryDrawerOpen(true)}
                        className="mt-5 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider shadow-sm transition-all cursor-pointer"
                    >
                        <Plus className="size-4 stroke-[3]" />
                        <span>Add from Inventory</span>
                    </button>
                </div>
            ) : (
                <>
                    {/* Search & Expand/Collapse Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xs">
                        <div className="relative flex-1 max-w-md">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Search modules, chapters, or topics..."
                                value={curriculumSearchQuery}
                                onChange={(e) => setCurriculumSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-8 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#ecb613] font-semibold"
                            />
                            {curriculumSearchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setCurriculumSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-600 cursor-pointer"
                                    aria-label="Clear search"
                                >
                                    <X className="size-3.5" />
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleExpandAllCurriculum}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                                <ChevronDown className="size-3.5 text-[#ecb613]" />
                                <span>Expand All</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleCollapseAllCurriculum}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                                <ChevronUp className="size-3.5 text-[#ecb613]" />
                                <span>Collapse All</span>
                            </button>
                        </div>
                    </div>

                    {/* Search Empty State */}
                    {visibleCurriculum.length === 0 ? (
                        <div className="p-10 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                No curriculum found matching &ldquo;{curriculumSearchQuery}&rdquo;
                            </p>
                            <button
                                type="button"
                                onClick={() => setCurriculumSearchQuery('')}
                                className="mt-3 px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-amber-500 hover:text-slate-950 cursor-pointer"
                            >
                                Clear Search
                            </button>
                        </div>
                    ) : (
                        /* Curriculum Tree */
                        <div className="space-y-5">
                            {visibleCurriculum.map((group: any) => {
                                const isGroupOpen = expandedHeadlines[group.categoryName] !== false;

                                return (
                                    <div key={group.categoryName} className="space-y-3">
                                        {/* Category Header */}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedHeadlines(prev => ({
                                                    ...prev,
                                                    [group.categoryName]: !isGroupOpen
                                                }))
                                            }
                                            className="w-full flex items-center justify-between px-2 py-1 text-left cursor-pointer group"
                                        >
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-black uppercase tracking-widest text-amber-600 dark:text-[#ecb613]">
                                                    {group.categoryName}
                                                </span>
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                                    {group.modules.length} {group.modules.length === 1 ? 'Module' : 'Modules'}
                                                </span>
                                            </div>
                                            {isGroupOpen ? (
                                                <ChevronUp className="size-4 text-slate-400 group-hover:text-slate-700" />
                                            ) : (
                                                <ChevronDown className="size-4 text-slate-400 group-hover:text-slate-700" />
                                            )}
                                        </button>

                                        {isGroupOpen && (
                                            <div className="space-y-3">
                                                {group.modules.map((mod: any) => {
                                                    const isModOpen = !!expandedModules[mod.id];
                                                    const modLessons = (mod.chapters || []).flatMap((c: any) => c.lessons || []);
                                                    const isModBusy = isUpdatingProgress === mod.id;
                                                    const isModDeleting = deletingAssignmentId === mod.id;
                                                    const modRemoveKey = `level_${mod.id}`;

                                                    // Count unlocked/completed lesson-student pairs for visible students
                                                    let modUnlockedCount = 0;
                                                    const modTotalPairs = modLessons.length * visibleStudents.length;
                                                    modLessons.forEach((l: any) => {
                                                        visibleStudents.forEach(s => {
                                                            if (getStudentLessonStatus(s.student_id, l.id) !== 'locked') {
                                                                modUnlockedCount++;
                                                            }
                                                        });
                                                    });

                                                    return (
                                                        <div
                                                            key={mod.id}
                                                            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden"
                                                        >
                                                            {/* Module Header */}
                                                            <div
                                                                onClick={() =>
                                                                    setExpandedModules(prev => ({
                                                                        ...prev,
                                                                        [mod.id]: !isModOpen
                                                                    }))
                                                                }
                                                                className="px-4 py-3.5 bg-slate-50/70 dark:bg-slate-900/80 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
                                                            >
                                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                                    <div className="size-8 rounded-xl bg-amber-500/15 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-[#ecb613] shrink-0">
                                                                        <BookOpen className="size-4" />
                                                                    </div>
                                                                    <div className="min-w-0">
                                                                        <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                                                                            {mod.title}
                                                                        </h3>
                                                                        <div className="flex items-center gap-2 mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                                                            <span>{(mod.chapters || []).length} chapters</span>
                                                                            <span>·</span>
                                                                            <span>{modLessons.length} topics</span>
                                                                            {visibleStudents.length > 0 && modLessons.length > 0 && (
                                                                                <>
                                                                                    <span>·</span>
                                                                                    <span className={modUnlockedCount > 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400'}>
                                                                                        {modUnlockedCount}/{modTotalPairs} unlocked
                                                                                    </span>
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>

                                                                {/* Module Bulk Controls */}
                                                                <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                                                                    {visibleStudents.length > 0 && modLessons.length > 0 && (
                                                                        <>
                                                                            <button
                                                                                type="button"
                                                                                disabled={isModBusy}
                                                                                onClick={() => handleBulkAction('level', mod.id, 'unlocked')}
                                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                                title="Unlock all topics in this module"
                                                                            >
                                                                                {isModBusy ? <Loader2 className="size-3 animate-spin" /> : <Unlock className="size-3" />}
                                                                                <span>Unlock All</span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                disabled={isModBusy}
                                                                                onClick={() => handleBulkAction('level', mod.id, 'locked')}
                                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                                title="Lock all topics in this module"
                                                                            >
                                                                                <Lock className="size-3" />
                                                                                <span>Lock All</span>
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        disabled={isModDeleting}
                                                                        onClick={() => handleConfirmRemove('level', mod)}
                                                                        onMouseLeave={() => { if (confirmRemoveKey === modRemoveKey) setConfirmRemoveKey(null); }}
                                                                        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                                                            confirmRemoveKey === modRemoveKey
                                                                                ? 'bg-rose-600 text-white border-rose-600'
                                                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-200'
                                                                        }`}
                                                                        title="Remove module from classroom"
                                                                    >
                                                                        {isModDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                                                                        {confirmRemoveKey === modRemoveKey && <span>Confirm?</span>}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setExpandedModules(prev => ({ ...prev, [mod.id]: !isModOpen }))}
                                                                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                                                        aria-label={isModOpen ? 'Collapse module' : 'Expand module'}
                                                                    >
                                                                        {isModOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            {/* Chapters List */}
                                                            {isModOpen && (
                                                                <div className="p-3 sm:p-4 space-y-3 border-t border-slate-100 dark:border-slate-800">
                                                                    {(mod.chapters || []).map((chap: any) => {
                                                                        const isChapOpen = expandedChapters[chap.id] !== false;
                                                                        const chapLessons = chap.lessons || [];
                                                                        const isChapBusy = isUpdatingProgress === chap.id;
                                                                        const isChapDeleting = deletingAssignmentId === chap.id;
                                                                        const chapRemoveKey = `chapter_${chap.id}`;

                                                                        return (
                                                                            <div
                                                                                key={chap.id}
                                                                                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 overflow-hidden"
                                                                            >
                                                                                {/* Chapter Header */}
                                                                                <div
                                                                                    onClick={() =>
                                                                                        setExpandedChapters(prev => ({
                                                                                            ...prev,
                                                                                            [chap.id]: !isChapOpen
                                                                                        }))
                                                                                    }
                                                                                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-slate-900/60 transition-colors select-none"
                                                                                >
                                                                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                                                                        {isChapOpen ? (
                                                                                            <ChevronDown className="size-4 text-amber-500 shrink-0" />
                                                                                        ) : (
                                                                                            <ChevronUp className="size-4 text-slate-400 shrink-0" />
                                                                                        )}
                                                                                        <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">
                                                                                            {chap.title}
                                                                                        </h4>
                                                                                        <span className="text-[10px] font-bold text-slate-400 shrink-0">
                                                                                            ({chapLessons.length})
                                                                                        </span>
                                                                                    </div>

                                                                                    <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                                                                                        {visibleStudents.length > 0 && chapLessons.length > 0 && (
                                                                                            <>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={isChapBusy}
                                                                                                    onClick={() => handleBulkAction('chapter', chap.id, 'unlocked')}
                                                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200/70 dark:border-emerald-800/40 cursor-pointer disabled:opacity-50"
                                                                                                >
                                                                                                    {isChapBusy ? <Loader2 className="size-2.5 animate-spin" /> : <Unlock className="size-2.5" />}
                                                                                                    <span>Unlock All</span>
                                                                                                </button>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={isChapBusy}
                                                                                                    onClick={() => handleBulkAction('chapter', chap.id, 'locked')}
                                                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-50"
                                                                                                >
                                                                                                    <Lock className="size-2.5" />
                                                                                                    <span>Lock All</span>
                                                                                                </button>
                                                                                            </>
                                                                                        )}
                                                                                        <button
                                                                                            type="button"
                                                                                            disabled={isChapDeleting}
                                                                                            onClick={() => handleConfirmRemove('chapter', chap)}
                                                                                            onMouseLeave={() => { if (confirmRemoveKey === chapRemoveKey) setConfirmRemoveKey(null); }}
                                                                                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                                                                                confirmRemoveKey === chapRemoveKey
                                                                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                                                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600'
                                                                                            }`}
                                                                                            title="Remove chapter from classroom"
                                                                                        >
                                                                                            {isChapDeleting ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                                                                                            {confirmRemoveKey === chapRemoveKey && <span>Confirm?</span>}
                                                                                        </button>
                                                                                    </div>
                                                                                </div>

                                                                                {/* Lessons / Topics List */}
                                                                                {isChapOpen && (
                                                                                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
                                                                                        {chapLessons.map((lesson: any) => {
                                                                                            const media = getCurriculumMediaInfo(lesson);
                                                                                            const isLessonBusy = isUpdatingProgress === lesson.id;
                                                                                            const isLessonDeleting = deletingAssignmentId === lesson.id;
                                                                                            const lessonRemoveKey = `topic_${lesson.id}`;

                                                                                            return (
                                                                                                <div key={lesson.id} className="p-3.5 space-y-2.5 hover:bg-slate-50/60 dark:hover:bg-slate-800/20 transition-colors">
                                                                                                    {/* Lesson Top Row */}
                                                                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={() => setSelectedTopic(lesson)}
                                                                                                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left group cursor-pointer"
                                                                                                        >
                                                                                                            <div className="size-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                                                                                                {media.isVideo ? (
                                                                                                                    <Film className="size-3.5 text-rose-500" />
                                                                                                                ) : media.isAudio ? (
                                                                                                                    <Music className="size-3.5 text-amber-500" />
                                                                                                                ) : media.isPdf ? (
                                                                                                                    <FileText className="size-3.5 text-blue-500" />
                                                                                                                ) : (
                                                                                                                    <BookOpen className="size-3.5 text-slate-400" />
                                                                                                                )}
                                                                                                            </div>
                                                                                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 group-hover:text-[#ecb613] transition-colors truncate">
                                                                                                                {lesson.title}
                                                                                                            </span>
                                                                                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                                                                                                <Eye className="size-3" />
                                                                                                                Preview
                                                                                                            </span>
                                                                                                        </button>

                                                                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                                                                            {visibleStudents.length > 1 && (
                                                                                                                <>
                                                                                                                    <button
                                                                                                                        type="button"
                                                                                                                        disabled={isLessonBusy}
                                                                                                                        onClick={() => handleBulkAction('topic', lesson.id, 'unlocked')}
                                                                                                                        className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200/70 dark:border-emerald-800/40 cursor-pointer disabled:opacity-50"
                                                                                                                        title="Unlock for all students"
                                                                                                                    >
                                                                                                                        Unlock All
                                                                                                                    </button>
                                                                                                                    <button
                                                                                                                        type="button"
                                                                                                                        disabled={isLessonBusy}
                                                                                                                        onClick={() => handleBulkAction('topic', lesson.id, 'locked')}
                                                                                                                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-50"
                                                                                                                        title="Lock for all students"
                                                                                                                    >
                                                                                                                        Lock All
                                                                                                                    </button>
                                                                                                                </>
                                                                                                            )}
                                                                                                            <button
                                                                                                                type="button"
                                                                                                                disabled={isLessonDeleting}
                                                                                                                onClick={() => handleConfirmRemove('topic', lesson)}
                                                                                                                onMouseLeave={() => { if (confirmRemoveKey === lessonRemoveKey) setConfirmRemoveKey(null); }}
                                                                                                                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                                                                                                    confirmRemoveKey === lessonRemoveKey
                                                                                                                        ? 'bg-rose-600 text-white border-rose-600'
                                                                                                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600'
                                                                                                                }`}
                                                                                                                title="Remove topic from classroom"
                                                                                                            >
                                                                                                                {isLessonDeleting ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                                                                                                                {confirmRemoveKey === lessonRemoveKey && <span>Confirm?</span>}
                                                                                                            </button>
                                                                                                        </div>
                                                                                                    </div>

                                                                                                    {/* 1-Click Per-Student Lock / Unlock Pills */}
                                                                                                    {visibleStudents.length > 0 && (
                                                                                                        <div className="flex flex-wrap items-center gap-1.5 pl-9">
                                                                                                            {visibleStudents.map(student => {
                                                                                                                const status = getStudentLessonStatus(student.student_id, lesson.id);
                                                                                                                const pillBusy = isUpdatingProgress === `${student.student_id}_${lesson.id}` || isLessonBusy;

                                                                                                                let pillClasses = 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700';
                                                                                                                let icon = <Lock className="size-3 shrink-0" />;
                                                                                                                let tooltip = `Locked for ${student.name} — click to unlock`;

                                                                                                                if (status === 'unlocked') {
                                                                                                                    pillClasses = 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-800 dark:text-[#ecb613] border-amber-300 dark:border-amber-500/40';
                                                                                                                    icon = <Unlock className="size-3 shrink-0" />;
                                                                                                                    tooltip = `Unlocked for ${student.name} — click to lock`;
                                                                                                                } else if (status === 'completed') {
                                                                                                                    pillClasses = 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40';
                                                                                                                    icon = <CheckCircle className="size-3 shrink-0" />;
                                                                                                                    tooltip = `Completed by ${student.name} — click to lock`;
                                                                                                                }

                                                                                                                return (
                                                                                                                    <button
                                                                                                                        key={student.student_id}
                                                                                                                        type="button"
                                                                                                                        disabled={pillBusy}
                                                                                                                        onClick={() => handlePillClick(student.student_id, lesson.id)}
                                                                                                                        title={tooltip}
                                                                                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-60 ${pillClasses}`}
                                                                                                                    >
                                                                                                                        {pillBusy ? (
                                                                                                                            <Loader2 className="size-3 animate-spin shrink-0" />
                                                                                                                        ) : (
                                                                                                                            icon
                                                                                                                        )}
                                                                                                                        <span className="max-w-[130px] truncate">{student.name}</span>
                                                                                                                    </button>
                                                                                                                );
                                                                                                            })}
                                                                                                        </div>
                                                                                                    )}
                                                                                                </div>
                                                                                            );
                                                                                        })}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
