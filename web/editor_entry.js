// The existing views call these small adapters; editor logic stays in editor.js.
import {openEditor} from './editor.js?v=20261210-v72';
import {api} from '../../scripts/api.js';
import {app} from '../../scripts/app.js';
import {openStudio, showNodes} from './studio.js?v=20261210-v72';
import {cleanOptionalPrompt, clonePrompt} from './optional_inputs.js';
import {openAutopilot, viewChanged} from './view_navigation.js?v=20261210-v72';
import {mediaReferences} from './editor_media_references.js';
import {turnNodeOn} from './studio_queue.js';

function editorPanel(node) {
    if (!node) {
        return {
            node: null,
            width: 1344,
            height: 768,
            text: '',
            settings: {},
            references: {
                available: () => false,
                rows: () => [],
                write() {},
                url() { return ''; },
                upload: async () => ({})
            },
            async snapshot() { throw new Error('no_node'); }
        };
    }
    const values = Object.fromEntries((node.widgets || []).filter(widget => widget?.name).map(widget => [widget.name, widget.value]));
    return {
        node: node.id,
        width: values.width,
        height: values.height,
        text: values.text || '',
        settings: Object.fromEntries(Object.entries({
            two_pass: values.two_pass,
            preview: values.preview,
            base_steps: values.base_steps,
            refine_steps: values.refine_steps,
            step_cache: values.step_cache,
            upscale_factor: values.upscale_factor,
            seed: values.seed,
            control_after_generate: values.control_after_generate,
            sampling_effort: values.sampling_effort
        }).filter(([, value]) => value !== undefined)),
        references: mediaReferences(node),
        async snapshot() {
            if (node.freevideoEditorLooping?.()) throw new Error('loop_active');
            // A muted or bypassed node would be left out of the request; if no request comes out, it stays as it was.
            const held = turnNodeOn(node);
            let value;
            try { value = cleanOptionalPrompt(clonePrompt(await app.graphToPrompt())); } catch (error) { held?.restore?.(); throw error; }
            held?.done?.();
            return {node: String(node.id), prompt: value.output, extra_data: {extra_pnginfo: {workflow: value.workflow || {}}}};
        }
    };
}

export function openEditorView(node, {studio, work = null, extend = false, onProjectLoaded} = {}) {
    if (!node) {
        node = globalThis.app?.graph?._nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate')
            || globalThis.app?.graph?.nodes?.find(n => n.type === 'FreeVideoGenerate' || n.comfyClass === 'FreeVideoGenerate')
            || null;
    }
    studio?.querySelectorAll('video,audio').forEach(media => media.pause());
    const panel = editorPanel(node);
    panel.studioDialog = studio || null;
    panel.studioControls = null;
    panel.comfyNode = node;
    if (onProjectLoaded) panel.onProjectLoaded = onProjectLoaded;
    const nodeProgressEl = node?.widgets?.find(w => w.name === 'freevideo_result')?.element?.querySelector('.fv-generation-progress')
        || (node?.id != null ? document.querySelector(`[data-node-id="${node.id}"] .fv-generation-progress`) : null)
        || document.querySelector('.fv-panel[data-freevideo="result"] .fv-generation-progress');
    const progressElement = studio?.querySelector('.fv-generation-progress')
        || document.querySelector('.fv-studio .fv-generation-progress')
        || nodeProgressEl;
    if (progressElement) {
        panel.progressElement = progressElement;
        panel.progressSnapshot = message => {
            if (node?.freevideoProgress?.chain?.id !== message?.chain?.id || node?.freevideoProgress?.chain?.block !== message?.chain?.block || progressElement.hidden) return null;
            const number = progressElement.querySelector('.fv-generation-count')?.textContent?.match(/(\d+)%/);
            return number ? {percent: Number(number[1])} : {percent: 0};
        };
        // What the creation panel is saying now; the editor covers that panel, so its bar repeats the words.
        panel.progressWords = () => {
            if (progressElement.hidden) return null;
            const words = selector => {
                const element = progressElement.querySelector(selector);
                return element && !element.hidden && element.getClientRects().length ? element.textContent.replace(/\s+/g, ' ').trim() : '';
            };
            // The block already shows the overall percentage; the bar keeps only the stage sentence.
            const stage = words('.fv-generation-label').replace(/пј€жњ¬ж­Ґ \d+%пј‰$| \(\d+% of this step\)$/, '');
            const eta = progressElement.querySelector('.fv-generation-eta');
            const shown = eta && !eta.hidden ? eta.dataset : null, left = shown?.seconds != null ? Number(shown.seconds) : null;
            return {stage, time: words('.fv-generation-status'), stall: words('.fv-generation-stall'),
                left: Number.isFinite(left) ? left : null, over: words('.fv-generation-late') !== ''};
        };
    }
    const handle = openEditor({api, app, panel, from: work ? {work, ...(extend ? {extend: true} : {})} : null, onView(view, options = {}) {
        if (view === 'nodes') {
            showNodes(node, studio);
        } else if (view === 'autopilot') {
            openAutopilot(node, {studio, ...options});
        } else if (view === 'studio') {
            window.dispatchEvent(new CustomEvent('freevideo-settings-change', { detail: { source: 'editor', node: node?.id } }));
            if (studio && studio.isConnected && studio.open) {
                try { studio.focus(); } catch {}
                viewChanged('studio', node);
            } else {
                openStudio(node);
            }
        } else {
            viewChanged(view, node);
        }
    }});
    viewChanged('editor', node);
    return handle;
}
