import test from 'node:test';
import assert from 'node:assert/strict';
import createJiti from 'jiti';

const jiti = createJiti(import.meta.url);

const {
    isSessionEnded,
    derivePendingAttendanceSessions,
    calculatePendingSummary,
    filterPendingSessions
} = jiti('../src/lib/attendance-pending.ts');

test('1. Past class — all attendance marked → NOT shown as pending', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-1', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active', join_date: '2026-08-01' } },
            { classroom_id: 'cls-1', student_id: 'st-2', joined_at: '2026-08-01', users: { name: 'Saransh', status: 'active', join_date: '2026-08-01' } }
        ],
        sessionOverrides: [],
        attendanceRows: [
            { student_id: 'st-1', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' },
            { student_id: 'st-2', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' }
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'No sessions should be pending when all students are marked');
});

test('2. Past class — one student missing attendance → only that student shown', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-1', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active', join_date: '2026-08-01' } },
            { classroom_id: 'cls-1', student_id: 'st-2', joined_at: '2026-08-01', users: { name: 'Saransh', status: 'active', join_date: '2026-08-01' } }
        ],
        sessionOverrides: [],
        attendanceRows: [
            { student_id: 'st-1', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' }
            // st-2 Saransh has no attendance status
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].classroomId, 'cls-1');
    assert.equal(result[0].pendingStudents.length, 1);
    assert.equal(result[0].pendingStudents[0].studentId, 'st-2');
    assert.equal(result[0].pendingStudents[0].studentName, 'Saransh');
    assert.equal(result[0].markedCount, 1);
    assert.equal(result[0].totalExpectedCount, 2);
});

test('3. Past class — entire attendance forgotten → all expected students shown', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-1', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active', join_date: '2026-08-01' } },
            { classroom_id: 'cls-1', student_id: 'st-2', joined_at: '2026-08-01', users: { name: 'Saransh', status: 'active', join_date: '2026-08-01' } }
        ],
        sessionOverrides: [],
        attendanceRows: [], // completely forgotten
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].markedCount, 0);
    assert.equal(result[0].pendingStudents.length, 2);
    assert.deepEqual(result[0].pendingStudents.map(s => s.studentName), ['Rahul', 'Saransh']);
});

test('4. Future class → NOT shown as pending', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-10-01',
        toDate: '2026-10-05',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [{ classroom_id: 'cls-1', student_id: 'st-1', users: { name: 'Rahul', status: 'active' } }],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Future classes must never appear in pending attendance');
});

test('5. Today class before end time → NOT shown', () => {
    // Current time is 15:30 (3:30 PM), class is 17:00 - 18:00 (5 PM - 6 PM)
    const fixedNow = new Date('2026-09-30T15:30:00');
    assert.equal(isSessionEnded('2026-09-30', '18:00:00', fixedNow), false);

    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-30',
        toDate: '2026-09-30',
        classrooms: [{ id: 'cls-today', name: 'Wednesday Slot 1' }],
        batchSchedules: [{ classroom_id: 'cls-today', day_of_week: 3, start_time: '17:00:00', end_time: '18:00:00' }],
        temporaryClasses: [],
        permanentStudents: [{ classroom_id: 'cls-today', student_id: 'st-1', users: { name: 'Rahul', status: 'active' } }],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Ongoing or upcoming today classes must not appear pending');
});

test('6. Today class after end time → pending students shown', () => {
    // Current time is 18:30 (6:30 PM), class was 17:00 - 18:00 (5 PM - 6 PM)
    const fixedNow = new Date('2026-09-30T18:30:00');
    assert.equal(isSessionEnded('2026-09-30', '18:00:00', fixedNow), true);

    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-30',
        toDate: '2026-09-30',
        classrooms: [{ id: 'cls-today', name: 'Wednesday Slot 1' }],
        batchSchedules: [{ classroom_id: 'cls-today', day_of_week: 3, start_time: '17:00:00', end_time: '18:00:00' }],
        temporaryClasses: [],
        permanentStudents: [{ classroom_id: 'cls-today', student_id: 'st-1', users: { name: 'Rahul', status: 'active' } }],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].pendingStudents[0].studentName, 'Rahul');
});

test('7. Student joined after historical class date → NOT shown as pending for earlier class', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    // Prasanna Prabhu joined on 2026-09-26
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-1', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active', join_date: '2026-08-01' } },
            { classroom_id: 'cls-1', student_id: 'st-2', joined_at: '2026-08-01', users: { name: 'Saransh', status: 'active', join_date: '2026-08-01' } },
            { classroom_id: 'cls-1', student_id: 'st-3', joined_at: '2026-09-26', users: { name: 'Prasanna', status: 'active', join_date: '2026-09-26' } }
        ],
        sessionOverrides: [],
        attendanceRows: [
            { student_id: 'st-1', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' },
            { student_id: 'st-2', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' }
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Prasanna must not be considered pending on 19 Sept because he joined on 26 Sept');
});

test('8. Attendance covered via on_behalf_of_date → NOT pending on original scheduled date', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    // 29 Aug class was taken on behalf of 12 Sept
    // Student A & B attended on 29 Aug with on_behalf_of_date = 2026-09-12
    // Student C was not marked on 29 Aug
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-12',
        toDate: '2026-09-12',
        classrooms: [{ id: 'cls-sat-1', name: 'Saturday Slot 1' }],
        batchSchedules: [{ classroom_id: 'cls-sat-1', day_of_week: 6, start_time: '08:00:00', end_time: '09:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat-1', student_id: 'st-A', joined_at: '2026-08-01', users: { name: 'Snigdha', status: 'active' } },
            { classroom_id: 'cls-sat-1', student_id: 'st-B', joined_at: '2026-08-01', users: { name: 'Paramasivam', status: 'active' } },
            { classroom_id: 'cls-sat-1', student_id: 'st-C', joined_at: '2026-08-01', users: { name: 'Divya', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [], // No physical attendance marked on 12 Sept
        coveredAttendanceRows: [
            // Marked on 29 Aug on behalf of 12 Sept
            { student_id: 'st-A', classroom_id: 'cls-sat-1', date: '2026-08-29', on_behalf_of_date: '2026-09-12', status: 'present' },
            { student_id: 'st-B', classroom_id: 'cls-sat-1', date: '2026-08-29', on_behalf_of_date: '2026-09-12', status: 'present' }
        ],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].markedCount, 2, 'Snigdha and Paramasivam were covered on behalf of 12 Sept');
    assert.equal(result[0].pendingStudents.length, 1, 'Only Divya should be pending');
    assert.equal(result[0].pendingStudents[0].studentName, 'Divya');
});

test('9. Mapped ABSENT/LATE/EXCUSED via on_behalf_of_date → considered marked, NOT pending', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-12',
        toDate: '2026-09-12',
        classrooms: [{ id: 'cls-sat-1', name: 'Saturday Slot 1' }],
        batchSchedules: [{ classroom_id: 'cls-sat-1', day_of_week: 6, start_time: '08:00:00', end_time: '09:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat-1', student_id: 'st-A', joined_at: '2026-08-01', users: { name: 'Snigdha', status: 'active' } },
            { classroom_id: 'cls-sat-1', student_id: 'st-B', joined_at: '2026-08-01', users: { name: 'Paramasivam', status: 'active' } },
            { classroom_id: 'cls-sat-1', student_id: 'st-C', joined_at: '2026-08-01', users: { name: 'Divya', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [
            { student_id: 'st-A', classroom_id: 'cls-sat-1', date: '2026-08-29', on_behalf_of_date: '2026-09-12', status: 'present' },
            { student_id: 'st-B', classroom_id: 'cls-sat-1', date: '2026-08-29', on_behalf_of_date: '2026-09-12', status: 'late' },
            { student_id: 'st-C', classroom_id: 'cls-sat-1', date: '2026-08-29', on_behalf_of_date: '2026-09-12', status: 'absent' }
        ],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'All 3 had finalized status on 29 Aug on behalf of 12 Sept (present, late, absent)');
});

test('10. Guest / makeup / session override → included in expected roster and identified if unmarked', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-1', name: 'Saturday Slot 5' }],
        batchSchedules: [{ classroom_id: 'cls-1', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-1', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active' } }
        ],
        sessionOverrides: [
            // Guest makeup student
            { target_classroom_id: 'cls-1', student_id: 'st-guest', override_date: '2026-09-19', missed_session_date: '2026-09-12', users: { name: 'Guest Student', status: 'active' } }
        ],
        attendanceRows: [
            { student_id: 'st-1', classroom_id: 'cls-1', date: '2026-09-19', status: 'present' }
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].totalExpectedCount, 2);
    assert.equal(result[0].markedCount, 1);
    assert.equal(result[0].pendingStudents.length, 1);
    assert.equal(result[0].pendingStudents[0].studentName, 'Guest Student');
    assert.equal(result[0].pendingStudents[0].isMakeup, true);
});

test('11. Cancelled session → NOT shown', () => {
    const fixedNow = new Date('2026-09-30T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-09-19',
        toDate: '2026-09-19',
        classrooms: [{ id: 'cls-cancelled', name: 'Cancelled Class', lifecycle_status: 'cancelled' }],
        batchSchedules: [{ classroom_id: 'cls-cancelled', day_of_week: 6, start_time: '12:00:00', end_time: '13:00:00' }],
        temporaryClasses: [
            { id: 'tc-cancelled', title: 'Cancelled Special Session', class_date: '2026-09-19', start_time: '14:00:00', end_time: '15:00:00', lifecycle_status: 'cancelled' }
        ],
        permanentStudents: [{ classroom_id: 'cls-cancelled', student_id: 'st-1', users: { name: 'Rahul', status: 'active' } }],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Cancelled sessions must not appear in pending attendance');
});

test('12. calculatePendingSummary and filtering', () => {
    const sessions = [
        {
            sessionKey: 'cls-1_2026-09-12',
            classroomId: 'cls-1',
            classroomName: 'Batch 1',
            date: '2026-09-12',
            startTime: '10:00:00',
            endTime: '11:00:00',
            timeFormatted: '10:00 AM – 11:00 AM',
            isTemporary: false,
            pendingStudents: [
                { studentId: 'st-1', studentName: 'Alice' },
                { studentId: 'st-2', studentName: 'Bob' }
            ],
            markedCount: 0,
            totalExpectedCount: 2
        },
        {
            sessionKey: 'cls-2_2026-09-19',
            classroomId: 'cls-2',
            classroomName: 'Batch 2',
            date: '2026-09-19',
            startTime: '12:00:00',
            endTime: '13:00:00',
            timeFormatted: '12:00 PM – 1:00 PM',
            isTemporary: false,
            pendingStudents: [
                { studentId: 'st-3', studentName: 'Charlie' }
            ],
            markedCount: 2,
            totalExpectedCount: 3
        }
    ];

    const summary = calculatePendingSummary(sessions);
    assert.equal(summary.totalPendingStudents, 3);
    assert.equal(summary.affectedClassesCount, 2);
    assert.equal(summary.oldestPendingDate, '2026-09-12');

    // Filter 'unmarked' (markedCount === 0)
    const unmarked = filterPendingSessions(sessions, 'unmarked');
    assert.equal(unmarked.length, 1);
    assert.equal(unmarked[0].classroomId, 'cls-1');

    // Filter 'partial' (markedCount > 0)
    const partial = filterPendingSessions(sessions, 'partial');
    assert.equal(partial.length, 1);
    assert.equal(partial[0].classroomId, 'cls-2');

    // Filter by student search query 'bob'
    const bobOnly = filterPendingSessions(sessions, 'all', 'bob');
    assert.equal(bobOnly.length, 1);
    assert.equal(bobOnly[0].pendingStudents.length, 1);
    assert.equal(bobOnly[0].pendingStudents[0].studentName, 'Bob');
});

test('13. BR-23: Holiday with No Alternative Class -> NEVER shown as pending', () => {
    const fixedNow = new Date('2026-11-10T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-11-01',
        toDate: '2026-11-10',
        classrooms: [{ id: 'cls-sat', name: 'Saturday Flute Batch' }],
        batchSchedules: [{ classroom_id: 'cls-sat', day_of_week: 6, start_time: '10:00:00', end_time: '11:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        classroomHolidays: [
            {
                id: 'hol-no-alt',
                classroom_id: 'cls-sat',
                holiday_date: '2026-11-07',
                holiday_type: 'no_alternative',
                reason: 'Diwali Holiday',
                status: 'active'
            }
        ],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Holiday with no_alternative must never appear in pending attendance');
});

test('14. BR-22: Holiday with Alternative Pending -> shown in pending with alternativeStatus = not_scheduled', () => {
    const fixedNow = new Date('2026-11-10T16:00:00Z');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-11-01',
        toDate: '2026-11-10',
        classrooms: [{ id: 'cls-sat', name: 'Saturday Flute Batch' }],
        batchSchedules: [{ classroom_id: 'cls-sat', day_of_week: 6, start_time: '10:00:00', end_time: '11:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        classroomHolidays: [
            {
                id: 'hol-alt-pend',
                classroom_id: 'cls-sat',
                holiday_date: '2026-11-07',
                holiday_type: 'alternative_pending',
                reason: 'Teacher concert; replacement TBD',
                status: 'active'
            }
        ],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 1);
    assert.ok(result[0].holidayInfo, 'Session must carry holidayInfo');
    assert.equal(result[0].holidayInfo.holidayType, 'alternative_pending');
    assert.equal(result[0].holidayInfo.alternativeStatus, 'not_scheduled');
    assert.equal(result[0].pendingStudents.length, 1);
});

test('15. BR-22: Holiday with Alternative Scheduled -> pending until alternative attendance is marked, then cleared', () => {
    const fixedNow = new Date('2026-11-10T16:00:00Z');
    const baseParams = {
        fromDate: '2026-11-01',
        toDate: '2026-11-10',
        classrooms: [{ id: 'cls-sat', name: 'Saturday Flute Batch' }],
        batchSchedules: [{ classroom_id: 'cls-sat', day_of_week: 6, start_time: '10:00:00', end_time: '11:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat', student_id: 'st-1', joined_at: '2026-08-01', users: { name: 'Rahul', status: 'active' } },
            { classroom_id: 'cls-sat', student_id: 'st-2', joined_at: '2026-08-01', users: { name: 'Saransh', status: 'active' } }
        ],
        sessionOverrides: [],
        classroomHolidays: [
            {
                id: 'hol-alt-sched',
                classroom_id: 'cls-sat',
                holiday_date: '2026-11-07',
                holiday_type: 'alternative_scheduled',
                alternative_date: '2026-11-05',
                alternative_start_time: '18:00:00',
                alternative_end_time: '19:00:00',
                reason: 'Saturday class moved to Thursday',
                status: 'active'
            }
        ],
        referenceNow: fixedNow
    };

    // Before marking alternative class attendance -> shown as pending with alternativeStatus = 'attendance_pending'
    const unmarkedResult = derivePendingAttendanceSessions({
        ...baseParams,
        attendanceRows: [],
        coveredAttendanceRows: []
    });
    assert.equal(unmarkedResult.length, 1);
    assert.equal(unmarkedResult[0].holidayInfo?.alternativeStatus, 'attendance_pending');
    assert.equal(unmarkedResult[0].holidayInfo?.alternativeDate, '2026-11-05');
    assert.equal(unmarkedResult[0].pendingStudents.length, 2);

    // After marking alternative class attendance for all students -> cleared from pending!
    const markedResult = derivePendingAttendanceSessions({
        ...baseParams,
        attendanceRows: [
            { student_id: 'st-1', classroom_id: 'cls-sat', date: '2026-11-05', on_behalf_of_date: '2026-11-07', status: 'present' },
            { student_id: 'st-2', classroom_id: 'cls-sat', date: '2026-11-05', on_behalf_of_date: '2026-11-07', status: 'absent' }
        ],
        coveredAttendanceRows: []
    });
    assert.equal(markedResult.length, 0, 'Once alternative class is scheduled AND attendance is marked, session must not be pending');
});

test('16. Student rescheduled out to another slot (missed_session_date / [MissedDate:...]) → NOT shown as pending', () => {
    const fixedNow = new Date('2026-12-17T07:13:00+05:30');
    const base = {
        fromDate: '2026-12-15',
        toDate: '2026-12-17',
        classrooms: [
            { id: 'cls-tue', name: 'Tuesday Slot 3 (Online - 7:30 PM)' },
            { id: 'cls-fri', name: 'Friday Slot 2 (Online - 8 AM)' }
        ],
        batchSchedules: [
            { classroom_id: 'cls-tue', day_of_week: 2, start_time: '19:30:00', end_time: '20:30:00' }
        ],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-tue', student_id: 'st-kruthika', joined_at: '2026-08-01', users: { name: 'Kruthika', status: 'active' } },
            { classroom_id: 'cls-tue', student_id: 'st-manve', joined_at: '2026-08-01', users: { name: 'Manvethakshai', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [
            { student_id: 'st-manve', classroom_id: 'cls-tue', date: '2026-12-15', status: 'present' }
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    };

    // Rescheduled out via missed_session_date to Friday 18 Dec (outside toDate)
    const viaMissedDateCol = derivePendingAttendanceSessions({
        ...base,
        rescheduledOutOverrides: [
            {
                student_id: 'st-kruthika',
                target_classroom_id: 'cls-fri',
                override_date: '2026-12-18',
                missed_session_date: '2026-12-15',
                booking_status: 'confirmed',
                created_at: '2026-12-15T10:00:00Z'
            }
        ]
    });
    assert.equal(viaMissedDateCol.length, 0, 'Rescheduled-out student must not be flagged as attendance pending');

    // Rescheduled out via [MissedDate:YYYY-MM-DD] tag in reason
    const viaReasonTag = derivePendingAttendanceSessions({
        ...base,
        rescheduledOutOverrides: [
            {
                student_id: 'st-kruthika',
                target_classroom_id: 'cls-fri',
                override_date: '2026-12-18',
                missed_session_date: null,
                reason: '[MissedDate:2026-12-15] Rescheduled makeup session',
                booking_status: 'confirmed',
                created_at: '2026-12-15T10:00:00Z'
            }
        ]
    });
    assert.equal(viaReasonTag.length, 0, 'Rescheduled-out student tagged in reason must not be flagged as pending');

    // Cancelled override should NOT excuse the student
    const cancelledOverride = derivePendingAttendanceSessions({
        ...base,
        rescheduledOutOverrides: [
            {
                student_id: 'st-kruthika',
                target_classroom_id: 'cls-fri',
                override_date: '2026-12-18',
                missed_session_date: '2026-12-15',
                booking_status: 'cancelled',
                created_at: '2026-12-15T10:00:00Z'
            }
        ]
    });
    assert.equal(cancelledOverride.length, 1, 'Cancelled reschedule must still show student as pending');
    assert.equal(cancelledOverride[0].pendingStudents[0].studentId, 'st-kruthika');

    // Superseded by a newer incoming override back into the same class -> still pending
    const superseded = derivePendingAttendanceSessions({
        ...base,
        sessionOverrides: [
            {
                student_id: 'st-kruthika',
                target_classroom_id: 'cls-tue',
                override_date: '2026-12-15',
                booking_status: 'confirmed',
                created_at: '2026-12-15T12:00:00Z',
                users: { name: 'Kruthika', status: 'active' }
            }
        ],
        rescheduledOutOverrides: [
            {
                student_id: 'st-kruthika',
                target_classroom_id: 'cls-fri',
                override_date: '2026-12-18',
                missed_session_date: '2026-12-15',
                booking_status: 'confirmed',
                created_at: '2026-12-15T10:00:00Z'
            }
        ]
    });
    assert.equal(superseded.length, 1, 'Reschedule superseded by newer incoming override must still be pending');
    assert.equal(superseded[0].pendingStudents[0].studentId, 'st-kruthika');
});

test('17. Student with approved leave request → counted as excused, NOT shown as pending', () => {
    const fixedNow = new Date('2026-12-17T07:13:00+05:30');
    const result = derivePendingAttendanceSessions({
        fromDate: '2026-12-15',
        toDate: '2026-12-17',
        classrooms: [{ id: 'cls-tue', name: 'Tuesday Slot 3 (Online - 7:30 PM)' }],
        batchSchedules: [{ classroom_id: 'cls-tue', day_of_week: 2, start_time: '19:30:00', end_time: '20:30:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-tue', student_id: 'st-kruthika', joined_at: '2026-08-01', users: { name: 'Kruthika', status: 'active' } },
            { classroom_id: 'cls-tue', student_id: 'st-manve', joined_at: '2026-08-01', users: { name: 'Manvethakshai', status: 'active' } }
        ],
        sessionOverrides: [],
        approvedLeaves: [
            { student_id: 'st-kruthika', classroom_id: 'cls-tue', class_date: '2026-12-15', status: 'approved' }
        ],
        attendanceRows: [
            { student_id: 'st-manve', classroom_id: 'cls-tue', date: '2026-12-15', status: 'present' }
        ],
        coveredAttendanceRows: [],
        referenceNow: fixedNow
    });

    assert.equal(result.length, 0, 'Approved leave must count student as marked/excused and not pending');
});

test('18. Partial & full per-student placement from alternative_pending holiday (3 students: 1 placed -> 2 pending; all 3 placed/covered -> cleared)', () => {
    const fixedNow = new Date('2026-11-10T16:00:00Z');
    const base = {
        fromDate: '2026-11-01',
        toDate: '2026-11-10',
        classrooms: [{ id: 'cls-sat', name: 'Saturday Flute Batch' }],
        batchSchedules: [{ classroom_id: 'cls-sat', day_of_week: 6, start_time: '10:00:00', end_time: '11:00:00' }],
        temporaryClasses: [],
        permanentStudents: [
            { classroom_id: 'cls-sat', student_id: 'st-1', joined_at: '2026-09-01', users: { name: 'Student 1', status: 'active' } },
            { classroom_id: 'cls-sat', student_id: 'st-2', joined_at: '2026-09-01', users: { name: 'Student 2', status: 'active' } },
            { classroom_id: 'cls-sat', student_id: 'st-3', joined_at: '2026-09-01', users: { name: 'Student 3', status: 'active' } }
        ],
        sessionOverrides: [],
        attendanceRows: [],
        coveredAttendanceRows: [],
        classroomHolidays: [
            {
                id: 'hol-partial-1',
                classroom_id: 'cls-sat',
                holiday_date: '2026-11-07',
                holiday_type: 'alternative_pending',
                alternative_date: null,
                reason: 'Class off, replacement pending',
                status: 'active'
            }
        ],
        referenceNow: fixedNow
    };

    // 1 of 3 students placed in another available classroom -> 1 marked/placed, 2 still pending
    const onePlaced = derivePendingAttendanceSessions({
        ...base,
        rescheduledOutOverrides: [
            {
                student_id: 'st-1',
                target_classroom_id: 'cls-sun',
                override_date: '2026-11-15',
                missed_session_date: '2026-11-07',
                booking_status: 'confirmed',
                created_at: '2026-11-08T10:00:00Z'
            }
        ]
    });
    assert.equal(onePlaced.length, 1);
    assert.equal(onePlaced[0].markedCount, 1);
    assert.equal(onePlaced[0].totalExpectedCount, 3);
    assert.deepEqual(onePlaced[0].pendingStudents.map(s => s.studentId), ['st-2', 'st-3']);

    // All 3 students individually placed or covered -> holiday clears from pending attendance
    const allResolved = derivePendingAttendanceSessions({
        ...base,
        rescheduledOutOverrides: [
            {
                student_id: 'st-1',
                target_classroom_id: 'cls-sun',
                override_date: '2026-11-15',
                missed_session_date: '2026-11-07',
                booking_status: 'confirmed',
                created_at: '2026-11-08T10:00:00Z'
            },
            {
                student_id: 'st-2',
                target_classroom_id: 'cls-tue',
                override_date: '2026-11-17',
                missed_session_date: '2026-11-07',
                booking_status: 'confirmed',
                created_at: '2026-11-08T11:00:00Z'
            }
        ],
        coveredAttendanceRows: [
            {
                student_id: 'st-3',
                classroom_id: 'cls-wed',
                date: '2026-11-11',
                on_behalf_of_date: '2026-11-07',
                status: 'present'
            }
        ]
    });
    assert.equal(allResolved.length, 0, 'Holiday with all 3 students individually placed/covered must clear from pending');
});
