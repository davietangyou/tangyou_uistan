import {lazy, Suspense, useEffect, useState} from 'react';
import {Droplet, Plus} from 'lucide-react';
import {Toast} from '../../components/ui';
import type {HomeViewModel} from './useHomeViewModel';
import {toRxGlucose} from '../GlucoseView/data/records';
import {glucoseStatus, slotLabelFor, STATUS_TEXT} from '../GlucoseView/data/constants';

const loadEntry = () => import('../GlucoseView/HomeGlucoseEntry');
const HomeGlucoseEntry = lazy(loadEntry);

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function latestReading(records: HomeViewModel['glucoseRecords']) {
    return records
        .map(toRxGlucose)
        .filter((r) => r.value > 0)
        .sort((a, b) => b.timestamp - a.timestamp)[0];
}

export function LatestGlucoseCard({vm}: {vm: HomeViewModel}) {
    const {glucoseRecords, setGlucoseRecords, isLargeFont} = vm;
    const latest = latestReading(glucoseRecords);
    const status = latest ? glucoseStatus(latest.value, latest.timeType) : null;
    const now = new Date();
    const measured = latest ? new Date(latest.timestamp) : null;
    const date = measured && (dayKey(measured) === dayKey(now) ? '今天' : `${pad(measured.getDate())}/${pad(measured.getMonth() + 1)}`);
    const time = measured && `${pad(measured.getHours())}:${pad(measured.getMinutes())}`;
    const [entryOpen, setEntryOpen] = useState(false);
    const [entryKey, setEntryKey] = useState(0);
    const [toast, setToast] = useState<string | null>(null);
    // D4: the reference paints 記錄血糖 on the frame after the tap. Loading the
    // chunk on the tap cost ~330ms, so it is fetched and mounted (closed: renders
    // nothing) once the page is idle.
    const [warm, setWarm] = useState(false);
    useEffect(() => {
        let live = true;
        const run = () => void loadEntry().then(() => live && setWarm(true), () => {});
        const w = window as Window & {requestIdleCallback?: (cb: () => void, o?: {timeout: number}) => number; cancelIdleCallback?: (id: number) => void};
        const id = w.requestIdleCallback ? w.requestIdleCallback(run, {timeout: 2500}) : window.setTimeout(run, 1200);
        return () => {
            live = false;
            if (w.requestIdleCallback) w.cancelIdleCallback?.(id);
            else window.clearTimeout(id);
        };
    }, []);
    useEffect(() => {
        if (!toast) return;
        const t = window.setTimeout(() => setToast(null), 3200);
        return () => window.clearTimeout(t);
    }, [toast]);

    return (
        <section className="home-summary-card home-glucose-card" aria-label="最新血糖">
            <h2>
                <span className="home-summary-icon">
                    <Droplet size={20} strokeWidth={1.8} aria-hidden />
                </span>
                最新血糖
                {status && (
                    <span className="home-glucose-status" data-status={status}>
                        {STATUS_TEXT[status]}
                    </span>
                )}
            </h2>
            <div className="home-glucose-body">
                <div className="home-glucose-reading">
                    <p className="home-summary-value">
                        <span>{latest ? latest.value.toFixed(1) : '—'}</span>
                        {latest && <small>mmol/L</small>}
                    </p>
                    <p className="home-summary-hint">
                        {latest ? `${date} ${time} · ${slotLabelFor(latest.timeType, latest.mealTag)}` : '尚未有血糖紀錄'}
                    </p>
                </div>
                <button
                    type="button"
                    className="home-summary-action"
                    data-verify="home-record-bg"
                    onClick={() => {
                        setEntryKey((k) => k + 1);
                        setEntryOpen(true);
                    }}
                >
                    <Plus size={16} aria-hidden />
                    <span>記錄血糖</span>
                </button>
            </div>
            {setGlucoseRecords && (warm || entryOpen || entryKey > 0) && (
                <Suspense fallback={null}>
                    <HomeGlucoseEntry
                        open={entryOpen}
                        formKey={entryKey}
                        onClose={() => setEntryOpen(false)}
                        glucoseRecords={glucoseRecords}
                        setGlucoseRecords={setGlucoseRecords}
                        isLargeFont={isLargeFont}
                        onSaved={() => {
                            setEntryOpen(false);
                            setToast('已成功記錄血糖');
                        }}
                    />
                </Suspense>
            )}
            {toast && <Toast tone="success" className="ds-shell-toast">{toast}</Toast>}
        </section>
    );
}
