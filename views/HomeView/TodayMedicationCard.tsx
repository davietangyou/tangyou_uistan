import {Pill} from 'lucide-react';
import {View} from '../../utils/types';
import type {HomeViewModel} from './useHomeViewModel';
import {openMePage} from '../MeView/pages/meNav';

/**
 * 今日服藥 — read-only summary (owner decision 2026-11-28), drawn as the
 * reference home-medication-card. Reads the profile's medicationDetails and
 * dia_reminders_v2 only; it never writes or marks anything as taken (we keep
 * no intake confirmations, so the reference's "N / M 項已確認" bar has no data).
 */
export function TodayMedicationCard({vm}: {vm: HomeViewModel}) {
    const {setView, medicationReminders, medications} = vm;

    let headline: string;
    let unit = '';
    let hint: string;
    if (medicationReminders.length > 0) {
        const nowHm = new Date().toTimeString().slice(0, 5);
        const next = medicationReminders.find((r) => r.time >= nowHm);
        headline = String(medicationReminders.length);
        unit = '次提醒';
        hint = next ? `下次 · ${next.time}` : '今日提醒時間已過';
    } else {
        headline = '未設定';
        hint = medications.length ? '可稍後設定時間表' : '先加入藥物資料';
    }
    const empty = !unit;

    return (
        <section className="home-summary-card home-medication-card" aria-label="今日服藥">
            <h2>
                <span className="home-summary-icon">
                    <Pill size={20} strokeWidth={1.8} aria-hidden />
                </span>
                今日服藥
            </h2>
            <p className="home-summary-value" data-empty={empty}>
                <span>{headline}</span>
                {unit && <small>{unit}</small>}
            </p>
            <p className="home-summary-hint">{hint}</p>
            <button type="button" className="home-summary-action" data-verify="home-meds-open" onClick={() => { openMePage('medication'); setView(View.Me); }}>
                {medications.length ? '查看全部' : '管理藥物'}
            </button>
        </section>
    );
}
