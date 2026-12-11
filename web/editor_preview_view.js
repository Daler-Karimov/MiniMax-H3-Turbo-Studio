// Preview & Generation View for Edit Mode (Matching Create Mode Studio Preview)
import { createGenerationProgress } from './generation_progress.js?v=20261119-v20';
import { createPreviewScene } from './preview_scene.js';
import { mediaURL, sourceKey } from './editor_store.js?v=20261210-v72';
import { previewBadge, icon } from './result_actions.js';
import { pictureSession } from './editor_picture_session.js?v=20261210-v72';
import { applyVideoColorFilter, releaseVideoColorFilter, createPlayerColorControl, isTwoPassVideoMeta } from './editor_color.js?v=20261210-v72';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

export function createEditorPreviewView(host, { state, t, actions, api, panel = null, node = null, sources = null }) {
    const container = el('div', 'fv-ed-preview-column');
    container.dataset.visible = 'false';

    // 1. Preview Space & Stage
    const previewSpace = el('div', 'fv-preview-space');
    const stage = el('div', 'fv-stage');
    stage.setAttribute('aria-label', t('Video preview', '视频预览'));

    const stageMedia = el('div', 'fv-stage-media');

    // Video element (mounted when video is ready)
    const video = el('video');
    video.playsInline = true;
    video.controls = true;
    video.loop = true;
    video.preload = 'auto';
    video.ontimeupdate = () => {
        if (container.dataset.visible !== 'true' || video.paused) return;
        const videoClips = state.record?.tracks?.[0]?.clips || [];
        const clip = videoClips.find(c => c.source && state.playhead >= c.start && state.playhead < c.start + c.frames)
            || videoClips.filter(c => c.source).at(-1);
        if (clip) {
            const currentFrame = Math.round(clip.start + video.currentTime * 24 - (clip.in || 0));
            if (Math.abs(state.playhead - currentFrame) >= 2) {
                state.seek(currentFrame);
            }
        }
    };

    // Use Create Mode's exact generation progress component
    const progress = createGenerationProgress(t, undefined, { compact: true, api });

    stageMedia.replaceChildren();
    stage.append(stageMedia, progress.element);
    previewSpace.append(stage, progress.report);

    // Action strip below the preview player (shown only when the active clip is a first-pass preview)
    const previewActions = el('div', 'fv-ed-preview-actions');
    previewActions.hidden = true;
    const secondPassBtn = el('button', 'fv-action fv-action-primary fv-action-second-pass');
    secondPassBtn.type = 'button';
    const secondPassLabel = el('span', null, t('Run second pass', '继续二采'));
    secondPassBtn.append(icon('expand'), secondPassLabel);
    let secondPassBusy = false;
    secondPassBtn.onclick = async () => {
        if (secondPassBtn.disabled || secondPassBusy) return;
        const activePreview = actions?.getActivePreviewClip?.();
        if (!activePreview?.clip || !activePreview.available) return;
        secondPassBusy = true;
        secondPassBtn.disabled = true;
        secondPassLabel.textContent = t('Starting…', '正在启动…');
        try {
            await actions.runSecondPass?.(activePreview.clip.id);
        } catch (err) {
            console.warn('[FreeVideo] Preview view runSecondPass error:', err);
        } finally {
            secondPassBusy = false;
            syncPreviewState();
        }
    };
    previewActions.append(secondPassBtn);
    const session = pictureSession(state, t);
    const previewColorControl = sources ? createPlayerColorControl({ state, sources, t, anchorHost: previewActions }) : null;

    container.append(previewSpace, previewActions);
    host.append(container);

    const stopPreviewScene = createPreviewScene(stage, progress.element, stageMedia);

    function getNode() {
        return (node && typeof node === 'object' ? node : null)
            || (panel?.comfyNode && typeof panel.comfyNode === 'object' ? panel.comfyNode : null)
            || (panel?.node != null ? globalThis.app?.graph?._nodes?.find(n => n.id === panel.node || String(n.id) === String(panel.node)) : null)
            || globalThis.app?.graph?._nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate')
            || null;
    }

    const STOPPED_PHASES = ['idle', 'done', 'complete', 'failed', 'cancelled', 'stopped', 'interrupted'];

    // Aspect ratio fitting logic matching studio.js fitPreview()
    let previewRatio = 768 / 1344;
    function fitPreview() {
        const rect = previewSpace.getBoundingClientRect();
        const width = rect.width || previewSpace.clientWidth;
        const height = rect.height || previewSpace.clientHeight;
        if (!width || !height) return;

        const w = Number(state.record?.width) || 768;
        const h = Number(state.record?.height) || 1344;
        previewRatio = w / h;

        const pad = 24;
        const availW = Math.max(100, width - pad * 2);
        const availH = Math.max(100, height - pad * 2);

        let fittedWidth = availW;
        let fittedHeight = fittedWidth / previewRatio;
        if (fittedHeight > availH) {
            fittedHeight = availH;
            fittedWidth = fittedHeight * previewRatio;
        }

        stage.style.width = `${Math.floor(fittedWidth)}px`;
        stage.style.height = `${Math.floor(fittedHeight)}px`;
        stage.dataset.short = String(fittedHeight < 150);
        const framesImg = progress.element?.querySelector('.fv-generation-frames');
        if (framesImg && stage.clientWidth > 0) {
            framesImg.dataset.wide = stage.clientWidth > 480 ? 'true' : 'false';
        }
    }

    const resizeObserver = new ResizeObserver(fitPreview);
    resizeObserver.observe(previewSpace);

    let currentVideoUrl = null;

    function activePreviewClip() {
        const videoClips = (state.record?.tracks?.[0]?.clips || []).filter(c => c && c.source);
        if (!videoClips.length) return null;
        const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
        const atPlayhead = videoClips.find(c => pos >= c.start && pos < c.start + c.frames);
        if (atPlayhead) return atPlayhead;
        if (state.selection?.kind === 'clip' && state.selection.ids?.length) {
            const sel = videoClips.find(c => state.selection.ids.includes(c.id) || (c.link && state.selection.ids.includes(c.link)));
            if (sel) return sel;
        }
        return videoClips.at(-1) || null;
    }

    function syncVideoColor() {
        const clip = activePreviewClip();
        const meta = clip?.source && sources ? sources.get(sourceKey(clip.source)) : null;
        if (clip && (!sources || isTwoPassVideoMeta(meta))) {
            applyVideoColorFilter(video, session.clip(clip));
        } else {
            applyVideoColorFilter(video, null);
        }
    }

    function syncPreviewState() {
        stageMedia.querySelectorAll('.fv-preview-badge').forEach(node => node.remove());
        const progressShowing = !progress.element.hidden;
        const pendingClip = state.record?.tracks?.[0]?.clips?.some(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));
        const activePreview = (!progressShowing && !pendingClip && !secondPassBusy)
            ? (actions?.getActivePreviewClip?.() || null)
            : null;
        const clip = (!progressShowing && !pendingClip) ? activePreviewClip() : null;
        const clipMeta = clip?.source && sources ? sources.get(sourceKey(clip.source)) : null;
        const showColor = Boolean(previewColorControl && currentVideoUrl && clip && isTwoPassVideoMeta(clipMeta));
        if (previewColorControl) {
            previewColorControl.element.hidden = !showColor;
            previewColorControl.update();
        }
        if (activePreview && currentVideoUrl) {
            const s = state.record?.settings || {};
            const singlePassMode = s.two_pass === false
                || s.quality === 'High'
                || s.quality === 'Max'
                || (s.base_steps != null && Number(s.base_steps) > 8);
            const canRun = activePreview.available && !singlePassMode;
            stageMedia.append(previewBadge({ preview_geometry: activePreview.geometry }, t));
            secondPassBtn.hidden = false;
            previewActions.hidden = false;
            secondPassBtn.disabled = !canRun;
            secondPassBtn.className = canRun
                ? 'fv-action fv-action-primary fv-action-second-pass'
                : 'fv-action fv-action-secondary fv-action-second-pass';
            secondPassLabel.textContent = !activePreview.available
                ? t('First pass expired', '一采缓存已失效')
                : t('Run second pass', '继续二采');
            secondPassBtn.title = !activePreview.available
                ? t('First-pass data was deleted for this preview. Generate a new preview to use Run second pass.', '该预览的一采数据已失效，请重新生成预览后再使用继续二采。')
                : singlePassMode
                    ? t('Run second pass is unavailable in High / Max (single-pass) mode. Switch Quality to Light or Medium.', 'High / Max 单次采样模式不可用，请切换到 Light 或 Medium。')
                    : t('Continue from this preview to the full-resolution video.', '从这个预览继续生成全分辨率视频。');
        } else if (showColor) {
            secondPassBtn.hidden = true;
            previewActions.hidden = false;
        } else {
            secondPassBtn.hidden = true;
            previewActions.hidden = true;
        }
        syncVideoColor();
    }

    function setVideo(url) {
        const nextUrl = url || null;
        const changed = nextUrl !== currentVideoUrl;
        currentVideoUrl = nextUrl;
        if (nextUrl) {
            if (changed) {
                video.src = nextUrl;
                try { video.currentTime = 0; } catch {}
                video.load();
            }
            progress.hide();
            stageMedia.replaceChildren(video);
            syncPreviewState();
            fitPreview();
        } else {
            if (changed) {
                video.removeAttribute('src');
                video.load();
            }
            hideProgress();
        }
    }

    function showProgress(message) {
        if (!message) { hideProgress(); return; }
        const phase = message.phase || message.state || message.overall?.status;
        if (STOPPED_PHASES.includes(phase)) {
            hideProgress();
            return;
        }

        stage.querySelector('video')?.pause();
        stageMedia.replaceChildren();
        progress.element.hidden = false;
        previewActions.hidden = true;

        if (!message.received_at) {
            message.received_at = Date.now();
        }

        try {
            progress.update(message);
        } catch (e) {
            console.warn('[FreeVideo] progress.update non-fatal:', e);
        }

        fitPreview();
    }

    function hideProgress() {
        progress.hide();
        if (currentVideoUrl) {
            stageMedia.replaceChildren(video);
        } else {
            stageMedia.replaceChildren();
        }
        syncPreviewState();
        fitPreview();
    }

    function onInterrupted() {
        const targetNode = getNode();
        if (targetNode) targetNode.freevideoProgress = null;
        if (panel?.comfyNode) panel.comfyNode.freevideoProgress = null;
        hideProgress();
    }

    function syncFromElement() {
        // No-op: we rely on genuine freevideo-progress events directly from WebSocket,
        // avoiding DOM scraping, text jumps and elapsed time desynchronization.
    }

    function updateParts(jobOrChain) {
        // Kept clean without extra bottom tables
    }

    const onFreevideoProgress = e => {
        const detail = e.detail;
        if (!detail) return;
        const targetNode = getNode();
        if (targetNode?.id != null && detail.node != null && String(detail.node) !== String(targetNode.id)) return;
        const phase = detail.phase || detail.state;
        if (['failed', 'cancelled', 'stopped', 'interrupted'].includes(phase)) {
            hideProgress();
            return;
        }
        if (detail.result || phase === 'complete' || phase === 'done') {
            if (detail.result?.video) {
                setVideo(mediaURL(api, detail.result.video));
            } else {
                hideProgress();
                syncPlayhead(true);
            }
            return;
        }
        showProgress(detail);
    };

    window.addEventListener('freevideo-progress', onFreevideoProgress);

    const onExecuted = e => {
        const targetNode = getNode();
        if (targetNode?.id != null && e.detail?.node != null && String(e.detail.node) !== String(targetNode.id)) return;
        const vid = e.detail?.output?.freevideo_summary?.[0]?.video;
        if (vid) setVideo(mediaURL(api, vid));
    };
    const onExecutionInterrupted = () => hideProgress();
    const onExecutionError = () => hideProgress();
    api.addEventListener?.('executed', onExecuted);
    api.addEventListener?.('execution_interrupted', onExecutionInterrupted);
    api.addEventListener?.('execution_error', onExecutionError);

    function syncPlayhead(forceSeek = false) {
        if (container.dataset.visible !== 'true') return;
        const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
        const videoClips = state.record?.tracks?.[0]?.clips || [];
        // Find clip covering current playhead
        const clip = videoClips.find(c => c.source && pos >= c.start && pos < c.start + c.frames)
            || videoClips.filter(c => c.source).at(-1);
        if (!clip?.source) return;
        const src = clip.source;
        const url = mediaURL(api, src.output || src.path || src.id);
        if (!url) return;
        const clipOffset = Math.max(0, (pos - clip.start + (clip.in || 0)) / 24);
        video._clipOffset = clipOffset;
        const applyOffset = () => {
            const target = video._clipOffset ?? clipOffset;
            if (video.readyState >= 1 && Math.abs(video.currentTime - target) > 0.05) {
                try { video.currentTime = target; } catch {}
            }
        };
        if (currentVideoUrl !== url) {
            setVideo(url);
            video.onloadedmetadata = applyOffset;
            applyOffset();
        } else {
            if (forceSeek || Math.abs(video.currentTime - clipOffset) > 0.05) {
                applyOffset();
            }
            syncPreviewState();
        }
    }

    const unsubState = typeof state.subscribe === 'function' ? state.subscribe(e => {
        if (e.type === 'playhead') {
            syncPlayhead(true);
            syncVideoColor();
        } else if (e.type === 'record' || e.type === 'selection') {
            syncPreviewState();
        }
    }) : null;
    const unsubSession = session.subscribe(() => syncVideoColor());

    function show() {
        container.dataset.visible = 'true';
        container.style.display = 'flex';
        fitPreview();

        const targetNode = getNode();
        const p = targetNode?.freevideoProgress || panel?.comfyNode?.freevideoProgress;
        const active = p && !STOPPED_PHASES.includes(p.phase || p.state);

        // Check if any clip on timeline is currently generating or queued
        const pendingClip = state.record?.tracks?.[0]?.clips?.find(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));

        if (active) {
            showProgress(p);
        } else if (pendingClip) {
            const isQueued = pendingClip.pending === 'queued';
            showProgress({
                reset: true,
                new_request: true,
                received_at: Date.now(),
                phase: isQueued ? 'queued' : 'running',
                overall: { percent: isQueued ? 0 : 1, fraction: isQueued ? 0 : 0.01, status: isQueued ? 'queued' : 'generating', elapsed_seconds: 0 },
                label: isQueued ? t('Queued…', 'В очереди…') : t('Generating video…', 'Генерация видео…')
            });
        } else if (panel?.progressElement && !panel.progressElement.hidden) {
            syncFromElement(panel.progressElement);
        } else {
            syncPlayhead(true);
            if (currentVideoUrl) {
                progress.hide();
                stageMedia.replaceChildren(video);
            } else {
                hideProgress();
            }
        }
    }

    function hide() {
        container.dataset.visible = 'false';
        container.style.display = 'none';
    }

    return {
        element: container,
        show,
        hide,
        setVideo,
        setProgress: showProgress,
        onInterrupted,
        syncFromElement,
        syncPreviewState,
        updateParts,
        fitPreview,
        dispose() {
            try { unsubState?.(); } catch {}
            try { unsubSession?.(); } catch {}
            try { previewColorControl?.dispose?.(); } catch {}
            releaseVideoColorFilter(video);
            window.removeEventListener('freevideo-progress', onFreevideoProgress);
            api.removeEventListener?.('executed', onExecuted);
            api.removeEventListener?.('execution_interrupted', onExecutionInterrupted);
            api.removeEventListener?.('execution_error', onExecutionError);
            resizeObserver.disconnect();
            try { stopPreviewScene?.(); } catch {}
            try { progress.dispose?.(); } catch {}
            container.remove();
        }
    };
}
