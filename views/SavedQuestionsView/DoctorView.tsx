/**
 * 「給醫生查看」：診室一頁式交接視圖（只讀）。
 * 專注顯示近期關鍵數據（最新 HbA1c、近 30 天血糖範圍與低血糖次數）與「覆診問題清單」，
 * 方便長者直接遞手機給醫生查閱，並支援本機列印及分享。
 */
import { useEffect, useMemo, useState } from 'react';
import { copyText as platformCopyText, printReport, share as platformShare } from '../../platform/io';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import type { GlucoseRecord, HbA1cRecord } from '../../utils/types';
import { overlayRoot } from '../../components/shell/overlayRoot';
import { Toast } from '../../components/ui';
import { syncEngine, type SyncEngineStatus } from '../../services/syncEngine';
import { isFrontendSyncEnabled } from '../../services/syncFeatureFlag';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const HYPO_THRESHOLD = 4.0;

function parseRecordTimestamp(record: { timestamp?: number; date?: string }): number {
    if (typeof record.timestamp === 'number' && !Number.isNaN(record.timestamp) && record.timestamp > 0) {
        return record.timestamp;
    }
    if (record.date) {
        const parsed = Date.parse(record.date.replace(/\//g, '-'));
        if (!Number.isNaN(parsed)) return parsed;
    }
    return 0;
}

function shortDate(dateStr?: string, ts?: number): string {
    if (dateStr) {
        const m = dateStr.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/);
        if (m) return m[0].replace(/\//g, '-');
    }
    if (ts && ts > 0) {
        const d = new Date(ts);
        if (!Number.isNaN(d.getTime())) {
            const y = d.getFullYear();
            const mo = String(d.getMonth() + 1).padStart(2, '0');
            const da = String(d.getDate()).padStart(2, '0');
            return `${y}-${mo}-${da}`;
        }
    }
    return '';
}

export function DoctorView({
    questions,
    glucoseRecords = [],
    hba1cRecords = [],
    onBack,
    isLargeFont,
}: {
    questions: string[];
    glucoseRecords?: GlucoseRecord[];
    hba1cRecords?: HbA1cRecord[];
    onBack: () => void;
    isLargeFont?: boolean;
}) {
    const clinical = useMemo(() => {
        // 1. 最新 HbA1c
        const validHbA1c = (hba1cRecords || [])
            .map((r) => ({
                value: parseFloat(String(r.value ?? '').trim()),
                date: shortDate(r.date, r.timestamp),
                ts: parseRecordTimestamp(r),
            }))
            .filter((r) => !Number.isNaN(r.value) && r.value > 0)
            .sort((a, b) => b.ts - a.ts);
        const latestHbA1c = validHbA1c[0] || null;

        // 2. 近 30 天指尖血糖範圍、平均及低血糖次數（< 4.0 mmol/L）
        const cutoff = Date.now() - THIRTY_DAYS_MS;
        const parsedGlucose = (glucoseRecords || [])
            .map((r) => {
                const v = parseFloat(String(r.value ?? '').trim());
                return {
                    record: r,
                    value: !Number.isNaN(v) && v >= 0.5 && v <= 45 ? v : null,
                    ts: parseRecordTimestamp(r),
                };
            })
            .filter((item): item is { record: GlucoseRecord; value: number; ts: number } => item.value !== null)
            .sort((a, b) => b.ts - a.ts);

        const recent30 = parsedGlucose.filter((item) => item.ts > 0 && item.ts >= cutoff);
        let glucose30: {
            count: number;
            min: string;
            max: string;
            avg: string;
            hypoCount: number;
            fastingRange?: string;
            postMealRange?: string;
        } | null = null;

        if (recent30.length > 0) {
            const vals = recent30.map((i) => i.value);
            const sum = vals.reduce((acc, v) => acc + v, 0);
            const fastingVals = recent30
                .filter((i) => i.record.timeType === '空腹' || i.record.timeType === '餐前')
                .map((i) => i.value);
            const postMealVals = recent30
                .filter((i) => i.record.timeType === '餐後2小時')
                .map((i) => i.value);

            const fmtRange = (arr: number[]) => {
                if (!arr.length) return undefined;
                if (arr.length === 1) return `${arr[0].toFixed(1)}`;
                return `${Math.min(...arr).toFixed(1)}–${Math.max(...arr).toFixed(1)}`;
            };

            glucose30 = {
                count: vals.length,
                min: Math.min(...vals).toFixed(1),
                max: Math.max(...vals).toFixed(1),
                avg: (sum / vals.length).toFixed(1),
                hypoCount: vals.filter((v) => v < HYPO_THRESHOLD).length,
                fastingRange: fmtRange(fastingVals),
                postMealRange: fmtRange(postMealVals),
            };
        }

        const latestOldGlucose = !glucose30 && parsedGlucose[0]
            ? { value: parsedGlucose[0].value.toFixed(1), date: shortDate(parsedGlucose[0].record.date, parsedGlucose[0].ts) }
            : null;

        return { latestHbA1c, glucose30, latestOldGlucose };
    }, [glucoseRecords, hba1cRecords]);

    // 分享結果提示放在本頁之內（本頁疊在全域提示之上，全域提示會被遮住）
    const [shareNote, setShareNote] = useState<{ tone: 'success' | 'warn'; text: string } | null>(null);
    useEffect(() => {
        if (!shareNote) return;
        const t = window.setTimeout(() => setShareNote(null), 4200);
        return () => window.clearTimeout(t);
    }, [shareNote]);

    const share = async () => {
        const lines: string[] = [
            '【近期關鍵數據】',
            clinical.latestHbA1c
                ? `• 最新 HbA1c：${clinical.latestHbA1c.value.toFixed(1)}%${clinical.latestHbA1c.date ? `（${clinical.latestHbA1c.date}）` : ''}`
                : '• 最新 HbA1c：暫無紀錄',
            clinical.glucose30
                ? `• 近 30 天指尖血糖：${clinical.glucose30.min}–${clinical.glucose30.max} mmol/L（共 ${clinical.glucose30.count} 次，平均 ${clinical.glucose30.avg}；低血糖 < 4.0 共 ${clinical.glucose30.hypoCount} 次）`
                : '• 近 30 天指尖血糖：近 30 天暫無紀錄',
            '',
            '【覆診問題清單】',
            ...(questions.length > 0
                ? questions.map((q, i) => `${i + 1}. ${q}`)
                : ['暫未加入覆診問題']),
        ];
        const text = lines.join('\n');
        try {
            const shared = await platformShare({ title: '給醫生看', text });
            if (shared) return;
        } catch (e) {
            if ((e as { name?: string })?.name === 'AbortError') return; /* 使用者取消分享 */
            // 系統分享不可用（例如未獲允許）：改為複製摘要
        }
        const copied = await platformCopyText(text);
        if (copied) {
            setShareNote({ tone: 'success', text: '已複製內容，可貼上傳給醫生或家人。' });
        } else {
            setShareNote({ tone: 'warn', text: '未能分享或複製內容，請直接把這一頁給醫生看。' });
        }
    };

    // I-08：進入診室視圖時若已登入則靜默觸發一次輕量拉取，全程零彈窗，並標註數據新鮮度
    const syncEnabled = isFrontendSyncEnabled();
    const [syncStatus, setSyncStatus] = useState<SyncEngineStatus>(() => syncEngine.getStatus());
    useEffect(() => {
        if (!syncEnabled) return;
        const unsub = syncEngine.subscribe(setSyncStatus);
        if (syncEngine.getStatus().activeUserId) {
            void syncEngine.syncNow();
        }
        return unsub;
    }, [syncEnabled]);

    const freshnessLabel = useMemo(() => {
        if (!syncEnabled) return null;
        if (syncStatus.activeUserId && syncStatus.lastSyncAt) {
            const d = new Date(syncStatus.lastSyncAt);
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            const hh = String(d.getHours()).padStart(2, '0');
            const mi = String(d.getMinutes()).padStart(2, '0');
            return `資料更新至 ${mm}/${dd} ${hh}:${mi}`;
        }
        return '本機離線紀錄';
    }, [syncEnabled, syncStatus.activeUserId, syncStatus.lastSyncAt]);

    const isDense = questions.length >= 4;

    return createPortal(
        <div
            className={`rx${isLargeFont ? ' rx-lf' : ''} questions-scope question-doctor question-doctor-onepage`}
            data-dense={isDense ? 'true' : undefined}
            role="dialog"
            aria-modal="true"
            aria-label="給醫生看"
            style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', flexDirection: 'column' }}
        >
            <header className="question-doctor-header">
                <button type="button" onClick={onBack} aria-label="返回編輯">
                    <ChevronLeft width={22} height={22} aria-hidden />
                </button>
                <h1 className="hm-cardtitle">給醫生看</h1>
                {freshnessLabel && (
                    <span
                        data-verify="doctor-view-freshness"
                        style={{
                            marginLeft: 'auto',
                            fontSize: 12,
                            color: 'var(--c-ink-2, #4b5563)',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {freshnessLabel}
                    </span>
                )}
            </header>
            <div className="question-doctor-scroll">
                <article className="question-doctor-reading">
                    {/* 1. 近期關鍵數據摘要（雙欄精簡一頁排版：HbA1c ＋ 近 30 天指尖血糖） */}
                    <section className="question-doctor-section question-doctor-metrics-sec" aria-label="近期健康數據摘要">
                        <h3 className="question-doctor-sec-title">近期關鍵數據</h3>
                        <div className="question-doctor-metrics">
                            <div className="question-doctor-metric question-doctor-metric-a1c">
                                <span className="question-doctor-metric-label">最新 HbA1c</span>
                                {clinical.latestHbA1c ? (
                                    <>
                                        <div className="question-doctor-metric-val-row">
                                            <strong>{clinical.latestHbA1c.value.toFixed(1)}%</strong>
                                        </div>
                                        {clinical.latestHbA1c.date && (
                                            <span className="question-doctor-metric-sub">{clinical.latestHbA1c.date}</span>
                                        )}
                                    </>
                                ) : (
                                    <p className="question-doctor-metric-empty">暫無紀錄</p>
                                )}
                            </div>

                            <div className="question-doctor-metric question-doctor-metric-bg">
                                <div className="question-doctor-metric-top">
                                    <span className="question-doctor-metric-label">近 30 天血糖</span>
                                    {clinical.glucose30 && (
                                        <span
                                            className={`question-doctor-hypo${clinical.glucose30.hypoCount > 0 ? ' is-alert' : ''}`}
                                        >
                                            低糖 {clinical.glucose30.hypoCount} 次
                                        </span>
                                    )}
                                </div>
                                {clinical.glucose30 ? (
                                    <>
                                        <div className="question-doctor-metric-val-row">
                                            <strong>
                                                {clinical.glucose30.count === 1
                                                    ? `${clinical.glucose30.avg}`
                                                    : `${clinical.glucose30.min}–${clinical.glucose30.max}`}
                                            </strong>
                                            <span className="question-doctor-metric-unit">mmol/L</span>
                                        </div>
                                        <p className="question-doctor-metric-detail">
                                            {clinical.glucose30.count} 次 · 均 {clinical.glucose30.avg}
                                            {clinical.glucose30.fastingRange ? ` · 空腹 ${clinical.glucose30.fastingRange}` : ''}
                                            {clinical.glucose30.postMealRange ? ` · 餐後 ${clinical.glucose30.postMealRange}` : ''}
                                        </p>
                                    </>
                                ) : (
                                    <p className="question-doctor-metric-empty">
                                        近 30 天暫無紀錄
                                        {clinical.latestOldGlucose
                                            ? `（較早 ${clinical.latestOldGlucose.value}）`
                                            : ''}
                                    </p>
                                )}
                            </div>
                        </div>
                    </section>

                    {/* 2. 覆診問題清單（一頁式緊湊編號列表） */}
                    <section className="question-doctor-section question-doctor-q-sec" aria-label="覆診問題清單">
                        <h3 className="question-doctor-sec-title">
                            覆診問題清單{questions.length > 0 ? `（${questions.length} 題）` : ''}
                        </h3>
                        {questions.length > 0 ? (
                            <ol className="question-doctor-q-list">
                                {questions.map((q, i) => (
                                    <li key={q}>
                                        <span>{i + 1}.</span>
                                        <p>{q}</p>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="question-doctor-metric-empty">暫未加入覆診問題</p>
                        )}
                    </section>
                </article>
            </div>
            <footer className="question-doctor-tools">
                <button type="button" className="question-secondary" onClick={() => void printReport()}>
                    <span>列印／匯出</span>
                </button>
                <button type="button" className="question-secondary" onClick={() => void share()}>
                    <span>分享</span>
                </button>
            </footer>
            {shareNote && <Toast tone={shareNote.tone} className="print:hidden">{shareNote.text}</Toast>}
        </div>,
        overlayRoot(),
    );
}
