import { localDate } from "./hba1c";
import { dateRangeError } from "./dateRange";
export const DAY_PARTS = [
    {
        id: "fasting",
        label: "起床空腹",
        hours: "空腹",
    },
    {
        id: "preMeal",
        label: "午／晚餐前",
        hours: "餐前",
    },
    {
        id: "postMeal",
        label: "餐後 2 小時",
        hours: "餐後",
    },
    {
        id: "bedtimeOther",
        label: "睡前／其他",
        hours: "睡前／其他時段",
    },
];
export function shiftCalendarDate(date, days) {
    const value = new Date(`${date}T12:00:00`);
    value.setDate(value.getDate() + days);
    return localDate(value);
}
export function schedulePageForDate(today, date) {
    const ordinal = (value) => {
        const [year, month, day] = value.split("-").map(Number);
        return Date.UTC(year, month - 1, day) / 864e5;
    };
    return Math.max(0, Math.floor((ordinal(today) - ordinal(date)) / 7));
}
export function clinicalPartForTimeType(timeType?: string): "fasting" | "preMeal" | "postMeal" | "bedtimeOther" {
    if (timeType === "fasting" || timeType === "空腹") return "fasting";
    if (timeType === "preMeal" || timeType === "餐前") return "preMeal";
    if (timeType === "postMeal" || timeType === "餐後2小時") return "postMeal";
    return "bedtimeOther";
}
export function buildHealthSchedule(groups, today, page) {
    const end = shiftCalendarDate(today, -7 * Math.max(0, Math.floor(page)));
    return buildHealthScheduleRange(groups, shiftCalendarDate(end, -6), end);
}
export function calendarRangeDays(start, end) {
    if (dateRangeError(start, end)) return 0;
    return Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
}
function buildScheduleDay(date: string, rawItems: any[]) {
    const items = [...rawItems].sort(
        (a, b) =>
            (b.time || "").localeCompare(a.time || "") ||
            b.timestamp - a.timestamp ||
            `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`),
    );
    const readings = {
        fasting: [],
        preMeal: [],
        postMeal: [],
        bedtimeOther: [],
    };
    for (const item of items) {
        if (item.kind === "glucose" && item.value > 0) {
            readings[clinicalPartForTimeType(item.timeType)].push(item);
        }
    }
    const hba1cItems = items.filter((item) => item.kind === "hba1c");
    const symptomItems = items.filter((item) => item.kind === "glucose" && item.symptoms.length > 0);
    const hba1cValues = hba1cItems.map((item) => `${item.value}%`);
    const symptomNames = [...new Set<string>(symptomItems.flatMap((item) => item.symptoms))];
    return {
        date,
        readings,
        more: items.filter((item) => item.kind === "hba1c" || item.symptoms.length > 0),
        hba1cCount: hba1cItems.length,
        symptomCount: symptomItems.length,
        hba1cValues,
        symptomNames,
    };
}
export function buildHealthScheduleRange(groups, start, end) {
    const byDate = new Map<string, any[]>(groups.map((group) => [group.date, group.items]));
    return Array.from(
        {
            length: calendarRangeDays(start, end),
        },
        (_, offset) => {
            const date = shiftCalendarDate(end, -offset);
            return buildScheduleDay(date, byDate.get(date) ?? []);
        },
    );
}
export function buildRecordedScheduleDays(groups) {
    return groups
        .map((group) => buildScheduleDay(group.date, group.items ?? []))
        .filter((day) => !isScheduleDayEmpty(day));
}
export function isScheduleDayEmpty(day) {
    if (day.more.length > 0) return false;
    return DAY_PARTS.every((part) => (day.readings[part.id]?.length ?? 0) === 0);
}
export function groupScheduleRows(days) {
    const rows = [];
    let emptyRun = [];
    const flush = () => {
        if (emptyRun.length >= 2) {
            const endDate = emptyRun[0].date;
            const startDate = emptyRun[emptyRun.length - 1].date;
            rows.push({
                kind: "gap",
                id: `${startDate}..${endDate}`,
                startDate,
                endDate,
                days: emptyRun,
            });
        } else if (emptyRun.length === 1) {
            rows.push({
                kind: "day",
                day: emptyRun[0],
            });
        }
        emptyRun = [];
    };
    for (const day of days) {
        if (isScheduleDayEmpty(day)) {
            emptyRun.push(day);
        } else {
            flush();
            rows.push({
                kind: "day",
                day,
            });
        }
    }
    flush();
    return rows;
}

