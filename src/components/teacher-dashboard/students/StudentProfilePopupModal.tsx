'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
    X,
    Mail,
    Phone,
    Calendar,
    GraduationCap,
    CreditCard,
    ExternalLink,
    Edit,
    BookOpen,
    History,
    Loader2,
    FileText,
    User,
    CalendarClock,
    Undo2
} from 'lucide-react';
import { supabaseAuth } from '../../../lib/supabase-auth';

export interface StudentProfilePopupInitialData {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    profile_pic_url?: string | null;
    join_date?: string;
    batch_name?: string;
    fees_basis?: 'monthly' | 'class';
    fees_amount?: number;
    fees_collection_date?: number | null;
    fees_classes_paid?: number;
    effective_credits?: number;
    status?: string;
}

interface StudentProfilePopupModalProps {
    isOpen: boolean;
    onClose: () => void;
    student: StudentProfilePopupInitialData | null;
    onOpenLedger?: () => void;
    onOpenPaymentHistory?: () => void;
    onRescheduleClass?: () => void;
    onReturnToOriginalClass?: () => Promise<void> | void;
    isReturningToOriginal?: boolean;
}

interface FullStudentDetails {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    profile_pic_url: string | null;
    join_date: string | null;
    created_at: string | null;
    level: string | null;
    learning_mode: string | null;
    notes: string | null;
    status: string | null;
    fees_basis: string | null;
    fees_amount: number | null;
    fees_collection_date: number | null;
    fees_classes_paid: number | null;
    teacher_id: string | null;
    classrooms: { id: string; name: string; type?: string; joined_at?: string }[];
    teacherName: string | null;
}

export default function StudentProfilePopupModal({
    isOpen,
    onClose,
    student,
    onOpenLedger,
    onOpenPaymentHistory,
    onRescheduleClass,
    onReturnToOriginalClass,
    isReturningToOriginal = false
}: StudentProfilePopupModalProps) {
    const modalRef = useRef<HTMLDivElement>(null);
    const [details, setDetails] = useState<FullStudentDetails | null>(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || !student?.id) {
            setDetails(null);
            return;
        }
        let isMounted = true;

        async function loadStudentDetails() {
            setLoading(true);
            try {
                const { data, error } = await supabaseAuth
                    .from('users')
                    .select(`
                        id,
                        name,
                        email,
                        phone,
                        profile_pic_url,
                        join_date,
                        created_at,
                        level,
                        learning_mode,
                        notes,
                        status,
                        fees_basis,
                        fees_amount,
                        fees_collection_date,
                        fees_classes_paid,
                        teacher_id,
                        classroom_students(
                            classroom_id,
                            joined_at,
                            classrooms(id, name, type)
                        )
                    `)
                    .eq('id', student!.id)
                    .single();

                if (error || !data || !isMounted) return;

                let teacherName: string | null = null;
                if (data.teacher_id) {
                    const { data: teacherRow } = await supabaseAuth
                        .from('users')
                        .select('name')
                        .eq('id', data.teacher_id)
                        .single();
                    teacherName = teacherRow?.name || null;
                }

                if (!isMounted) return;

                const classrooms = (data.classroom_students || [])
                    .map((cs: any) => {
                        const room = Array.isArray(cs.classrooms) ? cs.classrooms[0] : cs.classrooms;
                        if (!room?.id) return null;
                        return {
                            id: room.id,
                            name: room.name,
                            type: room.type,
                            joined_at: cs.joined_at
                        };
                    })
                    .filter(Boolean) as { id: string; name: string; type?: string; joined_at?: string }[];

                setDetails({
                    id: data.id,
                    name: data.name,
                    email: data.email,
                    phone: data.phone,
                    profile_pic_url: data.profile_pic_url,
                    join_date: data.join_date,
                    created_at: data.created_at,
                    level: data.level,
                    learning_mode: data.learning_mode,
                    notes: data.notes,
                    status: data.status,
                    fees_basis: data.fees_basis,
                    fees_amount: data.fees_amount,
                    fees_collection_date: data.fees_collection_date,
                    fees_classes_paid: data.fees_classes_paid,
                    teacher_id: data.teacher_id,
                    classrooms,
                    teacherName
                });
            } catch (err) {
                console.error('Error loading student profile popup:', err);
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        loadStudentDetails();
        return () => {
            isMounted = false;
        };
    }, [isOpen, student?.id]);

    if (!isOpen || !student) return null;

    const displayName = details?.name || student.name;
    const displayAvatar = details?.profile_pic_url ?? student.profile_pic_url;
    const displayEmail = details?.email ?? student.email ?? '';
    const displayPhone = details?.phone ?? student.phone ?? '';
    const displayStatus = (details?.status || student.status || 'active').toLowerCase();
    const displayJoinDate = details?.join_date || student.join_date || details?.created_at?.split('T')[0];
    const displayBasis = (details?.fees_basis || student.fees_basis || 'monthly') === 'class' ? 'Per-Class' : 'Monthly';
    const displayAmount = details?.fees_amount ?? student.fees_amount ?? 0;
    const displayCollectionDay = details?.fees_collection_date ?? student.fees_collection_date;
    const displayCredits = student.effective_credits ?? details?.fees_classes_paid ?? student.fees_classes_paid ?? 0;

    return createPortal(
        <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-6 overflow-y-auto bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
                if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
                    onClose();
                }
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`Student Profile: ${displayName}`}
        >
            <div
                ref={modalRef}
                className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="size-12 rounded-full bg-[#ecb613]/15 text-[#ecb613] font-bold flex items-center justify-center overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 text-base">
                            {displayAvatar ? (
                                <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" />
                            ) : (
                                <span>{displayName.charAt(0).toUpperCase()}</span>
                            )}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                    {displayName}
                                </h3>
                                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border shrink-0 ${
                                    displayStatus === 'active'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800'
                                        : displayStatus === 'inactive'
                                        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800'
                                        : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                                }`}>
                                    {displayStatus}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {details?.level && (
                                    <span className="inline-flex items-center gap-1 capitalize">
                                        <GraduationCap className="size-3.5 text-slate-400" />
                                        {details.level}
                                    </span>
                                )}
                                {details?.learning_mode && (
                                    <>
                                        {details?.level && <span className="text-slate-300 dark:text-slate-600">•</span>}
                                        <span className="capitalize">{details.learning_mode}</span>
                                    </>
                                )}
                                {!details?.level && !details?.learning_mode && (
                                    <span>{student.batch_name || 'Student Profile'}</span>
                                )}
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="size-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                        aria-label="Close student profile"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                    {/* Contact & Joining Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                                <Mail className="size-3" /> Email
                            </p>
                            {displayEmail ? (
                                <a href={`mailto:${displayEmail}`} className="text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-[#b45309] dark:hover:text-[#ecb613] break-all">
                                    {displayEmail}
                                </a>
                            ) : (
                                <p className="text-xs text-slate-400 italic">Not provided</p>
                            )}
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                                <Phone className="size-3" /> Phone
                            </p>
                            {displayPhone ? (
                                <a href={`tel:${displayPhone}`} className="text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-[#b45309] dark:hover:text-[#ecb613]">
                                    {displayPhone}
                                </a>
                            ) : (
                                <p className="text-xs text-slate-400 italic">Not provided</p>
                            )}
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                                <Calendar className="size-3" /> Joining Date
                            </p>
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {displayJoinDate
                                    ? new Date(displayJoinDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                                    : 'N/A'}
                            </p>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                                <User className="size-3" /> Assigned Teacher
                            </p>
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {loading && !details ? (
                                    <span className="inline-flex items-center gap-1 text-slate-400">
                                        <Loader2 className="size-3 animate-spin" /> Loading...
                                    </span>
                                ) : (
                                    details?.teacherName || 'Unassigned'
                                )}
                            </p>
                        </div>
                    </div>

                    {/* Fee Plan Summary */}
                    <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/15 border border-amber-200/70 dark:border-amber-800/50">
                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 mb-2 flex items-center gap-1.5">
                            <CreditCard className="size-3.5" /> Fee Configuration & Balance
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-100 dark:border-slate-800">
                                <p className="text-[9px] font-bold uppercase text-slate-400">Plan</p>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5">{displayBasis}</p>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-100 dark:border-slate-800">
                                <p className="text-[9px] font-bold uppercase text-slate-400">Standard Fee</p>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                                    {displayAmount > 0 ? `₹${Number(displayAmount).toLocaleString('en-IN')}` : 'Not set'}
                                </p>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-100 dark:border-slate-800">
                                <p className="text-[9px] font-bold uppercase text-slate-400">Due Day</p>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                                    {displayCollectionDay ? `Day ${displayCollectionDay}` : '—'}
                                </p>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-100 dark:border-slate-800">
                                <p className="text-[9px] font-bold uppercase text-slate-400">Credits Left</p>
                                <p className={`text-xs font-black mt-0.5 ${
                                    displayCredits < 0
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : displayCredits === 0
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                }`}>
                                    {displayCredits}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Enrolled Classrooms */}
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                            <BookOpen className="size-3.5" /> Enrolled Classrooms
                        </p>
                        {loading && !details ? (
                            <div className="py-3 text-xs text-slate-400 flex items-center gap-2">
                                <Loader2 className="size-3.5 animate-spin" /> Loading classrooms...
                            </div>
                        ) : details && details.classrooms.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                                {details.classrooms.map(room => (
                                    <Link
                                        key={room.id}
                                        href={`/teacher-dashboard/classrooms/${room.id}`}
                                        onClick={onClose}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
                                    >
                                        <span>{room.name}</span>
                                        <ExternalLink className="size-3 text-slate-400" />
                                    </Link>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                {student.batch_name && student.batch_name !== 'Unassigned' ? student.batch_name : 'No active classroom assigned'}
                            </p>
                        )}
                    </div>

                    {/* Notes (if any) */}
                    {details?.notes && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                                <FileText className="size-3" /> Notes
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                {details.notes}
                            </p>
                        </div>
                    )}
                </div>

                {/* Footer Actions */}
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                        {onReturnToOriginalClass && (
                            <button
                                type="button"
                                disabled={isReturningToOriginal}
                                onClick={onReturnToOriginalClass}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
                            >
                                {isReturningToOriginal ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
                                {isReturningToOriginal ? 'Returning...' : 'Return to Original Class'}
                            </button>
                        )}
                        {onRescheduleClass && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onRescheduleClass();
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
                            >
                                <CalendarClock className="size-3.5" />
                                Reschedule / Makeup
                            </button>
                        )}
                        {onOpenLedger && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenLedger();
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 hover:bg-amber-200/80 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 transition-colors cursor-pointer"
                            >
                                <Calendar className="size-3.5" />
                                Fee Ledger
                            </button>
                        )}
                        {onOpenPaymentHistory && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenPaymentHistory();
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                            >
                                <History className="size-3.5" />
                                Payment History
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                        <Link
                            href={`/teacher-dashboard/students/${student.id}/edit`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
                        >
                            <Edit className="size-3.5" />
                            Edit
                        </Link>
                        <Link
                            href={`/teacher-dashboard/students/${student.id}`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#ecb613] hover:bg-[#d9a50f] text-slate-900 transition-colors shadow-xs"
                        >
                            <span>Full Profile</span>
                            <ExternalLink className="size-3.5" />
                        </Link>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}
