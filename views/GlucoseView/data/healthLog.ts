import { localDate, localTime } from "./hba1c";
export function groupHealthLog(glucose, hba1c, symptomFilter = null) {
    const entries = glucose
        .filter((record) => !symptomFilter || record.symptoms.includes(symptomFilter))
        .map((record) => ({
            ...record,
            kind: "glucose",
            date: localDate(new Date(record.timestamp)),
            time: localTime(new Date(record.timestamp)),
        }));
    if (!symptomFilter)
        entries.push(
            ...hba1c.map((record) => ({
                ...record,
                kind: "hba1c",
            })),
        );
    entries.sort(
        (a, b) =>
            b.date.localeCompare(a.date) ||
            (b.time || "").localeCompare(a.time || "") ||
            b.timestamp - a.timestamp ||
            `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`),
    );
    const groups = new Map();
    for (const entry of entries) {
        if (!groups.has(entry.date))
            groups.set(entry.date, {
                key: entry.date,
                date: entry.date,
                items: [],
            });
        groups.get(entry.date).items.push(entry);
    }
    return [...groups.values()];
}
