'use client';

import React from 'react';
import { 
    Calendar, ChevronLeft, ChevronRight, Users, 
    CheckCircle, X, TrendingUp, Loader2
} from 'lucide-react';

import { CoveredAttendanceRecord } from '../../lib/on-behalf-attendance';

interface AttendanceTabProps {
    attendanceDate: string;
    setAttendanceDate: (date: string) => void;
    attendanceRecords: Record<string, 'present' | 'absent' | 'late' | 'excused'>;
    activeAttendanceRoster: any[];
    attendanceLoading: boolean;
    isSavingAttendanceMap: Record<string, boolean>;
    handleMarkClassroomAttendance: (studentId: string, status: string) => Promise<void>;
    handleUnmarkClassroomAttendance?: (studentId: string) => Promise<void>;
    formatLocalDate: (dateStr: string) => Date;
    coveredAttendanceMap?: Record<string, CoveredAttendanceRecord>;
    holidays?: any[];
    onDeclareHoliday?: () => void;
    onCancelHoliday?: (holiday: any) => void;
    onViewHolidayAudit?: () => void;
    onScheduleAlternative?: (holiday: any) => void;
}

export default function AttendanceTab({
    attendanceDate,
    setAttendanceDate,
    attendanceRecords,
    activeAttendanceRoster,
    attendanceLoading,
    isSavingAttendanceMap,
    handleMarkClassroomAttendance,
    handleUnmarkClassroomAttendance,
    formatLocalDate,
    coveredAttendanceMap = {},
    holidays = [],
    onDeclareHoliday,
    onCancelHoliday,
    onViewHolidayAudit,
    onScheduleAlternative
}: AttendanceTabProps) {
    const activeHoliday = (holidays || []).find(h => h.holiday_date === attendanceDate && h.status === 'active');
    const alternativeHoliday = (holidays || []).find(h => h.alternative_date === attendanceDate && h.status === 'active');

    const activeRecords = Object.values(attendanceRecords);
    const totalCount = activeAttendanceRoster.length;

    // Incorporate covered students if not physically marked
    const coveredStudents = activeAttendanceRoster.filter(s => {
        return !attendanceRecords[s.student_id] && coveredAttendanceMap[s.student_id];
    });
    const coveredPresentCount = coveredStudents.filter(s => coveredAttendanceMap[s.student_id].status === 'present').length;
    const coveredLateCount = coveredStudents.filter(s => coveredAttendanceMap[s.student_id].status === 'late').length;

    const presentCount = activeRecords.filter(r => r === 'present').length + coveredPresentCount;
    const lateCount = activeRecords.filter(r => r === 'late').length + coveredLateCount;
    const absentCount = activeRecords.filter(r => r === 'absent').length;
    const excusedCount = activeRecords.filter(r => r === 'excused').length;
    const activeTotalCount = totalCount - excusedCount;
    const presentRate = activeTotalCount > 0 ? Math.round(((presentCount + lateCount) / activeTotalCount) * 100) : 0;

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 text-left">
            {/* Attendance Header Controls */}
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center gap-3 sm:gap-4">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                        <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">Class Attendance</h3>
                        <p className="text-xs sm:text-sm text-slate-505 dark:text-slate-400">Tap a status to mark. Double-tap to unmark.</p>
                    </div>
                </div>
                
                {/* Date Navigation */}
                <div className="flex items-center justify-between gap-1.5 sm:gap-2 bg-slate-50 dark:bg-slate-800 p-1.5 rounded-xl border border-slate-100 dark:border-slate-700 w-full lg:w-auto">
                    <button 
                        onClick={() => {
                            const prev = new Date(attendanceDate);
                            prev.setDate(prev.getDate() - 1);
                            setAttendanceDate(prev.toISOString().split('T')[0]);
                        }}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-slate-505 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all shadow-sm cursor-pointer shrink-0"
                        aria-label="Previous day"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <input 
                        type="date" 
                        value={attendanceDate}
                        onChange={(e) => setAttendanceDate(e.target.value)}
                        className="flex-1 min-w-0 bg-transparent border-none text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-0 outline-none px-1 sm:px-2 text-center"
                    />
                    <button 
                        onClick={() => {
                            const next = new Date(attendanceDate);
                            next.setDate(next.getDate() + 1);
                            setAttendanceDate(next.toISOString().split('T')[0]);
                        }}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-slate-505 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all shadow-sm cursor-pointer shrink-0"
                        aria-label="Next day"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                    <button 
                        onClick={() => setAttendanceDate(new Date().toISOString().split('T')[0])}
                        className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-700 text-xs font-bold text-slate-655 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-600 transition-all border border-slate-200 dark:border-slate-600 shadow-sm cursor-pointer shrink-0"
                    >
                        Today
                    </button>
                </div>

                {/* Class Off Management Action Buttons */}
                <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                    {onDeclareHoliday && (
                        <button
                            type="button"
                            onClick={onDeclareHoliday}
                            className="min-h-[40px] justify-center px-3 sm:px-3.5 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                        >
                            🏖️ Declare Off
                        </button>
                    )}
                    {onViewHolidayAudit && (
                        <button
                            type="button"
                            onClick={onViewHolidayAudit}
                            className="min-h-[40px] justify-center px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl transition-all border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 cursor-pointer"
                        >
                            📋 Off History
                        </button>
                    )}
                </div>
            </div>

            {/* Active Class Off Banner (BR-22 / BR-23) */}
            {activeHoliday && (
                <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-900 dark:text-amber-200 shadow-sm">
                    <div className="flex items-start sm:items-center gap-3">
                        <span className="text-2xl flex-shrink-0">
                            {activeHoliday.holiday_type === 'alternative_pending' ? '⏳' : '🏖️'}
                        </span>
                        <div>
                            <h4 className="font-bold text-sm text-amber-950 dark:text-amber-100 flex items-center gap-2 flex-wrap">
                                {activeHoliday.holiday_type === 'alternative_pending' ? (
                                    <span>Class Off — Alternative Pending</span>
                                ) : activeHoliday.holiday_type === 'alternative_scheduled' || activeHoliday.holiday_type === 'with_alternative' ? (
                                    <span>Class Off — Alternative Scheduled for {activeHoliday.alternative_date}</span>
                                ) : (
                                    <span>Class Off — No Alternative Class</span>
                                )}
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 uppercase tracking-wider">
                                    0 Credit Deduction
                                </span>
                            </h4>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                                Reason: <strong>{activeHoliday.reason}</strong>. Original session is cancelled; attendance recording is disabled.
                                {activeHoliday.holiday_type === 'alternative_pending' && (
                                    <span className="font-medium text-amber-800 dark:text-amber-300"> Replacement date and time pending confirmation.</span>
                                )}
                                {(activeHoliday.holiday_type === 'alternative_scheduled' || activeHoliday.holiday_type === 'with_alternative') && activeHoliday.alternative_date && (
                                    <span> Replacement class will be conducted on {activeHoliday.alternative_date}{activeHoliday.alternative_start_time ? ` at ${activeHoliday.alternative_start_time.slice(0, 5)}` : ''}.</span>
                                )}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto flex-shrink-0">
                        {onScheduleAlternative && activeHoliday.holiday_type === 'alternative_pending' && (
                            <button
                                type="button"
                                onClick={() => onScheduleAlternative(activeHoliday)}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
                            >
                                📅 Schedule Alternative
                            </button>
                        )}
                        {onScheduleAlternative && (activeHoliday.holiday_type === 'alternative_scheduled' || activeHoliday.holiday_type === 'with_alternative') && (
                            <button
                                type="button"
                                onClick={() => onScheduleAlternative(activeHoliday)}
                                className="px-3.5 py-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-700 hover:bg-blue-100 text-blue-900 dark:text-blue-200 text-xs font-semibold rounded-xl transition-colors shadow-xs cursor-pointer"
                            >
                                ✏️ Reschedule
                            </button>
                        )}
                        {onCancelHoliday && (
                            <button
                                type="button"
                                onClick={() => onCancelHoliday(activeHoliday)}
                                className="px-3.5 py-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-950 dark:text-amber-200 text-xs font-semibold rounded-xl transition-colors shadow-xs cursor-pointer"
                            >
                                Cancel Class Off
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Alternative Session Banner (BR-22 / BR-26) */}
            {alternativeHoliday && (
                <div className="p-4 rounded-2xl border border-blue-300 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/40 flex items-center gap-3 text-blue-900 dark:text-blue-200 shadow-sm">
                    <span className="text-2xl flex-shrink-0">🔄</span>
                    <div>
                        <h4 className="font-bold text-sm text-blue-950 dark:text-blue-100 flex items-center gap-2">
                            <span>Alternative Session (On Behalf Of {alternativeHoliday.holiday_date})</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-200/80 dark:bg-blue-900/60 text-blue-900 dark:text-blue-200 uppercase tracking-wider">
                                1 Credit Consumed
                            </span>
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            This replacement session fulfills the cancelled class for {alternativeHoliday.holiday_date} ({alternativeHoliday.reason}). Regular attendance credit deduction rules apply.
                        </p>
                    </div>
                </div>
            )}

            {/* Summary Statistics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Students</p>
                        <h4 className="text-xl sm:text-2xl font-black text-slate-950 dark:text-white mt-0.5 sm:mt-1">{totalCount}</h4>
                    </div>
                    <div className="p-2 sm:p-3 bg-blue-50 dark:bg-blue-955/20 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
                        <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Present / Late</p>
                        <h4 className="text-xl sm:text-2xl font-black text-slate-955 dark:text-white mt-0.5 sm:mt-1">
                            <span className="text-emerald-605">{presentCount}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-amber-500">{lateCount}</span>
                        </h4>
                    </div>
                    <div className="p-2 sm:p-3 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-450 rounded-xl shrink-0">
                        <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Absent / Exc</p>
                        <h4 className="text-xl sm:text-2xl font-black text-slate-955 dark:text-white mt-0.5 sm:mt-1">
                            <span className="text-rose-605">{absentCount}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-slate-500">{excusedCount}</span>
                        </h4>
                    </div>
                    <div className="p-2 sm:p-3 bg-rose-50 dark:bg-rose-955/20 text-rose-600 dark:text-rose-450 rounded-xl shrink-0">
                        <X className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                </div>
                <div className="bg-[#ecb613] p-3.5 sm:p-5 rounded-2xl shadow-lg shadow-[#ecb613]/10 flex items-center justify-between gap-2 text-slate-900">
                    <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-bold opacity-80 uppercase tracking-wider truncate">Presence</p>
                        <h4 className="text-xl sm:text-3xl font-black mt-0.5 sm:mt-1">{presentRate}%</h4>
                    </div>
                    <div className="p-2 sm:p-3 bg-white/20 rounded-xl shrink-0">
                        <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-slate-950" />
                    </div>
                </div>
            </div>

            {/* Attendance Table Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden relative">
                {activeHoliday && !attendanceLoading && activeAttendanceRoster.length > 0 && (
                    <div className="bg-amber-50/90 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/60 px-4 sm:px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs text-amber-900 dark:text-amber-200">
                        <span className="font-bold flex items-center gap-2">
                            <span>🔒 Attendance Blurred & Locked for Class Off</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-200/80 dark:bg-amber-900/70 font-extrabold uppercase tracking-wider">
                                0 Credit Deduction
                            </span>
                        </span>
                        <span className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                            {activeHoliday.holiday_type === 'no_alternative'
                                ? 'Class Off — No Alternative Class'
                                : activeHoliday.alternative_date
                                    ? `Take attendance on Alternative Class (${activeHoliday.alternative_date})`
                                    : 'Schedule or create an Alternative Class to take attendance on behalf of this class off'}
                        </span>
                    </div>
                )}
                {attendanceLoading ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                        <Loader2 className="w-8 h-8 animate-spin text-[#ecb613] mb-2" />
                        <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Syncing attendance logs...</p>
                    </div>
                ) : activeAttendanceRoster.length > 0 ? (
                    <div className={`divide-y divide-slate-100 dark:divide-slate-800/50 transition-all ${activeHoliday ? 'blur-[2px] opacity-45 pointer-events-none select-none' : ''}`}>
                        {activeAttendanceRoster.map((student) => {
                            const status = attendanceRecords[student.student_id];
                            const isSaving = isSavingAttendanceMap[student.student_id];
                            const coveredInfo = coveredAttendanceMap[student.student_id];
                            const isCoveredLocked = !!coveredInfo;
                            const currentStatus = isCoveredLocked ? (coveredInfo.status as any) : status;
                            return (
                                <div 
                                    key={student.id} 
                                    onDoubleClick={() => {
                                        if (isCoveredLocked) return;
                                        if (status && handleUnmarkClassroomAttendance) {
                                            handleUnmarkClassroomAttendance(student.student_id);
                                        }
                                    }}
                                    title={isCoveredLocked ? `Attendance covered on ${coveredInfo.actualDate}` : (status ? "Double-click marked section to unmark attendance" : undefined)}
                                    className="p-3.5 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-all group select-none"
                                >
                                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden border-2 border-slate-50 dark:border-slate-700 shadow-inner group-hover:scale-105 transition-transform relative shrink-0">
                                            {student.profile_pic_url ? (
                                                <img src={student.profile_pic_url} alt={student.name} className="w-full h-full object-cover" />
                                            ) : (
                                                <span className="text-[#ecb613] text-lg font-black">{student.name.charAt(0)}</span>
                                            )}
                                        </div>
                                        <div className="text-left">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h4 className="font-extrabold text-slate-900 dark:text-white tracking-tight">{student.name}</h4>
                                                {student.is_makeup && (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60 shadow-xs">
                                                        GUEST • MAKEUP
                                                    </span>
                                                )}
                                                {isCoveredLocked && (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                                                        <CheckCircle className="w-3 h-3 text-emerald-500" />
                                                        <span>Already counted on {formatLocalDate(coveredInfo.actualDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">
                                                {student.is_makeup 
                                                    ? (student.missed_session_date 
                                                        ? `Makeup for: ${formatLocalDate(student.missed_session_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` 
                                                        : 'Makeup Guest'
                                                      )
                                                    : (student.joined_at ? `Joined ${formatLocalDate(student.joined_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Enrolled Student')
                                                }
                                            </p>
                                        </div>
                                    </div>

                                    {/* Custom Button Selectors — 4-col thumb grid on mobile, inline flex on desktop */}
                                    <div className="grid grid-cols-4 md:flex items-center gap-1.5 sm:gap-2 w-full md:w-auto relative">
                                        {isSaving && (
                                            <div className="hidden md:block absolute -left-8 top-1/2 -translate-y-1/2">
                                                <Loader2 className="w-4 h-4 animate-spin text-[#ecb613]" />
                                            </div>
                                        )}
                                        
                                        {([
                                            { key: 'present', label: 'Present', color: 'emerald', border: 'border-emerald-200 dark:border-emerald-800', activeBg: 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' },
                                            { key: 'absent', label: 'Absent', color: 'rose', border: 'border-rose-200 dark:border-rose-800', activeBg: 'bg-rose-500 text-white shadow-lg shadow-rose-500/20' },
                                            { key: 'late', label: 'Late', color: 'amber', border: 'border-amber-200 dark:border-amber-800', activeBg: 'bg-amber-500 text-white shadow-lg shadow-amber-500/20' },
                                            { key: 'excused', label: 'Excused', color: 'slate', border: 'border-slate-200 dark:border-slate-700', activeBg: 'bg-slate-600 text-white shadow-lg shadow-slate-600/20' }
                                        ] as const).map(opt => {
                                            const isActive = currentStatus === opt.key;
                                            return (
                                                <button
                                                    key={opt.key}
                                                    disabled={isSaving || isCoveredLocked || !!activeHoliday}
                                                    title={activeHoliday ? `Attendance recording disabled for class off (${activeHoliday.reason})` : (isCoveredLocked ? `Attendance covered on ${coveredInfo.actualDate}` : (isActive ? "Double-click or click to unmark attendance" : `Mark as ${opt.label}`))}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if (isCoveredLocked || activeHoliday) return;
                                                        handleMarkClassroomAttendance(student.student_id, opt.key);
                                                    }}
                                                    onDoubleClick={(e) => {
                                                        e.stopPropagation();
                                                        if (isCoveredLocked || activeHoliday) return;
                                                        if (handleUnmarkClassroomAttendance) {
                                                            handleUnmarkClassroomAttendance(student.student_id);
                                                        } else {
                                                            handleMarkClassroomAttendance(student.student_id, opt.key);
                                                        }
                                                    }}
                                                    className={`min-h-[40px] px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all duration-200 text-center active:scale-95 ${
                                                        isCoveredLocked
                                                            ? (isActive 
                                                                ? `${opt.activeBg} opacity-85 cursor-not-allowed` 
                                                                : `border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-600 opacity-40 cursor-not-allowed`)
                                                            : (isActive 
                                                                ? `${opt.activeBg} cursor-pointer`
                                                                : `border ${opt.border} bg-white dark:bg-slate-900 text-slate-505 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer`)
                                                    }`}
                                                >
                                                    {opt.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="py-20 text-center">
                        <Users className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">No Enrolled Students</h3>
                        <p className="text-sm text-slate-505 dark:text-slate-400 mt-1 max-w-sm mx-auto">Please enroll students in the Students tab first to mark their attendance.</p>
                    </div>
                )}
            </div>
        </div>
    );
}
