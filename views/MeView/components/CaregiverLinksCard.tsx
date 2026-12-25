import React, { useCallback, useEffect, useState } from 'react';
import { getPublicWebOrigin } from '../../../platform/runtime';
import { copyText as platformCopyText, share as platformShare } from '../../../platform/io';
import { Copy, Link2, Share2, Trash2 } from 'lucide-react';
import { Button, appConfirm, flashToast } from '../../../components/ui';
import {
    CareLinkApiError,
    createCareLink,
    listCareLinks,
    revokeCareLink,
    type CareLinkItem,
} from '../../../services/careLinksApi';

function formatShortDateTime(ms: number | null): string {
    if (!ms) return '尚未被查看';
    try {
        const d = new Date(ms);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
        return '—';
    }
}

function formatRemaining(expiresAt: number): string {
    const diffMs = expiresAt - Date.now();
    if (diffMs <= 0) return '即將過期';
    const totalMins = Math.ceil(diffMs / 60_000);
    if (totalMins < 60) return `約 ${totalMins} 分鐘後失效`;
    const hours = Math.ceil(totalMins / 60);
    if (hours < 48) return `約 ${hours} 小時後失效`;
    const days = Math.ceil(hours / 24);
    return `約 ${days} 天後失效`;
}

export const CaregiverLinksCard: React.FC = () => {
    const [links, setLinks] = useState<CareLinkItem[]>([]);
    const [maxActive, setMaxActive] = useState(5);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [errorText, setErrorText] = useState<string | null>(null);

    const [ttlHours, setTtlHours] = useState<24 | 168>(24);
    const [labelDraft, setLabelDraft] = useState('');
    const [justCreated, setJustCreated] = useState<{
        url: string;
        expiresAt: number;
        label: string | null;
    } | null>(null);

    const loadLinks = useCallback(async () => {
        setLoading(true);
        setErrorText(null);
        try {
            const res = await listCareLinks();
            setLinks(res.links);
            setMaxActive(res.max_active || 5);
        } catch (err) {
            setErrorText(
                err instanceof CareLinkApiError
                    ? err.message
                    : '暫時無法讀取照護連結清單。'
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadLinks();
    }, [loadLinks]);

    const handleCreate = async () => {
        setBusy(true);
        setErrorText(null);
        try {
            const res = await createCareLink(ttlHours, labelDraft);
            const fullUrl = `${getPublicWebOrigin()}${res.share_path}`;
            setJustCreated({
                url: fullUrl,
                expiresAt: res.link.expires_at,
                label: res.link.label,
            });
            setLabelDraft('');
            setLinks((prev) => [res.link, ...prev]);
            flashToast('已產生只讀照護連結');
        } catch (err) {
            setErrorText(
                err instanceof CareLinkApiError
                    ? err.message
                    : '產生連結失敗，請稍後再試。'
            );
        } finally {
            setBusy(false);
        }
    };

    const copyText = async (text: string) => {
        const ok = await platformCopyText(text);
        if (ok) {
            flashToast('已複製照護連結，可貼到 WhatsApp 傳給家人');
        } else {
            flashToast('請長按上方連結手動複製');
        }
    };

    const handleShare = async (url: string, label: string | null) => {
        const shareTitle = label ? `糖友健康摘要（${label}）` : '糖友健康摘要（只讀）';
        const shareText = '這是我的限時只讀血糖與覆診摘要，點開即可查看，無需登入：';
        try {
            const shared = await platformShare({ title: shareTitle, text: shareText, url });
            if (shared) return;
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
        }
        await copyText(url);
    };

    const handleRevoke = async (link: CareLinkItem) => {
        const ok = await appConfirm(
            `撤銷後，「${link.label || '未命名照護連結'}」會立即失效，家人將無法再透過該連結查看紀錄。`,
            {
                title: '撤銷這條照護連結？',
                confirmLabel: '確認撤銷',
                cancelLabel: '取消',
                tone: 'danger',
            }
        );
        if (!ok) return;

        setBusy(true);
        setErrorText(null);
        try {
            await revokeCareLink(link.id);
            setLinks((prev) => prev.filter((item) => item.id !== link.id));
            flashToast('已撤銷照護連結');
        } catch (err) {
            setErrorText(
                err instanceof CareLinkApiError ? err.message : '撤銷失敗，請稍後再試。'
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <section
            className="acct-card"
            aria-label="分享給家人查看（只讀）"
            data-verify="caregiver-links-section"
        >
            <div className="acct-section-head">
                <h2
                    className="acct-card-title"
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                    <Link2 width={18} height={18} aria-hidden="true" />
                    分享給家人查看（只讀）
                </h2>
                <button
                    type="button"
                    className="acct-inline-link"
                    onClick={() => void loadLinks()}
                    disabled={loading || busy}
                >
                    {loading ? '更新中…' : '重新整理'}
                </button>
            </div>

            <p className="acct-muted">
                產生一條限時連結傳給子女或家人，對方點開即可查看近 30 天血糖、糖化、用藥與覆診問題，無需登入，亦無法修改你的紀錄。連結不含賬戶郵箱與 AI 問診對話。
            </p>

            {/* 產生新連結表單 */}
            <div style={{ display: 'grid', gap: 10 }}>
                <input
                    type="text"
                    value={labelDraft}
                    maxLength={24}
                    onChange={(e) => setLabelDraft(e.target.value)}
                    placeholder="備註名稱（選填，例如：給女兒看）"
                    aria-label="照護連結備註名稱"
                    data-verify="care-link-label-input"
                    style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: '1px solid var(--c-border, #d1d5db)',
                        fontSize: 15,
                        background: 'var(--c-surface, #fff)',
                        color: 'var(--c-ink, #111827)',
                    }}
                />

                <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="選擇連結有效期">
                    <button
                        type="button"
                        onClick={() => setTtlHours(24)}
                        data-verify="care-link-ttl-24"
                        style={{
                            flex: 1,
                            padding: '10px 12px',
                            borderRadius: 12,
                            fontSize: 14,
                            fontWeight: 600,
                            border:
                                ttlHours === 24
                                    ? '2px solid #0f766e'
                                    : '1px solid var(--c-border, #d1d5db)',
                            background: ttlHours === 24 ? '#f0fdfa' : '#fff',
                            color: ttlHours === 24 ? '#0f766e' : '#374151',
                            cursor: 'pointer',
                        }}
                    >
                        24 小時（預設）
                    </button>
                    <button
                        type="button"
                        onClick={() => setTtlHours(168)}
                        data-verify="care-link-ttl-168"
                        style={{
                            flex: 1,
                            padding: '10px 12px',
                            borderRadius: 12,
                            fontSize: 14,
                            fontWeight: 600,
                            border:
                                ttlHours === 168
                                    ? '2px solid #0f766e'
                                    : '1px solid var(--c-border, #d1d5db)',
                            background: ttlHours === 168 ? '#f0fdfa' : '#fff',
                            color: ttlHours === 168 ? '#0f766e' : '#374151',
                            cursor: 'pointer',
                        }}
                    >
                        7 天
                    </button>
                </div>

                <Button
                    variant="primary"
                    fullWidth
                    disabled={busy || links.length >= maxActive}
                    onClick={() => void handleCreate()}
                    data-verify="care-link-create-btn"
                >
                    {busy ? '產生中…' : '產生只讀連結'}
                </Button>
            </div>

            {errorText && (
                <p
                    role="alert"
                    style={{
                        margin: 0,
                        fontSize: 13,
                        color: '#b91c1c',
                        background: '#fef2f2',
                        padding: '8px 10px',
                        borderRadius: 10,
                    }}
                >
                    {errorText}
                </p>
            )}

            {/* 剛產生的連結分享盒（僅本次顯示完整連結） */}
            {justCreated && (
                <div
                    data-verify="care-link-created-box"
                    style={{
                        borderRadius: 14,
                        border: '1px solid #99f6e4',
                        background: '#f0fdfa',
                        padding: '12px 14px',
                        display: 'grid',
                        gap: 10,
                    }}
                >
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f766e' }}>
                        已產生只讀連結（有效期至 {formatShortDateTime(justCreated.expiresAt)}）
                    </div>
                    <div
                        data-verify="care-link-created-url"
                        style={{
                            fontSize: 13,
                            wordBreak: 'break-all',
                            background: '#fff',
                            border: '1px solid #ccfbf1',
                            borderRadius: 10,
                            padding: '8px 10px',
                            color: '#111827',
                            userSelect: 'all',
                        }}
                    >
                        {justCreated.url}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <Button
                            variant="primary"
                            style={{ flex: 1 }}
                            onClick={() => void handleShare(justCreated.url, justCreated.label)}
                            data-verify="care-link-share-btn"
                        >
                            <Share2 width={16} height={16} aria-hidden="true" />
                            <span>分享給家人</span>
                        </Button>
                        <Button
                            variant="secondary"
                            style={{ flex: 1 }}
                            onClick={() => void copyText(justCreated.url)}
                            data-verify="care-link-copy-btn"
                        >
                            <Copy width={16} height={16} aria-hidden="true" />
                            <span>複製連結</span>
                        </Button>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, color: '#4b5563', lineHeight: 1.5 }}>
                        為保障私隱，完整連結只在此顯示一次；任何持有連結的人在有效期內均可查閱，請只傳給信任的家人。
                    </p>
                </div>
            )}

            {/* 有效連結列表 */}
            <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>
                    目前有效的照護連結（{links.length}/{maxActive}）
                </div>
                {loading && links.length === 0 ? (
                    <p className="acct-muted">讀取中…</p>
                ) : links.length === 0 ? (
                    <p className="acct-muted">目前未有生效中的照護連結。</p>
                ) : (
                    links.map((item) => (
                        <div
                            key={item.id}
                            data-verify="care-link-row"
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                padding: '10px 12px',
                                borderRadius: 12,
                                border: '1px solid var(--c-border, #e5e7eb)',
                                background: '#fff',
                            }}
                        >
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 14, fontWeight: 600, color: '#111827' }}>
                                    {item.label || '未命名照護連結'}
                                </div>
                                <div style={{ fontSize: 12, color: '#4b5563', marginTop: 2 }}>
                                    {formatRemaining(item.expires_at)} · 到期 {formatShortDateTime(item.expires_at)}
                                </div>
                                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                                    已查看 {item.view_count} 次
                                    {item.last_viewed_at
                                        ? ` · 最後查看 ${formatShortDateTime(item.last_viewed_at)}`
                                        : ''}
                                </div>
                            </div>
                            <button
                                type="button"
                                className="acct-remove-btn"
                                disabled={busy}
                                onClick={() => void handleRevoke(item)}
                                data-verify="care-link-revoke-btn"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                            >
                                <Trash2 width={14} height={14} aria-hidden="true" />
                                <span>撤銷</span>
                            </button>
                        </div>
                    ))
                )}
            </div>
        </section>
    );
};
