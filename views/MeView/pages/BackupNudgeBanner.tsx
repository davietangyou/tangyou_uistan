/**
 * R-03（按 V-01 建議先行，待 Davie 回來可否決）：
 * 匿名用戶在資產形成瞬間（累計記滿 3 筆血糖或已儲存藥物清單）看到的一次性、非阻斷備份輕提示卡。
 * 點「暫不需要」後永久靜默；特性開關關閉或已登入時絕不渲染。
 */
import React, { useEffect, useState } from 'react';
import { Cloud } from 'lucide-react';
import { Button } from '../../../components/ui';
import { dismissBackupNudge, isBackupNudgeDismissed } from '../../../domain';
import { isFrontendSyncEnabled } from '../../../services/syncFeatureFlag';
import { syncEngine, type SyncEngineStatus } from '../../../services/syncEngine';

export interface BackupNudgeBannerProps {
    glucoseCount: number;
    hasMedications: boolean;
    onOpenBackup: () => void;
}

export const BackupNudgeBanner: React.FC<BackupNudgeBannerProps> = ({
    glucoseCount,
    hasMedications,
    onOpenBackup,
}) => {
    const enabled = isFrontendSyncEnabled();
    const [dismissed, setDismissed] = useState<boolean>(() => isBackupNudgeDismissed());
    const [syncStatus, setSyncStatus] = useState<SyncEngineStatus>(() => syncEngine.getStatus());

    useEffect(() => {
        if (!enabled) return;
        return syncEngine.subscribe(setSyncStatus);
    }, [enabled]);

    if (!enabled || dismissed || syncStatus.activeUserId) return null;
    if (glucoseCount < 3 && !hasMedications) return null;

    const headline =
        glucoseCount >= 3
            ? `你已記下 ${glucoseCount} 筆血糖紀錄，開啟備份可防換機遺失`
            : '你已整理好用藥清單，開啟備份可防換機遺失';

    return (
        <aside
            data-verify="backup-nudge-banner"
            aria-label="備份提醒"
            style={{
                margin: '0 0 14px',
                borderRadius: 16,
                border: '1px solid #99f6e4',
                background: '#f0fdfa',
                padding: '14px 16px',
                display: 'grid',
                gap: 10,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <Cloud width={20} height={20} style={{ color: '#0f766e', flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <div style={{ display: 'grid', gap: 4 }}>
                    <div style={{ fontWeight: 600, fontSize: 15, color: '#115e59', lineHeight: 1.4 }}>{headline}</div>
                    <p style={{ margin: 0, fontSize: 13, color: '#134e4a', lineHeight: 1.5 }}>
                        可以登入雲端自動備份，或一鍵存成檔案發給家人留底。不登入也照樣可以正常使用。
                    </p>
                </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Button variant="primary" data-verify="backup-nudge-go" onClick={onOpenBackup}>
                    看看備份方式
                </Button>
                <Button
                    variant="ghost"
                    data-verify="backup-nudge-dismiss"
                    onClick={() => {
                        dismissBackupNudge();
                        setDismissed(true);
                    }}
                >
                    暫不需要
                </Button>
            </div>
        </aside>
    );
};
