/**
 * I-04：本地一鍵備份與還原卡片（無賬號防丟 + PDPO DPP6 查閱權）。
 * 優先支援系統原生分享（例如直接發給子女 WhatsApp 或存至「檔案」），不支援時自動降級為瀏覽器下載。
 */
import React, { useRef, useState } from 'react';
import { safeReload } from '../../../platform/navigation';
import { Download, Share2, Upload } from 'lucide-react';
import { appConfirm, Button, flashToast } from '../../../components/ui';
import {
    buildLocalBackupFilename,
    exportLocalBackupPayload,
    parseAndValidateLocalBackup,
    restoreLocalBackup,
} from '../../../domain';

export const LocalBackupCard: React.FC<{ onRestored?: () => void }> = ({ onRestored }) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [busy, setBusy] = useState(false);

    const handleExport = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const payload = exportLocalBackupPayload();
            const jsonText = JSON.stringify(payload, null, 2);
            const filename = buildLocalBackupFilename();
            const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });

            // 優先嘗試原生系統分享（方便直接傳給子女或存到手機「檔案」）
            const nav = navigator as Navigator & {
                canShare?: (data?: ShareData) => boolean;
            };
            try {
                const file = new File([blob], filename, { type: 'application/json' });
                if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
                    await nav.share({
                        title: '糖友健康紀錄備份',
                        text: '這是我從糖友導航匯出的健康紀錄備份，可妥善保存或日後還原。',
                        files: [file],
                    });
                    flashToast('已開啟分享，請選擇儲存或發送給家人');
                    return;
                }
            } catch (err) {
                // 用戶主動取消分享時不報錯、不重複下載
                if (err instanceof Error && err.name === 'AbortError') return;
            }

            // 降級為瀏覽器下載
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            flashToast('已下載健康紀錄備份檔案');
        } catch {
            flashToast('匯出失敗，請稍後再試');
        } finally {
            setBusy(false);
        }
    };

    const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setBusy(true);
        try {
            const text = await file.text();
            const parsed = parseAndValidateLocalBackup(text);
            if (parsed.ok === false) {
                flashToast(parsed.error);
                return;
            }
            const { summary } = parsed;
            const desc =
                `備份內容包含：${summary.glucoseCount} 筆血糖紀錄、${summary.hba1cCount} 筆糖化血紅素紀錄、${summary.medicationCount} 項藥物資料` +
                `。還原後會以這份檔案的紀錄覆蓋這部手機上的現有紀錄，確定要還原嗎？`;
            const confirmed = await appConfirm(desc, {
                title: '確認從備份檔案還原？',
                confirmLabel: '確認還原',
            });
            if (!confirmed) return;

            restoreLocalBackup(parsed.payload);
            flashToast('已成功還原健康紀錄');
            if (onRestored) onRestored();
            void safeReload(250);
        } catch {
            flashToast('讀取備份檔案失敗，請重試');
        } finally {
            setBusy(false);
        }
    };

    return (
        <section
            className="as-card"
            data-verify="local-backup-card"
            aria-label="本機檔案備份與還原"
            style={{
                borderRadius: 18,
                border: '1px solid var(--c-border, #e5e7eb)',
                background: 'var(--c-surface, #fff)',
                padding: '18px 20px',
                display: 'grid',
                gap: 12,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 16 }}>
                <Share2 width={18} height={18} aria-hidden="true" />
                不用登入也能備份：存到手機或發給家人
            </div>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--c-ink-2, #4b5563)' }}>
                你可以把這部手機的所有血糖、糖化、藥物及問診紀錄打包成一份檔案，存到手機或直接發給子女留底；日後換新手機也能隨時匯入還原。
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <Button
                    variant="secondary"
                    disabled={busy}
                    data-verify="local-backup-export"
                    onClick={() => void handleExport()}
                >
                    <Download width={16} height={16} aria-hidden="true" />
                    匯出備份檔案
                </Button>
                <Button
                    variant="ghost"
                    disabled={busy}
                    data-verify="local-backup-import"
                    onClick={() => fileInputRef.current?.click()}
                >
                    <Upload width={16} height={16} aria-hidden="true" />
                    從備份檔案還原
                </Button>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    data-verify="local-backup-file-input"
                    onChange={(e) => void handleFileSelected(e)}
                />
            </div>
        </section>
    );
};
