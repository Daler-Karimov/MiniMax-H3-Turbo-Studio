import {createLanAccess} from './lan_access.js';
import {createEditorText} from './editor_text.js?v=20261210-v72';
import {isNetworkTypeError, connectionLostText} from './browser_extension.js';
import {createToolbarMore} from './editor_toolbar_more.js';
import {isText} from './editor_text_model.js?v=20261210-v72';
import {viewSwitch, viewChanged} from './view_navigation.js?v=20261210-v72';
import {wordmark} from './wordmark.js';
import {openSetup} from './setup.js';
import {feedbackButton} from './feedback.js';
import {issueButton} from './issue_button.js';
import * as model from './editor_model.js?v=20261210-v72';
import {discardEmptyEdit, hiddenEmptyEdit, deleteEditText} from './editor_lifecycle.js';
import {createEditorState} from './editor_state.js?v=20261210-v72';
import {createEditorStore, sourceKey, mediaURL} from './editor_store.js?v=20261210-v72';
import {generationSize, continuedSize} from './editor_generation.js';
import {createEditorLibrary} from './editor_library.js?v=20261210-v72';
import {createEditorPlayer} from './editor_player.js?v=20261210-v72';
import {createEditorTransport, registerEditorShortcuts} from './editor_transport.js?v=20261210-v72';
import {createAdjustPanel} from './editor_adjust.js?v=20261210-v72';
import {createAdjustPicture} from './editor_adjust_picture.js?v=20261210-v72';
import {createEditorSlots} from './editor_slots.js?v=20261209-v60';
import {createEditorPreviewView} from './editor_preview_view.js?v=20261210-v72';
import {createEditorStudioSidebar} from './editor_studio_sidebar.js?v=20261210-v72';
import {upscaleOf} from './sampling_effort.js?v=20261207-v46';
import {showMediaInfo} from './media_info_dialog.js?v=20261121-v24';
import {pictureSession} from './editor_picture_session.js?v=20261210-v72';
import {createPlayerColorControl, defaultTwoPassColor, hasColorAdjust, isTwoPassVideoMeta, colorToPictureFields} from './editor_color.js?v=20261210-v72';
import {createPictureTools} from './editor_frame.js?v=20261210-v72';
import {openExportDialog} from './editor_export_dialog.js?v=20261210-v72';
import {createAudioIntegration, handleAudioShortcut, AUDIO_SHORTCUTS} from './editor_audio.js?v=20261210-v72';
import {createSpeedComponent, readSpeedAudioSamples, handleSpeedKey, speedShortcuts} from './editor_speed.js?v=20261210-v72';
import {createEditorGenbar, loadEditorComponents, editorBlockStates, blockMessages} from './editor_genbar.js?v=20261210-v72';
import {createProgressConnection} from './progress_connection.js';
import {createSelectionActions, deletionStatus, isMultiple, isTyping, playheadIds, removableGaps, removeGaps} from './editor_select.js?v=20261210-v72';
import {isolateDialogKeys, topDialog} from './dialog_keys.js';
import {createBlockNotes, describedTrack} from './editor_notes.js?v=20261210-v72';
import {createFirstRunGuide} from './first_run_guide.js';
import {SHOWCASE_SCENE} from './entry_showcase.js';
import {createEditorFailures} from './editor_failure.js?v=20261210-v72';
import {fitEditorHeader} from './editor_header_fit.js';
import {optionalText, clonePrompt} from './optional_inputs.js';
import {outputNotWritable} from './error_panel.js';
import {repairAction} from './repair_hint.js';
import {expandCast} from './cast_mention.js?v=20261209-v55';
import {confirmLoraWarningsModal} from './lora_advisor.js?v=20261210-v64';
import {uploadMedia} from './media_upload.js';
import {captureVideoFrame} from './frame_extractor.js?v=20261121-v24';
const editorStyles = Promise.all(['result_actions.css', 'studio.css', 'sampling_effort.css', 'editor.css', 'editor_studio.css', 'editor_slots.css', 'editor_expand.css', 'editor_tracks.css', 'editor_frame.css', 'editor_adjust.css', 'editor_adjust_picture.css', 'editor_preview_picture.css', 'editor_select.css', 'editor_menu.css', 'editor_text.css', 'editor_notes.css', 'editor_transport.css'].map(name => {
    const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL(name + '?v=20261210-v72', import.meta.url).href;
    const ready = 'sheet' in style ? new Promise(resolve => { style.onload = style.onerror = resolve; }) : Promise.resolve();
    document.head.append(style); return ready;
}));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const language = () => new URLSearchParams(location.search).get('freevideo_lang') || navigator.language;
// Shared by error() and actions.reasonText: one sentence naming the failed step.
export function editorErrorText(value, t = en => en) {
    if (isNetworkTypeError(value) || isNetworkTypeError(value?.detail)) return connectionLostText(t);
    // The worker's own "FreeVideo generation failed (exit 1)" header names nothing the user can act on.
    const oneLine = value => typeof value === 'string' ? value.trim().split(/[\r\n]+/).find(line => line.trim() && !/^\s*FreeVideo generation failed(?: \(exit -?\d+\))?\s*$/.test(line))?.trim() || '' : '';
    const detail = value?.detail || (value?.error && typeof value.error === 'object' ? value.error : value);
    let raw = [detail?.response?.error?.message, detail?.response?.error, detail?.response?.message,
        detail?.exception_message, detail?.message, value?.error?.message, value?.error, value].map(oneLine).find(Boolean) || '';

    // Unpack ComfyUI custom validation errors / JSON envelopes if present
    if (typeof raw === 'string' && (raw.includes('"errors"') || /validation failed/i.test(raw))) {
        const jsonMatch = raw.match(/\{[\s\S]*"errors"[\s\S]*\}/);
        if (jsonMatch) {
            try {
                const data = JSON.parse(jsonMatch[0]);
                if (Array.isArray(data.errors) && data.errors.length) {
                    const unique = new Set();
                    for (const err of data.errors) {
                        let d = err.details || err.message || '';
                        const dashIdx = d.indexOf(' - ');
                        if (dashIdx !== -1) d = d.slice(dashIdx + 3).trim();
                        if (d) unique.add(d);
                    }
                    if (unique.size > 0) raw = Array.from(unique).join('; ');
                }
            } catch {}
        }
        raw = raw.replace(/^Prompt (?:outputs )?failed validation;?\s*/i, '').trim();
    }

    if (/Second-pass steps must be an integer/i.test(raw)) {
        raw = t('Second-pass steps must be an integer between 1 and 31.', 'РЁР°РіРё РІС‚РѕСЂРѕРіРѕ РїСЂРѕС…РѕРґР° РґРѕР»Р¶РЅС‹ Р±С‹С‚СЊ С‡РёСЃР»РѕРј РѕС‚ 1 РґРѕ 31.');
    } else if (/First-pass steps must be an integer/i.test(raw)) {
        raw = t('First-pass steps must be an integer between 1 and 32.', 'РЁР°РіРё РїРµСЂРІРѕРіРѕ РїСЂРѕС…РѕРґР° РґРѕР»Р¶РЅС‹ Р±С‹С‚СЊ С‡РёСЃР»РѕРј РѕС‚ 1 РґРѕ 32.');
    } else if (/Two-pass generation must be a boolean/i.test(raw)) {
        raw = t('Two-pass setting must be enabled or disabled.', 'РџР°СЂР°РјРµС‚СЂ РґРІРѕР№РЅРѕРіРѕ РїСЂРѕС…РѕРґР° РґРѕР»Р¶РµРЅ Р±С‹С‚СЊ РІРєР»СЋС‡РµРЅ РёР»Рё РІС‹РєР»СЋС‡РµРЅ.');
    } else if (/Unknown media request fields/i.test(raw)) {
        raw = t('Unknown media format. Re-select the frame.', 'РќРµРІРµСЂРЅС‹Р№ С„РѕСЂРјР°С‚ РјРµРґРёР°С„Р°Р№Р»Р°. Р’С‹Р±РµСЂРёС‚Рµ РєР°РґСЂ Р·Р°РЅРѕРІРѕ.');
    } else if (/Use the Media panel or direct media\/conditioning sockets/i.test(raw)) {
        raw = t('Duplicate media inputs. Remove extra images.', 'Р”СѓР±Р»РёСЂРѕРІР°РЅРёРµ РІС…РѕРґРЅС‹С… РјРµРґРёР°С„Р°Р№Р»РѕРІ. РЈРґР°Р»РёС‚Рµ Р»РёС€РЅРёРµ РёР·РѕР±СЂР°Р¶РµРЅРёСЏ.');
    }

    const whole = (() => { try { return JSON.stringify(value?.detail ?? value?.error ?? value ?? '').slice(0, 65536); } catch { return ''; } })();
    const code = value?.code || detail?.code || value?.reason || detail?.reason || raw;
    const node = oneLine(detail?.node_type), step = `${value?.phase || ''} ${value?.stage || ''} ${node}`;
    const part = Number.isInteger(value?.index) ? value.index + 1 : null;
    const generating = part ? t(`Generating part ${part}`, `Р“РµРЅРµСЂР°С†РёСЏ С‡Р°СЃС‚Рё ${part}`) : t('Generation', 'Р“РµРЅРµСЂР°С†РёСЏ');
    const stage = /encod|зј–з Ѓ/i.test(step) ? t('Preparing', 'РџРѕРґРіРѕС‚РѕРІРєР° Рє РіРµРЅРµСЂР°С†РёРё') : /decod|и§Јз Ѓ/i.test(step) ? t('Making the video', 'РЎР±РѕСЂРєР° РІРёРґРµРѕ')
        : /load|model|еЉ иЅЅ/i.test(step) ? t('Loading the model', 'Р—Р°РіСЂСѓР·РєР° РјРѕРґРµР»Рё') : generating;
    if (code === 'gpu_memory' || /out of memory|cuda.*memory|жѕе­дёЌи¶і|жѕе­дёЌе¤џ/i.test(raw))
        return t(`${stage}: not enough GPU memory.`, `${stage}: РЅРµРґРѕСЃС‚Р°С‚РѕС‡РЅРѕ РІРёРґРµРѕРїР°РјСЏС‚Рё.`);
    const known = {
        chain_part_too_short: t('Each continued part needs at least 10 seconds.', 'РљР°Р¶РґР°СЏ СЃР»РµРґСѓСЋС‰Р°СЏ С‡Р°СЃС‚СЊ РґРѕР»Р¶РЅР° РґР»РёС‚СЊСЃСЏ РЅРµ РјРµРЅРµРµ 10 СЃРµРєСѓРЅРґ.'),
        chain_too_long: t('A video can have up to 5 parts.', 'Р’РёРґРµРѕ РјРѕР¶РµС‚ СЃРѕРґРµСЂР¶Р°С‚СЊ РЅРµ Р±РѕР»РµРµ 5 С‡Р°СЃС‚РµР№.'),
        too_long: t('This part is longer than the maximum length. Shorten it and try again.', 'Р”Р»РёС‚РµР»СЊРЅРѕСЃС‚СЊ С‡Р°СЃС‚Рё РїСЂРµРІС‹С€Р°РµС‚ РґРѕРїСѓСЃС‚РёРјС‹Р№ РјР°РєСЃРёРјСѓРј. РЈРєРѕСЂРѕС‚РёС‚Рµ РµРµ Рё РїРѕРїСЂРѕР±СѓР№С‚Рµ СЃРЅРѕРІР°.'),
        missing_node: t('Generation is not ready. Restart FreeVideo.', 'Р“РµРЅРµСЂР°С†РёСЏ РЅРµ РіРѕС‚РѕРІР°. РџРµСЂРµР·Р°РїСѓСЃС‚РёС‚Рµ FreeVideo.'),
        chain_missing: t('Generation could not start. Choose "Generate" again.', 'РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РїСѓСЃС‚РёС‚СЊ РіРµРЅРµСЂР°С†РёСЋ. РќР°Р¶РјРёС‚Рµ В«РЎРіРµРЅРµСЂРёСЂРѕРІР°С‚СЊВ» СЃРЅРѕРІР°.'),
        result_mismatch: t('Could not read the result. Choose "Generate" again.', 'РќРµ СѓРґР°Р»РѕСЃСЊ РїСЂРѕС‡РёС‚Р°С‚СЊ СЂРµР·СѓР»СЊС‚Р°С‚. РџРѕРїСЂРѕР±СѓР№С‚Рµ СЃРіРµРЅРµСЂРёСЂРѕРІР°С‚СЊ СЃРЅРѕРІР°.'),
        no_material: t('The media this part uses is missing. Import it again from the library.', 'РСЃС…РѕРґРЅС‹Рµ РјРµРґРёР°С„Р°Р№Р»С‹ РЅРµ РЅР°Р№РґРµРЅС‹. РРјРїРѕСЂС‚РёСЂСѓР№С‚Рµ РёС… Р·Р°РЅРѕРІРѕ.'),
    };
    if (known[code]) return known[code];
    if (outputNotWritable(whole))
        return t('The output folder cannot be written to, so the video was not saved. Check that the folder can be written to, then retry.', 'РџР°РїРєР° РґР»СЏ СЃРѕС…СЂР°РЅРµРЅРёСЏ РЅРµРґРѕСЃС‚СѓРїРЅР° РґР»СЏ Р·Р°РїРёСЃРё. РџСЂРѕРІРµСЂСЊС‚Рµ РїСЂР°РІР° Рё РїРѕРІС‚РѕСЂРёС‚Рµ РїРѕРїС‹С‚РєСѓ.');
    if (/manifest\.json/i.test(whole) && /No such file|not found|Errno 2\b|FileNotFoundError/i.test(whole))
        return t('The model is not fully installed. ', 'РњРѕРґРµР»СЊ РЅРµ СѓСЃС‚Р°РЅРѕРІР»РµРЅР° РїРѕР»РЅРѕСЃС‚СЊСЋ. ') + t(...repairAction());
    if (['model_missing', 'missing_model', 'model_not_found'].includes(code) || /(?:model|checkpoint|жЁЎећ‹).*(?:not found|missing|дёЌе­ењЁ|зјєе¤±)/i.test(raw))
        return t(`Loading the model failed: ${raw || code}`, `РћС€РёР±РєР° Р·Р°РіСЂСѓР·РєРё РјРѕРґРµР»Рё: ${raw || code}`);
    if (['timeout', 'timed_out', 'generation_timeout'].includes(code) || /timed?\s*out|timeout|и¶…ж—¶/i.test(raw))
        return t(`${stage} timed out. Try again.`, `${stage}: РІСЂРµРјСЏ РѕР¶РёРґР°РЅРёСЏ РёСЃС‚РµРєР»Рѕ. РџРѕРїСЂРѕР±СѓР№С‚Рµ СЃРЅРѕРІР°.`);
    const received = raw || (/^[a-z_]+$/.test(code) ? '' : code);
    return received ? t(`${generating} failed: ${received}`, `${generating} РЅРµ СѓРґР°Р»РѕСЃСЊ: ${received}`)
        : t(`${generating} failed. Try again.`, `${generating} РЅРµ СѓРґР°Р»РѕСЃСЊ, РїРѕРїСЂРѕР±СѓР№С‚Рµ РµС‰Рµ СЂР°Р·.`);
}
function exportErrorText(value, t) {
    if (isNetworkTypeError(value)) return connectionLostText(t);
    const message = [value?.response?.error?.message, value?.response?.error, value?.response?.message, value?.message]
        .find(text => typeof text === 'string' && text.trim() && text !== 'editor_request')?.trim().split(/[\r\n]+/)[0];
    // A bare status code means nothing to the user; the server's own words do.
    return message ? t(`Export failed: ${message}`, `еЇје‡єж—¶е‡єй”™пјљ${message}`) : t('Export failed. Try again.', 'еЇје‡єж—¶е‡єй”™пјЊиЇ·е†ЌиЇ•дёЂж¬ЎгЂ‚');
}
// The save route's own messages are internal English, so only a full disk or server rejection is named.
function saveErrorText(value, t) {
    if (value?.reason === 'disk_full') return t('Saving changes failed: the disk is full. Free some space, then export again.', '保存改动时出错：磁盘空间不够，空出空间后再导出。');
    if (value?.status === 400) return t('Changes could not be saved (HTTP 400). Restart FreeVideo/ComfyUI and reload the page so the backend supports the new tracks.', '无法保存改动（HTTP 400）。请重启 FreeVideo/ComfyUI 并刷新页面以支持新轨道。');
    return t('Saving changes failed. Please try again.', '保存改动时出错，请重试。');
}
function restoreGeneration(record, before, prepared) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const entries = value => new Map(value.tracks.flatMap(track => track.clips.map(clip => [clip.id, {track: track.id, clip}])));
    const originals = entries(before), submitted = entries(prepared), current = entries(record), restore = new Map();
    const changed = new Set([...originals.keys(), ...submitted.keys()].filter(id => !same(originals.get(id), submitted.get(id))));
    for (const id of changed) if (same(current.get(id), submitted.get(id))) restore.set(id, originals.get(id));
    const next = {...record, tracks: record.tracks.map(track => ({...track, clips: [
        ...track.clips.filter(clip => !restore.has(clip.id)),
        ...[...restore.values()].filter(value => value?.track === track.id).map(value => value.clip),
    ].sort((a, b) => a.start - b.start)})).filter(track => track.clips.length || before.tracks.some(old => old.id === track.id) || !prepared.tracks.some(old => old.id === track.id))};
    for (const key of new Set([...Object.keys(before), ...Object.keys(prepared)])) {
        if (['tracks', 'id', 'revision', 'serial'].includes(key) || same(before[key], prepared[key]) || !same(record[key], prepared[key])) continue;
        if (Object.hasOwn(before, key)) next[key] = before[key]; else delete next[key];
    }
    return next;
}
const icon = path => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('fv-ed-glyph'); const line = document.createElementNS(svg.namespaceURI, 'path'); line.setAttribute('d', path); svg.append(line); return svg; };
function basicBlockProgress(clipId, clipElement, t = en => en) {
    const element = el('div', 'fv-ed-basic-progress'), water = el('div', 'fv-ed-basic-water'), percent = el('span', 'fv-ed-basic-percent');
    element.append(water, percent);
    let level = 0, run = null;
    return {element, update(value) {
        if (value.run && value.run !== run) { level = 0; run = value.run; }
        element.dataset.state = value.state;
        const fraction = level = value.state === 'waiting' ? 0 : Math.max(level, Math.max(0, Math.min(1, value.fraction || 0))); water.style.height = `${fraction * 100}%`;
        const queued = value.state === 'waiting' && !!value.queued;
        element.dataset.queued = queued ? 'true' : 'false';
        percent.textContent = queued ? t('Queued', 'жЋ’йџдё­') : `${Math.floor(fraction * 100 + 1e-8)}%`;
        percent.hidden = (value.state !== 'generating' && !queued) || clipElement.dataset.track !== 'v1' || clipElement.getBoundingClientRect().width < 44;
        water.hidden = value.state !== 'generating';
    }, dispose() { element.remove(); }};
}
let opened, lastDraft = null;
const editorViews = new Map(), viewPrefix = 'fv-editor-view:', usedPrefix = 'fv-editor-used:';

// A pending ComfyUI node listens on document, including above sibling dialogs
// and during native library drags. Suspend the canvas, preserving its placement
// state and handlers so returning to Nodes can finish the same gesture.
export function suspendCanvasPointer(canvas) {
    if (!canvas) return () => {};
    const saved = [];
    for (const name of ['processMouseMove', 'processMouseDown', 'processMouseUp', 'processMouseWheel', 'processMouseCancel']) {
        if (typeof canvas[name] !== 'function') continue;
        const descriptor = Object.getOwnPropertyDescriptor(canvas, name), blocked = () => {};
        saved.push({name, descriptor, blocked}); canvas[name] = blocked;
    }
    const pan = canvas._autoPan;
    pan?.stop();
    return () => {
        for (const {name, descriptor, blocked} of saved) if (canvas[name] === blocked) {
            if (descriptor) Object.defineProperty(canvas, name, descriptor);
            else delete canvas[name];
        }
        if (pan && canvas._autoPan === pan && canvas.state?.ghostNodeId != null) pan.start();
    };
}

// `components` replaces the optional progress module (see loadEditorComponents); tests also pass their generation stand-in here.
export function openEditor({api, app, from = null, panel = {}, components: given = undefined, onView = view => viewChanged(view)}) {
    if (opened) {
        const dialog = opened.element;
        const upper = topDialog();
        if (upper !== dialog && !dialog.contains(upper) && upper?.querySelector('.fv-view-switch')) {
            // Re-enter the native modal top layer and keep keyboard routing in
            // the same order. The restored editor and other views stay alive.
            if (dialog.open) dialog.close();
            dialog.parentNode.append(dialog); dialog.showModal();
        }
        dialog.focus();
        return opened;
    }
    let comfyNode = (panel.comfyNode && typeof panel.comfyNode === 'object') ? panel.comfyNode : null;
    if (!comfyNode && panel.node != null) {
        comfyNode = globalThis.app?.graph?._nodes?.find(n => n.id === panel.node || String(n.id) === String(panel.node)) || null;
    }
    if (!comfyNode) {
        comfyNode = globalThis.app?.graph?._nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate') || null;
    }

    function getLoraStackNode() {
        if (comfyNode) {
            const input = comfyNode.inputs?.find(i => i.name === 'loras');
            const links = comfyNode.graph?.links;
            const link = input?.link != null ? (links?.get?.(input.link) ?? links?.[input.link]) : null;
            if (link) {
                const originId = link.origin_id ?? link[1];
                const upNode = comfyNode.graph?.getNodeById?.(originId);
                if (upNode) return upNode;
            }
        }
        const nodes = comfyNode?.graph?._nodes || globalThis.app?.graph?._nodes || [];
        return nodes.find(n => n?.widgets?.some?.(w => w.name === 'adapters')) || null;
    }

    function ensureLoraStackNode() {
        const existing = getLoraStackNode();
        if (existing) return existing;
        const graph = comfyNode?.graph || globalThis.app?.graph;
        const LiteGraph = globalThis.LiteGraph;
        const slot = comfyNode?.inputs?.findIndex(i => i.name === 'loras') ?? -1;
        if (!comfyNode || !graph || slot < 0 || !LiteGraph?.registered_node_types?.FreeVideoLoRAStack) return null;
        const stack = LiteGraph.createNode('FreeVideoLoRAStack');
        stack.properties = { ...(stack.properties || {}), freevideo_creation_lora: { node: graph.last_node_id, link: graph.last_link_id } };
        stack.pos = [(comfyNode.pos?.[0] ?? 0) - 500, (comfyNode.pos?.[1] ?? 0) + (comfyNode.size?.[1] ?? 400) - 240];
        graph.add(stack);
        stack.connect(0, comfyNode, slot);
        graph.change?.();
        return stack;
    }

    function removePanelLoraStack(loraStack) {
        const counters = loraStack?.properties?.freevideo_creation_lora;
        const graph = loraStack?.graph || comfyNode?.graph || globalThis.app?.graph;
        if (!counters || !graph) return false;
        const id = loraStack.id;
        graph.remove(loraStack);
        if (Number(graph.last_node_id) === Number(id)) {
            graph.last_node_id = counters.node;
            graph.last_link_id = counters.link;
        }
        graph.change?.();
        return true;
    }

    function getMediaNode() {
        if (comfyNode) {
            const input = comfyNode.inputs?.find(i => i.name === 'media');
            const links = comfyNode.graph?.links;
            const link = input?.link != null ? (links?.get?.(input.link) ?? links?.[input.link]) : null;
            if (link) {
                const originId = link.origin_id ?? link[1];
                const upNode = comfyNode.graph?.getNodeById?.(originId);
                if (upNode) return upNode;
            }
        }
        const nodes = comfyNode?.graph?._nodes || globalThis.app?.graph?._nodes || [];
        return nodes.find(n => n?.type === 'FreeVideoMedia' || n?.comfyClass === 'FreeVideoMedia') || null;
    }

    async function inputFileExists(relPath) {
        if (!relPath || typeof relPath !== 'string' || !api?.fetchApi) return true;
        const clean = relPath.replace(/\\/g, '/').trim();
        if (!clean || clean.startsWith('FreeVideo/')) return false;
        const split = clean.lastIndexOf('/');
        const qs = new URLSearchParams({
            filename: clean.slice(split + 1),
            subfolder: split < 0 ? '' : clean.slice(0, split),
            type: 'input',
        });
        try {
            const resp = await api.fetchApi('/view?' + qs.toString(), { method: 'HEAD', signal: AbortSignal.timeout(4000) });
            if (resp.ok) return true;
            if (resp.status === 404 || resp.status === 410) return false;
            return true;
        } catch {
            return true;
        }
    }

    async function filterExistingInputAssets(rows) {
        if (!Array.isArray(rows) || !rows.length) return [];
        const checks = await Promise.all(rows.map(async row => {
            if (!row || typeof row !== 'object' || !row.file) return false;
            if (row.enabled === false) return true;
            return await inputFileExists(row.file);
        }));
        return rows.filter((_, i) => checks[i]);
    }

    function readCleanMediaAssets() {
        try {
            const mediaNode = getMediaNode();
            const raw = mediaNode?.widgets?.find(w => w.name === 'assets')?.value;
            if (!raw) return '[]';
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return '[]';
            const clean = parsed.filter(a => a && typeof a === 'object' && a.file && !/^frame-\d+\.png$/i.test(a.file));
            return JSON.stringify(clean);
        } catch {
            return '[]';
        }
    }

    const t = (en, zh) => String(language()).toLowerCase().startsWith('zh') ? zh : en;
    const returnFocus = document.activeElement;
    const even = value => Math.max(2, Math.floor(value / 2) * 2);
    const initial = ({blank = false} = {}) => {
        const s = blank
            ? {
                two_pass: true,
                base_steps: 8,
                refine_steps: 3,
                step_cache: 'none',
                upscale_factor: '1.2',
                quality: 'Medium',
                preview: false,
                adapters: '[]',
                media_assets: '[]',
                prompt: '',
                prompt_versions: null,
            }
            : {
                ...(panel.settings || {}),
                adapters: '[]',
                media_assets: '[]',
                prompt: '',
                prompt_versions: null,
            };
        return model.emptyProject({
            width: even(panel.width || 1344),
            height: even(panel.height || 768),
            settings: s,
            name: t('Untitled edit', '未命名剪辑')
        });
    };
    const state = createEditorState(initial());
    let disposed = false, suppressSave = false, savedContent = '', initializing = true, restoringProject = false, switching = false;

    const CREATE_NODE_WIDGETS = ['width', 'height', 'base_steps', 'refine_steps', 'two_pass', 'preview', 'step_cache', 'upscale_factor', 'seconds', 'seed', 'control_after_generate', 'text'];
    const CREATE_NODE_PROPS = ['freevideo_aspect', 'freevideo_pixels', 'freevideo_seconds', 'freevideo_single', 'freevideo_block_seconds'];
    let createSnapshot = null;
    function captureCreateSnapshot() {
        if (createSnapshot) return;
        const widgets = {};
        for (const name of CREATE_NODE_WIDGETS) {
            const w = comfyNode?.widgets?.find(x => x.name === name);
            if (w) widgets[name] = w.value;
        }
        const props = {};
        for (const key of CREATE_NODE_PROPS) {
            if (comfyNode?.properties && Object.prototype.hasOwnProperty.call(comfyNode.properties, key)) {
                props[key] = comfyNode.properties[key];
            }
        }
        const loraStack = getLoraStackNode();
        const loraW = loraStack?.widgets?.find(w => w.name === 'adapters');
        const mediaNode = getMediaNode();
        const mediaW = mediaNode?.widgets?.find(w => w.name === 'assets');
        createSnapshot = {
            widgets,
            props,
            hasLora: Boolean(loraW),
            adapters: loraW ? loraW.value : undefined,
            hasMedia: Boolean(mediaW),
            assets: mediaW ? mediaW.value : undefined,
        };
        if (comfyNode) comfyNode.freevideoEditorOpen = true;
    }
    function restoreCreateSnapshot() {
        if (!createSnapshot) {
            if (comfyNode) comfyNode.freevideoEditorOpen = false;
            return;
        }
        const snap = createSnapshot;
        createSnapshot = null;
        restoringProject = true;
        try {
            if (comfyNode?.widgets) {
                for (const [name, val] of Object.entries(snap.widgets)) {
                    const w = comfyNode.widgets.find(x => x.name === name);
                    if (w) w.value = val;
                }
                comfyNode.properties ||= {};
                for (const key of CREATE_NODE_PROPS) {
                    if (Object.prototype.hasOwnProperty.call(snap.props, key)) comfyNode.properties[key] = snap.props[key];
                    else delete comfyNode.properties[key];
                }
                comfyNode.freevideoEditorOpen = false;
                comfyNode.graph?.change?.();
            }
            let loraStack = getLoraStackNode();
            if (snap.hasLora) {
                if (!loraStack) loraStack = ensureLoraStackNode();
                const loraW = loraStack?.widgets?.find(w => w.name === 'adapters');
                if (loraW) {
                    loraW.value = snap.adapters;
                    loraStack.graph?.change?.();
                    window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: loraStack.id }));
                }
            } else if (loraStack) {
                const loraW = loraStack.widgets?.find(w => w.name === 'adapters');
                if (loraW) loraW.value = '[]';
                if (removePanelLoraStack(loraStack)) {
                    window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: 'creation-lora' }));
                } else {
                    loraStack.graph?.change?.();
                    window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: loraStack.id }));
                }
            }
            const mediaNode = getMediaNode();
            const mediaW = mediaNode?.widgets?.find(w => w.name === 'assets');
            if (snap.hasMedia && mediaW) {
                mediaW.value = snap.assets;
                mediaNode.graph?.change?.();
                window.dispatchEvent(new CustomEvent('freevideo-media', { detail: mediaNode.id }));
            }
            if (comfyNode) {
                window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', node: comfyNode.id } }));
            }
        } finally {
            restoringProject = false;
        }
    }
    captureCreateSnapshot();

    function syncProjectLorasFromStack() {
        if (restoringProject || switching || initializing || disposed) return;
        const loraStack = getLoraStackNode();
        if (!loraStack && !comfyNode?.inputs?.some(i => i.name === 'loras')) return;
        const w = loraStack?.widgets?.find(w => w.name === 'adapters');
        const val = w?.value || '[]';
        const record = state.record;
        if (record && (record.settings?.adapters ?? '[]') !== val) {
            try {
                state.apply(t('Sync LoRAs', '同步 LoRA'), rec => model.setSettings(rec, { ...(rec.settings || {}), adapters: val }));
            } catch {}
        }
    }

    function syncProjectMediaFromNode() {
        if (restoringProject || switching || initializing || disposed) return;
        const mediaNode = getMediaNode();
        if (!mediaNode) return;
        const val = readCleanMediaAssets();
        const record = state.record;
        if (record && (record.settings?.media_assets ?? '[]') !== val) {
            try {
                state.apply(t('Sync Media', '同步素材'), rec => model.setSettings(rec, { ...(rec.settings || {}), media_assets: val }));
            } catch {}
        }
    }

    function normalizePromptVersions(promptText, promptVersions) {
        const cleanPrompt = typeof promptText === 'string' ? promptText : '';
        if (!promptVersions || typeof promptVersions !== 'object') return null;
        const original = typeof promptVersions.original === 'string' ? promptVersions.original : cleanPrompt;
        const rewritten = typeof promptVersions.rewritten === 'string' ? promptVersions.rewritten : '';
        if (!cleanPrompt && !original && !rewritten) return null;
        return {
            enabled: promptVersions.enabled !== false,
            original,
            rewritten,
            selected: promptVersions.selected === 'rewritten' ? 'rewritten' : 'original',
            context: typeof promptVersions.context === 'string' ? promptVersions.context : ''
        };
    }

    function saveProjectPrompt(promptText, promptVersions = null) {
        if (restoringProject || switching || initializing || disposed) return;
        const cleanPrompt = typeof promptText === 'string' ? promptText : '';
        const cleanVersions = normalizePromptVersions(cleanPrompt, promptVersions);
        const cur = state.record?.settings || {};
        if ((cur.prompt ?? '') === cleanPrompt && JSON.stringify(cur.prompt_versions ?? null) === JSON.stringify(cleanVersions)) return;
        try {
            state.apply(t('Prompt', '提示词'), rec => model.setSettings(rec, {
                ...(rec.settings || {}),
                prompt: cleanPrompt,
                prompt_versions: cleanVersions
            }));
        } catch {}
    }

    function captureCurrentWorkspaceToRecord() {
        if (restoringProject || initializing || disposed || !state.record) return;
        const cur = state.record.settings || {};
        const delta = {};
        const loraStack = getLoraStackNode();
        if (loraStack || comfyNode?.inputs?.some(i => i.name === 'loras')) {
            const val = loraStack?.widgets?.find(w => w.name === 'adapters')?.value || '[]';
            if ((cur.adapters ?? '[]') !== val) delta.adapters = val;
        }
        const mediaNode = getMediaNode();
        if (mediaNode) {
            const val = readCleanMediaAssets();
            if ((cur.media_assets ?? '[]') !== val) delta.media_assets = val;
        }
        const promptState = studioSidebar?.getProjectPromptState?.();
        if (promptState) {
            const p = typeof promptState.prompt === 'string' ? promptState.prompt : '';
            const pv = normalizePromptVersions(p, promptState.prompt_versions);
            if ((cur.prompt ?? '') !== p) delta.prompt = p;
            if (JSON.stringify(cur.prompt_versions ?? null) !== JSON.stringify(pv)) delta.prompt_versions = pv;
        }
        if (Object.keys(delta).length) {
            try {
                state.apply(t('Save workspace', '保存工作区'), rec => model.setSettings(rec, { ...(rec.settings || {}), ...delta }));
            } catch {}
        }
    }

    function applyProjectToNodes(record, {isInitialOpen = false} = {}) {
        restoringProject = true;
        try {
            const s = record?.settings || {};
            const hasClips = Boolean(record?.tracks?.some(tr => tr.clips?.length));
            // 1. Restore LoRAs onto FreeVideoLoRAStack node (creating it on demand if the project has saved LoRAs)
            let targetAdapters = typeof s.adapters === 'string' ? s.adapters : '[]';
            let parsedAdapters = [];
            try {
                const parsed = JSON.parse(targetAdapters);
                if (Array.isArray(parsed)) parsedAdapters = parsed;
            } catch { parsedAdapters = []; }
            let loraStack = getLoraStackNode();
            if (!loraStack && parsedAdapters.length > 0) {
                loraStack = ensureLoraStackNode();
            }
            if (loraStack) {
                const w = loraStack.widgets?.find(w => w.name === 'adapters');
                if (w) {
                    if (isInitialOpen && s.adapters === undefined && hasClips && w.value && w.value !== '[]') {
                        // First load of a legacy saved project before per-project isolation: preserve current graph LoRAs
                        targetAdapters = w.value;
                        try {
                            const parsed = JSON.parse(targetAdapters);
                            if (Array.isArray(parsed)) parsedAdapters = parsed;
                        } catch { parsedAdapters = []; }
                        suppressSave = true;
                        try { state.replace(model.setSettings(state.record, { ...(state.record.settings || {}), adapters: targetAdapters })); }
                        catch {} finally { suppressSave = false; }
                    }
                    if (parsedAdapters.length === 0 && loraStack.properties?.freevideo_creation_lora) {
                        w.value = '[]';
                        removePanelLoraStack(loraStack);
                        window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: 'creation-lora' }));
                    } else {
                        if (w.value !== targetAdapters) {
                            w.value = targetAdapters;
                            loraStack.graph?.change?.();
                        }
                        window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: loraStack.id }));
                    }
                }
            } else {
                window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: 'creation-lora' }));
            }
            // 2. Restore Media onto FreeVideoMedia node
            const mediaNode = getMediaNode();
            if (mediaNode) {
                const w = mediaNode.widgets?.find(w => w.name === 'assets');
                if (w) {
                    let targetMedia = typeof s.media_assets === 'string' ? s.media_assets : '[]';
                    if (isInitialOpen && s.media_assets === undefined && hasClips) {
                        const existingClean = readCleanMediaAssets();
                        if (existingClean !== '[]') {
                            targetMedia = existingClean;
                            suppressSave = true;
                            try { state.replace(model.setSettings(state.record, { ...(state.record.settings || {}), media_assets: targetMedia })); }
                            catch {} finally { suppressSave = false; }
                        }
                    }
                    if (w.value !== targetMedia) {
                        w.value = targetMedia;
                        mediaNode.graph?.change?.();
                    }
                    window.dispatchEvent(new CustomEvent('freevideo-media', { detail: mediaNode.id }));
                    if (targetMedia && targetMedia !== '[]') {
                        const epochNow = projectEpoch;
                        let parsedTarget = [];
                        try { parsedTarget = JSON.parse(targetMedia); } catch { parsedTarget = []; }
                        if (Array.isArray(parsedTarget) && parsedTarget.length) {
                            filterExistingInputAssets(parsedTarget).then(validRows => {
                                if (disposed || closing || epochNow !== projectEpoch) return;
                                if (validRows.length === parsedTarget.length) return;
                                const cleanedStr = JSON.stringify(validRows);
                                if (w.value === targetMedia) {
                                    w.value = cleanedStr;
                                    mediaNode.graph?.change?.();
                                    window.dispatchEvent(new CustomEvent('freevideo-media', { detail: mediaNode.id }));
                                }
                                if (state.record?.settings?.media_assets === targetMedia) {
                                    suppressSave = true;
                                    try { state.replace(model.setSettings(state.record, { ...(state.record.settings || {}), media_assets: cleanedStr })); }
                                    catch {} finally { suppressSave = false; }
                                    queue.enqueue(state.record);
                                }
                            }).catch(() => {});
                        }
                    }
                }
            }
            // 3. Push project generation settings onto comfyNode so global widgets match THIS project
            if (comfyNode?.widgets) {
                const setW = (name, val) => {
                    if (val === undefined || val === null) return;
                    const w = comfyNode.widgets.find(x => x.name === name);
                    if (w && w.value !== val) w.value = val;
                };
                if (record?.width) setW('width', record.width);
                if (record?.height) setW('height', record.height);
                setW('base_steps', s.base_steps != null ? Number(s.base_steps) : 8);
                setW('refine_steps', s.refine_steps != null ? Number(s.refine_steps) : 3);
                if (s.two_pass === false && s.preview === true) {
                    suppressSave = true;
                    try { state.replace(model.setSettings(state.record, { ...(state.record.settings || {}), preview: false })); }
                    catch {} finally { suppressSave = false; }
                }
                setW('two_pass', s.two_pass !== false);
                setW('preview', s.two_pass === false ? false : s.preview === true);
                setW('step_cache', s.step_cache || 'none');
                setW('upscale_factor', s.upscale_factor != null ? String(s.upscale_factor) : '1.2');
                if (s.seconds != null) setW('seconds', Number(s.seconds));
                if (s.seed != null) setW('seed', Number(s.seed));
                if (s.control_after_generate) setW('control_after_generate', s.control_after_generate);
                comfyNode.graph?.change?.();
                window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', editorOnly: true, node: comfyNode.id } }));
            }
        } finally {
            restoringProject = false;
        }
    }

    const resumeCanvasPointer = suspendCanvasPointer(app?.canvas);
    const element = el('dialog', 'fv-studio fv-editor'); element.setAttribute('aria-label', t('Studio', '工作室')); element.tabIndex = -1;
    const listeners = [];
    const listen = (type, handler) => { element.addEventListener(type, handler); listeners.push(() => element.removeEventListener(type, handler)); };
    window.addEventListener('freevideo-loras', syncProjectLorasFromStack);
    listeners.push(() => window.removeEventListener('freevideo-loras', syncProjectLorasFromStack));
    window.addEventListener('freevideo-media', syncProjectMediaFromNode);
    listeners.push(() => window.removeEventListener('freevideo-media', syncProjectMediaFromNode));

    function sourceMatchesDeleted(source, targetId, targetVideo) {
        if (!source || typeof source !== 'object') return false;
        const sId = source.id ? String(source.id).trim() : null;
        const sVideo = source.video ? String(source.video).trim() : null;
        if (targetId && typeof targetId === 'string' && targetId.trim()) {
            const tid = targetId.trim();
            if (sId && (sId === tid || sId.endsWith('/' + tid) || tid.endsWith('/' + sId))) return true;
            if (sId && `${source.kind}:${sId}` === `work:${tid}`) return true;
        }
        if (targetVideo && typeof targetVideo === 'string' && targetVideo.trim()) {
            const tv = targetVideo.trim();
            if (sVideo && sVideo === tv) return true;
            const normTv = tv.replace(/\/video\.mp4$/i, '').replace(/\\/g, '/');
            if (sId && (sId === normTv || sId.endsWith('/' + normTv) || normTv.endsWith('/' + sId))) return true;
        }
        return false;
    }

    function onLibraryDeleted(event) {
        const id = event.detail?.id;
        const video = event.detail?.video;
        if ((!id && !video) || disposed) return;
        if (id) store.sources.delete(`work:${id}`);
        // Do not auto-delete clips from the active project timeline!
        // In professional video editors, timeline clips are preserved (marked offline)
        // rather than silently wiping the user's project work.
    }
    window.addEventListener('freevideo-library-deleted', onLibraryDeleted);
    listeners.push(() => window.removeEventListener('freevideo-library-deleted', onLibraryDeleted));
    // Keep editor mouse events from ComfyUI's document bubble handlers (ghost-node placement).
    for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu'])
        listen(type, event => event.stopPropagation());
    const top = el('header', 'fv-header fv-ed-top'),
        studioSidebarHost = el('aside', 'fv-ed-studio-sidebar-host fv-controls'),
        preview = el('section', 'fv-ed-preview'),
        transport = el('div', 'fv-ed-transport'), genHost = el('div', 'fv-ed-genbar'), tracksHost = el('div', 'fv-ed-tracks'), zoomHost = el('div', 'fv-ed-zoom');

    // Right Column: Unified Tabbed Container with Media Library and Adjust panel
    const rightSidebarHost = el('aside', 'fv-ed-right-column');
    const rightTabs = el('div', 'fv-ed-right-tabs');
    const mediaTabBtn = el('button', 'fv-ed-right-tab fv-tab-active');
    mediaTabBtn.type = 'button';
    mediaTabBtn.setAttribute('aria-selected', 'true');
    mediaTabBtn.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" style="margin-right:4px"><rect x="2" y="2" width="12" height="12" rx="2"/><circle cx="5.5" cy="5.5" r="1.5"/><path d="m14 10-3.5-3.5L3 14"/></svg><span>${t('Media', 'зґ жќђ')}</span>`;

    const adjustTabBtn = el('button', 'fv-ed-right-tab');
    adjustTabBtn.type = 'button';
    adjustTabBtn.setAttribute('aria-selected', 'false');
    adjustTabBtn.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" style="margin-right:4px"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41"/></svg><span>${t('Adjust', 'и°ѓж•ґ')}</span>`;

    rightTabs.append(mediaTabBtn, adjustTabBtn);

    const rightContent = el('div', 'fv-ed-right-content');
    const libraryHost = el('div', 'fv-ed-library');
    const adjustHost = el('div', 'fv-ed-adjust-host');
    adjustHost.hidden = true;
    adjustHost.style.display = 'none';

    rightContent.append(libraryHost, adjustHost);
    rightSidebarHost.append(rightTabs, rightContent);

    let activeRightTab = 'media';
    function setRightTab(tab) {
        activeRightTab = tab;
        if (tab === 'media') {
            mediaTabBtn.setAttribute('aria-selected', 'true');
            mediaTabBtn.classList.add('fv-tab-active');
            adjustTabBtn.setAttribute('aria-selected', 'false');
            adjustTabBtn.classList.remove('fv-tab-active');
            libraryHost.hidden = false;
            libraryHost.style.display = 'flex';
            adjustHost.hidden = true;
            adjustHost.style.display = 'none';
        } else {
            mediaTabBtn.setAttribute('aria-selected', 'false');
            mediaTabBtn.classList.remove('fv-tab-active');
            adjustTabBtn.setAttribute('aria-selected', 'true');
            adjustTabBtn.classList.add('fv-tab-active');
            libraryHost.hidden = true;
            libraryHost.style.display = 'none';
            adjustHost.hidden = false;
            adjustHost.style.display = 'block';
            adjustPanel?.update?.();
        }
    }

    mediaTabBtn.onclick = () => setRightTab('media');
    adjustTabBtn.onclick = () => setRightTab('adjust');

    tracksHost.dataset.fvGuide = 'editor-timeline';
    const button = (label, action, cls = '') => { const value = el('button', cls, label); value.type = 'button'; value.onclick = action; return value; };
    const navigation = viewSwitch('editor', () => handle.switchView('studio'), () => handle.switchView('nodes'), () => {}, () => handle.switchView('autopilot'));
    for (const control of navigation.querySelectorAll('button')) control.removeAttribute('title');
    const brand = el('div', 'fv-brand');
    const headerActions = el('div', 'fv-header-actions');
    const title = button('', () => menu.hidden ? showMenu() : menu.hidden = true, 'fv-ed-name'); title.setAttribute('aria-haspopup', 'menu');
    const drawer = button(t('Media', 'зґ жќђ'), () => {
        setRightTab('media');
        libraryHost.dataset.open = libraryHost.dataset.open !== 'true';
        drawer.setAttribute('aria-expanded', libraryHost.dataset.open);
    }, 'fv-ed-drawer-toggle');
    drawer.setAttribute('aria-expanded', 'false');
    const exportBox = el('div', 'fv-ed-export-box'), exportHint = el('span', 'fv-ed-export-hint'), exportButton = button(t('Export', 'еЇје‡є'), async () => {
        try {
            if (explainExport()) return;
            if (exportStatus?.state === 'done' && exportMatches()) { await actions.export(); return; }
            const options = await openExportDialog({parent: element, state, sources: store.sources, t, onError: error});
            if (options && !disposed) await actions.export(options);
        } catch (value) { error(value, 'export'); }
    }, 'fv-primary fv-ed-export-main');
    const exportCancel = button('', () => store.cancelExport(exportStatus.id).catch(value => error(value, null, undefined, 'cancel-export'))); exportCancel.hidden = true; exportCancel.append(icon('m4 4 8 8M12 4l-8 8')); exportCancel.setAttribute('aria-label', t('Cancel', 'еЏ–ж¶€'));
    exportBox.append(exportHint, exportButton, exportCancel); brand.append(wordmark(), title);
    const phoneAccess = createLanAccess(t, api);
    listeners.push(phoneAccess.dispose);
    headerActions.append(exportBox, phoneAccess.element, feedbackButton(t), button(t('Settings', 'и®ѕзЅ®'), openSetup, 'fv-quiet'));
    top.append(brand, navigation, headerActions);
    const headerFit = fitEditorHeader(top, brand, title, navigation, headerActions);
    const menu = el('div', 'fv-ed-name-menu'); menu.hidden = true; menu.setAttribute('role', 'menu');
    // Up and Down move through the name box and the items; Home and End go to either end.
    menu.onkeydown = event => {
        if (event.defaultPrevented || event.isComposing || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
            || (['Home', 'End'].includes(event.key) && event.target.matches('input'))) return;
        const items = [...menu.querySelectorAll('input, [role=menuitem], [role=menuitemradio]')].filter(node => !node.disabled && !node.closest('[hidden]'));
        if (!items.length) return;
        event.preventDefault(); event.stopPropagation();
        const at = items.indexOf(document.activeElement), step = event.key === 'ArrowDown' ? 1 : -1;
        items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : at < 0 ? 0 : (at + step + items.length) % items.length].focus();
    };
    const saveWarning = el('span', 'fv-ed-save-warning'); saveWarning.hidden = true; saveWarning.setAttribute('role', 'status'); exportBox.prepend(saveWarning);
    const notice = el('div', 'fv-ed-notice'); notice.hidden = true; notice.setAttribute('role', 'status');
    transport.append(drawer);
    brand.append(menu);
    element.append(top, studioSidebarHost, preview, transport, genHost, rightSidebarHost, tracksHost, zoomHost, notice);
    genHost.hidden = true;

    tracksHost.inert = genHost.inert = true; title.disabled = true;
    // CSS delays the pending indication; fast opens stay at full opacity.
    tracksHost.classList.add('fv-ed-pending'); genHost.classList.add('fv-ed-pending');
    let discardOnSwitch = false, initialSelection = null, offerInitial = null, extendEntry = null;
    let viewKey = null, viewReady = false;
    let library = null, closing = false, closePromise = null, exportSnapshot = null, lastSeed = null, projectEpoch = 0;
    let tracks = null, genbar = null, adjustPanel = null, exportStatus = null, pointerEditing = false, deferredStamp = null;
    let studioSidebar = null, toolUndo = null, toolRedo = null, split = null, remove = null, unlinkBtn = null, closeGap = null, previous = null;
    let modifier = 'Ctrl'; try { modifier = /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform || navigator.platform || '') ? 'вЊ' : 'Ctrl'; } catch {}
    let capability = {maxSeconds: 15, maxFollowSeconds: 15, maxRequestFrames: null, estimate: () => null}, generationBusy = false, generationDone = null, finishGeneration = null;
    let noticeTimer = null, stopExport = null, mostRecentJob = null, exportPreparing = false, guide = null;
    const jobWatchers = new Map(), progress = new Map(), jobStatuses = new Map(), runProgress = new Map();
    const failures = createEditorFailures({api, state, jobStatuses, reasonText: value => editorErrorText(value, t)});
    let submissionFailure = null;
    let blockStates = null, progressObserver = null, progressConnection = null;
    function rememberProjectMedia(entries) {
        if (disposed || closing || !Array.isArray(entries) || !entries.length) return;
        const normalized = [];
        for (const raw of entries) {
            if (typeof raw !== 'string') continue;
            let value = raw.replace(/\\/g, '/').replace(/^\/+/, '').trim();
            if (!value) continue;
            if (value.startsWith('generated:')) value = value.slice('generated:'.length).trim();
            if (value.startsWith('FreeVideo/') && value.endsWith('/video.mp4')) {
                const id = value.slice('FreeVideo/'.length, -'/video.mp4'.length);
                if (id) value = `work:${id}`;
            }
            if (value && !normalized.includes(value)) normalized.push(value);
        }
        if (!normalized.length) return;
        try {
            const existing = Array.isArray(state.record?.settings?.project_media) ? state.record.settings.project_media : [];
            const seen = new Set(existing);
            const added = normalized.filter(item => !seen.has(item));
            if (!added.length) return;
            const merged = [...existing, ...added].slice(-500);
            state.settle(record => {
                const cur = Array.isArray(record.settings?.project_media) ? record.settings.project_media : [];
                const curSet = new Set(cur);
                const fresh = normalized.filter(item => !curSet.has(item));
                if (!fresh.length) return record;
                return model.setSettings(record, { ...(record.settings || {}), project_media: [...cur, ...fresh].slice(-500) });
            });
        } catch {}
    }
    function barJob(job) {
        if (!job) return job;
        const latest = [...runProgress.values()].filter(message => message.chain.id === job.id)
            .filter(message => job.blocks?.some(block => block.id === message.chain.block && ['running', 'queued'].includes(block.state)))
            .sort((a, b) => (a.received_at || 0) - (b.received_at || 0)).at(-1);
        const words = panel.progressWords?.() || null;
        const loadingClip = !job.blocks?.some(block => ['pending', 'queued', 'running'].includes(block.state))
            && job.blocks?.some(block => block.state === 'done' && block.output && ['queued', 'running'].includes(model.attemptClip(state.record, block.id)?.pending));
        return {...job, ...(loadingClip ? {state: 'running', loadingClip: true} : {}),
            ...(latest ? {chainProgress: latest.chain, progressMessage: latest} : {}), words};
    }
    function paintJob(job) {
        const TERMINAL_STATES = ['cancelled', 'failed', 'interrupted', 'stopped', 'complete', 'done'];
        const messages = blockMessages([...runProgress.values()].filter(message => message.chain.id === job.id),
            message => panel.progressSnapshot?.(message));
        const values = editorBlockStates(job, messages, blockStates);
        const jobTerminal = TERMINAL_STATES.includes(job.state);
        const jobGenerating = !jobTerminal && (job.blocks || []).some(block => {
            const clip = model.attemptClip(state.record, block.id);
            if (!clip || clip.job !== job.id) return false;
            if (block.state === 'done' && block.output) return false;
            const value = values[block.id];
            return value?.state === 'generating' || clip.pending === 'running' || clip.pending === 'queued';
        });
        let finishedVideo = null;
        for (const block of job.blocks || []) {
            const clip = model.attemptClip(state.record, block.id); if (!clip || clip.job !== job.id) continue;
            const blockDone = block.state === 'done' && Boolean(block.output);
            const loading = blockDone && ['queued', 'running'].includes(clip.pending);
            const stored = runProgress.get(`${job.id}:${block.id}`);
            const nodeProg = comfyNode?.freevideoProgress || panel?.comfyNode?.freevideoProgress;
            const live = stored
                || (nodeProg && (!nodeProg.chain?.block || nodeProg.chain.block === block.id)
                    && (!nodeProg.prompt_id || !block.prompt_id || nodeProg.prompt_id === block.prompt_id)
                    ? nodeProg : null);
            const livePhase = live?.phase || live?.state;
            const liveTerminal = TERMINAL_STATES.includes(livePhase) || Boolean(live?.result);
            const outputPath = block.output || live?.result?.video || null;
            if (outputPath && (blockDone || live?.result?.video)) finishedVideo = outputPath;
            const value = {...values[block.id], ...(loading ? {state: 'generating', fraction: .99} : {}), run: `${job.id}:${block.prompt_id || block.attempts || 0}`};
            if (value.state === 'generating') value.fraction = Math.min(.99, value.fraction || 0);
            for (const pair of model.pair(state.record, block.id)) { progress.set(pair.id, value); tracks?.setProgress(pair.id, value); }
            if (!jobTerminal && !blockDone && !liveTerminal && (value.state === 'generating' || clip.pending === 'running' || clip.pending === 'queued')) {
                const hasLive = Boolean(live
                    && !liveTerminal
                    && (!live.prompt_id || !block.prompt_id || live.prompt_id === block.prompt_id));
                if (!hasLive) {
                    const words = panel.progressWords?.() || {};
                    const percent = Math.round((value.fraction || 0) * 100);
                    previewView?.setProgress({
                        phase: clip.pending === 'queued' ? 'queued' : 'running',
                        overall: { percent, fraction: (value.fraction || 0), status: clip.pending === 'queued' ? 'queued' : 'generating' },
                        label: words.stage || (clip.pending === 'queued' ? t('Queued', 'В очереди') : t('Generating video…', 'Генерация видео…')),
                        timeText: words.time || ''
                    });
                }
            }
        }
        if (finishedVideo && !jobGenerating) {
            previewView?.setVideo(mediaURL(api, finishedVideo));
        }
    }
    function receiveProgress(message) {
        phoneAccess.observe(message);
        if (disposed) return false;
        if (comfyNode?.id != null && message?.node != null && String(message.node) !== String(comfyNode.id)) return false;
        const isTerminal = ['cancelled', 'failed', 'interrupted', 'stopped', 'complete', 'done'].includes(message.phase || message.state) || Boolean(message.result);
        if (isTerminal) {
            if (comfyNode) comfyNode.freevideoProgress = null;
            if (panel?.comfyNode) panel.comfyNode.freevideoProgress = null;
            if (message.result?.video) {
                previewView?.setVideo(mediaURL(api, message.result.video));
            } else {
                previewView?.setProgress(message);
            }
        } else {
            if (comfyNode) comfyNode.freevideoProgress = message;
            if (panel?.comfyNode) panel.comfyNode.freevideoProgress = message;
            previewView?.setProgress(message);
        }
        if (message.chain) previewView?.updateParts(message.chain);
        const percent = message.overall?.percent != null ? `${Math.round(message.overall.percent)}%` : null;
        viewModeState.setGenerating?.(!isTerminal, percent);
        if (isTerminal) {
            generationBusy = false;
            updateTop();
            updateTransport();
            studioSidebar?.update?.();
        }
        if (!message.chain?.id || !message.chain.block) return false;
        const job = jobStatuses.get(message.chain.id);
        if (!job || String(job.node ?? panel.node?.id ?? panel.node ?? message.node) !== String(message.node)) return false;
        const block = job.blocks?.find(block => block.id === message.chain.block);
        if (!block || !model.attemptClip(state.record, block.id)) return false;
        const key = `${job.id}:${block.id}`, previous = runProgress.get(key);
        // A resumed attempt has a new prompt_id. Never replay the cancelled run.
        if (message.prompt_id && block.prompt_id && message.prompt_id !== block.prompt_id) return false;
        if (previous?.prompt_id === message.prompt_id && previous?.stream_id === message.stream_id
            && Number.isFinite(previous?.sequence) && previous.sequence >= message.sequence) return true;
        failures.receive(job, block, message);
        runProgress.set(key, message);
        if (!isTerminal) {
            paintJob(job);
        } else {
            // Pull the settled chain immediately instead of waiting for the next poll tick
            store.chain(job.id).then(latest => { if (latest && !disposed) void deliverChain(latest); }).catch(() => {});
        }
        if (job) previewView?.updateParts(job);
        if (model.attemptClip(state.record, block.id)?.pending === 'failed') tracks?.refresh?.();
        if (mostRecentJob === job.id) genbar?.update(barJob(job));
        return true;
    }
    const content = record => JSON.stringify({...record, id: null, revision: 0});
    function failureKind(site, value) {
        const code = value?.reason || value?.code || value?.name;
        return site + ':' + (String(code || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || 'unknown');
    }
    // `where` marks a failure: the notice then carries the "Report a problem" button and stays longer to be reached.
    function notify(text, where = null, kind = null) {
        if (disposed) return;
        if (!text) { clearTimeout(noticeTimer); notice.hidden = true; return; }
        notice.textContent = text;
        if (where) notice.append(issueButton(t, () => ({where, message: text, kind})));
        notice.hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { notice.hidden = true; }, where ? 20000 : 9000);
    }
    const EDITOR_ISSUE = ['Editor', 'зј–иѕ‘е™Ё'], EXPORT_ISSUE = ['Export', 'еЇје‡є'];
    // `step` names what was being done, so a failure there says which step went wrong; `out` is where the line is said (the bar's own line for a reference picture).
    function error(value, step = null, out = notify, site = step || 'editor') {
        const code = value?.reason || value?.code || value?.message;
        if (['missing_glyphs', 'MissingGlyphs', 'source_missing'].includes(code)) {
            out(code === 'source_missing' ? t('A source file is missing. Import it again from the library.', 'жњ‰зґ жќђзљ„еЋџж–‡д»¶ж‰ѕдёЌе€°дє†пјЊиЇ·ењЁзґ жќђеє“й‡Ќж–°еЇје…ҐгЂ‚')
                : t('The chosen font is missing some characters. Choose another font.', 'ж‰ЂйЂ‰е­—дЅ“зјєе°‘йѓЁе€†е­—з¬¦пјЊиЇ·жЌўдёЂз§Ќе­—дЅ“гЂ‚'));
            return {ok: false, reason: code};
        }
        if (['audio_prepare', 'speed_pending', 'speed_locked', 'speed'].includes(code)) return {ok: false, reason: code};
        if (code === 'unsupported') { genbar?.update(null); return; }
        if (['chain_too_long', 'chain_part_too_short'].includes(code)) {
            const [en, zh] = (value.said || []).map(text => typeof text === 'string' && text ? text.slice(0, 200) : null);
            const text = code === 'chain_too_long' ? t(en || 'This video can have up to 5 parts. Make it shorter.', zh || 'иї™жќЎи§†йў‘жњЂе¤љ 5 ж®µпјЊиЇ·зј©зџ­дёЂдє›гЂ‚')
                : t(en || 'Each continued part must be at least 10 seconds. Make it longer.', zh || 'жЋҐзќЂз”џж€ђзљ„жЇЏдёЂж®µи‡іе°‘ 10 з§’пјЊиЇ·еЉ й•їдёЂдє›гЂ‚');
            out(text); return {ok: false, reason: code, say: text};
        }
        if (['busy', 'locked', 'text', 'audio_full', 'overlap', 'range', 'no_audio'].includes(code)) {
            if (['locked', 'audio_full', 'overlap', 'range'].includes(code)) tracks?.flashBlocked?.(value.displayFrame);
            const said = {busy: t('This part is generating.', 'иї™дёЂж®µж­ЈењЁз”џж€ђгЂ‚'), locked: t('This track is locked.', 'иї™жќЎиЅЁйЃ“е·Ій”Ѓе®љгЂ‚'),
                text: t('Write a description first.', 'е…€е†™дёЂеЏҐжЏЏиї°гЂ‚'), overlap: t('That spot is taken. Use an empty spot.', 'иї™й‡Ње·Із»Џжњ‰з‰‡ж®µдє†пјЊиЇ·ж”ѕе€°з©єз™Ѕе¤„гЂ‚'),
                audio_full: t('Both audio tracks are full here. Move an audio clip first.', 'иї™й‡Њдё¤жќЎеЈ°йџіиЅЁйѓЅж»Ўдє†пјЊиЇ·е…€жЊЄејЂдёЂж®µеЈ°йџігЂ‚'),
                no_audio: t('This clip has no sound. Please choose one with sound.', 'иї™дёЄзґ жќђжІЎжњ‰еЈ°йџіпјЊиЇ·йЂ‰дёЂж®µжњ‰еЈ°йџізљ„гЂ‚')}[code];
            if (said) out(said);
            return {ok: false, reason: code};
        }
        const text = step === 'generate' ? editorErrorText(value, t) : step === 'export' ? exportErrorText(value, t) : t('Could not complete. Try again.', 'жІЎжњ‰е®Њж€ђпјЊиЇ·й‡ЌиЇ•');
        out(text, step === 'export' ? EXPORT_ISSUE : EDITOR_ISSUE, failureKind(site, value)); return {ok: false, reason: code, say: text};
    }
    const store = createEditorStore(api, {t, notify, standIn: given?.generationStandIn, onGenerationReady: ready => {
        if (disposed) return;
        generationAsked = true; genHost.hidden = true; element.dataset.generationReady = String(ready);
        settleGenbar(); if (ready) { offerInitial?.(); extendEntry?.(); void startHeld(); }
        // Parts queued while waiting for the answer never start here; they go back to drafts with the reason.
        else if (store.generationGone && held.length) {
            for (const entry of held.splice(0)) markHeld(entry.ids, false);
            rememberView(); notify(t('Restart FreeVideo to generate.', 'иЇ·й‡Ќж–°еђЇеЉЁ FreeVideo еђЋе†Ќз”џж€ђгЂ‚'));
        }
        tracks?.refresh?.(); genbar?.update(mostRecentJob ? barJob(jobStatuses.get(mostRecentJob)) : null);
        updateTransport(); adjustPanel?.update();
    }});
    // Until the server has answered, the bar keeps its place but cannot be used.
    let generationAsked = store.generationAvailable, loaded = false;
    const settleGenbar = () => {
        // While the engine is still answering, a press queues the part instead of doing nothing.
        genHost.inert = !loaded || generationAsked && !store.generationAvailable; genHost.classList.toggle('fv-ed-pending', !loaded);
    };
    store.generationReady();
    const queue = store.createSaveQueue({get record() { return state.record; },
        adopt(value) {
            if (pointerEditing) { deferredStamp = value; return; }
            if (!value.nameSuffix && state.record.id === value.id && state.record.revision === value.revision) return;
            suppressSave = true; try { state.adopt(value); } finally { suppressSave = false; }
            // A queued part kept under a new edit's first key moves to its saved one.
            if (held.length) rememberView();
        },
    }, {onStatus: () => {
        if (!queue.dirty) { discardOnSwitch = false; saveWarning.hidden = true; return; }
        if (queue.failure) {
            saveWarning.textContent = queue.failure.status === 400
                ? t('Not saved (HTTP 400): restart FreeVideo/ComfyUI to save new tracks.', '未保存（HTTP 400）：请重启 FreeVideo/ComfyUI 以保存新轨道。')
                : saveErrorText(queue.failure, t);
            saveWarning.hidden = false;
        }
    }});
    let previewView = null;
    let playerColorControl = null;
    const viewModeState = {
        mode: 'main',
        setMode: null,
        onModeChange(nextMode) {
            viewModeState.mode = nextMode;
            preview.dataset.viewMode = nextMode;
            element.dataset.viewMode = nextMode;
            if (nextMode === 'preview') {
                previewView?.show();
                previewView?.fitPreview?.();
                if (panel.progressElement) previewView?.syncFromElement?.(panel.progressElement);
            } else {
                previewView?.hide();
            }
        }
    };
    const player = createEditorPlayer(preview, transport, {state, sources: store.sources, api, t, error, readAudioSamples: panel.readAudioSamples || readSpeedAudioSamples, preservePreview: () => initializing, prepareAudio: () => !initializing, viewModeState});
    function selectionClips(selection = state.selection) {
        if (selection?.kind !== 'clip') return [];
        return state.record.tracks[0].clips.filter(clip => selection.ids.includes(clip.id) || selection.ids.includes(clip.link));
    }
    function selectionRange(selection = state.selection) {
        if (!selection) return null;
        if (selection.kind === 'range' || selection.kind === 'gap') return {start: selection.start, frames: selection.frames, ...(selection.parts ? {parts: selection.parts} : {})};
        const clips = selectionClips(selection); if (!clips.length) return null;
        const start = Math.min(...clips.map(clip => clip.start));
        return {start, frames: Math.max(...clips.map(clip => clip.start + clip.frames)) - start};
    }
    // How the part about to be made starts: 'fresh' (pictures can guide it), 'continues' (from the footage before it) or null.
    function partStart() {
        const range = selectionRange(); if (!range) return null;
        try {
            const selected = selectionClips();
            const planned = selected.length && selected.every(clip => clip.pending && !clip.source)
                ? model.startAttempt(state.record, selected.map(clip => clip.id), 'x')
                : model.planRange(state.record, {...range, target: 'both', text: 'x', maxSeconds: capability.maxSeconds, maxFollowSeconds: capability.maxFollowSeconds});
            const ids = planned.tracks[0].clips.filter(clip => clip.start >= range.start && clip.start < range.start + range.frames
                && clip.pending && !['queued', 'running'].includes(clip.pending)).map(clip => clip.id);
            if (!ids.length) return null;
            return model.generationBefore(model.prepare(planned, ids), ids).some(before => before == null) ? 'fresh' : 'continues';
        } catch (value) { if (value instanceof model.EditError) return null; throw value; }
    }
    const jobActive = () => generationBusy || [...jobStatuses.values()].some(job => ['queued', 'running', 'cancelling'].includes(job.state));
    // Only an engine that has not answered yet leaves parts held locally.
    // Once ready, the server owns waiting parts and their dependencies.
    // Parts, and ranges not yet planned into parts, whose request is being sent.
    const held = [], sending = new Set(), sendingRanges = new Set();
    const overlaps = (a, b) => a.start < b.start + b.frames && a.start + a.frames > b.start;
    let startingHeld = false;
    const generating = clip => ['queued', 'running'].includes(clip?.pending);
    const isHeld = id => held.some(entry => entry.ids.includes(id));
    const partBefore = start => state.record.tracks[0].clips.find(clip => clip.frames > 0 && clip.start + clip.frames === start);
    function busySelection(selection) {
        const range = selectionRange(selection); if (!range) return false;
        if ([...sendingRanges].some(other => overlaps(other, range))) return true;
        return state.record.tracks[0].clips.some(clip => (generating(clip) || isHeld(clip.id) || sending.has(clip.id))
            && clip.start < range.start + range.frames && clip.start + clip.frames > range.start);
    }
    function waitingFor() {
        if (!store.generationAvailable) return 'ready';
        return null;
    }
    // The nearest spot at or after the chosen one where a part of the same length fits.
    function emptySpot(selection) {
        if (!['range', 'gap'].includes(selection?.kind)) return null;
        const range = selectionRange(selection), clips = state.record.tracks.filter(track => ['video', 'audio'].includes(track.kind)).flatMap(track => track.clips);
        const starts = [range.start, ...clips.map(clip => clip.start + clip.frames).filter(at => at > range.start)].sort((a, b) => a - b);
        for (const start of starts) {
            if (clips.some(clip => clip.start < start + range.frames && clip.start + clip.frames > start)) continue;
            const moved = {kind: 'range', start, frames: range.frames, tracks: ['v1', 'a1']};
            if (actions.supportedSelection(moved)) return moved;
        }
        return null;
    }
    // A range left a sliver (under the shortest part) after a clip closes up to that clip's end.
    function flushSpot(selection) {
        if (selection?.kind !== 'range') return null;
        const range = selectionRange(selection), most = model.RULES.minSeconds * model.FPS;
        const clips = state.record.tracks.filter(track => ['video', 'audio'].includes(track.kind)).flatMap(track => track.clips);
        const end = Math.max(-1, ...state.record.tracks[0].clips.map(clip => clip.start + clip.frames).filter(at => at < range.start));
        if (end < 0 || range.start - end >= most || clips.some(clip => clip.start < range.start && clip.start + clip.frames > end)) return null;
        const moved = {kind: 'range', start: end, frames: range.frames, tracks: ['v1', 'a1']};
        return actions.supportedSelection(moved) ? moved : null;
    }
    // A part with no description borrows the one before it, else the nearest earlier one, else any.
    function nearbyText(start) {
        const before = partBefore(start);
        if (before?.text?.trim()) return {text: before.text, before: true};
        const described = state.record.tracks[0].clips.filter(clip => clip.text?.trim()).sort((a, b) => a.start - b.start);
        const found = described.filter(clip => clip.start < start).at(-1) || described.at(-1);
        return found ? {text: found.text, before: false} : null;
    }
    // Kept in the progress map too: the tracks may not exist yet when a reopened edit restores its queued parts.
    const markHeld = (ids, queued) => { for (const id of ids) {
        const value = {state: 'waiting', fraction: 0, remainingSeconds: null, ...(queued ? {queued: true} : {})};
        progress.set(id, value); tracks?.setProgress(id, value);
    } };
    const queuedReady = () => t('Queued. It starts once generation is ready.', 'е·ІжЋ’йџпјЊе‡†е¤‡еҐЅеђЋи‡ЄеЉЁејЂе§‹гЂ‚');
    function hold(selection, text, job = null) {
        const range = selectionRange(selection), selectedIds = selectionClips(selection).map(clip => clip.id), shown = selection === state.selection;
        let ids = [];
        if (job) ids = selectedIds;
        else state.apply(t('Generate', 'з”џж€ђ'), record => {
            const selected = selectedIds.map(id => model.find(record, id)).filter(Boolean), planned = selected.length && selected.every(clip => !clip.source && clip.pending && !generating(clip));
            const next = planned ? model.startAttempt(record, selected.map(clip => clip.id), text) : model.planRange(record, {...range, target: 'both', text, maxSeconds: capability.maxSeconds, maxFollowSeconds: capability.maxFollowSeconds});
            ids = next.tracks[0].clips.filter(clip => clip.start >= range.start && clip.start < range.start + range.frames && clip.pending && !generating(clip)).map(clip => clip.id);
            return next;
        }, {checkpoint: true});
        if (!ids.every(isHeld)) held.push({ids, text, job});
        markHeld(ids, true);
        if (shown) state.select({kind: 'clip', ids});
        rememberView();
    }
    async function startHeld() {
        if (startingHeld || disposed || closing || generationBusy || !store.generationAvailable) return;
        startingHeld = true;
        try {
            while (held.length && !disposed) {
                if (generationBusy || !store.generationAvailable || closing) break;
                if (held[0].job) {
                    const entry = held.shift(); markHeld(entry.ids, false);
                    if (entry.ids.some(id => model.find(state.record, id)?.job === entry.job)) {
                        try { await actions.resume(entry.job); } catch (value) { error(value, 'generate'); }
                    }
                    continue;
                }
                const entry = held[0], clips = entry.ids.map(id => model.find(state.record, id)).filter(clip => clip && clip.pending && !generating(clip));
                if (!clips.length) { held.shift(); markHeld(entry.ids, false); rememberView(); continue; }
                const selection = {kind: 'clip', ids: clips.map(clip => clip.id)}, before = partBefore(Math.min(...clips.map(clip => clip.start)));
                held.shift(); markHeld(entry.ids, false); rememberView();
                if (before && !before.source && before.pending && !before.job) { genbar?.say(t('The part before did not finish, so this one did not start.', 'дёЉдёЂж®µжІЎжњ‰е®Њж€ђпјЊиї™дёЂж®µжІЎжњ‰ејЂе§‹гЂ‚')); continue; }
                try { await actions.generate({text: entry.text, selection}); }
                catch (value) { const reason = error(value, 'generate'); if (reason && !['chain_too_long', 'chain_part_too_short'].includes(reason.reason)) genbar?.say(reason.say); }
            }
        } finally { startingHeld = false; }
    }
    function completeSources() {
        return store.getSources(model.references(state.record).map(sourceKey)).then(() => {
            player.refresh();
            tracks?.refresh?.();
            playerColorControl?.update?.();
            previewView?.syncPreviewState?.();
        });
    }
    const exportMatches = () => exportSnapshot && exportSnapshot.id === state.record.id && exportSnapshot.revision === state.record.revision && exportSnapshot.content === content(state.record);
    function explainExport() {
        if (initializing || switching) { notify(t('Opening the editвЂ¦', 'ж­ЈењЁж‰“ејЂвЂ¦')); return true; }
        if (exportPreparing || ['running', 'queued'].includes(exportStatus?.state)) {
            notify(t('Exporting. You can export again when it finishes.', 'ж­ЈењЁеЇје‡єпјЊе®Њж€ђеђЋеЏЇд»Ґе†ЌеЇје‡єдёЂж¬ЎгЂ‚'));
            exportBox.scrollIntoView?.({block: 'nearest'}); exportButton.focus({preventScroll: true}); return true;
        }
        if (!model.exportFrames(state.record)) { notify(t('The timeline is empty. Add a clip first.', 'ж—¶й—ґзєїжЇз©єзљ„пјЊиЇ·е…€ж”ѕе…Ґзґ жќђгЂ‚')); return true; }
        return false;
    }
    async function saveForExport(epoch) {
        await queue.flush();
        for (let retry = 0; queue.dirty && retry < 3; retry++) {
            await new Promise(resolve => setTimeout(resolve, 200));
            if (disposed || closing || epoch !== projectEpoch) return false;
            await queue.flush();
        }
        if (disposed || closing || epoch !== projectEpoch) return false;
        if (queue.dirty) { notify(saveErrorText(queue.failure, t), EDITOR_ISSUE, failureKind('save', {reason: queue.failure?.reason})); return false; }
        return !!state.record.id;
    }
    function updateTop() {
        const name = state.record.name || new Date().toLocaleDateString();
        if (title.firstElementChild?.textContent !== name) { title.replaceChildren(el('span', '', name), icon('m4 6 4 4 4-4')); headerFit.check(); }
        title.title = state.record.name;
        exportButton.classList.toggle('fv-primary', !!model.exportFrames(state.record) && !state.selection && !jobActive() && !exportStatus);
        const running = exportPreparing || ['running', 'queued'].includes(exportStatus?.state);
        if (['running', 'queued'].includes(exportStatus?.state) && exportStatus.queued) exportButton.textContent = t('Queued', 'жЋ’йџдё­');
        else if (['running', 'queued'].includes(exportStatus?.state)) exportButton.textContent = t(`Export ${Math.round((exportStatus.fraction || 0) * 100)}%`, `еЇје‡є ${Math.round((exportStatus.fraction || 0) * 100)}%`);
        else if (exportPreparing) exportButton.textContent = queue.dirty ? t('Saving changesвЂ¦', 'ж­ЈењЁдїќе­ж”№еЉЁвЂ¦') : t('Exporting', 'ж­ЈењЁеЇје‡є');
        else exportButton.textContent = exportStatus?.state === 'done' && exportMatches() ? t('View', 'жџҐзњ‹') : t('Export', 'еЇје‡є');
        // Never disabled: a press that cannot export says why next to it.
        exportButton.disabled = false; exportButton.title = '';
    }
    async function snapshot() {
        let value = panel.snapshot ? clonePrompt(await panel.snapshot()) : clonePrompt(await app.graphToPrompt());
        if (value.output) {
            const node = String(panel.node?.id || panel.node || Object.keys(value.output).find(id => value.output[id].class_type === 'FreeVideoGenerate') || '');
            value = {node, prompt: value.output, extra_data: {extra_pnginfo: {workflow: value.workflow || {}}}};
        }
        if (!value.node || !value.prompt?.[value.node]) throw new Error('missing_node');
        const inputs = value.prompt[value.node].inputs;
        Object.assign(inputs, state.record.settings || {}, capability.generationSize || generationSize(state.record));
        delete inputs.two_pass_color;
        if (inputs.refine_steps == null || Number(inputs.refine_steps) < 1) {
            inputs.refine_steps = 3;
        } else {
            inputs.refine_steps = Math.max(1, Math.min(31, Math.round(Number(inputs.refine_steps))));
        }
        if (inputs.base_steps == null || Number(inputs.base_steps) < 1) {
            inputs.base_steps = 8;
        } else {
            inputs.base_steps = Math.max(1, Math.min(32, Math.round(Number(inputs.base_steps))));
        }
        inputs.two_pass = inputs.two_pass !== false;
        if (inputs.two_pass === false) inputs.preview = false;
        // The media panel's pictures guide every part (the engine keeps only the references for a part that continues);
        // without a panel to show them they stay out of the request.
        if (!panel.references?.available() && !panel.comfyNode) delete inputs.media;
        if (!inputs.continue_from) delete inputs.continue_from;
        delete inputs.continue_to;
        return {node: String(value.node), prompt: value.prompt, ...(value.extra_data ? {extra_data: value.extra_data} : {}), ...(api.clientId ? {client_id: api.clientId} : {})};
    }
    function pinStoppedJob(record, ids, job) {
        return model.settle(record, ids.filter(id => model.attemptClip(record, id)?.job === job), 'stopped');
    }
    async function deliverChain(job) {
        if (disposed || !job) return false;
        const previous = jobStatuses.get(job.id);
        if (Number.isFinite(previous?.updated) && job.updated < previous.updated)
            return ['queued', 'running', 'cancelling'].includes(previous.state);
        failures.reconcile(job, previous);
        mostRecentJob = job.id; jobStatuses.set(job.id, job); paintJob(job);
        genbar?.update(barJob(job));
        const completed = new Set();
        let lastCompletedOutput = null;
        let lastCompletedClipId = null;
        for (const block of job.blocks || []) {
            const clip = model.attemptClip(state.record, block.id); if (!clip || clip.job !== job.id) continue;
            if (block.state === 'done' && block.output) {
                if (['queued', 'running'].includes(clip.pending) || !previous?.blocks?.some(old => old.state === 'done' && old.output === block.output)) {
                    completed.add(block.output);
                    lastCompletedOutput = block.output;
                    lastCompletedClipId = clip.id;
                }
                const source = {kind: 'generated', id: block.output};
                await store.getSources([sourceKey(source)]); if (disposed) return false;
                if (model.attemptClip(state.record, block.id)?.job !== job.id) continue;
                const metadata = store.sources.get(sourceKey(source));
                const result = {job: job.id, source, frames: metadata?.frames || block.inputs?.frames,
                    width: metadata?.width, height: metadata?.height,
                    skip_frames: block.skip_frames || 0, skip_audio_samples: block.skip_audio_samples || 0};
                try {
                    if (!metadata || metadata.missing) throw new model.EditError('source');
                    // settle intentionally skips incompatible undo snapshots.
                    // Validate the current clip first so a bad receipt is visible.
                    model.fill(state.record, block.id, result);
                    const applyDefaultColor = isTwoPassVideoMeta(metadata);
                    state.settle(record => {
                        let filled = model.fill(record, block.id, result);
                        if (applyDefaultColor) {
                            const colorDef = defaultTwoPassColor(filled.settings);
                            if (colorDef.enabled && hasColorAdjust(colorDef)) {
                                const filledClip = model.find(filled, block.id);
                                if (filledClip?.source) filled = model.setPicture(filled, block.id, colorToPictureFields(colorDef));
                            }
                        }
                        return filled;
                    });
                } catch (value) {
                    if (!(value instanceof model.EditError)) throw value;
                    state.settle(record => model.fail(record, block.id, 'result_mismatch', job.id));
                    error(value, null, undefined, 'fill');
                }
            } else if (block.state === 'failed') {
                const cause = block.reason || block.error;
                const reason = /^[a-z_]{1,80}$/.test(cause || '') ? cause : 'generation_failed';
                state.settle(record => model.fail(record, block.id, reason, job.id));
            } else if (['cancelled', 'interrupted'].includes(block.state) || (['cancelled', 'interrupted', 'failed'].includes(job.state) && block.state === 'pending')) {
                state.settle(record => pinStoppedJob(record, [block.id], job.id));
            } else if (block.state === 'running' && clip.pending !== 'running') state.settle(record => model.settle(record, [block.id], 'running'));
        }
        // Re-paint AFTER state.settle() so finished clips replace the 99% overlay with the final video.
        const active = ['queued', 'running', 'cancelling'].includes(job.state);
        if (!active) {
            if (comfyNode) comfyNode.freevideoProgress = null;
            if (panel?.comfyNode) panel.comfyNode.freevideoProgress = null;
            for (const block of job.blocks || []) runProgress.delete(`${job.id}:${block.id}`);
            viewModeState.setGenerating?.(false);
        }
        paintJob(job);
        // The status word of a part the engine dropped is read from the job, which arrives after the record is drawn.
        const dropped = job => (job?.blocks || []).filter(block => block.state === 'interrupted').length;
        if (dropped(job) !== dropped(previous) || completed.size) tracks?.refresh?.();
        if (completed.size) {
            player.refresh();
            playerColorControl?.update?.();
            previewView?.syncPreviewState?.();
            const finalOutput = lastCompletedOutput || job.output || [...completed].at(-1);
            if (!active) {
                if (lastCompletedClipId) {
                    const filledClip = model.find(state.record, lastCompletedClipId);
                    if (filledClip) state.seek(filledClip.start);
                }
                if (finalOutput) previewView?.setVideo(mediaURL(api, finalOutput));
            }
        } else if (!active) {
            previewView?.onInterrupted?.();
        }
        genbar?.update(barJob(job)); updateTop(); updateTransport(); studioSidebar?.update?.();
        if (completed.size || (!active && previous?.state !== job.state) || (job.output && job.output !== previous?.output)) {
            const outputs = job.output ? [job.output] : [...completed];
            rememberProjectMedia(outputs);
            library?.refresh({outputs});
        }
        if (!active) jobWatchers.delete(job.id);
        void startHeld();
        return active;
    }
    function watchJob(id) {
        if (disposed) return;
        if (!jobWatchers.has(id)) jobWatchers.set(id, store.watchChain(id, deliverChain));
    }
    function recoverJobs() {
        for (const id of new Set(state.record.tracks[0].clips.map(clip => clip.job).filter(Boolean))) watchJob(id);
    }
    function rememberView() {
        if (!viewReady) return;
        const key = state.record.id || viewKey;
        const value = {selection: state.selection, text: genbar.getText(), playhead: state.playhead,
            zoom: state.zoom, scrollLeft: tracks ? tracks.getScrollLeft() : editorViews.get(key)?.scrollLeft || 0};
        editorViews.set(key, value);
        try {
            // Queued parts stay queued across a reload; they are only planned drafts until sent.
            const waiting = held.map(entry => ({ids: entry.ids, text: entry.text}));
            value.held = waiting;
            localStorage.setItem(viewPrefix + key, JSON.stringify({selection: value.selection, text: value.text, ...(waiting.length ? {held: waiting} : {})}));
            if (state.record.id) localStorage.setItem('fv-editor-last', key);
            localStorage.setItem('fv-editor-opening', JSON.stringify({id: key, name: state.record.name}));
        } catch {}
        // An untouched edit belongs to this tab until it has a saved identity.
        lastDraft = !state.record.id && state.record.tracks.every(track => !track.clips.length) ? key : null;
        try {
            if (lastDraft) globalThis.sessionStorage?.setItem('fv-editor-draft', lastDraft);
            else globalThis.sessionStorage?.removeItem('fv-editor-draft');
        } catch {}
    }
    async function replaceProject(record, key = null, {isInitialOpen = false} = {}) {
        rememberView(); viewReady = false;
        await store.activateProject(record.id).catch(() => {});
        viewKey = record.id || key || 'draft:' + (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);
        let remembered = editorViews.get(viewKey);
        if (!remembered) try { remembered = JSON.parse(localStorage.getItem(viewPrefix + viewKey)); } catch {}
        initialSelection = offerInitial = extendEntry = null;
        projectEpoch++; held.length = 0;
        player.pause(); for (const stop of jobWatchers.values()) stop(); jobWatchers.clear(); jobStatuses.clear(); progress.clear(); runProgress.clear(); failures.clear(); progressConnection?.reset();
        mostRecentJob = null; submissionFailure = null; genbar?.update(null); queue.reset(record); stopExport?.(); stopExport = null; exportStatus = exportSnapshot = null; exportButton.textContent = t('Export', '导出');
        suppressSave = true; try { state.replace(record); savedContent = content(record); } finally { suppressSave = false; }
        panel.onProjectLoaded?.(record);
        applyProjectToNodes(record, {isInitialOpen});
        actions.getSlots?.()?.reset?.();
        studioSidebar?.update?.();
        const width = tracksHost.clientWidth - 148; if (width > 0) state.setZoom(model.openingZoom(width, record));
        tracks?.setScrollLeft(0);
        // An empty edit opens with one part's length selected at the start, ready to generate.
        const selectInitial = () => { if (!store.generationAvailable) return; initialSelection = state.select({kind: 'range', start: 0,
            frames: Math.round(Math.min(15, capability.maxSeconds ?? 15) * model.FPS), tracks: ['v1', 'a1']}); };
        const epoch = projectEpoch;
        let pointer = null;
        const rememberPointer = event => { if (event.isTrusted) pointer = event; };
        // Once the pointer has left the tracks there is no hint to refresh there.
        const leftTracks = () => { pointer = null; };
        tracksHost.addEventListener('pointermove', rememberPointer, true); tracksHost.addEventListener('pointerleave', leftTracks);
        const forgetPointer = () => { tracksHost.removeEventListener('pointermove', rememberPointer, true); tracksHost.removeEventListener('pointerleave', leftTracks); };
        listeners.push(forgetPointer);
        // Explicit parts are the existing persisted marker for manual borders.
        // Keep them even if a later response lowers the limit; maxRequestFrames
        // still checks the real request before submission.
        const keepManualParts = value => ({...value,
            get maxSeconds() { return Math.max(value.maxSeconds, (state.selection?.parts?.[0] || 0) / model.FPS); },
            get maxFollowSeconds() { return Math.max(value.maxFollowSeconds, ...((state.selection?.parts || []).map(count => count / model.FPS))); }});
        capability = keepManualParts(store.capabilities(record, value => {
            if (disposed || epoch !== projectEpoch) return;
            capability = keepManualParts(value); tracks?.refresh?.();
            pictureTools.update();
            if (initialSelection && state.selection === initialSelection) selectInitial();
            genbar?.update(mostRecentJob ? barJob(jobStatuses.get(mostRecentJob)) : null);
            // Refresh the active gesture's existing hint through the track pointer handler.
            if (pointer) tracks?.element.dispatchEvent(new PointerEvent('pointermove', {pointerId: pointer.pointerId,
                clientX: pointer.clientX, clientY: pointer.clientY, buttons: pointer.buttons, bubbles: true}));
            forgetPointer();
        })); if (disposed) return;
        // A restored edit remains usable offline with its existing placeholders.
        await completeSources().catch(value => error(value, null, undefined, 'sources')); if (disposed) return; recoverJobs();
        state.restoreView(remembered);
        // Also when generating is confirmed only after the edit has opened.
        offerInitial = () => { if (epoch === projectEpoch && !state.selection && state.record.tracks.every(track => !track.clips.length)) selectInitial(); };
        offerInitial();
        // Strictly restore THIS project's prompt and enhancer versions (never leak previous project's text)
        const savedProjectPrompt = typeof record?.settings?.prompt === 'string' ? record.settings.prompt : null;
        const savedPromptVersions = (record?.settings?.prompt_versions && typeof record.settings.prompt_versions === 'object')
            ? record.settings.prompt_versions : null;
        const clipPrompt = record?.tracks?.[0]?.clips?.findLast?.(c => c.text?.trim())?.text
            || record?.tracks?.[0]?.clips?.find(c => c.text?.trim())?.text
            || '';
        const activePrompt = savedProjectPrompt !== null
            ? savedProjectPrompt
            : (typeof remembered?.text === 'string' && remembered.text.trim())
                ? remembered.text
                : clipPrompt;
        restoringProject = true;
        try {
            genbar?.setText(activePrompt);
            if (studioSidebar?.setProjectPrompt) {
                studioSidebar.setProjectPrompt(activePrompt, savedPromptVersions);
            } else {
                studioSidebar?.setPrompt?.(activePrompt, true);
            }
            actions.syncSlots?.();
            studioSidebar?.update?.();
        } finally {
            restoringProject = false;
        }
        tracks?.setScrollLeft(remembered?.scrollLeft);
        // Only parts still waiting as drafts come back; one that has since been sent or changed is left alone.
        for (const entry of Array.isArray(remembered?.held) && !store.generationGone ? remembered.held : []) {
            if (!Array.isArray(entry?.ids) || typeof entry.text !== 'string') continue;
            const clips = entry.ids.map(id => model.find(state.record, id));
            if (!clips.length || clips.some(clip => !clip || clip.source || clip.pending !== 'draft' || clip.job) || entry.ids.some(isHeld)) continue;
            held.push({ids: [...entry.ids], text: entry.text}); markHeld(entry.ids, true);
        }
        viewReady = true;
        if (record.id) try { localStorage.setItem('fv-editor-last', record.id); localStorage.setItem(usedPrefix + record.id, String(Date.now())); } catch {}
        updateTransport(); if (remembered?.held?.length) rememberView(); if (held.length) void startHeld();
    }
    async function switchProject(id) {
        if (switching || closing || id && id === state.record.id) return;
        captureCurrentWorkspaceToRecord();
        switching = true; element.inert = true; updateTop();
        try {
            await queue.flush();
            if (queue.dirty) { notify(saveErrorText(queue.failure, t), EDITOR_ISSUE, failureKind('save', {reason: queue.failure?.reason || queue.failure?.status})); return; }
            const record = id ? await store.load(id) : initial({blank: true});
            if (!disposed && record) {
                if (emptyEdit()) await discardProject({automatic: true});
                await replaceProject(record); if (!id) { queue.enqueue(state.record); } menu.hidden = true;
            }
        } catch (value) {
            const reason = deleteEditText(t)[value?.reason];
            if (reason) notify(reason); else error(value, null, undefined, 'open-load');
        } finally { switching = false; element.inert = false; updateTop(); }
    }
    const emptyEdit = () => discardEmptyEdit(state.record, initial({blank: true}), {busy: jobActive(), hasMedia: store.uploading})
        || discardEmptyEdit(state.record, initial(), {busy: jobActive(), hasMedia: store.uploading});
    function forgetProject() {
        const keys = new Set([state.record.id, viewKey].filter(Boolean));
        for (const key of keys) editorViews.delete(key);
        if (keys.has(lastDraft)) lastDraft = null;
        try {
            for (const key of keys) { localStorage.removeItem(viewPrefix + key); localStorage.removeItem(usedPrefix + key); }
            if (keys.has(localStorage.getItem('fv-editor-last'))) localStorage.removeItem('fv-editor-last');
            if (keys.has(globalThis.sessionStorage?.getItem('fv-editor-draft'))) globalThis.sessionStorage?.removeItem('fv-editor-draft');
        } catch {}
        viewReady = false; // replaceProject/close must not remember the deleted edit again.
    }
    async function discardProject({automatic = false} = {}) {
        if (state.record.id) try { await store.deleteProject(state.record.id); }
        catch (value) {
            // The last window to leave will remove a shared empty edit. Earlier
            // windows must still be able to leave, quietly releasing their lease.
            if (!automatic || value?.reason !== 'project_in_use') throw value;
        }
        queue.reset(); forgetProject();
    }
    async function deleteCurrentProject() {
        if (switching || closing) return;
        switching = true; element.inert = true; updateTop();
        try {
            const words = deleteEditText(t);
            if (jobActive()) throw {reason: 'generation_active'};
            await queue.flush(); releaseStamp();
            if (queue.dirty) { notify(saveErrorText(queue.failure, t), EDITOR_ISSUE, failureKind('save', {reason: queue.failure?.reason})); return; }
            // Load the replacement before deleting, so a read failure keeps the edit open.
            const rows = (await store.projects()).filter(row => row.id !== state.record.id);
            // Most recently used: the order the edits were opened, then the last save.
            const order = id => { try { return Number(localStorage.getItem(usedPrefix + id)) || 0; } catch { return 0; } };
            rows.sort((a, b) => order(b.id) - order(a.id) || String(b.updated_at).localeCompare(String(a.updated_at)));
            const record = rows.length ? await store.load(rows[0].id) : initial({blank: true});
            if (!record) throw new Error(words.delete_failed);
            await discardProject();
            await replaceProject(record); menu.hidden = true; title.setAttribute('aria-expanded', 'false'); title.focus();
        } catch (value) {
            const words = deleteEditText(t); notify(words[value?.reason] || words.delete_failed, EDITOR_ISSUE, failureKind('delete', {reason: value?.reason}));
        } finally { switching = false; element.inert = false; updateTop(); }
    }
    function confirmDelete() {
        const words = deleteEditText(t, state.record.name);
        menu.replaceChildren();
        menu.append(el('p', 'fv-ed-delete-question', words.confirm));
        const remove = button(words.remove, deleteCurrentProject, 'fv-ed-delete-confirm');
        const cancel = button(words.cancel, showMenu);
        menu.append(remove, cancel); cancel.focus();
    }
    async function showMenu() {
        menu.replaceChildren(); menu.hidden = false; title.setAttribute('aria-expanded', 'true');
        const name = el('input', 'fv-ed-rename'); name.value = state.record.name; name.setAttribute('aria-label', t('Edit name', 'дї®ж”№еђЌе­—'));
        const commit = () => { if (name.value.trim()) state.apply(t('Rename', 'ж”№еђЌ'), record => model.rename(record, name.value.trim())); };
        name.onchange = commit; name.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault(); commit(); menu.hidden = true; title.setAttribute('aria-expanded', 'false'); title.focus();
        } };
        const fresh = button(t('New', 'ж–°е»є'), () => switchProject(null)); fresh.setAttribute('role', 'menuitem');
        menu.append(name, fresh);
        pictureTools.appendMenu(menu);
        const remove = button(deleteEditText(t).item, confirmDelete, 'fv-ed-delete'); remove.setAttribute('role', 'menuitem'); menu.append(remove);
        try {
            // The current edit is already named in the box at the top.
            const rows = (await store.projects()).filter(row => row.id !== state.record.id && !hiddenEmptyEdit(row, initial())); if (disposed || menu.hidden || !menu.contains(name)) return;
            if (rows.length) { const line = el('div'); line.setAttribute('role', 'separator'); menu.append(line); }
            for (const row of rows) { const item = button(row.name || new Date(row.updated_at).toLocaleDateString(), () => switchProject(row.id), 'fv-ed-project'); item.setAttribute('role', 'menuitem'); item.title = item.textContent; menu.append(item); }
        } catch (value) { error(value, null, undefined, 'projects'); }
        name.focus(); name.select();
    }
    const actions = {
        openSidebarTab: () => setRightTab('media'),
        closeAdjustPanel: () => setRightTab('media'),
        isAdjustActive: () => activeRightTab === 'adjust',
        onAdjustAvailability: hasAvailable => {
            adjustTabBtn.disabled = !hasAvailable;
            if (!hasAvailable && activeRightTab === 'adjust') {
                setRightTab('media');
            }
        },
        error: error, 
        editError: error, 
        notify: notify,
        openMediaInfo: ({ id, row, clip } = {}) => {
            showMediaInfo({ id, row, clip, t, actions, parent: element || document.body });
        },
        setSidebarPrompt: text => {
            studioSidebar?.setPrompt?.(text, true);
        },
        sources: store.sources, 
        waveform: key => store.waveform(key), 
        mediaURL: value => mediaURL(api, value),
        projectToken: () => initializing ? null : projectEpoch,
        togglePlay: () => player.toggle(),
        pause: () => player.pause(),
        async previewSource(source) {
            if (closing || disposed) return;
            const cached = store.sources.get(sourceKey(source));
            if (!initializing || (!cached?.video && !cached?.audio)) await store.getSources([sourceKey(source)]);
            if (!closing && !disposed) player.previewSource(source);
        },
        generationLimits: () => ({maxSeconds: capability.maxSeconds, maxFollowSeconds: capability.maxFollowSeconds}),
        generationAvailable: () => store.generationAvailable,
        importFiles: (files, options) => library?.importFiles(files, options),
        rememberProjectMedia,
        gestureStart({selectionGesture = false} = {}) {
            pointerEditing = true;
            if (selectionGesture && !menu.hidden) { menu.hidden = true; updateTransport(); }
        },
        gestureEnd() { releaseStamp(); },
        insertSource(value, {loadMetadata = false} = {}) {
            // Early library double-clicks/Enter must target the restored edit.
            if (initializing) return handle.ready.then(() => {
                if (!initializing && !closing && !disposed) return actions.insertSource(value, {loadMetadata});
            });
            if (loadMetadata) {
                const epoch = projectEpoch;
                return store.getSources([sourceKey(value.source)]).then(() => {
                    if (!closing && !disposed && epoch === projectEpoch) return actions.insertSource(value);
                });
            }
            const metadata = store.sources.get(sourceKey(value.source));
            try { state.apply(t('Insert clip', 'ж”ѕе…Ґзґ жќђ'), record => {
                let next = model.insertSource(record, {
                    ...value, width: metadata?.width ?? value.width, height: metadata?.height ?? value.height, text: value.text ?? metadata?.text,
                    at: value.at ?? model.duration(record)});
                if (isTwoPassVideoMeta(metadata)) {
                    const colorDef = defaultTwoPassColor(next.settings);
                    if (colorDef.enabled && hasColorAdjust(colorDef)) {
                        const beforeIds = new Set(record.tracks.filter(tr => tr.kind === 'video').flatMap(tr => tr.clips).map(c => c.id));
                        const inserted = next.tracks.filter(tr => tr.kind === 'video').flatMap(tr => tr.clips).find(c => !beforeIds.has(c.id) && c.source);
                        if (inserted) next = model.setPicture(next, inserted.id, colorToPictureFields(colorDef));
                    }
                }
                return next;
            }, {clearRange: state.selection !== initialSelection});
                if (value?.source) rememberProjectMedia([sourceKey(value.source)]);
                return {ok: true};
            } catch (valueError) {
                if (!(valueError instanceof model.EditError)) throw valueError;
                valueError.displayFrame = value.at ?? model.duration(state.record); error(valueError, null, undefined, 'insert');
                return {ok: false, reason: valueError.code};
            }
        },
        reasonText: value => editorErrorText(value, t),
        failureText: id => failures.text(id),
        // A part that was running when the engine went away, as opposed to one the user stopped.
        interrupted: clip => clip.pending === 'stopped' && !clip.source && !!clip.job
            && (jobStatuses.get(clip.job)?.blocks || []).some(block => block.state === 'interrupted' && model.attemptClip(state.record, block.id)?.id === clip.id),
        selectedFailure() {
            const clip = state.selection?.kind === 'clip' && state.record.tracks.flatMap(track => track.clips).find(clip => state.selection.ids.includes(clip.id) && clip.pending === 'failed');
            if (clip) return {id: clip.id, text: failures.text(clip.id)};
            return submissionFailure === JSON.stringify(state.selection) ? {id: 'submission', text: failures.text('submission')} : null;
        },
        async downloadFailure(id) {
            if (disposed || id !== 'submission' && !model.find(state.record, id)) return;
            if (id !== 'submission') state.select({kind: 'clip', ids: [id]});
            await genbar.downloadFailure(actions.selectedFailure()?.id || id);
        },
        downloadFailureReport: (id, options) => failures.download(id, options),
        supportedSelection(selection = state.selection) {
            if (selection?.kind === 'clip' && selection.ids.some(id => isText(model.find(state.record, id)))) return false;
            const range = selectionRange(selection); if (!range) return false;
            if (selection.kind === 'range' && !['v1', 'a1'].every(id => selection.tracks.includes(id))) return false;
            if (selection.kind === 'gap' && selection.track !== 'v1') return false;
            try {
                const selected = selectionClips(selection);
                if (selected.length && selected.every(clip => clip.pending && !clip.source))
                    model.prepare(state.record, selected.map(clip => clip.id));
                else {
                    const videoClips = state.record.tracks[0]?.clips || [];
                    const hasOverlap = videoClips.some(c => c.start < range.start + range.frames && c.start + c.frames > range.start);
                    if (!hasOverlap) return true;
                    model.planRange(state.record, {...range, target: 'both'});
                }
                return true;
            }
            catch (value) { if (value instanceof model.EditError) return value.code === 'busy'; throw value; }
        },
        // Another part generating is no reason: the server runs parts one after another.
        canGenerate(text, selection = state.selection) {
            return store.generationAvailable && actions.supportedSelection(selection);
        },
        needsText(selection = state.selection) {
            return false;
        },
        // Only where earlier footage is continued: a part right after an extendable clip, or a range split into several parts.
        findSurroundingClips(customRange = null) {
            const allVideoClips = state.record?.tracks?.[0]?.clips?.filter(clip => clip.source || clip.pending).sort((a, b) => a.start - b.start) || [];
            const sourceVideoClips = allVideoClips.filter(clip => Boolean(clip.source));
            const resolveLeftForTarget = targetClip => {
                if (!targetClip) return null;
                if (targetClip.source) return targetClip;
                if (targetClip.follows) {
                    const followed = sourceVideoClips.find(c => c.id === targetClip.follows);
                    if (followed) return followed;
                }
                return sourceVideoClips.find(c => c.id !== targetClip.id && Math.abs((c.start + c.frames) - targetClip.start) <= 4) || null;
            };
            const range = customRange || (state.selection?.kind === 'range' || state.selection?.kind === 'gap' ? selectionRange() : null);
            if (range) {
                const rangeEnd = range.start + range.frames;
                const leftClip = sourceVideoClips.find(c => Math.abs((c.start + c.frames) - range.start) <= 4) || null;
                const rightClip = sourceVideoClips.find(c => Math.abs(c.start - rangeEnd) <= 4) || null;
                return { leftClip, rightClip };
            }
            const selIds = state.selection?.kind === 'clip' ? state.selection.ids : [];
            const selectedClip = selIds.length ? allVideoClips.find(c => selIds.includes(c.id)) : null;
            const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
            const clipAtPlayhead = allVideoClips.find(c => pos >= c.start && pos < c.start + c.frames);
            let leftClip = null;
            if (selectedClip) {
                leftClip = resolveLeftForTarget(selectedClip);
            } else if (clipAtPlayhead) {
                leftClip = resolveLeftForTarget(clipAtPlayhead);
            } else {
                // Only treat playhead in empty space as continuation when it sits right at the end of a clip
                leftClip = sourceVideoClips.find(c => Math.abs((c.start + c.frames) - pos) <= 4) || null;
            }
            // A right clip only exists if there is an explicit gap selection between clips
            const rightClip = (leftClip && state.selection?.kind === 'gap') ? sourceVideoClips.find(c => c.start >= leftClip.start + leftClip.frames + 4) : null;
            return { leftClip, rightClip };
        },
        getSurroundingMedia() {
            if (!store.generationAvailable) return null;
            const { leftClip, rightClip } = actions.findSurroundingClips();
            let leftUrl = null, rightUrl = null, leftTime = 0, rightTime = 0;
            const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
            if (leftClip?.source) {
                const leftKey = sourceKey(leftClip.source);
                const leftSource = store.sources.get(leftKey);
                leftUrl = leftSource ? mediaURL(api, leftSource.output || leftSource.path) : null;
                if (pos >= leftClip.start && pos < leftClip.start + leftClip.frames) {
                    leftTime = Math.max(0, (pos - leftClip.start + (leftClip.in || 0)) / 24);
                } else {
                    leftTime = Math.max(0, (leftClip.in + leftClip.frames - 1) / 24);
                }
            }
            if (rightClip?.source) {
                const rightKey = sourceKey(rightClip.source);
                const rightSource = store.sources.get(rightKey);
                rightUrl = rightSource ? mediaURL(api, rightSource.output || rightSource.path) : null;
                rightTime = Math.max(0, rightClip.in / 24);
            }
            return { leftClip, rightClip, leftUrl, rightUrl, leftTime, rightTime };
        },
        isTransitionBridge() {
            if (!store.generationAvailable || !actions.supportedSelection()) return false;
            const { leftClip, rightClip } = actions.findSurroundingClips();
            const activeSlots = actions.getActiveSlots?.();
            const hasSlots = Boolean(activeSlots?.first && activeSlots?.last);
            return Boolean((leftClip && rightClip) || hasSlots);
        },
        firstFrameVisible() {
            if (!store.generationAvailable || !actions.supportedSelection()) return false;
            const range = selectionRange(); if (!range) return false;
            const head = state.record.tracks[0].clips.find(clip => clip.start === range.start);
            const before = !!head && model.continuesBefore(state.record, head.id) && state.record.tracks[0].clips.some(clip =>
                clip.start + clip.frames === range.start && clip.source && clip.extend && clip.in + clip.frames === clip.length);
            return before || model.rangeParts(state.record, {...range, ...capability}).length > 1;
        },
        // Pictures that guide a new part: the creative panel's media rows; a part that continues shows only its references.
        references: panel.references ? {source: panel.references, notify, size: () => capability.generationSize || generationSize(state.record),
            visible: () => store.generationAvailable && actions.supportedSelection() ? partStart() : null} : null,
        setFirstFrame: value => { state.apply(t('First-frame reference', 'й¦–её§еЏ‚иЂѓ'), record => model.setFlag(record, 'first_frame_reference', value)); },
        // The sampling data and models the next generated part would still download first.
        assets: {api, query: () => {
            const size = capability.generationSize || generationSize(state.record), set = state.record.settings || {};
            const base = Math.max(1, Math.min(32, Number(set.base_steps) || 8));
            const refine = Math.max(1, Math.min(31, Number(set.refine_steps) || 3));
            return new URLSearchParams({width: size.width, height: size.height, seconds: 5, task: 't2va', enhance: '0',
                base_steps: base, refine_steps: refine, two_pass: set.two_pass === false ? '0' : '1'});
        }},
        previewRange: selection => genbar?.preview(selection),
        async estimate(selection) {
            const range = selectionRange(selection); if (!range) return null;
            let seconds = 0;
            for (const count of model.rangeParts(state.record, {...range, ...capability})) { const value = capability.estimate(count); if (value == null) return null; seconds += value; }
            return seconds;
        },
        setPreviewMode(mode) {
            viewModeState.setMode?.(mode);
        },
        isClipPreview(clip) {
            if (!clip?.source) return false;
            const meta = store.sources.get(sourceKey(clip.source));
            return Boolean(meta?.preview === true);
        },
        getActivePreviewClip() {
            const videoClips = state.record?.tracks?.[0]?.clips || [];
            let target = null;
            if (state.selection?.kind === 'clip' && state.selection.ids?.length) {
                target = videoClips.find(c => state.selection.ids.includes(c.id)) || null;
            }
            if (!target) {
                const pos = Number.isFinite(state.playhead) ? state.playhead : 0;
                target = videoClips.find(c => c.source && pos >= c.start && pos < c.start + c.frames)
                    || videoClips.find(c => c.source && Math.abs((c.start + c.frames) - pos) <= 4)
                    || null;
            }
            if (!target?.source) return null;
            if (target.pending && ['queued', 'running', 'generating'].includes(target.pending)) return null;
            const meta = store.sources.get(sourceKey(target.source));
            if (!meta?.preview) return null;
            const video = meta.path || (target.source.kind === 'generated' ? target.source.id : `FreeVideo/${target.source.id}/video.mp4`);
            return {
                clip: target,
                meta,
                video,
                available: meta.second_pass_available !== false,
                geometry: meta.preview_geometry || null,
            };
        },
        async runSecondPass(clipId = null) {
            if (disposed || closing || initializing) return {say: t('Opening the edit…', '正在打开…')};
            if (!store.generationAvailable) return {say: t('Restart FreeVideo to generate.', '请重新启动 FreeVideo 后再生成。')};
            const anyGenerating = state.record?.tracks?.[0]?.clips?.some(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));
            if (anyGenerating || generationBusy) {
                const msg = t('A generation is already in progress.', 'Генерация уже выполняется.');
                notify(msg);
                return {say: msg};
            }
            const videoClips = state.record?.tracks?.[0]?.clips || [];
            const clip = clipId
                ? videoClips.find(c => c.id === clipId)
                : actions.getActivePreviewClip()?.clip;
            if (!clip?.source) return {say: t('Select a preview clip first.', 'Сначала выберите клип-превью.')};
            const key = sourceKey(clip.source);
            if (!store.sources.get(key)) await store.getSources([key]);
            if (disposed || closing) return;
            const meta = store.sources.get(key);
            if (!meta?.preview) return {say: t('This clip is already full resolution.', 'Этот клип уже в полном разрешении.')};
            if (meta.second_pass_available === false) {
                const msg = t('First-pass data was deleted for this preview. Generate a new preview to use Run second pass.',
                    'Данные первого прохода этого превью были удалены. Сгенерируйте превью заново.');
                notify(msg);
                return {say: msg};
            }
            const previewPath = meta.path || (clip.source.kind === 'generated' ? clip.source.id : `FreeVideo/${clip.source.id}/video.mp4`);
            const epoch = projectEpoch;
            submissionFailure = null; genbar?.update(null);
            generationBusy = true; updateTop(); updateTransport(); studioSidebar?.update?.();
            generationDone = new Promise(resolve => { finishGeneration = resolve; });
            let ids = [], prepared = null, beforeAttempt = null, priorSelection = null, priorText = null, frozen = null;
            try {
                frozen = await snapshot();
                if (epoch !== projectEpoch || closing || disposed || !store.generationAvailable) return;
                beforeAttempt = state.record; priorSelection = state.selection; priorText = state.rangeText;
                const maxSec = Math.max(capability.maxSeconds || 15, Math.ceil(clip.frames / model.FPS) + 2);
                const maxFollow = Math.max(capability.maxFollowSeconds || 15, Math.ceil(clip.frames / model.FPS) + 2);
                state.apply(t('Run second pass', 'Запустить 2-й проход'), record => {
                    const current = model.find(record, clip.id);
                    if (!current?.source) throw new model.EditError('missing');
                    const next = model.planRange(record, {
                        start: current.start,
                        frames: current.frames,
                        target: 'both',
                        text: current.text || '',
                        maxSeconds: maxSec,
                        maxFollowSeconds: maxFollow,
                    });
                    ids = next.tracks[0].clips
                        .filter(c => c.start >= current.start && c.start < current.start + current.frames && c.pending && !['queued', 'running'].includes(c.pending))
                        .map(c => c.id);
                    return model.prepare(next, ids);
                }, {checkpoint: true});
                for (const id of ids) sending.add(id);
                prepared = state.record;
                const targetId = ids[0] || clip.id;
                const preparedClip = model.find(prepared, targetId);
                const nodeInputs = frozen.prompt[frozen.node].inputs;
                Object.assign(nodeInputs, {
                    preview: false,
                    refine_from: previewPath,
                    two_pass: true,
                    force_regenerate: false,
                    continue_from: '',
                    frames: 0,
                    first_frame_reference: false,
                    voice_reference: false,
                    hide_tail: false,
                });
                delete nodeInputs.media;
                delete nodeInputs.first;
                delete nodeInputs.last;
                delete nodeInputs.references;
                delete nodeInputs.loras;
                delete nodeInputs.conditioning;
                const validFrames = Math.max(39, 5 + Math.ceil(Math.max(0, clip.frames - 5) / 17) * 17);
                const seedVal = Number.isInteger(Number(nodeInputs.seed)) && Number(nodeInputs.seed) >= 0 ? Number(nodeInputs.seed) : 0;
                const blocks = [{
                    id: targetId,
                    part: preparedClip?.part || targetId,
                    after: null,
                    before: null,
                    text: (clip.text && clip.text.trim()) ? clip.text.trim() : 'Run second pass',
                    frames: validFrames,
                    seed: seedVal,
                }];
                const job = await store.startChain({...frozen, blocks, queue: true});
                if (!job && !store.generationAvailable) {
                    if (epoch === projectEpoch) {
                        state.settle(record => restoreGeneration(record, beforeAttempt, prepared));
                        state.select(priorSelection, {text: priorText});
                    }
                    return;
                }
                if (!job?.id) throw new Error('chain_missing');
                if (epoch !== projectEpoch) return;
                state.settle(record => model.assignJob(record, ids, job.id, {prepared}));
                queue.enqueue(state.record);
                failures.remember(job, frozen);
                mostRecentJob = job.id; jobStatuses.set(job.id, job); genbar?.update(job); watchJob(job.id);
                actions.setPreviewMode?.('preview');
                return {ok: true, job: job.id};
            } catch (value) {
                if (epoch === projectEpoch) {
                    if (ids.length) state.settle(record => model.settle(record, ids, 'draft'));
                    failures.submission(value, frozen, clip.text || '');
                    error(value, 'generate');
                }
                throw value;
            } finally {
                for (const id of ids) sending.delete(id);
                if (disposed && ids.length) queue.enqueue(state.record);
                generationBusy = false; finishGeneration?.(); generationDone = null; finishGeneration = null;
                updateTop(); updateTransport(); studioSidebar?.update?.(); previewView?.syncPreviewState?.();
            }
        },
        async generateFromSidebar(text = '') {
            if (disposed || closing || initializing) return {say: t('Opening the editвЂ¦', 'ж­ЈењЁж‰“ејЂвЂ¦')};
            let selection = state.selection;
            if (actions.selectionHeld()) return {say: t('Queued', 'жЋ’йџдё­')};
            if (busySelection(selection)) return {say: t('This part is generating.', 'иї™дёЂж®µж­ЈењЁз”џж€ђгЂ‚')};

            // Check if ANY clip on timeline is currently generating or queued
            const anyGenerating = state.record?.tracks?.[0]?.clips?.some(c => c.pending && ['queued', 'running', 'generating'].includes(c.pending));
            if (anyGenerating) {
                return {say: t('A generation is already in progress.', 'Р“РµРЅРµСЂР°С†РёСЏ СѓР¶Рµ РІС‹РїРѕР»РЅСЏРµС‚СЃСЏ.')};
            }

            const videoClips = state.record?.tracks?.[0]?.clips || [];
            const activeSlots = actions.getSlots?.();
            const { leftClip, rightClip } = actions.findSurroundingClips();
            const isGap = selection?.kind === 'gap' && Boolean(leftClip && rightClip);
            const userCustomFirst = Boolean(activeSlots?.slotState?.first?.isManual);
            const userClearedFirst = Boolean(activeSlots?.isManualCleared?.('first'));
            const contCandidate = (!isGap && !userCustomFirst && !userClearedFirst && leftClip)
                ? leftClip
                : null;
            const sourceClip = contCandidate ? model.find(state.record, contCandidate.id) : null;
            const canContinue = Boolean(sourceClip && sourceClip.source && sourceClip.extend && (!sourceClip.speed || sourceClip.speed === 1) && !actions.isClipPreview(sourceClip));

            if (canContinue) {
                // Native video continuation: MUST link via model.extendClip (sets follows: sourceClip.id)
                // so model.generationRequest populates block.after and backend runs continue_from with latent motion inertia!
                const existingDraft = videoClips.find(c => !c.source && c.pending && !['queued', 'running'].includes(c.pending)
                    && (c.follows === sourceClip.id || Math.abs(c.start - (sourceClip.start + sourceClip.frames)) <= 1));

                if (existingDraft && existingDraft.follows === sourceClip.id) {
                    const partClips = videoClips.filter(c => !c.source && c.pending && !['queued', 'running'].includes(c.pending)
                        && (c.id === existingDraft.id || (existingDraft.part && c.part === existingDraft.part)));
                    const draftIds = partClips.flatMap(c => model.pair(state.record, c.id).map(m => m.id));
                    selection = state.select({kind: 'clip', ids: draftIds});
                } else {
                    const maxFollow = Number.isFinite(capability.maxFollowSeconds) ? capability.maxFollowSeconds : model.RULES.maxSeconds;
                    const maxSec = Number.isFinite(capability.maxSeconds) ? capability.maxSeconds : model.RULES.maxSeconds;
                    const requestedSec = (selection?.kind === 'range' && Math.abs(selection.start - (sourceClip.start + sourceClip.frames)) <= 4)
                        ? selection.frames / model.FPS
                        : existingDraft
                            ? existingDraft.frames / model.FPS
                            : Number(state.record?.settings?.seconds || 10);
                    const desiredSeconds = model.continuedSeconds(requestedSec, maxFollow);
                    const members = model.pair(state.record, sourceClip.id);
                    const spare = Math.max(0, Math.min(...members.map(m => m.length - m.in - m.frames)));
                    const beforeIds = new Set(state.record.tracks[0].clips.map(c => c.id));
                    state.apply(t('Continue video', 'РџСЂРѕРґРѕР»Р¶РёС‚СЊ РІРёРґРµРѕ'), record => {
                        let base = record;
                        if (existingDraft && existingDraft.follows !== sourceClip.id) {
                            const dropIds = model.pair(base, existingDraft.id).map(m => m.id);
                            if (dropIds.length) base = model.remove(base, dropIds);
                        }
                        return model.extendClip(base, sourceClip.id, spare + Math.round(desiredSeconds * model.FPS), {
                            maxSeconds: maxSec,
                            maxFollowSeconds: maxFollow
                        });
                    }, {checkpoint: true});
                    const added = state.record.tracks[0].clips.filter(c => !beforeIds.has(c.id));
                    if (added.length) {
                        const addedIds = added.flatMap(c => model.pair(state.record, c.id).map(m => m.id));
                        selection = state.select({kind: 'clip', ids: addedIds});
                    }
                }
            } else {
                const uncompletedDraft = videoClips.find(c => !c.source && c.pending && !['queued', 'running'].includes(c.pending));
                if (uncompletedDraft && uncompletedDraft.follows && (userCustomFirst || userClearedFirst)) {
                    const start = uncompletedDraft.start, frames = uncompletedDraft.frames;
                    state.apply(t('New video segment', 'РќРѕРІС‹Р№ С„СЂР°РіРјРµРЅС‚ РІРёРґРµРѕ'), record => {
                        const dropIds = model.pair(record, uncompletedDraft.id).map(m => m.id);
                        return dropIds.length ? model.remove(record, dropIds) : record;
                    }, {checkpoint: true});
                    selection = state.select({kind: 'range', start, frames, tracks: ['v1', 'a1']});
                } else if (selection?.kind === 'clip' || !actions.supportedSelection(selection)) {
                    if (uncompletedDraft) {
                        const draftIds = model.pair(state.record, uncompletedDraft.id).map(m => m.id);
                        selection = state.select({kind: 'clip', ids: draftIds});
                    } else {
                        const sec = Number(state.record?.settings?.seconds || 10);
                        const frames = Math.round(sec * model.FPS);
                        let startPos = model.duration(state.record);
                        if (selection?.kind === 'clip' && selection.ids?.length) {
                            const selectedClip = videoClips.find(c => selection.ids.includes(c.id));
                            if (selectedClip) {
                                startPos = selectedClip.start + selectedClip.frames;
                            }
                        }
                        const spot = emptySpot({kind: 'range', start: startPos, frames, tracks: ['v1', 'a1']})
                            || {kind: 'range', start: startPos, frames, tracks: ['v1', 'a1']};
                        selection = state.select(spot);
                    }
                }
            }
            const res = await actions.press(text);
            if (res?.say && actions.notify && res.say !== t('Queued', 'жЋ’йџдё­')) {
                actions.notify(res.say);
            }
            return res;
        },
        async generate({target = 'both', text = '', label = t('Generate', 'з”џж€ђ'), selection = state.selection} = {}) {
            if (target !== 'both' || !actions.supportedSelection(selection)) throw new model.EditError('unsupported');
            if (!actions.canGenerate(text, selection)) throw new model.EditError('text');
            if (typeof actions.checkLorasBeforeGenerate === 'function') {
                const loraAnalysis = await actions.checkLorasBeforeGenerate();
                if (disposed || closing) return {cancelled: true};
                if (loraAnalysis?.warnings?.length) {
                    const proceed = await confirmLoraWarningsModal({analysis: loraAnalysis, t});
                    if (!proceed || disposed || closing) return {cancelled: true};
                }
            }
            submissionFailure = null; genbar?.update(null);
            const shown = selection === state.selection;
            generationBusy = true; updateTop(); updateTransport();
            generationDone = new Promise(resolve => { finishGeneration = resolve; });
            let ids = [], prepared = null, beforeAttempt = null, priorSelection = null, priorText = null, submittedSelection = null, frozen = null;
            const epoch = projectEpoch, range = selectionRange(selection), selectedIds = selectionClips(selection).map(clip => clip.id);
            sendingRanges.add(range);
            try {
                frozen = await snapshot(); if (epoch !== projectEpoch || closing || disposed || !store.generationAvailable) return;
                beforeAttempt = state.record; priorSelection = state.selection; priorText = state.rangeText;
                state.apply(label, record => {
                    const selected = selectedIds.map(id => model.find(record, id)).filter(Boolean), alreadyPlanned = selected.length && selected.every(clip => !clip.source && clip.pending && !['queued', 'running'].includes(clip.pending));
                    let next = alreadyPlanned ? model.startAttempt(record, selected.map(clip => clip.id), text) : model.planRange(record, {...range, target: 'both', text, maxSeconds: capability.maxSeconds, maxFollowSeconds: capability.maxFollowSeconds});
                    if (!record.tracks[0].clips.length && text.trim()) next = model.rename(next, model.truncateText(text.trim(), 40));
                    ids = next.tracks[0].clips.filter(clip => clip.start >= range.start && clip.start < range.start + range.frames && clip.pending && !['queued', 'running'].includes(clip.pending)).map(clip => clip.id);
                    return model.prepare(next, ids);
                }, {checkpoint: true});
                for (const id of ids) sending.add(id);
                prepared = state.record;
                // Only a press on what is still chosen moves the choice; a part started in the background
                // leaves whatever the user has moved on to, and what they typed there.
                submittedSelection = shown && state.selection === selection ? state.select({kind: 'clip', ids}) : state.selection; await completeSources();
                const paths = Object.fromEntries([...store.sources].map(([key, value]) => [key, value.path]));
                const request = model.generationRequest(prepared, ids, {text, paths, queue: true});
                const beforeKeys = model.generationBefore(prepared, ids), sizes = new Map(store.sources);
                for (const key of beforeKeys.filter(key => key?.startsWith('chain:'))) {
                    const job = await store.chain(key.split(':')[1]);
                    sizes.set(key, job?.generation_size);
                }
                const follow = continuedSize(beforeKeys, sizes), edit = capability.generationSize || generationSize(state.record);
                Object.assign(frozen.prompt[frozen.node].inputs, follow || {});

                const isContinuation = request.blocks.some(b => b.after != null);
                if (isContinuation) {
                    const afterSource = request.blocks.find(b => b.after != null)?.after;
                    const contPath = typeof afterSource?.work === 'string' ? afterSource.work : (typeof afterSource === 'string' ? afterSource : null);
                    if (contPath) {
                        frozen.prompt[frozen.node].inputs.continue_from = contPath;
                    }
                }

                // Apply Start/End media from slots or auto-extracted bridge
                let slotMedia = {};
                if (actions.ensureUploadedSlots) {
                    try { slotMedia = await actions.ensureUploadedSlots(); } catch (e) { console.warn('[FreeVideo] Error uploading slots media:', e); }
                }
                if (isContinuation) {
                    // Video continuation MUST NOT have any static first-frame image
                    slotMedia.first = null;
                }
                const nodeInputs = frozen.prompt[frozen.node].inputs;
                const recSettings = state.record?.settings || {};

                if (recSettings.base_steps != null) {
                    nodeInputs.base_steps = Math.max(1, Math.min(32, Math.round(Number(recSettings.base_steps))));
                } else if (nodeInputs.base_steps == null || Number(nodeInputs.base_steps) < 1) {
                    nodeInputs.base_steps = 8;
                } else {
                    nodeInputs.base_steps = Math.max(1, Math.min(32, Math.round(Number(nodeInputs.base_steps))));
                }

                if (recSettings.refine_steps != null) {
                    nodeInputs.refine_steps = Math.max(1, Math.min(31, Math.round(Number(recSettings.refine_steps))));
                } else if (nodeInputs.refine_steps == null || Number(nodeInputs.refine_steps) < 1) {
                    nodeInputs.refine_steps = 3;
                } else {
                    nodeInputs.refine_steps = Math.max(1, Math.min(31, Math.round(Number(nodeInputs.refine_steps))));
                }

                if (isContinuation) {
                    nodeInputs.two_pass = true;
                    nodeInputs.preview = request.blocks.length <= 1 && recSettings.preview === true;
                    nodeInputs.base_steps = 8;
                    if (!Number.isInteger(nodeInputs.refine_steps) || nodeInputs.refine_steps < 1 || nodeInputs.refine_steps >= 8) {
                        nodeInputs.refine_steps = 3;
                    }
                    nodeInputs.step_cache = 'none';
                    const wantsHighCont = recSettings.quality === 'High' || recSettings.quality === 'Max' || recSettings.two_pass === false;
                    nodeInputs.upscale_factor = wantsHighCont
                        ? '1.2'
                        : String(upscaleOf(recSettings.upscale_factor ?? nodeInputs.upscale_factor ?? 1.2));
                } else {
                    if (recSettings.two_pass != null) {
                        nodeInputs.two_pass = recSettings.two_pass !== false;
                    } else {
                        nodeInputs.two_pass = nodeInputs.two_pass !== false;
                    }
                    if (nodeInputs.two_pass === false) {
                        nodeInputs.preview = false;
                    } else if (recSettings.preview != null) {
                        nodeInputs.preview = recSettings.preview === true;
                    }
                    if (recSettings.step_cache != null) {
                        nodeInputs.step_cache = recSettings.step_cache;
                    }
                    if (recSettings.upscale_factor != null) {
                        nodeInputs.upscale_factor = String(upscaleOf(recSettings.upscale_factor));
                    }
                }

                // Mirror effective submission settings onto live ComfyUI node widgets so Nodes view reflects what is actually running
                if (comfyNode?.widgets) {
                    const syncWidget = (name, val) => {
                        if (val === undefined || val === null) return;
                        const w = comfyNode.widgets.find(x => x.name === name);
                        if (w && w.value !== val) w.value = val;
                    };
                    syncWidget('width', nodeInputs.width);
                    syncWidget('height', nodeInputs.height);
                    syncWidget('two_pass', nodeInputs.two_pass);
                    syncWidget('preview', nodeInputs.preview);
                    syncWidget('base_steps', nodeInputs.base_steps);
                    syncWidget('refine_steps', nodeInputs.refine_steps);
                    syncWidget('step_cache', nodeInputs.step_cache);
                    syncWidget('upscale_factor', nodeInputs.upscale_factor);
                    comfyNode.graph?.change?.();
                    comfyNode.setDirtyCanvas?.(true, true);
                }

                delete nodeInputs.first;
                delete nodeInputs.last;
                const manualLast = (actions.getSlots?.()?.slotState?.last?.isManual && slotMedia.last) ? slotMedia.last : null;
                let mediaPayload = null;
                if (!isContinuation && (slotMedia.first || slotMedia.last)) {
                    mediaPayload = { version: 1 };
                    if (slotMedia.first) mediaPayload.first = slotMedia.first;
                    if (slotMedia.last) mediaPayload.last = slotMedia.last;
                }

                const connectedMediaId = Array.isArray(nodeInputs.media) ? String(nodeInputs.media[0]) : null;
                let mediaNodeId = connectedMediaId && frozen.prompt[connectedMediaId] ? connectedMediaId : null;
                if (!mediaNodeId) {
                    mediaNodeId = Object.keys(frozen.prompt).find(id => frozen.prompt[id]?.class_type === 'FreeVideoMedia');
                }
                let finalPromptAssets = null;
                if (mediaNodeId && frozen.prompt[mediaNodeId]) {
                    const graphNodes = comfyNode?.graph?._nodes || globalThis.app?.graph?._nodes || [];
                    const liveMedia = graphNodes.find(n => String(n.id) === String(mediaNodeId) || n.type === 'FreeVideoMedia' || n.comfyClass === 'FreeVideoMedia');
                    let assets = [];
                    const rawAssets = liveMedia?.widgets?.find(w => w.name === 'assets')?.value ?? frozen.prompt[mediaNodeId].inputs?.assets ?? '[]';
                    try {
                        assets = JSON.parse(rawAssets || '[]');
                        if (!Array.isArray(assets)) assets = [];
                    } catch {
                        assets = [];
                    }
                    // Clean up any stale auto-bridge frames from assets
                    assets = assets.filter(a => !/^frame-\d+\.png$/i.test(a.file || ''));

                    let promptAssets = assets;
                    let liveAssets = assets;
                    if (!isContinuation && mediaPayload) {
                        let nextAssets = [...assets];
                        if (mediaPayload.first) {
                            nextAssets = nextAssets.filter(a => a.role !== 'first');
                            nextAssets.push({ file: mediaPayload.first, role: 'first', enabled: true });
                        }
                        if (mediaPayload.last) {
                            nextAssets = nextAssets.filter(a => a.role !== 'last');
                            nextAssets.push({ file: mediaPayload.last, role: 'last', enabled: true });
                        }
                        if (mediaPayload.first || mediaPayload.last) {
                            // Keyframe tasks (FL2VA, I2VA, L2VA) do not support concurrent reference images in SOL-H3
                            nextAssets = nextAssets.filter(a => a.role === 'first' || a.role === 'last');
                        }
                        promptAssets = nextAssets;
                        liveAssets = nextAssets.filter(a => !/^frame-\d+\.png$/i.test(a.file || ''));
                    } else {
                        // In continuation mode: remove any first-frame / auto-extracted PNG so native latent continuation runs.
                        // If the user explicitly set a manual Last frame, pass it as a reference picture in promptAssets
                        // (so chain continued_assets keeps it) and preserve it as role:'last' in liveMedia so Nodes view keeps it visible.
                        const refsOnly = assets.filter(a => a.role === 'reference' && !/^frame-\d+\.png$/i.test(a.file || ''));
                        const validRefs = await filterExistingInputAssets(refsOnly);
                        if (validRefs.length !== refsOnly.length) {
                            const cleanedAll = JSON.stringify(validRefs);
                            suppressSave = true;
                            try { state.replace(model.setSettings(state.record, { ...(state.record.settings || {}), media_assets: cleanedAll })); }
                            catch {} finally { suppressSave = false; }
                        }
                        promptAssets = [...validRefs];
                        liveAssets = [...validRefs];
                        if (manualLast && await inputFileExists(manualLast)) {
                            if (!promptAssets.some(a => a.file === manualLast)) {
                                promptAssets.push({ file: manualLast, role: 'reference', enabled: true });
                            }
                            liveAssets.push({ file: manualLast, role: 'last', enabled: true });
                        }
                    }

                    if (!isContinuation) {
                        const checkedPrompt = [];
                        for (const item of promptAssets) {
                            if (item?.role === 'reference' && !(await inputFileExists(item.file))) continue;
                            checkedPrompt.push(item);
                        }
                        promptAssets = checkedPrompt;
                        liveAssets = liveAssets.filter(item => item?.role !== 'reference' || promptAssets.some(p => p.file === item.file));
                    }

                    finalPromptAssets = promptAssets;
                    const serializeForPrompt = item => {
                        if (!item || typeof item !== 'object') return item;
                        const { file, role, enabled, cast, sound, early_steps } = item;
                        return {
                            file,
                            role,
                            enabled: enabled !== false,
                            ...(sound === false && /\.(mp4|mov|webm|mkv|avi)$/i.test(file || '') ? { sound: false } : {}),
                            ...(early_steps !== undefined ? { early_steps } : {}),
                            ...(typeof cast?.id === 'string' && cast.id ? { cast: { id: cast.id } } : {}),
                        };
                    };
                    frozen.prompt[mediaNodeId].inputs.assets = JSON.stringify(promptAssets.map(serializeForPrompt));
                    nodeInputs.media = [mediaNodeId, 0];

                    // Synchronize assets to live FreeVideoMedia node so Nodes tab displays them cleanly
                    if (liveMedia) {
                        const w = liveMedia.widgets?.find(w => w.name === 'assets');
                        if (w) {
                            w.value = JSON.stringify(liveAssets);
                            liveMedia.graph?.change();
                            window.dispatchEvent(new CustomEvent('freevideo-media', { detail: liveMedia.id }));
                        }
                    }
                } else if (!isContinuation && mediaPayload) {
                    const newMediaId = 'freevideo_media_bridge_' + Date.now();
                    const assets = [];
                    if (mediaPayload.first) assets.push({ file: mediaPayload.first, role: 'first', enabled: true });
                    if (mediaPayload.last) assets.push({ file: mediaPayload.last, role: 'last', enabled: true });
                    frozen.prompt[newMediaId] = {
                        class_type: 'FreeVideoMedia',
                        inputs: {
                            assets: JSON.stringify(assets)
                        }
                    };
                    nodeInputs.media = [newMediaId, 0];
                } else if (isContinuation && manualLast) {
                    const newMediaId = 'freevideo_media_bridge_' + Date.now();
                    frozen.prompt[newMediaId] = {
                        class_type: 'FreeVideoMedia',
                        inputs: {
                            assets: JSON.stringify([{ file: manualLast, role: 'reference', enabled: true }])
                        }
                    };
                    nodeInputs.media = [newMediaId, 0];
                }
                // Parts made at another size than the edit's have that size's limit.
                const limit = (follow && (follow.width !== edit.width || follow.height !== edit.height)
                    ? await store.requestFrames(follow, state.record.settings) : null) ?? capability.maxRequestFrames;
                const tooLong = request.blocks.filter(block => limit != null && block.frames > limit);
                if (tooLong.length) {
                    state.settle(record => tooLong.reduce((next, block) => model.fail(next, block.id, 'too_long', null), record));
                    return;
                }
                const randomSeed = avoid => {
                    const values = new Uint32Array(1);
                    if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(values);
                    else values[0] = Math.floor(Math.random() * 2 ** 32);
                    let picked = values[0];
                    while (avoid.includes(picked)) picked = (picked + 1) >>> 0;
                    return picked;
                };
                const seedWidget = comfyNode?.widgets?.find(w => w.name === 'seed') || null;
                const modeWidget = comfyNode?.widgets?.find(w => w.name === 'control_after_generate') || null;
                const seedMode = String(modeWidget?.value || state.record.settings?.control_after_generate || 'randomize');
                const rawConfiguredSeed = Number(seedWidget?.value ?? state.record.settings?.seed ?? nodeInputs.seed);
                const configuredSeed = Number.isInteger(rawConfiguredSeed) && rawConfiguredSeed >= 0
                    ? rawConfiguredSeed
                    : randomSeed([lastSeed]);
                let seed, nextUiSeed;
                if (seedMode === 'fixed') {
                    seed = configuredSeed;
                    nextUiSeed = configuredSeed;
                } else if (seedMode === 'increment') {
                    seed = configuredSeed;
                    nextUiSeed = configuredSeed + Math.max(1, request.blocks.length);
                } else if (seedMode === 'decrement') {
                    seed = configuredSeed;
                    nextUiSeed = Math.max(0, configuredSeed - Math.max(1, request.blocks.length));
                } else {
                    seed = randomSeed([lastSeed, configuredSeed]);
                    nextUiSeed = seed;
                }
                lastSeed = seed;
                nodeInputs.seed = seed;
                if (seedWidget && !comfyNode?.inputs?.some(i => i.name === 'seed' && i.link != null) && seedWidget.value !== nextUiSeed) {
                    seedWidget.value = nextUiSeed;
                    seedWidget.callback?.(nextUiSeed);
                    comfyNode.graph?.change?.();
                    comfyNode.setDirtyCanvas?.(true, true);
                }
                if (state.record.settings?.seed !== nextUiSeed) {
                    try {
                        state.settle(record => model.setSettings(record, { ...(record.settings || {}), seed: nextUiSeed }));
                    } catch {}
                }
                // An @name in a description becomes <Subject N> and its definition, as in the creative panel; a part that
                // continues carries only the pictures the engine keeps for it, and is numbered among them.
                const castRows = Array.isArray(finalPromptAssets)
                    ? finalPromptAssets
                    : (panel.references?.available() ? panel.references.rows?.() ?? [] : []);
                const hasFirst = Boolean(!isContinuation && mediaPayload?.first);
                const hasLast = Boolean(mediaPayload?.last || (isContinuation && manualLast));
                let fallbackPrompt = 'smooth seamless transition between scenes';
                if (isContinuation) {
                    fallbackPrompt = 'smooth continuation of the scene';
                } else if (hasFirst && hasLast) {
                    fallbackPrompt = 'smooth seamless transition between scenes, continuous motion';
                } else if (hasFirst) {
                    fallbackPrompt = 'smooth cinematic motion continuing from the start frame';
                } else if (hasLast) {
                    fallbackPrompt = 'smooth cinematic motion leading into the end frame';
                } else if (follow) {
                    fallbackPrompt = 'smooth continuation of the scene';
                } else {
                    fallbackPrompt = 'smooth cinematic scene, high quality';
                }
                const effectivePrompt = (text && text.trim()) ? text.trim() : fallbackPrompt;
                nodeInputs.text = expandCast(effectivePrompt, castRows, {continued: isContinuation}).text;
                const blocks = request.blocks.map(({before, ...block}, i) => {
                    const after = (block.after && typeof block.after === 'object' && typeof block.after.work === 'string')
                        ? {...block.after, work: block.after.work.replace(/\.mp4$/i, '.MP4')}
                        : block.after;
                    const rawBlockText = (block.text && block.text.trim()) ? block.text : effectivePrompt;
                    return {...block, after, seed: seed + i,
                        text: expandCast(rawBlockText, castRows, {continued: Boolean(block.after)}).text};
                });
                const job = await store.startChain({...frozen, blocks, queue: true});
                if (!job && !store.generationAvailable) {
                    if (epoch === projectEpoch) {
                        const restoreSelection = submittedSelection !== priorSelection && state.selection === submittedSelection;
                        // Reverse only this submission's changes. Keep save receipts,
                        // reserved IDs and unrelated edits made while POST was pending.
                        state.settle(record => restoreGeneration(record, beforeAttempt, prepared));
                        if (restoreSelection) state.select(priorSelection, {text: priorText});
                    }
                    return;
                }
                if (!job?.id) throw new Error('chain_missing');
                if (epoch !== projectEpoch) return;
                state.settle(record => model.assignJob(record, ids, job.id, {prepared}));
                queue.enqueue(state.record);
                failures.remember(job, frozen);
                mostRecentJob = job.id; jobStatuses.set(job.id, job); genbar.update(job); watchJob(job.id);
                actions.setPreviewMode?.('preview');
            } catch (value) {
                if (epoch === projectEpoch) {
                    if (ids.length) state.settle(record => model.settle(record, ids, 'draft'));
                    // A length limit is the user's to change and is said once in the notice; there is nothing to report.
                    if (!['chain_too_long', 'chain_part_too_short'].includes(value?.code)) {
                        failures.submission(value, frozen, text); submissionFailure = JSON.stringify(state.selection);
                    }
                    genbar?.update(null);
                }
                throw value;
            } finally { sendingRanges.delete(range); for (const id of ids) sending.delete(id); if (disposed && ids.length) queue.enqueue(state.record); generationBusy = false; finishGeneration?.(); generationDone = null; finishGeneration = null; updateTop(); updateTransport(); startHeld(); }
        },
        // A press on Generate always answers: what can be done for the user is done, then said in one line.
        async press(text) {
            if (disposed || closing || initializing) return {say: t('Opening the editвЂ¦', 'ж­ЈењЁж‰“ејЂвЂ¦')};
            let selection = state.selection, said = null;
            if (actions.selectionHeld()) return {say: t('Queued', 'жЋ’йџдё­')};
            if (busySelection(selection)) return {say: t('This part is generating.', 'иї™дёЂж®µж­ЈењЁз”џж€ђгЂ‚')};
            // A preceding POST must supply its durable ID before a dependant can reference it.
            const epoch = projectEpoch, awaiting = selectionRange(selection);
            if (generationBusy) {
                if (awaiting) sendingRanges.add(awaiting);
                updateTransport();
                try { while (generationBusy) await generationDone; }
                finally { sendingRanges.delete(awaiting); }
            }
            if (disposed || closing || epoch !== projectEpoch) return;
            if (!selectionRange(selection)) return {say: t('Drag on the timeline to choose a part first.', 'е…€ењЁж—¶й—ґзєїдёЉж‹–е‡єдёЂж®µгЂ‚')};
            if (actions.selectionHeld()) return {say: t('Queued', 'жЋ’йџдё­')};
            if (busySelection(selection)) return {say: t('This part is generating.', 'иї™дёЂж®µж­ЈењЁз”џж€ђгЂ‚')};

            // If user selected a gap or an empty range between clips:
            if (selection?.kind === 'gap' || selection?.kind === 'range') {
                const range = selectionRange(selection);
                if (range && state.record?.tracks?.[0]?.clips) {
                    const videoClips = state.record.tracks[0].clips.filter(c => c.source || c.pending).sort((a, b) => a.start - b.start);
                    const leftClip = videoClips.find(c => Math.abs((c.start + c.frames) - range.start) <= 4) || null;
                    const rightClip = videoClips.find(c => Math.abs(c.start - (range.start + range.frames)) <= 4)
                        || (selection.kind === 'gap' ? videoClips.find(c => c.start >= range.start) : null)
                        || null;

                    // Only do gap transition if it is an actual gap selection or fully touches both sides
                    if (selection.kind === 'gap' || (leftClip && rightClip)) {
                        const startAt = leftClip ? (leftClip.start + leftClip.frames) : range.start;
                        const actualGap = rightClip ? (rightClip.start - startAt) : range.frames;
                        const minFrames = model.RULES.minSeconds * model.FPS;
                        const targetFrames = Math.max(minFrames, Math.ceil(actualGap / model.FPS) * model.FPS);

                        if (rightClip && targetFrames > actualGap) {
                            const needed = targetFrames - actualGap;
                            try {
                                state.apply(t('Make room for transition', 'РћСЃРІРѕР±РѕРґРёС‚СЊ РјРµСЃС‚Рѕ РґР»СЏ РїРµСЂРµС…РѕРґР°'), record => {
                                    return model.makeRoom(record, rightClip.start, needed);
                                });
                            } catch (e) {
                                console.warn('[FreeVideo] Could not make room for transition:', e);
                            }
                        }
                        selection = state.select({kind: 'range', start: startAt, frames: targetFrames, tracks: ['v1', 'a1']});
                    }
                }
            }

            const flush = flushSpot(selection);
            if (flush && flush.start !== selection?.start) { selection = state.select(flush); said = t('Moved right after the previous part.', 'е·ІжЋҐењЁдёЉдёЂж®µеђЋйќўгЂ‚'); genbar?.say(said); }
            else if (!actions.supportedSelection(selection)) {
                const moved = emptySpot(selection);
                if (!moved) return {say: t('Choose an empty spot on the timeline.', 'иЇ·ењЁж—¶й—ґзєїдёЉйЂ‰дёЂж®µз©єз™ЅгЂ‚')};
                selection = state.select(moved); said = t('Moved to the next empty spot.', 'е·ІжЊЄе€°еђЋйќўзљ„з©єдЅЌгЂ‚'); genbar?.say(said);
            }
            let used = null;
            if (!text.trim()) {
                state.setRangeText('');
                text = '';
            }
            const waiting = waitingFor(selection);
            if (waiting) {
                if (typeof actions.checkLorasBeforeGenerate === 'function') {
                    const loraAnalysis = await actions.checkLorasBeforeGenerate();
                    if (disposed || closing) return {text, say: null, cancelled: true};
                    if (loraAnalysis?.warnings?.length) {
                        const proceed = await confirmLoraWarningsModal({analysis: loraAnalysis, t});
                        if (!proceed || disposed || closing) return {text, say: null, cancelled: true};
                    }
                }
                hold(selection, text);
                return {text, say: [said, used, waiting === 'ready' ? queuedReady()
                    : t('Queued. It starts after the previous part finishes.', 'е·ІжЋ’йџпјЊдёЉдёЂж®µе®Њж€ђеђЋи‡ЄеЉЁејЂе§‹гЂ‚')].filter(Boolean).join(' '), queued: true};
            }
            const busyBefore = jobActive();
            const genRes = await actions.generate({text, selection});
            if (genRes?.cancelled) return {text, say: null, cancelled: true};
            return {text, say: [said, used, busyBefore ? t('Queued. It starts after the part now generating.', 'е·ІжЋ’йџпјЊж­ЈењЁз”џж€ђзљ„й‚Јж®µе®Њж€ђеђЋи‡ЄеЉЁејЂе§‹гЂ‚') : null].filter(Boolean).join(' ') || null, queued: busyBefore};
        },
        selectionRunning: () => busySelection(state.selection),
        // A choice over existing clips that Generate would move to an empty spot.
        selectionMovable: () => !actions.supportedSelection() && !!emptySpot(state.selection),
        selectionSending() { const range = selectionRange(state.selection); return !!range && ([...sendingRanges].some(other => overlaps(other, range)) || [...sending].some(id => { const clip = model.find(state.record, id); return clip && overlaps(clip, range); })); },
        selectionHeld() { const ids = selectionClips(state.selection).map(clip => clip.id); return ids.length > 0 && ids.every(isHeld); },
        // Takes the selected parts out of the line; they stay as drafts.
        unhold() {
            const ids = selectionClips(state.selection).map(clip => clip.id);
            for (let i = held.length - 1; i >= 0; i--) if (held[i].ids.some(id => ids.includes(id))) { markHeld(held[i].ids, false); held.splice(i, 1); }
            rememberView();
        },
        async cancel() {
            const range = selectionRange(state.selection);
            const own = range && state.record.tracks[0].clips.find(clip => clip.job && generating(clip)
                && clip.start < range.start + range.frames && clip.start + clip.frames > range.start)?.job;
            const anyGeneratingJob = state.record?.tracks?.[0]?.clips?.find(clip => clip.job && ['queued', 'running', 'generating'].includes(clip.pending))?.job;
            const id = own || mostRecentJob || anyGeneratingJob;
            if (id) {
                try {
                    const res = await store.chainAction(id, 'cancel');
                    if (res) await deliverChain(res);
                } catch (e) {
                    console.warn('[FreeVideo] Error cancelling chain:', e);
                }
            }
            try {
                await api.fetchApi?.('/interrupt', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({})});
            } catch {}
            if (api.interrupt) {
                try { await api.interrupt(); } catch {}
            }
            try {
                await fetch('/API/InterruptAll', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({})});
            } catch {}
        },
        async resume(jobId = null) {
            const epoch = projectEpoch;
            const id = jobId || mostRecentJob || selectionClips().find(clip => clip.job)?.job; if (!id) return;
            if (!store.generationAvailable) {
                const ids = state.record.tracks[0].clips.filter(clip => clip.job === id && clip.pending).map(clip => clip.id);
                hold({kind: 'clip', ids}, '', id); genbar?.say(queuedReady());
                if (genHost.hidden) notify(queuedReady());
                void startHeld(); return;
            }
            const job = await store.chainAction(id, 'resume'); if (epoch !== projectEpoch || disposed) return;
            for (const block of job?.blocks || []) if (block.state !== 'done') runProgress.delete(`${id}:${block.id}`);
            const ids = state.record.tracks[0].clips.filter(clip => clip.job === id && clip.pending).map(clip => clip.id);
            state.settle(record => model.settle(record, ids, 'queued')); if (job) { await deliverChain(job); watchJob(id); }
        },
        async retry(id) {
            state.select({kind: 'clip', ids: [id]}); const clip = model.find(state.record, id); if (!clip) return;
            if (clip.job) { mostRecentJob = clip.job; await actions.resume(); }
            else if (!store.generationAvailable) {
                if (!actions.selectionHeld()) hold(state.selection, clip.text || panel.text || '');
                genbar?.say(queuedReady()); if (genHost.hidden) notify(queuedReady()); void startHeld();
            } else await actions.generate({text: clip.text || panel.text || ''});
        },
        // Subtitles from speech hear the saved project, so it is saved first; a project never saved has nothing in it to hear.
        speech: {
            async start() {
                await queue.flush();
                if (queue.dirty) return null;
                if (!state.record.id) return {state: 'failed', reason: 'no_sound'};
                for (let attempt = 0; ; attempt++) {
                    try { return await store.startEars(state.record.id, state.record.revision); }
                    catch (value) {
                        if (value.status !== 409 || attempt >= 2) throw value;
                        queue.enqueue(state.record); await queue.flush();
                        if (queue.dirty) return null;
                    }
                }
            },
            watch: (id, fn) => store.watchEars(id, fn),
            cancel: id => store.cancelEars(id),
            // Whether speech can be recognised here now, and how many bytes must be downloaded first.
            async ability() {
                const [ears, pack] = await Promise.all([store.ears(), store.earsPack().catch(() => null)]);
                return {available: ears?.transcribe === true, need: pack?.installable === true && pack.bytes > 0 ? pack.bytes : 0};
            },
            download: report => new Promise((resolve, reject) => {
                const step = value => {
                    const install = value?.install;
                    if (install?.state !== 'running') { resolve(install?.state === 'done' || install?.reason || false); return false; }
                    report(install.total > 0 ? install.done / install.total : 0); return true;
                };
                store.installEars().then(value => { if (step(value)) store.watchEarsPack(step); }, reject);
            }),
            cancelDownload: () => store.cancelEarsPack(),
        },
        async export(options) {
            if (explainExport()) return;
            if (exportStatus?.state === 'done' && exportMatches()) { await viewExport(exportStatus); return; }
            const epoch = projectEpoch; exportPreparing = true; updateTop();
            try {
                if (!await textTools.beforeExport()) return;
                if (!await saveForExport(epoch)) return;
                exportSnapshot = {id: state.record.id, revision: state.record.revision, content: content(state.record)};
                for (let attempt = 0; ; attempt++) {
                    try {
                        const status = await store.export(state.record.id, state.record.revision, options);
                        if (disposed || closing || epoch !== projectEpoch) return;
                        exportStatus = status; break;
                    }
                    catch (value) {
                        if (value.status !== 409 || attempt >= 2) throw value;
                        queue.enqueue(state.record);
                        if (!await saveForExport(epoch)) return;
                        exportSnapshot = {id: state.record.id, revision: state.record.revision, content: content(state.record)};
                    }
                }
                if (!exportStatus) return;
                updateExport(exportStatus); stopExport?.();
                stopExport = store.watchExport(exportStatus.id, updateExport, exportLost);
            } finally { exportPreparing = false; updateTop(); }
        },
    };
    async function viewExport(value) {
        // A sound-only export is not a work: it opens as a file the browser plays and can save.
        if (value.only === 'sound') { if (value.url) window.open(mediaURL(api, value.url), '_blank', 'noopener'); return; }
        const module = await import('./library.js');
        module.openLibrary(t, {selectedWork: value.work, extend: async (record, options) => {
            if (await handle.close() === false) throw new Error(saveWarning.textContent);
            await onView('studio');
            return (await import('./studio.js?v=20261210-v72')).openExtendEditor(record, undefined, options);
        }});
    }
    // The engine stopped answering mid-export: leave the percentage and say so.
    function exportLost() {
        if (disposed) return;
        exportStatus = null; exportCancel.hidden = true; updateTop();
        notify(t('Lost the connection to FreeVideo, so the export progress cannot be read. Export again once it is back.', 'дёЋ FreeVideo зљ„иїћжЋҐе·Іж–­ејЂпјЊж— жі•иЇ»еЏ–еЇје‡єиї›еє¦гЂ‚жЃўе¤ЌеђЋиЇ·й‡Ќж–°еЇје‡єгЂ‚'), EXPORT_ISSUE, 'export:lost');
    }
    function updateExport(value) {
        if (!value) return false;
        if (exportSnapshot) exportSnapshot = {...exportSnapshot, id: value.project_id, revision: value.revision};
        exportStatus = value; const running = value.state === 'running' || value.state === 'queued';
        if (disposed) { if (!running) window.FreeVideoNotifyTaskDone?.({kind: 'export', id: value.id, ok: value.state === 'done'}); return running; }
        exportCancel.hidden = !running; updateTop(); exportButton.classList.remove('fv-primary');
        if (!running) {
            if (value.state === 'failed') {
                if (['source_missing', 'missing_glyphs', 'MissingGlyphs'].includes(value.reason || value.code)) error(value, null, undefined, 'export');
                else notify(value.reason === 'not_writable' ? t('Export failed: the output folder cannot be written to. Check that the folder can be written to, then retry.', 'еЇје‡єж—¶е‡єй”™пјљиѕ“е‡єз›®еЅ•дёЌеЏЇе†™гЂ‚иЇ·жЈЂжџҐиї™дёЄж–‡д»¶е¤№зљ„е†™е…Ґжќѓй™ђеђЋй‡ЌиЇ•гЂ‚')
                    : value.reason === 'disk_full' ? t('Export failed: the disk is full. Free some space, then export again.', 'еЇје‡єж—¶е‡єй”™пјљзЈЃз›з©єй—ґдёЌе¤џпјЊз©єе‡єз©єй—ґеђЋе†ЌеЇје‡єгЂ‚')
                    : value.reason === 'unreadable' ? t('Export failed: a source file cannot be read. Import it again from the library.', 'еЇје‡єж—¶е‡єй”™пјљжњ‰зґ жќђиЇ»дёЌе‡єжќҐпјЊиЇ·ењЁзґ жќђеє“й‡Ќж–°еЇје…ҐгЂ‚')
                    : t('Export failed. Try again.', 'еЇје‡єж—¶е‡єй”™пјЊиЇ·е†ЌиЇ•дёЂж¬ЎгЂ‚'), EXPORT_ISSUE, failureKind('export', value));
            }
            if (value.state === 'cancelled') notify(t('Export cancelled. No unfinished file is kept.', 'е·ІеЏ–ж¶€еЇје‡єпјЊжІЎжњ‰з•™дё‹дёЌе®Њж•ґзљ„ж–‡д»¶гЂ‚'));
            window.FreeVideoNotifyTaskDone?.({kind: 'export', id: value.id, ok: value.state === 'done'});
        }
        return running;
    }

    if (!comfyNode && panel.comfyNode && typeof panel.comfyNode === 'object') {
        comfyNode = panel.comfyNode;
    }
    if (!comfyNode && panel.node != null) {
        comfyNode = globalThis.app?.graph?._nodes?.find(n => n.id === panel.node || String(n.id) === String(panel.node)) || null;
    }
    if (!comfyNode) {
        comfyNode = globalThis.app?.graph?._nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate') || null;
    }

    actions.getSourceMeta = (source) => source ? store.sources.get(sourceKey(source)) : null;
    const slots = createEditorSlots({ state, t, actions, panel, node: comfyNode });
    actions.getSlots = () => slots;
    actions.ensureUploadedSlots = () => slots.ensureUploaded();
    actions.getActiveSlots = () => slots.getActiveMedia();
    actions.syncSlots = () => slots.sync();
    actions.onSlotsChanged = () => { slots.sync(); studioSidebar?.update?.(); };
    actions.genbarText = () => studioSidebar?.getPrompt?.() || '';
    actions.setGenbarText = val => { studioSidebar?.setPrompt?.(val); };
    actions.saveProjectPrompt = saveProjectPrompt;

    try {
        studioSidebar = createEditorStudioSidebar(studioSidebarHost, { state, t, actions, api, slots, node: comfyNode, panel });
    } catch (err) {
        console.error('[FreeVideo] Error creating studio sidebar:', err);
    }
    try {
        previewView = createEditorPreviewView(preview, { state, t, actions, api, panel, node: comfyNode, sources: store.sources });
    } catch (err) {
        console.error('[FreeVideo] Error creating preview view:', err);
    }

    genbar = createEditorGenbar(genHost, {state, t, actions, text: ''});
    genHost.style.display = 'none';
    genHost.hidden = true;
    const adjust = adjustPanel = createAdjustPanel(adjustHost, {state, t, actions});
    const pictureEdit = pictureSession(state, t);
    const notes = createBlockNotes({state, t, actions}); actions.blockNote = notes.decorate; actions.describedTrack = describedTrack;
    adjust.register('video', createAdjustPicture({state, sources: store.sources, t, player, notes, slots: null}));
    const toolbar = el('div', 'fv-ed-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', t('Track tools', 'иЅЁйЃ“е·Ґе…·')); toolbar.inert = true; toolbar.classList.add('fv-ed-pending');
    const historyTools = el('div', 'fv-ed-tool-group'), editTools = el('div', 'fv-ed-tool-group');
    const toolButton = (label, path, action, cls, iconOnly = false) => {
        const control = button('', action, cls); control.append(icon(path));
        control.classList.add('fv-ed-icon');
        control.setAttribute('aria-label', label); return control;
    };
    // Undo cannot take back a part while it generates; a press that changes nothing says so.
    function travel(back) {
        const before = content(state.record); back ? state.undo() : state.redo();
        if (content(state.record) === before && jobActive()) notify(back ? t('This part is generating. Undo once it finishes.', 'иї™дёЂж®µж­ЈењЁз”џж€ђпјЊе®Њж€ђеђЋе†Ќж’¤й”ЂгЂ‚')
            : t('This part is generating. Redo once it finishes.', 'иї™дёЂж®µж­ЈењЁз”џж€ђпјЊе®Њж€ђеђЋе†Ќй‡ЌеЃљгЂ‚'));
    }
    toolUndo = toolButton(t('Undo', 'ж’¤й”Ђ'), 'M5 4 2 7l3 3M2 7h7a4 4 0 0 1 0 8', () => travel(true), 'fv-ed-undo fv-ed-icon', true);
    toolRedo = toolButton(t('Redo', 'й‡ЌеЃљ'), 'm11 4 3 3-3 3M14 7H7a4 4 0 0 0 0 8', () => travel(false), 'fv-ed-redo fv-ed-icon', true);
    split = toolButton(t('Split', 'е‰ЄејЂ'), 'M6 5l8 8M6 11l8-8M6 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
        () => selectionActions.run('b'), 'fv-ed-split');
    remove = toolButton(t('Delete', 'е€ й™¤'), 'M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 6v5M9 6v5',
        () => selectionActions.run('delete'), 'fv-ed-delete');
    unlinkBtn = toolButton(t('Detach audio', '分离声音'), 'M6.5 9.5l-1.8 1.8a2.5 2.5 0 0 1-3.5-3.5L3 6M9.5 6.5l1.8-1.8a2.5 2.5 0 0 1 3.5 3.5L13 10M2 2l12 12',
        () => selectionActions.run('unlink'), 'fv-ed-unlink');
    closeGap = toolButton(t('Remove gaps', 'з§»й™¤з©єйљ™'), 'M1 3v10M15 3v10M3 8h4m-2-2 2 2-2 2M13 8H9m2-2-2 2 2 2',
        () => selectionActions.run('gaps'), 'fv-ed-close-gap');
    previous = toolButton(t('Previous version', 'дёЉдёЂз‰€'), 'M3 6V2M3 6h4M3 6a5 5 0 1 1-1 5M8 5v3l2 2', () => {
        const clip = selectedContent().find(clip => clip.versions.length);
        if (clip) try { state.apply(t('Previous version', 'дёЉдёЂз‰€'), record => model.restoreVersion(record, clip.id, 0)); } catch (value) { error(value, null, undefined, 'restore'); }
    }, 'fv-ed-previous');
    const clipInfo = toolButton(t('Clip info', 'Р”Р°РЅРЅС‹Рµ РІРёРґРµРѕ'), 'M8 1a7 7 0 1 0 7 7A7 7 0 0 0 8 1zm0 10.5a.5.5 0 0 1-.5-.5v-3a.5.5 0 0 1 1 0v3a.5.5 0 0 1-.5.5zm0-5a.75.75 0 1 1 .75-.75.75.75 0 0 1-.75.75z', () => {
        const clips = selectedContent();
        const clip = clips.find(c => c.source?.kind === 'work') || clips[0];
        if (clip) {
            const workId = clip.source?.kind === 'work' ? clip.source.id : null;
            actions.openMediaInfo({ id: workId, clip });
        }
    }, 'fv-ed-info');
    historyTools.append(toolUndo, toolRedo); editTools.append(split, remove, unlinkBtn, closeGap, previous, clipInfo);
    const pictureTools = createPictureTools({state, sources: store.sources, t, capabilities: () => capability, error});
    toolbar.append(historyTools, editTools, zoomHost); element.insertBefore(toolbar, tracksHost);
    const transportControls = createEditorTransport({element, preview, transport, toolbar, editTools, zoomHost, state, player, t, notify});
    playerColorControl = createPlayerColorControl({state, sources: store.sources, t});
    const transportTools = transport.querySelector('.fv-ed-transport-tools');
    if (transportTools) transport.insertBefore(playerColorControl.element, transportTools);
    else transport.append(playerColorControl.element);
    toolbar.append(adjust.toggleButton);
    const textTools = createEditorText({element, state, t, actions, adjust, player, toolbar, exportBox, tracksHost});
    const toolbarMore = createToolbarMore({toolbar, t, keep: '.fv-ed-undo, .fv-ed-split, .fv-ed-delete, .fv-ed-unlink, .fv-ed-adjust-toggle, .fv-ed-zoom'});
    actions.speech.ability().then(value => { if (!disposed) textTools.speech(value); }).catch(() => {});
    const audio = createAudioIntegration({state, player, t, error, adjust, library: libraryHost, store});
    registerEditorShortcuts(AUDIO_SHORTCUTS, speedShortcuts);
    adjust.register('speed', createSpeedComponent({state, t, onError: error}));
    function selectedContent() {
        const selection = state.selection;
        if (!selection) return [];
        if (selection.kind === 'clip') return state.record.tracks.flatMap(track => track.clips).filter(clip => selection.ids.includes(clip.id));
        return state.record.tracks.filter(track => selection.tracks?.includes(track.id) || track.id === selection.track).flatMap(track => track.clips)
            .filter(clip => clip.start >= selection.start && clip.start + clip.frames <= selection.start + selection.frames);
    }
    function isBusy(clip) {
        return ['queued', 'running'].includes(clip?.pending);
    }
    function splitIds() {
        return playheadIds(state.record, state.selection, state.playhead).filter(id => {
            const clip = model.find(state.record, id); return state.playhead > clip.start && state.playhead < clip.start + clip.frames;
        });
    }
    function updateSplit() {
        if (!split) return;
        const ids = splitIds(); split.disabled = !ids.length || ids.some(id => model.pair(state.record, id).some(isBusy));
        split.title = t('Split', 'е‰ЄејЂ') + ` ${modifier}+B`;
    }
    function updateZoom() {
        const zoomBar = zoomHost.querySelector('.fv-ed-track-zoom'), slider = zoomBar?.querySelector('input');
        if (slider) {
            const controls = zoomBar.querySelectorAll('button');
            if (controls[0]) controls[0].disabled = state.zoom <= Number(slider.min);
            if (controls[1]) controls[1].disabled = state.zoom >= Number(slider.max);
            if (controls[2]) controls[2].disabled = !model.duration(state.record) && state.selection?.kind !== 'range';
            if (controls[0]) controls[0].title = '';
            if (controls[1]) controls[1].title = '';
            if (controls[2]) controls[2].title = t('Fit all', 'зњ‹е…ЁйѓЁ');
        }
    }
    function updateTransport() {
        if (!toolUndo || !toolRedo) return;
        const clips = selectedContent(), busy = clips.some(isBusy);
        toolUndo.disabled = !state.canUndo; toolRedo.disabled = !state.canRedo;
        toolUndo.title = t('Undo', 'ж’¤й”Ђ') + ` ${modifier}+Z`;
        toolRedo.title = t('Redo', 'й‡ЌеЃљ') + ` ${modifier}+Shift+Z`;
        updateSplit();
        if (remove) {
            remove.disabled = !deletionStatus(state.record, state.selection).ok;
            remove.title = t('Delete Delete', 'е€ й™¤ Delete');
        }
        if (unlinkBtn) {
            const lockedSel = clips.some(clip => state.record.tracks.find(row => row.clips.some(c => c.id === clip.id))?.locked);
            unlinkBtn.disabled = busy || lockedSel || !clips.some(clip => clip.link);
            unlinkBtn.title = t('Detach audio (unlink video & audio)', '分离声音');
        }
        if (closeGap) {
            const gaps = removableGaps(state.record, state.selection);
            closeGap.disabled = !gaps.length || !removeGaps(state.record, state.selection).removed;
            closeGap.title = t('Remove gaps Delete', 'з§»й™¤з©єйљ™ Delete');
        }
        if (previous) {
            const multiple = isMultiple(state.record, clips.map(clip => clip.id));
            previous.disabled = busy || multiple || !clips.some(clip => clip.versions.length);
            previous.title = t('Previous version', 'дёЉдёЂз‰€');
        }
        if (clipInfo) {
            clipInfo.disabled = !clips.length;
            clipInfo.title = t('Video generation info (prompt, LoRAs, parameters)', 'РРЅС„РѕСЂРјР°С†РёСЏ Рѕ РіРµРЅРµСЂР°С†РёРё РІРёРґРµРѕ (РїСЂРѕРјРїС‚, LoRA, РїР°СЂР°РјРµС‚СЂС‹)');
        }
        updateZoom();
    }
    updateTransport();
    const stopSources = store.subscribeSources(() => { player.refresh(); tracks?.refresh?.(); pictureTools.update(); updateTop(); studioSidebar?.update?.(); previewView?.syncPreviewState?.(); });
    let capabilitySize = `${state.record.width}x${state.record.height}`;
    const unsubscribe = state.subscribe(event => {
        if (event.type === 'record') {
            const size = `${state.record.width}x${state.record.height}`;
            if (!initializing && size !== capabilitySize) {
                capabilitySize = size;
                capability = store.capabilities(state.record, value => {
                    capability = value; pictureTools.update(); tracks?.refresh?.(); genbar?.update(null);
                });
            }
            if (initialSelection && state.selection === initialSelection && state.record.tracks.some(track => track.clips.some(clip => clip.source))) state.select(null);
            const next = content(state.record);
            if (!suppressSave && !initializing && next !== savedContent && exportStatus?.state === 'done') { exportStatus = null; exportButton.textContent = t('Export', 'еЇје‡є'); }
            if (!suppressSave && !initializing && next !== savedContent) { savedContent = next; queue.enqueue(state.record); }
            completeSources().catch(value => error(value, null, undefined, 'sources')); recoverJobs();
        }
        if (event.type === 'selection') { if (state.selection !== initialSelection) initialSelection = null; }
        if (event.type === 'record' || event.type === 'selection') { updateTop(); updateTransport(); pictureTools.update(); studioSidebar?.update?.(); previewView?.syncPreviewState?.(); }
        else if (event.type === 'playhead') updateSplit();
        else if (event.type === 'zoom') updateZoom();
    });
    function dismissPopup(event) {
        if (tracks?.menu.dismiss(event)) return true;
        if (tracks?.dismissPopup(event)) return true;
        if (pictureEdit.keyboard(event)) return true;
        if (adjust.dismiss(event)) return true;
        if (toolbarMore.dismiss(event)) return true;
        if (menu.hidden) return false;
        event.preventDefault(); event.stopPropagation();
        if (!menu.hidden) { menu.hidden = true; title.setAttribute('aria-expanded', 'false'); title.focus(); }
        return true;
    }
    const selectionActions = createSelectionActions({state, t, actions});
    actions.editSelection = key => selectionActions.run(key);
    actions.setSnapping = enabled => tracks.setSnapping(enabled);
    actions.seekPlayhead = frame => tracks.seekPlayhead(frame);
    function keyboard(event) {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.target.closest('.fv-ed-library')) return;
        if (!initializing && textTools.keyboard(event)) return;
        if (pictureEdit.keyboard(event)) return;
        if (event.key.toLowerCase() === 'escape' && dismissPopup(event)) return;
        if (event.target.closest('.fv-ed-adjust') && event.key.toLowerCase() !== 'escape'
            && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')) return;
        // Track gestures have their own keyboard handler (including Escape rollback).
        if (event.target.closest('.fv-ed-tracks')) return;
        event.stopPropagation();
        const typing = isTyping(event.target) && !(event.target.type === 'range' && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z');
        const key = event.key.toLowerCase(), mod = event.ctrlKey || event.metaKey;
        if (key === 'escape') { event.preventDefault(); state.select(null, {history: true}); menu.hidden = true; libraryHost.dataset.open = 'false'; return; }
        if (typing || initializing) return;
        if (selectionActions.keyboard(event)) return;
        if (!mod && !event.altKey && (key === 'arrowup' || key === 'arrowdown' || (key === 'z' && event.shiftKey))) { tracks?.keyboard(event); return; }
        if (handleSpeedKey(event)) return;
        if (key === ' ') { event.preventDefault(); player.toggle(); }
        else if (key === 'arrowleft' || key === 'arrowright') { event.preventDefault(); state.seek(Math.max(0, state.playhead + (key === 'arrowright' ? 1 : -1))); }
        else if (mod && key === 'z') { event.preventDefault(); travel(!event.shiftKey); }
    }
    listen('keydown', keyboard); listen('keyup', event => event.stopPropagation());
    listen('cancel', event => {
        if (event.target !== element) return;
        event.preventDefault();
        if (topDialog() === element && !dismissPopup(event)) state.select(null, {history: true});
    });
    const stopKeys = isolateDialogKeys(element, (event, inside) => {
        if (guide?.handleKey(event)) return;
        if (event.type === 'keyup') { transportControls.keyboard(event); return; }
        if (event.type !== 'keydown') return;
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key.toLowerCase() === 'escape') {
            if (dismissPopup(event)) return;
            if (tracks?.cancelGesture()) { event.preventDefault(); return; }
            if (document.fullscreenElement) { event.preventDefault(); document.exitFullscreen().catch(() => {}); return; }
        }
        if (inside && event.target.closest?.('.fv-ed-refs')) {
            // The reference pictures' own buttons and menu keep their keys: no timeline, audio or transport shortcut.
            for (let target = event.target; target && target !== element; target = target.parentNode) target.onkeydown?.(event);
            return;
        }
        const inLibrary = inside && !!event.target.closest('.fv-ed-library');
        if ((!inLibrary || ['Enter', ' '].includes(event.key)) && handleAudioShortcut(event, state, {t, error})) return;
        if (!inside && transportControls.keyboard(event, {ready: !initializing})) return;
        if (inside) {
            // Preserve the input/library controls' own handlers before shortcuts.
            for (let target = event.target; target && target !== element; target = target.parentNode) {
                if (target.onkeydown?.(event) === false) event.preventDefault();
                if (event.defaultPrevented) return;
            }
            if (inLibrary) return;
            if (!event.target.closest('.fv-ed-adjust,.fv-ed-library') && transportControls.keyboard(event, {ready: !initializing})) return;
            if (event.target.closest('.fv-ed-tracks')) { if (!textTools.keyboard(event)) tracks?.keyboard(event); return; }
        }
        keyboard(event);
    });
    const releaseStamp = () => {
        pointerEditing = false;
        if (deferredStamp) {
            const value = deferredStamp; deferredStamp = null;
            suppressSave = true; try { state.adopt(value); } finally { suppressSave = false; }
            if (held.length) rememberView();
        }
    };
    listen('dragover', event => { if ([...event.dataTransfer.types].includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
    listen('drop', event => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); library?.importFiles([...event.dataTransfer.files]); } });
    listen('pointerdown', event => {
        if (!menu.hidden && !menu.contains(event.target) && event.target !== title) menu.hidden = true;
    });
    const leaving = () => { player.pause(); rememberView(); if (queue.dirty) queue.flush(); };
    window.addEventListener('pagehide', leaving);
    // A workflow without FreeVideo nodes came to the front: the editing view makes way (unsaved edits stay open).
    const collapse = () => { void handle.close(); };
    window.addEventListener('freevideo-collapse', collapse);
    const handle = {element, state, actions, store, adjust, audio, notify, comfyNode,
        async switchView(view) {
            if (disposed || view === 'editor') return;
            discardOnSwitch = true;
            try {
                if (panel.studioControls && panel.studioControls.isConnected) {
                    try { panel.studioControls.remove(); } catch {}
                    if (panel.studioDialog) {
                        try { panel.studioDialog.querySelector('.fv-body')?.prepend(panel.studioControls); } catch {}
                    }
                }
                const closed = await handle.close({ keepNodeWidgets: view === 'nodes' });
                if (closed !== false) {
                    await onView(view);
                }
            } catch (err) {
                console.error('[FreeVideo] Error in switchView:', err);
                closing = false;
                element.inert = false;
                await onView(view);
            }
        },
        async close({ keepNodeWidgets = false } = {}) {
            if (closePromise) return closePromise;
            captureCurrentWorkspaceToRecord();
            textTools.flush();
            guide?.suspend();
            closing = true; element.inert = true; player.pause();
            closePromise = (async () => {
                try {
                    try { await handle.ready; } catch {}
                    if (generationDone) { try { await generationDone; } catch {} }
                    releaseStamp();
                    try { await queue.flush(); } catch {}
                    if (queue.dirty && (!queue.locallyRetained || queue.failure?.status === 400) && !discardOnSwitch) {
                        discardOnSwitch = true; closing = false; element.inert = false; closePromise = null;
                        saveWarning.textContent = queue.failure?.status === 400
                            ? t('Not saved (HTTP 400): restart FreeVideo/ComfyUI. Switching again will leave recent changes unsaved.', '未保存（HTTP 400）：请重启 FreeVideo/ComfyUI。再次切换将丢失未保存改动。')
                            : t('Not saved yet. Switching again will lose recent changes.', '还没保存好，再切换会丢掉最近的改动');
                        saveWarning.hidden = false; return false;
                    }
                    if (!queue.dirty && emptyEdit()) {
                        try { await discardProject({automatic: true}); }
                        catch (value) {
                            if (!discardOnSwitch) {
                                notify(deleteEditText(t)[value?.reason] || deleteEditText(t).delete_failed, EDITOR_ISSUE, failureKind('delete', {reason: value?.reason}));
                                closing = false; element.inert = false; closePromise = null; return false;
                            }
                        }
                    }
                    await store.activateProject(null).catch(() => {});
                    rememberView(); disposed = true;
                    try { guide?.dispose(); } catch {}
                    try { playerColorControl?.dispose(); } catch {}
                    try { transportControls.dispose(); } catch {}
                    try { toolbarMore.dispose(); } catch {}
                    try { player.dispose(); } catch {}
                    try { textTools.dispose(); } catch {}
                    try { adjust.dispose(); } catch {}
                    try { notes.dispose(); } catch {}
                    try { pictureEdit.dispose(); } catch {}
                    try { audio.dispose(); } catch {}
                    try { headerFit.dispose(); } catch {}
                    listeners.splice(0).forEach(remove => { try { remove(); } catch {} });

                    // IMPORTANT: Detach panel.studioControls BEFORE clearing element event listeners!
                    if (panel.studioControls) {
                        try { panel.studioControls.remove(); } catch {}
                        if (panel.studioDialog) {
                            try { panel.studioDialog.querySelector('.fv-body')?.prepend(panel.studioControls); } catch {}
                        }
                    }

                    // Clear event listeners on element and its children, but NEVER on studioControls
                    for (const node of [element, ...element.querySelectorAll('*')]) {
                        if (panel.studioControls && (node === panel.studioControls || panel.studioControls.contains(node))) continue;
                        for (const name of ['onclick', 'ondblclick', 'oninput', 'onchange', 'onkeydown', 'ondragstart']) node[name] = null;
                    }

                    try { unsubscribe(); } catch {}
                    try { stopSources(); } catch {}
                    try { library?.dispose(); } catch {}
                    try { genbar.dispose(); } catch {}
                    try { tracks?.dispose(); } catch {}
                    try { stopExport?.(); } catch {}
                    try { previewView?.dispose(); } catch {}
                    try { studioSidebar?.dispose(); } catch {}
                    try { progressConnection?.stop(); } catch {}
                    try { progressObserver?.disconnect(); } catch {}
                    runProgress.clear(); failures.clear();
                    if (keepNodeWidgets) {
                        // Switching from Edit -> Nodes: keep live Edit project/generation widgets on the ComfyUI nodes
                        createSnapshot = null;
                        if (comfyNode) {
                            comfyNode.freevideoEditorOpen = false;
                            comfyNode.graph?.change?.();
                            comfyNode.setDirtyCanvas?.(true, true);
                        }
                        const loraStack = getLoraStackNode();
                        if (loraStack) {
                            loraStack.graph?.change?.();
                            window.dispatchEvent(new CustomEvent('freevideo-loras', { detail: loraStack.id }));
                        }
                        const mediaNode = getMediaNode();
                        if (mediaNode) {
                            mediaNode.graph?.change?.();
                            window.dispatchEvent(new CustomEvent('freevideo-media', { detail: mediaNode.id }));
                        }
                    } else {
                        restoreCreateSnapshot();
                    }
                    try { stopKeys(); } catch {}
                    resumeCanvasPointer();
                    window.removeEventListener('pagehide', leaving); window.removeEventListener('freevideo-collapse', collapse); clearTimeout(noticeTimer);
                    for (const stop of jobWatchers.values()) { try { stop(); } catch {} }
                    jobWatchers.clear();
                    try { queue.dispose({discard: discardOnSwitch}); } catch {}
                    try { store.dispose(); } catch {}

                    if (panel.studioDialog && panel.studioControls && !panel.studioControls.parentElement) {
                        try { panel.studioDialog.querySelector('.fv-body')?.prepend(panel.studioControls); } catch {}
                    }
                    if (element.open) { try { element.close(); } catch {} }
                    element.replaceChildren();
                    element.remove();
                    if (opened === handle) opened = null;
                    if (returnFocus?.isConnected) returnFocus.focus({preventScroll: true});
                } finally {
                    closing = false;
                    element.inert = false;
                }
            })();
            return closePromise;
        },
    };
    library = createEditorLibrary(libraryHost, {store, t, actions, state});
    opened = handle; document.body.append(element); element.showModal(); viewChanged('editor'); navigation.querySelector('[data-view=editor]').focus();
    handle.ready = (async () => {
        const progressComponents = given && Object.hasOwn(given, 'generationStandIn') && Object.keys(given).length === 1 ? null : given;
        const componentsReady = Promise.allSettled([import('./editor_tracks.js?v=20261210-v72'), progressComponents || loadEditorComponents()]);
        await editorStyles; if (closing || disposed) return;
        let record = null, key = null;
        try {
            await store.recoverOutbox(); if (closing || disposed) return;
            if (from?.work) {
                const work = from.work;
                const id = work.id || work.video?.replace(/^FreeVideo\//, '').replace(/\/video\.mp4$/, '');
                record = await store.byWork(id);
                if (!record) {
                    const key = `work:${id}`; await store.getSources([key]); const metadata = store.sources.get(key), g = work.geometry || {};
                    record = model.emptyProject({width: even(metadata?.width || g.width || panel.width || 1344), height: even(metadata?.height || g.height || panel.height || 768),
                        settings: panel.settings || null, name: t('Untitled edit', 'жњЄе‘ЅеђЌе‰Єиѕ‘')});
                    record = model.insertSource(record, {source: {kind: 'work', id}, frames: metadata?.frames || g.frames || Math.round((g.seconds || 15) * 24),
                        hasVideo: true, hasAudio: metadata?.has_audio ?? work.has_audio !== false, text: metadata?.text, at: 0});
                    if (!metadata) store.cache({[key]: {video: mediaURL(api, work.video), audio: mediaURL(api, work.video), frames: g.frames,
                        has_video: true, has_audio: true, path: work.video, missing: false, thumbnail: '/freevideo/library/thumbnail?' + new URLSearchParams({id})}});
                }
            } else {
                let id; try { id = optionalText(localStorage.getItem('fv-editor-last')); } catch {}
                let draft; try { draft = globalThis.sessionStorage?.getItem('fv-editor-draft'); } catch { draft = lastDraft; }
                if (draft?.startsWith('draft:')) key = draft;
                else if (id) { record = await store.load(id); if (record) key = id; }
            }
        } catch (value) { error(value, null, undefined, 'open-load'); }
        if (closing || disposed) return;
        try {
            await replaceProject(record || state.record, key, {isInitialOpen: true});
            if (from?.work && !state.record.id) queue.enqueue(state.record);
        } catch (value) { error(value, null, undefined, 'open-session'); }
        if (closing || disposed) return;
        initializing = false; savedContent = content(state.record); player.refresh();
        loaded = true; settleGenbar();
        updateTop(); updateTransport();
        const [trackResult, componentResult] = await componentsReady; if (closing || disposed) return;
        // Optional progress components may fail without taking the tracks with them.
        if (componentResult.status === 'rejected') error(componentResult.reason, null, undefined, 'components');
        if (trackResult.status === 'rejected') throw trackResult.reason;
        const module = trackResult.value, components = componentResult.status === 'fulfilled' ? componentResult.value : {};
        blockStates = components.blocks?.blockStates || null;
        let blockProgress = (id, clipElement) => basicBlockProgress(id, clipElement, t);
        if (components.blocks?.createBlockProgress) blockProgress = (id, clipElement) => {
            const component = components.blocks.createBlockProgress({t, showPercent: clipElement.dataset.track === 'v1'});
            let run = null;
            return {element: component.element, update(value) {
                if (value.run && value.run !== run) { component.update({state: 'waiting', fraction: 0}); run = value.run; }
                component.element.dataset.run = run;
                component.update(value);
            }, dispose: () => component.destroy()};
        };
        tracks = module.createTracks(tracksHost, {state, sources: store.sources, t, actions, blockProgress});
        listeners.push(notes.attach(tracks.element));
        transportControls.attachTracks(tracks, module.snapFrame);
        if (api.addEventListener && api.removeEventListener) {
            progressConnection = createProgressConnection(api, receiveProgress); progressConnection.start();
            const executionError = event => {
                if (!failures.capture(event.detail)) return;
                tracks?.refresh?.(); genbar?.update(mostRecentJob ? barJob(jobStatuses.get(mostRecentJob)) : null);
            };
            api.addEventListener('execution_error', executionError);
            listeners.push(() => api.removeEventListener('execution_error', executionError));
            const executionInterrupted = event => {
                generationBusy = false;
                updateTop();
                updateTransport();
                if (comfyNode) comfyNode.freevideoProgress = null;
                if (panel?.comfyNode) panel.comfyNode.freevideoProgress = null;
                viewModeState.setGenerating?.(false);
                previewView?.onInterrupted?.();
                try {
                    let changed = false;
                    const rec = state.record;
                    for (const track of rec?.tracks || []) {
                        for (const clip of track.clips || []) {
                            if (['queued', 'running', 'generating'].includes(clip.pending)) {
                                clip.pending = null;
                                changed = true;
                            }
                        }
                    }
                    if (changed) tracks?.refresh?.();
                } catch {}
                genbar?.update(null);
            };
            api.addEventListener('execution_interrupted', executionInterrupted);
            listeners.push(() => api.removeEventListener('execution_interrupted', executionInterrupted));
        }
        const initialProgress = comfyNode?.freevideoProgress || panel?.comfyNode?.freevideoProgress || panel?.node?.freevideoProgress;
        if (initialProgress) {
            if (comfyNode) comfyNode.freevideoProgress = initialProgress;
            previewView?.setProgress?.(initialProgress);
            const isTerminal = ['cancelled', 'failed', 'interrupted', 'stopped', 'complete', 'done'].includes(initialProgress.phase || initialProgress.state);
            const percent = initialProgress.overall?.percent != null ? `${Math.round(initialProgress.overall.percent)}%` : null;
            viewModeState.setGenerating?.(!isTerminal, percent);
        }
        if (panel.progressElement && typeof MutationObserver !== 'undefined') {
            progressObserver = new MutationObserver(() => {
                for (const job of jobStatuses.values()) paintJob(job);
                if (mostRecentJob && jobStatuses.has(mostRecentJob)) genbar?.update(barJob(jobStatuses.get(mostRecentJob)));
            });
            progressObserver.observe(panel.progressElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow', 'hidden']});
        }
        const bar = tracks.element.querySelector('.fv-ed-track-zoom');
        if (bar) {
            zoomHost.append(bar);
            for (const control of bar.querySelectorAll('button')) control.title = control.getAttribute('aria-label') || control.textContent;
        }
        for (const [id, value] of progress) tracks.setProgress(id, value);
        tracks.setScrollLeft(editorViews.get(viewKey)?.scrollLeft);
        if (from?.work && from.extend) {
            const id = from.work.id || from.work.video?.replace(/^FreeVideo\//, '').replace(/\/video\.mp4$/, '');
            const epoch = projectEpoch;
            // Selects the work and, when nothing follows it yet, adds one minimum draft. Runs once; when the
            // generation probe failed this time it runs after a later probe succeeds.
            const enter = (select = true) => {
                if (closing || disposed || epoch !== projectEpoch) return true;
                const clip = state.record.tracks[0].clips.findLast(clip => clip.source?.kind === 'work' && clip.source.id === id);
                if (!clip) return true;
                // Coming back to a work that already has parts after it selects the waiting draft instead of adding another.
                const edge = clip.start + clip.frames;
                const after = state.record.tracks[0].clips.filter(other => other.id !== clip.id && other.start >= edge);
                const waiting = after.find(other => other.pending === 'draft');
                if (select) state.select({kind: 'clip', ids: model.pair(state.record, (waiting || clip).id).map(member => member.id)});
                if (after.length || !clip.extend || !clip.source || store.sources.get(sourceKey(clip.source))?.missing) return true;
                if (!store.generationAvailable) return false;
                const spare = Math.min(...model.pair(state.record, clip.id).map(member => member.length - member.in - member.frames));
                tracks.extendClip(clip.id, spare + model.continuedSeconds(0, capability.maxFollowSeconds) * model.FPS, {silent: true});
                return true;
            };
            await store.generationReady();
            if (!enter() && !closing && !disposed) extendEntry = () => { if (enter(false) || closing || disposed) extendEntry = null; };
        }
    })().catch(value => error(value, null, undefined, 'init')).finally(() => {
        // Every exit (including close and partial failure) settles readiness.
        // After a completed start the saved baseline is already set; edits made since must stay unsaved.
        if (initializing) { initializing = false; savedContent = content(state.record); }
        title.disabled = false; toolbar.inert = false; loaded = true; settleGenbar();
        tracksHost.inert = !tracks;
        for (const host of [tracksHost, toolbar]) host.classList.remove('fv-ed-pending');
        if (!closing && !disposed) { player.refresh(); updateTop(); updateTransport(); }
    });
    if (typeof MutationObserver !== 'undefined') guide = createFirstRunGuide({dialog: element, api,
        cn: String(language()).toLowerCase().startsWith('zh'), group: 'editor',
        onShowcaseTry: async () => { if (await handle.close() !== false) await onView('autopilot', {initialScene: SHOWCASE_SCENE}); },
        isBusy: () => initializing || !tracks || genHost.inert || pointerEditing || jobActive() || ['running', 'queued'].includes(exportStatus?.state),
        targets: {'editor-trim': () => tracks?.guideTarget('trim'), 'editor-empty': () => tracks?.guideTarget('empty')}});
    updateTop(); return handle;
}
