/**
 * Canonical chronological sorting for classrooms across all tables, lists, and dropdowns.
 * Sorts by:
 *   1. Day of week (Monday=1 ... Sunday=7, unknown=99)
 *   2. Start time in 24-hour minutes (earliest AM -> latest PM, e.g. 7:00 AM before 5:30 PM)
 *   3. Name alphabetically as a deterministic tie-breaker
 */

const DAY_NAME_ORDER: [RegExp, number][] = [
    [/\bmonday\b|\bmon\b/i, 1],
    [/\btuesday\b|\btue\b|\btues\b/i, 2],
    [/\bwednesday\b|\bwed\b/i, 3],
    [/\bthursday\b|\bthu\b|\bthur\b|\bthurs\b/i, 4],
    [/\bfriday\b|\bfri\b/i, 5],
    [/\bsaturday\b|\bsat\b/i, 6],
    [/\bsunday\b|\bsun\b/i, 7],
];

export function parseTimeMinutes(timeStr?: string | null): number | null {
    if (!timeStr) return null;
    const trimmed = String(timeStr).trim();

    // 1. 12-hour format with AM/PM (e.g. "7:00 AM", "5:30 PM", "6.30pm", "7 am")
    const ampmMatch = trimmed.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i);
    if (ampmMatch) {
        let hours = parseInt(ampmMatch[1], 10);
        const minutes = parseInt(ampmMatch[2] || '0', 10);
        if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
        const period = ampmMatch[3].toLowerCase();
        if (period === 'pm' && hours < 12) hours += 12;
        if (period === 'am' && hours === 12) hours = 0;
        return hours * 60 + minutes;
    }

    // 2. 24-hour format (e.g. "07:00:00", "17:30", "18:30:00")
    const twentyFourMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (twentyFourMatch) {
        const hours = parseInt(twentyFourMatch[1], 10);
        const minutes = parseInt(twentyFourMatch[2], 10);
        if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
        return hours * 60 + minutes;
    }

    return null;
}

function parseDayOrderFromName(name?: string | null): number {
    if (!name) return 99;
    for (const [regex, order] of DAY_NAME_ORDER) {
        if (regex.test(name)) return order;
    }
    return 99;
}

function jsDayToMonSunOrder(jsDay: number): number {
    if (jsDay === 0) return 7; // Sunday last
    if (jsDay >= 1 && jsDay <= 6) return jsDay;
    return 99;
}

function parseDayOrderFromDate(dateStr?: string | null): number {
    if (!dateStr) return 99;
    const clean = String(dateStr).split('T')[0];
    const parts = clean.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return 99;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(d.getTime())) return 99;
    return jsDayToMonSunOrder(d.getDay());
}

export interface ClassroomScheduleLike {
    classroom_id: string;
    day_of_week: number;
    start_time?: string | null;
}

export function getClassroomChronologicalKey(
    room: any,
    schedulesByRoom?: Map<string, ClassroomScheduleLike[]>
): { dayOrder: number; startMinutes: number; name: string } {
    const name = String(room?.name || room?.title || '');
    const roomId = room?.id || room?.classroom_id;

    let dayOrder = parseDayOrderFromName(name);
    let startMinutes = parseTimeMinutes(name);

    // Check explicit schedule rows if provided
    const roomScheds = roomId && schedulesByRoom ? schedulesByRoom.get(roomId) : undefined;
    if (roomScheds && roomScheds.length > 0) {
        const sorted = [...roomScheds].sort((a, b) => {
            const dA = jsDayToMonSunOrder(a.day_of_week);
            const dB = jsDayToMonSunOrder(b.day_of_week);
            if (dA !== dB) return dA - dB;
            return (parseTimeMinutes(a.start_time) ?? 9999) - (parseTimeMinutes(b.start_time) ?? 9999);
        });
        const earliest = sorted[0];
        if (dayOrder === 99) {
            dayOrder = jsDayToMonSunOrder(earliest.day_of_week);
        }
        const schedMins = parseTimeMinutes(earliest.start_time);
        if (schedMins !== null) {
            startMinutes = schedMins;
        }
    }

    // Fallback to direct fields on room object (e.g. Today's Classes / Temp classes / BatchItem)
    if (dayOrder === 99 && typeof room?.day_of_week === 'number') {
        dayOrder = jsDayToMonSunOrder(room.day_of_week);
    }
    if (dayOrder === 99 && room?.class_date) {
        dayOrder = parseDayOrderFromDate(room.class_date);
    }
    if (startMinutes === null && room?.start_time) {
        startMinutes = parseTimeMinutes(room.start_time);
    }
    if (startMinutes === null && room?.schedule) {
        startMinutes = parseTimeMinutes(room.schedule);
    }

    return {
        dayOrder,
        startMinutes: startMinutes ?? 9999,
        name
    };
}

export function sortClassroomsChronologically<T>(
    rooms: T[],
    schedules?: ClassroomScheduleLike[]
): T[] {
    if (!Array.isArray(rooms) || rooms.length <= 1) return rooms ? [...rooms] : [];

    let schedulesByRoom: Map<string, ClassroomScheduleLike[]> | undefined;
    if (schedules && schedules.length > 0) {
        schedulesByRoom = new Map();
        for (const s of schedules) {
            if (!s?.classroom_id) continue;
            let list = schedulesByRoom.get(s.classroom_id);
            if (!list) {
                list = [];
                schedulesByRoom.set(s.classroom_id, list);
            }
            list.push(s);
        }
    }

    return [...rooms].sort((a, b) => {
        const keyA = getClassroomChronologicalKey(a, schedulesByRoom);
        const keyB = getClassroomChronologicalKey(b, schedulesByRoom);

        if (keyA.dayOrder !== keyB.dayOrder) return keyA.dayOrder - keyB.dayOrder;
        if (keyA.startMinutes !== keyB.startMinutes) return keyA.startMinutes - keyB.startMinutes;
        return keyA.name.localeCompare(keyB.name);
    });
}
