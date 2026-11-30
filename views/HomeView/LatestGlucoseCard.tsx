import {lazy, Suspense, useEffect, useState} from 'react';
import {Toast, uiIcons} from '../../components/ui';
import type {HomeViewModel} from './useHomeViewModel';
import {glucoseCardStatus, glucosePeriodLabel} from './glucoseStatus';

const HomeGlucoseEntry = lazy(() => import('../GlucoseView/HomeGlucoseEntry'));

export function LatestGlucoseCard({vm}: {vm: HomeViewModel}) {
    const {glucoseRecords, setGlucoseRecords, isLargeFont} = vm;
    // Reference: the latest record that has a reading (symptom-only records are skipped).
    const latest = glucoseRecords.find((r) => parseFloat(String(r.value ?? '')) > 0);
    const status = glucoseCardStatus(latest);
    const period = latest ? glucosePeriodLabel(latest) : '';
    const Droplet = uiIcons.glucose;
    const [entryOpen, setEntryOpen] = useState(false);
    const [entryKey, setEntryKey] = useState(0);
    const [toast, setToast] = useState<string | null>(null);
    useEffect(() => {
        if (!toast) return;
        const t = window.setTimeout(() => setToast(null), 3200);
        return () => window.clearTimeout(t);
    }, [toast]);

    return (
        <section className={`ds-home-tile ds-home-tile-sky${status ? ` is-${status.tone}` : ''}`}>
            <p className="ds-home-tile-kicker">
                <Droplet size={18} strokeWidth={1.8} aria-hidden />
                最新血糖
            </p>
            {latest ? (
                <>
                    <p className="ds-home-tile-value">
                        <span>{latest.value}</span>
                        <span className="ds-home-tile-unit">mmol/L</span>
                    </p>
                    {status?.statusLabel && (
                        <p className="ds-home-tile-status">{status.statusLabel}</p>
                    )}
                    <p className="ds-home-tile-note">
                        {latest.date}{period ? ` · ${period}` : ''}
                    </p>
                </>
            ) : (
                <>
                    <p className="ds-home-tile-value ds-home-tile-empty">—</p>
                    <p className="ds-home-tile-note">尚未有血糖紀錄</p>
                </>
            )}
            <button
                type="button"
                className="ds-home-tile-btn ds-control"
                data-verify="home-record-bg"
                onClick={() => {
                    setEntryKey((k) => k + 1);
                    setEntryOpen(true);
                }}
            >
                + 記錄血糖
            </button>
            {setGlucoseRecords && (entryOpen || entryKey > 0) && (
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
