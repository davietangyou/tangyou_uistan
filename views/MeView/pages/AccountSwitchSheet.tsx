/**
 * D-16 跨賬號切換三分支彈窗（從賬戶 A 切到賬戶 B 且本機留有資料時彈出）。
 * 提供：合併到新賬戶 / 清空本機再登入 / 取消登入。
 */
import React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { BottomSheet, Button } from '../../../components/ui';

export interface AccountSwitchSheetProps {
    open: boolean;
    targetEmail: string;
    busy: boolean;
    onChoose: (choice: 'merge' | 'clear' | 'cancel') => void;
}

export const AccountSwitchSheet: React.FC<AccountSwitchSheetProps> = ({
    open,
    targetEmail,
    busy,
    onChoose,
}) => {
    return (
        <BottomSheet
            open={open}
            onClose={() => {
                if (!busy) onChoose('cancel');
            }}
            title="切換賬戶前，請選擇本機資料處理方式"
            hint={`即將登入：${targetEmail}`}
        >
            <div className="acct-sheet-body" data-verify="account-switch-sheet">
                <div className="acct-info-banner">
                    <ArrowLeftRight width={20} height={20} aria-hidden="true" />
                    <p>
                        這台裝置上還保留著上一個賬戶的健康檔案與紀錄。為避免混淆，請選擇如何處理這些本機資料：
                    </p>
                </div>

                <div className="acct-sheet-actions">
                    <Button
                        variant="primary"
                        fullWidth
                        disabled={busy}
                        onClick={() => onChoose('merge')}
                        data-verify="switch-merge"
                    >
                        合併到這個新賬戶
                    </Button>
                    <p className="acct-choice-desc">
                        保留本機所有檔案與紀錄，並與新賬戶的雲端資料自動合併。
                    </p>

                    <Button
                        variant="danger"
                        fullWidth
                        disabled={busy}
                        onClick={() => onChoose('clear')}
                        data-verify="switch-clear"
                    >
                        清空本機資料，只載入新賬戶
                    </Button>
                    <p className="acct-choice-desc">
                        清除這台裝置上的舊資料（不影響舊賬戶雲端），改為載入新賬戶資料。
                    </p>

                    <Button
                        variant="secondary"
                        fullWidth
                        disabled={busy}
                        onClick={() => onChoose('cancel')}
                        data-verify="switch-cancel"
                    >
                        取消登入，保持原樣
                    </Button>
                </div>
            </div>
        </BottomSheet>
    );
};
