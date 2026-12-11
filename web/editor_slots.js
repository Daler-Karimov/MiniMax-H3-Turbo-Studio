// Start & End media slots widget for Edit mode (matching Create mode Screen 2 / Screenshot 10)
import { uploadMedia } from './media_upload.js';
import { captureVideoFrame } from './frame_extractor.js?v=20261118-v3';
import { api } from '../../scripts/api.js';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

const START_FRAME_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="5" x2="3" y2="19"/><rect x="7" y="5" width="14" height="14" rx="2"/><path d="M14 9.5v5M11.5 12h5"/></svg>';
const END_FRAME_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M10 9.5v5M7.5 12h5"/><line x1="21" y1="5" x2="21" y2="19"/></svg>';

export function createEditorSlots({ state, t, actions, panel = null, node = null }) {
    const container = el('div', 'fv-slots-widget');
    const grid = el('div', 'fv-slots-grid');
    container.append(grid);

    // Internal state for slots: role -> { file, url, blob, isAuto, name }
    const slotState = { first: null, last: null };
    const manualCleared = { first: null, last: null };
    let currentSelectionId = null;

    function viewURL(file) {
        if (!file) return '';
        if (/^(?:https?:|blob:|data:|\/)/.test(file)) return api.apiURL?.(file) || file;
        const split = file.lastIndexOf('/');
        const isOutput = file.startsWith('FreeVideo/') || file.includes('/output/');
        return api.apiURL('/view?' + new URLSearchParams({
            filename: file.slice(split + 1),
            subfolder: split < 0 ? '' : file.slice(0, split),
            type: isOutput ? 'output' : 'input'
        }));
    }

    function getMediaNode() {
        const graphNodes = node?.graph?._nodes || globalThis.app?.graph?._nodes || [];
        return (actions.findUpstream ? actions.findUpstream(node, 'media') : null)
            || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia') : null);
    }

    let syncingToNode = false;

    function syncToGraphNode() {
        const m = getMediaNode();
        if (!m) return;
        const w = m.widgets?.find(w => w.name === 'assets');
        if (!w) return;
        let rows = [];
        try {
            rows = JSON.parse(w.value || '[]');
            if (!Array.isArray(rows)) rows = [];
        } catch {
            rows = [];
        }
        const keepFirstOnContinuation = Boolean(slotState.first?.isContinuation && !manualCleared.first);
        rows = rows.filter(r => {
            if (!r || /^frame-\d+\.png$/i.test(r.file || '')) return false;
            if (r.role === 'first') return keepFirstOnContinuation;
            if (r.role === 'last') return false;
            return true;
        });
        // ONLY sync 'first' if it is an explicit file and NOT an auto video continuation
        if (!keepFirstOnContinuation && slotState.first?.file && !slotState.first?.isContinuation && !/^frame-\d+\.png$/i.test(slotState.first.file)) {
            rows.push({ file: slotState.first.file, role: 'first', enabled: true });
        }
        if (slotState.last?.file && !/^frame-\d+\.png$/i.test(slotState.last.file)) {
            rows.push({ file: slotState.last.file, role: 'last', enabled: true });
        }
        const nextVal = JSON.stringify(rows);
        if (w.value === nextVal) return;
        w.value = nextVal;
        m.graph?.change();
        syncingToNode = true;
        try {
            window.dispatchEvent(new CustomEvent('freevideo-media', { detail: m.id }));
        } finally {
            syncingToNode = false;
        }
    }

    function makeSlot(role, titleText, iconSvg) {
        const slot = el('div', `fv-slot fv-slot-${role}`);
        slot.dataset.role = role;

        // Header matching Screenshot 10: title + info + close button
        const header = el('div', 'fv-slot-header');
        const title = el('span', 'fv-slot-title', titleText);
        const slotActions = el('div', 'fv-slot-actions');
        const infoBtn = el('button', 'fv-slot-info');
        infoBtn.type = 'button';
        infoBtn.title = t('Video details (prompt, LoRAs, settings)', '视频详情（提示词、LoRA、参数）');
        infoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
        infoBtn.hidden = true;
        const clearBtn = el('button', 'fv-slot-clear', '×');
        clearBtn.type = 'button';
        clearBtn.title = t('Clear', '清除');
        clearBtn.hidden = true;
        slotActions.append(infoBtn, clearBtn);
        header.append(title, slotActions);

        // Dropzone
        const dropzone = el('div', 'fv-slot-dropzone');
        const fileInput = el('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*,video/*';
        fileInput.hidden = true;

        const emptyArea = el('div', 'fv-slot-empty');
        const iconSpan = el('span', 'fv-slot-icon');
        iconSpan.innerHTML = iconSvg;
        const labelSpan = el('span', 'fv-slot-label', t('Choose file', '选择文件'));
        emptyArea.append(iconSpan, labelSpan);

        const previewArea = el('div', 'fv-slot-preview');
        previewArea.hidden = true;
        const thumb = el('img', 'fv-slot-thumb');
        const videoThumb = el('video', 'fv-slot-thumb fv-slot-video');
        videoThumb.muted = true;
        videoThumb.playsInline = true;
        videoThumb.autoplay = false;
        videoThumb.hidden = true;
        const filenameBadge = el('div', 'fv-slot-filename');
        previewArea.append(thumb, videoThumb, filenameBadge);

        dropzone.append(fileInput, emptyArea, previewArea);
        slot.append(header, dropzone);

        function updateUI() {
            const data = slotState[role];
            if (data && (data.url || data.file || data.blob || data.thumbnail || data.isContinuation)) {
                slot.classList.add('fv-slot-filled');
                emptyArea.hidden = true;
                previewArea.hidden = false;
                clearBtn.hidden = false;

                const isVideo = url => {
                    if (!url || typeof url !== 'string') return false;
                    if (url.startsWith('blob:') || url.startsWith('data:image/')) return false;
                    if (/\.(mp4|webm|mov|m4v|mkv|avi)(\?|$)/i.test(url)) return true;
                    if (url.includes('/view?')) {
                        const m = url.match(/[?&]filename=([^&]+)/i);
                        if (m) {
                            return /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(decodeURIComponent(m[1]));
                        }
                    }
                    return false;
                };

                const applyVideoThumb = () => {
                    thumb.hidden = true;
                    videoThumb.src = data.url;
                    videoThumb.hidden = false;
                    const targetTime = Number.isFinite(data.time) ? data.time : 0;
                    videoThumb._targetTime = targetTime;
                    const seekToTime = () => {
                        if (videoThumb.readyState >= 1 && Math.abs(videoThumb.currentTime - (videoThumb._targetTime || 0)) > 0.05) {
                            try { videoThumb.currentTime = videoThumb._targetTime || 0; } catch {}
                        }
                    };
                    videoThumb.onloadedmetadata = seekToTime;
                    videoThumb.onloadeddata = seekToTime;
                    videoThumb.oncanplay = seekToTime;
                    seekToTime();
                };

                thumb.onerror = () => {
                    console.warn('[FreeVideo] Slot thumb image load error:', thumb.src);
                    if (data.url && isVideo(data.url)) {
                        applyVideoThumb();
                    }
                };

                if (data.thumbnail) {
                    thumb.src = data.thumbnail;
                    thumb.hidden = false;
                    videoThumb.hidden = true;
                } else if (data.blob) {
                    if (!data.blobUrl) data.blobUrl = URL.createObjectURL(data.blob);
                    thumb.src = data.blobUrl;
                    thumb.hidden = false;
                    videoThumb.hidden = true;
                } else if (data.url) {
                    if (isVideo(data.url)) {
                        applyVideoThumb();
                    } else {
                        thumb.src = data.url;
                        thumb.hidden = false;
                        videoThumb.hidden = true;
                    }
                }

                let fname = data.name || (data.file ? data.file.split('/').pop() : '');
                if (data.isContinuation) {
                    fname = t('Video continuation', 'Инерция видео');
                    filenameBadge.classList.add('fv-slot-badge-continuation');
                } else {
                    filenameBadge.classList.remove('fv-slot-badge-continuation');
                }
                filenameBadge.textContent = fname;
                filenameBadge.hidden = !fname;

                const tooltip = data.isContinuation
                    ? t('Video continuation (motion inertia & latent context)', 'Продолжение видео (инерция движения и контекст латентов)')
                    : (data.isAuto
                        ? (role === 'first' ? t('Frame from preceding video', 'Кадр из видео слева') : t('Frame from following video', 'Кадр из видео справа'))
                        : (data.name || t('Custom file', 'Пользовательский файл')));
                slot.title = tooltip;
                thumb.title = tooltip;
                videoThumb.title = tooltip;

                if (data.sourceId || data.clip) {
                    infoBtn.hidden = false;
                    infoBtn.onclick = (e) => {
                        e.stopPropagation();
                        actions.openMediaInfo?.({ id: data.sourceId, clip: data.clip });
                    };
                } else {
                    infoBtn.hidden = true;
                }
            } else {
                slot.classList.remove('fv-slot-filled');
                emptyArea.hidden = false;
                previewArea.hidden = true;
                clearBtn.hidden = true;
                infoBtn.hidden = true;
                thumb.src = '';
                thumb.hidden = false;
                videoThumb.removeAttribute('src');
                videoThumb.hidden = true;
                filenameBadge.textContent = '';
                filenameBadge.classList.remove('fv-slot-badge-continuation');
                slot.title = '';
            }
        }

        // File upload / selection
        dropzone.onclick = () => {
            fileInput.click();
        };

        fileInput.onchange = async () => {
            if (fileInput.files && fileInput.files[0]) {
                const file = fileInput.files[0];
                fileInput.value = '';
                manualCleared[role] = false;
                slotState[role] = {
                    file: null,
                    blob: file,
                    url: URL.createObjectURL(file),
                    name: file.name,
                    isAuto: false,
                    isManual: true
                };
                updateUI();
                actions.onSlotsChanged?.();
                uploadMedia(api, file).then(up => {
                    const uploaded = up.file || up.name;
                    if (slotState[role] && slotState[role].name === file.name) {
                        slotState[role].file = uploaded;
                        syncToGraphNode();
                    }
                }).catch(err => {
                    console.warn(`[FreeVideo] Slot upload error for ${role}:`, err);
                });
            }
        };

        // Drag & drop
        dropzone.ondragover = e => {
            e.preventDefault();
            e.stopPropagation();
            slot.classList.add('fv-slot-dragover');
        };

        dropzone.ondragleave = e => {
            e.preventDefault();
            e.stopPropagation();
            slot.classList.remove('fv-slot-dragover');
        };

        dropzone.ondrop = async e => {
            e.preventDefault();
            e.stopPropagation();
            slot.classList.remove('fv-slot-dragover');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                const file = e.dataTransfer.files[0];
                manualCleared[role] = false;
                slotState[role] = {
                    file: null,
                    blob: file,
                    url: URL.createObjectURL(file),
                    name: file.name,
                    isAuto: false,
                    isManual: true
                };
                updateUI();
                actions.onSlotsChanged?.();
                uploadMedia(api, file).then(up => {
                    const uploaded = up.file || up.name;
                    if (slotState[role] && slotState[role].name === file.name) {
                        slotState[role].file = uploaded;
                        syncToGraphNode();
                    }
                }).catch(err => {
                    console.warn(`[FreeVideo] Slot upload error for ${role}:`, err);
                });
            }
        };

        clearBtn.onclick = e => {
            e.stopPropagation();
            manualCleared[role] = true;
            slotState[role] = null;
            updateUI();
            actions.onSlotsChanged?.();
            syncToGraphNode();
        };

        grid.append(slot);
        return { slot, updateUI };
    }

    const firstSlot = makeSlot('first', t('Start', '首帧'), START_FRAME_ICON);
    const lastSlot = makeSlot('last', t('End', '尾帧'), END_FRAME_ICON);

    function populateFromGraphIfEmpty(role) {
        if (slotState[role] || manualCleared[role]) return;
        const m = getMediaNode();
        let rows = [];
        if (m) {
            const w = m.widgets?.find(w => w.name === 'assets');
            try {
                rows = JSON.parse(w?.value || '[]');
                if (!Array.isArray(rows)) rows = [];
            } catch {}
        }
        if (!rows.length) {
            const refRows = panel?.references?.rows?.() || (actions.references ? actions.references.source?.rows?.() : null);
            if (Array.isArray(refRows)) rows = refRows;
        }
        const item = rows.find(r => r && r.enabled !== false && r.role === role);
        if (item && item.file && !/^frame-\d+\.png$/i.test(item.file)) {
            slotState[role] = {
                file: item.file,
                url: viewURL(item.file),
                blob: null,
                name: item.file.split('/').pop(),
                isAuto: false,
                isManual: true
            };
        }
    }

    async function syncAutoBridge() {
        const sel = state.selection;
        const selId = sel ? JSON.stringify(sel) : null;
        if (selId !== currentSelectionId) {
            currentSelectionId = selId;
            manualCleared.first = false;
            manualCleared.last = false;
        }

        const surrounding = actions.getSurroundingMedia ? actions.getSurroundingMedia() : null;
        if (!surrounding) {
            if (slotState.first?.isAuto) slotState.first = null;
            if (slotState.last?.isAuto) slotState.last = null;

            populateFromGraphIfEmpty('first');
            populateFromGraphIfEmpty('last');

            firstSlot.updateUI();
            lastSlot.updateUI();
            return;
        }

        const { leftClip, rightClip, leftUrl, rightUrl, leftTime, rightTime } = surrounding;
        const isTrueGap = sel?.kind === 'gap' && Boolean(leftClip && rightClip);
        const canNativeContinue = Boolean(leftClip && leftClip.source && leftClip.extend && (!leftClip.speed || leftClip.speed === 1));
        const isContinue = Boolean(canNativeContinue && !isTrueGap);

        // Auto first slot from left clip
        if (leftClip && !manualCleared.first && (!slotState.first || slotState.first.isAuto)) {
            if (isContinue) {
                // Continuation mode: Native video continuation with motion inertia!
                // Do NOT extract or upload a static PNG file, which ruins latent motion continuation!
                const sourceMeta = actions.getSourceMeta ? actions.getSourceMeta(leftClip.source) : null;
                slotState.first = {
                    file: null, // Critical: no static image file passed to FreeVideoMedia
                    blob: null,
                    url: leftUrl || sourceMeta?.video || null,
                    thumbnail: sourceMeta?.thumbnail || null,
                    name: t('Video continuation', 'Инерция видео'),
                    isAuto: true,
                    isContinuation: true,
                    time: leftTime,
                    sourceId: leftClip?.source?.kind === 'work' ? leftClip.source.id : null,
                    clip: leftClip
                };
                firstSlot.updateUI();
            } else if (isTrueGap) {
                // Gap transition mode: Transition between leftClip and rightClip across a gap
                const safeTime = Math.max(0, Math.min(leftTime, (leftClip.length || leftClip.frames || 240) / 24 - 0.15));
                const slotTitle = t(`End of clip (${Math.max(1, Math.round(leftTime))}s)`, `片段结尾 (${Math.max(1, Math.round(leftTime))}s)`);
                if (slotState.first?.isAuto && slotState.first.clip?.id === leftClip.id && Math.abs((slotState.first.time ?? -1) - safeTime) < 0.1) {
                    // Already accurate
                } else {
                    try {
                        const frameBlob = await captureVideoFrame(leftUrl, safeTime);
                        const blobUrl = URL.createObjectURL(frameBlob);
                        slotState.first = {
                            blob: frameBlob,
                            blobUrl: blobUrl,
                            url: blobUrl,
                            name: slotTitle,
                            isAuto: true,
                            isContinuation: false,
                            time: safeTime,
                            sourceId: leftClip?.source?.kind === 'work' ? leftClip.source.id : null,
                            clip: leftClip
                        };
                        firstSlot.updateUI();
                        uploadMedia(api, frameBlob).then(up => {
                            if (slotState.first && slotState.first.isAuto && slotState.first.clip?.id === leftClip.id) {
                                slotState.first.file = up.file || up.name;
                            }
                        }).catch(() => {});
                    } catch (err) {
                        console.warn('[FreeVideo] Could not capture left bridge frame:', err);
                        if (!slotState.first || slotState.first.isAuto) {
                            slotState.first = {
                                file: null,
                                url: leftUrl,
                                blob: null,
                                name: slotTitle,
                                isAuto: true,
                                isContinuation: false,
                                time: safeTime,
                                sourceId: leftClip?.source?.kind === 'work' ? leftClip.source.id : null,
                                clip: leftClip
                            };
                            firstSlot.updateUI();
                        }
                    }
                }
            } else if (slotState.first?.isAuto) {
                slotState.first = null;
            }
        } else if (!leftClip && slotState.first?.isAuto) {
            slotState.first = null;
        }

        if (!leftClip && !slotState.first && !manualCleared.first) {
            populateFromGraphIfEmpty('first');
        }

        // Auto last slot: ONLY populated in true gap transition mode or if manually set
        if (slotState.last?.isManual) {
            // User manually uploaded or specified a last frame: keep it
        } else if (isTrueGap && rightClip && rightUrl && !manualCleared.last && (!slotState.last || slotState.last.isAuto)) {
            try {
                const safeTime = Math.max(0, Math.min(rightTime, (rightClip.length || rightClip.frames || 240) / 24 - 0.15));
                const frameBlob = await captureVideoFrame(rightUrl, safeTime);
                const blobUrl = URL.createObjectURL(frameBlob);
                slotState.last = {
                    blob: frameBlob,
                    blobUrl: blobUrl,
                    url: blobUrl,
                    name: t(`Start of clip (${Math.max(0, Math.round(rightTime))}s)`, `片段开头 (${Math.max(0, Math.round(rightTime))}s)`),
                    isAuto: true,
                    time: safeTime,
                    sourceId: rightClip?.source?.kind === 'work' ? rightClip.source.id : null,
                    clip: rightClip
                };
                lastSlot.updateUI();
                uploadMedia(api, frameBlob).then(up => {
                    if (slotState.last && slotState.last.isAuto && slotState.last.clip?.id === rightClip.id) {
                        slotState.last.file = up.file || up.name;
                    }
                }).catch(() => {});
            } catch (err) {
                console.warn('[FreeVideo] Could not capture right bridge frame:', err);
                if (!slotState.last || slotState.last.isAuto) {
                    slotState.last = {
                        file: null,
                        url: rightUrl,
                        blob: null,
                        name: t(`Next clip (${Math.max(0, Math.round(rightTime))}s)`, `下一片段 (${Math.max(0, Math.round(rightTime))}s)`),
                        isAuto: true,
                        time: rightTime,
                        sourceId: rightClip?.source?.kind === 'work' ? rightClip.source.id : null,
                        clip: rightClip
                    };
                    lastSlot.updateUI();
                }
            }
        } else if (!isTrueGap && slotState.last?.isAuto) {
            // Not a gap transition: clear auto last slot!
            slotState.last = null;
            lastSlot.updateUI();
        } else if (!rightClip && slotState.last?.isAuto) {
            slotState.last = null;
        }

        if (!rightClip && !slotState.last && !manualCleared.last) {
            populateFromGraphIfEmpty('last');
        }

        firstSlot.updateUI();
        lastSlot.updateUI();
    }

    async function ensureUploaded() {
        const result = { first: null, last: null };
        for (const role of ['first', 'last']) {
            const data = slotState[role];
            if (!data || data.isContinuation) continue;
            const allowAutoFrame = Boolean(data.isAuto && !data.isContinuation);
            if (data.file) {
                if (allowAutoFrame || !/^frame-\d+\.png$/i.test(data.file)) {
                    result[role] = data.file;
                }
                continue;
            }
            if (data.blob) {
                try {
                    const up = await uploadMedia(api, data.blob);
                    data.file = up.file || up.name;
                    if (allowAutoFrame || !/^frame-\d+\.png$/i.test(data.file)) {
                        result[role] = data.file;
                    }
                } catch (e) {
                    console.error(`[FreeVideo] Failed to upload ${role} slot image:`, e);
                }
            }
        }
        syncToGraphNode();
        return result;
    }

    function getActiveMedia() {
        const out = {};
        if (slotState.first && !slotState.first.isContinuation) out.first = slotState.first.file || slotState.first.name;
        if (slotState.last) out.last = slotState.last.file || slotState.last.name;
        return Object.keys(out).length ? out : null;
    }

    function onMediaChanged() {
        if (syncingToNode) return;
        const m = getMediaNode();
        if (!m) return;
        let rows = [];
        try {
            rows = JSON.parse(m.widgets?.find(w => w.name === 'assets')?.value || '[]');
            if (!Array.isArray(rows)) rows = [];
        } catch {
            rows = [];
        }
        let changed = false;
        for (const role of ['first', 'last']) {
            if (slotState[role]?.isAuto) continue;
            const item = rows.find(r => r && r.enabled !== false && r.role === role && r.file && !/^frame-\d+\.png$/i.test(r.file));
            if (item) {
                if (slotState[role]?.file !== item.file) {
                    manualCleared[role] = false;
                    slotState[role] = {
                        file: item.file,
                        url: viewURL(item.file),
                        blob: null,
                        name: item.file.split('/').pop(),
                        isAuto: false,
                        isManual: true
                    };
                    changed = true;
                }
            } else if (slotState[role]?.isManual && slotState[role]?.file) {
                slotState[role] = null;
                changed = true;
            }
        }
        if (changed) {
            firstSlot.updateUI();
            lastSlot.updateUI();
            actions.onSlotsChanged?.();
        }
    }
    window.addEventListener('freevideo-media', onMediaChanged);

    // Do NOT call syncToGraphNode() on initial mount — wait for project restore or user edits
    syncAutoBridge();

    function reset() {
        slotState.first = null;
        slotState.last = null;
        manualCleared.first = false;
        manualCleared.last = false;
        currentSelectionId = null;
        firstSlot.updateUI();
        lastSlot.updateUI();
    }

    function dispose() {
        window.removeEventListener('freevideo-media', onMediaChanged);
    }

    return {
        element: container,
        sync: syncAutoBridge,
        reset,
        dispose,
        ensureUploaded,
        getActiveMedia,
        isContinuationActive: () => Boolean(slotState.first?.isContinuation),
        isManualCleared: (role) => Boolean(manualCleared[role]),
        getContinuationClip: () => (slotState.first?.isContinuation ? (slotState.first.clip || null) : null),
        slotState
    };
}
