/**
 * src/components/GlobalMic.tsx
 *
 * 全局悬浮麦克风组件（階段三外殼）
 *
 * 职责：
 * 1. 悬浮在底部导航上方、應用欄右側 (Z-Index 60)，不壓在導航上；頁面底部留白見 app.css 的 --shell-clearance。
 *    R2-7：只在眼前的畫面（彈層 > 子頁 > 頁面）有可輸入文字的欄位時出現；問 AI 由輸入列與隨手記內的「語音輸入」承擔，
 *    錄音進行中則一直保留以便停止。純 CSS（shell.css 的 --ds-mic-on），本組件與語音邏輯不變。
 * 2. 提供语音输入的入口，点击即可开始/停止录音。
 * 3. 通过视觉状态（颜色、动画、图标）反馈当前的语音服务状态：
 *    - 待机 (Idle): 白色輕浮鈕（階段 S2），显示麦克风图标。
 *    - 录音中 (Listening): 红色呼吸效果，显示停止图标。
 *    - 处理中 (Processing): 灰色，显示旋转 Loading 动画，此时不可点击。
 * 4. 如參考（FloatingVoice）：拖動超過 8px 即移動、方向鍵每次 10px（Shift 40px），
 *    位置只存 UI 專用鍵 dia_mic_position（距預設角落的位移），不會送 AI；點擊邏輯不變。
 */

import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {uiIcons} from './ui/icons';
import {loadMicOffset, persistMicOffset, type MicOffset} from '../domain';

const EDGE = 12;
const DRAG_START = 8;

/** Keep the button inside the app screen (#root), below the top edge and above the bottom nav. */
function clampOffset(el: HTMLElement, current: MicOffset, want: MicOffset): MicOffset {
    const r = el.getBoundingClientRect();
    if (!r.width) return current; // hidden on this screen
    const base = {left: r.left - current.x, top: r.top - current.y, right: r.right - current.x, bottom: r.bottom - current.y};
    // D3: the reference clamps to #root (the whole screen, also in landscape), not the
    // content column; on desktop #root is the phone frame, on a portrait phone both match.
    const app = document.getElementById('root')?.getBoundingClientRect();
    const vv = window.visualViewport;
    const left = Math.max(app?.left ?? 0, vv?.offsetLeft ?? 0) + EDGE;
    const right = Math.min(app?.right ?? window.innerWidth, (vv?.offsetLeft ?? 0) + (vv?.width ?? window.innerWidth)) - EDGE;
    const top = Math.max(vv?.offsetTop ?? 0, app?.top ?? 0) + EDGE;
    let bottom = Math.min((vv?.offsetTop ?? 0) + (vv?.height ?? window.innerHeight), app?.bottom ?? Infinity);
    const nav = document.querySelector('.ds-shell-nav-bar')?.getBoundingClientRect();
    if (nav && nav.height && nav.top < bottom && nav.bottom > top) bottom = nav.top;
    bottom -= EDGE;
    const x = Math.max(left - base.left, Math.min(want.x, right - base.right));
    const y = Math.max(top - base.top, Math.min(want.y, bottom - base.bottom));
    return {x: Math.round(x), y: Math.round(y)};
}

interface GlobalMicProps {
    // 是否正在录音 (用户正在说话)
    isListening: boolean;

    // 是否正在处理录音结果 (如等待 API 响应)
    isProcessing: boolean;

    // 点击事件处理函数 (通常触发 start/stop 逻辑)
    onClick: () => void;
}

export const GlobalMic: React.FC<GlobalMicProps> = ({isListening, isProcessing, onClick}) => {
    const MicIcon = uiIcons.mic;
    const StopIcon = uiIcons.stop;
    const ref = useRef<HTMLButtonElement>(null);
    const [preferred, setPreferred] = useState<MicOffset>(() => loadMicOffset() ?? {x: 0, y: 0});
    const [offset, setOffset] = useState<MicOffset>(preferred);
    const offsetRef = useRef(offset);
    offsetRef.current = offset;
    const press = useRef<{x: number; y: number; origin: MicOffset; drag: boolean} | null>(null);
    const suppressClick = useRef(false);
    const [dragging, setDragging] = useState(false);
    const [pressed, setPressed] = useState(false);

    // Re-fit the remembered position when the screen changes (rotation, keyboard,
    // a sheet moving the default corner); the stored preference is kept.
    const refit = useCallback(() => {
        const el = ref.current;
        if (!el || press.current) return;
        const next = clampOffset(el, offsetRef.current, preferred);
        if (next.x !== offsetRef.current.x || next.y !== offsetRef.current.y) setOffset(next);
    }, [preferred]);
    useLayoutEffect(refit);
    useEffect(() => {
        const vv = window.visualViewport;
        window.addEventListener('resize', refit);
        vv?.addEventListener('resize', refit);
        return () => {
            window.removeEventListener('resize', refit);
            vv?.removeEventListener('resize', refit);
        };
    }, [refit]);

    const save = (next: MicOffset) => {
        setOffset(next);
        setPreferred(next);
        try { persistMicOffset(next); } catch { /* position stays for this visit */ }
    };
    const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 || isProcessing) return;
        press.current = {x: e.clientX, y: e.clientY, origin: offsetRef.current, drag: false};
        setPressed(true);
    };
    const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
        const p = press.current;
        if (!p || !ref.current) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        if (!p.drag && Math.hypot(dx, dy) <= DRAG_START) return;
        if (!p.drag) {
            p.drag = true;
            setPressed(false);
            setDragging(true);
            ref.current.setPointerCapture?.(e.pointerId);
        }
        const next = clampOffset(ref.current, offsetRef.current, {x: p.origin.x + dx, y: p.origin.y + dy});
        offsetRef.current = next;
        setOffset(next);
    };
    const onPointerEnd = () => {
        const p = press.current;
        press.current = null;
        setPressed(false);
        if (p?.drag) {
            suppressClick.current = true;
            setDragging(false);
            save(offsetRef.current);
        }
    };
    const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        const step = e.shiftKey ? 40 : 10;
        const delta = ({ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]} as Record<string, number[]>)[e.key];
        if (!delta || !ref.current) return;
        e.preventDefault();
        save(clampOffset(ref.current, offsetRef.current, {x: offsetRef.current.x + delta[0], y: offsetRef.current.y + delta[1]}));
    };

    const stateClass = isProcessing
        ? ' ds-shell-mic-processing'
        : isListening
            ? ' ds-shell-mic-listening'
            : '';

    return (
        <button
            type="button"
            ref={ref}
            onClick={() => {
                if (suppressClick.current) { suppressClick.current = false; return; }
                onClick();
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onKeyDown={onKeyDown}
            title="點擊說話 · 拖動移動 · 方向鍵調整位置"
            data-dragging={dragging || undefined}
            data-pressed={pressed ? 'true' : 'false'}
            style={offset.x || offset.y ? {translate: `${offset.x}px ${offset.y}px`} : undefined}
            disabled={isProcessing} // 处理中禁用点击，防止重复提交
            className={`ds-root ds-shell-mic ds-control print:hidden${stateClass}`}
            aria-label={isListening ? "停止錄音" : "開始錄音"}
        >
            {isProcessing ? (
                // 处理中显示旋转菊花
                <span className="ds-shell-mic-spinner" aria-hidden />
            ) : isListening ? (
                <StopIcon size={26} strokeWidth={2} fill="currentColor" aria-hidden />
            ) : (
                <MicIcon size={28} strokeWidth={1.8} aria-hidden />
            )}
        </button>
    );
};
