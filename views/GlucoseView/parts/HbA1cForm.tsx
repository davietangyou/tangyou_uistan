/**
 * 記錄糖化 / 編輯糖化紀錄 (reference HbA1cRecordView), hosted in a SubPage.
 * The reference also keeps an optional test time; this app stores HbA1c in the
 * shape 問 AI sends to /api/gemini/*, so only the test date is kept for now.
 */
import React, { useState } from "react";
import { AlertTriangle as AlertIcon, Check as CheckIcon, Droplet as DropletIcon } from "lucide-react";
import { appConfirm } from "../../../components/ui";
import { RecordMissing } from "./RecordMissing";
import { HBA1C_GAUGE_MAX, HBA1C_STATUS, hba1cStatus, localDate, validateHbA1c } from "../data/hba1c";
import { SecondaryButton } from "./buttons";
import { RecordDateTimePicker } from "./RecordDateTimePicker";
import { SemicircleValueGauge } from "./SemicircleValueGauge";
import type { RxHbA1c } from "../data/records";

export function HbA1cForm({
    record,
    editing,
    onBack,
    onSave,
    onDelete,
    onToast,
}: {
    record?: RxHbA1c;
    editing: boolean;
    onBack: () => void;
    onSave: (input: { value: string; date: string }, id?: string) => void;
    onDelete: (id: string) => void;
    onToast: (message: string) => void;
}) {
    const [date, setDate] = useState(record?.date ?? localDate());
    const [value, setValue] = useState(record?.value ?? "");
    const [errors, setErrors] = useState({ value: "", date: "" });
    const [storageError, setStorageError] = useState("");
    const numeric = Number(value);
    const valueError = validateHbA1c(value, date).value;
    const hasValue = !valueError;
    const status = hasValue ? hba1cStatus(numeric) : null;
    const meta = status ? HBA1C_STATUS[status] : null;
    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        const next = validateHbA1c(value, date);
        setErrors(next);
        setStorageError("");
        if (next.value || next.date) return;
        try {
            onSave({ value, date }, record?.id);
            onToast(editing ? "已更新糖化紀錄" : "已儲存糖化紀錄");
            onBack();
        } catch {
            setStorageError("未能儲存，輸入內容已保留。請檢查瀏覽器儲存空間後再試。");
        }
    };
    const confirmDelete = async () => {
        if (!record) return;
        const ok = await appConfirm("刪除後無法復原，這筆紀錄將從數據日誌及糖化趨勢中移除。", {
            title: "刪除這筆糖化紀錄？",
            confirmLabel: "確定刪除",
            cancelLabel: "取消",
            tone: "danger",
            appearance: "record",
        });
        if (!ok) return;
        try {
            onDelete(record.id);
            onToast("已刪除糖化紀錄");
            onBack();
        } catch {
            setStorageError("未能刪除，原有紀錄已保留。請稍後再試。");
        }
    };
    if (editing && !record) {
        return (
            <div className="mx-auto max-w-[520px] px-[18px]">
                <RecordMissing kind="糖化" onBack={onBack} />
            </div>
        );
    }
    const statusClass =
        status === "excellent"
            ? "text-positive"
            : status === "ideal"
              ? "text-positive"
              : status === "elevated"
                ? "text-warning"
                : "text-danger";
    const valueColor =
        status === "excellent"
            ? "var(--color-positive)"
            : status === "ideal"
              ? "var(--color-positive)"
              : status === "elevated"
                ? "var(--color-warning)"
                : status === "high"
                  ? "var(--color-danger)"
                  : "var(--color-text-primary)";
    return (
        <>
            <form
                noValidate
                onSubmit={submit}
                className="mx-auto flex max-w-[520px] flex-col gap-5 px-[18px] pb-[max(24px,env(safe-area-inset-bottom))]"
            >
                <RecordDateTimePicker
                    measurementStyle
                    startAtNow={!editing}
                    date={date}
                    time=""
                    mode="date"
                    dateRange="history"
                    ariaLabel={`檢測日期：${date}，點擊修改`}
                    onConfirm={(next) => {
                        setDate(next.date);
                        setErrors((previous) => ({
                            ...previous,
                            date: "",
                        }));
                    }}
                />
                {errors.date && (
                    <p role="alert" id="hba1c-date-error" className="hba1c-error">
                        {errors.date}
                    </p>
                )}
                <section className="hba1c-input-card flex flex-col gap-4 rounded-[28px] bg-surface p-5">
                    <div className="flex items-center gap-3">
                        <span className="hba1c-icon flex h-7 w-7 flex-shrink-0 items-center justify-center text-ink">
                            <DropletIcon width={28} height={28} />
                        </span>
                        <span className="hm-cardtitle text-ink">輸入糖化</span>
                    </div>
                    <SemicircleValueGauge
                        value={value}
                        numericValue={numeric}
                        hasValue={hasValue}
                        maximum={HBA1C_GAUGE_MAX}
                        inputMaximum={100}
                        unit="%"
                        ariaLabel="輸入糖化值（%）"
                        verify="hba1c-value"
                        arcColor={meta?.arc ?? "var(--color-primary)"}
                        valueColor={valueColor}
                        error={errors.value}
                        onChange={(event) => {
                            setValue(event.target.value);
                            setErrors((previous) => ({
                                ...previous,
                                value: "",
                            }));
                        }}
                        feedback={
                            <div id="hba1c-value-feedback" className="hba1c-feedback" aria-live="polite">
                                {errors.value ? (
                                    <div role="alert" className="mt-4 flex items-center gap-1.5 text-danger">
                                        <AlertIcon width={20} height={20} />
                                        <span className="hm-body font-semibold">{errors.value}</span>
                                    </div>
                                ) : meta ? (
                                    <div className={`mt-4 flex items-center gap-1.5 ${statusClass}`}>
                                        {status === "ideal" || status === "excellent" ? (
                                            <CheckIcon width={20} height={20} />
                                        ) : (
                                            <AlertIcon width={20} height={20} />
                                        )}
                                        <span className="hm-body font-semibold">{meta.shortLabel}</span>
                                    </div>
                                ) : null}
                                {meta && numeric > HBA1C_GAUGE_MAX && (
                                    <p className="mt-3 text-ink-soft">數值超出儀表顯示刻度，會完整儲存 {value}%。</p>
                                )}
                            </div>
                        }
                    />
                </section>
                {storageError && (
                    <p role="alert" className="hba1c-error">
                        {storageError}
                    </p>
                )}
                <div className="flex flex-col gap-5">
                    <button
                        type="submit"
                        data-verify="hba1c-save"
                        data-voice-avoid
                        disabled={!value.trim()}
                        className={`hba1c-save flex min-h-[64px] w-full items-center justify-center rounded-[24px] hm-btn transition-transform duration-150 ease-out ${value.trim() ? "bg-action text-white active:scale-[0.97]" : "cursor-not-allowed bg-disabled text-ink-soft"}`}
                    >
                        {editing ? "儲存修改" : "儲存糖化紀錄"}
                    </button>
                    {editing && (
                        <SecondaryButton
                            type="button"
                            fullWidth
                            className="record-entry-delete"
                            onClick={confirmDelete}
                            data-verify="rec-delete"
                            data-verify-id={record?.id}
                        >
                            刪除糖化紀錄
                        </SecondaryButton>
                    )}
                </div>
            </form>
        </>
    );
}
