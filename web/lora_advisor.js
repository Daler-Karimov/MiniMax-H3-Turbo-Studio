// Algorithmic LoRA compatibility advisor & pre-generation confirmation modal for MiniMax H3.
// Works identically in Create mode (studio.js) and Edit mode (editor_generation_card.js / editor.js).

const shortName = name => String(name || '').split(/[\\/]/).pop().replace(/\.safetensors$/i, '');

export function detectTaskMode({hasFirst = false, hasLast = false, hasReferences = false, hasCharacters = false, continued = false} = {}) {
    if (continued) return 'continuation';
    if (hasFirst && hasLast) return 'fl2va';
    if (hasFirst) return 'i2v';
    if (hasLast) return 'l2v';
    if (hasReferences || hasCharacters) return 'ref2va';
    return 't2v';
}

export function taskModeLabel(mode, t = en => en) {
    return ({
        t2v: t('T2V', 'T2V'),
        i2v: t('I2V', 'I2V'),
        l2v: t('L2V', 'L2V'),
        fl2va: t('FL2VA', 'FL2VA'),
        ref2va: t('Ref2VA', 'Ref2VA'),
        continuation: t('Continuation', '续写'),
    })[mode] || mode;
}

export function formatTrainModes(trainModes, t = en => en) {
    const list = Array.isArray(trainModes) ? [...new Set(trainModes)] : [];
    if (!list.length) return '';
    const hasRef = list.includes('ref2va');
    const hasI2v = list.includes('i2v') || list.includes('fl2va');
    const hasT2v = list.includes('t2v');
    if (hasRef && hasI2v && hasT2v) return t('All modes', '通用');
    if (hasRef && hasI2v) return 'I2V / Ref2VA';
    if (hasRef && !hasI2v && !hasT2v) return 'Ref2VA';
    if (hasT2v && !hasI2v && !hasRef) return 'T2V only';
    if (hasI2v && hasT2v) return 'I2V / T2V';
    if (hasI2v) return 'I2V / FL2VA';
    return list.join('/').toUpperCase();
}

export function modeCompatible(trainModes, taskMode) {
    const list = Array.isArray(trainModes) ? trainModes : [];
    if (!list.length) return true;
    if (taskMode === 'ref2va') return list.includes('ref2va');
    if (taskMode === 'i2v' || taskMode === 'l2v' || taskMode === 'fl2va') {
        return list.includes('i2v') || list.includes('fl2va');
    }
    if (taskMode === 'continuation') {
        return list.includes('i2v') || list.includes('fl2va') || list.includes('ref2va');
    }
    // t2v: standard FL2VA/I2V H3 LoRAs work in T2V; strictly Ref2VA-only LoRAs often do not.
    return list.includes('t2v') || list.includes('i2v') || list.includes('fl2va');
}

export function loraBadges(verdict, taskMode, t = en => en) {
    const profile = verdict?.profile;
    if (!profile || verdict?.usable === false) return [];
    const badges = [];

    if (profile.layer_scope === 'mlp_only') {
        const blk = Array.isArray(profile.blocks_range) ? ` (${profile.blocks_range[0]}–${profile.blocks_range[1]})` : '';
        badges.push({
            text: 'MLP only',
            tone: 'ok',
            title: t(`Patches only MLP layers${blk} — safe base that does not interfere with prompt/motion Attention.`,
                `仅作用于 MLP 层${blk} — 不会干扰提示词与动作注意力层，适合作为基础 LoRA。`),
        });
    } else if (profile.layer_scope === 'attn_only') {
        badges.push({
            text: 'Attn only',
            tone: 'neutral',
            title: t('Patches Attention layers (motion, pose, prompt adherence).', '作用于 Attention 层（动作、姿态、提示词遵循）。'),
        });
    } else if (profile.layer_scope === 'full') {
        const maxRank = Array.isArray(profile.ranks) && profile.ranks.length ? Math.max(...profile.ranks) : null;
        badges.push({
            text: maxRank && maxRank >= 64 ? `Attn+MLP · R${maxRank}` : 'Attn+MLP',
            tone: 'neutral',
            title: t('Full LoRA (Attention + MLP). Avoid enabling 2+ Attention LoRAs simultaneously.',
                '全层 LoRA（Attention + MLP）。尽量不要同时开启 2 个以上 Attention LoRA。'),
        });
    }

    const trainModes = Array.isArray(profile.train_modes) ? profile.train_modes : [];
    if (trainModes.length) {
        const compat = modeCompatible(trainModes, taskMode);
        const modeText = formatTrainModes(trainModes, t);
        if (modeText) {
            badges.push({
                text: modeText,
                tone: compat ? 'neutral' : 'warn',
                title: compat
                    ? t(`Trained for ${modeText} — matches current mode (${taskModeLabel(taskMode, t)}).`,
                        `训练模式：${modeText} — 与当前模式（${taskModeLabel(taskMode, t)}）匹配。`)
                    : t(`Trained for ${modeText}, but current mode is ${taskModeLabel(taskMode, t)}.`,
                        `训练模式为 ${modeText}，但当前为 ${taskModeLabel(taskMode, t)}。`),
            });
        }
    }

    const flags = Array.isArray(profile.flags) ? profile.flags : [];
    if (flags.includes('no_text')) {
        badges.push({
            text: t('No-text', '无文本训练'),
            tone: 'danger',
            title: t('Trained with 100% caption dropout — ignores prompts and injects a fixed motion prior.',
                '训练时 100% 丢弃提示词（caption_dropout=1.0）— 容易忽略提示词并强加固定动作。'),
        });
    }
    if (flags.includes('static_dataset')) {
        badges.push({
            text: t('Static', '静态图训练'),
            tone: 'warn',
            title: t('Trained on static images — may stiffen video motion and facial expressions.',
                '基于静态图片训练 — 可能导致动作僵硬、表情呆板。'),
        });
    }
    if (flags.includes('reasoning')) {
        badges.push({
            text: 'Reasoning',
            tone: 'warn',
            title: t('VBVR/Reasoning LoRA — improves object logic but reduces natural motion and expressiveness by ~15–50%.',
                '推理类 LoRA — 提升物体逻辑，但往往会削弱人物自然动作与表情幅度。'),
        });
    }
    if (flags.includes('low_res') && Array.isArray(profile.train_resolution) && !flags.includes('static_dataset')) {
        const [w, h] = profile.train_resolution;
        badges.push({
            text: `${w}×${h}`,
            tone: 'warn',
            title: t(`Trained at low resolution (${w}×${h}).`, `低分辨率训练（${w}×${h}）。`),
        });
    }

    const skipped = profile.skipped_groups || {};
    if (verdict?.precision === 'int8') {
        if (skipped.adaln > 0) {
            badges.push({
                text: `INT8 −${skipped.adaln} AdaLN`,
                tone: skipped.adaln >= 20 ? 'warn' : 'neutral',
                title: t(`${skipped.adaln} AdaLN modulation layers are skipped on INT8 (effect may be weaker).`,
                    `INT8 跳过 ${skipped.adaln} 个 AdaLN 调制层（效果可能明显减弱）。`),
            });
        }
        if (skipped.token_refiner > 0) {
            badges.push({
                text: `INT8 −${skipped.token_refiner} text`,
                tone: 'neutral',
                title: t(`${skipped.token_refiner} text-refiner layers are skipped on INT8.`,
                    `INT8 跳过 ${skipped.token_refiner} 个文本精炼层。`),
            });
        }
        if (skipped.audio > 0) {
            badges.push({
                text: `INT8 −${skipped.audio} audio`,
                tone: 'neutral',
                title: t(`${skipped.audio} audio layers are skipped on INT8; video layers apply 100%.`,
                    `INT8 跳过 ${skipped.audio} 个音频层；视频层 100% 生效。`),
            });
        }
        if (skipped.other > 0) {
            badges.push({
                text: `INT8 −${skipped.other}`,
                tone: 'neutral',
                title: t(`${skipped.other} layers are skipped on INT8.`, `INT8 跳过 ${skipped.other} 层。`),
            });
        }
    }
    return badges;
}

export function analyzeLoraStack({loras = [], taskMode = 't2v', verdicts = null, t = en => en} = {}) {
    const list = Array.isArray(loras) ? loras : [];
    const active = list.filter(row => row && typeof row.name === 'string' && row.name.trim()
        && row.enabled !== false && Number(row.strength ?? 1) !== 0);
    if (!active.length) {
        return {activeCount: 0, taskMode, status: 'empty', summary: '', warnings: [], notes: [], checking: false};
    }

    const readVerdict = name => {
        if (!verdicts) return null;
        if (typeof verdicts.peek === 'function') return verdicts.peek(name);
        if (verdicts instanceof Map) return verdicts.get(name);
        return verdicts[name] || null;
    };

    const warnings = [];
    const notes = [];
    const attnNames = [];
    let attnStrength = 0;
    let mlpCount = 0;
    let checking = false;
    let totalAbsStrength = 0;

    for (const row of active) {
        const s = Math.abs(Number(row.strength ?? 1));
        if (Number.isFinite(s)) totalAbsStrength += s;
        const label = shortName(row.name);
        const verdict = readVerdict(row.name);
        if (!verdict) {
            checking = true;
            continue;
        }
        if (verdict.usable === false) {
            warnings.push({
                id: `unusable:${row.name}`,
                severity: 'danger',
                message: t(`${label} cannot be used with this model.`, `${label} 与当前模型不兼容，无法生效。`),
                loras: [row.name],
            });
            continue;
        }
        const profile = verdict.profile || {};
        if (!profile.civitai_checked) checking = true;

        if (profile.layer_scope === 'full' || profile.layer_scope === 'attn_only') {
            attnNames.push(label);
            if (Number.isFinite(s)) attnStrength += s;
        } else if (profile.layer_scope === 'mlp_only') {
            mlpCount++;
        }

        const trainModes = Array.isArray(profile.train_modes) ? profile.train_modes : [];
        if (trainModes.length && !modeCompatible(trainModes, taskMode)) {
            const tmLabel = formatTrainModes(trainModes, t);
            warnings.push({
                id: `mode:${row.name}`,
                severity: 'warn',
                message: t(`Mode mismatch: ${label} is trained for ${tmLabel}, current mode is ${taskModeLabel(taskMode, t)}.`,
                    `模式不匹配：${label} 适用于 ${tmLabel}，当前为 ${taskModeLabel(taskMode, t)}。`),
                loras: [row.name],
            });
        }

        const flags = Array.isArray(profile.flags) ? profile.flags : [];
        if (flags.includes('no_text')) {
            warnings.push({
                id: `no_text:${row.name}`,
                severity: 'danger',
                message: t(`${label} was trained without prompts (caption_dropout=1.0) and may ignore your prompt.`,
                    `${label} 训练时未绑定提示词（caption_dropout=1.0），可能压制提示词效果。`),
                loras: [row.name],
            });
        }
        if (flags.includes('static_dataset')) {
            warnings.push({
                id: `static:${row.name}`,
                severity: 'warn',
                message: t(`${label} was trained on static images and may stiffen motion and facial expressions.`,
                    `${label} 基于静态图片训练，可能导致动作僵硬、表情减少。`),
                loras: [row.name],
            });
        }
        if (flags.includes('reasoning')) {
            const maxR = Array.isArray(profile.ranks) && profile.ranks.length ? Math.max(...profile.ranks) : null;
            const rankStr = maxR ? ` (R${maxR})` : '';
            warnings.push({
                id: `reasoning:${row.name}`,
                severity: 'warn',
                message: t(`${label} is a Reasoning LoRA${rankStr}; dampens natural motion and facial expressions in people scenes.`,
                    `${label} 是推理类 LoRA${rankStr}，在人物场景中容易削弱自然动态与表情。`),
                loras: [row.name],
            });
        }

        const adalnSkipped = Number(profile.skipped_groups?.adaln || 0);
        if (verdict.precision === 'int8' && adalnSkipped >= 20) {
            warnings.push({
                id: `adaln:${row.name}`,
                severity: 'warn',
                message: t(`${label} skips ${adalnSkipped} AdaLN layers on INT8, so its effect may be weaker.`,
                    `${label} 在 INT8 下跳过 ${adalnSkipped} 个 AdaLN 层，效果可能偏弱。`),
                loras: [row.name],
            });
        }

        if (Array.isArray(profile.recommended_strength) && profile.recommended_strength.length === 2) {
            const [recMin, recMax] = profile.recommended_strength;
            if (Number.isFinite(s) && s > 0 && s < recMin * 0.55) {
                notes.push(t(`${label}: weight ${s} is below author's recommended ${recMin === recMax ? recMin : `${recMin}–${recMax}`}.`,
                    `${label}：权重 ${s} 低于建议值 ${recMin === recMax ? recMin : `${recMin}–${recMax}`}。`));
            }
        }
    }

    if (attnNames.length >= 5) {
        warnings.unshift({
            id: 'attn_conflict',
            severity: 'danger',
            message: t(`Attention conflict: ${attnNames.length} LoRAs (${attnNames.join(', ')}, weight ${attnStrength.toFixed(2)}) compete on motion & prompt layers; expect stiff motion or ignored prompts.`,
                `注意力层冲突：${attnNames.length} 个 LoRA（${attnNames.join('、')}，总权重 ${attnStrength.toFixed(2)}）同时争抢动作与提示词层，容易僵硬或忽略提示词。`),
            loras: attnNames,
        });
    } else if (attnNames.length >= 3) {
        warnings.unshift({
            id: 'attn_conflict',
            severity: 'warn',
            message: t(`Attention overlap: ${attnNames.length} LoRAs (${attnNames.join(', ')}, weight ${attnStrength.toFixed(2)}) modify motion & prompt layers; lower secondary weights if motion gets stiff.`,
                `注意力层重叠：${attnNames.length} 个 LoRA（${attnNames.join('、')}，总权重 ${attnStrength.toFixed(2)}）同时改动动作与提示词层，若偏僵请调低次要权重。`),
            loras: attnNames,
        });
    } else if (attnNames.length === 2 && attnStrength > 1.0) {
        warnings.unshift({
            id: 'attn_conflict',
            severity: 'warn',
            message: t(`Attention overlap: 2 LoRAs (${attnNames.join(', ')}, weight ${attnStrength.toFixed(2)}) exceed 1.0 combined; keep total ≤ 1.0 to avoid stiffness.`,
                `注意力层重叠：2 个 LoRA（${attnNames.join('、')}，总权重 ${attnStrength.toFixed(2)}）超过 1.0，建议控制在 1.0 以内。`),
            loras: attnNames,
        });
    } else if (attnNames.length === 2) {
        notes.push(t(`2 Attention LoRAs (${attnNames.join(', ')}, weight ${attnStrength.toFixed(2)}) — lower secondary weight if motion feels stiff.`,
            `2 个 Attention LoRA（${attnNames.join('、')}，总权重 ${attnStrength.toFixed(2)}），若偏僵可降低次要权重。`));
    }

    if (active.length >= 4 || (active.length >= 3 && totalAbsStrength > 1.45)) {
        warnings.push({
            id: 'overload',
            severity: active.length >= 5 ? 'danger' : 'warn',
            message: t(`Stack overload: ${active.length} active LoRAs (total weight ${totalAbsStrength.toFixed(2)}); on H3, 1–2 LoRAs give the most predictable results.`,
                `LoRA 叠加过多：已启用 ${active.length} 个（总权重 ${totalAbsStrength.toFixed(2)}），H3 建议保持 1–2 个。`),
            loras: active.map(r => r.name),
        });
    }

    const hasDanger = warnings.some(w => w.severity === 'danger');
    const hasWarn = warnings.some(w => w.severity === 'warn');
    const status = hasDanger ? 'danger' : hasWarn ? 'warn' : 'ok';

    let summary;
    if (status === 'ok') {
        const parts = [];
        if (mlpCount > 0) parts.push(`${mlpCount} MLP`);
        if (attnNames.length > 0) parts.push(`${attnNames.length} Attn`);
        const comp = parts.length ? ` · ${parts.join(' + ')}` : '';
        summary = t(`${taskModeLabel(taskMode, t)} · OK${comp}`,
            `${taskModeLabel(taskMode, t)} · 兼容${comp}`);
    } else {
        const count = warnings.length;
        summary = t(`${taskModeLabel(taskMode, t)} · ${count === 1 ? '1 warning' : `${count} warnings`}`,
            `${taskModeLabel(taskMode, t)} · ${count} 项提示`);
    }

    return {activeCount: active.length, taskMode, status, summary, warnings, notes, checking};
}

const MODAL_WARN_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>';
const MODAL_DANGER_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5m0 3h.01"/></svg>';

export function confirmLoraWarningsModal({analysis, t = en => en} = {}) {
    if (!analysis || !Array.isArray(analysis.warnings) || !analysis.warnings.length) {
        return Promise.resolve(true);
    }
    return new Promise(resolve => {
        let settled = false;
        const finish = value => {
            if (settled) return;
            settled = true;
            try { if (dialog.open) dialog.close(); } catch {}
            dialog.remove();
            resolve(value);
        };

        const dialog = document.createElement('dialog');
        dialog.className = 'fv-lora-confirm-dialog';
        dialog.setAttribute('aria-label', t('LoRA warnings', 'LoRA 提示'));

        const head = document.createElement('div');
        head.className = 'fv-lora-confirm-head';
        const iconEl = document.createElement('span');
        iconEl.className = 'fv-lora-confirm-icon ' + (analysis.status === 'danger' ? 'is-danger' : 'is-warn');
        iconEl.innerHTML = analysis.status === 'danger' ? MODAL_DANGER_SVG : MODAL_WARN_SVG;
        const title = document.createElement('h3');
        title.textContent = analysis.status === 'danger'
            ? t('LoRA conflict', 'LoRA 冲突')
            : t('LoRA warnings', 'LoRA 提示');
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fv-lora-confirm-close';
        closeBtn.textContent = '×';
        closeBtn.setAttribute('aria-label', t('Cancel', '取消'));
        closeBtn.onclick = () => finish(false);
        head.append(iconEl, title, closeBtn);

        const meta = document.createElement('div');
        meta.className = 'fv-lora-confirm-meta';
        meta.textContent = t(
            `${taskModeLabel(analysis.taskMode, t)} · ${analysis.activeCount} active`,
            `${taskModeLabel(analysis.taskMode, t)} · 已启用 ${analysis.activeCount} 个`
        );

        const list = document.createElement('ul');
        list.className = 'fv-lora-confirm-list';
        for (const w of analysis.warnings) {
            const li = document.createElement('li');
            li.className = 'fv-lora-confirm-item ' + (w.severity === 'danger' ? 'is-danger' : 'is-warn');
            const dot = document.createElement('span');
            dot.className = 'fv-lora-confirm-dot';
            dot.setAttribute('aria-hidden', 'true');
            const txt = document.createElement('span');
            txt.textContent = w.message;
            li.append(dot, txt);
            list.append(li);
        }

        const actions = document.createElement('div');
        actions.className = 'fv-lora-confirm-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'fv-lora-confirm-cancel';
        cancelBtn.textContent = t('Cancel', '取消');
        cancelBtn.onclick = () => finish(false);

        const proceedBtn = document.createElement('button');
        proceedBtn.type = 'button';
        proceedBtn.className = 'fv-lora-confirm-proceed';
        proceedBtn.textContent = t('Generate anyway', '仍要生成');
        proceedBtn.onclick = () => finish(true);

        actions.append(cancelBtn, proceedBtn);
        dialog.append(head, meta, list, actions);

        dialog.addEventListener('cancel', e => { e.preventDefault(); finish(false); });
        dialog.addEventListener('click', e => { if (e.target === dialog) finish(false); });

        document.body.append(dialog);
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        cancelBtn.focus();
    });
}
