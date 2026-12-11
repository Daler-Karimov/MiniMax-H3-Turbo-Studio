// Generation settings inspector block for Edit mode matching Create mode (Screenshot 10)
import * as model from './editor_model.js?v=20261210-v72';
import { canvasDimensions } from './studio_size.js';
import { createSamplingEffort, SAMPLING_EFFORTS, passSwitch, stepCacheOf, upscaleOf } from './sampling_effort.js?v=20261207-v46';
import { icon } from './result_actions.js';
import { animateDetails } from './motion.js';
import { loraPanel, pendingLoras, CREATED_BY_PANEL } from './studio.js?v=20261210-v72';
import { detectTaskMode } from './lora_advisor.js?v=20261210-v64';
import { api as comfyApi } from '../../scripts/api.js';
import { openCastLibrary } from './cast_source.js?v=20261209-v55';
import { cardPictures, cardReferenceCount, castInRows, mentionState, syncCharacter, withCharacter, withoutCharacter } from './cast_mention.js?v=20261209-v55';
import { uploadMedia } from './media_upload.js';
import { pictureSession } from './editor_picture_session.js?v=20261210-v72';
import {
    COLOR_DEFAULTS, AUTO_TWO_PASS_COLOR, COLOR_SLIDERS, normalizeColor, hasColorAdjust,
    isAutoTwoPassColor, colorsEqual, clipColor, colorToPictureFields, defaultTwoPassColor,
    isTwoPassVideoMeta, formatSliderValue
} from './editor_color.js?v=20261210-v72';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

export function createEditorGenCard({ state, t, actions, node = null, api = null, slots = null }) {
    const container = el('div', 'fv-ed-gen-card');
    const cleanups = [];

    // Helper functions for ComfyUI node widget/property synchronization
    function getNodeWidget(name) {
        if (!node || typeof node !== 'object') return null;
        return node.widgets?.find(w => w.name === name) || null;
    }

    function setNodeWidget(name, val) {
        if (!node || typeof node !== 'object') return;
        const w = getNodeWidget(name);
        if (w && !node.inputs?.some(i => i.name === name && i.link != null)) {
            w.value = val;
            w.callback?.(val);
            node.graph?.change();
            node.setDirtyCanvas?.(true, true);
        }
    }

    function setNodeProperty(key, val) {
        if (!node || typeof node !== 'object') return;
        node.properties = node.properties || {};
        node.properties[key] = val;
        node.graph?.change();
        node.setDirtyCanvas?.(true, true);
    }

    function deleteNodeProperty(key) {
        if (!node?.properties) return;
        delete node.properties[key];
        node.graph?.change();
        node.setDirtyCanvas?.(true, true);
    }

    // Two-way sync with ComfyUI node widgets so settings match Create view
    function syncFromNode(force = false) {
        if (!node || typeof node !== 'object') return;
        const nodeW = getNodeWidget('width')?.value;
        const nodeH = getNodeWidget('height')?.value;
        const nodeSeed = getNodeWidget('seed')?.value;
        const nodeMode = getNodeWidget('control_after_generate')?.value;
        const nodeBase = getNodeWidget('base_steps')?.value;
        const nodeRefine = getNodeWidget('refine_steps')?.value;
        const nodeTwoPass = getNodeWidget('two_pass')?.value;
        const nodePreview = getNodeWidget('preview')?.value;
        const nodeStepCache = getNodeWidget('step_cache')?.value;
        const nodeUpscale = getNodeWidget('upscale_factor')?.value;
        const nodeSingle = node.properties?.freevideo_single;
        const nodeBlock = node.properties?.freevideo_block_seconds;

        const currentRec = state.record;
        if (!currentRec) return;
        const currentSettings = currentRec.settings || {};
        let needsUpdate = false;
        let targetW = currentRec.width || 768;
        let targetH = currentRec.height || 1344;
        if (nodeW && nodeH && (!currentRec.width || !currentRec.height || force)) {
            if (targetW !== nodeW || targetH !== nodeH) {
                targetW = nodeW;
                targetH = nodeH;
                needsUpdate = true;
            }
        }
        const updatedSettings = { ...currentSettings };
        if (nodeSeed != null && (force || currentSettings.seed == null || currentSettings.seed !== nodeSeed)) {
            if (updatedSettings.seed !== nodeSeed) {
                updatedSettings.seed = nodeSeed;
                needsUpdate = true;
            }
        }
        if (nodeMode && (force || currentSettings.control_after_generate == null || currentSettings.control_after_generate !== nodeMode)) {
            if (updatedSettings.control_after_generate !== nodeMode) {
                updatedSettings.control_after_generate = nodeMode;
                needsUpdate = true;
            }
        }
        if (nodeBase != null && (force || currentSettings.base_steps == null || currentSettings.base_steps !== nodeBase)) {
            if (updatedSettings.base_steps !== nodeBase) {
                updatedSettings.base_steps = nodeBase;
                needsUpdate = true;
            }
        }
        if (nodeRefine != null && (force || currentSettings.refine_steps == null || currentSettings.refine_steps !== nodeRefine)) {
            if (updatedSettings.refine_steps !== nodeRefine) {
                updatedSettings.refine_steps = nodeRefine;
                needsUpdate = true;
            }
        }
        if (nodeTwoPass != null && (force || currentSettings.two_pass == null || currentSettings.two_pass !== nodeTwoPass)) {
            if (updatedSettings.two_pass !== nodeTwoPass) {
                updatedSettings.two_pass = nodeTwoPass;
                needsUpdate = true;
            }
        }
        if (nodePreview != null && (force || currentSettings.preview == null || currentSettings.preview !== nodePreview)) {
            if (updatedSettings.preview !== nodePreview) {
                updatedSettings.preview = nodePreview;
                needsUpdate = true;
            }
        }
        if (updatedSettings.two_pass === false && updatedSettings.preview) {
            updatedSettings.preview = false;
            needsUpdate = true;
        }
        if (nodeStepCache !== undefined && (force || currentSettings.step_cache !== nodeStepCache)) {
            if (updatedSettings.step_cache !== nodeStepCache) {
                updatedSettings.step_cache = nodeStepCache;
                needsUpdate = true;
            }
        }
        if (nodeUpscale !== undefined && (force || currentSettings.upscale_factor !== String(nodeUpscale))) {
            if (updatedSettings.upscale_factor !== String(nodeUpscale)) {
                updatedSettings.upscale_factor = String(nodeUpscale);
                needsUpdate = true;
            }
        }
        if (nodeSingle != null && (force || currentSettings.single == null || currentSettings.single !== nodeSingle)) {
            if (updatedSettings.single !== nodeSingle) {
                updatedSettings.single = nodeSingle;
                needsUpdate = true;
            }
        }
        if (nodeBlock != null && (force || currentSettings.block_seconds == null || currentSettings.block_seconds !== nodeBlock)) {
            if (updatedSettings.block_seconds !== nodeBlock) {
                updatedSettings.block_seconds = nodeBlock;
                needsUpdate = true;
            }
        }
        if (needsUpdate) {
            try {
                state.apply(t('Sync node settings', '同步节点设置'), rec => {
                    const withDims = model.setPictureSize(rec, targetW, targetH);
                    return model.setSettings(withDims, updatedSettings);
                });
            } catch (e) {
                console.warn('[FreeVideo] Could not sync node settings:', e);
            }
        }
    }

    if (!state.record?.id && !state.record?.tracks?.[0]?.clips?.length && !state.record?.settings?.adapters) {
        syncFromNode(false);
    }

    // ==========================================
    // Section 1: Frame & duration
    // ==========================================
    const frameSection = el('section', 'fv-section');
    const frameHead = el('div', 'fv-section-head');
    frameHead.append(el('span', 'fv-label', t('Frame & duration', '画幅与时长')));
    frameSection.append(frameHead);

    const shapes = el('div', 'fv-shapes');
    const shapeButtons = new Map();

    const shapeDefs = [
        ['16:9', 'Landscape', 16 / 9, 'Landscape (16:9)'],
        ['9:16', 'Portrait', 9 / 16, 'Portrait (9:16)'],
        ['1:1', 'Square', 1, 'Square (1:1)'],
        ['input', 'Match image', null, 'Match image ratio']
    ];

    for (const [id, label, r, tooltip] of shapeDefs) {
        const btn = el('button', 'fv-shape');
        btn.type = 'button';
        btn.dataset.ratio = id;
        btn.title = tooltip;
        btn.setAttribute('aria-label', tooltip);
        btn.append(el('span', 'fv-shape-icon'), el('span', 'fv-shape-label', label));
        btn.onclick = async () => {
            try {
                if (id === 'input') {
                    await matchInputRatio();
                } else if (id === '9:16') {
                    applyAspect(id, 9 / 16, 768, 1344);
                } else if (id === '16:9') {
                    applyAspect(id, 16 / 9, 1344, 768);
                } else if (id === '1:1') {
                    applyAspect(id, 1, 1024, 1024);
                } else {
                    applyAspect(id, r);
                }
            } catch (err) {
                console.warn('[FreeVideo] Error setting aspect ratio:', err);
            }
        };
        shapeButtons.set(id, btn);
        shapes.append(btn);
    }
    frameSection.append(shapes);

    // Fields: Resolution dropdown + Duration input
    const fields = el('div', 'fv-fields');

    // Resolution dropdown
    const resField = el('label', 'fv-field');
    resField.append(el('span', null, t('Resolution', '清晰度')));
    const resSelectWrap = el('div', 'fv-resolution-select');
    const mpSelect = el('select');
    mpSelect.setAttribute('aria-label', t('Resolution', '清晰度'));
    for (const n of [.5, .75, .98, 1.5, 2]) {
        const opt = el('option', null, n === .98 ? '0.98 MP · Recommended' : `${n.toFixed(2)} MP`);
        opt.value = String(n);
        mpSelect.append(opt);
    }
    mpSelect.value = '0.98';

    const resolutionValue = el('span', 'fv-resolution-value');
    resolutionValue.setAttribute('aria-hidden', 'true');
    function syncResolutionLabel() {
        const val = Number(mpSelect.value);
        resolutionValue.textContent = isNaN(val) ? (mpSelect.value || '0.98 MP') : `${val.toFixed(2)} MP`;
    }
    syncResolutionLabel();

    const chevron = icon('chevron');
    resSelectWrap.append(mpSelect, resolutionValue, chevron);
    resField.append(resSelectWrap);

    mpSelect.onchange = () => {
        syncResolutionLabel();
        applyResolution(Number(mpSelect.value) || 0.98);
    };
    mpSelect.oninput = syncResolutionLabel;

    // Duration input
    const durField = el('label', 'fv-field');
    durField.append(el('span', null, t('Duration · seconds', '时长 · 秒')));
    const secondsInput = el('input');
    secondsInput.type = 'number';
    secondsInput.min = '2';
    secondsInput.max = '60';
    secondsInput.step = '1';
    secondsInput.value = '10';
    secondsInput.setAttribute('aria-label', t('Duration in seconds', '时长（秒）'));
    durField.append(secondsInput);

    secondsInput.onchange = () => {
        const raw = Number(secondsInput.value);
        const sec = Math.max(2, Math.min(60, Math.round(Number.isFinite(raw) && raw > 0 ? raw : 10)));
        secondsInput.value = String(sec);
        applyDuration(sec);
    };

    fields.append(resField, durField);
    frameSection.append(fields);

    // Sub-notes matching Screen 2 / Screenshot 10
    const partsNote = el('div', 'fv-parts-note', 'Longer videos are made in parts automatically, up to 5 parts.');
    frameSection.append(partsNote);

    // Dimension line: 768 × 1344 on left, 10.125 s · 24 fps on right
    const canvasNote = el('div', 'fv-canvas-note');
    const dimSpan = el('span', 'fv-dim-text', '768 × 1344');
    const fpsSpan = el('span', 'fv-fps-text', '10.125 s · 24 fps');
    canvasNote.append(dimSpan, fpsSpan);
    frameSection.append(canvasNote);

    // Expandable line: Available sizes and lengths ... Single run: under 30 s ▾
    const sizesRow = el('div', 'fv-sizes-row');
    const sizesLabel = el('span', 'fv-sizes-label', 'Available sizes and lengths');
    const sizesValue = el('span', 'fv-sizes-value', 'Single run: under 30 s ∨');
    sizesRow.append(sizesLabel, sizesValue);
    frameSection.append(sizesRow);

    // ==========================================
    // Section 2: Quality Card matching Screen 2 / Screenshot 10
    // ==========================================
    const qualityCard = el('div', 'fv-sampling-settings fv-sampling-card');

    // Sampling Effort Slider (Native from sampling_effort.js)
    const effort = createSamplingEffort(t, {
        onChange: tier => {
            applyTier(tier);
        },
        onPreview: tier => {}
    });

    qualityCard.append(effort.element);

    // Two-pass row
    const twoPassRow = el('div', 'fv-two-pass fv-pass-row');
    twoPassRow.append(el('span', null, t('Two-pass', '二次采样')));
    const passMode = el('div', 'fv-pass-mode');
    passMode.setAttribute('role', 'radiogroup');
    passMode.setAttribute('aria-label', t('Two-pass sampling', '二次采样'));

    const passOptions = [
        ['off', t('Off', '关闭')],
        ['on', t('On', '开启')],
        ['preview', t('Preview first', '先出预览')]
    ].map(([mode, label]) => {
        const btn = el('button', null, label);
        btn.type = 'button';
        btn.dataset.mode = mode;
        btn.setAttribute('role', 'radio');
        btn.onclick = () => choosePassMode(mode);
        passMode.append(btn);
        return btn;
    });
    twoPassRow.append(passMode);
    qualityCard.append(twoPassRow);

    const contQualityWarn = el('div', 'fv-cont-quality-warn');
    contQualityWarn.hidden = true;
    const contQualityText = el('span', 'fv-cont-quality-text');
    const contQualityBtn = el('button', 'fv-cont-quality-btn');
    contQualityBtn.type = 'button';
    contQualityWarn.append(contQualityText, contQualityBtn);
    qualityCard.append(contQualityWarn);

    function findUpstream(targetNode, socketName) {
        if (!targetNode || typeof targetNode !== 'object') return null;
        const input = targetNode.inputs?.find(i => i.name === socketName);
        const links = targetNode.graph?.links;
        const link = input?.link != null ? (links?.get?.(input.link) ?? links?.[input.link]) : null;
        return link ? targetNode.graph?.getNodeById?.(link.origin_id) : null;
    }

    const graphNodes = (node && typeof node === 'object' && (node.graph?._nodes || node.graph?.nodes))
        || globalThis.app?.graph?._nodes
        || [];
    const mediaNode = findUpstream(node, 'media')
        || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia') : null)
        || null;

    const connectedLora = findUpstream(node, 'loras');
    const loraNode = connectedLora?.properties?.[CREATED_BY_PANEL]
        ? pendingLoras(node, connectedLora)
        : (connectedLora || pendingLoras(node));

    // ==========================================
    // Section 3: Media Accordion
    // ==========================================
    const mediaSection = el('details', 'fv-section');
    const mediaSummary = el('summary', 'fv-section-title', t('Media', '素材'));
    const mediaHint = el('span', 'fv-section-hint', t('Reference images, first and last frames', '参考图、首帧、尾帧'));
    mediaSummary.append(mediaHint);
    const mediaExpand = el('div', 'fv-expand');

    if (mediaNode?.freevideoCreateMediaEditor) {
        try {
            const stopMedia = mediaNode.freevideoCreateMediaEditor(mediaExpand);
            if (typeof stopMedia === 'function') cleanups.push(stopMedia);
            const assetsVal = mediaNode.widgets?.find(w => w.name === 'assets')?.value;
            let hasAssets = false;
            try {
                hasAssets = JSON.parse(assetsVal || '[]').some(r => r.enabled !== false);
            } catch {}
            mediaSection.open = false;
        } catch (err) {
            console.warn('[FreeVideo] Error mounting media editor in gen card:', err);
            const mediaNote = el('p', 'fv-legacy', t('Connect a FreeVideo Media panel in node view to upload here.', '在节点视图连接 FreeVideo 素材面板，可在这里上传。'));
            mediaExpand.append(mediaNote);
        }
    } else {
        const mediaNote = el('p', 'fv-legacy', t('Connect a FreeVideo Media panel in node view to upload here.', '在节点视图连接 FreeVideo 素材面板，可在这里上传。'));
        mediaExpand.append(mediaNote);
    }
    mediaSection.append(mediaSummary, mediaExpand);
    cleanups.push(animateDetails(mediaSection));
    mediaSection.addEventListener('toggle', () => {
        mediaHint.hidden = mediaSection.open;
    });

    // ==========================================
    // Section 3.5: Characters Accordion
    // ==========================================
    const charactersSection = el('details', 'fv-section');
    const charactersSummary = el('summary', 'fv-section-title', t('Characters', '角色'));
    const charactersHint = el('span', 'fv-section-hint', t('Reusable characters — click to include', '可复用角色，点击启用'));
    charactersSummary.append(charactersHint);
    const charactersExpand = el('div', 'fv-expand');
    charactersSection.append(charactersSummary, charactersExpand);
    charactersSection.hidden = true;
    cleanups.push(animateDetails(charactersSection));

    let castLibrary = null;
    let castDisposed = false;
    const readMediaAssetRows = () => {
        const w = mediaNode?.widgets?.find(x => x.name === 'assets');
        try {
            const parsed = JSON.parse(w?.value || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    };
    const writeMediaAssetRows = nextRows => {
        const w = mediaNode?.widgets?.find(x => x.name === 'assets');
        if (!w) return false;
        w.value = JSON.stringify(nextRows);
        mediaNode.graph?.change?.();
        window.dispatchEvent(new CustomEvent('freevideo-media', { detail: mediaNode.id }));
        return true;
    };
    const castBlockedReason = reason => ({
        frames: t('Not available while Start or End frame is set. Clear Start/End frame first.', '设置了首尾帧时不能同时使用角色，请先清除首尾帧。'),
        people: t('Up to 3 characters can be included at once.', '最多同时启用 3 个角色。'),
        full: t('Up to 32 references.', '参考素材最多 32 个。'),
        continued: t('Up to 3 reference images total when continuing.', '接续模式最多 3 张参考图。'),
        no_media: t('Connect a FreeVideo Media panel to include characters.', '请先连接 FreeVideo 素材面板。'),
        no_images: t('Add at least one image to this character first.', '请先为该角色上传至少一张图片。'),
    }[reason] || '');
    const hasActiveKeyframeSlot = () => {
        const first = slots?.slotState?.first;
        const last = slots?.slotState?.last;
        const hasFirst = Boolean(first && !first.isContinuation && (first.file || first.url || first.blobUrl));
        const hasLast = Boolean(last && (last.file || last.url || last.blobUrl));
        return hasFirst || hasLast;
    };
    const removeEditCharacter = cardId => {
        const rows = readMediaAssetRows();
        const next = withoutCharacter(rows, cardId);
        if (next.length !== rows.length) writeMediaAssetRows(next);
    };
    const syncEditCharacter = card => {
        if (!card?.id) return;
        const rows = readMediaAssetRows();
        if (!rows.some(r => r?.cast?.id === card.id)) return;
        const next = syncCharacter(rows, card);
        if (JSON.stringify(next) !== JSON.stringify(rows)) writeMediaAssetRows(next);
    };
    const toggleEditCharacter = async row => {
        if (!castLibrary) return { ok: false };
        if (!mediaNode?.widgets?.some(x => x.name === 'assets')) {
            return { ok: false, message: castBlockedReason('no_media') };
        }
        const rows = readMediaAssetRows();
        if (castInRows(rows).some(entry => entry.id === row.id)) {
            removeEditCharacter(row.id);
            return { ok: true, active: false };
        }
        const continued = isContinuationMode();
        if (!continued && hasActiveKeyframeSlot()) {
            return { ok: false, message: castBlockedReason('frames') };
        }
        const preCheck = mentionState(rows, row, Math.max(1, cardReferenceCount(row)), { continued });
        if (!preCheck.ok) return { ok: false, message: castBlockedReason(preCheck.reason) };
        const card = await castLibrary.get(row.id);
        if (castDisposed) return { ok: false };
        const pics = cardPictures(card);
        if (!pics.length) return { ok: false, message: castBlockedReason('no_images') };
        const latestRows = readMediaAssetRows();
        const stillContinued = isContinuationMode();
        if (!stillContinued && hasActiveKeyframeSlot()) {
            return { ok: false, message: castBlockedReason('frames') };
        }
        const postCheck = mentionState(latestRows, card, cardReferenceCount(card), { continued: stillContinued });
        if (!postCheck.ok) return { ok: false, message: castBlockedReason(postCheck.reason) };
        writeMediaAssetRows(withCharacter(latestRows, card, '', { explicit: true }));
        return { ok: true, active: true };
    };
    const paintCharactersHint = () => {
        const rows = castLibrary?.list?.() || [];
        if (charactersSection.open) {
            charactersHint.hidden = true;
            return;
        }
        charactersHint.hidden = false;
        const activePeople = castInRows(readMediaAssetRows());
        if (activePeople.length) {
            const activeNames = activePeople.map(p => p.name).filter(Boolean).join(', ');
            charactersHint.textContent = t(`${activePeople.length} active · ${activeNames}`, `已启用 ${activePeople.length} · ${activeNames}`);
        } else if (!rows.length) {
            charactersHint.textContent = t('Reusable characters — click to include', '可复用角色，点击启用');
        } else {
            const names = rows.slice(0, 3).map(r => r.name).filter(Boolean).join(', ');
            const count = rows.length === 1 ? t('1 character', '1 个角色') : t(`${rows.length} characters`, `${rows.length} 个角色`);
            charactersHint.textContent = names ? `${count} · ${names}${rows.length > 3 ? '…' : ''}` : count;
        }
    };
    const onCastMediaSync = event => {
        if (castDisposed) return;
        if (mediaNode && event?.detail != null && String(event.detail) !== String(mediaNode.id)) return;
        castLibrary?.syncActive?.();
        paintCharactersHint();
    };
    window.addEventListener('freevideo-media', onCastMediaSync);
    cleanups.push(() => window.removeEventListener('freevideo-media', onCastMediaSync));
    charactersSection.addEventListener('toggle', paintCharactersHint);
    const castApi = api || comfyApi;
    const castViewURL = file => {
        if (!file) return '';
        if (/^(?:https?:|blob:|data:|\/)/i.test(file)) return file;
        const split = file.lastIndexOf('/');
        return castApi.apiURL('/view?' + new URLSearchParams({
            filename: split < 0 ? file : file.slice(split + 1),
            subfolder: split < 0 ? '' : file.slice(0, split),
            type: 'input',
        }));
    };
    openCastLibrary({
        api: castApi,
        text: t,
        viewURL: castViewURL,
        uploadOne: file => uploadMedia(castApi, file),
        layout: 'panel',
        activeIds: () => castInRows(readMediaAssetRows()).map(entry => entry.id),
        onToggle: toggleEditCharacter,
        onDeleted: removeEditCharacter,
        onUpdated: syncEditCharacter,
        onAvailable: on => {
            if (castDisposed) return;
            charactersSection.hidden = !on;
            paintCharactersHint();
        },
        onChange: () => {
            if (!castDisposed) paintCharactersHint();
        },
    }).then(library => {
        if (castDisposed) {
            library?.destroy?.();
            return;
        }
        castLibrary = library;
        if (library?.element) charactersExpand.replaceChildren(library.element);
        paintCharactersHint();
    }).catch(err => {
        console.warn('[FreeVideo] Error mounting characters library in gen card:', err);
    });
    cleanups.push(() => {
        castDisposed = true;
        castLibrary?.destroy?.();
        castLibrary = null;
    });

    // ==========================================
    // Section 4: LoRA Accordion
    // ==========================================
    const loraSection = el('details', 'fv-section');
    const loraSummary = el('summary', 'fv-section-title', t('LoRA', 'LoRA'));
    const loraStatusPill = el('span', 'fv-lora-summary-pill');
    loraStatusPill.hidden = true;
    loraSummary.append(loraStatusPill);
    const loraExpand = el('div', 'fv-expand');
    let loraController = null;

    const currentEditTaskMode = () => {
        const continued = isContinuationMode();
        const first = slots?.slotState?.first;
        const last = slots?.slotState?.last;
        const hasFirst = Boolean(first && !first.isContinuation && (first.file || first.url || first.blobUrl));
        const hasLast = Boolean(last && (last.file || last.url || last.blobUrl));
        const rows = readMediaAssetRows().filter(r => r && r.enabled !== false);
        return detectTaskMode({
            continued,
            hasFirst,
            hasLast,
            hasReferences: rows.some(r => r.role === 'reference'),
            hasCharacters: rows.some(r => r.role === 'reference' && r.cast?.id),
        });
    };
    const updateEditLoraPill = analysis => {
        if (!analysis || !analysis.activeCount) {
            loraStatusPill.hidden = true;
            return;
        }
        loraStatusPill.hidden = false;
        loraStatusPill.dataset.status = analysis.status;
        const dot = el('span', 'fv-lora-dot');
        dot.setAttribute('aria-hidden', 'true');
        const countText = analysis.status === 'ok' ? String(analysis.activeCount) : String(analysis.warnings.length);
        loraStatusPill.replaceChildren(dot, el('span', null, countText));
        loraStatusPill.title = analysis.summary || '';
    };

    if (loraNode && loraNode.widgets?.some(w => w.name === 'adapters')) {
        const loraWidget = loraNode.widgets.find(w => w.name === 'adapters');
        try {
            const stopLora = loraPanel(loraNode, loraExpand, {
                promptNode: (node && typeof node === 'object') ? node : null,
                getTaskMode: currentEditTaskMode,
                onAnalysis: updateEditLoraPill,
            });
            loraController = stopLora;
            if (stopLora) cleanups.push(stopLora);
            if (actions && typeof actions === 'object') {
                const checkFn = async (overrideMode = null) => {
                    if (!loraController?.analyzeNow) return null;
                    return await loraController.analyzeNow({ civitai: true, timeoutMs: 1800, taskMode: overrideMode });
                };
                actions.checkLorasBeforeGenerate = checkFn;
                cleanups.push(() => { if (actions.checkLorasBeforeGenerate === checkFn) delete actions.checkLorasBeforeGenerate; });
            }
            loraSection.addEventListener('toggle', () => {
                if (loraSection.open) stopLora?.refresh?.();
            });
            let hasLoras = false;
            try {
                hasLoras = JSON.parse(loraNode.widgets.find(w => w.name === 'adapters')?.value || '[]').length > 0;
            } catch {}
            // Keep LoRA section open so user always sees their adapters and Add button
            loraSection.open = hasLoras;

            const updateOpenState = () => {
                let count = 0;
                try {
                    count = JSON.parse(loraNode.widgets.find(w => w.name === 'adapters')?.value || '[]').length;
                } catch {}
                hasLoras = count > 0;
                const interacting = loraExpand.contains(document.activeElement) || loraExpand.matches(':hover');
                if (count > 0 && !loraSection.open) {
                    loraSection.open = true;
                } else if (count === 0 && loraSection.open && !interacting) {
                    loraSection.open = false;
                }
            };
            window.addEventListener('freevideo-loras', updateOpenState);
            cleanups.push(() => window.removeEventListener('freevideo-loras', updateOpenState));
        } catch (err) {
            console.warn('[FreeVideo] Error mounting LoRA panel in gen card:', err);
            const loraNote = el('p', 'fv-lora-note', t('Connect a LoRA loader in node view to configure here.', '在节点视图连接 LoRA 加载器可在此配置。'));
            loraExpand.append(loraNote);
        }
    } else {
        const loraNote = el('p', 'fv-lora-note', t('Connect a LoRA loader in node view to configure here.', '在节点视图连接 LoRA 加载器可在此配置。'));
        loraExpand.append(loraNote);
    }
    loraSection.append(loraSummary, loraExpand);
    cleanups.push(animateDetails(loraSection));

    // ==========================================
    // Section 5: Advanced Accordion (Matching Create Mode & Screenshot)
    // ==========================================
    const advancedSection = el('details', 'fv-section');
    const advancedSummary = el('summary', 'fv-section-title', t('Advanced', '高级选项'));
    const advancedExpand = el('div', 'fv-expand');

    // Width & Height inputs
    const dimFields = el('div', 'fv-fields');
    const widthField = el('label', 'fv-field');
    widthField.append(el('span', null, t('Width', '宽度')));
    const widthInput = el('input');
    widthInput.type = 'number';
    widthInput.min = '256';
    widthInput.max = '4096';
    widthInput.step = '32';
    widthInput.value = String(state.record?.width || 768);
    widthInput.setAttribute('aria-label', t('Width', '宽度'));
    widthField.append(widthInput);

    const heightField = el('label', 'fv-field');
    heightField.append(el('span', null, t('Height', '高度')));
    const heightInput = el('input');
    heightInput.type = 'number';
    heightInput.min = '256';
    heightInput.max = '4096';
    heightInput.step = '32';
    heightInput.value = String(state.record?.height || 1344);
    heightInput.setAttribute('aria-label', t('Height', '高度'));
    heightField.append(heightInput);
    dimFields.append(widthField, heightField);

    widthInput.onchange = () => {
        const val = Math.max(256, Math.min(4096, Math.round((Number(widthInput.value) || 768) / 32) * 32));
        widthInput.value = String(val);
        setNodeWidget('width', val);
        state.apply(t('Width', '宽度'), rec => model.setPictureSize(rec, val, rec.height || 1344));
        updateUI();
    };

    heightInput.onchange = () => {
        const val = Math.max(256, Math.min(4096, Math.round((Number(heightInput.value) || 1344) / 32) * 32));
        heightInput.value = String(val);
        setNodeWidget('height', val);
        state.apply(t('Height', '高度'), rec => model.setPictureSize(rec, rec.width || 768, val));
        updateUI();
    };

    // Length controls: Force a single run & Part length
    const lengthControls = el('div', 'fv-length-controls');
    lengthControls.style.marginTop = '14px';

    const singleInput = el('input');
    singleInput.type = 'checkbox';
    singleInput.dataset.fvLength = 'single';
    singleInput.setAttribute('aria-label', t('Force a single run', '强制单次生成'));
    singleInput.style.minHeight = '0';
    singleInput.style.marginRight = '8px';

    const singleToggle = el('label');
    singleToggle.append(singleInput, document.createTextNode(t('Force a single run', '强制单次生成')));

    const singleExplanation = el('p', 'fv-muted', t('Generate in one run, even beyond 30 seconds.', '超过 30 秒时也一次生成。'));
    singleExplanation.style.margin = '4px 0 12px 0';

    const partLengthField = el('label', 'fv-field');
    partLengthField.append(el('span', null, t('Part length · seconds', '每段时长 · 秒')));
    const partLengthInput = el('input');
    partLengthInput.type = 'number';
    partLengthInput.min = '5';
    partLengthInput.step = '1';
    partLengthInput.setAttribute('aria-label', t('Part length · seconds', '每段时长 · 秒'));
    partLengthField.append(partLengthInput);

    const resetPartLength = el('button', 'fv-quiet', t('Restore default', '恢复默认'));
    resetPartLength.type = 'button';
    resetPartLength.style.fontSize = '12px';
    resetPartLength.style.padding = '4px 0 8px 0';
    resetPartLength.style.cursor = 'pointer';

    singleInput.onchange = () => {
        const checked = singleInput.checked;
        setNodeProperty('freevideo_single', checked);
        state.apply(t('Force single run', '强制单次生成'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            single: checked
        }));
        updateUI();
    };

    partLengthInput.onchange = () => {
        const val = Math.max(5, Math.round(Number(partLengthInput.value) || 15));
        partLengthInput.value = String(val);
        setNodeProperty('freevideo_block_seconds', val);
        state.apply(t('Part length', '每段时长'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            block_seconds: val
        }));
        updateUI();
    };

    resetPartLength.onclick = () => {
        deleteNodeProperty('freevideo_block_seconds');
        state.apply(t('Restore default part length', '恢复默认每段时长'), rec => {
            const next = { ...(rec.settings || {}) };
            delete next.block_seconds;
            return model.setSettings(rec, next);
        });
        updateUI();
    };

    lengthControls.append(singleToggle, singleExplanation, partLengthField, resetPartLength);

    // Sampling fields: First-pass steps & Second-pass steps
    const samplingFields = el('div', 'fv-fields');
    samplingFields.style.marginTop = '14px';

    const baseStepsField = el('label', 'fv-field');
    baseStepsField.append(el('span', null, t('First-pass steps', '一阶段步数')));
    const baseStepsInput = el('input');
    baseStepsInput.type = 'number';
    baseStepsInput.min = '1';
    baseStepsInput.max = '32';
    baseStepsInput.step = '1';
    baseStepsInput.value = String(state.record?.settings?.base_steps || 8);
    baseStepsInput.setAttribute('aria-label', t('First-pass steps', '一阶段步数'));
    baseStepsField.append(baseStepsInput);

    const refineStepsField = el('label', 'fv-field');
    refineStepsField.append(el('span', null, t('Second-pass steps', '二阶段步数')));
    const refineStepsInput = el('input');
    refineStepsInput.type = 'number';
    refineStepsInput.min = '1';
    refineStepsInput.max = '31';
    refineStepsInput.step = '1';
    refineStepsInput.value = String(state.record?.settings?.refine_steps || 3);
    refineStepsInput.setAttribute('aria-label', t('Second-pass steps', '二阶段步数'));
    refineStepsField.append(refineStepsInput);
    samplingFields.append(baseStepsField, refineStepsField);

    baseStepsInput.onchange = () => {
        const steps = Math.max(1, Math.min(32, Number(baseStepsInput.value) || 8));
        baseStepsInput.value = String(steps);
        setNodeWidget('base_steps', steps);
        state.apply(t('First-pass steps', '一阶段步数'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            base_steps: steps
        }));
        updateUI();
        window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
    };

    refineStepsInput.onchange = () => {
        const steps = Math.max(1, Math.min(31, Number(refineStepsInput.value) || 3));
        refineStepsInput.value = String(steps);
        setNodeWidget('refine_steps', steps);
        state.apply(t('Second-pass steps', '二阶段步数'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            refine_steps: steps
        }));
        updateUI();
        window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
    };

    const samplingWarning = el('p', 'fv-muted', t('Changing steps may lower quality. Default: 8 + 3 steps.', '改步数可能降低质量。默认 8 + 3 步。'));
    samplingWarning.style.marginTop = '6px';
    samplingWarning.style.color = 'var(--fv-warning, #f59e0b)';

    // Manual Two-pass Upscale factor selector (Light / Medium when not in Continue mode)
    const upscaleFields = el('div', 'fv-fields');
    upscaleFields.style.marginTop = '12px';
    const upscaleField = el('label', 'fv-field');
    upscaleField.style.gridColumn = '1 / -1';
    upscaleField.append(el('span', null, t('Upscale factor (Two-pass)', '二采放大倍率')));
    const upscaleSelect = el('select');
    upscaleSelect.setAttribute('aria-label', t('Upscale factor (Two-pass)', '二采放大倍率'));
    for (const [v, label] of [
        ['2', '2× (Light · fastest)'],
        ['1.5', '1.5× (Balanced)'],
        ['1.2', '1.2× (Medium · sharpest first pass)']
    ]) {
        const opt = el('option', null, label);
        opt.value = v;
        upscaleSelect.append(opt);
    }
    upscaleField.append(upscaleSelect);
    upscaleFields.append(upscaleField);

    upscaleSelect.onchange = () => {
        if (isContinuationMode()) return;
        const val = String(upscaleOf(upscaleSelect.value));
        upscaleSelect.value = val;
        const keepRefine = Math.max(1, Math.min(7, Math.round(Number(state.record?.settings?.refine_steps ?? refineStepsInput.value ?? 3)) || 3));
        setNodeWidget('upscale_factor', val);
        setNodeWidget('two_pass', true);
        setNodeWidget('base_steps', 8);
        setNodeWidget('refine_steps', keepRefine);
        setNodeWidget('step_cache', 'none');
        const nextQuality = val === '2' ? 'Light' : val === '1.2' ? 'Medium' : 'Custom';
        try {
            state.apply(t('Upscale factor', '放大倍率'), rec => model.setSettings(rec, {
                ...(rec.settings || {}),
                quality: nextQuality,
                two_pass: true,
                base_steps: 8,
                refine_steps: keepRefine,
                step_cache: 'none',
                upscale_factor: val
            }));
        } catch (e) {
            console.error('[FreeVideo] Error setting upscale factor:', e);
        }
        updateUI();
        window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
    };

    // Seed and After generation dropdown
    const seedFields = el('div', 'fv-fields');
    seedFields.style.marginTop = '14px';

    const seedField = el('label', 'fv-field');
    seedField.append(el('span', null, t('Seed', '种子')));
    const seedInput = el('input');
    seedInput.type = 'number';
    seedInput.min = '0';
    seedInput.max = String(2 ** 53 - 1);
    seedInput.step = '1';
    seedInput.setAttribute('aria-label', t('Seed', '种子'));
    seedField.append(seedInput);

    const modeField = el('label', 'fv-field');
    modeField.append(el('span', null, t('After generation', '生成后')));
    const modeSelect = el('select');
    modeSelect.setAttribute('aria-label', t('After generation', '生成后'));
    for (const [v, label] of [
        ['randomize', t('New each run', '每次随机')],
        ['fixed', t('Keep fixed', '保持固定')],
        ['increment', t('Increment', '递增')],
        ['decrement', t('Decrement', '递减')]
    ]) {
        const opt = el('option', null, label);
        opt.value = v;
        modeSelect.append(opt);
    }
    modeField.append(modeSelect);
    seedFields.append(seedField, modeField);

    seedInput.onchange = () => {
        let val = Number(seedInput.value);
        if (isNaN(val) || val < 0) val = 0;
        val = Math.floor(val);
        seedInput.value = String(val);
        setNodeWidget('seed', val);
        state.apply(t('Seed', '种子'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            seed: val
        }));
        updateUI();
    };

    modeSelect.onchange = () => {
        const val = modeSelect.value;
        setNodeWidget('control_after_generate', val);
        state.apply(t('Control after generate', '生成后控制'), rec => model.setSettings(rec, {
            ...(rec.settings || {}),
            control_after_generate: val
        }));
        updateUI();
    };

    // Two-pass default color correction (project-level default, live previewed, baked on export)
    const colorSession = pictureSession(state, t);
    const advColorBlock = el('div', 'fv-adv-color');
    const advColorHead = el('div', 'fv-adv-color-head');
    const advColorToggle = el('label', 'fv-adv-color-toggle');
    const advColorCheck = el('input');
    advColorCheck.type = 'checkbox';
    advColorCheck.setAttribute('aria-label', t('Two-pass color', '二采默认调色'));
    advColorToggle.append(advColorCheck, el('span', null, t('Two-pass color', '二采默认调色')));
    const advColorActions = el('div', 'fv-adv-color-actions');
    const advColorAuto = el('button', 'fv-adv-color-auto', t('Auto', '自动'));
    advColorAuto.type = 'button';
    advColorAuto.title = t('Apply Auto preset (-7 / -10 / -2 / -5)', '应用自动预设 (-7 / -10 / -2 / -5)');
    const advColorReset = el('button', 'fv-adv-color-reset', t('Reset', '重置'));
    advColorReset.type = 'button';
    advColorReset.hidden = true;
    advColorActions.append(advColorAuto, advColorReset);
    advColorHead.append(advColorToggle, advColorActions);

    const advColorHint = el('p', 'fv-adv-color-hint', t(
        'Default for two-pass videos. Previewed live, baked on export.',
        '所有二采视频的默认调色，实时预览并在导出时写入。'
    ));

    const advColorRows = el('div', 'fv-adv-color-rows');
    const advColorSliders = new Map();
    let advColorDrag = null;

    function resolvePreviewTwoPassClip() {
        const videoTracks = (state.record?.tracks || []).filter(tr => tr.kind === 'video');
        const allClips = videoTracks.flatMap(tr => tr.clips || []).filter(c => c && c.source && !['queued', 'running', 'generating'].includes(c.pending));
        if (!allClips.length) return null;
        const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
        const atPlayhead = allClips.filter(c => pos >= c.start && pos < c.start + c.frames);
        const selIds = state.selection?.kind === 'clip' ? (state.selection.ids || []) : [];
        let candidate = null;
        if (atPlayhead.length) {
            candidate = (selIds.length && atPlayhead.find(c => selIds.includes(c.id) || (c.link && selIds.includes(c.link))))
                || atPlayhead.at(-1);
        } else if (selIds.length) {
            candidate = allClips.find(c => selIds.includes(c.id) || (c.link && selIds.includes(c.link))) || null;
        }
        candidate = candidate || allClips.at(-1) || null;
        if (!candidate?.source) return null;
        const meta = actions?.getSourceMeta?.(candidate.source);
        return isTwoPassVideoMeta(meta) ? candidate : null;
    }

    function readAdvColorSliders() {
        const raw = {};
        for (const def of COLOR_SLIDERS) {
            const ctrl = advColorSliders.get(def.key);
            raw[def.key] = ctrl ? Number(ctrl.input.value) : 0;
        }
        return normalizeColor(raw);
    }

    function syncAdvColorUI(def = null) {
        const cur = def || defaultTwoPassColor(state.record?.settings);
        advColorCheck.checked = cur.enabled;
        advColorRows.dataset.enabled = String(cur.enabled);
        for (const item of COLOR_SLIDERS) {
            const ctrl = advColorSliders.get(item.key);
            if (!ctrl) continue;
            if (!advColorDrag || document.activeElement !== ctrl.input) {
                ctrl.input.value = String(cur[item.key]);
            }
            ctrl.valEl.textContent = formatSliderValue(item, cur[item.key]);
        }
        const isAuto = cur.enabled && isAutoTwoPassColor(cur);
        advColorAuto.dataset.active = String(isAuto);
        advColorAuto.setAttribute('aria-pressed', String(isAuto));
        advColorReset.hidden = !cur.enabled && !hasColorAdjust(cur);
    }

    function commitAdvColor(nextDef) {
        if (advColorDrag) {
            advColorDrag = null;
            colorSession.cancel();
        }
        const prevDef = defaultTwoPassColor(state.record?.settings);
        const prevEffective = prevDef.enabled ? normalizeColor(prevDef) : COLOR_DEFAULTS;
        const cleanDef = { enabled: Boolean(nextDef.enabled), ...normalizeColor(nextDef) };
        const nextEffective = cleanDef.enabled ? normalizeColor(cleanDef) : COLOR_DEFAULTS;
        const propagate = !colorsEqual(prevEffective, nextEffective);
        try {
            state.apply(t('Two-pass color', '二采默认调色'), rec => {
                let updated = model.setSettings(rec, {
                    ...(rec.settings || {}),
                    two_pass_color: cleanDef
                });
                if (propagate) {
                    const fields = colorToPictureFields(nextEffective);
                    for (const track of updated.tracks || []) {
                        if (track.kind !== 'video' || track.locked) continue;
                        for (const clip of track.clips || []) {
                            if (!clip?.source || ['queued', 'running', 'generating'].includes(clip.pending)) continue;
                            const meta = actions?.getSourceMeta?.(clip.source);
                            if (!isTwoPassVideoMeta(meta)) continue;
                            if (colorsEqual(clipColor(clip), prevEffective)) {
                                updated = model.setPicture(updated, clip.id, fields);
                            }
                        }
                    }
                }
                return updated;
            });
        } catch (e) {
            console.error('[FreeVideo] Error updating two-pass color defaults:', e);
        }
        syncAdvColorUI();
    }

    for (const def of COLOR_SLIDERS) {
        const rowEl = el('label', 'fv-ed-color-row');
        const topRow = el('div', 'fv-ed-color-row-top');
        const lbl = el('span', 'fv-ed-color-label', t(def.en, def.zh));
        lbl.title = t('Double-click to reset', '双击重置');
        const valEl = el('output', 'fv-ed-color-value', '0');
        topRow.append(lbl, valEl);

        const input = el('input', 'fv-ed-color-range');
        input.type = 'range';
        input.min = String(def.min);
        input.max = String(def.max);
        input.step = String(def.step);
        input.value = '0';
        input.setAttribute('aria-label', `${t('Two-pass default', '二采默认')} ${t(def.en, def.zh)}`);

        const beginAdvPreview = () => {
            if (advColorDrag) return;
            const prevDef = defaultTwoPassColor(state.record?.settings);
            const prevEffective = prevDef.enabled ? normalizeColor(prevDef) : COLOR_DEFAULTS;
            const clip = resolvePreviewTwoPassClip();
            const canPreview = Boolean(clip && colorsEqual(clipColor(clip), prevEffective) && colorSession.canEdit(clip));
            advColorDrag = { prevEffective, clipId: canPreview ? clip.id : null };
            if (advColorDrag.clipId) colorSession.begin(advColorDrag.clipId, 'slider');
        };
        const cancelStaleAdvDrag = () => {
            if (!advColorDrag) return;
            advColorDrag = null;
            colorSession.cancel();
            syncAdvColorUI();
        };

        input.oninput = () => {
            beginAdvPreview();
            const live = readAdvColorSliders();
            valEl.textContent = formatSliderValue(def, live[def.key]);
            if (!advColorCheck.checked && hasColorAdjust(live)) {
                advColorCheck.checked = true;
                advColorRows.dataset.enabled = 'true';
            }
            advColorReset.hidden = false;
            if (advColorDrag?.clipId) {
                colorSession.preview(colorToPictureFields(live));
            }
        };
        input.onchange = () => {
            const live = readAdvColorSliders();
            const enabled = advColorCheck.checked || hasColorAdjust(live);
            commitAdvColor({ enabled, ...live });
        };
        input.onpointerup = () => setTimeout(cancelStaleAdvDrag, 0);
        input.onpointercancel = () => cancelStaleAdvDrag();
        input.onblur = () => cancelStaleAdvDrag();
        const resetOne = event => {
            event.preventDefault();
            const cur = defaultTwoPassColor(state.record?.settings);
            commitAdvColor({ ...cur, [def.key]: 0 });
        };
        input.ondblclick = resetOne;
        lbl.ondblclick = resetOne;

        rowEl.append(topRow, input);
        advColorRows.append(rowEl);
        advColorSliders.set(def.key, { input, valEl });
    }

    advColorCheck.onchange = () => {
        const cur = defaultTwoPassColor(state.record?.settings);
        if (advColorCheck.checked) {
            const base = hasColorAdjust(cur) ? cur : AUTO_TWO_PASS_COLOR;
            commitAdvColor({ ...base, enabled: true });
        } else {
            commitAdvColor({ ...cur, enabled: false });
        }
    };
    advColorAuto.onclick = () => {
        commitAdvColor({ enabled: true, ...AUTO_TWO_PASS_COLOR });
    };
    advColorReset.onclick = () => {
        commitAdvColor({ enabled: false, ...COLOR_DEFAULTS });
    };

    advColorBlock.append(advColorHead, advColorHint, advColorRows);
    cleanups.push(() => {
        if (advColorDrag) {
            advColorDrag = null;
            colorSession.cancel();
        }
    });

    advancedExpand.append(dimFields, lengthControls, samplingFields, samplingWarning, upscaleFields, seedFields, advColorBlock);
    advancedSection.append(advancedSummary, advancedExpand);
    cleanups.push(animateDetails(advancedSection));

    // Append all sections in exact order matching Screenshot 2 / Create mode
    container.append(frameSection, qualityCard, mediaSection, charactersSection, loraSection, advancedSection);

    // ==========================================
    // Actions / Logic
    // ==========================================
    function applyAspect(ratioId, ratioVal, forceW = null, forceH = null) {
        const record = state.record;
        const mp = Number(mpSelect.value) || 0.98;

        let w, h;
        if (forceW && forceH) {
            w = forceW;
            h = forceH;
        } else {
            const targetRatio = ratioVal || (768 / 1344);
            [w, h] = canvasDimensions(mp, targetRatio);
        }

        setNodeWidget('width', w);
        setNodeWidget('height', h);
        if (widthInput) widthInput.value = String(w);
        if (heightInput) heightInput.value = String(h);

        try {
            state.apply(t('Aspect ratio', '画幅比例'), rec => {
                const updated = model.setPictureSize(rec, w, h);
                return model.setSettings(updated, {
                    ...(updated.settings || {}),
                    aspect: ratioId
                });
            });
        } catch (e) {
            console.error('[FreeVideo] Error applying aspect ratio:', e);
        }
        updateUI();
    }

    async function matchInputRatio() {
        const mp = Number(mpSelect?.value) || 0.98;
        let foundW = null;
        let foundH = null;

        // 0. Check the active video player element in the DOM
        const activeVid = document.querySelector('.fv-ed-picture video.fv-ed-visible')
            || document.querySelector('.fv-ed-picture video:not([hidden])')
            || document.querySelector('.fv-ed-picture video');
        if (activeVid && activeVid.videoWidth && activeVid.videoHeight) {
            foundW = activeVid.videoWidth;
            foundH = activeVid.videoHeight;
        }

        // 1. Check timeline clips for any source media
        const allClips = state.record?.tracks?.flatMap(t => t.clips || []) || [];
        const selectedClips = allClips.filter(c => state.selection?.kind === 'clip' && state.selection?.ids?.includes(c.id));
        const selectedWithSource = selectedClips.find(c => c.source);

        const surrounding = actions.getSurroundingMedia ? actions.getSurroundingMedia() : null;
        const surroundingWithSource = (surrounding?.leftClip?.source ? surrounding.leftClip : null)
            || (surrounding?.rightClip?.source ? surrounding.rightClip : null);

        const clipsWithSource = allClips.filter(c => c.source);
        const lastClipWithSource = clipsWithSource.length ? clipsWithSource[clipsWithSource.length - 1] : null;

        const targetClip = selectedWithSource
            || surroundingWithSource
            || lastClipWithSource;

        if (targetClip?.source) {
            const key = `${targetClip.source.kind}:${targetClip.source.id}`;
            let src = actions.sources?.get ? actions.sources.get(key) : null;
            if (!src || !src.width) {
                try {
                    const resp = await fetch(`/freevideo/editor/sources?key=${encodeURIComponent(key)}`);
                    if (resp.ok) {
                        const data = await resp.json();
                        src = data.sources?.[key];
                    }
                } catch {}
            }
            if (src?.width && src?.height) {
                foundW = src.width;
                foundH = src.height;
            } else if (src?.video) {
                try {
                    const videoUrl = actions.mediaURL ? actions.mediaURL(src.video) : src.video;
                    const v = document.createElement('video');
                    v.src = videoUrl;
                    await new Promise(resolve => {
                        v.onloadedmetadata = resolve;
                        v.onerror = resolve;
                        setTimeout(resolve, 1500);
                    });
                    if (v.videoWidth && v.videoHeight) {
                        foundW = v.videoWidth;
                        foundH = v.videoHeight;
                    }
                } catch {}
            }
        }

        // 2. Check slots widget (e.g. image in Start / End slot)
        if (!foundW || !foundH) {
            const firstSlot = slots?.slotState?.first;
            const lastSlot = slots?.slotState?.last;
            const slotItem = firstSlot || lastSlot;
            if (slotItem?.sourceId) {
                try {
                    const resp = await fetch(`/freevideo/editor/sources?key=work:${encodeURIComponent(slotItem.sourceId)}`);
                    if (resp.ok) {
                        const data = await resp.json();
                        const src = data.sources?.[`work:${slotItem.sourceId}`];
                        if (src?.width && src?.height) {
                            foundW = src.width;
                            foundH = src.height;
                        }
                    }
                } catch {}
            }
            if (!foundW || !foundH) {
                const candidateUrl = slotItem?.url || slotItem?.blobUrl || (slotItem?.file ? (actions.mediaURL ? actions.mediaURL(slotItem.file) : `/view?filename=${encodeURIComponent(slotItem.file)}&type=input`) : null);
                if (candidateUrl) {
                    try {
                        const img = new Image();
                        img.src = candidateUrl;
                        await img.decode();
                        if (img.naturalWidth && img.naturalHeight) {
                            foundW = img.naturalWidth;
                            foundH = img.naturalHeight;
                        }
                    } catch {}
                }
            }
        }

        // 3. Check upstream FreeVideoMedia node (Create mode's reference assets)
        if (!foundW || !foundH) {
            const graphNodes = node?.graph?._nodes || globalThis.app?.graph?._nodes || [];
            const mediaNode = (actions.findUpstream ? actions.findUpstream(node, 'media') : null)
                || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia') : null);
            if (mediaNode) {
                const raw = mediaNode.widgets?.find(w => w.name === 'assets')?.value || '[]';
                try {
                    const rows = JSON.parse(raw);
                    const active = rows.filter(r => r && r.enabled !== false);
                    const src = active.find(r => r.role === 'first') || active.find(r => r.role === 'last') || active.find(r => r.file);
                    if (src?.file) {
                        const img = new Image();
                        img.src = actions.mediaURL ? actions.mediaURL(src.file) : `/view?filename=${encodeURIComponent(src.file)}&type=input`;
                        await img.decode();
                        if (img.naturalWidth && img.naturalHeight) {
                            foundW = img.naturalWidth;
                            foundH = img.naturalHeight;
                        }
                    }
                } catch {}
            }
        }

        // 4. Fallback to activeSlots from actions
        if (!foundW || !foundH) {
            const activeSlots = actions.getActiveSlots ? actions.getActiveSlots() : null;
            const candidate = activeSlots?.first || activeSlots?.last;
            if (candidate && typeof candidate === 'string') {
                try {
                    const img = new Image();
                    img.src = actions.mediaURL ? actions.mediaURL(candidate) : `/view?filename=${encodeURIComponent(candidate)}&type=input`;
                    await img.decode();
                    if (img.naturalWidth && img.naturalHeight) {
                        foundW = img.naturalWidth;
                        foundH = img.naturalHeight;
                    }
                } catch {}
            }
        }

        if (foundW && foundH) {
            const ratio = foundW / foundH;
            let w, h;
            // If the source resolution is already aligned to 32 and matches selected MP
            if (foundW % 32 === 0 && foundH % 32 === 0 && Math.abs((foundW * foundH) / (1024 ** 2) - mp) < 0.15) {
                w = foundW;
                h = foundH;
            } else {
                [w, h] = canvasDimensions(mp, ratio);
            }
            applyAspect('input', ratio, w, h);
            return;
        }

        // Fallback: notify user matching Create mode
        if (actions.notify) {
            actions.notify(t('Add an image or video in Media to follow its aspect ratio.', 'Добавьте изображение или видео, чтобы следовать его пропорциям.'));
        }
    }

    function applyResolution(mp) {
        const record = state.record;
        const currentW = record.width || 768;
        const currentH = record.height || 1344;
        const ratio = currentW / currentH;

        const [w, h] = canvasDimensions(mp, ratio);

        setNodeWidget('width', w);
        setNodeWidget('height', h);
        if (widthInput) widthInput.value = String(w);
        if (heightInput) heightInput.value = String(h);

        try {
            state.apply(t('Resolution', '清晰度'), rec => {
                const updated = model.setPictureSize(rec, w, h);
                return model.setSettings(updated, {
                    ...(updated.settings || {}),
                    pixels: mp
                });
            });
        } catch (e) {
            console.error('[FreeVideo] Error applying resolution:', e);
        }
        updateUI();
    }

    function applyDuration(sec) {
        setNodeWidget('seconds', sec);
        try {
            state.apply(t('Duration', '时长'), rec => {
                return model.setSettings(rec, {
                    ...(rec.settings || {}),
                    seconds: sec
                });
            });
        } catch (e) {
            console.error('[FreeVideo] Error applying duration:', e);
        }
        updateUI();
    }

    let continuationOverride = null;
    function isContinuationMode() {
        if (continuationOverride !== null) return continuationOverride;
        const selection = state?.selection;
        const surrounding = actions?.findSurroundingClips ? actions.findSurroundingClips() : { leftClip: null, rightClip: null };
        const leftClip = surrounding?.leftClip;
        const rightClip = surrounding?.rightClip;
        const isGap = selection?.kind === 'gap' && Boolean(leftClip && rightClip);
        const userCustomFirst = Boolean(slots?.slotState?.first?.isManual);
        const userClearedFirst = Boolean(slots?.isManualCleared?.('first'));
        const canNativeContinue = Boolean(leftClip && leftClip.source && leftClip.extend && (!leftClip.speed || leftClip.speed === 1) && !actions?.isClipPreview?.(leftClip));
        return Boolean(canNativeContinue && !isGap && !userCustomFirst && !userClearedFirst);
    }

    function applyTier(tier) {
        const isCont = isContinuationMode();
        if (isCont) {
            const effectiveName = tier.name === 'Light' ? 'Light' : 'Medium';
            const factor = effectiveName === 'Light' ? '2' : '1.2';
            setNodeWidget('base_steps', 8);
            setNodeWidget('refine_steps', 3);
            setNodeWidget('two_pass', true);
            setNodeWidget('step_cache', 'none');
            setNodeWidget('upscale_factor', factor);
            try {
                state.apply(t('Quality', '质量'), record => {
                    return model.setSettings(record, {
                        ...(record.settings || {}),
                        quality: effectiveName,
                        base_steps: 8,
                        refine_steps: 3,
                        two_pass: true,
                        step_cache: 'none',
                        upscale_factor: factor
                    });
                });
            } catch (e) {
                console.error('[FreeVideo] Error applying continuation tier:', e);
            }
            updateUI();
            window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
            return;
        }
        setNodeWidget('base_steps', tier.steps);
        setNodeWidget('refine_steps', 3);
        setNodeWidget('two_pass', tier.twoPass);
        if (!tier.twoPass) setNodeWidget('preview', false);
        setNodeWidget('step_cache', tier.stepCache || 'none');
        setNodeWidget('upscale_factor', String(tier.upscale || 1.2));
        try {
            state.apply(t('Quality', '质量'), record => {
                return model.setSettings(record, {
                    ...(record.settings || {}),
                    quality: tier.name,
                    base_steps: tier.steps,
                    refine_steps: 3,
                    two_pass: tier.twoPass,
                    ...(tier.twoPass ? {} : { preview: false }),
                    step_cache: tier.stepCache || 'none',
                    upscale_factor: String(tier.upscale || 1.2)
                });
            });
        } catch (e) {
            console.error('[FreeVideo] Error applying tier:', e);
        }
        updateUI();
        window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
    }

    function choosePassMode(mode) {
        if (isContinuationMode() && mode === 'off') return;
        const s = state.record?.settings || {};
        const wasTwoPass = s.two_pass !== false;
        const wantsTwoPass = mode !== 'off';
        const wantsPreview = mode === 'preview';
        const currentSteps = Number(s.base_steps ?? getNodeWidget('base_steps')?.value ?? 8);
        const currentRefine = Number(s.refine_steps ?? getNodeWidget('refine_steps')?.value ?? 3);
        const currentCache = s.step_cache ?? getNodeWidget('step_cache')?.value ?? 'none';

        setNodeWidget('two_pass', wantsTwoPass);
        setNodeWidget('preview', wantsPreview);

        const nextSettings = {
            ...s,
            two_pass: wantsTwoPass,
            preview: wantsPreview
        };

        if (wasTwoPass !== wantsTwoPass) {
            const next = passSwitch(wantsTwoPass, currentSteps, currentRefine, stepCacheOf(currentCache), SAMPLING_EFFORTS);
            const nextUpscale = String(next.upscale || 2);
            setNodeWidget('step_cache', next.stepCache || 'none');
            setNodeWidget('upscale_factor', nextUpscale);
            nextSettings.step_cache = next.stepCache || 'none';
            nextSettings.upscale_factor = nextUpscale;
            if (next.steps !== currentSteps) {
                setNodeWidget('base_steps', next.steps);
                nextSettings.base_steps = next.steps;
                if (next.refine !== currentRefine) {
                    setNodeWidget('refine_steps', next.refine);
                    nextSettings.refine_steps = next.refine;
                }
            }
            if (!wantsTwoPass && currentSteps === 8) nextSettings.quality = 'Max';
            else if (wantsTwoPass && next.steps === 8) nextSettings.quality = 'Light';
        }

        try {
            state.apply(t('Two-pass', '二次采样'), record => {
                return model.setSettings(record, {
                    ...(record.settings || {}),
                    ...nextSettings
                });
            });
        } catch (e) {
            console.error('[FreeVideo] Error setting two-pass mode:', e);
        }
        updateUI();
        window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: node?.id } }));
    }

    function updateUI() {
        try {
            const record = state.record;
            if (!record) return;

            const width = record.width || 768;
            const height = record.height || 1344;
            const ratio = width / height;

            // Sync shape buttons
            let matched = record.settings?.aspect || null;
            if (!matched) {
                if (Math.abs(ratio - 16 / 9) < 0.05) matched = '16:9';
                else if (Math.abs(ratio - 9 / 16) < 0.05) matched = '9:16';
                else if (Math.abs(ratio - 1) < 0.05) matched = '1:1';
                else matched = 'input';
            }

            for (const [id, btn] of shapeButtons) {
                const active = (id === matched);
                btn.classList.toggle('fv-active', active);
                btn.setAttribute('aria-pressed', String(active));
            }

            // Sync resolution dropdown
            const currentPixels = (width * height) / (1024 * 1024);
            let bestMp = '0.98';
            let minDiff = Infinity;
            for (const opt of Array.from(mpSelect.options || [])) {
                const val = Number(opt.value);
                const diff = Math.abs(val - currentPixels);
                if (diff < minDiff) {
                    minDiff = diff;
                    bestMp = opt.value;
                }
            }
            if (document.activeElement !== mpSelect) {
                mpSelect.value = bestMp;
            }
            syncResolutionLabel();

            // Update dimension text & fps line
            if (dimSpan) dimSpan.textContent = `${width} × ${height}`;
            const s = record.settings || {};
            const gapSec = state.selection?.kind === 'gap' ? (state.selection.frames / 24) : null;
            const sec = gapSec != null ? Math.max(2, Math.round(gapSec)) : Math.max(2, Math.round(Number(s.seconds || 10)));
            if (fpsSpan) fpsSpan.textContent = `${(sec * 1.0125).toFixed(3)} s · 24 fps`;

            if (document.activeElement !== secondsInput) {
                secondsInput.value = String(sec);
            }

            // Sync quality slider (default to Medium matching Screenshot 2)
            const isCont = isContinuationMode();
            const currentTier = SAMPLING_EFFORTS.find(t => t.name === s.quality) || SAMPLING_EFFORTS[1];
            const targetSteps = s.base_steps != null ? Number(s.base_steps) : currentTier.steps;
            const targetRefine = s.refine_steps != null ? Number(s.refine_steps) : 3;
            const targetUpscale = s.upscale_factor != null ? Number(s.upscale_factor) : (currentTier.upscale || 1.2);
            const isHighOrMaxSelected = s.quality === 'High' || s.quality === 'Max' || s.two_pass === false || targetSteps > 8;
            const effectiveUpscale = isCont
                ? (isHighOrMaxSelected ? 1.2 : upscaleOf(targetUpscale))
                : upscaleOf(targetUpscale);

            effort.update({
                baseSteps: isCont ? 8 : targetSteps,
                refineSteps: isCont ? 3 : targetRefine,
                twoPass: isCont ? true : s.two_pass !== false,
                stepCache: isCont ? null : (s.step_cache || null),
                upscale: effectiveUpscale,
                disabled: false,
                continuation: isCont
            });

            // Estimate time matching Screenshot 2
            const estMin = Math.max(1, Math.round(sec * 0.9));
            effort.setEstimate(`About ${estMin} min`);

            // Sync two-pass radio group (Continue mode requires Two-pass On or Preview first)
            const currentMode = isCont ? (s.preview === true ? 'preview' : 'on') : (s.two_pass === false ? 'off' : s.preview === true ? 'preview' : 'on');
            for (const btn of passOptions) {
                const active = (btn.dataset.mode === currentMode);
                btn.setAttribute('aria-checked', String(active));
                btn.tabIndex = active ? 0 : -1;
                btn.classList.toggle('fv-active', active);
                const locked = isCont && btn.dataset.mode === 'off';
                btn.disabled = locked;
                btn.title = locked ? 'Continue video requires Two-pass (On or Preview first).' : '';
            }

            // Soft Continue quality mismatch warning (never hard-locks; offers 1-click match)
            if (isCont) {
                const leftClip = actions?.findSurroundingClips?.()?.leftClip;
                const srcMeta = leftClip?.source ? actions?.getSourceMeta?.(leftClip.source) : null;
                const prevSampling = srcMeta?.sampling;
                if (!prevSampling) {
                    contQualityWarn.hidden = true;
                } else if (prevSampling.two_pass === false) {
                    contQualityText.textContent = t(
                        'Previous clip was single-pass (High/Max) — seam will be re-encoded from MP4.',
                        '上一个片段为单阶段（精细/极致），接续将从 MP4 重新编码衔接帧。'
                    );
                    contQualityBtn.hidden = true;
                    contQualityWarn.hidden = false;
                } else {
                    const prevScale = upscaleOf(prevSampling.scale ?? 2);
                    const prevTierName = prevScale === 2 ? 'Light' : 'Medium';
                    const curTierName = effectiveUpscale === 2 ? 'Light' : 'Medium';
                    if (prevTierName !== curTierName) {
                        const prevFirst = prevSampling.first?.width && prevSampling.first?.height
                            ? ` (${prevSampling.first.width}×${prevSampling.first.height})`
                            : '';
                        const prevZh = prevTierName === 'Light' ? '轻量' : '标准';
                        contQualityText.textContent = t(
                            `Previous clip used ${prevTierName}${prevFirst} — switching re-encodes the seam from MP4 instead of reusing latents.`,
                            `上一个片段使用 ${prevZh}${prevFirst}，切换质量会从 MP4 重新编码衔接帧，无法复用潜变量。`
                        );
                        contQualityBtn.textContent = t(`Use ${prevTierName}`, `切回${prevZh}`);
                        contQualityBtn.hidden = false;
                        contQualityBtn.onclick = () => {
                            const matchTier = SAMPLING_EFFORTS.find(item => item.name === prevTierName);
                            if (matchTier) applyTier(matchTier);
                        };
                        contQualityWarn.hidden = false;
                    } else {
                        contQualityWarn.hidden = true;
                    }
                }
            } else {
                contQualityWarn.hidden = true;
            }

            // Sync advanced section inputs
            if (document.activeElement !== widthInput) {
                widthInput.value = String(width);
            }
            if (document.activeElement !== heightInput) {
                heightInput.value = String(height);
            }
            if (document.activeElement !== baseStepsInput) {
                baseStepsInput.value = String(isCont ? 8 : targetSteps);
            }
            if (document.activeElement !== refineStepsInput) {
                refineStepsInput.value = String(isCont ? 3 : targetRefine);
            }
            if (upscaleSelect) {
                const upscaleStr = String(effectiveUpscale);
                if (document.activeElement !== upscaleSelect) {
                    upscaleSelect.value = upscaleStr;
                }
                const canManualUpscale = !isCont && s.two_pass !== false;
                upscaleSelect.disabled = !canManualUpscale;
                upscaleField.title = isCont
                    ? 'In Continue mode, upscale factor is controlled by the Quality slider (Light = 2×, Medium = 1.2×). High and Max (single pass) are unavailable in Continue mode.'
                    : s.two_pass === false
                        ? 'Available in Two-pass modes (Light / Medium). Turn on Two-pass to choose manually.'
                        : 'First-pass downscale ratio for Two-pass (Light / Medium). Lower value = higher resolution first pass and sharper details.';
            }

            // Single run
            const isSingle = (node?.properties?.freevideo_single != null)
                ? Boolean(node.properties.freevideo_single)
                : Boolean(s.single);
            if (singleInput) singleInput.checked = isSingle;

            // Part length
            const hasCustomBlock = Boolean(node?.properties && Object.prototype.hasOwnProperty.call(node.properties, 'freevideo_block_seconds'))
                || (s.block_seconds != null);
            const blockVal = node?.properties?.freevideo_block_seconds ?? s.block_seconds ?? 15;
            if (partLengthInput && document.activeElement !== partLengthInput) {
                partLengthInput.value = String(blockVal);
            }
            if (resetPartLength) resetPartLength.hidden = !hasCustomBlock;

            // Seed
            const seedVal = getNodeWidget('seed')?.value ?? s.seed ?? 2026090903;
            if (seedInput && document.activeElement !== seedInput) {
                seedInput.value = String(seedVal);
            }

            // Control after generate
            const modeVal = getNodeWidget('control_after_generate')?.value ?? s.control_after_generate ?? 'randomize';
            if (modeSelect && document.activeElement !== modeSelect) {
                modeSelect.value = modeVal;
            }

            // Two-pass default color correction
            if (!advColorDrag) {
                syncAdvColorUI(defaultTwoPassColor(s));
            }

            // Keep live LoRA compatibility summary in sync with current mode (I2V / FL2VA / Ref2VA / Continuation)
            loraController?.syncMode?.();
        } catch (err) {
            console.warn('[FreeVideo] Error in GenCard updateUI:', err);
        }
    }

    const onSettingsChange = event => {
        if (event.detail?.source === 'editor') return;
        if (event.detail?.node && node?.id && String(event.detail.node) !== String(node.id)) return;
        syncFromNode(true);
        updateUI();
    };
    window.addEventListener('freevideo-settings-change', onSettingsChange);
    cleanups.push(() => window.removeEventListener('freevideo-settings-change', onSettingsChange));

    const unsub = state.subscribe(e => {
        if (e.type === 'record' || e.type === 'selection') updateUI();
    });

    updateUI();

    return {
        element: container,
        setContinuation: (flag) => {
            const next = Boolean(flag);
            if (continuationOverride !== next) {
                continuationOverride = next;
                updateUI();
            }
        },
        update: () => {
            updateUI();
        },
        syncFromNode,
        dispose: () => {
            unsub();
            effort.dispose?.();
            for (const c of cleanups) {
                try { c?.(); } catch {}
            }
        }
    };
}
