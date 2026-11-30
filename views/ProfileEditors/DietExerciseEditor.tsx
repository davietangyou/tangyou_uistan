/**
 * 飲食與運動 — reference DietExerciseEditor (two folding panels). Same stored fields as before:
 * dietHabits, favoriteFoods, exerciseDaysPerWeek, exerciseMinutesPerSession, exerciseIntensity,
 * exerciseTypes, exerciseTypesOther, and exerciseWeekly from the existing calculateExerciseFromHabits.
 * 運動強度 stays (we already collect it; the reference has no such row). Picking 每週幾天 preselects
 * 約 30 分鐘 and 中等, exactly as our earlier lifestyle card did, so exerciseWeekly is derived as before.
 */
import { useState } from 'react';
import { Activity, ChevronDown, Utensils } from 'lucide-react';
import type { UserProfile } from '../../utils/types';
import { calculateExerciseFromHabits } from '../../domain/exercise';
import { EditorShell, type EditorIntent } from './EditorShell';
import { CardMultiSelect, ChoiceRows, Field, TextArea } from './controls';
import type { EditorProps } from './types';
import { DIET_HABIT_LABELS, EXERCISE_DAYS, EXERCISE_INTENSITY, EXERCISE_MINUTES, EXERCISE_TYPE_LABELS } from './labels';

const COMMON = ['WALK', 'TAICHI', 'STRETCH'];
const name = (list: { id: string; label: string }[], id?: string) => list.find((o) => o.id === id)?.label ?? '';

export function dietSummary(p: UserProfile) {
    const ids = p.dietHabits || [];
    return ids.length ? ids.map((id) => name(DIET_HABIT_LABELS, id) || id).join('、') : '未有填寫飲食習慣';
}
export function activitySummary(p: UserProfile) {
    const days = p.exerciseDaysPerWeek;
    if (days === '0') return '暫時沒有固定運動';
    if (!days) return '未有填寫活動習慣';
    const d = days === '5+' ? '5 天或以上' : `${days.replace('-', '–')} 天`;
    const acts = (p.exerciseTypes || []).map((id) => (id === 'OTHER' ? p.exerciseTypesOther?.trim() || '其他活動' : name(EXERCISE_TYPE_LABELS, id) || id)).join('、');
    const dur = name(EXERCISE_MINUTES, p.exerciseMinutesPerSession);
    return `每週${acts || '活動'} ${d}${dur ? `，每次${dur}` : ''}`;
}
/** Reference completion rule for this section. */
export function lifestyleComplete(p: UserProfile) {
    const days = p.exerciseDaysPerWeek;
    return (p.dietHabits || []).length > 0 && !!days && (days === '0' || !!p.exerciseMinutesPerSession && p.exerciseMinutesPerSession !== '0');
}

export function DietExerciseEditor({ profile, onBack, onSave }: EditorProps) {
    const [draft, setDraft] = useState<UserProfile>(profile);
    const [open, setOpen] = useState<'diet' | 'activity' | null>('diet');
    const patch = (next: Partial<UserProfile>) => setDraft((p) => ({ ...p, ...next }));
    const toggle = (key: 'dietHabits' | 'exerciseTypes', id: string) =>
        setDraft((p) => { const cur = p[key] || []; return { ...p, [key]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }; });
    const noActivity = !draft.exerciseDaysPerWeek || draft.exerciseDaysPerWeek === '0';

    const save = (intent: EditorIntent = 'save') => {
        const days = draft.exerciseDaysPerWeek || '';
        const mins = days === '0' ? '0' : draft.exerciseMinutesPerSession || '';
        const intensity = days === '0' ? undefined : draft.exerciseIntensity;
        const changedActivity = days !== (profile.exerciseDaysPerWeek || '') || mins !== (profile.exerciseMinutesPerSession || '') || intensity !== profile.exerciseIntensity;
        const next: UserProfile = {
            ...profile,
            dietHabits: draft.dietHabits || [],
            favoriteFoods: (draft.favoriteFoods || '').trim(),
            exerciseTypes: draft.exerciseTypes || [],
            exerciseTypesOther: (draft.exerciseTypesOther || '').trim(),
        };
        if (changedActivity) {
            next.exerciseDaysPerWeek = days;
            next.exerciseMinutesPerSession = mins;
            next.exerciseIntensity = intensity;
            next.exerciseWeekly = days ? calculateExerciseFromHabits(days, mins, intensity).category : profile.exerciseWeekly;
        }
        onSave(next, undefined, intent);
    };

    const recap = noActivity
        ? activitySummary(draft)
        : `每週活動：${name(EXERCISE_DAYS, draft.exerciseDaysPerWeek)}${draft.exerciseMinutesPerSession ? `・每次${name(EXERCISE_MINUTES, draft.exerciseMinutesPerSession)}` : ''}`;
    const scrollTop = () => document.querySelector('.profile-editor-scroll')?.scrollTo({ top: 0 });

    return (
        <EditorShell title="飲食與運動" onBack={onBack} onSave={save}>
            <div className="lifestyle-editor">
                <p className="profile-help lifestyle-intro">簡單記下日常習慣，之後也可以修改。</p>
                <section className="lifestyle-section lifestyle-diet">
                    <h2>
                        <button type="button" className="lifestyle-toggle" aria-expanded={open === 'diet'} aria-controls="lifestyle-diet-panel" onClick={() => setOpen(open === 'diet' ? null : 'diet')}>
                            <Utensils width={24} height={24} aria-hidden="true" />
                            <span>平時怎樣吃</span>
                            <ChevronDown width={20} height={20} aria-hidden="true" />
                        </button>
                    </h2>
                    {open !== 'diet' && <p className="lifestyle-summary">{(draft.dietHabits || []).length ? dietSummary(draft) : '未填寫'}</p>}
                    <div id="lifestyle-diet-panel" hidden={open !== 'diet'} className="lifestyle-panel">
                        <Field label="哪些較像您的習慣？可多選">
                            <CardMultiSelect ariaLabel="飲食習慣" options={DIET_HABIT_LABELS} selected={draft.dietHabits || []} onToggle={(id) => toggle('dietHabits', id)} />
                        </Field>
                        <details className="lifestyle-details">
                            <summary>
                                補充喜歡的食物（選填）{(draft.favoriteFoods || '').trim() && <span className="profile-help">已填寫</span>}
                                <ChevronDown width={20} height={20} aria-hidden="true" />
                            </summary>
                            <Field label="喜歡吃甚麼？">
                                <TextArea value={draft.favoriteFoods || ''} onChange={(e) => patch({ favoriteFoods: e.target.value })} placeholder="例如：蒸魚、雲吞麵、奶茶" />
                            </Field>
                        </details>
                        <button type="button" className="lifestyle-next" onClick={() => { setOpen('activity'); scrollTop(); }}>接著看看活動習慣</button>
                    </div>
                </section>
                <section className="lifestyle-section lifestyle-activity">
                    <h2>
                        <button type="button" className="lifestyle-toggle" aria-expanded={open === 'activity'} aria-controls="lifestyle-activity-panel" onClick={() => setOpen(open === 'activity' ? null : 'activity')}>
                            <Activity width={24} height={24} aria-hidden="true" />
                            <span>平時有沒有運動</span>
                            <ChevronDown width={20} height={20} aria-hidden="true" />
                        </button>
                    </h2>
                    {open !== 'activity' && <p className="lifestyle-summary">{!draft.exerciseDaysPerWeek ? '未填寫' : activitySummary(draft)}</p>}
                    <div id="lifestyle-activity-panel" hidden={open !== 'activity'} className="lifestyle-panel">
                        <Field label="每週活動幾天？">
                            <ChoiceRows ariaLabel="每週活動幾天" layout="segments" options={EXERCISE_DAYS} value={draft.exerciseDaysPerWeek} onChange={(v) => setDraft((p) => ({ ...p, exerciseDaysPerWeek: v, exerciseMinutesPerSession: v === '0' ? '0' : (p.exerciseMinutesPerSession && p.exerciseMinutesPerSession !== '0' ? p.exerciseMinutesPerSession : '30'), exerciseIntensity: v === '0' ? undefined : p.exerciseIntensity || 'MODERATE' }))} />
                        </Field>
                        {draft.exerciseDaysPerWeek === '0' && <p className="profile-help">已記下，暫時不用填寫下面的活動詳情。</p>}
                        {!noActivity && (
                            <>
                                <Field label="每次大約多久？">
                                    <ChoiceRows ariaLabel="每次活動時間" layout="segments" options={EXERCISE_MINUTES} value={draft.exerciseMinutesPerSession} onChange={(v) => patch({ exerciseMinutesPerSession: v })} />
                                </Field>
                                <Field label="活動強度">
                                    <ChoiceRows ariaLabel="活動強度" layout="segments" options={EXERCISE_INTENSITY} value={draft.exerciseIntensity} onChange={(v) => patch({ exerciseIntensity: v as UserProfile['exerciseIntensity'] })} />
                                </Field>
                                <Field label="通常做甚麼？（可多選）">
                                    <CardMultiSelect ariaLabel="常見活動" options={EXERCISE_TYPE_LABELS.filter((o) => COMMON.includes(o.id))} selected={draft.exerciseTypes || []} onToggle={(id) => toggle('exerciseTypes', id)} />
                                </Field>
                                <details className="lifestyle-details">
                                    <summary>
                                        更多活動
                                        {(draft.exerciseTypes || []).some((id) => !COMMON.includes(id)) && <span className="profile-help">有已選項目</span>}
                                        <ChevronDown width={20} height={20} aria-hidden="true" />
                                    </summary>
                                    <CardMultiSelect ariaLabel="更多活動" options={EXERCISE_TYPE_LABELS.filter((o) => !COMMON.includes(o.id))} selected={draft.exerciseTypes || []} onToggle={(id) => toggle('exerciseTypes', id)} />
                                    {(draft.exerciseTypes || []).includes('OTHER') && (
                                        <Field label="其他活動">
                                            <TextArea value={draft.exerciseTypesOther || ''} onChange={(e) => patch({ exerciseTypesOther: e.target.value })} placeholder="例如：乒乓球、跳舞" />
                                        </Field>
                                    )}
                                </details>
                            </>
                        )}
                        <p className="lifestyle-recap">{recap}</p>
                    </div>
                </section>
            </div>
        </EditorShell>
    );
}
