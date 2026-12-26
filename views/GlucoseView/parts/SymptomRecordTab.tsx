import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getSpeechRecognitionConstructor, isWebSpeechAvailable } from '../../../platform/speech';
import { Check as CheckIcon, ChevronDown, Plus, X as XIcon } from "lucide-react";
import { DeviceModal } from "./DeviceModal";
import { RecordRangePicker } from "./RecordRangePicker";
import { RecordDateTimePicker } from "./RecordDateTimePicker";
import { slotById, slotLabelFor, suggestSlotId, SYMPTOM_TAGS, TIME_SLOTS } from "../data/constants";
import { GLUCOSE_STATS_RANGES } from "../data/glucoseTrend";
import { symptomOverview } from "../data/symptomOverview";

const SYMPTOM_DATE_RANGE = {
    pastDays: 90,
    futureDays: 7,
};
function toDateStr(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function toTimeStr(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
}
function combine(dateStr, timeStr) {
    return new Date(`${dateStr}T${timeStr || "00:00"}`).getTime();
}
function splitCustom(text) {
    return text
        .split(/[、,，;；\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}
export function SymptomEntryForm({ onSave, onToast }) {
    const now = Date.now();
    const [dateStr, setDateStr] = useState(toDateStr(now));
    const [timeStr, setTimeStr] = useState(toTimeStr(now));
    const [slotId, setSlotId] = useState(suggestSlotId(new Date(now).getHours()));
    const [selected, setSelected] = useState([]);
    const [customText, setCustomText] = useState("");
    const [error, setError] = useState(null);
    const [voice, setVoice] = useState("idle");
    const [voiceMsg, setVoiceMsg] = useState(null);
    const recognitionRef = useRef(null);
    const voiceRef = useRef("idle");
    const voiceEndTimerRef = useRef(null);
    const setVoiceState = (next) => {
        voiceRef.current = typeof next === "function" ? next(voiceRef.current) : next;
        setVoice(voiceRef.current);
    };
    const clearVoiceEndTimer = () => {
        if (voiceEndTimerRef.current) {
            clearTimeout(voiceEndTimerRef.current);
            voiceEndTimerRef.current = null;
        }
    };
    const voiceSupported = isWebSpeechAvailable();
    const toggleSymptom = (s) => {
        setError(null);
        setSelected((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
    };
    const addCustom = (raw) => {
        const parts = splitCustom(raw);
        if (!parts.length) return;
        setError(null);
        setSelected((prev) => {
            const next = [...prev];
            for (const p of parts) if (!next.includes(p)) next.push(p);
            return next;
        });
        setCustomText("");
    };
    const cancelVoice = () => {
        clearVoiceEndTimer();
        const current = recognitionRef.current;
        recognitionRef.current = null;
        try {
            current?.abort?.();
        } catch {}
    };
    const startVoice = () => {
        if (voiceRef.current === "processing") return; // 辨識中：忽略重複點擊，不丟棄正在辨識的這一次
        cancelVoice();
        if (!voiceSupported) {
            setVoiceState("failure");
            setVoiceMsg("此裝置不支援語音輸入，請直接打字。");
            return;
        }
        try {
            const Rec = getSpeechRecognitionConstructor() as (new () => any) | null;
            if (!Rec) return;
            const rec = new Rec();
            rec.lang = "zh-HK";
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            recognitionRef.current = rec;
            setVoiceState("recording");
            setVoiceMsg("正在聆聽，請說出不適⋯⋯");
            rec.onstart = () => {
                if (recognitionRef.current !== rec) return;
                setVoiceState("recording");
                setVoiceMsg("正在聆聽，請說出不適⋯⋯");
            };
            rec.onresult = (e) => {
                if (recognitionRef.current !== rec) return;
                const text = e.results?.[0]?.[0]?.transcript ?? "";
                setCustomText((prev) => (prev ? `${prev} ${text}` : text));
                setVoiceState("success");
                setVoiceMsg("已辨識，請確認後按「加入」。");
            };
            rec.onerror = () => {
                if (recognitionRef.current !== rec) return;
                setVoiceState("failure");
                setVoiceMsg("語音辨識失敗，請直接打字。");
            };
            rec.onend = () => {
                if (recognitionRef.current !== rec) return;
                clearVoiceEndTimer();
                recognitionRef.current = null;
                setVoiceState((v) => (v === "recording" || v === "processing" ? "idle" : v));
            };
            rec.start();
        } catch {
            cancelVoice();
            setVoiceState("failure");
            setVoiceMsg("語音辨識失敗，請直接打字。");
        }
    };
    const stopVoice = () => {
        const rec = recognitionRef.current;
        if (!rec || voiceRef.current === "processing") return;
        setVoiceState("processing");
        setVoiceMsg("正在處理⋯⋯");
        try {
            rec.stop();
        } catch {
            cancelVoice();
            setVoiceState("failure");
            setVoiceMsg("語音辨識失敗，請直接打字。");
            return;
        }
        // 停止後若遲遲沒有結束事件，逾時回到待機，避免一直停在「正在處理」
        clearVoiceEndTimer();
        voiceEndTimerRef.current = setTimeout(() => {
            voiceEndTimerRef.current = null;
            if (recognitionRef.current !== rec || voiceRef.current !== "processing") return;
            cancelVoice();
            setVoiceState("idle");
            setVoiceMsg(null);
        }, 15000);
    };
    useEffect(() => () => cancelVoice(), []);
    const setNow = () => {
        const t = Date.now();
        setDateStr(toDateStr(t));
        setTimeStr(toTimeStr(t));
        setSlotId(suggestSlotId(new Date(t).getHours()));
    };
    const handleSave = () => {
        if (!selected.length) {
            setError("請至少選擇一項症狀");
            return;
        }
        const slot = slotById(slotId) ?? TIME_SLOTS[0];
        try {
            onSave({
                value: 0,
                timestamp: combine(dateStr, timeStr),
                timeType: slot.timeType,
                mealTag: slot.mealTag,
                dietNote: "",
                exerciseNote: "",
                symptoms: selected,
            });
        } catch {
            setError("未能儲存，已選症狀及輸入內容已保留。請再試一次。");
            return;
        }
        cancelVoice();
        onToast("症狀紀錄已儲存");
        setSelected([]);
        setCustomText("");
        setError(null);
        setVoiceState("idle");
        setVoiceMsg(null);
        setNow();
    };
    return (
        <div className="symptom-page">
            <RecordDateTimePicker
                startAtNow
                date={dateStr}
                time={timeStr}
                slotId={slotId}
                slots={TIME_SLOTS}
                dateRange={SYMPTOM_DATE_RANGE}
                ariaLabel="修改症狀日期、時間及時段"
                onConfirm={(next) => {
                    setDateStr(next.date);
                    setTimeStr(next.time);
                    if (next.slotId) setSlotId(next.slotId);
                }}
            />
            <section className="symptom-form symptom-card" aria-labelledby="symptom-choice-title">
                <header className="symptom-choice-heading">
                    <div className="symptom-choice-copy">
                        <div className="symptom-heading-line">
                            <h2 id="symptom-choice-title">有甚麼不舒服？</h2>
                            <span>可選多項</span>
                        </div>
                    </div>
                </header>
                <div className="symptom-choice-grid" role="group" aria-labelledby="symptom-choice-title">
                    {SYMPTOM_TAGS.map((s) => (
                        <button key={s}
                            type="button"
                            aria-pressed={selected.includes(s)}
                            onClick={() => toggleSymptom(s)}
                            className="symptom-choice"
                        >
                            <span className="symptom-check" aria-hidden="true">
                                {selected.includes(s) && <CheckIcon width={18} height={18} />}
                            </span>
                            <span>{s}</span>
                        </button>
                    ))}
                </div>
                <div className="symptom-custom">
                    <label htmlFor="custom-symptom">其他不適</label>
                    <input
                        id="custom-symptom"
                        type="text"
                        value={customText}
                        onChange={(e) => setCustomText(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                addCustom(customText);
                            }
                        }}
                        placeholder="請輸入其他不適"
                        aria-describedby="custom-symptom-hint"
                    />
                    <p id="custom-symptom-hint">可用「、」分隔多項，輸入後按「加入」。</p>
                    <div className="symptom-secondary-actions">
                        <button
                            type="button"
                            onClick={voice === "recording" ? stopVoice : startVoice}
                            disabled={voice === "processing"}
                            aria-busy={voice === "processing" || undefined}
                            aria-label={voice === "processing" ? "正在辨識語音" : voice === "recording" ? "停止語音輸入" : "開始語音輸入"}
                            aria-pressed={voice === "recording"}
                            className={`symptom-secondary ${voice === "recording" ? "symptom-recording" : ""}`}
                        >
                            {voice === "processing" ? "辨識中" : voice === "recording" ? "停止" : "語音"}
                        </button>
                        <button
                            type="button"
                            onClick={() => addCustom(customText)}
                            disabled={customText.trim() === ""}
                            className="symptom-secondary"
                        >
                            加入
                        </button>
                    </div>
                    {voiceMsg && (
                        <p role="status" aria-live="polite" className={voice === "failure" ? "symptom-error" : ""}>
                            {voiceMsg}
                        </p>
                    )}
                </div>
                <div className="symptom-selected">
                    <div className="symptom-selected-heading">
                        <p role="status" aria-live="polite">
                            已選 {selected.length} 項{selected.length ? `：${selected.join("、")}` : ""}
                        </p>
                        <button
                            type="button"
                            disabled={!selected.length}
                            aria-label="清除全部已選症狀"
                            title="清除全部"
                            onClick={() => setSelected([])}
                        >
                            <XIcon width={22} height={22} aria-hidden="true" />
                        </button>
                    </div>
                    <ul className="symptom-selected-list">
                        {selected
                            .filter((s) => !SYMPTOM_TAGS.includes(s))
                            .map((s) => (
                                <li key={s}>
                                    <span>{s}</span>
                                    <button
                                        type="button"
                                        onClick={() => setSelected((prev) => prev.filter((x) => x !== s))}
                                        aria-label={`移除 ${s}`}
                                    >
                                        <XIcon width={20} height={20} aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                    </ul>
                </div>
                {error && (
                    <p role="alert" aria-live="assertive" className="symptom-error">
                        {error}
                    </p>
                )}
                <button type="button" onClick={handleSave} className="symptom-save">
                    儲存症狀紀錄
                </button>
            </section>
        </div>
    );
}
export function SymptomRecordTab({ records, onSave, onToast, onSwitchToLog }) {
    const [range, setRange] = useState("1w");
    const [rangeOpen, setRangeOpen] = useState(false);
    const [entryOpen, setEntryOpen] = useState(false);
    const titleId = useId();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const today0 = today.getTime();
    const { recordCount, counts, recent } = useMemo(() => symptomOverview(records, range, today0), [records, range, today0]);
    return (
        <div className="symptom-overview">
            <section className="symptom-overview-card" aria-label="近期不適">
                <header>
                    <h2>近期不適</h2>
                    <button
                        type="button"
                        aria-label="選擇不適統計範圍"
                        aria-haspopup="dialog"
                        aria-expanded={rangeOpen}
                        onClick={() => setRangeOpen(true)}
                    >
                        {GLUCOSE_STATS_RANGES.find((option) => option.id === range).label}
                        <ChevronDown width={18} height={18} />
                    </button>
                </header>
                <p className="symptom-overview-count">
                    <strong>{recordCount}</strong>
                    <span>次不適紀錄</span>
                </p>
                <div className="symptom-overview-counts">
                    {counts.map(([name, count]) => (
                        <button key={name} type="button" aria-label={`${name}，${count} 次，查看日誌`} onClick={() => onSwitchToLog(name)}>
                            {name} {count} 次
                        </button>
                    ))}
                    {!counts.length && <p>此範圍內未有不適紀錄</p>}
                </div>
            </section>
            <header className="symptom-recent-heading">
                <h2>最近紀錄</h2>
                <span>最新 2 次</span>
            </header>
            <div className="symptom-recent-list">
                {recent.length ? (
                    recent.map((record) => (
                        <article key={record.id}>
                            <p>
                                {toDateStr(record.timestamp).slice(5).split("-").reverse().join("/")} {toTimeStr(record.timestamp)} ·{" "}
                                {slotLabelFor(record.timeType, record.mealTag)}
                            </p>
                            <p>{record.symptoms.join("、")}</p>
                        </article>
                    ))
                ) : (
                    <p className="symptom-recent-empty">暫時未有不適紀錄</p>
                )}
            </div>
            <button type="button" className="record-sage-action" onClick={() => setEntryOpen(true)}>
                <Plus width={20} height={20} />
                記錄這次不適
            </button>
            <RecordRangePicker
                open={rangeOpen}
                title="不適統計範圍"
                description="最近紀錄固定顯示最新兩次，不受此範圍影響。"
                options={GLUCOSE_STATS_RANGES}
                value={range}
                onChange={(id) => setRange(id)}
                onClose={() => setRangeOpen(false)}
            />
            <DeviceModal
                open={entryOpen}
                onClose={() => setEntryOpen(false)}
                label={titleId}
                className="glucose-scope record-symptom-entry"
            >
                <header className="symptom-entry-header">
                    <button type="button" aria-label="取消記錄不適" onClick={() => setEntryOpen(false)}>
                        <XIcon width={22} height={22} />
                    </button>
                    <h2 id={titleId}>記錄這次不適</h2>
                </header>
                <div className="symptom-entry-content glucose-scope" data-record-tab="symptom">
                    <SymptomEntryForm
                        onSave={(input) => {
                            onSave(input);
                            setEntryOpen(false);
                        }}
                        onToast={onToast}
                    />
                </div>
            </DeviceModal>
        </div>
    );
}
