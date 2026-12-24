import {useCallback, useEffect, useRef, useState} from 'react';
import type {SetStateAction} from 'react';
import type {GlucoseRecord, HbA1cRecord} from '../../utils/types';
import {
    emptyGlucoseDraft,
    sortGlucoseRecords,
    buildGlucoseRecord,
    sortHbA1cRecords,
    buildHbA1cRecord,
    localStore,
} from '../../domain';
import type {NewGlucoseDraft} from '../../domain';

export function useRecordsState() {
    const [glucoseRecords, setGlucoseRecordsRaw] = useState<GlucoseRecord[]>(() => localStore.loadGlucoseRecords());
    const glucoseRef = useRef<GlucoseRecord[]>(glucoseRecords);
    glucoseRef.current = glucoseRecords;

    const [hba1cRecords, setHba1cRecordsRaw] = useState<HbA1cRecord[]>(() => localStore.loadHbA1cRecords());
    const hba1cRef = useRef<HbA1cRecord[]>(hba1cRecords);
    hba1cRef.current = hba1cRecords;

    const [newGlucose, setNewGlucose] = useState<NewGlucoseDraft>(emptyGlucoseDraft());
    const [newHbA1c, setNewHbA1c] = useState({value: '', date: new Date().toISOString().split('T')[0]});

    useEffect(() => localStore.subscribeRemoteApply((areas) => {
        if (areas.includes('glucose')) {
            const freshG = localStore.loadGlucoseRecords();
            glucoseRef.current = freshG;
            setGlucoseRecordsRaw(freshG);
        }
        if (areas.includes('hba1c')) {
            const freshH = localStore.loadHbA1cRecords();
            hba1cRef.current = freshH;
            setHba1cRecordsRaw(freshH);
        }
    }), []);

    const setGlucoseRecords = useCallback((action: SetStateAction<GlucoseRecord[]>) => {
        const prev = glucoseRef.current;
        const next = typeof action === 'function' ? action(prev) : action;
        localStore.reconcileGlucoseRecords(prev, next);
        glucoseRef.current = next;
        setGlucoseRecordsRaw(next);
    }, []);

    const setHba1cRecords = useCallback((action: SetStateAction<HbA1cRecord[]>) => {
        const prev = hba1cRef.current;
        const next = typeof action === 'function' ? action(prev) : action;
        localStore.reconcileHbA1cRecords(prev, next);
        hba1cRef.current = next;
        setHba1cRecordsRaw(next);
    }, []);

    // 添加血糖或症狀記錄
    const addGlucoseRecord = () => {
        const built = buildGlucoseRecord(newGlucose);
        if (built.ok === false) {
            if (built.reason === 'missing-time-type') {
                alert('請先選擇「測量時間點」噢！');
            }
            return;
        }
        const record: GlucoseRecord = { ...built.record, id: localStore.createRecordId() };
        setGlucoseRecords(sortGlucoseRecords([record, ...glucoseRef.current]));
        setNewGlucose(emptyGlucoseDraft());
    };

    // 添加 HbA1c 記錄
    const addHbA1cRecord = () => {
        const built = buildHbA1cRecord(newHbA1c.value, newHbA1c.date);
        if (!built) return;
        const record: HbA1cRecord = { ...built, id: localStore.createRecordId() };
        setHba1cRecords(sortHbA1cRecords([record, ...hba1cRef.current]));
        setNewHbA1c({...newHbA1c, value: ''});
    };

    // 生成并下載問診筆記

    return {
        glucoseRecords, setGlucoseRecords,
        newGlucose, setNewGlucose,
        hba1cRecords, setHba1cRecords,
        newHbA1c, setNewHbA1c,
        addGlucoseRecord,
        addHbA1cRecord,
    };
}
