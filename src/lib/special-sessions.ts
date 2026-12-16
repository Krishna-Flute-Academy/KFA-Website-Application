import { sendClassroomNotification } from './notifications';
import { serializeClassroomDescription, extractClassroomMetadata } from './meeting-utils';

export type SpecialSessionPurpose = 'makeup' | 'extra_class' | 'revision' | 'practice' | 'other';
export type SpecialSessionCreditTreatment = 'complimentary' | 'makeup' | 'consume_credit';
export type SpecialSessionLifecycleStatus = 'scheduled' | 'active' | 'completed' | 'cancelled';

export interface CreateSpecialSessionInput {
    name: string;
    description?: string;
    teacherId: string;
    classDate: string;
    startTime: string;
    endTime: string;
    deliveryFormat?: 'online' | 'offline';
    meetingLink?: string;
    purpose?: SpecialSessionPurpose;
    creditTreatment?: SpecialSessionCreditTreatment;
    selectedStudents: string[];
    studentMissedDates?: Record<string, string>; // studentId -> YYYY-MM-DD
}

export interface UpdateSpecialSessionInput {
    classroomId: string; // Canonical classroom ID
    name?: string;
    description?: string;
    meetingLink?: string;
    teacherId?: string;
    classDate?: string;
    startTime?: string;
    endTime?: string;
    deliveryFormat?: 'online' | 'offline';
    purpose?: SpecialSessionPurpose;
    creditTreatment?: SpecialSessionCreditTreatment;
    lifecycleStatus?: SpecialSessionLifecycleStatus;
    selectedStudents?: string[];
    studentMissedDates?: Record<string, string>;
}

export function getDefaultCreditTreatment(purpose: SpecialSessionPurpose): SpecialSessionCreditTreatment {
    return purpose === 'makeup' ? 'makeup' : 'complimentary';
}

export function getSpecialSessionPurposeLabel(purpose?: string): string {
    switch (purpose) {
        case 'makeup': return 'Makeup Session';
        case 'extra_class': return 'Extra Session';
        case 'revision': return 'Revision Session';
        case 'practice': return 'Practice Session';
        case 'other': return 'Special Workshop';
        default: return 'Special Session';
    }
}

function formatTime12hr(time24: string): string {
    if (!time24) return '';
    const [h, m] = time24.split(':');
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${m} ${ampm}`;
}

async function resolveStudentOverridePayloads(
    supabaseClient: any,
    studentIds: string[],
    targetClassroomId: string,
    overrideDate: string,
    purpose: SpecialSessionPurpose,
    creditTreatment: SpecialSessionCreditTreatment,
    studentMissedDates: Record<string, string>
) {
    const eligibleMakeupStudents = new Set<string>();

    if (creditTreatment === 'makeup' && studentIds.length > 0) {
        const studentsWithMissedDate = studentIds.filter(sid => Boolean(studentMissedDates?.[sid]));
        if (studentsWithMissedDate.length > 0) {
            const [leavesRes, attRes, existingOverridesRes] = await Promise.all([
                supabaseClient
                    .from('leave_requests')
                    .select('student_id, class_date')
                    .in('student_id', studentsWithMissedDate)
                    .eq('status', 'approved'),
                supabaseClient
                    .from('attendance')
                    .select('student_id, date, on_behalf_of_date')
                    .in('student_id', studentsWithMissedDate)
                    .eq('status', 'excused'),
                supabaseClient
                    .from('session_student_overrides')
                    .select('student_id, missed_session_date, booking_status')
                    .in('student_id', studentsWithMissedDate)
                    .eq('credit_treatment', 'makeup')
            ]);

            const leaves = leavesRes.data || [];
            const attendances = attRes.data || [];
            const existingOverrides = (existingOverridesRes.data || []).filter((o: any) =>
                ['scheduled', 'completed', 'forfeited'].includes(o.booking_status || 'scheduled')
            );

            for (const sid of studentsWithMissedDate) {
                const mDate = studentMissedDates[sid];
                if (!mDate || mDate >= overrideDate) continue;

                const hasLeave = leaves.some((l: any) => l.student_id === sid && l.class_date === mDate);
                const hasExcused = attendances.some((a: any) =>
                    a.student_id === sid && ((a.on_behalf_of_date || a.date) === mDate || a.date === mDate)
                );
                const hasDuplicate = existingOverrides.some((o: any) =>
                    o.student_id === sid && o.missed_session_date === mDate
                );

                if ((hasLeave || hasExcused) && !hasDuplicate) {
                    eligibleMakeupStudents.add(sid);
                }
            }
        }
    }

    return studentIds.map(studentId => {
        const rawMissedDate = studentMissedDates?.[studentId] || null;
        const isEligibleMakeup = creditTreatment === 'makeup' && eligibleMakeupStudents.has(studentId);
        const effectiveCreditTreatment: SpecialSessionCreditTreatment =
            creditTreatment === 'makeup'
                ? (isEligibleMakeup ? 'makeup' : 'complimentary')
                : creditTreatment;
        const effectiveMissedDate = isEligibleMakeup ? rawMissedDate : null;

        const reason = rawMissedDate
            ? `Special Session (${purpose === 'makeup' ? `Makeup for ${rawMissedDate}` : purpose.replace('_', ' ')}) [MissedDate:${rawMissedDate}][credit_treatment:${effectiveCreditTreatment}][purpose:${purpose}]`
            : `Special Session (${purpose.replace('_', ' ')}) [credit_treatment:${effectiveCreditTreatment}][purpose:${purpose}]`;

        return {
            student_id: studentId,
            target_classroom_id: targetClassroomId,
            override_date: overrideDate,
            credit_treatment: effectiveCreditTreatment,
            missed_session_date: effectiveMissedDate,
            reason
        };
    });
}

/**
 * Creates a Special Session using the canonical architecture:
 * 1. Shadow classroom row in `classrooms` (type: 'temporary', canonical ID)
 * 2. Record in `temporary_classes` with purpose, credit_treatment, lifecycle_status
 * 3. Authoritative participant overrides in `session_student_overrides` (no classroom_students mutation)
 * 4. Classroom notifications dispatched to teacher, selected students, and admins
 */
export async function createSpecialSession(
    supabaseClient: any,
    input: CreateSpecialSessionInput
) {
    const {
        name,
        description = '',
        teacherId,
        classDate,
        startTime,
        endTime,
        deliveryFormat = 'offline',
        purpose = 'makeup',
        selectedStudents = [],
        studentMissedDates = {}
    } = input;

    if (!name?.trim()) throw new Error('Session name is required.');
    if (!teacherId) throw new Error('An instructor/teacher must be assigned.');
    if (!classDate) throw new Error('Session date is required.');
    if (!startTime || !endTime) throw new Error('Start and end times are required.');
    if (endTime <= startTime) throw new Error('End time must be after start time.');

    const creditTreatment = input.creditTreatment || getDefaultCreditTreatment(purpose);
    const finalDescription = serializeClassroomDescription(description || 'Special session', deliveryFormat, input.meetingLink);

    // 1. Create shadow classroom
    const { data: classroom, error: classError } = await supabaseClient
        .from('classrooms')
        .insert([{
            teacher_id: teacherId,
            name: name.trim(),
            description: finalDescription,
            type: 'temporary',
            status: 'active'
        }])
        .select()
        .single();

    if (classError) throw classError;

    // 2. Create Special Session in temporary_classes
    const tempPayload: any = {
        teacher_id: teacherId,
        classroom_id: classroom.id,
        title: name.trim(),
        class_date: classDate,
        start_time: startTime,
        end_time: endTime,
        purpose,
        lifecycle_status: 'scheduled',
        credit_treatment: creditTreatment
    };

    let { data: tempClass, error: tempError } = await supabaseClient
        .from('temporary_classes')
        .insert([tempPayload])
        .select()
        .single();

    // Graceful fallback if database does not yet have dedicated metadata columns
    if (tempError && (tempError.code === '42703' || tempError.message?.includes('does not exist') || tempError.code === 'PGRST204')) {
        const fallbackPayload = {
            teacher_id: teacherId,
            classroom_id: classroom.id,
            title: name.trim(),
            class_date: classDate,
            start_time: startTime,
            end_time: endTime
        };
        const retryResult = await supabaseClient
            .from('temporary_classes')
            .insert([fallbackPayload])
            .select()
            .single();
        tempClass = retryResult.data;
        tempError = retryResult.error;
    }

    if (tempError) throw tempError;

    // 3. Assign Students to Special Session in session_student_overrides
    if (selectedStudents.length > 0) {
        const studentInserts = await resolveStudentOverridePayloads(
            supabaseClient,
            selectedStudents,
            classroom.id,
            classDate,
            purpose,
            creditTreatment,
            studentMissedDates
        );

        let { error: tempAssignmentError } = await supabaseClient
            .from('session_student_overrides')
            .insert(studentInserts);

        // Graceful fallback if credit_treatment / missed_session_date columns do not exist yet
        if (tempAssignmentError && (tempAssignmentError.code === '42703' || tempAssignmentError.message?.includes('does not exist') || tempAssignmentError.code === 'PGRST204')) {
            const fallbackStudentInserts = studentInserts.map(row => ({
                student_id: row.student_id,
                target_classroom_id: row.target_classroom_id,
                override_date: row.override_date,
                reason: row.reason
            }));
            const retryAssign = await supabaseClient
                .from('session_student_overrides')
                .insert(fallbackStudentInserts);
            tempAssignmentError = retryAssign.error;
        }

        if (tempAssignmentError) throw tempAssignmentError;
    }

    // Invalidate stale dashboard/classrooms caches so "Today's Classes" and rosters immediately reflect the new session
    if (typeof window !== 'undefined') {
        try {
            localStorage.removeItem('kfa_classrooms_cache');
            localStorage.removeItem('kfa_admin_dashboard_cache');
        } catch {
            // ignore storage errors
        }
    }

    // 4. Dispatch Notifications
    try {
        const { data: admins } = await supabaseClient
            .from('users')
            .select('id')
            .eq('role', 'admin')
            .eq('status', 'active');

        const adminIds = (admins || []).map((a: any) => a.id);
        const recipientIds = Array.from(new Set([
            teacherId,
            ...selectedStudents,
            ...adminIds
        ])).filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

        if (recipientIds.length > 0) {
            const { data: teacherProfile } = await supabaseClient
                .from('users')
                .select('name')
                .eq('id', teacherId)
                .maybeSingle();

            const teacherName = teacherProfile?.name || 'Teacher';
            const purposeLabel = purpose.replace('_', ' ');
            const title = `New Special Session: ${name.trim()}`;
            const message = `A new special session "${name.trim()}" (${purposeLabel}) has been scheduled for ${classDate} from ${formatTime12hr(startTime)} to ${formatTime12hr(endTime)} with teacher ${teacherName}.`;

            await sendClassroomNotification({
                teacherId,
                recipients: [],
                title,
                message,
                studentIds: recipientIds
            });
        }
    } catch (notifyErr) {
        console.error('Error sending creation notifications:', notifyErr);
    }

    return {
        success: true,
        classroom,
        tempClass
    };
}

/**
 * Updates a Special Session's metadata and student overrides using canonical classroomId
 */
export async function updateSpecialSession(
    supabaseClient: any,
    input: UpdateSpecialSessionInput
) {
    const { classroomId } = input;
    if (!classroomId) throw new Error('Classroom ID is required.');

    // 1. Update classroom row if name or description or delivery format changed
    if (input.name !== undefined || input.description !== undefined || input.deliveryFormat !== undefined || input.meetingLink !== undefined) {
        const updates: any = {};
        if (input.name !== undefined) updates.name = input.name.trim();

        if (input.description !== undefined || input.deliveryFormat !== undefined || input.meetingLink !== undefined) {
            // Fetch current classroom description if partial update to preserve existing tags
            let currentDesc = input.description;
            let currentFormat = input.deliveryFormat;
            let currentLink = input.meetingLink;

            if (currentDesc === undefined || currentFormat === undefined || currentLink === undefined) {
                const { data: existingClass } = await supabaseClient
                    .from('classrooms')
                    .select('description')
                    .eq('id', classroomId)
                    .maybeSingle();

                const meta = extractClassroomMetadata(existingClass?.description || '');
                if (currentDesc === undefined) currentDesc = meta.cleanDescription;
                if (currentFormat === undefined) currentFormat = meta.deliveryFormat;
                if (currentLink === undefined) currentLink = meta.reusableMeetingLink;
            }

            updates.description = serializeClassroomDescription(currentDesc || '', currentFormat, currentLink);
        }

        if (Object.keys(updates).length > 0) {
            const { error: classErr } = await supabaseClient
                .from('classrooms')
                .update(updates)
                .eq('id', classroomId);
            if (classErr) throw classErr;
        }
    }

    // 2. Update temporary_classes metadata
    const tempUpdates: any = {};
    if (input.name !== undefined) tempUpdates.title = input.name.trim();
    if (input.teacherId !== undefined) tempUpdates.teacher_id = input.teacherId;
    if (input.classDate !== undefined) tempUpdates.class_date = input.classDate;
    if (input.startTime !== undefined) tempUpdates.start_time = input.startTime;
    if (input.endTime !== undefined) tempUpdates.end_time = input.endTime;
    if (input.purpose !== undefined) tempUpdates.purpose = input.purpose;
    if (input.creditTreatment !== undefined) tempUpdates.credit_treatment = input.creditTreatment;
    if (input.lifecycleStatus !== undefined) tempUpdates.lifecycle_status = input.lifecycleStatus;

    if (Object.keys(tempUpdates).length > 0) {
        let { error: tempErr } = await supabaseClient
            .from('temporary_classes')
            .update(tempUpdates)
            .eq('classroom_id', classroomId);

        // Fallback if missing dedicated columns
        if (tempErr && (tempErr.code === '42703' || tempErr.message?.includes('does not exist') || tempErr.code === 'PGRST204')) {
            const fallbackUpdates: any = {};
            if (tempUpdates.title) fallbackUpdates.title = tempUpdates.title;
            if (tempUpdates.teacher_id) fallbackUpdates.teacher_id = tempUpdates.teacher_id;
            if (tempUpdates.class_date) fallbackUpdates.class_date = tempUpdates.class_date;
            if (tempUpdates.start_time) fallbackUpdates.start_time = tempUpdates.start_time;
            if (tempUpdates.end_time) fallbackUpdates.end_time = tempUpdates.end_time;

            if (Object.keys(fallbackUpdates).length > 0) {
                const retry = await supabaseClient
                    .from('temporary_classes')
                    .update(fallbackUpdates)
                    .eq('classroom_id', classroomId);
                tempErr = retry.error;
            }
        }
        if (tempErr) throw tempErr;
    }

    // 3. Update student overrides if selectedStudents is provided
    if (input.selectedStudents !== undefined) {
        // Fetch existing session overrides to safely preserve completed/forfeited history
        const { data: existingOverrides } = await supabaseClient
            .from('session_student_overrides')
            .select('id, student_id, booking_status')
            .eq('target_classroom_id', classroomId);

        const targetStudentSet = new Set(input.selectedStudents);
        // Only cancel scheduled overrides for students who were removed; never delete completed or forfeited
        for (const o of (existingOverrides || [])) {
            if (!targetStudentSet.has(o.student_id) && o.booking_status === 'scheduled') {
                try {
                    await supabaseClient.rpc('cancel_makeup_session', {
                        p_override_id: o.id,
                        p_reason: 'Removed from special session participants'
                    });
                } catch (cErr) {
                    await supabaseClient
                        .from('session_student_overrides')
                        .update({ booking_status: 'cancelled', reason: 'Removed from special session participants' })
                        .eq('id', o.id);
                }
            }
        }

        const existingStudentIds = new Set((existingOverrides || []).map((o: any) => o.student_id));
        const newStudentsToAdd = input.selectedStudents.filter(sid => !existingStudentIds.has(sid));

        if (newStudentsToAdd.length > 0) {
            const purpose = input.purpose || 'makeup';
            const creditTreatment = input.creditTreatment || getDefaultCreditTreatment(purpose);
            const studentMissedDates = input.studentMissedDates || {};
            const targetDate = input.classDate || new Date().toISOString().split('T')[0];

            const studentInserts = await resolveStudentOverridePayloads(
                supabaseClient,
                newStudentsToAdd,
                classroomId,
                targetDate,
                purpose,
                creditTreatment,
                studentMissedDates
            );

            let { error: insErr } = await supabaseClient
                .from('session_student_overrides')
                .insert(studentInserts);

            if (insErr && (insErr.code === '42703' || insErr.message?.includes('does not exist') || insErr.code === 'PGRST204')) {
                const fallbackInserts = studentInserts.map(row => ({
                    student_id: row.student_id,
                    target_classroom_id: row.target_classroom_id,
                    override_date: row.override_date,
                    reason: row.reason
                }));
                const retryIns = await supabaseClient
                    .from('session_student_overrides')
                    .insert(fallbackInserts);
                insErr = retryIns.error;
            }
            if (insErr) throw insErr;
        }
    }

    return { success: true };
}

/**
 * Soft cancels a Special Session without deleting records
 */
export async function cancelSpecialSession(
    supabaseClient: any,
    classroomId: string
) {
    if (!classroomId) throw new Error('Classroom ID is required.');

    let { error: tempErr } = await supabaseClient
        .from('temporary_classes')
        .update({ lifecycle_status: 'cancelled' })
        .eq('classroom_id', classroomId);

    if (tempErr && (tempErr.code === '42703' || tempErr.message?.includes('does not exist'))) {
        tempErr = null; // graceful fallback
    }
    if (tempErr) throw tempErr;

    const { error: classErr } = await supabaseClient
        .from('classrooms')
        .update({ status: 'archived' })
        .eq('id', classroomId);

    if (classErr) throw classErr;

    return { success: true };
}

/**
 * Marks a Special Session as completed
 */
export async function completeSpecialSession(
    supabaseClient: any,
    classroomId: string
) {
    if (!classroomId) throw new Error('Classroom ID is required.');

    let { error: tempErr } = await supabaseClient
        .from('temporary_classes')
        .update({ lifecycle_status: 'completed' })
        .eq('classroom_id', classroomId);

    if (tempErr && (tempErr.code === '42703' || tempErr.message?.includes('does not exist'))) {
        tempErr = null; // graceful fallback
    }
    if (tempErr) throw tempErr;

    const { error: classErr } = await supabaseClient
        .from('classrooms')
        .update({ status: 'archived' })
        .eq('id', classroomId);

    if (classErr) throw classErr;

    return { success: true };
}
