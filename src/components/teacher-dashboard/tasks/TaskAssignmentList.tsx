'use client';

import React, { useState, useMemo } from 'react';
import { 
    Clock, Users, Edit2, Trash2, CheckCircle, BookOpen, Paperclip, 
    ChevronRight, ExternalLink, Calendar, Plus, Search, Filter 
} from 'lucide-react';
import { AssignmentBatch, TaskSubmission, Classroom, formatDateForInput } from './types';
import TaskStudentsModal from './TaskStudentsModal';
import AutoLinkText from '../../../components/common/AutoLinkText';
import { formatRecipientSummary } from '../../../lib/assignment-service';
import { sortClassroomsByDayAndTime } from '../../../lib/classroomSort';

interface TaskAssignmentListProps {
    batches: AssignmentBatch[];
    classrooms: Classroom[];
    onEditAssignment: (assignmentId: string) => void;
    onDeleteAssignment: (assignmentId: string) => void;
    onQuickUpdateDueDate: (taskId: string, newDueDate: string) => Promise<void>;
    onReviewSubmission: (sub: TaskSubmission) => void;
    onNavigateToRevisionQueue?: (taskTitle?: string) => void;
    searchQuery: string;
    onSearchChange?: (query: string) => void;
    onClearSearch?: () => void;
    viewModeSwitcher?: React.ReactNode;
}

export default function TaskAssignmentList({
    batches,
    classrooms,
    onEditAssignment,
    onDeleteAssignment,
    onQuickUpdateDueDate,
    onReviewSubmission,
    onNavigateToRevisionQueue,
    searchQuery,
    onClearSearch,
    viewModeSwitcher
}: TaskAssignmentListProps) {
    const [selectedFilterClassroomId, setSelectedFilterClassroomId] = useState<string>('all');
    const [activeStatusFilter, setActiveStatusFilter] = useState<'all' | 'active' | 'completed' | 'draft'>('all');
    const [inspectingBatch, setInspectingBatch] = useState<AssignmentBatch | null>(null);

    const activeAssignmentClassrooms = useMemo(() => {
        const classMap = new Map<string, { id: string; name: string; count: number }>();
        
        batches.forEach(b => {
            const id = b.classroomId || 'individual';
            const name = b.classroomName || 'Individual / Cross-Class';
            const current = classMap.get(id);
            if (current) {
                current.count += 1;
            } else {
                classMap.set(id, { id, name, count: 1 });
            }
        });

        return sortClassroomsByDayAndTime(Array.from(classMap.values()));
    }, [batches]);

    // Group batches by task title (so multiple classrooms assigned the same task are presented cleanly together)
    const filteredBatches = useMemo(() => {
        let list = batches;

        if (selectedFilterClassroomId !== 'all') {
            list = list.filter(b => (b.classroomId || 'individual') === selectedFilterClassroomId);
        }

        if (activeStatusFilter === 'draft') {
            list = list.filter(b => b.isDraft);
        } else if (activeStatusFilter === 'completed') {
            list = list.filter(b => !b.isDraft && b.totalCount > 0 && b.approvedCount === b.totalCount);
        } else if (activeStatusFilter === 'active') {
            list = list.filter(b => !b.isDraft && (b.approvedCount < b.totalCount || b.totalCount === 0));
        }

        if (searchQuery.trim() !== '') {
            const query = searchQuery.toLowerCase().trim();
            list = list.filter(b => 
                b.taskTitle.toLowerCase().includes(query) ||
                (b.taskDescription && b.taskDescription.toLowerCase().includes(query)) ||
                (b.classroomName && b.classroomName.toLowerCase().includes(query)) ||
                (b.inventoryRefTitle && b.inventoryRefTitle.toLowerCase().includes(query)) ||
                (b.submissions && b.submissions.some(s => s.student_name && s.student_name.toLowerCase().includes(query)))
            );
        }

        // Sort latest first
        return [...list].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }, [batches, selectedFilterClassroomId, activeStatusFilter, searchQuery]);

    return (
        <div className="space-y-4">
            {/* Compact Unified Filter Controls Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-2.5 sm:p-3 shadow-xs">
                <div className="flex items-center gap-2 flex-wrap">
                    {viewModeSwitcher}

                    {/* Status Tabs */}
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl overflow-x-auto scrollbar-none">
                        <button
                            type="button"
                            onClick={() => setActiveStatusFilter('all')}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                activeStatusFilter === 'all'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            All ({batches.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveStatusFilter('active')}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                activeStatusFilter === 'active'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            Active ({batches.filter(b => !b.isDraft && (b.approvedCount < b.totalCount || b.totalCount === 0)).length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveStatusFilter('completed')}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                activeStatusFilter === 'completed'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            Completed ({batches.filter(b => !b.isDraft && b.totalCount > 0 && b.approvedCount === b.totalCount).length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveStatusFilter('draft')}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                activeStatusFilter === 'draft'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            Drafts ({batches.filter(b => b.isDraft).length})
                        </button>
                    </div>
                </div>

                {/* Classroom Filter */}
                <div className="flex items-center justify-end gap-2 shrink-0">
                    <select
                        value={selectedFilterClassroomId}
                        onChange={(e) => setSelectedFilterClassroomId(e.target.value)}
                        aria-label="Filter assignments by classroom"
                        className="min-h-[38px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-[#ecb613]"
                    >
                        <option value="all">All Classrooms ({batches.length})</option>
                        {activeAssignmentClassrooms.map(c => (
                            <option key={c.id} value={c.id}>{c.name} ({c.count})</option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Assignments Grid / Cards */}
            {filteredBatches.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredBatches.map(batch => {
                        const totalStudents = batch.totalCount;
                        const percentApproved = totalStudents > 0 ? Math.round((batch.approvedCount / totalStudents) * 100) : 0;
                        const isOverdue = batch.dueDate && new Date(batch.dueDate) < new Date() && !batch.isDraft && percentApproved < 100;

                        const isIndividual = batch.targetType === 'individual';
                        const validSubmissions = batch.submissions.filter(s => s.student_id !== 'draft' && s.student_id !== 'no-students');
                        const recipientSummary = formatRecipientSummary(validSubmissions.map(s => ({ name: s.student_name })));

                        return (
                            <div 
                                key={batch.assignmentId}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-5 flex flex-col justify-between hover:shadow-md transition-all space-y-4 text-left"
                            >
                                {/* Card Top: Title, Target & Menu Actions */}
                                <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2 flex-wrap mb-1">
                                                {/* Targeting Badge: For Everyone vs Individual */}
                                                {isIndividual ? (
                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20">
                                                        👤 Individual · {validSubmissions.length} {validSubmissions.length === 1 ? 'student' : 'students'}
                                                    </span>
                                                ) : (
                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-500/10 text-indigo-800 dark:text-indigo-300 border border-indigo-500/20">
                                                        👥 For Everyone · {batch.classroomName} · {totalStudents} Students
                                                    </span>
                                                )}

                                                {/* Classroom Badge if Individual */}
                                                {isIndividual && batch.classroomName && (
                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                        🏫 {batch.classroomName}
                                                    </span>
                                                )}

                                                {batch.isDraft ? (
                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                        Draft
                                                    </span>
                                                ) : isOverdue ? (
                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                                                        Past Due
                                                    </span>
                                                ) : null}
                                            </div>

                                            <h3 className="font-extrabold text-base text-slate-900 dark:text-white leading-snug truncate">
                                                {batch.taskTitle}
                                            </h3>

                                            {/* Assigned to Recipient Chips for Individual assignments */}
                                            {isIndividual && (
                                                <div className="flex items-center gap-1.5 flex-wrap pt-1 text-xs">
                                                    <span className="font-semibold text-slate-500 dark:text-slate-400 text-[11px]">Assigned to:</span>
                                                    {recipientSummary.mode === 'empty' ? (
                                                        <span className="text-slate-400 text-[11px] italic">No students assigned</span>
                                                    ) : (
                                                        <>
                                                            {recipientSummary.primaryNames.map((name, idx) => (
                                                                <span key={idx} className="font-bold text-slate-800 dark:text-slate-200 text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                                                                    {name}
                                                                </span>
                                                            ))}
                                                            {recipientSummary.remainingCount > 0 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setInspectingBatch(batch)}
                                                                    className="text-[11px] font-bold text-[#ecb613] hover:underline cursor-pointer"
                                                                    title="View all assigned students"
                                                                >
                                                                    +{recipientSummary.remainingCount} more
                                                                </button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => onEditAssignment(batch.assignmentId)}
                                                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-[#ecb613] rounded-xl transition-colors"
                                                title="Edit Assignment"
                                            >
                                                <Edit2 className="w-4 h-4" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeleteAssignment(batch.assignmentId)}
                                                className="p-2 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-400 hover:text-rose-600 rounded-xl transition-colors"
                                                title="Delete Assignment"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Task description summary */}
                                    {batch.taskDescription && (
                                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                            {batch.taskDescription}
                                        </p>
                                    )}

                                    {/* Topic Reference & Material badges */}
                                    {(batch.inventoryRefTitle || batch.fileName) && (
                                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                                            {batch.inventoryRefTitle && (
                                                <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 truncate max-w-[200px] flex items-center gap-1">
                                                    <BookOpen className="w-3 h-3" />
                                                    {batch.inventoryRefTitle}
                                                </span>
                                            )}
                                            {batch.fileName && (
                                                <span className="text-[11px] text-slate-500 truncate max-w-[180px] flex items-center gap-1">
                                                    <Paperclip className="w-3 h-3 text-amber-600" />
                                                    {batch.fileName}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Progress Metrics & Date */}
                                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                    {/* Dates & Due date changer */}
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                        <span className="text-slate-400 text-[11px]">
                                            Assigned: {batch.createdAt ? new Date(batch.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}
                                        </span>

                                        <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                                            <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                                            <input 
                                                type="date"
                                                value={formatDateForInput(batch.dueDate)}
                                                onChange={(e) => onQuickUpdateDueDate(batch.assignmentId, e.target.value)}
                                                className="bg-transparent text-slate-800 dark:text-slate-200 font-mono text-xs font-bold outline-none cursor-pointer"
                                                title="Quick change due date"
                                            />
                                        </div>
                                    </div>

                                    {/* Progress Bar */}
                                    {!batch.isDraft && (
                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between text-[11px] font-bold">
                                                <span className="text-slate-600 dark:text-slate-400">
                                                    {batch.approvedCount} of {totalStudents} Approved ({percentApproved}%)
                                                </span>
                                                {batch.submittedCount > 0 && (
                                                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                                        {batch.submittedCount} awaiting review
                                                    </span>
                                                )}
                                            </div>
                                            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                                                <div 
                                                    style={{ width: `${percentApproved}%` }} 
                                                    className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
                                                />
                                                {batch.submittedCount > 0 && totalStudents > 0 && (
                                                    <div 
                                                        style={{ width: `${(batch.submittedCount / totalStudents) * 100}%` }} 
                                                        className="bg-[#ecb613] h-full" 
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Footer Button: View Students & Outcome Breakdown */}
                                    <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                                        <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/80">
                                                ✓ {batch.approvedCount} Approved
                                            </span>
                                            {batch.reviewedCount > 0 ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onNavigateToRevisionQueue?.(batch.taskTitle)}
                                                    className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors flex items-center gap-1 cursor-pointer"
                                                    title="Click to view in Revision Requested queue"
                                                >
                                                    ↻ {batch.reviewedCount} Needs Revision
                                                </button>
                                            ) : null}
                                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                ○ {batch.pendingCount} Pending
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setInspectingBatch(batch)}
                                            className="min-h-[38px] px-3.5 py-1.5 bg-slate-100 hover:bg-[#ecb613] text-slate-800 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-[#ecb613] dark:hover:text-slate-900 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-xs shrink-0"
                                        >
                                            <Users className="w-3.5 h-3.5" />
                                            <span>View Students ({totalStudents})</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-10 sm:p-12 text-center shadow-xs flex flex-col items-center justify-center">
                    <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-3">
                        <Search className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                        {searchQuery.trim() !== ''
                            ? `No assignments match "${searchQuery.trim()}"`
                            : 'No task assignments found'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Try adjusting the status or classroom filter, or clearing your search.
                    </p>
                    {(searchQuery.trim() !== '' || selectedFilterClassroomId !== 'all' || activeStatusFilter !== 'all') && (
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedFilterClassroomId('all');
                                setActiveStatusFilter('all');
                                onClearSearch?.();
                            }}
                            className="mt-4 px-4 py-2 rounded-xl bg-[#ecb613] hover:bg-[#ecb613]/90 text-slate-900 text-xs font-black transition-all cursor-pointer"
                        >
                            Reset Filters
                        </button>
                    )}
                </div>
            )}

            {/* Students Modal */}
            {inspectingBatch && (
                <TaskStudentsModal 
                    batch={inspectingBatch}
                    onClose={() => setInspectingBatch(null)}
                    onReviewSubmission={onReviewSubmission}
                />
            )}
        </div>
    );
}
