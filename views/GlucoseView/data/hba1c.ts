export const HBA1C_GAUGE_MAX = 15;
export const HBA1C_STATUS = {
    excellent: {
        label: "非糖尿病/非常理想",
        shortLabel: "非常理想",
        color: "#166534",
        arc: "#22C55E",
        surface: "#DCFCE7",
    },
    ideal: {
        label: "控制良好",
        shortLabel: "控制良好",
        color: "#206A3D",
        arc: "#52C07A",
        surface: "#E3F0E5",
    },
    elevated: {
        label: "尚可",
        shortLabel: "尚可",
        color: "#8A5100",
        arc: "#F5A623",
        surface: "#FFF0D6",
    },
    high: {
        label: "偏高",
        shortLabel: "偏高",
        color: "#AE3431",
        arc: "#E05A4E",
        surface: "#FBE9E7",
    },
};
export function hba1cStatus(value) {
    if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
    return value < 6 ? "excellent" : value < 7 ? "ideal" : value < 8 ? "elevated" : "high";
}
export function validTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
export function localTime(date = new Date()) {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
export function localDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T12:00:00`);
    return Number.isFinite(date.getTime()) && localDate(date) === value;
}
export function validateHbA1c(value, date, today = localDate()) {
    return {
        value:
            !/^\d+(\.\d+)?$/.test(value.trim()) || !Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 100
                ? "請輸入大於 0、不超過 100 的百分比。"
                : "",
        date: !validDate(date) ? "請選擇有效的檢測日期。" : date > today ? "檢測日期不能在今天之後。" : "",
    };
}
