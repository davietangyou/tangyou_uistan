/**
 * D-03 資料衝突選擇彈窗：對接第三期 SyncEngine 預留的 getConflicts / onConflict / resolveConflict。
 * 嚴格沿用既有 BottomSheet + Button 設計系統，支持繁體中文與大字體模式。
 */
import React, { useState } from 'react';
import { AlertTriangle, MonitorSmartphone, Smartphone } from 'lucide-react';
import { BottomSheet, Button, flashToast } from '../../../components/ui';
import { syncEngine } from '../../../services/syncEngine';
import type { SyncFieldConflict } from '../../../services/syncApi';

const FIELD_LABELS: Record<string, string> = {
    name: '稱呼',
    age: '年齡',
    gender: '性別',
    height: '身高',
    weight: '體重',
    diabetesType: '糖尿病類型',
    diagnosisYear: '確診年份',
    targetRange: '目標血糖範圍',
    medications: '用藥備註',
    nextClinicDate: '下次覆診日期',
    favoriteFoods: '飲食喜好',
    exerciseHabit: '運動習慣',
    caregiverRelation: '照顧者關係',
    caregiverContact: '照顧者聯絡方式',
    livingArrangement: '居住情況',
};

function formatFieldLabel(fieldKey: string): string {
    return FIELD_LABELS[fieldKey] ?? fieldKey;
}

function formatConflictValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return '（空白）';
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (Array.isArray(value)) return value.length > 0 ? value.map(String).join('、') : '（空白）';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

function formatTime(ms: number): string {
    if (!ms) return '剛剛';
    try {
        return new Date(ms).toLocaleString('zh-HK', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '剛剛';
    }
}

export interface ConflictResolutionSheetProps {
    open: boolean;
    conflicts: SyncFieldConflict[];
    onClose: () => void;
}

export const ConflictResolutionSheet: React.FC<ConflictResolutionSheetProps> = ({
    open,
    conflicts,
    onClose,
}) => {
    const [resolving, setResolving] = useState<'local' | 'remote' | null>(null);
    const current = conflicts[0] ?? null;

    const handleResolve = async (choice: 'local' | 'remote') => {
        if (!current || resolving) return;
        setResolving(choice);
        try {
            await syncEngine.resolveConflict(current.namespace, current.field_key, choice);
            flashToast(choice === 'local' ? '已保留本機版本並同步' : '已採用另一台裝置版本');
            if (conflicts.length <= 1) {
                onClose();
            }
        } catch {
            flashToast('處理衝突時發生網絡錯誤，請稍後再試');
        } finally {
            setResolving(null);
        }
    };

    return (
        <BottomSheet
            open={open && current !== null}
            onClose={onClose}
            title="資料同步衝突"
            hint={
                conflicts.length > 1
                    ? `尚有 ${conflicts.length} 項資料在兩台裝置上同時修改，請逐項選擇要保留的版本。`
                    : '這項資料在兩台裝置上同時被修改過，請選擇你想保留的版本。'
            }
        >
            {current && (
                <div className="acct-sheet-body" data-verify="conflict-sheet">
                    <div className="acct-conflict-badge">
                        <AlertTriangle width={18} height={18} aria-hidden="true" />
                        <span>
                            衝突欄位：<strong>{formatFieldLabel(current.field_key)}</strong>
                            {conflicts.length > 1 ? `（第 1 / ${conflicts.length} 項）` : ''}
                        </span>
                    </div>

                    <div className="acct-compare-list">
                        <div className="acct-compare-card acct-compare-local">
                            <div className="acct-compare-head">
                                <Smartphone width={18} height={18} aria-hidden="true" />
                                <span>本機目前的值</span>
                            </div>
                            <div className="acct-compare-value" data-verify="conflict-local-val">
                                {formatConflictValue(current.local_value)}
                            </div>
                        </div>

                        <div className="acct-compare-card acct-compare-remote">
                            <div className="acct-compare-head">
                                <MonitorSmartphone width={18} height={18} aria-hidden="true" />
                                <span>
                                    {current.remote_device_name || '另一台裝置'} · {formatTime(current.remote_updated_at)}
                                </span>
                            </div>
                            <div className="acct-compare-value" data-verify="conflict-remote-val">
                                {formatConflictValue(current.remote_value)}
                            </div>
                        </div>
                    </div>

                    <div className="acct-sheet-actions">
                        <Button
                            variant="primary"
                            fullWidth
                            disabled={resolving !== null}
                            onClick={() => void handleResolve('local')}
                            data-verify="conflict-keep-local"
                        >
                            {resolving === 'local' ? '正在同步…' : '保留本機版本'}
                        </Button>
                        <Button
                            variant="secondary"
                            fullWidth
                            disabled={resolving !== null}
                            onClick={() => void handleResolve('remote')}
                            data-verify="conflict-keep-remote"
                        >
                            {resolving === 'remote' ? '正在套用…' : '採用另一台裝置版本'}
                        </Button>
                    </div>
                </div>
            )}
        </BottomSheet>
    );
};
