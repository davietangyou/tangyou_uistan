import { SYMPTOM_TAGS } from "./constants";
import { glucoseStatsRangeStart } from "./glucoseTrend";
export function symptomOverview(records, range, todayStart) {
    const start = glucoseStatsRangeStart(range, todayStart);
    const end = new Date(todayStart);
    end.setDate(end.getDate() + 1);
    const symptoms = records.filter((record) => record.symptoms.length > 0);
    const inRange = symptoms.filter((record) => record.timestamp >= start && record.timestamp < end.getTime());
    const tally = new Map();
    for (const record of inRange) for (const name of record.symptoms) tally.set(name, (tally.get(name) ?? 0) + 1);
    const order = (name) => {
        const index = SYMPTOM_TAGS.indexOf(name);
        return index < 0 ? SYMPTOM_TAGS.length : index;
    };
    const counts = [...tally].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]) || a[0].localeCompare(b[0], "zh-Hant"));
    return {
        recordCount: inRange.length,
        counts,
        recent: [...symptoms].sort((a, b) => b.timestamp - a.timestamp).slice(0, 2),
    };
}
