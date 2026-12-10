const displayDate = (date: string) => {
    const parts = date.split("-");
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : date.replace(/-/g, "/");
};
export function buildHbA1cTrendModel(records) {
    const points = records.map((record) => ({
        ts: new Date(record.date + "T" + (record.time || "12:00") + ":00").getTime(),
        value: Number(record.value),
    }));
    const dates = points.map((point) => point.ts);
    const values = points.map((point) => point.value);
    const recordDates = records.map((record) => record.date).sort();
    const day = 864e5;
    const domainStart = dates.length ? Math.min(...dates) - day : Date.now() - day;
    const domainEnd = dates.length ? Math.max(...dates) + day : Date.now();
    const yMin = values.length ? Math.max(0, Math.floor(Math.min(...values) - 1)) : 0;
    const yMax = values.length ? Math.min(100, Math.ceil(Math.max(...values) + 1)) : 10;
    const firstDate = recordDates[0];
    const lastDate = recordDates[recordDates.length - 1];
    return {
        points,
        domainStart,
        domainEnd,
        yMin,
        yMax,
        yTicks: [yMin, (yMin + yMax) / 2, yMax],
        xTicks: [...new Set<number>(dates)].sort((a, b) => a - b),
        dateRangeLabel: recordDates.length
            ? firstDate === lastDate
                ? displayDate(firstDate)
                : `${displayDate(firstDate)} 至 ${displayDate(lastDate)}`
            : "",
    };
}
