/**
 * 紀錄 tab, aligned to the reference app (DiaGuide HK): three sections
 * 血糖與糖化 / 症狀紀錄 / 歷史紀錄, glucose and HbA1c entry / edit as sub-pages.
 * Records are read and written through data/records.ts, which keeps the
 * stored dia_glucose / dia_hba1c shape (it is what 問 AI sends).
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {GlucoseViewProps} from './types';
import {SubPage} from '../../components/shell/SubPage';
import {useViewActive} from '../../components/shell/viewPane';
import {Toast} from '../../components/ui';
import {RxLargeFont, useRxClass} from './parts/DeviceModal';
import {RecordsOverview, type VerifyFocus} from './parts/RecordsOverview';
import {BackupNudgeBanner} from '../MeView/pages/BackupNudgeBanner';
import {loadSyncMeta, localStore} from '../../domain';
import {GlucoseForm} from './parts/GlucoseForm';
import {HbA1cForm} from './parts/HbA1cForm';
import {RecordMissing} from './parts/RecordMissing';
import {appConfirm} from '../../components/ui';
import {hapticImpact, hapticNotification} from '../../platform/haptics';
import {
    addGlucose, deleteGlucose, deleteHbA1c, saveHbA1c, toRxGlucose, toRxHbA1c, updateGlucose,
    type RxGlucoseInput,
} from './data/records';

type Entry =
    | {kind: 'glucose'; mode: 'add'}
    | {kind: 'glucose'; mode: 'edit'; id: string}
    | {kind: 'hba1c'; id?: string};

export const GlucoseView: React.FC<GlucoseViewProps> = (props) => (
    <RxLargeFont.Provider value={Boolean(props.isLargeFont)}>
        <Records {...props} />
    </RxLargeFont.Provider>
);

function Records({glucoseRecords, setGlucoseRecords, hba1cRecords, setHba1cRecords}: GlucoseViewProps) {
    const rx = useRxClass();
    const records = useMemo(() => glucoseRecords.map(toRxGlucose).sort((a, b) => b.timestamp - a.timestamp), [glucoseRecords]);
    const hba1c = useMemo(() => hba1cRecords.map(toRxHbA1c).sort((a, b) => b.date.localeCompare(a.date) || b.timestamp - a.timestamp), [hba1cRecords]);

    // Latest lists for handlers that run after an await (confirm dialog).
    const glucoseRef = useRef(glucoseRecords);
    glucoseRef.current = glucoseRecords;
    const hba1cRef = useRef(hba1cRecords);
    hba1cRef.current = hba1cRecords;

    const [entry, setEntry] = useState<Entry | null>(null);
    const [entryKey, setEntryKey] = useState(0);
    const [entryOpen, setEntryOpen] = useState(false);
    const isActive = useViewActive();
    const [keepForm, setKeepForm] = useState(false);
    useEffect(() => {
        if (!isActive || keepForm) return;
        const w = window as Window & {requestIdleCallback?: (cb: () => void, o?: {timeout: number}) => number; cancelIdleCallback?: (id: number) => void};
        const run = () => setKeepForm(true);
        const id = w.requestIdleCallback ? w.requestIdleCallback(run, {timeout: 600}) : window.setTimeout(run, 120);
        return () => {
            if (w.requestIdleCallback) w.cancelIdleCallback?.(id);
            else window.clearTimeout(id);
        };
    }, [isActive, keepForm]);
    const open = (next: Entry) => {
        hapticImpact('light');
        setEntry(next);
        setEntryKey((k) => k + 1);
        setEntryOpen(true);
    };
    const close = () => setEntryOpen(false);

    const [focus, setFocus] = useState<VerifyFocus | null>(null);
    const newId = (before: {id: string}[], after: {id: string}[]) => {
        const known = new Set(before.map((r) => r.id));
        return after.find((r) => !known.has(r.id))?.id;
    };

    const [toast, setToast] = useState<string | null>(null);
    useEffect(() => {
        if (!toast) return;
        const t = window.setTimeout(() => setToast(null), 3200);
        return () => window.clearTimeout(t);
    }, [toast]);
    const onToast = useCallback((message: string) => setToast(message), []);

    const editing = entry?.kind === 'glucose' && entry.mode === 'edit' ? records.find((r) => r.id === entry.id) : undefined;
    const editingHbA1c = entry?.kind === 'hba1c' && entry.id ? hba1c.find((r) => r.id === entry.id) : undefined;

    const submitGlucose = (input: RxGlucoseInput) => {
        if (entry?.kind === 'glucose' && entry.mode === 'edit') {
            setGlucoseRecords(updateGlucose(glucoseRef.current, entry.id, input));
            setFocus({kind: 'glucose', id: entry.id});
            hapticNotification('success');
            close();
            setToast('已成功儲存修改');
        } else {
            const next = addGlucose(glucoseRef.current, input);
            setGlucoseRecords(next);
            const id = newId(glucoseRef.current, next);
            if (id) setFocus({kind: 'glucose', id});
            hapticNotification('success');
            close();
            setToast('已成功記錄血糖');
        }
    };
    const deleteEditing = async () => {
        if (entry?.kind !== 'glucose' || entry.mode !== 'edit') return;
        const ok = await appConfirm('刪除後無法復原，這筆紀錄將從歷史紀錄及分析中移除。', {title: '刪除這筆血糖紀錄？', confirmLabel: '確定刪除', cancelLabel: '取消', tone: 'danger', appearance: 'record'});
        if (!ok) return;
        try {
            setGlucoseRecords(deleteGlucose(glucoseRef.current, entry.id));
            close();
            setToast(loadSyncMeta().origin_account_id && !loadSyncMeta().active_user_id ? '已從這部手機刪除，雲端備份不受影響' : '已刪除紀錄');
        } catch {
            setToast('未能刪除，原有紀錄已保留。請再試一次。');
        }
    };

    const title = entry?.kind === 'hba1c'
        ? (entry.id ? '編輯糖化紀錄' : '記錄糖化血色素')
        : entry?.mode === 'edit' ? '編輯血糖紀錄' : '記錄血糖';

    return (
        <div className={`ds-root ds-records-rx ${rx}`}>
            <BackupNudgeBanner
                glucoseCount={glucoseRecords.length}
                hasMedications={Boolean(localStore.loadProfile().medicationDetails?.length)}
                onOpenBackup={() => window.dispatchEvent(new CustomEvent('ty:navigate-account-sync'))}
            />
            <RecordsOverview
                verifyFocus={focus}
                records={records}
                hba1cRecords={hba1c}
                onRecord={() => open({kind: 'glucose', mode: 'add'})}
                onRecordHbA1c={() => open({kind: 'hba1c'})}
                onOpenRecord={(id) => open({kind: 'glucose', mode: 'edit', id})}
                onOpenHbA1c={(id) => open({kind: 'hba1c', id})}
                onSaveSymptom={(input) => setGlucoseRecords(addGlucose(glucoseRef.current, input))}
                onDeleteRecord={(id) => setGlucoseRecords(deleteGlucose(glucoseRef.current, id))}
                onToast={onToast}
            />
            <SubPage open={entryOpen} title={title} onBack={close} className="rx-entry-page" keepMounted={keepForm && entry?.kind !== 'hba1c'}>
                {/* Same wrappers as the reference RecordView / HbA1cRecordView (its CSS keys on them); the header is SubPage's. */}
                <div className={`${rx} ${entry?.kind === 'hba1c' ? 'hba1c-entry' : 'record-entry record-entry-page'} min-h-full bg-app-bg`}>
                    {(entry?.kind === 'hba1c' ? false : (keepForm || entry?.kind === 'glucose')) && (
                        <div className="mx-auto max-w-[520px] px-[18px] pb-[max(8px,env(safe-area-inset-bottom))]">
                            {entry?.kind === 'glucose' && entry.mode === 'edit' && !editing
                                ? <RecordMissing onBack={close} />
                                : <GlucoseForm mode={entry?.kind === 'glucose' && entry.mode === 'edit' ? 'edit' : 'add'} initial={editing} revision={entryKey} onSubmit={submitGlucose} onDelete={entry?.kind === 'glucose' && entry.mode === 'edit' ? deleteEditing : undefined} />}
                        </div>
                    )}
                    {entry?.kind === 'hba1c' && (
                        <HbA1cForm
                            editing={Boolean(entry.id)}
                            record={editingHbA1c}
                            onBack={close}
                            onSave={(input, id) => {
                                const next = saveHbA1c(hba1cRef.current, input, id);
                                setHba1cRecords(next);
                                const saved = id ?? newId(hba1cRef.current, next);
                                if (saved) setFocus({kind: 'hba1c', id: saved});
                            }}
                            onDelete={(id) => setHba1cRecords(deleteHbA1c(hba1cRef.current, id))}
                            onToast={onToast}
                        />
                    )}
                </div>
            </SubPage>
            {toast && <Toast tone="success" className="ds-shell-toast">{toast}</Toast>}
        </div>
    );
}
