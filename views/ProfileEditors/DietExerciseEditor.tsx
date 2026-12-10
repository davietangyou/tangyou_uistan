/**
 * 飲食與運動 — reference DietExerciseEditor (two folding panels). Same stored fields as before:
 * dietHabits, favoriteFoods, exerciseDaysPerWeek, exerciseMinutesPerSession, exerciseIntensity,
 * exerciseTypes, exerciseTypesOther, and exerciseWeekly from the existing calculateExerciseFromHabits.
 * 運動強度 stays (we already collect it; the reference has no such row). Picking 每週幾天 preselects
 * 約 30 分鐘 and 中等, exactly as our earlier lifestyle card did, so exerciseWeekly is derived as before.
 * 1212: diet options are the 8 clinical ones (HOME_COOK retired); 活動 uses the clinical-impact labels.
 * 2026-12-10: 活動 is picked again as structured exerciseTypes ids (常見 + 更多活動) so the backend's
 * comorbidity exercise-conflict checks (RESISTANCE / HIKE with OA or 糖尿上眼) keep working; the 1212
 * free-text box stays as the optional 補充 and is stored as OTHER + exerciseTypesOther.
 */
import { useState } from 'react';
import { Activity, ChevronDown, Utensils } from 'lucide-react';
import type { UserProfile } from '../../utils/types';
import { calculateExerciseFromHabits } from '../../domain/exercise';
import { EditorShell, type EditorIntent } from './EditorShell';
import { CardMultiSelect, ChoiceRows, Field, TextArea } from './controls';
import type { EditorProps } from './types';
import { DIET_HABIT_LABELS, EXERCISE_DAYS, EXERCISE_INTENSITY, EXERCISE_MINUTES, EXERCISE_TYPE_LABELS } from './labels';

const LEGACY_ACTIVITY_NAMES: Record<string, string> = {
    WALK: '散步／快步行',
    RESISTANCE: '肌力／抗阻訓練',
    TAICHI: '太極／拉筋／椅子操',
    SWIM: '游泳／水中健體',
    CYCLE: '健身單車／慢跑',
    STRETCH: '拉筋／椅子操',
    HIKE: '行山／慢跑',
};
const name = (list: { id: string; label: string }[], id?: string) => list.find((o) => o.id === id)?.label ?? '';

/** 常見 activities shown directly; the rest sit under 更多活動 (1903 layout, 1212 clinical labels). */
const COMMON = ['WALK', 'TAICHI', 'SWIM'];
const PICKABLE = EXERCISE_TYPE_LABELS.filter((o) => o.id !== 'OTHER');
/** Ids no longer offered by the 1212 labels (CYCLE, STRETCH) stay visible (and can be unticked) if a profile has them. */
function moreOptions(selected: string[]) {
    const legacy = selected
        .filter((id) => id !== 'OTHER' && !PICKABLE.some((o) => o.id === id))
        .map((id) => ({ id, label: LEGACY_ACTIVITY_NAMES[id] || id }));
    return [...PICKABLE.filter((o) => !COMMON.includes(o.id)), ...legacy];
}

function initialActivityText(p: UserProfile) {
    const parts = (p.exerciseTypes || [])
        .filter((id) => id !== 'OTHER')
        .map((id) => LEGACY_ACTIVITY_NAMES[id] || name(EXERCISE_TYPE_LABELS, id) || id);
    const custom = (p.exerciseTypesOther || '').trim();
    if (custom) parts.push(custom);
    return parts.join('、');
}

export function dietSummary(p: UserProfile) {
    const ids = (p.dietHabits || []).filter((id) => id !== 'HOME_COOK');
    return ids.length ? ids.map((id) => name(DIET_HABIT_LABELS, id) || id).join('、') : '未有填寫飲食習慣';
}
export function activitySummary(p: UserProfile) {
    const days = p.exerciseDaysPerWeek;
    if (days === '0') return '暫時沒有固定運動';
    if (!days) return '未有填寫活動習慣';
    const d = days === '5+' ? '5 天或以上' : `${days.replace('-', '–')} 天`;
    const acts = initialActivityText(p);
    const dur = name(EXERCISE_MINUTES, p.exerciseMinutesPerSession);
    return `每週${acts || '活動'} ${d}${dur ? `，每次${dur}` : ''}`;
}
/** Reference completion rule for this section. */
export function lifestyleComplete(p: UserProfile) {
    const days = p.exerciseDaysPerWeek;
    return (p.dietHabits || []).length > 0 && !!days && (days === '0' || !!p.exerciseMinutesPerSession && p.exerciseMinutesPerSession !== '0');
}

export function DietExerciseEditor({ profile, onBack, onSave }: EditorProps) {
    const [draft, setDraft] = useState<UserProfile>(() => ({
        ...profile,
        dietHabits: (profile.dietHabits || []).filter((id) => id !== 'HOME_COOK'),
        exerciseTypes: (profile.exerciseTypes || []).filter((id) => id !== 'OTHER'),
        exerciseTypesOther: (profile.exerciseTypesOther || '').trim(),
    }));
    const [dietOpen, setDietOpen] = useState(true);
    const [activityOpen, setActivityOpen] = useState(true);
    const patch = (next: Partial<UserProfile>) => setDraft((p) => ({ ...p, ...next }));
    const toggleDiet = (id: string) =>
        setDraft((p) => {
            const cur = (p.dietHabits || []).filter((x) => x !== 'HOME_COOK');
            if (id === 'NONE') {
                return { ...p, dietHabits: cur.includes('NONE') ? [] : ['NONE'] };
            }
            const withoutNone = cur.filter((x) => x !== 'NONE');
            return {
                ...p,
                dietHabits: withoutNone.includes(id)
                    ? withoutNone.filter((x) => x !== id)
                    : [...withoutNone, id],
            };
        });
    const toggleActivity = (id: string) =>
        setDraft((p) => {
            const cur = p.exerciseTypes || [];
            return { ...p, exerciseTypes: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
        });
    const pickedTypes = draft.exerciseTypes || [];
    const noActivity = !draft.exerciseDaysPerWeek || draft.exerciseDaysPerWeek === '0';

    const save = (intent: EditorIntent = 'save') => {
        const days = draft.exerciseDaysPerWeek || '';
        const mins = days === '0' ? '0' : draft.exerciseMinutesPerSession || '';
        const intensity = days === '0' ? undefined : draft.exerciseIntensity;
        const changedActivity = days !== (profile.exerciseDaysPerWeek || '') || mins !== (profile.exerciseMinutesPerSession || '') || intensity !== profile.exerciseIntensity;
        const activityText = days === '0' ? '' : (draft.exerciseTypesOther || '').trim();
        const pickedIds = days === '0' ? [] : (draft.exerciseTypes || []).filter((id) => id !== 'OTHER');
        const next: UserProfile = {
            ...profile,
            dietHabits: (draft.dietHabits || []).filter((id) => id !== 'HOME_COOK'),
            favoriteFoods: (draft.favoriteFoods || '').trim(),
            exerciseTypes: activityText ? [...pickedIds, 'OTHER'] : pickedIds,
            exerciseTypesOther: activityText,
        };
        if (changedActivity) {
            next.exerciseDaysPerWeek = days;
            next.exerciseMinutesPerSession = mins;
            next.exerciseIntensity = intensity;
            next.exerciseWeekly = days ? calculateExerciseFromHabits(days, mins, intensity).category : profile.exerciseWeekly;
        }
        onSave(next, undefined, intent);
    };

    return (
        <EditorShell title="飲食與運動" onBack={onBack} onSave={save}>
            <div className="lifestyle-editor">
                <p className="profile-help lifestyle-intro">簡單記下日常習慣，之後也可以修改。</p>
                <section className="lifestyle-section lifestyle-diet">
                    <h2>
                        <button type="button" className="lifestyle-toggle" aria-expanded={dietOpen} aria-controls="lifestyle-diet-panel" onClick={() => setDietOpen((v) => !v)}>
                            <Utensils width={24} height={24} aria-hidden="true" />
                            <span>平時怎樣吃</span>
                            <ChevronDown width={20} height={20} aria-hidden="true" />
                        </button>
                    </h2>
                    {!dietOpen && <p className="lifestyle-summary">{(draft.dietHabits || []).length ? dietSummary(draft) : '未填寫'}</p>}
                    <div id="lifestyle-diet-panel" hidden={!dietOpen} className="lifestyle-panel">
                        <Field label="哪些較像您的習慣？可多選">
                            <CardMultiSelect ariaLabel="飲食習慣" options={DIET_HABIT_LABELS} selected={draft.dietHabits || []} onToggle={toggleDiet} />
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
                    </div>
                </section>
                <section className="lifestyle-section lifestyle-activity">
                    <h2>
                        <button type="button" className="lifestyle-toggle" aria-expanded={activityOpen} aria-controls="lifestyle-activity-panel" onClick={() => setActivityOpen((v) => !v)}>
                            <Activity width={24} height={24} aria-hidden="true" />
                            <span>平時有沒有運動</span>
                            <ChevronDown width={20} height={20} aria-hidden="true" />
                        </button>
                    </h2>
                    {!activityOpen && <p className="lifestyle-summary">{!draft.exerciseDaysPerWeek ? '未填寫' : activitySummary(draft)}</p>}
                    <div id="lifestyle-activity-panel" hidden={!activityOpen} className="lifestyle-panel">
                        <Field label="每週運動幾天？">
                            <ChoiceRows ariaLabel="每週運動幾天" layout="segments" options={EXERCISE_DAYS} value={draft.exerciseDaysPerWeek} onChange={(v) => setDraft((p) => ({ ...p, exerciseDaysPerWeek: v, exerciseMinutesPerSession: v === '0' ? '0' : (p.exerciseMinutesPerSession && p.exerciseMinutesPerSession !== '0' ? p.exerciseMinutesPerSession : '30'), exerciseIntensity: v === '0' ? undefined : p.exerciseIntensity || 'MODERATE' }))} />
                        </Field>
                        {draft.exerciseDaysPerWeek === '0' && <p className="profile-help">已記下，暫時不用填寫下面的活動詳情。</p>}
                        {!noActivity && (
                            <>
                                <Field label="每次大約多久？">
                                    <ChoiceRows ariaLabel="每次活動時間" layout="segments" options={EXERCISE_MINUTES} value={draft.exerciseMinutesPerSession} onChange={(v) => patch({ exerciseMinutesPerSession: v })} />
                                </Field>
                                <Field label="活動強度">
                                    <ChoiceRows ariaLabel="活動強度" layout="rows" options={EXERCISE_INTENSITY} value={draft.exerciseIntensity} onChange={(v) => patch({ exerciseIntensity: v as UserProfile['exerciseIntensity'] })} />
                                </Field>
                                <Field label="通常做甚麼？（可多選）">
                                    <CardMultiSelect ariaLabel="常見活動" options={PICKABLE.filter((o) => COMMON.includes(o.id))} selected={pickedTypes} onToggle={toggleActivity} />
                                </Field>
                                <details className="lifestyle-details">
                                    <summary>
                                        更多活動
                                        {pickedTypes.some((id) => !COMMON.includes(id)) && <span className="profile-help">有已選項目</span>}
                                        <ChevronDown width={20} height={20} aria-hidden="true" />
                                    </summary>
                                    <CardMultiSelect ariaLabel="更多活動" options={moreOptions(pickedTypes)} selected={pickedTypes} onToggle={toggleActivity} />
                                </details>
                                <details className="lifestyle-details">
                                    <summary>
                                        補充常做的活動（選填）{(draft.exerciseTypesOther || '').trim() && <span className="profile-help">已填寫</span>}
                                        <ChevronDown width={20} height={20} aria-hidden="true" />
                                    </summary>
                                    <Field label="還有其他常做的活動？">
                                        <TextArea value={draft.exerciseTypesOther || ''} onChange={(e) => patch({ exerciseTypesOther: e.target.value })} placeholder="例如：跳舞、乒乓球、舉水樽" />
                                    </Field>
                                </details>
                            </>
                        )}
                    </div>
                </section>
            </div>
        </EditorShell>
    );
}
