import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays as CalendarIcon, ChevronDown as ChevronDownIcon, Expand, Plus } from "lucide-react";
import { appConfirm } from "../../../components/ui";
import { RecordEmpty } from "./RecordEmpty";
import { buildHealthScheduleRange, calendarRangeDays, DAY_PARTS, groupScheduleRows, shiftCalendarDate } from "../data/healthSchedule";
import { dateRangeError } from "../data/dateRange";
import { HealthLogPrint } from "./HealthLogPrint";
import { DeviceModal } from "./DeviceModal";
import { HBA1C_GUIDELINE_NOTE, localDate } from "../data/hba1c";
import { GLUCOSE_STATS_RANGES, glucoseRecordsInCalendarRange, glucoseRecordsInStatsRange, glucoseTrendAxis } from "../data/glucoseTrend";
import { buildHbA1cTrendModel } from "../data/hba1cTrend";
import { RecordRangePicker } from "./RecordRangePicker";
import { groupHealthLog } from "../data/healthLog";
import { GLUCOSE_GUIDELINE_NOTE, glucoseStatus, slotLabelFor } from "../data/constants";
import { RangeTrendChart } from "./RangeTrendChart";
import { FullscreenChart } from "./FullscreenChart";
import { SymptomRecordTab } from "./SymptomRecordTab";
import type { RxGlucose, RxHbA1c, RxGlucoseInput } from "../data/records";
const DAY = 24 * 60 * 60 * 1e3;
const CURVE_RANGES = [
    {
        id: "1w",
        label: "近 1 週",
        days: 7,
    },
    {
        id: "2w",
        label: "近 2 週",
        days: 14,
    },
    {
        id: "1m",
        label: "近 1 月",
        days: 30,
    },
    {
        id: "3m",
        label: "近 3 月",
        days: 90,
    },
];
function startOfToday() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}
function fmtMd(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
}
function makeXTicks(start, end, count) {
    const ticks = [];
    const span = end - start;
    for (let i = 0; i < count; i++) {
        ticks.push(start + (span * i) / (count - 1));
    }
    return ticks;
}
function computeStats(records) {
    const valued = records.filter((r) => r.value > 0);
    if (valued.length === 0) return null;
    const values = valued.map((r) => r.value);
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const inRange = valued.filter((r) => glucoseStatus(r.value, r.timeType) === "ideal").length;
    const rate = Math.round((inRange / valued.length) * 100);
    const max = Math.max(...values);
    const min = Math.min(...values);
    const sd = values.length > 0 ? Math.round(Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / values.length) * 10) / 10 : 0;
    const fastingPreMeal = valued.filter((r) => r.timeType === "fasting" || r.timeType === "preMeal");
    const postMeal = valued.filter((r) => r.timeType === "postMeal");
    const fastingAvg =
        fastingPreMeal.length > 0 ? Math.round((fastingPreMeal.reduce((s, r) => s + r.value, 0) / fastingPreMeal.length) * 10) / 10 : null;
    const postMealAvg = postMeal.length > 0 ? Math.round((postMeal.reduce((s, r) => s + r.value, 0) / postMeal.length) * 10) / 10 : null;
    const hypoCount = valued.filter((r) => r.value < 4).length;
    const highCount = valued.filter((r) => {
        const fastingLike = r.timeType === "fasting" || r.timeType === "preMeal";
        return fastingLike ? r.value > 7 : r.value > 10;
    }).length;
    const symptomCount = records.filter((r) => r.timestamp >= (valued[valued.length - 1]?.timestamp ?? 0) && r.symptoms.length > 0).length;
    return {
        count: valued.length,
        avg,
        rate,
        max,
        min,
        sd,
        fastingAvg,
        postMealAvg,
        hypoCount,
        highCount,
        symptomCount,
    };
}
function PrimarySegmentedTabs({ value, onChange, focus }: { value: string; onChange: (id: string) => void; focus?: VerifyFocus | null }) {
    const opts = [
        {
            id: "analysis",
            label: "控糖指標",
        },
        {
            id: "symptom",
            label: "症狀紀錄",
        },
        {
            id: "log",
            label: "數據日誌",
        },
    ];
    return (
        <div
            role="tablist"
            aria-label="紀錄分類"
            className="record-tabs"
            data-active-index={opts.findIndex((option) => option.id === value)}
        >
            {opts.map((o) => {
                const active = o.id === value;
                return (
                    <button
                        key={o.id}
                        type="button"
                        role="tab"
                        data-verify={o.id === "symptom" ? "records-tab-SYMPTOM" : o.id === "log" ? "records-tab-LOG" : undefined}
                        id={`record-tab-${o.id}`}
                        aria-controls={`record-panel-${o.id}`}
                        tabIndex={active ? 0 : -1}
                        aria-selected={active}
                        onKeyDown={(event) => {
                            const index = opts.findIndex((option) => option.id === o.id);
                            const offset = {
                                ArrowRight: 1,
                                ArrowLeft: -1,
                                ArrowDown: 1,
                                ArrowUp: -1,
                            }[event.key];
                            const target =
                                event.key === "Home"
                                    ? 0
                                    : event.key === "End"
                                      ? opts.length - 1
                                      : offset != null
                                        ? (index + offset + opts.length) % opts.length
                                        : null;
                            if (target == null) return;
                            event.preventDefault();
                            onChange(opts[target].id);
                            document.getElementById(`record-tab-${opts[target].id}`)?.focus();
                        }}
                        data-voice-avoid
                        onClick={() => onChange(o.id)}
                        className={[
                            "min-h-[60px] flex-1 rounded-[18px] px-1 hm-body font-semibold transition-colors duration-150",
                            active ? "text-ink" : "text-ink-soft hover:text-ink",
                        ].join(" ")}
                    >
                        {o.id === "log" && value !== "log" && focus ? (
                            <span data-verify={focus.kind === "hba1c" ? "rec-expand-hba1c" : "rec-expand-glucose"}>{o.label}</span>
                        ) : (
                            o.label
                        )}
                    </button>
                );
            })}
        </div>
    );
}
function fmtTime(ts) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function recordDateLabel(timestamp) {
    const date = new Date(timestamp);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    return date.toDateString() === today.toDateString()
        ? "今天"
        : date.toDateString() === yesterday.toDateString()
          ? "昨天"
          : localDate(date).replaceAll("-", "/");
}
const WEEKDAY_ZH = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
function fmtDateHeader(ts) {
    const d = new Date(ts);
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const wd = WEEKDAY_ZH[d.getDay()];
    return `${y}/${mo}/${day} ${wd}`;
}
const STATUS_META = {
    low: {
        value: "#B37400",
        labelColor: "#8A5A00",
        label: "偏低",
    },
    ideal: {
        value: "#446B51",
        labelColor: "#446B51",
        label: "正常",
    },
    high: {
        value: "#C0392B",
        labelColor: "#A32A20",
        label: "偏高",
    },
};
/** The record saved last: the 數據日誌 path to it (tab → cell → 查看／編輯) carries the rec-expand-* verify hooks. */
export interface VerifyFocus {
    kind: "glucose" | "hba1c";
    id: string;
}

export interface RecordsOverviewProps {
    verifyFocus?: VerifyFocus | null;
    onFullscreenChange?: (open: boolean) => void;
    records: RxGlucose[];
    hba1cRecords: RxHbA1c[];
    onRecordHbA1c: () => void;
    onOpenHbA1c: (id: string) => void;
    onRecord: () => void;
    onOpenRecord: (id: string) => void;
    onSaveSymptom: (input: RxGlucoseInput) => void;
    onDeleteRecord: (id: string) => void;
    onToast: (message: string) => void;
}

/** 紀錄 tab body (reference GlucoseView): 血糖與糖化 / 症狀紀錄 / 數據日誌. */
export function RecordsOverview({
    verifyFocus,
    onFullscreenChange,
    records,
    hba1cRecords,
    onRecordHbA1c,
    onOpenHbA1c,
    onRecord,
    onOpenRecord,
    onSaveSymptom,
    onDeleteRecord,
    onToast,
}: RecordsOverviewProps) {
    const [tab, setTab] = useState("analysis");
    const [measure, setMeasure] = useState("glucose");
    const panelRef = useRef(null);
    useLayoutEffect(() => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const animation = panelRef.current?.animate(
            [
                {
                    opacity: 0.35,
                    transform: "translateY(4px)",
                },
                {
                    opacity: 1,
                    transform: "none",
                },
            ],
            {
                duration: 200,
                easing: "ease-out",
            },
        );
        return () => animation?.cancel();
    }, [tab, measure]);
    const [curveMenuOpen, setCurveMenuOpen] = useState(false);
    const [curveRange, setCurveRange] = useState("1w");
    const [fullscreen, setFullscreen] = useState<string | null>(null);
    useEffect(() => {
        onFullscreenChange?.(fullscreen !== null);
        return () => onFullscreenChange?.(false);
    }, [fullscreen, onFullscreenChange]);
    const [symptomFilter, setSymptomFilter] = useState<string | null>(null);
    const handleSwitchToLog = (filter) => {
        setSymptomFilter(filter);
        setTab("log");
    };
    const today0 = startOfToday();
    const domainEnd = today0 + DAY - 1;
    const curve = useMemo(() => {
        const days = CURVE_RANGES.find((r) => r.id === curveRange)?.days ?? 7;
        const start = today0 - (days - 1) * DAY;
        const points = glucoseRecordsInCalendarRange(records, days, today0).map((r) => ({
            ts: r.timestamp,
            value: r.value,
        }));
        const tickCount = 7;
        return {
            points,
            start,
            ...glucoseTrendAxis(points.filter((point) => point.ts <= domainEnd)),
            xTicks: makeXTicks(start, domainEnd, tickCount),
        };
    }, [records, curveRange, today0, domainEnd]);
    const hba1cTrend = useMemo(() => buildHbA1cTrendModel(hba1cRecords), [hba1cRecords]);
    const latestInRange = records
        .filter((r) => r.value > 0 && r.timestamp >= curve.start && r.timestamp <= domainEnd)
        .reduce((latest, r) => (!latest || r.timestamp > latest.timestamp ? r : latest), null);
    const [statsRange, setStatsRange] = useState("1w");
    const [statsMenuOpen, setStatsMenuOpen] = useState(false);
    const statsRangeLabel = GLUCOSE_STATS_RANGES.find((option) => option.id === statsRange).label;
    const rangeStats = useMemo(() => {
        return computeStats(glucoseRecordsInStatsRange(records, statsRange, today0));
    }, [records, statsRange, today0]);
    const logGroups = useMemo(() => groupHealthLog(records, hba1cRecords, symptomFilter), [records, hba1cRecords, symptomFilter]);
    return (
        <>
            <div data-record-tab={tab} className="glucose-scope record-overview">
                <h1 className="sr-only">健康紀錄</h1>
                <PrimarySegmentedTabs value={tab} onChange={setTab} focus={verifyFocus} />
                <div
                    ref={panelRef}
                    role="tabpanel"
                    id={`record-panel-${tab}`}
                    aria-labelledby={`record-tab-${tab}`}
                    className="record-panel"
                >
                    {tab === "analysis" ? (
                        <div className="record-analysis">
                            <section className="record-measurement-card" aria-label={measure === "glucose" ? "血糖趨勢" : "實測糖化趨勢"}>
                                <div
                                    className="record-measure-tabs"
                                    role="tablist"
                                    aria-label="測量類型"
                                    data-active-index={measure === "glucose" ? 0 : 1}
                                >
                                    {[
                                        {
                                            id: "glucose",
                                            label: "血糖",
                                        },
                                        {
                                            id: "hba1c",
                                            label: "糖化血色素",
                                        },
                                    ].map((option) => (
                                        <button
                                            key={option.id}
                                            type="button"
                                            role="tab"
                                            data-verify={option.id === "hba1c" ? "records-tab-HBA1C" : "records-tab-BG"}
                                            aria-selected={measure === option.id}
                                            aria-controls={`measurement-${option.id}`}
                                            id={`measurement-tab-${option.id}`}
                                            tabIndex={measure === option.id ? 0 : -1}
                                            onClick={() => setMeasure(option.id)}
                                            onKeyDown={(event) => {
                                                if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                                                    event.preventDefault();
                                                    const next =
                                                        event.key === "Home"
                                                            ? "glucose"
                                                            : event.key === "End"
                                                              ? "hba1c"
                                                              : measure === "glucose"
                                                                ? "hba1c"
                                                                : "glucose";
                                                    setMeasure(next);
                                                    document.getElementById(`measurement-tab-${next}`)?.focus();
                                                }
                                            }}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                                <div
                                    role="tabpanel"
                                    id={`measurement-${measure}`}
                                    aria-labelledby={`measurement-tab-${measure}`}
                                    className="record-measurement-content"
                                >
                                    {measure === "glucose" ? (
                                        latestInRange ? (
                                            <>
                                                <div className="record-latest-row">
                                                    <div className="record-latest-value">
                                                        <strong>{latestInRange.value.toFixed(1)}</strong>
                                                        <span>mmol/L</span>
                                                    </div>
                                                    <p>{recordDateLabel(latestInRange.timestamp)}</p>
                                                    <button
                                                        type="button"
                                                        className="record-expand"
                                                        aria-label="全屏查看血糖趨勢"
                                                        onClick={() => setFullscreen("curve")}
                                                    >
                                                        <Expand width={22} height={22} />
                                                    </button>
                                                </div>
                                                <div className="record-chart-tools">
                                                    <button
                                                        type="button"
                                                        aria-haspopup="dialog"
                                                        aria-expanded={curveMenuOpen}
                                                        onClick={() => setCurveMenuOpen(true)}
                                                    >
                                                        {CURVE_RANGES.find((range) => range.id === curveRange).label}
                                                        <ChevronDownIcon width={18} height={18} />
                                                    </button>
                                                </div>
                                                <RangeTrendChart
                                                    presentation="glucose"
                                                    className="analysis-glucose-chart"
                                                    compact
                                                    overview
                                                    points={curve.points}
                                                    domainStart={curve.start}
                                                    domainEnd={domainEnd}
                                                    yMin={0}
                                                    yMax={curve.yMax}
                                                    yTicks={curve.yTicks}
                                                    xTicks={curve.xTicks}
                                                    formatY={(value) => `${value}`}
                                                    formatX={fmtMd}
                                                    formatValue={(value) => `${value.toFixed(1)} mmol/L`}
                                                    ariaLabel={`血糖趨勢，共 ${curve.points.length} 筆，單位 mmol/L`}
                                                />
                                                <div className="record-summary-stats">
                                                    <button
                                                        type="button"
                                                        className="record-stats-trigger"
                                                        aria-haspopup="dialog"
                                                        aria-expanded={statsMenuOpen}
                                                        onClick={() => setStatsMenuOpen(true)}
                                                    >
                                                        {rangeStats ? `${statsRangeLabel}統計（共 ${rangeStats.count} 次）` : `${statsRangeLabel}統計`}
                                                        <ChevronDownIcon width={18} height={18} />
                                                    </button>
                                                    {rangeStats ? (
                                                        <>
                                                            <div className="record-stat-columns record-stat-columns-glucose">
                                                                <div>
                                                                    <span>平均血糖</span>
                                                                    <strong>{rangeStats.avg.toFixed(1)}</strong>
                                                                </div>
                                                                <div>
                                                                    <span>最高／最低</span>
                                                                    <strong>{rangeStats.max.toFixed(1)} / {rangeStats.min.toFixed(1)}</strong>
                                                                </div>
                                                            </div>
                                                        </>
                                                    ) : (
                                                        <p>{statsRangeLabel}未有血糖紀錄</p>
                                                    )}
                                                    <p className="hba1c-guideline-note">{GLUCOSE_GUIDELINE_NOTE}</p>
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <RecordEmpty kind="血糖" />
                                                {records.some((record) => record.value > 0) && (
                                                    <div className="record-chart-tools">
                                                        <button type="button" onClick={() => setCurveMenuOpen(true)} aria-haspopup="dialog">
                                                            {CURVE_RANGES.find((range) => range.id === curveRange).label}
                                                            <ChevronDownIcon width={18} height={18} />
                                                        </button>
                                                    </div>
                                                )}
                                                <p className="hba1c-guideline-note">{GLUCOSE_GUIDELINE_NOTE}</p>
                                            </>
                                        )
                                    ) : hba1cRecords.length ? (
                                        <>
                                            <div className="record-latest-row">
                                                <div className="record-latest-value">
                                                    <strong>{hba1cRecords[0].value}</strong>
                                                    <span>%</span>
                                                </div>
                                                <p>{hba1cRecords[0].date.replaceAll("-", "/")}</p>
                                                <button
                                                    type="button"
                                                    className="record-expand"
                                                    aria-label="全屏查看糖化血色素趨勢"
                                                    onClick={() => setFullscreen("hba1c")}
                                                >
                                                    <Expand width={22} height={22} />
                                                </button>
                                            </div>
                                            <div className="record-chart-tools">
                                                <strong>全部實測</strong>
                                            </div>
                                            <RangeTrendChart
                                                presentation="glucose"
                                                className="hba1c-chart"
                                                compact
                                                overview
                                                points={hba1cTrend.points}
                                                domainStart={hba1cTrend.xTicks.length > 1 ? hba1cTrend.xTicks[0] : hba1cTrend.domainStart}
                                                domainEnd={hba1cTrend.xTicks.length > 1 ? hba1cTrend.xTicks.at(-1) : hba1cTrend.domainEnd}
                                                yMin={hba1cTrend.yMin}
                                                yMax={hba1cTrend.yMax}
                                                yTicks={hba1cTrend.yTicks}
                                                xTicks={hba1cTrend.xTicks}
                                                formatY={(value) => `${value}`}
                                                formatX={fmtMd}
                                                formatValue={(value) => `${value}%`}
                                                ariaLabel={`實測 HbA1c 趨勢，共 ${hba1cRecords.length} 次紀錄`}
                                            />
                                            <div className="record-summary-stats">
                                                <h2>兩次實測比較</h2>
                                                <div className="record-stat-columns">
                                                    <div>
                                                        <span>上次結果</span>
                                                        <strong>{hba1cRecords[1] ? `${hba1cRecords[1].value} %` : "—"}</strong>
                                                    </div>
                                                    <div>
                                                        <span>最近結果</span>
                                                        <strong>{hba1cRecords[0].value} %</strong>
                                                    </div>
                                                    <div>
                                                        <span>實測紀錄</span>
                                                        <strong>{hba1cRecords.length} 次</strong>
                                                    </div>
                                                </div>
                                                <p className="hba1c-guideline-note">{HBA1C_GUIDELINE_NOTE}</p>
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <RecordEmpty kind="糖化" />
                                            <p className="hba1c-guideline-note">{HBA1C_GUIDELINE_NOTE}</p>
                                        </>
                                    )}
                                </div>
                            </section>
                            <div className="record-add-actions">
                                {measure === "glucose" ? (
                                    <button type="button" onClick={onRecord} aria-label="記錄血糖" data-verify="rec-open-bg">
                                        <Plus width={20} height={20} />
                                        記錄血糖
                                    </button>
                                ) : (
                                    <button type="button" onClick={onRecordHbA1c} aria-label="記錄糖化血色素" data-verify="rec-open-hba1c">
                                        <Plus width={20} height={20} />
                                        記錄糖化血色素
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : tab === "symptom" ? (
                        <SymptomRecordTab records={records} onSwitchToLog={handleSwitchToLog} onSave={onSaveSymptom} onToast={onToast} />
                    ) : (
                        <LogList
                            focus={verifyFocus}
                            groups={logGroups}
                            onOpenHbA1c={onOpenHbA1c}
                            onOpenRecord={onOpenRecord}
                            onDeleteRecord={onDeleteRecord}
                            onToast={onToast}
                            symptomFilter={symptomFilter}
                            onClearSymptomFilter={() => setSymptomFilter(null)}
                        />
                    )}
                </div>
            </div>
            <RecordRangePicker
                open={curveMenuOpen}
                title="趨勢範圍"
                options={CURVE_RANGES}
                value={curveRange}
                onChange={setCurveRange}
                onClose={() => setCurveMenuOpen(false)}
            />
            <RecordRangePicker
                open={statsMenuOpen}
                title="統計範圍"
                description="統計與上方趨勢範圍分開，沿用現有計算。"
                options={GLUCOSE_STATS_RANGES}
                value={statsRange}
                onChange={(id) => setStatsRange(id)}
                onClose={() => setStatsMenuOpen(false)}
            />
            {fullscreen === "curve" && (
                <FullscreenChart
                    title="血糖趨勢"
                    subtitle={`${CURVE_RANGES.find((r) => r.id === curveRange)?.label ?? ""} · 單位 mmol/L`}
                    onClose={() => setFullscreen(null)}
                >
                    {curve.points.length === 0 ? (
                        <div className="fullscreen-empty" role="status">
                            <p>此範圍內未有血糖數據</p>
                            <button
                                type="button"
                                onClick={() => {
                                    setFullscreen(null);
                                    onRecord();
                                }}
                            >
                                記錄血糖
                            </button>
                        </div>
                    ) : (
                        <RangeTrendChart
                            presentation="glucose"
                            className="analysis-glucose-chart"
                            latestValueLabel
                            points={curve.points}
                            domainStart={curve.start}
                            domainEnd={domainEnd}
                            yMin={0}
                            yMax={curve.yMax}
                            yTicks={curve.yTicks}
                            xTicks={curve.xTicks}
                            formatY={(v) => `${v}`}
                            formatX={fmtMd}
                            formatValue={(v) => `${v.toFixed(1)} mmol/L`}
                            ariaLabel="全屏血糖趨勢"
                            stretch
                        />
                    )}
                </FullscreenChart>
            )}
            {fullscreen === "hba1c" && hba1cTrend.points.length > 0 && (
                <FullscreenChart title="糖化趨勢" subtitle={`${hba1cTrend.dateRangeLabel} · 單位 %`} onClose={() => setFullscreen(null)}>
                    <RangeTrendChart
                        presentation="glucose"
                        className="hba1c-chart"
                        points={hba1cTrend.points}
                        domainStart={hba1cTrend.domainStart}
                        domainEnd={hba1cTrend.domainEnd}
                        yMin={hba1cTrend.yMin}
                        yMax={hba1cTrend.yMax}
                        yTicks={hba1cTrend.yTicks}
                        xTicks={hba1cTrend.xTicks}
                        formatY={(value) => `${value}%`}
                        formatX={fmtMd}
                        formatValue={(value) => `${value}%`}
                        ariaLabel={`全屏糖化趨勢，共 ${hba1cTrend.points.length} 次實測紀錄`}
                        stretch
                    />
                </FullscreenChart>
            )}
        </>
    );
}
function LogList({ focus, groups, onOpenHbA1c, onOpenRecord, onDeleteRecord, onToast, symptomFilter, onClearSymptomFilter }) {
    const today = localDate(new Date());
    const initialRange = () => {
        const end = symptomFilter && groups[0] ? groups[0].date : today;
        return {
            start: shiftCalendarDate(end, -6),
            end,
        };
    };
    const [range, setRange] = useState(initialRange);
    const [draftRange, setDraftRange] = useState(initialRange);
    const [rangeError, setRangeError] = useState(null);
    const [datePickerOpen, setDatePickerOpen] = useState(false);
    const [page, setPage] = useState(0);
    const rangeId = useId();
    const dateTriggerRef = useRef(null);
    const [selection, setSelection] = useState(null);
    const [tableScrolled, setTableScrolled] = useState(false);
    const [expandedGaps, setExpandedGaps] = useState<Record<string, boolean>>({});

    const detailRef = useRef(null);
    const previousFilter = useRef(symptomFilter);
    useEffect(() => {
        if (previousFilter.current === symptomFilter) return;
        previousFilter.current = symptomFilter;
        const next = initialRange();
        setRange(next);
        setDraftRange(next);
        setRangeError(null);
        setPage(0);
        setDatePickerOpen(false);
        setSelection(null);
        setExpandedGaps({});
    }, [symptomFilter, groups, today]);
    const rangeGroups = useMemo(() => groups.filter((group) => group.date >= range.start && group.date <= range.end), [groups, range]);
    const totalDays = calendarRangeDays(range.start, range.end);
    const pageEnd = shiftCalendarDate(range.end, -31 * page);
    const pageStart = [range.start, shiftCalendarDate(pageEnd, -30)].sort().at(-1);
    const days = useMemo(() => buildHealthScheduleRange(rangeGroups, pageStart, pageEnd), [rangeGroups, pageStart, pageEnd]);
    const scheduleRows = useMemo(() => groupScheduleRows(days), [days]);
    const toggleGap = (gapId: string) => {
        setExpandedGaps((prev) => ({
            ...prev,
            [gapId]: !prev[gapId],
        }));
    };
    const formatGapRange = (startDate: string, endDate: string) => {
        const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
        const fmt = (d: string) => (sameYear ? d.slice(5).replace("-", "/") : d.replaceAll("-", "/"));
        return `${fmt(startDate)} – ${fmt(endDate)}`;
    };
    const selectedDay = days.find((day) => day.date === selection?.date);
    const detailItems =
        selectedDay && selection ? (selection.part === "more" ? selectedDay.more : selectedDay.readings[selection.part]) : [];
    const movePage = (next) => {
        setPage(Math.max(0, next));
        setSelection(null);
        setExpandedGaps({});
    };
    const applyRange = () => {
        const error = dateRangeError(draftRange.start, draftRange.end);
        setRangeError(error);
        if (error) {
            document.getElementById(`${rangeId}-${draftRange.start ? "end" : "start"}`)?.focus({
                preventScroll: true,
            });
            return;
        }
        setRange({
            ...draftRange,
        });
        setPage(0);
        setSelection(null);
        setExpandedGaps({});
        setDatePickerOpen(false);
    };
    const openDatePicker = () => {
        dateTriggerRef.current?.focus({
            preventScroll: true,
        });
        setDraftRange({
            ...range,
        });
        setRangeError(null);
        setDatePickerOpen(true);
    };
    const closeDatePicker = () => {
        setDatePickerOpen(false);
        setDraftRange({
            ...range,
        });
        setRangeError(null);
    };
    const rangeLabel = `${range.start.replaceAll("-", "/")} – ${range.end.replaceAll("-", "/")}`;
    const select = (date, part) => {
        setSelection((previous) =>
            previous?.date === date && previous.part === part
                ? null
                : {
                      date,
                      part,
                  },
        );
    };
    useEffect(() => {
        // Our page scrolls in the shell's scroll root (the reference scrolls its <main>,
        // which ends 8px above the bottom nav and holds nothing after the 記錄 page).
        // Land where the reference lands: scroll the detail to the top, but never
        // past the point where the 記錄 page's own end meets the nav — the shell
        // footer below it (disclaimer) does not add scroll room, as in the reference.
        const target = detailRef.current;
        if (!selection || !target) return;
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        const root = target.closest("[data-scroll-root]");
        const page = target.closest(".ds-records-rx");
        const nav = document.querySelector(".ds-shell-nav-bar");
        if (!root || !page || !nav) {
            target.scrollIntoView({ block: "start", behavior });
            return;
        }
        const rootTop = root.getBoundingClientRect().top;
        const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        const wanted = root.scrollTop + target.getBoundingClientRect().top - rootTop - margin;
        const visibleBottom = nav.getBoundingClientRect().top - 8;
        const pageEnd = root.scrollTop + page.getBoundingClientRect().bottom - visibleBottom;
        root.scrollTo({ top: Math.max(0, Math.min(wanted, pageEnd)), behavior });
    }, [selection]);
    const confirmDelete = async (record) => {
        const ok = await appConfirm("刪除後無法復原，這筆紀錄將從數據日誌及統計中移除。", {
            title: "刪除這筆症狀紀錄？",
            confirmLabel: "確定刪除",
            cancelLabel: "取消",
            tone: "danger",
            appearance: "record",
        });
        if (!ok) return;
        try {
            onDeleteRecord(record.id);
            onToast("已刪除紀錄");
        } catch {
            onToast("未能刪除，原有紀錄已保留。請再試一次。");
        }
    };
    const tags = (symptoms) =>
        symptoms.length > 0 && (
            <span className="log-symptom-tags">
                {symptoms.map((symptom, index) => (
                    <span key={symptom} data-active={symptomFilter === symptom}>
                        {index > 0 ? "、" : ""}
                        {symptom}
                    </span>
                ))}
            </span>
        );
    return (
        <div className="health-log health-schedule">
            {symptomFilter && (
                <div className="log-filter" data-voice-avoid>
                    <h2>目前篩選：{symptomFilter}</h2>
                    <p>表格只顯示包含此症狀的紀錄。</p>
                    <button type="button" onClick={onClearSymptomFilter}>
                        清除篩選
                    </button>
                </div>
            )}
            <div className="schedule-range-summary" aria-live="polite">
                <button
                    ref={dateTriggerRef}
                    className="schedule-range-trigger"
                    type="button"
                    aria-label={`選擇日期範圍，目前 ${rangeLabel}`}
                    aria-haspopup="dialog"
                    aria-expanded={datePickerOpen}
                    onClick={openDatePicker}
                    data-voice-avoid
                >
                    <CalendarIcon width={24} height={24} aria-hidden="true" />
                    <span className="schedule-range-dates">
                        <span className="schedule-range-label">日期範圍</span>
                        <span className="schedule-range-value">
                            <time dateTime={range.start}>
                                {range.start.slice(0, 4) !== range.end.slice(0, 4) && `${range.start.slice(0, 4)}年`}
                                {Number(range.start.slice(5, 7))}月{Number(range.start.slice(8))}日
                            </time>{" "}
                            —{" "}
                            <time dateTime={range.end}>
                                {range.start.slice(0, 4) !== range.end.slice(0, 4) && `${range.end.slice(0, 4)}年`}
                                {Number(range.end.slice(5, 7))}月{Number(range.end.slice(8))}日
                            </time>
                        </span>
                    </span>
                    <ChevronDownIcon width={20} height={20} aria-hidden="true" />
                </button>
            </div>
            {rangeGroups.length === 0 && (
                <p role="status" className="schedule-notice">
                    {symptomFilter ? `所選日期內沒有包含「${symptomFilter}」的紀錄，試試調整日期或清除篩選。` : "所選日期範圍內未有紀錄。"}
                </p>
            )}
            {totalDays > 31 && (
                <nav className="schedule-pagination" aria-label="表格分頁">
                    <p aria-live="polite">
                        目前顯示 {pageStart.replaceAll("-", "/")} – {pageEnd.replaceAll("-", "/")}
                    </p>
                    <button type="button" onClick={() => movePage(page + 1)} disabled={(page + 1) * 31 >= totalDays}>
                        較早日期
                    </button>
                    <span>
                        第 {page + 1} / {Math.ceil(totalDays / 31)} 頁
                    </span>
                    <button type="button" onClick={() => movePage(page - 1)} disabled={page === 0}>
                        較近日期
                    </button>
                </nav>
            )}
            <p id="schedule-scroll-hint" className="schedule-summary-meta">
                <span>共 {rangeGroups.reduce((count, group) => count + group.items.length, 0)} 筆紀錄 · mmol/L</span>
                <span>左右查看時段 →</span>
            </p>
            <div
                className="schedule-scroll"
                data-scrolled={tableScrolled || void 0}
                onScroll={(event) => setTableScrolled(event.currentTarget.scrollLeft > 0)}
                role="region"
                aria-label="所選日期健康紀錄表格"
                aria-describedby="schedule-scroll-hint"
                tabIndex={0}
            >
                <table className="schedule-table">
                    <caption className="sr-only">所選日期健康紀錄，日期由近至遠；血糖單位 mmol/L</caption>
                    <thead>
                        <tr>
                            <th scope="col">日期</th>
                            {DAY_PARTS.map((part) => (
                                <th key={part.id} scope="col" aria-label={`${part.label}血糖`}>
                                    {part.label}
                                </th>
                            ))}
                            <th scope="col">糖化血色素／症狀</th>
                        </tr>
                    </thead>
                    <tbody>
                        {scheduleRows.map((row) => {
                            const renderDayRow = (day, rowClassName?: string) => (
                                <tr key={day.date} className={rowClassName}>
                                    <th scope="row">
                                        <time dateTime={day.date}>
                                            <span>{day.date.slice(0, 4)}</span>
                                            <strong>{day.date.slice(5).replace("-", "/")}</strong>
                                        </time>
                                        <span>{fmtDateHeader(new Date(day.date + "T12:00:00").getTime()).split(" ")[1]}</span>
                                    </th>
                                    {DAY_PARTS.map((part) => {
                                        const entries = day.readings[part.id];
                                        const latest = entries[0];
                                        const meta = latest ? STATUS_META[glucoseStatus(latest.value, latest.timeType)] : null;
                                        return (
                                            <td key={part.id}>
                                                {latest && meta ? (
                                                    <button
                                                        type="button"
                                                        className="schedule-reading"
                                                        aria-label={`${day.date} ${part.label}血糖 ${latest.value.toFixed(1)}，${meta.label}，共 ${entries.length} 次，查看紀錄`}
                                                        aria-expanded={selection?.date === day.date && selection.part === part.id}
                                                        data-verify={
                                                            focus?.kind === "glucose" &&
                                                            entries.some((entry) => entry.id === focus.id) &&
                                                            !(selection?.date === day.date && selection.part === part.id)
                                                                ? "rec-expand-glucose"
                                                                : undefined
                                                        }
                                                        aria-controls="schedule-detail"
                                                        onClick={() => select(day.date, part.id)}
                                                    >
                                                        <strong
                                                            style={{
                                                                color: meta.value,
                                                            }}
                                                        >
                                                            {latest.value.toFixed(1)}
                                                        </strong>
                                                        <span>{latest.time}</span>
                                                        <span
                                                            className="schedule-status"
                                                            style={{
                                                                color: meta.labelColor,
                                                            }}
                                                        >
                                                            {meta.label}
                                                        </span>
                                                    </button>
                                                ) : (
                                                    <span className="schedule-missing" aria-label={symptomFilter ? "無符合紀錄" : "未有紀錄"}>
                                                        —
                                                    </span>
                                                )}
                                            </td>
                                        );
                                    })}
                                    <td>
                                        {day.more.length ? (
                                            <button
                                                type="button"
                                                className="schedule-more"
                                                aria-expanded={selection?.date === day.date && selection.part === "more"}
                                                data-verify={
                                                    focus?.kind === "hba1c" &&
                                                    day.more.some((entry) => entry.kind === "hba1c" && entry.id === focus.id) &&
                                                    !(selection?.date === day.date && selection.part === "more")
                                                        ? "rec-expand-hba1c"
                                                        : undefined
                                                }
                                                aria-controls="schedule-detail"
                                                onClick={() => select(day.date, "more")}
                                            >
                                                {day.hba1cValues.length > 0 && (
                                                    <span className="schedule-hba1c">糖化 {day.hba1cValues.join("、")}</span>
                                                )}
                                                {day.symptomNames.length > 0 && (
                                                    <span className="schedule-symptom">
                                                        {day.symptomNames.slice(0, 2).join("、")}
                                                        {day.symptomNames.length > 2 ? ` 等${day.symptomNames.length}項` : ""}
                                                    </span>
                                                )}
                                                <span>{selection?.date === day.date && selection.part === "more" ? "收起" : "展開"}紀錄</span>
                                            </button>
                                        ) : (
                                            <span className="schedule-missing" aria-label={symptomFilter ? "無符合紀錄" : "未有紀錄"}>
                                                —
                                            </span>
                                        )}
                                    </td>
                                </tr>
                            );
                            if (row.kind === "day") {
                                return renderDayRow(row.day);
                            }
                            const isExpanded = !!expandedGaps[row.id];
                            return (
                                <React.Fragment key={row.id}>
                                    <tr className="schedule-gap-row" data-expanded={isExpanded || undefined}>
                                        <td colSpan={DAY_PARTS.length + 2} className="schedule-gap-cell">
                                            <button
                                                type="button"
                                                className="schedule-gap-toggle"
                                                aria-expanded={isExpanded}
                                                onClick={() => toggleGap(row.id)}
                                            >
                                                <span className="schedule-gap-summary">
                                                    {formatGapRange(row.startDate, row.endDate)} · 連續 {row.days.length} 天
                                                    {symptomFilter ? "無符合紀錄" : "未有紀錄"}
                                                </span>
                                                <span className="schedule-gap-action">
                                                    {isExpanded ? "收起" : "展開"}
                                                    <ChevronDownIcon
                                                        width={16}
                                                        height={16}
                                                        aria-hidden="true"
                                                        className={isExpanded ? "schedule-gap-chevron is-open" : "schedule-gap-chevron"}
                                                    />
                                                </span>
                                            </button>
                                        </td>
                                    </tr>
                                    {isExpanded && row.days.map((day) => renderDayRow(day, "schedule-gap-expanded-day"))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {selection && (
                <section id="schedule-detail" className="schedule-detail" ref={detailRef} aria-label="紀錄詳情">
                    <header data-voice-avoid>
                        <h2>
                            {selection.date.replaceAll("-", "/")} ·{" "}
                            {selection.part === "more" ? "糖化血色素／症狀" : `${DAY_PARTS.find((part) => part.id === selection.part)?.label}血糖`}
                        </h2>
                    </header>
                    {detailItems.length === 0 && <p className="schedule-notice">此項目已沒有紀錄。</p>}
                    <div className="log-entries">
                        {detailItems.map((record) => {
                            if (record.kind === "hba1c") {
                                return (
                                    <article key={record.id} className="log-entry log-hba1c-entry">
                                        <h3 className="log-entry-title">糖化 HbA1c {record.value} %</h3>
                                        <p className="log-entry-time">{record.time || "時間未記錄"}</p>
                                        <button
                                            type="button"
                                            className="log-edit"
                                            data-verify={focus?.kind === "hba1c" && focus.id === record.id ? "rec-expand-hba1c" : undefined}
                                            onClick={() => onOpenHbA1c(record.id)}
                                        >
                                            查看／編輯糖化
                                        </button>
                                    </article>
                                );
                            }
                            const slot = slotLabelFor(record.timeType, record.mealTag);
                            if (record.value > 0) {
                                const status = glucoseStatus(record.value, record.timeType);
                                const meta = STATUS_META[status];
                                return (
                                    <article key={record.id} className="log-entry" data-status={status}>
                                        <h3 className="log-reading">{record.value.toFixed(1)} mmol/L</h3>
                                        <span
                                            className="log-status"
                                            style={{
                                                color: meta.labelColor,
                                            }}
                                        >
                                            {meta.label}
                                        </span>
                                        <p className="log-entry-time">
                                            {fmtTime(record.timestamp)} · {slot}
                                        </p>
                                        {tags(record.symptoms)}
                                        <button
                                            type="button"
                                            className="log-edit"
                                            data-verify={
                                                focus?.kind === "glucose" && focus.id === record.id ? "rec-expand-glucose" : undefined
                                            }
                                            onClick={() => onOpenRecord(record.id)}
                                        >
                                            查看／編輯血糖
                                        </button>
                                    </article>
                                );
                            }
                            return (
                                <article key={record.id} className="log-entry log-symptom-entry">
                                    <h3 className="log-entry-title">症狀紀錄</h3>
                                    <p className="log-entry-time">
                                        {fmtTime(record.timestamp)} · {slot}
                                    </p>
                                    {tags(record.symptoms)}
                                    <p className="log-no-reading">未有血糖讀數</p>
                                    <button
                                        type="button"
                                        className="log-delete"
                                        data-voice-avoid
                                        onClick={() => confirmDelete(record)}
                                        aria-label={`刪除 ${slot} ${fmtTime(record.timestamp)} 的症狀紀錄`}
                                    >
                                        刪除症狀紀錄
                                    </button>
                                </article>
                            );
                        })}
                    </div>
                    <button type="button" className="log-edit" onClick={() => setSelection(null)}>
                        收起紀錄
                    </button>
                </section>
            )}
            <footer className="schedule-export" data-voice-avoid>
                <button
                    className="schedule-print"
                    type="button"
                    onClick={() => {
                        try {
                            window.print();
                        } catch {
                            onToast("未能開啟列印，請使用瀏覽器的列印功能。");
                        }
                    }}
                >
                    列印／儲存為 PDF
                </button>
            </footer>
            <DeviceModal open={datePickerOpen} onClose={closeDatePicker} label={`${rangeId}-title`} className="schedule-date-modal">
                <form
                    className="schedule-date-range"
                    aria-label="日誌日期範圍"
                    data-voice-avoid
                    onSubmit={(event) => {
                        event.preventDefault();
                        applyRange();
                    }}
                    noValidate
                >
                    <div className="schedule-date-handle" aria-hidden="true">
                        <span />
                    </div>
                    <header className="schedule-date-header">
                        <h2 id={`${rangeId}-title`}>選擇日期範圍</h2>
                    </header>
                    <div className="schedule-date-fields">
                        <label htmlFor={`${rangeId}-start`}>
                            開始日期（由）
                            <input
                                id={`${rangeId}-start`}
                                type="date"
                                value={draftRange.start}
                                aria-invalid={!!rangeError || void 0}
                                aria-describedby={rangeError ? `${rangeId}-error` : void 0}
                                onChange={(event) => {
                                    setDraftRange((previous) => ({
                                        ...previous,
                                        start: event.target.value,
                                    }));
                                    setRangeError(null);
                                }}
                            />
                        </label>
                        <label htmlFor={`${rangeId}-end`}>
                            結束日期（至）
                            <input
                                id={`${rangeId}-end`}
                                type="date"
                                value={draftRange.end}
                                aria-invalid={!!rangeError || void 0}
                                aria-describedby={rangeError ? `${rangeId}-error` : void 0}
                                onChange={(event) => {
                                    setDraftRange((previous) => ({
                                        ...previous,
                                        end: event.target.value,
                                    }));
                                    setRangeError(null);
                                }}
                            />
                        </label>
                    </div>
                    {rangeError && (
                        <p id={`${rangeId}-error`} role="alert" className="schedule-range-error">
                            {rangeError}
                        </p>
                    )}
                    <button
                        className="schedule-recent"
                        type="button"
                        onClick={() => {
                            setDraftRange({
                                start: shiftCalendarDate(today, -6),
                                end: today,
                            });
                            setRangeError(null);
                        }}
                    >
                        最近一週
                    </button>
                    <button type="submit" className="schedule-apply">
                        確認日期
                    </button>
                    <button type="button" className="schedule-cancel" onClick={closeDatePicker}>
                        取消
                    </button>
                </form>
            </DeviceModal>
            <HealthLogPrint groups={rangeGroups} start={range.start} end={range.end} symptomFilter={symptomFilter} />
        </div>
    );
}
