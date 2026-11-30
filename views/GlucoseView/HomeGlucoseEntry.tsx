/**
 * 記錄血糖 opened from 首頁 (reference: the record page opens over home and
 * saving returns to home with 已成功記錄血糖). Same form and storage path as
 * the 紀錄 tab; loaded on demand so the home chunk stays small.
 */
import React from 'react';
import type {GlucoseRecord} from '../../utils/types';
import {SubPage} from '../../components/shell/SubPage';
import {RxLargeFont, useRxClass} from './parts/DeviceModal';
import {GlucoseForm} from './parts/GlucoseForm';
import {addGlucose} from './data/records';

export interface HomeGlucoseEntryProps {
    open: boolean;
    onClose: () => void;
    glucoseRecords: GlucoseRecord[];
    setGlucoseRecords: (records: GlucoseRecord[]) => void;
    isLargeFont?: boolean;
    onSaved: () => void;
    formKey: number;
}

export default function HomeGlucoseEntry(props: HomeGlucoseEntryProps) {
    return (
        <RxLargeFont.Provider value={Boolean(props.isLargeFont)}>
            <Entry {...props} />
        </RxLargeFont.Provider>
    );
}

function Entry({open, onClose, glucoseRecords, setGlucoseRecords, onSaved, formKey}: HomeGlucoseEntryProps) {
    const rx = useRxClass();
    return (
        <SubPage open={open} title="記錄血糖" onBack={onClose} className="rx-entry-page" keepMounted>
            <div className={`${rx} record-entry record-entry-page min-h-full bg-app-bg`}>
                <div className="mx-auto max-w-[520px] px-[18px] pb-[max(24px,env(safe-area-inset-bottom))]">
                    <GlucoseForm
                        mode="add"
                        revision={formKey}
                        onSubmit={(input) => {
                            setGlucoseRecords(addGlucose(glucoseRecords, input));
                            onSaved();
                        }}
                    />
                </div>
            </div>
        </SubPage>
    );
}
