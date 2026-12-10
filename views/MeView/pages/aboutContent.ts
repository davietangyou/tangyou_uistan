/**
 * 關於糖友導航 — the reference app's three documents (data/about.ts), with the wording kept where it is true of this
 * app and changed where this app works differently (no medication reminders, no glucose / HbA1c photo reading yet).
 */
export type AboutDocument = 'app' | 'terms' | 'notes';

export const APP_VERSION = '2026.11.30';

export const ABOUT_DOCUMENTS: Record<AboutDocument, { title: string; intro: string; sections: { title: string; text: string }[] }> = {
    app: {
        title: '有關糖友導航',
        intro: '糖友導航（DiaGuide HK）協助整理日常健康紀錄，準備覆診時想問醫生的問題。',
        sections: [
            { title: '記下身體變化', text: '儲存血糖、實測糖化 HbA1c 及症狀紀錄，按日期查看趨勢和歷史紀錄。' },
            { title: '準備覆診', text: '整理想問醫生的問題，記下覆診安排；可將所選日期的健康紀錄列印或儲存為 PDF。' },
            { title: '貼近日常使用', text: '提供放大字、語音輸入及選填的個人檔案；藥物清單可手動加入或拍照辨識。' },
        ],
    },
    terms: {
        title: '條款及細則',
        intro: '以下說明糖友導航的用途及使用須知。',
        sections: [
            { title: '應用程式用途', text: '本應用程式用於記錄及整理您已確認的健康資料，並協助準備覆診。它不代替醫護人員的診斷、處方或緊急醫療服務。' },
            { title: '資料填寫與核對', text: '請按實際量度或化驗結果填寫數值、單位和日期。不清楚的資料可留空或選擇「不清楚」；照片及語音辨識結果請核對後才儲存。' },
            { title: 'AI 輔助資訊', text: 'AI 回覆只供參考。請與醫護人員確認個人的治療及用藥問題，不要單憑 AI 回覆自行更改藥物或劑量。' },
            { title: '列印與分享', text: '列印或分享健康紀錄、覆診問題前，請核對內容，並自行選擇收件人。' },
            { title: '資料儲存', text: '個人檔案及健康紀錄儲存在這部裝置的瀏覽器內；在「我的資料」重置本機資料會把它們全部清除。' },
            { title: '版本與更新', text: '應用程式的功能及說明可能隨版本更新。本頁列出目前版本；「開發者備註」整理本版本的功能及調整。' },
        ],
    },
    notes: {
        title: '開發者備註',
        intro: '本版本',
        sections: [
            { title: '健康紀錄', text: '紀錄頁分為血糖與糖化、症狀紀錄及歷史紀錄；歷史紀錄支援自選日期範圍，以及列印或儲存為 PDF。' },
            { title: '個人檔案與首次導航', text: '首次資料設定改為五個步驟，與「我的資料」共用相同表單；每個部分可獨立儲存，並顯示完成進度。新增「我的藥物」頁。' },
            { title: '介面與操作', text: '統一五個頁面的底部導航、放大字及觸控尺寸；刪除覆診問題後可在提示中復原。' },
        ],
    },
};
