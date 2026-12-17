'use client';

import React, { useState } from 'react';
import {
    X,
    GripVertical,
    ArrowUp,
    ArrowDown,
    Trash2,
    Plus,
    RotateCcw,
    Columns3,
    Pencil,
    Check
} from 'lucide-react';

export type BuiltinFeesColumnId =
    | 'student'
    | 'batch'
    | 'email'
    | 'phone'
    | 'join_date'
    | 'payment_received'
    | 'collected_in_period'
    | 'billing_plan'
    | 'prepaid_credits'
    | 'next_due_date'
    | 'collection_day'
    | 'standard_amount'
    | 'status';

export interface FeesColumnConfig {
    id: string;
    label: string;
    kind: 'builtin' | 'custom';
    defaultValue?: string;
}

export interface BuiltinFeesColumnMeta {
    id: BuiltinFeesColumnId;
    defaultLabel: string;
    description: string;
    sortField?: 'name' | 'join_date' | 'fees_basis' | 'fees_classes_paid' | 'next_collection' | 'fees_amount' | 'status' | 'latest_payment';
    defaultVisible: boolean;
}

export const FEES_BUILTIN_COLUMNS: BuiltinFeesColumnMeta[] = [
    { id: 'student', defaultLabel: 'Student', description: 'Student name & profile', sortField: 'name', defaultVisible: true },
    { id: 'join_date', defaultLabel: 'Joining Date', description: 'Enrollment / joining date', sortField: 'join_date', defaultVisible: true },
    { id: 'payment_received', defaultLabel: 'Payment Received', description: 'Latest payment date & method in period', sortField: 'latest_payment', defaultVisible: true },
    { id: 'billing_plan', defaultLabel: 'Billing Plan', description: 'Monthly or Class Basis', sortField: 'fees_basis', defaultVisible: true },
    { id: 'collection_day', defaultLabel: 'Fees Collection Date', description: 'Fees collection date (day of month)', defaultVisible: true },
    { id: 'prepaid_credits', defaultLabel: 'Prepaid Credits', description: 'Remaining prepaid classes & cycle', sortField: 'fees_classes_paid', defaultVisible: true },
    { id: 'next_due_date', defaultLabel: 'Next Due Date', description: 'Upcoming due status', sortField: 'next_collection', defaultVisible: true },
    { id: 'standard_amount', defaultLabel: 'Standard Amount', description: 'Configured fee amount (₹)', sortField: 'fees_amount', defaultVisible: true },
    { id: 'status', defaultLabel: 'Status', description: 'Good Standing / Fee Due / Overdue', sortField: 'status', defaultVisible: true },
    { id: 'batch', defaultLabel: 'Batch / Class', description: 'Assigned classroom / batch name', defaultVisible: false },
    { id: 'email', defaultLabel: 'Email', description: 'Student email address', defaultVisible: false },
    { id: 'phone', defaultLabel: 'Phone', description: 'Student phone number', defaultVisible: false },
    { id: 'collected_in_period', defaultLabel: 'Collected in Period (₹)', description: 'Total ₹ collected in active date range', defaultVisible: false },
];

export const BUILTIN_COLUMN_MAP: Record<string, BuiltinFeesColumnMeta> = Object.fromEntries(
    FEES_BUILTIN_COLUMNS.map(col => [col.id, col])
);

export const DEFAULT_FEES_COLUMNS: FeesColumnConfig[] = FEES_BUILTIN_COLUMNS
    .filter(c => c.defaultVisible)
    .map(c => ({ id: c.id, label: c.defaultLabel, kind: 'builtin' }));

export const FEES_COLUMNS_STORAGE_KEY = 'kfa_fees_table_columns_v2';

export function formatDayOfMonth(day: number | null | undefined): string {
    if (!day || day < 1 || day > 31) return 'Unconfigured';
    const rem100 = day % 100;
    const suffix =
        rem100 >= 11 && rem100 <= 13
            ? 'th'
            : day % 10 === 1
            ? 'st'
            : day % 10 === 2
            ? 'nd'
            : day % 10 === 3
            ? 'rd'
            : 'th';
    return `${day}${suffix} of month`;
}

export function loadSavedFeesColumns(): FeesColumnConfig[] {
    if (typeof window === 'undefined') return DEFAULT_FEES_COLUMNS;
    try {
        const raw = window.localStorage.getItem(FEES_COLUMNS_STORAGE_KEY);
        if (!raw) return DEFAULT_FEES_COLUMNS;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_FEES_COLUMNS;
        const valid = parsed.filter((item: any) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.label === 'string' &&
            item.label.trim().length > 0 &&
            (item.kind === 'custom' || (item.kind === 'builtin' && Boolean(BUILTIN_COLUMN_MAP[item.id])))
        );
        return valid.length > 0 ? valid : DEFAULT_FEES_COLUMNS;
    } catch {
        return DEFAULT_FEES_COLUMNS;
    }
}

export function saveFeesColumns(columns: FeesColumnConfig[]) {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(FEES_COLUMNS_STORAGE_KEY, JSON.stringify(columns));
    } catch {
        // Ignore storage quota errors
    }
}

interface FeesColumnManagerModalProps {
    isOpen: boolean;
    onClose: () => void;
    columns: FeesColumnConfig[];
    onChangeColumns: (next: FeesColumnConfig[]) => void;
}

export default function FeesColumnManagerModal({
    isOpen,
    onClose,
    columns,
    onChangeColumns
}: FeesColumnManagerModalProps) {
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingLabel, setEditingLabel] = useState('');
    const [customLabel, setCustomLabel] = useState('');
    const [customDefaultVal, setCustomDefaultVal] = useState('');

    if (!isOpen) return null;

    const activeIds = new Set(columns.map(c => c.id));
    const availableBuiltins = FEES_BUILTIN_COLUMNS.filter(c => !activeIds.has(c.id));

    const moveColumn = (fromIndex: number, toIndex: number) => {
        if (toIndex < 0 || toIndex >= columns.length || fromIndex === toIndex) return;
        const next = [...columns];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        onChangeColumns(next);
    };

    const removeColumn = (id: string) => {
        if (columns.length <= 1) return;
        onChangeColumns(columns.filter(c => c.id !== id));
        if (editingId === id) {
            setEditingId(null);
            setEditingLabel('');
        }
    };

    const addBuiltinColumn = (meta: BuiltinFeesColumnMeta) => {
        if (activeIds.has(meta.id)) return;
        onChangeColumns([
            ...columns,
            { id: meta.id, label: meta.defaultLabel, kind: 'builtin' }
        ]);
    };

    const handleAddCustomColumn = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = customLabel.trim();
        if (!trimmed) return;
        const newCol: FeesColumnConfig = {
            id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: trimmed,
            kind: 'custom',
            defaultValue: customDefaultVal.trim()
        };
        onChangeColumns([...columns, newCol]);
        setCustomLabel('');
        setCustomDefaultVal('');
    };

    const startEditing = (col: FeesColumnConfig) => {
        setEditingId(col.id);
        setEditingLabel(col.label);
    };

    const commitEdit = (id: string) => {
        const trimmed = editingLabel.trim();
        if (trimmed) {
            onChangeColumns(columns.map(c => (c.id === id ? { ...c, label: trimmed } : c)));
        }
        setEditingId(null);
        setEditingLabel('');
    };

    const handleResetDefaults = () => {
        onChangeColumns(DEFAULT_FEES_COLUMNS);
        setEditingId(null);
        setEditingLabel('');
    };

    return (
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-xl bg-[#ecb613]/15 text-[#b45309] dark:text-[#ecb613] shrink-0">
                            <Columns3 className="size-5" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                                Customize Fees Columns
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Reorder, rename, add, or remove columns. CSV export automatically uses these exact columns & order.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                        aria-label="Close column settings"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-5 overflow-y-auto space-y-6 flex-1">
                    {/* Active Columns (Drag or use arrows to reorder) */}
                    <div>
                        <div className="flex items-center justify-between mb-2.5">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Active Table & CSV Columns ({columns.length})
                            </h4>
                            <span className="text-[11px] font-medium text-slate-400">
                                Drag or use arrows to reorder
                            </span>
                        </div>
                        <div className="space-y-1.5">
                            {columns.map((col, idx) => {
                                const isEditing = editingId === col.id;
                                const isDragging = dragIndex === idx;
                                const isDragOver = dragOverIndex === idx && dragIndex !== idx;
                                return (
                                    <div
                                        key={col.id}
                                        draggable={!isEditing}
                                        onDragStart={() => setDragIndex(idx)}
                                        onDragOver={e => {
                                            e.preventDefault();
                                            setDragOverIndex(idx);
                                        }}
                                        onDrop={e => {
                                            e.preventDefault();
                                            if (dragIndex !== null) {
                                                moveColumn(dragIndex, idx);
                                            }
                                            setDragIndex(null);
                                            setDragOverIndex(null);
                                        }}
                                        onDragEnd={() => {
                                            setDragIndex(null);
                                            setDragOverIndex(null);
                                        }}
                                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-all ${
                                            isDragging
                                                ? 'opacity-45 border-dashed border-[#ecb613] bg-amber-50/40 dark:bg-amber-950/20'
                                                : isDragOver
                                                ? 'border-[#ecb613] bg-amber-50/60 dark:bg-amber-950/30 ring-2 ring-[#ecb613]/30'
                                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <span
                                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-grab active:cursor-grabbing shrink-0"
                                            title="Drag to reorder"
                                        >
                                            <GripVertical className="size-4" />
                                        </span>

                                        <span className="text-[11px] font-mono font-bold text-slate-400 w-5 text-center shrink-0">
                                            {idx + 1}
                                        </span>

                                        <div className="flex-1 min-w-0">
                                            {isEditing ? (
                                                <div className="flex items-center gap-1.5">
                                                    <input
                                                        type="text"
                                                        value={editingLabel}
                                                        onChange={e => setEditingLabel(e.target.value)}
                                                        onKeyDown={e => {
                                                            if (e.key === 'Enter') commitEdit(col.id);
                                                            if (e.key === 'Escape') {
                                                                setEditingId(null);
                                                                setEditingLabel('');
                                                            }
                                                        }}
                                                        autoFocus
                                                        className="w-full px-2.5 py-1 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-[#ecb613] rounded-lg outline-none text-slate-900 dark:text-white"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => commitEdit(col.id)}
                                                        className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 cursor-pointer"
                                                        title="Save column name"
                                                    >
                                                        <Check className="size-3.5" />
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                                        {col.label}
                                                    </span>
                                                    {col.kind === 'custom' && (
                                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                                                            Custom
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Controls */}
                                        <div className="flex items-center gap-1 shrink-0">
                                            {!isEditing && (
                                                <button
                                                    type="button"
                                                    onClick={() => startEditing(col)}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                                    title="Rename column"
                                                >
                                                    <Pencil className="size-3.5" />
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                disabled={idx === 0}
                                                onClick={() => moveColumn(idx, idx - 1)}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                                title="Move left / up"
                                            >
                                                <ArrowUp className="size-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={idx === columns.length - 1}
                                                onClick={() => moveColumn(idx, idx + 1)}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                                title="Move right / down"
                                            >
                                                <ArrowDown className="size-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={columns.length <= 1}
                                                onClick={() => removeColumn(col.id)}
                                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                                title={columns.length <= 1 ? 'At least 1 column is required' : 'Remove column'}
                                            >
                                                <Trash2 className="size-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Add Available Built-in Columns */}
                    {availableBuiltins.length > 0 && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                                Add Available Columns
                            </h4>
                            <div className="flex flex-wrap gap-2">
                                {availableBuiltins.map(meta => (
                                    <button
                                        key={meta.id}
                                        type="button"
                                        onClick={() => addBuiltinColumn(meta)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-[#ecb613]/20 text-slate-700 hover:text-slate-950 dark:bg-slate-800 dark:hover:bg-[#ecb613]/20 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#ecb613] transition-all cursor-pointer"
                                        title={meta.description}
                                    >
                                        <Plus className="size-3.5 text-[#b45309] dark:text-[#ecb613]" />
                                        <span>{meta.defaultLabel}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Add Custom Column */}
                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                            Add Custom Column
                        </h4>
                        <form onSubmit={handleAddCustomColumn} className="flex flex-col sm:flex-row gap-2">
                            <input
                                type="text"
                                value={customLabel}
                                onChange={e => setCustomLabel(e.target.value)}
                                placeholder="Column name (e.g. Remarks, Receipt No.)"
                                className="flex-1 px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#ecb613]/30 focus:border-[#ecb613] outline-none text-slate-900 dark:text-white"
                            />
                            <input
                                type="text"
                                value={customDefaultVal}
                                onChange={e => setCustomDefaultVal(e.target.value)}
                                placeholder="Default value (optional)"
                                className="sm:w-44 px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#ecb613]/30 focus:border-[#ecb613] outline-none text-slate-900 dark:text-white"
                            />
                            <button
                                type="submit"
                                disabled={!customLabel.trim()}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                            >
                                <Plus className="size-3.5" />
                                Add Column
                            </button>
                        </form>
                    </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        <RotateCcw className="size-3.5" />
                        Reset Default Columns
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2 rounded-xl text-xs font-black bg-[#ecb613] hover:bg-[#d9a40e] text-slate-950 shadow-xs transition-colors cursor-pointer"
                    >
                        Done
                    </button>
                </div>
            </div>
        </div>
    );
}
