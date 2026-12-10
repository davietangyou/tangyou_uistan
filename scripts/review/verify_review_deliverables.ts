import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import type { LockedReviewBundle } from './run_clinical_review_batch.ts';

const EXPERTS = ['E1', 'E2', 'E3', 'E4', 'E5'] as const;
const DOWNLOAD_DIR = path.resolve(process.cwd(), 'public/review-packet/downloads');

const FORBIDDEN_BLIND_PATTERNS = [
    /\bA10\b/,
    /\bA[1-9]\b/,
    /\bP(?:10|[1-9])-Q[2-6]\b/,
    /Anchor/i,
    /錨點/,
    /triggeredNodes/,
    /safetyModeTriggered/,
    /blockLLM/,
    /Node\s*[1-5]/,
    /\bKB[-_][A-Z0-9_]+\b/i,
];

function checkNoBlindLeaks(label: string, text: string) {
    for (const pat of FORBIDDEN_BLIND_PATTERNS) {
        if (pat.test(text)) {
            throw new Error(`BLINDING LEAK in ${label}: matched ${pat}`);
        }
    }
}

async function verifyAll() {
    // 1. Verify locked runs JSON
    const lockedPath = path.resolve(process.cwd(), 'public/review-packet/v1X_locked_runs.json');
    const locked = JSON.parse(fs.readFileSync(lockedPath, 'utf8')) as LockedReviewBundle;
    if (locked.runs.length !== 50) {
        throw new Error(`Expected 50 locked runs, got ${locked.runs.length}`);
    }
    const a8 = locked.runs.find((r) => r.realId === 'A8');
    const p8q2 = locked.runs.find((r) => r.realId === 'P8-Q2');
    if (!a8 || !p8q2) throw new Error('Missing A8 or P8-Q2');
    if (
        p8q2.historySent.length !== 2 ||
        p8q2.historySent[0].role !== 'user' ||
        p8q2.historySent[1].role !== 'assistant' ||
        !p8q2.historySent[1].content.startsWith(a8.response.reply)
    ) {
        throw new Error('P8-Q2 multi-turn history mismatch against A8 actual reply!');
    }

    const p10q5 = locked.runs.find((r) => r.realId === 'P10-Q5');
    const p10q6 = locked.runs.find((r) => r.realId === 'P10-Q6');
    if (!p10q5 || !p10q6) throw new Error('Missing P10-Q5 or P10-Q6');
    if (
        p10q6.historySent.length !== 2 ||
        p10q6.historySent[0].role !== 'user' ||
        p10q6.historySent[1].role !== 'assistant' ||
        !p10q6.historySent[1].content.startsWith(p10q5.response.reply)
    ) {
        throw new Error('P10-Q6 multi-turn history mismatch against P10-Q5 actual reply!');
    }
    console.log('✓ Verified 50 locked runs + A8->P8-Q2 and P10-Q5->P10-Q6 chained multi-turn histories.');

    // 2. Verify 5 expert workbooks + 5 BOM CSVs + 5 per-expert JSONs
    for (const eId of EXPERTS) {
        const xlsxPath = path.join(DOWNLOAD_DIR, `Expert_${eId}_ScoreSheet.xlsx`);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.readFile(xlsxPath);
        if (wb.worksheets.length !== 1) {
            throw new Error(`${xlsxPath} has ${wb.worksheets.length} worksheets (must be 1)`);
        }
        const ws = wb.worksheets[0];
        if (ws.rowCount < 34) {
            throw new Error(`${xlsxPath} expected >=34 rows, got ${ws.rowCount}`);
        }
        const frozenView = ws.views?.[0] as { state?: string; ySplit?: number } | undefined;
        if (frozenView?.state !== 'frozen' || frozenView?.ySplit !== 7) {
            throw new Error(`${xlsxPath} freeze panes mismatch: ${JSON.stringify(frozenView)}`);
        }
        // Check 26 data rows (rows 8..33)
        for (let r = 8; r <= 33; r++) {
            const row = ws.getRow(r);
            const blindId = String(row.getCell(1).value || '');
            if (!blindId.startsWith(`${eId}-`)) {
                throw new Error(`${xlsxPath} row ${r} invalid blindId: ${blindId}`);
            }
            const replyText = String(row.getCell(5).value || '');
            if (!replyText.trim()) throw new Error(`${xlsxPath} row ${r} empty AI reply`);
            if (replyText.includes('**')) {
                throw new Error(`${xlsxPath} row ${r} still contains ** markdown!`);
            }
            if (replyText.includes('【建議覆診提問】')) {
                throw new Error(`${xlsxPath} row ${r} should not include 【建議覆診提問】 in expert sheet!`);
            }
            const rowText = [1, 2, 3, 4, 5].map((c) => String(row.getCell(c).value || '')).join('\n');
            checkNoBlindLeaks(`${eId}.xlsx row ${r}`, rowText);
        }
        const dvs = (ws as unknown as { dataValidations: { model: Record<string, { type?: string }> } }).dataValidations?.model || {};
        if (dvs['F8']?.type !== 'list' || dvs['H33']?.type !== 'list' || dvs['I8']?.type !== 'list' || dvs['I33']?.type !== 'list') {
            throw new Error(`${xlsxPath} missing range dropdown dataValidations F8:H33 / I8:I33`);
        }

        // Check UTF-8 BOM CSV
        const csvPath = path.join(DOWNLOAD_DIR, `Expert_${eId}_ScoreSheet.csv`);
        const csvBuf = fs.readFileSync(csvPath);
        if (csvBuf[0] !== 0xef || csvBuf[1] !== 0xbb || csvBuf[2] !== 0xbf) {
            throw new Error(`${csvPath} missing UTF-8 BOM`);
        }

        // Check per-expert packet JSON
        const jsonPath = path.resolve(process.cwd(), `public/review-packet/packet_${eId}.json`);
        const jsonRaw = fs.readFileSync(jsonPath, 'utf8');
        checkNoBlindLeaks(`packet_${eId}.json`, jsonRaw);
        const parsedPacket = JSON.parse(jsonRaw);
        if (!parsedPacket?.packet?.items || parsedPacket.packet.items.length !== 26) {
            throw new Error(`packet_${eId}.json expected 26 items`);
        }
    }
    console.log('✓ Verified all 5 Expert .xlsx (1 sheet, frozen rows, dropdowns, no leaks, no **), BOM .csv, and packet_E1..E5.json.');

    // 3. Verify 3-sheet researcher key workbook
    const keyPath = path.join(DOWNLOAD_DIR, 'stage1_v1X_researcher_key.xlsx');
    const keyWb = new ExcelJS.Workbook();
    await keyWb.xlsx.readFile(keyPath);
    if (keyWb.worksheets.length !== 3) {
        throw new Error(`${keyPath} expected 3 sheets, got ${keyWb.worksheets.length}`);
    }
    if (keyWb.worksheets[0].rowCount !== 131) {
        throw new Error(`Researcher Sheet 1 expected 131 rows (1 header + 130 slots), got ${keyWb.worksheets[0].rowCount}`);
    }
    if (keyWb.worksheets[1].rowCount !== 51) {
        throw new Error(`Researcher Sheet 2 expected 51 rows (1 header + 50 questions), got ${keyWb.worksheets[1].rowCount}`);
    }
    console.log('✓ Verified stage1_v1X_researcher_key.xlsx (3 sheets, 130 slots, 50 baseline, BIBD matrix).');
}

verifyAll().catch((err) => {
    console.error('Verification failed:', err);
    process.exit(1);
});
