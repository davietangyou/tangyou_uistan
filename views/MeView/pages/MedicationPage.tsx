/**
 * 我的藥物 — overview, 新增藥物 (藥物資料) and 藥物詳情 screens over our existing medication list.
 * Writes medicationDetails [{name, dosage, usage}] plus the medications name string; names come from the
 * HA list or free text, and 拍照辨識 is the same request. Dosage / usage stay optional (1903 design, 2313
 * 一1 mergeUsage + 三4 isUnitOnlyDosage). 1212: can be opened nested from 糖尿病資料 (完成返回 footer) and
 * each overview card carries its own 刪除. 2026-12-10: dosage/usage entry, 藥物詳情 and scan merge restored.
 */
import { useMemo, useRef, useState } from 'react';
import { leaveGhost } from '../../../components/shell/leaveGhost';
import { Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Loader2, Pill, Plus, Trash2 } from 'lucide-react';
import type { UserProfile } from '../../../utils/types';
import { HK_HA_MEDICATION_GROUPS } from '../../../utils/constants';
import { confirmThen, flashToast } from '../../../components/ui';
import { DeviceModal } from '../../GlucoseView/parts/DeviceModal';
import { VirtualWheelColumn } from '../../GlucoseView/parts/RecordDateTimePicker';
import { PageLayer, useNestedBack } from './PageLayer';
import { useMedicationScan } from './useMedicationScan';
import { isUnitOnlyDosage, MedDosageUsageFields, mergeUsage } from './MedDosageUsageFields';

type Med = NonNullable<UserProfile['medicationDetails']>[number];
type Screen = { kind: 'overview' } | { kind: 'add' } | { kind: 'details'; index: number };

const CATALOG = HK_HA_MEDICATION_GROUPS.flatMap((g) => g.meds.map((m) => ({ name: m.name, label: m.label })));
const WHEEL_ITEMS = [{ id: '-1', label: '請選擇藥物' }, ...CATALOG.map((m, i) => ({ id: String(i), label: m.label }))];

const DOSAGE_NUMBER_HINT = '請在單位前補上數字（例如 500mg），或清空劑量。';

function withMeds(profile: UserProfile, meds: Med[]): UserProfile {
    return { ...profile, medicationDetails: meds, medications: meds.map((m) => m.name).join('、') };
}

/** The reference capsule (icons.tsx PillIcon), used on the 藥物詳情 hero. */
function Capsule({ size }: { size: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="8" width="18" height="8" rx="4" />
            <path d="M12 8v8" />
        </svg>
    );
}
function Badge({ tone = 'peach', hero = false }: { tone?: 'peach' | 'sage' | 'lilac'; hero?: boolean }) {
    // Detail hero capsule 28 (reference); list card uses the 1212 compact Pill 20 / 1.8.
    return <span className={`med-icon-badge med-icon-${tone}`} aria-hidden="true">{hero ? <Capsule size={28} /> : <Pill width={20} height={20} strokeWidth={1.8} />}</span>;
}

function PageHeader({ title, intro, onBack }: { title: string; intro: string; onBack: () => void }) {
    return (
        <header className="med-page-header">
            <button type="button" className="med-back-button" onClick={onBack} data-verify="page-back">
                <ChevronLeft width={25} height={25} aria-hidden="true" /><span>返回</span>
            </button>
            <div className="med-page-heading">
                <h1 tabIndex={-1}>{title}</h1>
                <p>{intro}</p>
            </div>
        </header>
    );
}

function NamePicker({ value, onConfirm, large }: { value: string; onConfirm: (name: string) => void; large: boolean }) {
    const [open, setOpen] = useState(false);
    const [manual, setManual] = useState(false);
    const [candidate, setCandidate] = useState('-1');
    const [custom, setCustom] = useState('');
    const [error, setError] = useState('');
    const openSheet = () => {
        const i = CATALOG.findIndex((m) => m.name === value);
        setCandidate(String(i));
        setManual(!!value && i === -1);
        setCustom(value);
        setError('');
        setOpen(true);
    };
    const done = () => {
        const name = manual ? custom.trim() : CATALOG[Number(candidate)]?.name || '';
        if (!name) { setError(manual ? '請填寫藥物名稱。' : '請先選擇藥物，或自行輸入。'); return; }
        onConfirm(name);
        setOpen(false);
    };
    return (
        <>
            <div className="care-field">
                <span id="med-name-label">藥物名稱</span>
                <button type="button" className="med-unit-trigger med-name-trigger" aria-labelledby="med-name-label med-name-value" aria-haspopup="dialog" aria-expanded={open} onClick={openSheet} data-verify="med-name">
                    <span id="med-name-value" className={!value ? 'med-name-placeholder' : undefined}>{CATALOG.find((m) => m.name === value)?.label || value || '輸入藥物名稱'}</span>
                    <ChevronDown width={21} height={21} aria-hidden="true" />
                </button>
            </div>
            <DeviceModal open={open} onClose={() => setOpen(false)} label="med-name-title" className="med-name-sheet medication-picker-theme">
                <div className="med-name-content">
                    <div className="med-name-header">
                        <button type="button" onClick={() => setOpen(false)}>取消</button>
                        <h2 id="med-name-title">{manual ? '自行輸入藥物' : '選擇藥物'}</h2>
                        <button type="button" onClick={done} data-verify="med-name-done">完成</button>
                    </div>
                    {manual ? (
                        <div className="care-field med-name-custom">
                            <span>藥物名稱</span>
                            <div className="med-name-input-row">
                                <input aria-label="藥物名稱" value={custom} maxLength={200} autoComplete="off" placeholder="輸入藥物名稱" aria-invalid={!!error}
                                    onChange={(e) => { setCustom(e.target.value); setError(''); }} data-verify="med-name-input" />
                            </div>
                            {error && <span role="alert" className="med-name-error">{error}</span>}
                        </div>
                    ) : (
                        <div className="med-name-wheel">
                            <VirtualWheelColumn items={WHEEL_ITEMS} selectedId={candidate} onSelect={setCandidate} instanceKey={0} label="藥物名單" itemHeight={large ? 132 : 100} visibleItems={3} />
                        </div>
                    )}
                    {!manual && error && <p role="alert" className="med-name-error">{error}</p>}
                    <button type="button" className={`med-name-mode${manual ? '' : ' med-name-manual-entry'}`} onClick={() => { setManual(!manual); setError(''); }} data-verify="med-name-mode">
                        {manual ? '返回藥物名單' : '找不到藥物？自行輸入'}
                    </button>
                </div>
            </DeviceModal>
        </>
    );
}

export function MedicationPage({ profile, setProfile, large, onClose, nested = false }: { profile: UserProfile; setProfile: (p: UserProfile) => void; large: boolean; onClose: () => void; nested?: boolean }) {
    const [screen, setScreenNow] = useState<Screen>({ kind: 'overview' });
    // D4: the reference's medication page stack (AnimatePresence of page surfaces): a pushed screen
    // enters x16 + fade 240ms while the one it covers leaves x16 + fade 200ms underneath; on back the
    // top screen leaves the same way over the revealed one, which does not move.
    const screenEl = useRef<HTMLDivElement>(null);
    const setScreen = (next: Screen) => {
        const node = screenEl.current;
        const forward = next.kind !== 'overview';
        if (node?.parentNode && next.kind !== screen.kind) leaveGhost(node, node.parentNode, 200, { before: forward, className: forward ? 'is-under' : 'is-over' });
        setScreenNow(next);
    };
    const [collapsed, setCollapsed] = useState(false);

    // Add form state
    const [name, setName] = useState('');
    const [dosage, setDosage] = useState('');
    const [usage, setUsage] = useState('');
    const [nameError, setNameError] = useState('');
    const [dosageError, setDosageError] = useState('');

    // Edit (details) form state
    const [editName, setEditName] = useState('');
    const [editDosage, setEditDosage] = useState('');
    const [editUsage, setEditUsage] = useState('');
    const [editError, setEditError] = useState('');
    const [editDosageError, setEditDosageError] = useState('');

    const meds = useMemo(() => profile.medicationDetails || [], [profile.medicationDetails]);
    const scan = useMedicationScan(profile, setProfile);
    const toOverview = useNestedBack(screen.kind !== 'overview', () => setScreen({ kind: 'overview' }));

    const openAdd = () => {
        setName('');
        setDosage('');
        setUsage('');
        setNameError('');
        setDosageError('');
        scan.setScanFeedback(null);
        setScreen({ kind: 'add' });
    };

    const openDetails = (index: number) => {
        const target = meds[index];
        if (!target) return;
        setEditName(target.name || '');
        setEditDosage(target.dosage || '');
        setEditUsage(target.usage || '');
        setEditError('');
        setEditDosageError('');
        setScreen({ kind: 'details', index });
    };

    const save = () => {
        const n = name.trim();
        const d = dosage.trim();
        const u = usage.trim();
        if (!n) { setNameError('請填寫藥物名稱。'); return; }
        if (isUnitOnlyDosage(d)) { setDosageError(DOSAGE_NUMBER_HINT); return; }
        const existingIdx = meds.findIndex((m) => m.name.toLowerCase() === n.toLowerCase());
        if (existingIdx >= 0) {
            const current = meds[existingIdx];
            // 合併更新：只換這次新填的部分，沒有填的部分保留原有紀錄。
            const mergedUsage = mergeUsage(current.usage || '', u);
            const nextDosage = d || current.dosage || '';
            const nextUsage = mergedUsage ?? (current.usage || '');
            const changed = nextDosage !== (current.dosage || '') || nextUsage !== (current.usage || '');
            if (changed) {
                const updated = meds.map((m, i) => i === existingIdx ? { ...m, dosage: nextDosage, usage: nextUsage } : m);
                setProfile(withMeds(profile, updated));
            }
            if (u && mergedUsage === null) {
                flashToast(changed
                    ? '已更新劑量。原有服用方式未改動，如需修改請到「藥物詳情」。'
                    : '這款藥物已在清單中。原有服用方式未改動，如需修改請到「藥物詳情」。');
            } else {
                flashToast(changed ? '已更新該藥物的劑量與用法。' : '這款藥物已在清單中。');
            }
        } else {
            setProfile(withMeds(profile, [...meds, { name: n, dosage: d, usage: u }]));
            flashToast('已儲存藥物資料。');
        }
        setScreen({ kind: 'overview' });
    };

    const saveEdit = (idx: number) => {
        const n = editName.trim();
        const d = editDosage.trim();
        const u = editUsage.trim();
        if (!n) { setEditError('請填寫藥物名稱。'); return; }
        if (isUnitOnlyDosage(d)) { setEditDosageError(DOSAGE_NUMBER_HINT); return; }
        const duplicateIdx = meds.findIndex((m, i) => i !== idx && m.name.toLowerCase() === n.toLowerCase());
        if (duplicateIdx >= 0) {
            setEditError('清單中已有同名藥物，請先核對。');
            return;
        }
        const updated = meds.map((m, i) => (i === idx ? { name: n, dosage: d, usage: u } : m));
        setProfile(withMeds(profile, updated));
        flashToast('已儲存藥物修改。');
        setScreen({ kind: 'overview' });
    };

    const removeMed = (idx: number) => {
        const target = meds[idx];
        if (!target) return;
        confirmThen(`刪除「${target.name}」？`, '刪除後可隨時重新添加。', '刪除', () => {
            setProfile(withMeds(profile, meds.filter((_, i) => i !== idx)));
            flashToast('已刪除藥物。');
        });
    };

    const scanInput = (
        <input type="file" accept="image/*" capture="environment" ref={scan.fileInputRef} className="hidden" onChange={scan.handleMedPhotoUpload} />
    );

    const addPreviewMeta = [dosage.trim(), usage.trim()].filter(Boolean).join(' · ');

    return (
        <PageLayer onClose={onClose} label="我的藥物" className={nested ? 'ds-med-page ds-med-page-nested' : 'ds-med-page'}>
            {({ back }) => {
                if (screen.kind === 'add') return (
                    <div className="ds-ref-page-scroll ds-med-push" ref={screenEl} key="add">
                        <div className="care-page medication-workflow med-wizard-page med-basic-edit-page">
                            <header className="med-wizard-header">
                                <button type="button" className="med-back-button" onClick={toOverview} data-verify="page-back">
                                    <ChevronLeft width={25} height={25} aria-hidden="true" /><span>返回</span>
                                </button>
                                <div><p>新增藥物</p><h1 tabIndex={-1}>藥物資料</h1></div>
                            </header>
                            <section className="med-wizard-context">
                                <span aria-hidden="true"><Pill width={24} height={24} strokeWidth={1.8} /></span>
                                <div>
                                    <strong>{name ? (CATALOG.find((m) => m.name === name)?.label || name) : '尚未命名的藥物'}</strong>
                                    <small>{addPreviewMeta || '選擇或填寫藥名即可儲存，劑量與用法可選填'}</small>
                                </div>
                            </section>
                            <form noValidate className="med-basic-edit-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
                                <section className="med-wizard-card">
                                    <NamePicker value={name} onConfirm={(n) => { setName(n); setNameError(''); }} large={large} />
                                    {nameError && <p role="alert" className="med-name-error">{nameError}</p>}

                                    <MedDosageUsageFields
                                        idPrefix="med-add"
                                        dosage={dosage}
                                        onDosageChange={(v) => { setDosage(v); setDosageError(''); }}
                                        dosageError={dosageError}
                                        usage={usage}
                                        onUsageChange={setUsage}
                                    />

                                    <div className="care-field ds-med-scan">
                                        <span>或拍照加入</span>
                                        <p className="care-muted">拍攝醫院藥袋或藥盒標籤，AI 會自動辨識藥名、劑量與用法並加入清單，請核對結果。</p>
                                        {scanInput}
                                        <button type="button" className="care-secondary" disabled={scan.isScanningMed} onClick={() => scan.fileInputRef.current?.click()} data-verify="med-scan">
                                            {scan.isScanningMed ? <><Loader2 className="ds-pf-spin" width={21} height={21} aria-hidden="true" /><span>AI 正在辨識藥袋上的藥物資訊...</span></>
                                                : <><Camera width={21} height={21} aria-hidden="true" /><span>拍照 / 上傳藥物照片</span></>}
                                        </button>
                                        {scan.scanFeedback && <p className={scan.scanFeedback.type === 'success' ? 'care-muted' : 'care-warning'} role="status">{scan.scanFeedback.message}</p>}
                                    </div>
                                </section>
                                <footer className="med-wizard-actions">
                                    <button type="button" className="med-wizard-secondary" onClick={toOverview}>取消</button>
                                    <button type="submit" className="med-wizard-primary" data-verify="med-save">儲存藥物</button>
                                </footer>
                            </form>
                        </div>
                    </div>
                );
                if (screen.kind === 'details' && meds[screen.index]) {
                    const med = meds[screen.index];
                    const idx = screen.index;
                    const hasChanges = editName.trim() !== (med.name || '').trim()
                        || editDosage.trim() !== (med.dosage || '').trim()
                        || editUsage.trim() !== (med.usage || '').trim();
                    return (
                        <div className="ds-ref-page-scroll ds-med-push" ref={screenEl} key="details">
                            <div className="care-page medication-workflow med-details-page">
                                <PageHeader title="藥物詳情" intro="查看或補充劑量與服用方式，讓問 AI 解讀更準確。" onBack={toOverview} />
                                <section className="med-detail-hero">
                                    <div className="med-detail-identity">
                                        <Badge hero />
                                        <div>
                                            <p className="care-eyebrow">已登記藥物</p>
                                            <h2>{editName || med.name}</h2>
                                            {editDosage.trim() && <p className="ds-med-hero-dosage">{editDosage.trim()}</p>}
                                        </div>
                                    </div>
                                    {editUsage.trim() ? (
                                        <p className="med-detail-advice"><Clock3 size={20} strokeWidth={1.8} aria-hidden="true" /><span>{editUsage.trim()}</span></p>
                                    ) : (
                                        <p className="ds-med-hero-empty">尚未填寫服用方式，可在下方點選補充（選填）</p>
                                    )}
                                </section>

                                <form noValidate className="med-basic-edit-form ds-med-edit-form" onSubmit={(e) => { e.preventDefault(); saveEdit(idx); }}>
                                    <section className="med-wizard-card">
                                        <NamePicker value={editName} onConfirm={(n) => { setEditName(n); setEditError(''); }} large={large} />
                                        {editError && <p role="alert" className="med-name-error">{editError}</p>}

                                        <MedDosageUsageFields
                                            idPrefix="med-edit"
                                            dosage={editDosage}
                                            onDosageChange={(v) => { setEditDosage(v); setEditDosageError(''); }}
                                            dosageError={editDosageError}
                                            usage={editUsage}
                                            onUsageChange={setEditUsage}
                                        />

                                        <button
                                            type="submit"
                                            className="care-primary ds-med-edit-save"
                                            disabled={!hasChanges}
                                            data-verify="med-edit-save"
                                        >
                                            <Check width={20} height={20} aria-hidden="true" />
                                            <span>{hasChanges ? '儲存修改' : '已為最新資料'}</span>
                                        </button>
                                    </section>
                                </form>

                                <section className="med-secondary-zone" aria-label="其他藥物操作">
                                    <button type="button" className="care-danger" data-verify="med-detail-delete" onClick={() => confirmThen(`刪除「${med.name}」？`, '刪除後要重新輸入或拍照辨識。', '刪除', () => {
                                        setProfile(withMeds(profile, meds.filter((_, i) => i !== idx)));
                                        setScreen({ kind: 'overview' });
                                        flashToast('已刪除藥物。');
                                    })}>
                                        <span className="med-action-label"><Trash2 width={21} height={21} aria-hidden="true" />刪除藥物</span>
                                    </button>
                                </section>
                            </div>
                        </div>
                    );
                }
                return (
                    <div className="ds-ref-page-scroll" ref={screenEl} key="overview">
                        <div className="care-page medication-workflow med-overview-page">
                            <PageHeader title="我的藥物" intro="記錄正在使用的藥物、劑量與服用時間。" onBack={back} />
                            <button type="button" className="med-add-button" onClick={openAdd} data-verify="med-add">
                                <span className="med-add-symbol" aria-hidden="true"><Plus width={20} height={20} strokeWidth={2.3} /></span>
                                <span>新增藥物</span>
                                <ChevronRight className="med-add-chevron" width={20} height={20} aria-hidden="true" />
                            </button>
                            {meds.length > 0 ? (
                                <section className="med-list-section">
                                    <div className="med-list-heading">
                                        <div><h2>我的藥物<span> · {meds.length} 項</span></h2></div>
                                        <div className="med-list-actions">
                                            <button type="button" className="med-list-quick-add" onClick={openAdd} aria-label="添加藥物">
                                                <Plus width={17} height={17} strokeWidth={2.2} aria-hidden="true" />
                                                <span>添加</span>
                                            </button>
                                            {meds.length > 1 && (
                                                <button type="button" className="med-list-toggle" aria-expanded={!collapsed} aria-controls="medication-overview-list" onClick={() => setCollapsed(!collapsed)}>
                                                    <span>{collapsed ? '展開' : '收起'}</span><ChevronDown width={20} height={20} aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <div id="medication-overview-list" className="medication-card-list" data-collapsed={collapsed} data-multiple={meds.length > 1}>
                                        {meds.map((m, i) => {
                                            const meta = [m.dosage?.trim(), m.usage?.trim()].filter(Boolean).join(' · ');
                                            return (
                                                <div key={`${m.name}-${i}`} className="care-medication-card med-overview-card" data-verify="med-card">
                                                    <button type="button" className="med-overview-lead med-overview-open" onClick={() => openDetails(i)} aria-label={`查看 ${m.name} 詳情${meta ? `：${meta}` : ''}`} data-verify="med-open-details">
                                                        <Badge />
                                                        <span className="med-overview-copy">
                                                            <strong>{m.name}</strong>
                                                            <span>{meta || '已登記藥物資料'}</span>
                                                        </span>
                                                        <ChevronRight className="med-overview-open-chevron" width={18} height={18} aria-hidden="true" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="med-card-delete-btn"
                                                        data-verify="med-delete"
                                                        aria-label={`刪除 ${m.name}`}
                                                        onClick={() => removeMed(i)}
                                                    >
                                                        <Trash2 width={17} height={17} strokeWidth={2} aria-hidden="true" />
                                                        <span>刪除</span>
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </section>
                            ) : (
                                <p className="care-muted ds-med-empty">尚未登記任何藥物。按「新增藥物」選擇或拍照加入。</p>
                            )}
                            {nested && (
                                <div className="ds-med-nested-footer">
                                    <button type="button" className="care-primary ds-med-nested-done" onClick={back} data-verify="med-done-return">
                                        <Check width={20} height={20} aria-hidden="true" />
                                        <span>完成，返回繼續填寫</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                );
            }}
        </PageLayer>
    );
}
