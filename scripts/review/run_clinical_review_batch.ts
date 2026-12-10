import fs from 'fs';
import path from 'path';
import type { ChatApiResponse, ChatTurn } from '../../utils/types.ts';
import {
    CLINICAL_QUESTIONS,
    SIMULATED_PATIENTS,
    buildBibdAssignments,
    type ClinicalQuestionItem,
    type ExpertId,
} from './clinicalReviewDataset.ts';

const API_URL = process.env.REVIEW_API_URL || 'http://localhost:3000/api/gemini/chat';
const OUT_PATH = path.resolve(process.cwd(), 'review/v1X_locked_runs.json');
const PUBLIC_OUT_PATH = path.resolve(process.cwd(), 'public/review-packet/v1X_locked_runs.json');

export interface LockedQuestionRun {
    realId: string;
    patientId: string;
    backgroundSummary: string;
    question: string;
    apiMessage: string;
    isAnchor: boolean;
    followUpOfRealId: string | null;
    historySent: ChatTurn[];
    assignedExperts: ExpertId[];
    executedAt: string;
    response: ChatApiResponse;
}

export interface LockedReviewBundle {
    version: string;
    frozenNote: string;
    generatedAt: string;
    apiUrl: string;
    totalQuestions: number;
    bibdSummary: {
        expertsCount: number;
        anchorsCount: number;
        nonAnchorsCount: number;
        totalRatingSlots: number;
        perExpertCount: number;
        perPairSharedCount: number;
    };
    runs: LockedQuestionRun[];
}

async function callChatApiWithRetry(payload: {
    profile: unknown;
    glucoseRecords: unknown[];
    hba1cRecords: unknown[];
    message: string;
    history: ChatTurn[];
    preferenceAlreadySubmitted: boolean;
}, label: string, maxRetries = 4): Promise<ChatApiResponse> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const res = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                const body = await res.text();
                throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
            }
            const data = (await res.json()) as ChatApiResponse;
            if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
                throw new Error(`Empty reply returned for ${label}`);
            }
            return data;
        } catch (err) {
            lastError = err;
            const waitMs = 1500 * attempt;
            console.warn(`[${label}] Attempt ${attempt}/${maxRetries} failed: ${String(err)}. Retrying in ${waitMs}ms...`);
            await new Promise((r) => setTimeout(r, waitMs));
        }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function runBatch() {
    const bibdMap = buildBibdAssignments();
    console.log(`Starting frozen v1.X clinical batch run against ${API_URL} (${CLINICAL_QUESTIONS.length} questions)...`);

    const responseByRealId = new Map<string, ChatApiResponse>();
    const lockedRuns: LockedQuestionRun[] = [];

    // Support resuming if partial checkpoint exists or clean fresh run
    const forceFresh = process.argv.includes('--fresh');
    let existingByRealId = new Map<string, LockedQuestionRun>();
    if (!forceFresh && fs.existsSync(OUT_PATH)) {
        try {
            const existing = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')) as LockedReviewBundle;
            for (const r of existing.runs || []) {
                if (r?.realId && r?.response?.reply) {
                    existingByRealId.set(r.realId, r);
                    responseByRealId.set(r.realId, r.response);
                }
            }
            console.log(`Loaded ${existingByRealId.size} previously completed questions from checkpoint.`);
        } catch {
            // ignore corrupted checkpoint
        }
    }

    const writeCheckpoint = () => {
        const bundle: LockedReviewBundle = {
            version: 'v1.2',
            frozenNote: 'Frozen v1.2 clinical expert blind review snapshot (strict P1-P10 alignment, P8-Q2 multi-turn after A8, refined Node 3/5 routing)',
            generatedAt: new Date().toISOString(),
            apiUrl: API_URL,
            totalQuestions: CLINICAL_QUESTIONS.length,
            bibdSummary: {
                expertsCount: 5,
                anchorsCount: CLINICAL_QUESTIONS.filter((q) => q.isAnchor).length,
                nonAnchorsCount: CLINICAL_QUESTIONS.filter((q) => !q.isAnchor).length,
                totalRatingSlots: 130,
                perExpertCount: 26,
                perPairSharedCount: 14,
            },
            runs: lockedRuns,
        };
        fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
        fs.mkdirSync(path.dirname(PUBLIC_OUT_PATH), { recursive: true });
        fs.writeFileSync(OUT_PATH, JSON.stringify(bundle, null, 2), 'utf8');
        fs.writeFileSync(PUBLIC_OUT_PATH, JSON.stringify(bundle, null, 2), 'utf8');
    };

    for (let idx = 0; idx < CLINICAL_QUESTIONS.length; idx++) {
        const q: ClinicalQuestionItem = CLINICAL_QUESTIONS[idx];
        const patient = SIMULATED_PATIENTS[q.patientId];
        if (!patient) throw new Error(`Missing patient ${q.patientId}`);

        const cached = existingByRealId.get(q.realId);
        if (cached && !q.followUpOfRealId) {
            lockedRuns.push({
                ...cached,
                assignedExperts: bibdMap[q.realId],
            });
            console.log(`[${idx + 1}/50] ${q.realId} (cached) -> Node ${cached.response.activeNode}`);
            continue;
        }

        let history: ChatTurn[] = [];
        if (q.followUpOfRealId) {
            const parentQuestion = CLINICAL_QUESTIONS.find((item) => item.realId === q.followUpOfRealId);
            const parentResp = responseByRealId.get(q.followUpOfRealId);
            if (!parentQuestion || !parentResp) {
                throw new Error(`Multi-turn parent ${q.followUpOfRealId} missing for ${q.realId}`);
            }
            const prefSummary =
                parentResp.activeNode === 3 &&
                Array.isArray(parentResp.preferenceQuestions) &&
                parentResp.preferenceQuestions.length > 0
                    ? `\n${parentResp.preferenceQuestions.map((pq) => pq.questionText).join(' ')}`
                    : '';
            history = [
                { role: 'user', content: parentQuestion.apiMessage },
                { role: 'assistant', content: `${parentResp.reply}${prefSummary}` },
            ];
            console.log(`[${idx + 1}/50] ${q.realId}: attaching Turn 1 (${q.followUpOfRealId}) history before calling API...`);
        }

        if (cached && q.followUpOfRealId) {
            lockedRuns.push({
                ...cached,
                assignedExperts: bibdMap[q.realId],
            });
            console.log(`[${idx + 1}/50] ${q.realId} (cached multi-turn) -> Node ${cached.response.activeNode}`);
            continue;
        }

        const t0 = Date.now();
        const response = await callChatApiWithRetry({
            profile: patient.profile,
            glucoseRecords: patient.glucoseRecords,
            hba1cRecords: patient.hba1cRecords,
            message: q.apiMessage,
            history,
            preferenceAlreadySubmitted: false,
        }, q.realId);
        const ms = Date.now() - t0;

        responseByRealId.set(q.realId, response);
        lockedRuns.push({
            realId: q.realId,
            patientId: q.patientId,
            backgroundSummary: q.backgroundSummary,
            question: q.question,
            apiMessage: q.apiMessage,
            isAnchor: q.isAnchor,
            followUpOfRealId: q.followUpOfRealId || null,
            historySent: history,
            assignedExperts: bibdMap[q.realId],
            executedAt: new Date().toISOString(),
            response,
        });

        const safetyTag = response.safety?.triggered ? `safety=${response.safety.category}(block=${response.safety.blockLLM})` : 'no-safety';
        console.log(`[${idx + 1}/50] ${q.realId} (${ms}ms) -> Node ${response.activeNode ?? '?'} | ${safetyTag} | sources=${(response.traceability?.sources || []).length}`);

        writeCheckpoint();

        // Short pause to avoid burst throttling against Gemini API
        await new Promise((r) => setTimeout(r, 450));
    }

    writeCheckpoint();
    console.log(`\nCompleted all ${lockedRuns.length} questions and locked to:\n  - ${OUT_PATH}\n  - ${PUBLIC_OUT_PATH}`);
}

runBatch().catch((err) => {
    console.error('Batch runner failed:', err);
    process.exit(1);
});
