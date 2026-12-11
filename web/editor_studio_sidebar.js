// Unified Studio Left Sidebar for Edit Mode (Matching Create Mode / Screenshot 10)
import * as model from './editor_model.js?v=20261210-v72';
import { createEditorGenCard } from './editor_generation_card.js?v=20261210-v72';
import { createPromptEnhancer } from './prompt_enhance.js?v=20261119-v5';
import { icon } from './result_actions.js';
import { expandCast, pickReferenceRows, CONTINUE_PICTURES } from './cast_mention.js?v=20261209-v55';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

export function createEditorStudioSidebar(host, { state, t, actions, api, slots, node = null, panel = null }) {
    const sidebar = host || el('aside', 'fv-ed-studio-sidebar-host fv-controls');
    const scrollContainer = el('div', 'fv-ed-studio-sidebar-scroll');

    // ========================================================
    // 1. Describe your scene
    // ========================================================
    const promptSection = el('section', 'fv-section');
    const promptHead = el('div', 'fv-label');
    const promptLabel = el('span', null, t('Describe your scene', '描述画面'));
    promptHead.append(promptLabel);
    promptSection.append(promptHead);

    const enhancerNode = node || (panel?.comfyNode) || globalThis.app?.graph?._nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate') || {
        id: 'editor-studio',
        properties: {
            freevideo_prompt_versions: null
        }
    };
    if (enhancerNode && !enhancerNode.properties) enhancerNode.properties = {};

    // Initial prompt resolution: check enhancerNode saved versions first, then project/clip/node
    const savedVersions = enhancerNode?.properties?.freevideo_prompt_versions;
    let initialPrompt = '';
    if (savedVersions) {
        const sel = savedVersions.selected || (savedVersions.rewritten ? 'rewritten' : 'original');
        if (typeof savedVersions[sel] === 'string' && savedVersions[sel].trim()) {
            initialPrompt = savedVersions[sel];
        } else if (typeof savedVersions.rewritten === 'string' && savedVersions.rewritten.trim()) {
            initialPrompt = savedVersions.rewritten;
        } else if (typeof savedVersions.original === 'string' && savedVersions.original.trim()) {
            initialPrompt = savedVersions.original;
        }
    }
    if (!initialPrompt) {
        initialPrompt = (actions.genbarText ? actions.genbarText() : '')
            || state.rangeText
            || state.record?.tracks?.[0]?.clips?.find(c => c.text?.trim())?.text
            || panel?.text
            || (node?.widgets ? node.widgets.find(w => w.name === 'text')?.value : '')
            || '';
    }

    if (!enhancerNode.properties.freevideo_prompt_versions) {
        enhancerNode.properties.freevideo_prompt_versions = {
            enabled: true,
            original: initialPrompt,
            rewritten: '',
            selected: 'original',
            context: ''
        };
    } else if (enhancerNode.properties.freevideo_prompt_versions.enabled === undefined) {
        enhancerNode.properties.freevideo_prompt_versions.enabled = true;
    }

    // Textarea editor container
    const promptEditor = el('div', 'fv-prompt-editor');
    const textarea = el('textarea', 'fv-prompt-textarea');
    textarea.placeholder = t('Describe the scene… Type @ to reference media', '描述你想生成的画面，输入 @ 可引用素材');
    textarea.setAttribute('aria-label', t('Prompt', '提示词'));
    textarea.value = initialPrompt;

    let promptSaveTimer = null;
    let continuationInitialized = false;
    let lastContinuationClipId = null;
    let lastSubmittedPrompt = '';
    let lastSubmittedOriginal = '';
    function getCleanPromptVersions() {
        const v = enhancerNode?.properties?.freevideo_prompt_versions;
        if (!v || typeof v !== 'object') return null;
        const original = typeof v.original === 'string' ? v.original : textarea.value;
        const rewritten = typeof v.rewritten === 'string' ? v.rewritten : '';
        if (!textarea.value && !original && !rewritten) return null;
        return {
            enabled: v.enabled !== false,
            original,
            rewritten,
            selected: v.selected === 'rewritten' ? 'rewritten' : 'original',
            context: typeof v.context === 'string' ? v.context : ''
        };
    }
    function schedulePersistPrompt(immediate = false) {
        clearTimeout(promptSaveTimer);
        if (immediate) {
            actions.saveProjectPrompt?.(textarea.value, getCleanPromptVersions());
            return;
        }
        promptSaveTimer = setTimeout(() => {
            promptSaveTimer = null;
            actions.saveProjectPrompt?.(textarea.value, getCleanPromptVersions());
        }, 250);
    }

    // Two-way sync with genbar and state
    textarea.oninput = () => {
        if (enhancerNode?.widgets) {
            const w = enhancerNode.widgets.find(w => w.name === 'text');
            if (w) w.value = textarea.value;
        }
        state.setRangeText?.(textarea.value);
        actions.setGenbarText?.(textarea.value);
        actions.setNotesText?.(textarea.value);
        schedulePersistPrompt(false);
        if (enhancerNode?.id != null) {
            window.dispatchEvent(new CustomEvent('freevideo-reference-prompt', { detail: enhancerNode.id }));
        }
    };

    // Prompt tools with mention button (@) matching Screenshot 10
    const promptTools = el('div', 'fv-prompt-tools');
    const mentionBtn = el('button', 'fv-reference-trigger', '@');
    mentionBtn.type = 'button';
    mentionBtn.title = t('Reference media (@)', '引用素材 (@)');
    mentionBtn.onclick = () => {
        actions.openSidebarTab?.('work');
    };
    promptTools.append(mentionBtn);
    promptEditor.append(textarea, promptTools);

    let enhancer = null;
    try {
        enhancer = createPromptEnhancer({
            node: enhancerNode,
            input: textarea,
            editor: promptEditor,
            api,
            t,
            starter: '',
            prepare: text => {
                const graphNodes = node?.graph?._nodes || globalThis.app?.graph?._nodes || [];
                const mediaNode = (actions.findUpstream ? actions.findUpstream(node, 'media') : null)
                    || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia') : null);
                let assetRows = [];
                try {
                    const parsed = JSON.parse(mediaNode?.widgets?.find(w => w.name === 'assets')?.value || '[]');
                    if (Array.isArray(parsed)) assetRows = parsed;
                } catch {}
                const isCont = Boolean(slots?.isContinuationActive?.());
                const firstFile = (slots?.slotState?.first && !slots.slotState.first.isContinuation) ? (slots.slotState.first.file || null) : null;
                const lastFile = slots?.slotState?.last?.file || null;
                const active = isCont || (!firstFile && !lastFile);
                return expandCast(text, assetRows, { active, continued: isCont }).text;
            },
            onChange: () => {
                if (enhancerNode?.widgets) {
                    const w = enhancerNode.widgets.find(w => w.name === 'text');
                    if (w) w.value = textarea.value;
                }
                state.setRangeText?.(textarea.value);
                actions.setGenbarText?.(textarea.value);
                actions.setNotesText?.(textarea.value);
                schedulePersistPrompt(false);
                if (enhancerNode?.id != null) {
                    window.dispatchEvent(new CustomEvent('freevideo-reference-prompt', { detail: enhancerNode.id }));
                }
            },
            setText: (txt) => {
                textarea.value = txt || '';
                if (enhancerNode?.widgets) {
                    const w = enhancerNode.widgets.find(w => w.name === 'text');
                    if (w) w.value = textarea.value;
                }
                state.setRangeText?.(textarea.value);
                actions.setNotesText?.(textarea.value);
                schedulePersistPrompt(true);
                if (enhancerNode?.id != null) {
                    window.dispatchEvent(new CustomEvent('freevideo-reference-prompt', { detail: enhancerNode.id }));
                }
            },
            context: () => {
                let loras = [];
                const graphNodes = node?.graph?._nodes || globalThis.app?.graph?._nodes || [];
                const stack = (actions.findUpstream ? actions.findUpstream(node, 'loras') : null)
                    || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoLoRAStack' || n.comfyClass === 'FreeVideoLoRAStack' || n.widgets?.some(w => w.name === 'adapters')) : null);
                if (stack) {
                    try {
                        const raw = stack.widgets?.find(w => w.name === 'adapters')?.value || '[]';
                        const rows = JSON.parse(raw);
                        if (Array.isArray(rows)) loras = rows.filter(r => r && r.name && r.enabled !== false && Number(r.strength) !== 0);
                    } catch {}
                }
                const mediaNode = (actions.findUpstream ? actions.findUpstream(node, 'media') : null)
                    || (Array.isArray(graphNodes) ? graphNodes.find(n => n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia') : null);
                const refMedia = [];
                let rawAssetRows = [];
                if (mediaNode) {
                    try {
                        const rawAssets = mediaNode.widgets?.find(w => w.name === 'assets')?.value || '[]';
                        const assetRows = JSON.parse(rawAssets);
                        if (Array.isArray(assetRows)) {
                            rawAssetRows = assetRows;
                            for (const r of assetRows) {
                                if (!r || r.enabled === false || r.role !== 'reference' || !r.file) continue;
                                if (/^frame-\d+\.png$/i.test(r.file)) continue;
                                if (/\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(r.file)) continue;
                                const kind = /\.(mp4|webm|mov|mkv|m4v)$/i.test(r.file) ? 'video' : 'image';
                                refMedia.push({ file: r.file, role: 'reference', kind });
                            }
                        }
                    } catch {}
                }
                const firstFile = (slots?.slotState?.first && !slots.slotState.first.isContinuation) ? (slots.slotState.first.file || null) : null;
                const lastFile = slots?.slotState?.last?.file || null;
                const isCont = Boolean(slots?.isContinuationActive?.());
                const media = [];
                if (isCont) {
                    // Match cast_mention.js and comfy_media.py:continued() 1-to-1 so <Picture N> matches the exact images shown to the VLM.
                    const contImages = pickReferenceRows(rawAssetRows, true)
                        .filter(r => r?.file && !/^frame-\d+\.png$/i.test(r.file))
                        .map(r => ({ file: r.file, role: 'reference', kind: 'image' }));
                    if (contImages.length) {
                        media.push(...contImages);
                        if (lastFile && media.length < CONTINUE_PICTURES && !media.some(m => m.file === lastFile)) {
                            media.push({ file: lastFile, role: 'reference', kind: 'image' });
                        }
                    } else if (lastFile) {
                        media.push({ file: lastFile, role: 'last', kind: 'image' });
                    }
                } else if (firstFile || lastFile) {
                    if (firstFile) media.push({ file: firstFile, role: 'first', kind: 'image' });
                    if (lastFile) media.push({ file: lastFile, role: 'last', kind: 'image' });
                } else if (refMedia.length) {
                    media.push(...refMedia);
                }
                const contClip = isCont ? (slots?.getContinuationClip?.() || null) : null;
                const contMeta = contClip?.source ? actions.getSourceMeta?.(contClip.source) : null;
                const contVideo = contMeta?.output || (contClip?.source?.kind && contClip.source.kind !== 'import' ? contClip.source.id : '') || '';
                const prevPrompt = (contClip?.text || '').trim();
                return {
                    seconds: Number(state.record?.settings?.seconds || 10),
                    media: media.slice(0, 8),
                    loras,
                    ...(isCont ? { continued: true } : {}),
                    ...(isCont && contVideo ? { continuation_video: contVideo } : {}),
                    ...(isCont && prevPrompt ? { previous_prompt: prevPrompt } : {})
                };
            }
        });
        promptSection.append(enhancer.element);
    } catch (err) {
        console.warn('[FreeVideo] Could not initialize prompt enhancer in sidebar:', err);
        promptSection.append(promptEditor);
    }

    scrollContainer.append(promptSection);

    // ========================================================
    // 2. Start & End Slots
    // ========================================================
    if (slots && slots.element) {
        try {
            scrollContainer.append(slots.element);
        } catch (err) {
            console.warn('[FreeVideo] Error mounting slots in sidebar:', err);
        }
    }

    // ========================================================
    // 3. Frame & duration + Quality Card (GenCard)
    // ========================================================
    let genCard = null;
    try {
        genCard = createEditorGenCard({ state, t, actions, node, api, slots });
        if (genCard?.element) {
            scrollContainer.append(genCard.element);
        }
    } catch (err) {
        console.error('[FreeVideo] Error creating genCard:', err);
    }

    // ========================================================
    // 4. Split Generate preview button matching Create Mode
    // ========================================================
    const generateSection = el('div', 'fv-ed-sidebar-generate-section fv-runbar');
    const secondPassBtn = el('button', 'fv-sidebar-second-pass');
    secondPassBtn.type = 'button';
    secondPassBtn.hidden = true;
    const secondPassLabel = el('span', null, t('Run second pass', '继续二采'));
    secondPassBtn.append(icon('expand'), secondPassLabel);
    let secondPassSubmitting = false;
    secondPassBtn.onclick = async () => {
        if (secondPassBtn.disabled || secondPassSubmitting) return;
        const activePreview = actions.getActivePreviewClip?.();
        if (!activePreview?.clip || !activePreview.available) return;
        secondPassSubmitting = true;
        secondPassBtn.disabled = true;
        secondPassLabel.textContent = t('Starting second pass…', '正在启动二采…');
        try {
            await actions.runSecondPass?.(activePreview.clip.id);
        } catch (err) {
            console.warn('[FreeVideo] Sidebar runSecondPass error:', err);
        } finally {
            secondPassSubmitting = false;
            updateGenerateButtonState();
        }
    };
    const generateRow = el('div', 'fv-runrow');
    const generateBtn = el('button', 'fv-primary', t('Generate preview', '生成预览'));
    generateBtn.type = 'button';

    const cancelBtn = el('button', 'fv-cancel-btn fv-sidebar-cancel', t('Cancel', '取消'));
    cancelBtn.type = 'button';
    cancelBtn.hidden = true;
    cancelBtn.onclick = async () => {
        if (cancelBtn.disabled) return;
        cancelBtn.disabled = true;
        cancelBtn.textContent = t('Stopping…', '正在停止…');
        try {
            await actions.cancel?.();
        } catch (e) {
            console.warn('[FreeVideo] Error cancelling generation:', e);
        } finally {
            setTimeout(() => {
                updateGenerateButtonState();
            }, 800);
        }
    };

    function resetPromptForContinuation() {
        clearTimeout(promptSaveTimer);
        textarea.value = '';
        if (enhancerNode?.widgets) {
            const w = enhancerNode.widgets.find(w => w.name === 'text');
            if (w) w.value = '';
        }
        if (enhancerNode) {
            if (!enhancerNode.properties) enhancerNode.properties = {};
            const keepEnabled = enhancerNode.properties.freevideo_prompt_versions?.enabled !== false;
            enhancerNode.properties.freevideo_prompt_versions = {
                enabled: keepEnabled,
                original: '',
                rewritten: '',
                selected: 'original',
                context: ''
            };
        }
        state.setRangeText?.('');
        actions.setGenbarText?.('');
        actions.setNotesText?.('');
        enhancer?.sync?.();
        schedulePersistPrompt(true);
        if (enhancerNode?.id != null) {
            window.dispatchEvent(new CustomEvent('freevideo-reference-prompt', { detail: enhancerNode.id }));
        }
    }

    function isPromptFromPreviousClip(currentText, leftClip) {
        const cur = String(currentText || '').trim();
        if (!cur) return false;
        const clipTexts = new Set();
        if (lastSubmittedPrompt) clipTexts.add(lastSubmittedPrompt);
        if (lastSubmittedOriginal) clipTexts.add(lastSubmittedOriginal);
        if (leftClip?.text && String(leftClip.text).trim()) clipTexts.add(String(leftClip.text).trim());
        const clips = state.record?.tracks?.[0]?.clips || [];
        for (const c of clips) {
            if (c?.text && String(c.text).trim()) clipTexts.add(String(c.text).trim());
        }
        if (clipTexts.has(cur)) return true;
        const pv = enhancerNode?.properties?.freevideo_prompt_versions;
        const pvOrig = typeof pv?.original === 'string' ? pv.original.trim() : '';
        const pvRew = typeof pv?.rewritten === 'string' ? pv.rewritten.trim() : '';
        if (pvRew && clipTexts.has(pvRew) && cur === pvOrig) return true;
        if (pvOrig && clipTexts.has(pvOrig) && cur === pvRew) return true;
        return false;
    }

    let isGenerating = false;
    let runOptions = null;

    function updateGenerateButtonState() {
        if (generateBtn.disabled && generateBtn.textContent === t('Preparing…', '准备中…')) return;

        const generatingClip = state.record?.tracks?.[0]?.clips?.some(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));
        if (generatingClip || isGenerating || secondPassSubmitting) {
            secondPassBtn.hidden = true;
            if (runOptions) {
                runOptions.open = false;
                runOptions.hidden = true;
            }
            generateBtn.disabled = true;
            generateBtn.textContent = t('Generating…', '生成中…');
            generateBtn.title = t('A generation is already in progress', '正在生成中');
            cancelBtn.hidden = false;
            cancelBtn.disabled = false;
            cancelBtn.textContent = t('Cancel', '取消');
            return;
        }

        if (runOptions) runOptions.hidden = false;
        cancelBtn.hidden = true;
        cancelBtn.disabled = false;
        generateBtn.disabled = false;

        const selection = state.selection;
        const surrounding = actions.findSurroundingClips ? actions.findSurroundingClips() : { leftClip: null, rightClip: null };
        const leftClip = surrounding?.leftClip;
        const rightClip = surrounding?.rightClip;

        // True gap transition: only when selection is an actual gap between clips
        const isGap = selection?.kind === 'gap' && Boolean(leftClip && rightClip);
        const userCustomFirst = Boolean(slots?.slotState?.first?.isManual);
        const userClearedFirst = Boolean(slots?.isManualCleared?.('first'));
        const canNativeContinue = Boolean(leftClip && leftClip.source && leftClip.extend && (!leftClip.speed || leftClip.speed === 1) && !actions.isClipPreview?.(leftClip));
        const isContinue = Boolean(canNativeContinue && !isGap && !userCustomFirst && !userClearedFirst);
        const isLeadIn = (!leftClip && rightClip);
        genCard?.setContinuation?.(isContinue);

        textarea.placeholder = isContinue
            ? t('Describe what happens next… (previous clip frame & style are kept automatically)', '描述接下来发生什么…（自动衔接上一段画面与风格）')
            : t('Describe the scene… Type @ to reference media', '描述你想生成的画面，输入 @ 可引用素材');

        const contClipId = isContinue ? (leftClip?.id || null) : null;
        if (!continuationInitialized) {
            continuationInitialized = true;
            lastContinuationClipId = contClipId;
            if (contClipId && document.activeElement !== textarea && textarea.value.trim()
                && isPromptFromPreviousClip(textarea.value, leftClip)) {
                resetPromptForContinuation();
            }
        } else if (contClipId !== lastContinuationClipId) {
            const enteringNewCont = Boolean(contClipId);
            lastContinuationClipId = contClipId;
            if (enteringNewCont && document.activeElement !== textarea && textarea.value.trim()
                && isPromptFromPreviousClip(textarea.value, leftClip)) {
                resetPromptForContinuation();
            }
        }

        const activePreview = actions.getActivePreviewClip?.() || null;
        if (activePreview) {
            const s = state.record?.settings || {};
            const singlePassMode = !isContinue && (
                s.two_pass === false
                || s.quality === 'High'
                || s.quality === 'Max'
                || (s.base_steps != null && Number(s.base_steps) > 8)
            );
            const canRun = activePreview.available && !singlePassMode;
            secondPassBtn.hidden = false;
            secondPassBtn.disabled = !canRun;
            secondPassBtn.classList.toggle('fv-second-pass-unavailable', !canRun);
            secondPassLabel.textContent = !activePreview.available
                ? t('First pass expired', '一采缓存已失效')
                : t('Run second pass (full video)', '继续二采（完整画质）');
            secondPassBtn.title = !activePreview.available
                ? t('First-pass data was deleted for this preview. Generate a new preview to use Run second pass.', '该预览的一采数据已失效，请重新生成预览后再使用继续二采。')
                : singlePassMode
                    ? t('Run second pass is unavailable in High / Max (single-pass) mode. Switch Quality to Light or Medium.', 'High / Max 单次采样模式不可用，请切换到 Light 或 Medium。')
                    : t('Continue from this preview to the full-resolution video using its saved first pass.', '从这个预览继续生成全分辨率视频。');
        } else {
            secondPassBtn.hidden = true;
        }

        if (isGap) {
            generateBtn.textContent = t('Fill gap', 'Заполнить переход');
            generateBtn.title = t('Generate transition fill between surrounding clips', 'Сгенерировать переход между соседними клипами');
        } else if (isContinue) {
            const isPreview = state.record?.settings?.preview === true;
            generateBtn.textContent = isPreview
                ? t('Continue preview', 'Превью продолжения')
                : t('Continue video', 'Продолжить видео');
            generateBtn.title = isPreview
                ? t('Generate a fast first-pass preview of the continuation', 'Сгенерировать превью продолжения (1-й проход)')
                : t('Generate next section after previous video', 'Сгенерировать продолжение');
        } else if (isLeadIn) {
            generateBtn.textContent = t('Generate lead-in', 'Сгенерировать начало');
            generateBtn.title = t('Generate section leading into following video', 'Сгенерировать начало');
        } else {
            const isPreview = state.record?.settings?.preview === true && state.record?.settings?.two_pass !== false;
            generateBtn.textContent = isPreview ? t('Generate preview', 'Сгенерировать превью') : t('Generate video', 'Сгенерировать видео');
            generateBtn.title = '';
        }
    }
    runOptions = el('details', 'fv-run-options');
    const optionsToggle = el('summary');
    optionsToggle.title = t('Generation mode', '生成方式');
    optionsToggle.setAttribute('aria-label', optionsToggle.title);
    optionsToggle.append(el('span', 'fv-chevron'));

    const optionsPanel = el('div', 'fv-run-menu');
    optionsPanel.append(el('strong', null, t('Generation mode', '生成方式')));
    const modeButtons = [];
    for (const [id, label] of [['single', t('Single', '单次')], ['batch', t('Batch', '批量')], ['loop', t('Loop', '循环')]]) {
        const b = el('button', null, label);
        b.type = 'button';
        b.dataset.mode = id;
        if (id === 'single') b.setAttribute('aria-pressed', 'true');
        b.onclick = () => {
            modeButtons.forEach(btn => btn.removeAttribute('aria-pressed'));
            b.setAttribute('aria-pressed', 'true');
            runOptions.open = false;
        };
        modeButtons.push(b);
        optionsPanel.append(b);
    }
    runOptions.append(optionsToggle, optionsPanel);
    updateGenerateButtonState();

    const onDocClick = event => {
        if (!runOptions.contains(event.target)) runOptions.open = false;
    };
    document.addEventListener('click', onDocClick);

    async function triggerGeneration() {
        if (isGenerating) return;
        const generatingClip = state.record?.tracks?.[0]?.clips?.some(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));
        if (generatingClip) {
            updateGenerateButtonState();
            return;
        }
        isGenerating = true;
        try {
            if (runOptions) {
                runOptions.open = false;
                runOptions.hidden = true;
            }
            generateBtn.disabled = true;
            generateBtn.textContent = t('Preparing…', '准备中…');

            // 1. Run enhancement if enabled and wait for it to complete
            if (enhancer && typeof enhancer.beforeGenerate === 'function') {
                try {
                    await enhancer.beforeGenerate();
                } catch (e) {
                    console.warn('[FreeVideo] Enhancer beforeGenerate non-fatal:', e);
                }
            }

            // 2. Upload any pending local files from slots
            if (actions.ensureUploadedSlots) {
                await actions.ensureUploadedSlots();
            }

            // 3. Trigger generation from sidebar (switches to Preview only once job is accepted)
            const origDraft = String(enhancerNode?.properties?.freevideo_prompt_versions?.original || '').trim();
            const promptText = textarea.value.trim() || actions.genbarText?.() || '';
            const res = await actions.generateFromSidebar?.(promptText);
            if (!res?.cancelled) {
                lastSubmittedPrompt = promptText;
                lastSubmittedOriginal = origDraft;
            }
            if (res?.say && actions.notify && res.say !== t('Queued', '排队中')) {
                actions.notify(res.say);
            }
        } catch (err) {
            console.error('[FreeVideo] Sidebar generate error:', err);
            const msg = err?.said?.[0] || err?.message || '';
            if (msg && msg !== 'unsupported' && msg !== 'busy') {
                actions.notify?.(msg);
            }
            actions.setPreviewMode?.('main');
        } finally {
            isGenerating = false;
            generateBtn.disabled = false;
            updateGenerateButtonState();
        }
    }

    generateBtn.onclick = triggerGeneration;

    generateRow.append(generateBtn, runOptions);
    generateSection.append(secondPassBtn, generateRow, cancelBtn);

    // Host contains scrollContainer (scrollable controls) and generateSection (pinned button bar)
    if (host) {
        host.replaceChildren(scrollContainer, generateSection);
        host.scrollTop = 0;
    }

    let syncSlotsTimer = null;
    const unsubscribeState = state.subscribe(event => {
        if (event.type === 'selection' || event.type === 'record') {
            updateGenerateButtonState();
            actions.syncSlots?.();
        } else if (event.type === 'playhead') {
            clearTimeout(syncSlotsTimer);
            syncSlotsTimer = setTimeout(() => {
                updateGenerateButtonState();
                actions.syncSlots?.();
            }, 120);
        }

        if (document.activeElement === textarea) return;

        if (event.type === 'selection') {
            // Keep generation prompt decoupled from timeline clip selection
            if (state.selection?.kind === 'range') {
                if (!textarea.value.trim() && state.rangeText != null) {
                    textarea.value = state.rangeText;
                    enhancer?.sync?.();
                }
            }
        }
    });

    // Register action to set sidebar prompt from outside (e.g. Media Info dialog)
    actions.setSidebarPrompt = (text) => {
        textarea.value = text || '';
        if (enhancerNode?.widgets) {
            const w = enhancerNode.widgets.find(w => w.name === 'text');
            if (w) w.value = textarea.value;
        }
        state.setRangeText?.(textarea.value);
        actions.setGenbarText?.(textarea.value);
        enhancer?.sync?.();
        schedulePersistPrompt(true);
        if (enhancerNode?.id != null) {
            window.dispatchEvent(new CustomEvent('freevideo-reference-prompt', { detail: enhancerNode.id }));
        }
    };

    const onReferencePrompt = (e) => {
        if (enhancerNode?.id != null && String(e.detail) === String(enhancerNode.id)) {
            if (document.activeElement === textarea) return;
            const nodeText = enhancerNode.widgets?.find(w => w.name === 'text')?.value;
            if (nodeText != null && textarea.value !== nodeText) {
                textarea.value = nodeText;
                state.setRangeText?.(textarea.value);
                actions.setGenbarText?.(textarea.value);
                schedulePersistPrompt(false);
            }
            enhancer?.sync?.();
        }
    };
    window.addEventListener('freevideo-reference-prompt', onReferencePrompt);
    const onSettingsChange = () => updateGenerateButtonState();
    window.addEventListener('freevideo-settings-change', onSettingsChange);

    return {
        element: sidebar,
        openTab() {},
        setPrompt(text, force = false) {
            if ((force || document.activeElement !== textarea) && text != null && (force || text !== textarea.value)) {
                textarea.value = text;
                if (enhancerNode?.widgets) {
                    const w = enhancerNode.widgets.find(w => w.name === 'text');
                    if (w) w.value = textarea.value;
                }
                state.setRangeText?.(textarea.value);
                enhancer?.sync?.();
            }
        },
        setProjectPrompt(text, savedVersions = null) {
            clearTimeout(promptSaveTimer);
            continuationInitialized = false;
            lastContinuationClipId = null;
            lastSubmittedPrompt = '';
            lastSubmittedOriginal = '';
            const cleanText = typeof text === 'string' ? text : '';
            textarea.value = cleanText;
            if (enhancerNode?.widgets) {
                const w = enhancerNode.widgets.find(w => w.name === 'text');
                if (w) w.value = cleanText;
            }
            if (enhancerNode) {
                if (!enhancerNode.properties) enhancerNode.properties = {};
                const keepEnabled = enhancerNode.properties.freevideo_prompt_versions?.enabled !== false;
                if (savedVersions && typeof savedVersions === 'object') {
                    enhancerNode.properties.freevideo_prompt_versions = {
                        enabled: savedVersions.enabled !== false,
                        original: typeof savedVersions.original === 'string' ? savedVersions.original : cleanText,
                        rewritten: typeof savedVersions.rewritten === 'string' ? savedVersions.rewritten : '',
                        selected: savedVersions.selected === 'rewritten' ? 'rewritten' : 'original',
                        context: typeof savedVersions.context === 'string' ? savedVersions.context : ''
                    };
                } else {
                    enhancerNode.properties.freevideo_prompt_versions = {
                        enabled: keepEnabled,
                        original: cleanText,
                        rewritten: '',
                        selected: 'original',
                        context: ''
                    };
                }
            }
            state.setRangeText?.(cleanText);
            actions.setGenbarText?.(cleanText);
            enhancer?.sync?.();
            // Ensure textarea displays the restored text even if versions matched
            const v = enhancerNode?.properties?.freevideo_prompt_versions;
            const displayed = (v && v.selected === 'rewritten' && v.rewritten) ? v.rewritten : cleanText;
            textarea.value = displayed;
            if (enhancerNode?.widgets) {
                const w = enhancerNode.widgets.find(w => w.name === 'text');
                if (w) w.value = displayed;
            }
        },
        getProjectPromptState() {
            return {
                prompt: textarea.value,
                prompt_versions: getCleanPromptVersions()
            };
        },
        getPrompt() {
            return textarea.value;
        },
        update() {
            try {
                updateGenerateButtonState();
            } catch (err) {
                console.warn('[FreeVideo] Error updating generate button state:', err);
            }
            try {
                genCard?.update?.();
            } catch (err) {
                console.warn('[FreeVideo] Error updating genCard:', err);
            }
            try {
                slots?.sync?.();
            } catch (err) {
                console.warn('[FreeVideo] Error syncing slots in sidebar update:', err);
            }
        },
        dispose() {
            clearTimeout(syncSlotsTimer);
            clearTimeout(promptSaveTimer);
            window.removeEventListener('freevideo-reference-prompt', onReferencePrompt);
            window.removeEventListener('freevideo-settings-change', onSettingsChange);
            document.removeEventListener('click', onDocClick);
            unsubscribeState?.();
            try { genCard?.dispose?.(); } catch {}
            try { slots?.dispose?.(); } catch {}
            try { enhancer?.dispose?.(); } catch {}
        }
    };
}
