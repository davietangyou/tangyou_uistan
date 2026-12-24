/**
 * The 紀錄 tab works on the reference app's record model (numeric value,
 * timeType / mealTag ids). Storage keeps this app's shape (dia_glucose /
 * dia_hba1c, Chinese period names, string values) because the stored records
 * are what 問 AI sends to /api/gemini/*; that payload must not change. This
 * file is the only translation between the two.
 */
import type { GlucoseRecord, HbA1cRecord } from "../../../utils/types";
import { buildGlucoseRecord, buildHbA1cRecord, emptyGlucoseDraft, localStore, sortGlucoseRecords, sortHbA1cRecords } from "../../../domain";

export type TimeType = "fasting" | "preMeal" | "postMeal" | "bedtime" | "random";
export type MealTag = "breakfast" | "lunch" | "dinner" | "other";

export interface RxGlucose {
    id: string;
    value: number; // 0 = symptom-only record
    timestamp: number;
    timeType: TimeType;
    mealTag?: MealTag;
    dietNote?: string;
    exerciseNote?: string;
    symptoms: string[];
}

export type RxGlucoseInput = Omit<RxGlucose, "id">;

export interface RxHbA1c {
    id: string;
    value: string;
    date: string; // YYYY-MM-DD
    time?: string;
    timestamp: number;
}

const TIME_TYPE: Record<GlucoseRecord["timeType"], TimeType> = {
    空腹: "fasting",
    餐前: "preMeal",
    餐後2小時: "postMeal",
    睡前: "bedtime",
    日常其他時間: "random",
};
const STORED_TIME_TYPE = Object.fromEntries(Object.entries(TIME_TYPE).map(([k, v]) => [v, k])) as Record<
    TimeType,
    GlucoseRecord["timeType"]
>;
const MEAL: Record<NonNullable<GlucoseRecord["mealTag"]>, MealTag> = { 早餐: "breakfast", 午餐: "lunch", 晚餐: "dinner", 其他: "other" };
const STORED_MEAL = Object.fromEntries(Object.entries(MEAL).map(([k, v]) => [v, k])) as Record<
    MealTag,
    NonNullable<GlucoseRecord["mealTag"]>
>;

export function toRxGlucose(r: GlucoseRecord): RxGlucose {
    const n = parseFloat(String(r.value ?? ""));
    return {
        id: r.id,
        value: Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0,
        timestamp: r.timestamp,
        timeType: TIME_TYPE[r.timeType] ?? "random",
        mealTag: r.mealTag ? MEAL[r.mealTag] : undefined,
        dietNote: r.dietNote || undefined,
        exerciseNote: r.exerciseNote || undefined,
        symptoms: r.symptoms ?? [],
    };
}

/** Builds a stored record with the app's own record builder (same id, date string and fields as before). */
function buildStored(input: RxGlucoseInput): GlucoseRecord {
    const built = buildGlucoseRecord({
        ...emptyGlucoseDraft(),
        value: input.value > 0 ? String(input.value) : "",
        timeType: STORED_TIME_TYPE[input.timeType],
        mealTag: input.mealTag ? STORED_MEAL[input.mealTag] : undefined,
        dietNote: input.dietNote?.trim() || "",
        exerciseNote: input.exerciseNote?.trim() || "",
        symptoms: input.symptoms,
        customTimestamp: input.timestamp,
    });
    if (built.ok === false) throw new Error("未能儲存，輸入內容已保留。");
    return built.record;
}

export function addGlucose(records: GlucoseRecord[], input: RxGlucoseInput): GlucoseRecord[] {
    const record: GlucoseRecord = { ...buildStored(input), id: localStore.createRecordId() };
    return sortGlucoseRecords([record, ...records]);
}

export function updateGlucose(records: GlucoseRecord[], id: string, input: RxGlucoseInput): GlucoseRecord[] {
    const previous = records.find((r) => r.id === id);
    if (!previous) throw new Error("未能找到這筆紀錄，請重新開啟列表。");
    const fresh = buildStored(input);
    // Only the fields this form edits change; the meal tag is cleared when the new period has none (e.g. 起床空腹).
    const next: GlucoseRecord = {
        ...previous,
        value: fresh.value,
        timeType: fresh.timeType,
        mealTag: fresh.mealTag,
        timestamp: fresh.timestamp,
        date: fresh.date,
        symptoms: fresh.symptoms,
        dietNote: fresh.dietNote,
        exerciseNote: fresh.exerciseNote,
    };
    return sortGlucoseRecords(records.map((r) => (r.id === id ? next : r)));
}

export function deleteGlucose(records: GlucoseRecord[], id: string): GlucoseRecord[] {
    return records.filter((r) => r.id !== id);
}

export function toRxHbA1c(r: HbA1cRecord & { time?: string }): RxHbA1c {
    return { id: r.id, value: r.value, date: r.date, time: r.time, timestamp: r.timestamp };
}

export function saveHbA1c(records: HbA1cRecord[], input: { value: string; date: string }, id?: string): HbA1cRecord[] {
    const built = buildHbA1cRecord(input.value.trim(), input.date);
    if (!built) throw new Error("請輸入大於 0、不超過 100 的百分比。");
    if (!id) return sortHbA1cRecords([{ ...built, id: localStore.createRecordId() }, ...records]);
    const previous = records.find((r) => r.id === id);
    if (!previous) throw new Error("未能找到這筆紀錄，請重新開啟列表。");
    const next = { ...previous, value: built.value, date: built.date, timestamp: built.timestamp };
    return sortHbA1cRecords(records.map((r) => (r.id === id ? next : r)));
}

export function deleteHbA1c(records: HbA1cRecord[], id: string): HbA1cRecord[] {
    return records.filter((r) => r.id !== id);
}
