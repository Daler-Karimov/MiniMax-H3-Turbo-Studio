// Media info popup/modal displaying prompt, LoRA models, seed, steps, and parameters
import { api } from '../../scripts/api.js';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

const svgIcon = (content, size = 14) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', String(size));
    s.setAttribute('height', String(size));
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.innerHTML = content;
    return s;
};

const ICONS = {
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    wand: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
};

async function fetchGenerationMetadata(workId) {
    const subfolder = `FreeVideo/${workId}`;
    let promptEnhanced = '';
    let promptOriginal = '';
    let loras = [];
    let seed = null;
    let steps = null;
    let cfg = null;
    let geometry = null;
    let samplingPlan = null;

    // 1. Fetch prompt.txt
    try {
        const resp = await fetch(`/view?filename=prompt.txt&subfolder=${encodeURIComponent(subfolder)}&type=output`);
        if (resp.ok) promptEnhanced = (await resp.text()).trim();
    } catch {}

    // 2. Fetch media.json (contains loras)
    try {
        const resp = await fetch(`/view?filename=media.json&subfolder=${encodeURIComponent(subfolder)}&type=output`);
        if (resp.ok) {
            const data = await resp.json();
            if (Array.isArray(data.loras)) {
                loras = data.loras.map(l => {
                    const rawName = l.path ? l.path.split(/[/\\]/).pop() : (l.name || '');
                    return {
                        name: rawName,
                        strength: typeof l.strength === 'number' ? l.strength : 1.0,
                        enabled: l.enabled !== false
                    };
                });
            }
        }
    } catch {}

    // 3. Fetch workflow.json (contains original prompt and lora stack)
    try {
        const resp = await fetch(`/view?filename=workflow.json&subfolder=${encodeURIComponent(subfolder)}&type=output`);
        if (resp.ok) {
            const wf = await resp.json();
            const genNode = wf.nodes?.find(n => n.type === 'FreeVideoGenerate');
            if (genNode && Array.isArray(genNode.widgets_values)) {
                promptOriginal = String(genNode.widgets_values[0] || '').trim();
                if (seed == null && genNode.widgets_values[3] != null) seed = genNode.widgets_values[3];
                if (steps == null && genNode.widgets_values[7] != null) steps = genNode.widgets_values[7];
                if (cfg == null && genNode.widgets_values[8] != null) cfg = genNode.widgets_values[8];
            }
            if (!loras.length) {
                const loraNode = wf.nodes?.find(n => n.type === 'FreeVideoLoRAStack' || n.widgets?.some(w => w.name === 'adapters'));
                if (loraNode && loraNode.widgets_values?.[0]) {
                    try {
                        const parsed = typeof loraNode.widgets_values[0] === 'string'
                            ? JSON.parse(loraNode.widgets_values[0])
                            : loraNode.widgets_values[0];
                        if (Array.isArray(parsed)) {
                            loras = parsed.filter(l => l && l.enabled !== false).map(l => ({
                                name: l.name || '',
                                strength: typeof l.strength === 'number' ? l.strength : 1.0,
                                enabled: true
                            }));
                        }
                    } catch {}
                }
            }
        }
    } catch {}

    // 4. Fetch video.request.json
    try {
        const resp = await fetch(`/view?filename=video.request.json&subfolder=${encodeURIComponent(subfolder)}&type=output`);
        if (resp.ok) {
            const req = await resp.json();
            if (seed == null && req.seed != null) seed = req.seed;
            if (req.geometry) {
                geometry = req.geometry;
                if (steps == null && req.geometry.steps != null) steps = req.geometry.steps;
            }
            if (req.sampling_plan) samplingPlan = req.sampling_plan;
        }
    } catch {}

    return {
        promptEnhanced,
        promptOriginal,
        loras,
        seed,
        steps,
        cfg,
        geometry,
        samplingPlan
    };
}

export async function showMediaInfo({ id, row = null, clip = null, t = (en, ru) => ru || en, actions = {}, parent = document.body }) {
    // Determine the workId
    let workId = id;
    if (!workId && clip?.source?.kind === 'work') workId = clip.source.id;
    if (!workId && row?.id) workId = row.id;

    // Remove existing dialog if any
    document.querySelector('.fv-media-info-backdrop')?.remove();

    const backdrop = el('div', 'fv-media-info-backdrop');
    const dialog = el('div', 'fv-media-info-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    // Header
    const header = el('div', 'fv-media-info-header');
    const headerLeft = el('div', 'fv-media-info-title-group');
    const iconSpan = el('span', 'fv-media-info-icon');
    iconSpan.append(svgIcon(ICONS.info, 18));
    const title = el('h3', 'fv-media-info-title', t('Generation Details', 'Данные о генерации'));
    headerLeft.append(iconSpan, title);

    if (workId) {
        const idBadge = el('span', 'fv-media-info-id-badge', workId);
        idBadge.title = workId;
        headerLeft.append(idBadge);
    }

    const closeBtn = el('button', 'fv-media-info-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', t('Close', 'Закрыть'));
    closeBtn.append(svgIcon(ICONS.close, 16));
    const closeDialog = () => {
        backdrop.classList.add('fv-media-info-closing');
        setTimeout(() => backdrop.remove(), 150);
    };
    closeBtn.onclick = closeDialog;
    header.append(headerLeft, closeBtn);

    // Body
    const body = el('div', 'fv-media-info-body');
    const loadingNotice = el('div', 'fv-media-info-loading', t('Loading metadata…', 'Загрузка данных…'));
    body.append(loadingNotice);

    dialog.append(header, body);
    backdrop.append(dialog);
    parent.append(backdrop);

    // Close on backdrop click or Escape
    backdrop.onclick = (e) => {
        if (e.target === backdrop) closeDialog();
    };
    const onKey = (e) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            closeDialog();
            window.removeEventListener('keydown', onKey);
        }
    };
    window.addEventListener('keydown', onKey);

    // Fetch details
    let meta = null;
    if (workId) {
        try {
            meta = await fetchGenerationMetadata(workId);
        } catch (err) {
            console.warn('[FreeVideo] Error loading video generation metadata:', err);
        }
    }

    loadingNotice.remove();

    // Fallbacks if not workId or some fields missing
    const enhancedText = meta?.promptEnhanced || (clip?.text?.trim() ? clip.text : (row?.text || ''));
    const originalText = meta?.promptOriginal || '';
    const loras = meta?.loras || [];
    const geom = meta?.geometry || row?.geometry || {};
    const seed = meta?.seed ?? row?.seed;
    const steps = meta?.steps ?? geom?.steps;
    const mode = meta?.samplingPlan?.mode || (meta?.samplingPlan?.enabled ? 'Two-pass' : 'One-pass');

    // Section 1: Prompt
    const promptSection = el('div', 'fv-media-info-section');
    const promptHead = el('div', 'fv-media-info-sec-header');
    const promptTitle = el('h4', 'fv-media-info-sec-title', t('Prompt', 'Промпт'));
    promptHead.append(promptTitle);

    let activePrompt = enhancedText || originalText;
    let tabsContainer = null;

    if (enhancedText && originalText && enhancedText !== originalText) {
        tabsContainer = el('div', 'fv-media-info-tabs');
        const tabEnh = el('button', 'fv-media-info-tab fv-active', t('Enhanced', 'Расширенный'));
        tabEnh.type = 'button';
        const tabOrig = el('button', 'fv-media-info-tab', t('Original', 'Исходный'));
        tabOrig.type = 'button';

        tabsContainer.append(tabEnh, tabOrig);
        promptHead.append(tabsContainer);

        tabEnh.onclick = () => {
            tabEnh.classList.add('fv-active');
            tabOrig.classList.remove('fv-active');
            activePrompt = enhancedText;
            promptBox.textContent = enhancedText;
        };
        tabOrig.onclick = () => {
            tabOrig.classList.add('fv-active');
            tabEnh.classList.remove('fv-active');
            activePrompt = originalText;
            promptBox.textContent = originalText;
        };
    }

    const promptBox = el('div', 'fv-media-info-prompt-box');
    promptBox.textContent = activePrompt || t('No prompt recorded.', 'Промпт отсутствует.');

    // Prompt actions
    const promptActions = el('div', 'fv-media-info-actions');
    const copyPromptBtn = el('button', 'fv-btn fv-btn-secondary');
    copyPromptBtn.type = 'button';
    copyPromptBtn.append(svgIcon(ICONS.copy, 13), el('span', null, t('Copy prompt', 'Копировать промпт')));
    copyPromptBtn.onclick = async () => {
        try {
            await navigator.clipboard.writeText(activePrompt || '');
            const label = copyPromptBtn.querySelector('span');
            const oldText = label.textContent;
            label.textContent = t('Copied!', 'Скопировано!');
            copyPromptBtn.classList.add('fv-btn-success');
            setTimeout(() => {
                label.textContent = oldText;
                copyPromptBtn.classList.remove('fv-btn-success');
            }, 2000);
        } catch {}
    };

    const useInGenBtn = el('button', 'fv-btn fv-btn-primary');
    useInGenBtn.type = 'button';
    useInGenBtn.append(svgIcon(ICONS.wand, 13), el('span', null, t('Use in generator', 'Вставить в меню генерации')));
    useInGenBtn.onclick = () => {
        if (activePrompt) {
            actions.setSidebarPrompt?.(activePrompt);
            actions.notify?.(t('Prompt applied to generator sidebar.', 'Промпт вставлен в меню генерации слева.'));
            closeDialog();
        }
    };
    promptActions.append(copyPromptBtn, useInGenBtn);

    promptSection.append(promptHead, promptBox, promptActions);
    body.append(promptSection);

    // Section 2: LoRA Models
    const loraSection = el('div', 'fv-media-info-section');
    const loraHead = el('div', 'fv-media-info-sec-header');
    const loraTitle = el('h4', 'fv-media-info-sec-title', t('LoRA Models', 'LoRA модели'));
    loraHead.append(loraTitle);
    loraSection.append(loraHead);

    if (loras && loras.length > 0) {
        const loraList = el('div', 'fv-media-info-lora-list');
        for (const lora of loras) {
            const loraItem = el('div', 'fv-media-info-lora-card');
            const loraName = el('span', 'fv-media-info-lora-name', lora.name);
            const loraWeight = el('span', 'fv-media-info-lora-weight', `вес: ${Number(lora.strength).toFixed(2)}`);
            loraItem.append(loraName, loraWeight);
            loraList.append(loraItem);
        }

        const loraActions = el('div', 'fv-media-info-actions');
        const copyLoraBtn = el('button', 'fv-btn fv-btn-secondary');
        copyLoraBtn.type = 'button';
        copyLoraBtn.append(svgIcon(ICONS.copy, 13), el('span', null, t('Copy LoRA list', 'Копировать список LoRA')));
        copyLoraBtn.onclick = async () => {
            const txt = loras.map(l => `${l.name} (${l.strength})`).join('\n');
            await navigator.clipboard.writeText(txt);
            const label = copyLoraBtn.querySelector('span');
            label.textContent = t('Copied!', 'Скопировано!');
            setTimeout(() => { label.textContent = t('Copy LoRA list', 'Копировать список LoRA'); }, 2000);
        };
        loraActions.append(copyLoraBtn);

        loraSection.append(loraList, loraActions);
    } else {
        const emptyLora = el('div', 'fv-media-info-empty', t('No LoRA models used.', 'В этом видео LoRA модели не использовались.'));
        loraSection.append(emptyLora);
    }
    body.append(loraSection);

    // Section 3: Generation Parameters & Specs
    const specsSection = el('div', 'fv-media-info-section');
    const specsHead = el('div', 'fv-media-info-sec-header');
    const specsTitle = el('h4', 'fv-media-info-sec-title', t('Parameters', 'Параметры'));
    specsHead.append(specsTitle);

    const specsGrid = el('div', 'fv-media-info-specs-grid');

    const addSpec = (label, val, canCopy = false) => {
        if (val == null || val === '') return;
        const item = el('div', 'fv-media-info-spec-item');
        const lbl = el('span', 'fv-media-info-spec-label', label);
        const valSpan = el('span', 'fv-media-info-spec-val', String(val));
        item.append(lbl, valSpan);
        if (canCopy) {
            item.classList.add('fv-copyable');
            item.title = t('Click to copy', 'Нажмите чтобы скопировать');
            item.onclick = async () => {
                await navigator.clipboard.writeText(String(val));
                valSpan.textContent = '✓ ' + String(val);
                setTimeout(() => { valSpan.textContent = String(val); }, 1500);
            };
        }
        specsGrid.append(item);
    };

    if (geom.width && geom.height) {
        addSpec(t('Resolution', 'Разрешение'), `${geom.width} × ${geom.height}`);
    }
    if (geom.seconds || geom.frames) {
        const sec = geom.seconds ? Number(geom.seconds).toFixed(1) : ((geom.frames || 0) / (geom.fps || 24)).toFixed(1);
        const frames = geom.frames ? ` (${geom.frames} ${t('frames', 'кадров')} @ ${geom.fps || 24} fps)` : '';
        addSpec(t('Duration', 'Длительность'), `${sec} с${frames}`);
    }
    if (seed != null) {
        addSpec('Seed', seed, true);
    }
    if (steps != null) {
        addSpec(t('Steps', 'Шаги'), steps);
    }
    if (meta?.cfg != null) {
        addSpec('CFG', meta.cfg);
    }
    if (mode) {
        addSpec(t('Mode', 'Режим'), mode);
    }
    if (row?.created_at) {
        try {
            const dateStr = new Date(row.created_at).toLocaleString();
            addSpec(t('Created', 'Создано'), dateStr);
        } catch {}
    }

    specsSection.append(specsHead, specsGrid);
    body.append(specsSection);

    // Footer
    const footer = el('div', 'fv-media-info-footer');
    const doneBtn = el('button', 'fv-btn fv-btn-secondary', t('Close', 'Закрыть'));
    doneBtn.type = 'button';
    doneBtn.onclick = closeDialog;
    footer.append(doneBtn);
    dialog.append(footer);
}
