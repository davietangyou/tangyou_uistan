export function recordTimeDraft(saved, startAtNow, now = new Date()) {
    if (!startAtNow)
        return {
            ...saved,
        };
    const pad = (value) => String(value).padStart(2, "0");
    return {
        date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
}
