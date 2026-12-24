/**
 * I-03：動作觸發的一步私隱確認層（3 句大白話 + 完整條款入口）。
 * 取代容易漏勾報錯的前置複選框，在用戶點擊 Google 登入或發送驗證碼時原地彈出。
 */
import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { BottomSheet, Button } from '../../../components/ui';

export interface PrivacyConsentSheetProps {
    open: boolean;
    onClose: () => void;
    onViewFullPolicy: () => void;
    onConfirm: () => void;
}

export const PrivacyConsentSheet: React.FC<PrivacyConsentSheetProps> = ({
    open,
    onClose,
    onViewFullPolicy,
    onConfirm,
}) => {
    return (
        <BottomSheet
            open={open}
            onClose={onClose}
            title="開啟雲端備份前，先跟你說清楚"
            data-verify="privacy-consent-sheet"
        >
            <div style={{ display: 'grid', gap: 14, padding: '4px 0 8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#0f766e', fontWeight: 600, fontSize: 15 }}>
                    <ShieldCheck width={20} height={20} aria-hidden="true" />
                    你的健康紀錄只屬於你自己
                </div>
                <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8, fontSize: 14, lineHeight: 1.6, color: 'var(--c-ink-1, #1f2937)' }}>
                    <li>登入只用來把你的血糖、藥物及個人資料加密存到雲端，方便換機或家人協助查看。</li>
                    <li>我們絕不會把你的健康紀錄用於廣告或賣給第三方，並依循香港《個人資料（私隱）條例》（PDPO）。</li>
                    <li>你可以隨時在本頁一鍵匯出全部資料、清除雲端紀錄或註銷雲端賬戶（本機紀錄會為你保留）。</li>
                </ul>
                <button
                    type="button"
                    onClick={onViewFullPolicy}
                    style={{
                        justifySelf: 'start',
                        background: 'none',
                        border: 0,
                        padding: '4px 0',
                        color: '#0f766e',
                        fontSize: 14,
                        fontWeight: 500,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                    }}
                >
                    閱讀完整私隱政策與條款
                </button>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                    <Button variant="primary" data-verify="privacy-consent-confirm" onClick={onConfirm}>
                        同意並繼續登入
                    </Button>
                    <Button variant="ghost" onClick={onClose}>
                        暫時不用
                    </Button>
                </div>
            </div>
        </BottomSheet>
    );
};
