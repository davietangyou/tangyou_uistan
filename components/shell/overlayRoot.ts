/**
 * F2: where layers that are not part of a view pane are portalled.
 * index.html wraps #root and #device-overlay-layer in #device-shell. On a
 * phone both wrappers are display: contents, so this is the same as
 * document.body; on desktop the layer sits inside the phone frame, so sheets,
 * pages and dialogs clip to the frame (as the reference app).
 */
export function overlayRoot(): HTMLElement {
    return document.getElementById('device-overlay-layer') ?? document.body;
}
