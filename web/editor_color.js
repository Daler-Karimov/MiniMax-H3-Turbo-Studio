// Shared per-clip & two-pass default color grading (sRGB exact match to freevideo_engine/editor_picture.py).
import {pictureSession} from './editor_picture_session.js?v=20261210-v72';
import {sourceKey} from './editor_store.js?v=20261210-v72';
import {listenDialogKey} from './dialog_keys.js';

export const COLOR_DEFAULTS = Object.freeze({
    brightness: 0,
    contrast: 0,
    saturation: 0,
    gamma: 0,
    sharpness: 0,
    blur: 0,
});

export const AUTO_TWO_PASS_COLOR = Object.freeze({
    brightness: -7,
    contrast: -10,
    saturation: -2,
    gamma: -5,
    sharpness: 0,
    blur: 0,
});

export function isAutoTwoPassColor(raw) {
    return colorsEqual(raw, AUTO_TWO_PASS_COLOR);
}

export const COLOR_SLIDERS = Object.freeze([
    {key: 'brightness', field: 'color_brightness', min: -50, max: 50, step: 1, en: 'Brightness', zh: '亮度'},
    {key: 'contrast', field: 'color_contrast', min: -50, max: 50, step: 1, en: 'Contrast', zh: '对比度'},
    {key: 'saturation', field: 'color_saturation', min: -100, max: 100, step: 1, en: 'Saturation', zh: '饱和度'},
    {key: 'gamma', field: 'color_gamma', min: -50, max: 50, step: 1, en: 'Gamma', zh: '伽马 / 暗部'},
    {key: 'sharpness', field: 'color_sharpness', min: 0, max: 100, step: 1, en: 'Sharpness', zh: '锐度'},
    {key: 'blur', field: 'color_blur', min: 0, max: 100, step: 1, en: 'Blur', zh: '模糊'},
]);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function normalizeColor(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const def of COLOR_SLIDERS) {
        const v = src[def.key] ?? src[def.field];
        const num = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
        out[def.key] = clamp(num, def.min, def.max);
    }
    return out;
}

export function hasColorAdjust(raw) {
    const c = normalizeColor(raw);
    return c.brightness !== 0 || c.contrast !== 0 || c.saturation !== 0 || c.gamma !== 0
        || c.sharpness !== 0 || c.blur !== 0;
}

export function colorsEqual(a, b) {
    const x = normalizeColor(a), y = normalizeColor(b);
    return x.brightness === y.brightness
        && x.contrast === y.contrast
        && x.saturation === y.saturation
        && x.gamma === y.gamma
        && x.sharpness === y.sharpness
        && x.blur === y.blur;
}

export function clipColor(clip) {
    if (!clip || typeof clip !== 'object') return {...COLOR_DEFAULTS};
    return normalizeColor(clip);
}

export function colorToPictureFields(color) {
    const c = normalizeColor(color);
    return {
        color_brightness: c.brightness,
        color_contrast: c.contrast,
        color_saturation: c.saturation,
        color_gamma: c.gamma,
        color_sharpness: c.sharpness,
        color_blur: c.blur,
    };
}

export function defaultTwoPassColor(settings) {
    const raw = settings?.two_pass_color;
    if (!raw || typeof raw !== 'object') {
        return {enabled: false, ...COLOR_DEFAULTS};
    }
    return {
        enabled: raw.enabled === true,
        ...normalizeColor(raw),
    };
}

export function isTwoPassVideoMeta(meta) {
    return Boolean(meta && !meta.preview && (meta.upscaled_preview || meta.sampling?.two_pass));
}

export function formatSigned(value) {
    const n = Math.round(Number(value) || 0);
    return n > 0 ? `+${n}` : String(n);
}

export function formatSliderValue(def, value) {
    const n = Math.round(Number(value) || 0);
    return def?.min < 0 ? formatSigned(n) : String(n);
}

// =========================================================================
// Real-time GPU SVG <filter> manager (exact sRGB match to Python export)
// =========================================================================
const SVG_NS = 'http://www.w3.org/2000/svg';
let svgDefs = null;
let filterSerial = 0;
const elementFilters = new WeakMap();

function ensureSvgDefs() {
    if (svgDefs && svgDefs.isConnected) return svgDefs;
    if (typeof document === 'undefined' || !document.body) return null;
    let svg = document.getElementById('fv-ed-color-svg-defs');
    if (!svg) {
        svg = document.createElementNS(SVG_NS, 'svg');
        svg.id = 'fv-ed-color-svg-defs';
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;opacity:0;';
        const defs = document.createElementNS(SVG_NS, 'defs');
        svg.append(defs);
        document.body.append(svg);
    }
    svgDefs = svg.querySelector('defs') || svg;
    return svgDefs;
}

function makeFunc(tag) {
    const fn = document.createElementNS(SVG_NS, tag);
    fn.setAttribute('type', 'identity');
    return fn;
}

function createFilterNode() {
    const defs = ensureSvgDefs();
    if (!defs) return null;
    const id = `fv-cg-${++filterSerial}`;
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = id;
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    filter.setAttribute('x', '0%');
    filter.setAttribute('y', '0%');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');

    const gammaNode = document.createElementNS(SVG_NS, 'feComponentTransfer');
    const gammaFuncs = ['feFuncR', 'feFuncG', 'feFuncB'].map(makeFunc);
    gammaNode.append(...gammaFuncs);

    const brightNode = document.createElementNS(SVG_NS, 'feComponentTransfer');
    const brightFuncs = ['feFuncR', 'feFuncG', 'feFuncB'].map(makeFunc);
    brightNode.append(...brightFuncs);

    const contrastNode = document.createElementNS(SVG_NS, 'feComponentTransfer');
    const contrastFuncs = ['feFuncR', 'feFuncG', 'feFuncB'].map(makeFunc);
    contrastNode.append(...contrastFuncs);

    const satNode = document.createElementNS(SVG_NS, 'feColorMatrix');
    satNode.setAttribute('type', 'saturate');
    satNode.setAttribute('values', '1');
    satNode.setAttribute('result', 'afterColor');

    const sharpBlurNode = document.createElementNS(SVG_NS, 'feGaussianBlur');
    sharpBlurNode.setAttribute('in', 'afterColor');
    sharpBlurNode.setAttribute('stdDeviation', '0');
    sharpBlurNode.setAttribute('edgeMode', 'duplicate');
    sharpBlurNode.setAttribute('result', 'sharpBlur');

    const sharpCompNode = document.createElementNS(SVG_NS, 'feComposite');
    sharpCompNode.setAttribute('in', 'afterColor');
    sharpCompNode.setAttribute('in2', 'sharpBlur');
    sharpCompNode.setAttribute('operator', 'arithmetic');
    sharpCompNode.setAttribute('k1', '0');
    sharpCompNode.setAttribute('k2', '1');
    sharpCompNode.setAttribute('k3', '0');
    sharpCompNode.setAttribute('k4', '0');
    sharpCompNode.setAttribute('result', 'afterSharp');

    const blurNode = document.createElementNS(SVG_NS, 'feGaussianBlur');
    blurNode.setAttribute('in', 'afterSharp');
    blurNode.setAttribute('stdDeviation', '0');
    blurNode.setAttribute('edgeMode', 'duplicate');
    blurNode.setAttribute('result', 'finalOut');

    filter.append(gammaNode, brightNode, contrastNode, satNode, sharpBlurNode, sharpCompNode, blurNode);
    defs.append(filter);
    return {id, filter, gammaFuncs, brightFuncs, contrastFuncs, satNode, sharpBlurNode, sharpCompNode, blurNode, stamp: ''};
}

export function applyVideoColorFilter(videoEl, rawColor) {
    if (!videoEl || !videoEl.style) return '';
    const c = normalizeColor(rawColor);
    if (!hasColorAdjust(c)) {
        if (videoEl.style.filter) videoEl.style.filter = '';
        return '';
    }
    let rec = elementFilters.get(videoEl);
    if (!rec || !rec.filter.isConnected) {
        rec = createFilterNode();
        if (!rec) return '';
        elementFilters.set(videoEl, rec);
    }
    const spatial = c.sharpness > 0 || c.blur > 0;
    const scale = spatial
        ? Math.max(0.5, Math.min(videoEl.clientWidth || videoEl.videoWidth || 720, videoEl.clientHeight || videoEl.videoHeight || 720) / 720)
        : 1;
    const stamp = `${c.gamma},${c.brightness},${c.contrast},${c.saturation},${c.sharpness},${c.blur},${spatial ? scale.toFixed(2) : '0'}`;
    if (rec.stamp !== stamp) {
        rec.stamp = stamp;
        const exp = c.gamma !== 0 ? Math.pow(2, -c.gamma / 50) : 1;
        for (const fn of rec.gammaFuncs) {
            if (c.gamma === 0) {
                fn.setAttribute('type', 'identity');
            } else {
                fn.setAttribute('type', 'gamma');
                fn.setAttribute('amplitude', '1');
                fn.setAttribute('exponent', exp.toFixed(6));
                fn.setAttribute('offset', '0');
            }
        }
        const bSlope = 1 + c.brightness / 100;
        for (const fn of rec.brightFuncs) {
            if (c.brightness === 0) {
                fn.setAttribute('type', 'identity');
            } else {
                fn.setAttribute('type', 'linear');
                fn.setAttribute('slope', bSlope.toFixed(6));
                fn.setAttribute('intercept', '0');
            }
        }
        const cSlope = 1 + c.contrast / 100;
        const cIntercept = 0.5 * (1 - cSlope);
        for (const fn of rec.contrastFuncs) {
            if (c.contrast === 0) {
                fn.setAttribute('type', 'identity');
            } else {
                fn.setAttribute('type', 'linear');
                fn.setAttribute('slope', cSlope.toFixed(6));
                fn.setAttribute('intercept', cIntercept.toFixed(6));
            }
        }
        rec.satNode.setAttribute('values', (1 + c.saturation / 100).toFixed(6));
        if (c.sharpness > 0) {
            const k = c.sharpness / 50;
            rec.sharpBlurNode.setAttribute('stdDeviation', (1.0 * scale).toFixed(3));
            rec.sharpCompNode.setAttribute('k2', (1 + k).toFixed(6));
            rec.sharpCompNode.setAttribute('k3', (-k).toFixed(6));
        } else {
            rec.sharpBlurNode.setAttribute('stdDeviation', '0');
            rec.sharpCompNode.setAttribute('k2', '1');
            rec.sharpCompNode.setAttribute('k3', '0');
        }
        if (c.blur > 0) {
            rec.blurNode.setAttribute('stdDeviation', ((c.blur / 100) * 8.0 * scale).toFixed(3));
        } else {
            rec.blurNode.setAttribute('stdDeviation', '0');
        }
    }
    const url = `url(#${rec.id})`;
    if (videoEl.style.filter !== url) videoEl.style.filter = url;
    return url;
}

export function releaseVideoColorFilter(videoEl) {
    if (!videoEl) return;
    const rec = elementFilters.get(videoEl);
    if (rec) {
        rec.filter.remove();
        elementFilters.delete(videoEl);
    }
    if (videoEl.style?.filter) videoEl.style.filter = '';
}

// =========================================================================
// Compact Player Color Button + Floating Popover (below the video player)
// =========================================================================
function colorSliderIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const paths = [
        'M2.5 4h11',
        'M2.5 8h11',
        'M2.5 12h11',
    ];
    for (const d of paths) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        svg.append(p);
    }
    for (const [cx, cy] of [[5.5, 4], [10.5, 8], [7, 12]]) {
        const c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('cx', String(cx));
        c.setAttribute('cy', String(cy));
        c.setAttribute('r', '1.6');
        c.setAttribute('fill', 'currentColor');
        c.setAttribute('stroke', 'none');
        svg.append(c);
    }
    return svg;
}

export function createPlayerColorControl({state, sources, t, anchorHost = null}) {
    const session = pictureSession(state, t);
    const root = document.createElement('div');
    root.className = 'fv-ed-color-control';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'fv-ed-color-btn';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    const dot = document.createElement('span');
    dot.className = 'fv-ed-color-dot';
    dot.hidden = true;
    dot.setAttribute('aria-hidden', 'true');
    const triggerLabel = document.createElement('span');
    triggerLabel.textContent = t('Color', '调色');
    trigger.append(colorSliderIcon(), triggerLabel, dot);

    const popover = document.createElement('div');
    popover.className = 'fv-ed-color-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', t('Two-pass color correction', '二采调色'));
    popover.hidden = true;

    const head = document.createElement('div');
    head.className = 'fv-ed-color-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'fv-ed-color-title-wrap';
    const titleEl = document.createElement('span');
    titleEl.className = 'fv-ed-color-title';
    titleEl.textContent = t('Color', '调色');
    const scopeEl = document.createElement('span');
    scopeEl.className = 'fv-ed-color-scope';
    titleWrap.append(titleEl, scopeEl);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fv-ed-color-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', t('Close', '关闭'));
    head.append(titleWrap, closeBtn);

    const rowsEl = document.createElement('div');
    rowsEl.className = 'fv-ed-color-rows';

    let open = false;
    let disposed = false;
    let activeClip = null;
    let activeEligible = false;
    let dragging = false;
    const sliderControls = new Map();

    function resolveActiveClip() {
        const videoTracks = (state.record?.tracks || []).filter(tr => tr.kind === 'video');
        const allClips = videoTracks.flatMap(tr => tr.clips || []).filter(c => c && c.source);
        if (!allClips.length) return null;
        const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
        const atPlayhead = allClips.filter(c => pos >= c.start && pos < c.start + c.frames);
        const selIds = state.selection?.kind === 'clip' ? (state.selection.ids || []) : [];
        if (atPlayhead.length) {
            if (selIds.length) {
                const selHere = atPlayhead.find(c => selIds.includes(c.id) || (c.link && selIds.includes(c.link)));
                if (selHere) return selHere;
            }
            return atPlayhead.at(-1);
        }
        if (selIds.length) {
            const selected = allClips.find(c => selIds.includes(c.id) || (c.link && selIds.includes(c.link)));
            if (selected) return selected;
        }
        return allClips.find(c => Math.abs((c.start + c.frames) - pos) <= 4)
            || allClips.at(-1)
            || null;
    }

    function readLiveColor(clip) {
        if (!clip) return {...COLOR_DEFAULTS};
        return clipColor(session.clip(clip));
    }

    function pushPreview(partial) {
        if (!activeClip || !activeEligible) return;
        if (!session.canEdit(activeClip)) return;
        session.begin(activeClip.id, 'slider');
        const current = readLiveColor(activeClip);
        const next = normalizeColor({...current, ...partial});
        session.preview(colorToPictureFields(next));
        syncSliderValues(next);
    }

    function commitColor(partial = null) {
        if (!activeClip || !activeEligible) return;
        if (!session.canEdit(activeClip)) return;
        if (partial) {
            const current = readLiveColor(activeClip);
            const next = normalizeColor({...current, ...partial});
            session.change(activeClip.id, colorToPictureFields(next));
            syncSliderValues(next);
        } else {
            session.commit();
        }
    }

    for (const def of COLOR_SLIDERS) {
        const rowEl = document.createElement('label');
        rowEl.className = 'fv-ed-color-row';

        const metaRow = document.createElement('div');
        metaRow.className = 'fv-ed-color-row-top';
        const labelEl = document.createElement('span');
        labelEl.className = 'fv-ed-color-label';
        labelEl.textContent = t(def.en, def.zh);
        labelEl.title = t('Double-click to reset', '双击重置');
        const valEl = document.createElement('output');
        valEl.className = 'fv-ed-color-value';
        valEl.textContent = '0';
        metaRow.append(labelEl, valEl);

        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'fv-ed-color-range';
        input.min = String(def.min);
        input.max = String(def.max);
        input.step = String(def.step);
        input.value = '0';
        input.setAttribute('aria-label', t(def.en, def.zh));

        const settleDrag = () => {
            if (!dragging) return;
            dragging = false;
            session.commit();
        };
        input.oninput = () => {
            dragging = true;
            const val = Number(input.value);
            valEl.textContent = formatSliderValue(def, val);
            pushPreview({[def.key]: val});
        };
        input.onchange = () => {
            dragging = false;
            commitColor();
        };
        input.onpointerup = () => setTimeout(settleDrag, 0);
        input.onpointercancel = () => settleDrag();
        input.onblur = () => settleDrag();
        const resetOne = event => {
            event.preventDefault();
            commitColor({[def.key]: 0});
        };
        input.ondblclick = resetOne;
        labelEl.ondblclick = resetOne;

        rowEl.append(metaRow, input);
        rowsEl.append(rowEl);
        sliderControls.set(def.key, {input, valEl});
    }

    const footer = document.createElement('div');
    footer.className = 'fv-ed-color-footer';

    const autoToggle = document.createElement('label');
    autoToggle.className = 'fv-ed-color-auto-toggle';
    autoToggle.title = t('Apply Auto color preset (-7 / -10 / -2 / -5)', '应用自动调色预设 (-7 / -10 / -2 / -5)');
    const autoCheck = document.createElement('input');
    autoCheck.type = 'checkbox';
    autoCheck.setAttribute('aria-label', t('Auto color', '自动调色'));
    const autoLabel = document.createElement('span');
    autoLabel.textContent = t('Auto color', '自动调色');
    autoToggle.append(autoCheck, autoLabel);

    function resolveAutoTarget() {
        const projDef = defaultTwoPassColor(state.record?.settings);
        if (projDef.enabled && hasColorAdjust(projDef)) return normalizeColor(projDef);
        return AUTO_TWO_PASS_COLOR;
    }

    autoCheck.onchange = () => {
        if (autoCheck.checked) {
            commitColor(resolveAutoTarget());
        } else {
            commitColor(COLOR_DEFAULTS);
        }
    };

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'fv-ed-color-action';
    resetBtn.textContent = t('Reset', '重置');
    resetBtn.onclick = () => commitColor(COLOR_DEFAULTS);
    footer.append(autoToggle, resetBtn);

    popover.append(head, rowsEl, footer);
    root.append(trigger, popover);

    function syncSliderValues(color) {
        const c = normalizeColor(color);
        for (const def of COLOR_SLIDERS) {
            const ctrl = sliderControls.get(def.key);
            if (!ctrl) continue;
            if (document.activeElement !== ctrl.input || !dragging) {
                ctrl.input.value = String(c[def.key]);
            }
            ctrl.valEl.textContent = formatSliderValue(def, c[def.key]);
        }
        const active = hasColorAdjust(c);
        const autoTarget = resolveAutoTarget();
        const matchesAutoTarget = colorsEqual(c, autoTarget);
        const matchesPreset = isAutoTwoPassColor(c);
        dot.hidden = !active;
        trigger.dataset.active = String(active);
        resetBtn.disabled = !active;
        autoCheck.checked = matchesAutoTarget;
        if (matchesPreset) {
            scopeEl.textContent = t('Two-pass · auto', '二采 · 自动');
        } else if (matchesAutoTarget) {
            scopeEl.textContent = t('Two-pass · default', '二采 · 默认');
        } else if (active) {
            scopeEl.textContent = t('Two-pass · custom', '二采 · 自定义');
        } else {
            scopeEl.textContent = t('Two-pass', '二采');
        }
    }

    function setOpen(next) {
        const want = Boolean(next) && activeEligible && Boolean(activeClip) && session.canEdit(activeClip);
        if (open === want) return;
        open = want;
        popover.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
        trigger.dataset.open = String(open);
        if (!open && dragging) {
            dragging = false;
            session.commit();
        }
    }

    trigger.onclick = event => {
        event.stopPropagation();
        if (trigger.disabled) return;
        setOpen(!open);
    };
    closeBtn.onclick = event => {
        event.stopPropagation();
        setOpen(false);
    };
    popover.addEventListener('pointerdown', e => e.stopPropagation());
    popover.addEventListener('click', e => e.stopPropagation());

    const onOutside = event => {
        if (!open) return;
        if (root.contains(event.target)) return;
        setOpen(false);
    };
    const stopEscape = listenDialogKey(document, 'keydown', event => {
        if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            trigger.focus();
        }
    });
    document.addEventListener('pointerdown', onOutside, true);

    function update() {
        if (disposed) return;
        activeClip = resolveActiveClip();
        const meta = activeClip?.source ? sources.get(sourceKey(activeClip.source)) : null;
        const busy = Boolean(activeClip && ['queued', 'running', 'generating'].includes(activeClip.pending));
        activeEligible = Boolean(activeClip && !busy && isTwoPassVideoMeta(meta));
        const editable = activeEligible && session.canEdit(activeClip);
        trigger.disabled = !editable;
        if (!activeClip) {
            trigger.title = t('Select a two-pass video clip to adjust color', '选择二采视频片段以调整色彩');
        } else if (!activeEligible) {
            trigger.title = meta?.preview
                ? t('Color correction applies to two-pass videos (run second pass first)', '调色仅适用于二采视频（请先运行二采）')
                : t('Color correction is available for two-pass videos', '调色仅适用于二采视频');
        } else if (!editable) {
            trigger.title = session.editReason(activeClip) || '';
        } else {
            trigger.title = t('Adjust brightness, contrast, saturation & gamma', '调整亮度、对比度、饱和度与伽马');
        }
        if (!editable && open) setOpen(false);
        const live = activeClip && activeEligible ? readLiveColor(activeClip) : COLOR_DEFAULTS;
        syncSliderValues(live);
        autoCheck.disabled = !editable;
        for (const ctrl of sliderControls.values()) ctrl.input.disabled = !editable;
    }

    const unsubState = state.subscribe(() => update());
    const unsubSession = session.subscribe(() => update());
    update();

    if (anchorHost) anchorHost.append(root);

    return {
        element: root,
        update,
        close: () => setOpen(false),
        dispose() {
            if (disposed) return;
            disposed = true;
            setOpen(false);
            unsubState();
            unsubSession();
            document.removeEventListener('pointerdown', onOutside, true);
            stopEscape();
            root.remove();
        },
    };
}
