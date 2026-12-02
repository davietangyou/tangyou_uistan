export const HBA1C_GAUGE_MAX = 15;
export const HBA1C_GUIDELINE_NOTE =
    "參考香港《糖尿病參考概覽》：一般成人目標多為 < 7.0%，長者或伴多種長期病者多為 7.0–8.5%，個別目標請以醫生建議為準。";
export const HBA1C_STATUS = {
    low: {
        label: "數值偏低（用藥／打針長者請留意低血糖風險）",
        shortLabel: "數值偏低（留意低血糖風險）",
        color: "#8A5100",
        arc: "#F5A623",
        surface: "#FFF0D6",
    },
    ideal: {
        label: "控制理想",
        shortLabel: "控制理想",
        color: "#206A3D",
        arc: "#52C07A",
        surface: "#E3F0E5",
    },
    acceptable: {
        label: "長者常見目標範圍／尚可",
        shortLabel: "長者常見目標範圍／尚可",
        color: "#8A5100",
        arc: "#F5A623",
        surface: "#FFF0D6",
    },
    high: {
        label: "偏高（建議覆診與醫生商討）",
        shortLabel: "偏高（建議覆診與醫生商討）",
        color: "#AE3431",
        arc: "#E05A4E",
        surface: "#FBE9E7",
    },
};
export function hba1cStatus(value) {
    if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
    if (value < 6) return "low";
    if (value < 7) return "ideal";
    if (value <= 8.5) return "acceptable";
    return "high";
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
