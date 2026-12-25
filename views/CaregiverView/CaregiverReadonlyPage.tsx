import React, { useEffect, useState } from 'react';
import {
    CareLinkApiError,
    viewCareLinkPublic,
    type CaregiverPublicSummary,
} from '../../services/careLinksApi';

const DIABETES_TYPE_LABELS: Record<string, string> = {
    TYPE_1: '一型糖尿病',
    TYPE_2: '二型糖尿病',
    GESTATIONAL: '妊娠糖尿病',
    PRE_DIABETES: '糖尿病前期',
    UNKNOWN: '未確定類型',
    OTHER: '其他類型',
};

function formatDateTime(ms: number | null | undefined): string {
    if (!ms) return '尚未同步';
    try {
        const d = new Date(ms);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
        return '—';
    }
}

function extractTokenFromLocation(): string {
    if (typeof window === 'undefined') return '';
    const hash = window.location.hash.replace(/^#/, '').trim();
    if (hash) {
        if (hash.startsWith('token=')) return decodeURIComponent(hash.slice(6)).trim();
        return hash;
    }
    const qs = new URLSearchParams(window.location.search).get('token');
    return qs ? qs.trim() : '';
}

export const CaregiverReadonlyPage: React.FC = () => {
    const [loading, setLoading] = useState(true);
    const [summary, setSummary] = useState<CaregiverPublicSummary | null>(null);
    const [errorState, setErrorState] = useState<{
        title: string;
        detail: string;
    } | null>(null);
    const [showAllGlucose, setShowAllGlucose] = useState(false);

    // 雙重防搜尋引擎索引兜底
    useEffect(() => {
        const meta = document.createElement('meta');
        meta.name = 'robots';
        meta.content = 'noindex, nofollow, noarchive';
        document.head.appendChild(meta);
        const prevTitle = document.title;
        document.title = '家人健康摘要（只讀）· 糖友';
        return () => {
            meta.remove();
            document.title = prevTitle;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            const token = extractTokenFromLocation();
            if (!token) {
                setErrorState({
                    title: '這條照護連結不完整或已失效',
                    detail: '請確認是否完整複製了家人傳送的連結，或聯絡家人重新產生一條新的照護連結。',
                });
                setLoading(false);
                return;
            }
            try {
                const data = await viewCareLinkPublic(token);
                if (!cancelled) {
                    setSummary(data);
                    setErrorState(null);
                }
            } catch (err) {
                if (!cancelled) {
                    if (err instanceof CareLinkApiError && err.status === 429) {
                        setErrorState({
                            title: '查看次數過於頻繁',
                            detail: err.message,
                        });
                    } else if (err instanceof CareLinkApiError && err.status === 503) {
                        setErrorState({
                            title: '照護摘要服務暫未開啟',
                            detail: '系統暫時無法讀取雲端摘要，請稍後再試。',
                        });
                    } else {
                        setErrorState({
                            title: '這條照護連結已過期或已被撤銷',
                            detail: '為保障長者私隱，照護連結設有有效期，家人亦可隨時撤銷。如需再次查看，請聯絡家人於糖友 App 重新產生一條新連結。',
                        });
                    }
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, []);

    const pageShellStyle: React.CSSProperties = {
        position: 'fixed',
        inset: 0,
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        background: '#f6f8f7',
        color: '#111827',
        fontFamily:
            '-apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", "Helvetica Neue", sans-serif',
        padding: '18px 14px 48px',
        boxSizing: 'border-box',
    };

    const containerStyle: React.CSSProperties = {
        maxWidth: 680,
        margin: '0 auto',
        display: 'grid',
        gap: 16,
    };

    const cardStyle: React.CSSProperties = {
        background: '#ffffff',
        borderRadius: 18,
        border: '1px solid #e5e7eb',
        padding: '18px 18px',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
    };

    if (loading) {
        return (
            <main style={pageShellStyle}>
                <div style={containerStyle}>
                    <section style={cardStyle} aria-busy="true">
                        <p style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0f766e' }}>
                            正在載入家人健康摘要…
                        </p>
                        <p style={{ margin: '8px 0 0', fontSize: 15, color: '#4b5563' }}>
                            此頁面僅供只讀查閱，不會改動你的手機資料。
                        </p>
                    </section>
                </div>
            </main>
        );
    }

    if (errorState || !summary) {
        return (
            <main style={pageShellStyle}>
                <div style={containerStyle}>
                    <section style={cardStyle} data-verify="care-view-error">
                        <div
                            style={{
                                display: 'inline-block',
                                padding: '4px 10px',
                                borderRadius: 999,
                                background: '#fef2f2',
                                color: '#b91c1c',
                                fontSize: 13,
                                fontWeight: 700,
                                marginBottom: 10,
                            }}
                        >
                            只讀照護連結
                        </div>
                        <h1 style={{ margin: '0 0 10px', fontSize: 22, lineHeight: 1.35 }}>
                            {errorState?.title || '這條照護連結已過期或已被撤銷'}
                        </h1>
                        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.7, color: '#374151' }}>
                            {errorState?.detail}
                        </p>
                    </section>
                    <footer style={{ textAlign: 'center', fontSize: 13, color: '#6b7280' }}>
                        糖友（DiaGuide HK）· 限時只讀照護視圖
                    </footer>
                </div>
            </main>
        );
    }

    const { profile, glucose_stats_30d: stats, glucose_records: glucose, hba1c_records: hba1c, meta } =
        summary;
    const displayName = profile.name?.trim();
    const diabetesLabel =
        profile.diabetesType === 'OTHER' && profile.otherDiabetesType
            ? profile.otherDiabetesType
            : profile.diabetesType
              ? DIABETES_TYPE_LABELS[profile.diabetesType] || profile.diabetesType
              : '';
    const visibleGlucose = showAllGlucose ? glucose : glucose.slice(0, 20);
    const medsList = Array.isArray(profile.medicationDetails)
        ? profile.medicationDetails.filter((m) => m && m.name)
        : [];
    const conditionsList = Array.isArray(profile.conditions)
        ? profile.conditions.filter((c) => typeof c === 'string' && c.trim())
        : [];
    const questionsList = Array.isArray(profile.nextClinicQuestions)
        ? profile.nextClinicQuestions.filter((q) => typeof q === 'string' && q.trim())
        : [];

    return (
        <main style={pageShellStyle} data-verify="care-view-ready">
            <div style={containerStyle}>
                {/* 頁首：只讀標識與資料新鮮度 */}
                <header
                    style={{
                        ...cardStyle,
                        background: 'linear-gradient(180deg, #f0fdfa 0%, #ffffff 100%)',
                        borderColor: '#99f6e4',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 10,
                        }}
                    >
                        <span
                            data-verify="care-readonly-badge"
                            style={{
                                display: 'inline-block',
                                padding: '4px 12px',
                                borderRadius: 999,
                                background: '#0f766e',
                                color: '#ffffff',
                                fontSize: 13,
                                fontWeight: 700,
                            }}
                        >
                            只讀，不可修改
                        </span>
                        <span
                            data-verify="care-freshness-tag"
                            style={{
                                fontSize: 14,
                                fontWeight: 600,
                                color: '#0f766e',
                            }}
                        >
                            資料更新至 {formatDateTime(meta.data_updated_at)}
                        </span>
                    </div>

                    <h1 style={{ margin: '0 0 6px', fontSize: 24, lineHeight: 1.3 }}>
                        {displayName ? `${displayName}的健康摘要` : '家人健康摘要'}
                    </h1>
                    <p style={{ margin: 0, fontSize: 15, color: '#374151', lineHeight: 1.6 }}>
                        {diabetesLabel ? `${diabetesLabel} · ` : ''}
                        {profile.yearsWithDiabetes ? `病程 ${profile.yearsWithDiabetes} · ` : ''}
                        連結有效期至 {formatDateTime(meta.expires_at)}
                    </p>
                </header>

                {/* 近 30 天血糖概覽 */}
                <section style={cardStyle} aria-label="近 30 天血糖概覽">
                    <h2 style={{ margin: '0 0 12px', fontSize: 19, color: '#111827' }}>
                        近 30 天血糖概覽
                    </h2>
                    {stats.count === 0 ? (
                        <p style={{ margin: 0, fontSize: 16, color: '#4b5563' }}>
                            近 30 天暫未有數值血糖紀錄。
                        </p>
                    ) : (
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                                gap: 10,
                            }}
                        >
                            <div
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: 14,
                                    background: '#f9fafb',
                                    border: '1px solid #e5e7eb',
                                }}
                            >
                                <div style={{ fontSize: 13, color: '#4b5563' }}>平均血糖</div>
                                <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
                                    {stats.avg} <span style={{ fontSize: 13, fontWeight: 500 }}>mmol/L</span>
                                </div>
                            </div>
                            <div
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: 14,
                                    background: '#f9fafb',
                                    border: '1px solid #e5e7eb',
                                }}
                            >
                                <div style={{ fontSize: 13, color: '#4b5563' }}>紀錄筆數</div>
                                <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
                                    {stats.count} <span style={{ fontSize: 13, fontWeight: 500 }}>筆</span>
                                </div>
                            </div>
                            <div
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: 14,
                                    background: '#f9fafb',
                                    border: '1px solid #e5e7eb',
                                }}
                            >
                                <div style={{ fontSize: 13, color: '#4b5563' }}>最低 / 最高</div>
                                <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                                    {stats.min} – {stats.max}
                                </div>
                            </div>
                            <div
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: 14,
                                    background: stats.hypo_count > 0 ? '#fef2f2' : '#f9fafb',
                                    border:
                                        stats.hypo_count > 0
                                            ? '1px solid #fecaca'
                                            : '1px solid #e5e7eb',
                                }}
                            >
                                <div style={{ fontSize: 13, color: '#4b5563' }}>低血糖（&lt;4.0）</div>
                                <div
                                    style={{
                                        fontSize: 24,
                                        fontWeight: 700,
                                        marginTop: 4,
                                        color: stats.hypo_count > 0 ? '#b91c1c' : '#111827',
                                    }}
                                >
                                    {stats.hypo_count} <span style={{ fontSize: 13, fontWeight: 500 }}>次</span>
                                </div>
                            </div>
                        </div>
                    )}
                </section>

                {/* 糖化血紅蛋白 HbA1c */}
                {hba1c.length > 0 && (
                    <section style={cardStyle} aria-label="糖化血紅蛋白紀錄">
                        <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>糖化血紅蛋白（HbA1c）</h2>
                        <div style={{ display: 'grid', gap: 8 }}>
                            {hba1c.slice(0, 6).map((item, idx) => (
                                <div
                                    key={item.id}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        padding: '10px 12px',
                                        borderRadius: 12,
                                        background: idx === 0 ? '#f0fdfa' : '#f9fafb',
                                        border: idx === 0 ? '1px solid #99f6e4' : '1px solid #e5e7eb',
                                        fontSize: 16,
                                    }}
                                >
                                    <span style={{ color: '#374151' }}>{item.date || formatDateTime(item.timestamp)}</span>
                                    <strong style={{ fontSize: 18, color: '#0f766e' }}>{item.value}%</strong>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* 用藥與病症 */}
                <section style={cardStyle} aria-label="用藥與病症">
                    <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>目前用藥與病症</h2>
                    <div style={{ display: 'grid', gap: 12, fontSize: 16, lineHeight: 1.6 }}>
                        <div>
                            <div style={{ fontSize: 14, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                                正在使用的藥物{profile.isInsulinUser ? '（含胰島素）' : ''}
                            </div>
                            {medsList.length > 0 ? (
                                <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>
                                    {medsList.map((m, i) => (
                                        <li key={i}>
                                            <strong>{m.name}</strong>
                                            {m.dosage ? ` · ${m.dosage}` : ''}
                                            {m.usage ? `（${m.usage}）` : ''}
                                        </li>
                                    ))}
                                </ul>
                            ) : profile.medications?.trim() ? (
                                <p style={{ margin: 0 }}>{profile.medications}</p>
                            ) : (
                                <p style={{ margin: 0, color: '#6b7280' }}>未填寫用藥清單</p>
                            )}
                        </div>

                        {conditionsList.length > 0 && (
                            <div>
                                <div style={{ fontSize: 14, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                                    其他已紀錄病症
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    {conditionsList.map((c, i) => (
                                        <span
                                            key={i}
                                            style={{
                                                padding: '4px 12px',
                                                borderRadius: 999,
                                                background: '#f3f4f6',
                                                fontSize: 15,
                                            }}
                                        >
                                            {c}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </section>

                {/* 下次覆診準備 */}
                {(profile.nextClinicDate || questionsList.length > 0) && (
                    <section style={cardStyle} aria-label="下次覆診準備">
                        <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>下次覆診準備</h2>
                        {profile.nextClinicDate && (
                            <p style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 600, color: '#0f766e' }}>
                                覆診日期：{profile.nextClinicDate}
                                {profile.nextClinicTime ? ` ${profile.nextClinicTime}` : ''}
                                {profile.nextClinicLocation ? ` · ${profile.nextClinicLocation}` : ''}
                            </p>
                        )}
                        {questionsList.length > 0 && (
                            <div>
                                <div style={{ fontSize: 14, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                                    想問醫生的問題
                                </div>
                                <ol style={{ margin: 0, paddingLeft: 20, fontSize: 16, lineHeight: 1.65, display: 'grid', gap: 6 }}>
                                    {questionsList.map((q, i) => (
                                        <li key={i}>{q}</li>
                                    ))}
                                </ol>
                            </div>
                        )}
                    </section>
                )}

                {/* 近 30 天血糖明細 */}
                <section style={cardStyle} aria-label="近 30 天血糖明細">
                    <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>
                        近 30 天血糖明細（共 {glucose.length} 筆）
                    </h2>
                    {glucose.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 16, color: '#4b5563' }}>暫無血糖紀錄。</p>
                    ) : (
                        <div style={{ display: 'grid', gap: 10 }}>
                            {visibleGlucose.map((rec) => {
                                const num = Number.parseFloat(rec.value);
                                const isHypo = Number.isFinite(num) && num > 0 && num < 4.0;
                                const isHigh = Number.isFinite(num) && num >= 10.0;
                                return (
                                    <div
                                        key={rec.id}
                                        style={{
                                            padding: '12px 14px',
                                            borderRadius: 14,
                                            border: isHypo ? '1px solid #fecaca' : '1px solid #e5e7eb',
                                            background: isHypo ? '#fef2f2' : '#ffffff',
                                            display: 'grid',
                                            gap: 4,
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'baseline',
                                                gap: 8,
                                            }}
                                        >
                                            <div style={{ fontSize: 15, color: '#374151', fontWeight: 600 }}>
                                                {rec.date || formatDateTime(rec.timestamp)} · {rec.timeType}
                                                {rec.mealTag ? `（${rec.mealTag}）` : ''}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: 20,
                                                    fontWeight: 700,
                                                    color: isHypo
                                                        ? '#b91c1c'
                                                        : isHigh
                                                          ? '#b45309'
                                                          : '#0f766e',
                                                }}
                                            >
                                                {rec.value ? `${rec.value} mmol/L` : '僅症狀紀錄'}
                                            </div>
                                        </div>
                                        {(rec.bpSystolic || rec.bpDiastolic) && (
                                            <div style={{ fontSize: 14, color: '#4b5563' }}>
                                                血壓：{rec.bpSystolic || '—'}/{rec.bpDiastolic || '—'} mmHg
                                                {rec.pulse ? ` · 脈搏 ${rec.pulse}` : ''}
                                            </div>
                                        )}
                                        {rec.symptoms && rec.symptoms.length > 0 && (
                                            <div style={{ fontSize: 14, color: '#4b5563' }}>
                                                症狀：{rec.symptoms.join('、')}
                                            </div>
                                        )}
                                        {(rec.dietNote || rec.exerciseNote || rec.medicationNote || rec.illnessNote) && (
                                            <div style={{ fontSize: 14, color: '#4b5563', lineHeight: 1.5 }}>
                                                {[rec.dietNote, rec.exerciseNote, rec.medicationNote, rec.illnessNote]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            {glucose.length > 20 && !showAllGlucose && (
                                <button
                                    type="button"
                                    onClick={() => setShowAllGlucose(true)}
                                    style={{
                                        padding: '12px',
                                        borderRadius: 12,
                                        border: '1px solid #0f766e',
                                        background: '#f0fdfa',
                                        color: '#0f766e',
                                        fontSize: 16,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                    }}
                                >
                                    展開全部 {glucose.length} 筆紀錄
                                </button>
                            )}
                        </div>
                    )}
                </section>

                <footer
                    style={{
                        textAlign: 'center',
                        fontSize: 13,
                        color: '#6b7280',
                        lineHeight: 1.6,
                        paddingTop: 6,
                    }}
                >
                    此頁面僅供家人只讀查閱，不含賬戶郵箱、裝置清單或 AI 問診對話。<br />
                    糖友（DiaGuide HK）· Billincon Technology Limited
                </footer>
            </div>
        </main>
    );
};

export default CaregiverReadonlyPage;
