import type { MealTag, TimeType } from "./records";

export interface TimeSlot {
    id: string;
    label: string;
    timeType: TimeType;
    mealTag?: MealTag;
}
export const TIME_SLOTS: TimeSlot[] = [
    {
        id: "fasting",
        label: "起床空腹",
        timeType: "fasting",
    },
    {
        id: "preMeal",
        label: "午／晚餐前",
        timeType: "preMeal",
    },
    {
        id: "postMeal",
        label: "餐後 2 小時",
        timeType: "postMeal",
    },
    {
        id: "bedtime",
        label: "睡前",
        timeType: "bedtime",
    },
    {
        id: "random",
        label: "其他時段",
        timeType: "random",
    },
];
export function slotById(id) {
    return TIME_SLOTS.find((s) => s.id === id);
}
export function slotLabelFor(timeType, _mealTag?) {
    const byType = TIME_SLOTS.find((s) => s.timeType === timeType);
    return byType?.label ?? "其他時段";
}
export function glucoseStatus(value, timeType) {
    if (value < 4) return "low";
    const fastingLike = timeType === "fasting" || timeType === "preMeal";
    if (fastingLike) return value > 7 ? "high" : "ideal";
    return value > 10 ? "high" : "ideal";
}
export const STATUS_TEXT = {
    low: "偏低",
    ideal: "正常",
    high: "偏高",
};
export const GLUCOSE_GUIDELINE_NOTE =
    "參考香港《糖尿病參考概覽》：空腹／餐前 4.0–7.0、餐後 4.0–10.0 mmol/L（低於 4.0 需留意低血糖）。長者個別目標因身體狀況而異，請以醫生建議為準。";
export function suggestSlotId(hour) {
    if (hour >= 5 && hour < 9) return "fasting";
    if (hour >= 9 && hour < 11) return "postMeal";
    if (hour >= 11 && hour < 13) return "preMeal";
    if (hour >= 13 && hour < 15) return "postMeal";
    if (hour >= 15 && hour < 18) return "random";
    if (hour >= 18 && hour < 20) return "preMeal";
    if (hour >= 20 && hour < 22) return "postMeal";
    if (hour >= 22 || hour < 1) return "bedtime";
    return "random";
}
export const PRIMARY_RANGES = [
    {
        id: "7d",
        label: "近 7 天",
        days: 7,
    },
    {
        id: "30d",
        label: "近 30 天",
        days: 30,
    },
    {
        id: "3m",
        label: "近 3 個月",
        days: 90,
    },
];
export const SECONDARY_RANGES = [
    {
        id: "1y",
        label: "近 1 年",
        days: 365,
    },
    {
        id: "custom",
        label: "自訂範圍",
        days: null,
    },
];
export const DIET_TAGS = [
    "清淡少油",
    "多蔬菜／高纖",
    "白飯／澱粉主食",
    "茶餐廳／高油外賣",
    "低 GI 雜糧糙米",
    "水果甜品",
    "無糖茶飲",
    "少吃了一餐",
];
export const EXERCISE_TAGS = [
    "散步 20–30 分鐘",
    "深蹲／坐站 15–20 次",
    "太極／八段錦",
    "彈力帶／啞鈴肌力",
    "靠牆掌上壓／提踵",
    "慢跑／快走",
    "居家伸展操",
    "做家務／行樓梯",
    "今天沒有運動",
];
const LEGACY_LIFESTYLE_TAGS = {
    "多蔬菜／高纤": "多蔬菜／高纖",
    "白饭／淀粉主食": "白飯／澱粉主食",
    "茶餐厅／高油外卖": "茶餐廳／高油外賣",
    "低 GI 杂粮糙米": "低 GI 雜糧糙米",
    水果甜点: "水果甜品",
    无糖茶饮: "無糖茶飲",
    "散步 20–30 分钟": "散步 20–30 分鐘",
    "太极／八段锦": "太極／八段錦",
    "弹力带／哑铃肌力": "彈力帶／啞鈴肌力",
    "靠墙俯卧撑／提踵": "靠牆掌上壓／提踵",
    "做家务／走楼梯": "做家務／行樓梯",
    今天没有运动: "今天沒有運動",
};
export function lifestyleTagsForEditing(note?: string): string[] {
    return [
        ...new Set<string>(
            (note ?? "")
                .split("、")
                .filter(Boolean)
                .map((tag) => (Object.hasOwn(LEGACY_LIFESTYLE_TAGS, tag) ? LEGACY_LIFESTYLE_TAGS[tag] : tag)),
        ),
    ];
}
export const SYMPTOM_TAGS = ["頭暈", "冒冷汗", "心悸手震", "極度飢餓", "口乾口渴", "頻尿", "極度疲倦", "視力模糊", "噁心不適", "手腳發麻"];
