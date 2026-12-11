import {agentGet, agentPost, agentSend} from './agent_session.js';
import {agentInterfaceEnabled} from './agent_connect.js';
import {issueButton} from './issue_button.js';
const CAST_ISSUE = ['Character library', '角色库'];

// The optional generator owns its UI and job lifecycle; keep its contract here.
async function mountGenerator(options) {
    try {
        const {mountCastGenerate, castGenerateSupported} = await import('./cast_generate.js');
        if (typeof mountCastGenerate !== 'function' || (castGenerateSupported && !castGenerateSupported())) return null;
        return await mountCastGenerate(options);
    } catch { return null; }
}

const el = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
};
const button = (className, label, action) => {
    const node = el('button', className, label); node.type = 'button'; node.onclick = action; return node;
};
const path = id => '/freevideo/agent/cast/' + encodeURIComponent(id);
const VOICE_ACCEPT = '.wav,.mp3,.flac,.ogg,.m4a,.aac,.opus,.mp4,.mov,.webm,.mkv,.m4v,audio/*,video/*';
const VOICE_FILE_RE = /\.(wav|mp3|flac|ogg|m4a|aac|opus|mp4|mov|webm|mkv|m4v)$/i;
const VOICE_MIN_SEC = 2;
const VOICE_MAX_SEC = 15;
const formatSec = sec => {
    const n = Number(sec);
    if (!Number.isFinite(n) || n < 0) return '';
    return String(Math.round(n * 100) / 100);
};
const CAST_ICONS = {
    plus: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>',
    edit: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.3 2.5a1.5 1.5 0 0 1 2.2 2.2L5.6 12.6l-3.1.9.9-3.1 7.9-7.9Z"/><path d="m9.8 4 2.2 2.2"/></svg>',
    trash: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.1a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.1M7 7v4M9 7v4"/></svg>',
    voice: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.75" y="2" width="4.5" height="7.5" rx="2.25"/><path d="M3.5 7.75a4.5 4.5 0 0 0 9 0M8 12.25V14.5M5.75 14.5h4.5"/></svg>',
};
const iconSpan = name => {
    const span = el('span', 'fv-cast-icon');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = CAST_ICONS[name] || '';
    return span;
};

export function createCastLibrary({api, text, viewURL, uploadOne, onChange = () => {}, onAvailable = () => {}, layout = 'compact', activeIds = null, onToggle = null, onDeleted = null, onUpdated = null}) {
    if (!document.querySelector('link[data-freevideo-cast]')) {
        const css = el('link'); css.rel = 'stylesheet'; css.dataset.freevideoCast = '';
        css.href = new URL('./cast_library.css?v=20261209-v55', import.meta.url).href; document.head.append(css);
    }
    const isPanel = layout === 'panel';
    const canToggle = isPanel && typeof onToggle === 'function';
    let rows = [], mentioned = new Set(), disposed = false, request = 0, current = null, broadcasting = false;
    const subscribers = new Set();
    const deletingIds = new Set();
    const togglingIds = new Set();
    let confirmReset = null, confirmButton = null, statusTimer = null;
    const readActiveIds = () => {
        if (typeof activeIds !== 'function') return new Set();
        try {
            const value = activeIds();
            return value instanceof Set ? value : new Set(Array.isArray(value) ? value : []);
        } catch {
            return new Set();
        }
    };
    const element = el('div', isPanel ? 'fv-cast-library fv-cast-panel' : 'fv-cast-library');
    // The UI shows, and the page session is asked for, only once /freevideo/agent says the interface is on.
    let available = false; element.hidden = true;
    const probe = agentInterfaceEnabled(api).then(on => {
        available = on && !disposed;
        element.hidden = !available;
        if (!disposed) onAvailable(available);
        return available;
    });
    let heading = null, avatars = null, add = null, list = null, empty = null, panelStatus = null, panelHint = null;
    if (isPanel) {
        const toolbar = el('div', 'fv-cast-toolbar');
        add = button('fv-cast-new', '', () => openDialog());
        add.append(iconSpan('plus'), el('span', '', text('New character', '新建角色')));
        add.setAttribute('aria-label', text('New character', '新建角色'));
        toolbar.append(add);
        panelHint = el('div', 'fv-cast-panel-hint', text('Click a character to include or exclude in generation (up to 3)', '点击角色卡片以启用或停用（最多 3 个）'));
        panelHint.hidden = true;
        panelStatus = el('div', 'fv-cast-panel-status');
        panelStatus.setAttribute('role', 'status');
        panelStatus.hidden = true;
        empty = el('div', 'fv-cast-empty', text('No characters yet. Create one to reuse in prompts or click to include.', '还没有角色，新建后可在提示词中引用或点击启用。'));
        list = el('div', 'fv-cast-list');
        element.append(toolbar, panelHint, panelStatus, empty, list);
    } else {
        heading = el('span', 'fv-cast-heading', text('Characters', '角色'));
        avatars = el('div', 'fv-cast-avatars');
        add = button('fv-cast-add', '+', () => openDialog());
        add.setAttribute('aria-label', text('New character', '新建角色'));
        element.append(heading, avatars, add);
    }
    const showPanelStatus = (msg = '', autoHideMs = 0) => {
        if (!panelStatus) return;
        clearTimeout(statusTimer);
        statusTimer = null;
        panelStatus.textContent = msg;
        panelStatus.hidden = !msg;
        if (msg && autoHideMs > 0) {
            statusTimer = setTimeout(() => {
                statusTimer = null;
                if (panelStatus) { panelStatus.textContent = ''; panelStatus.hidden = true; }
            }, autoHideMs);
        }
    };
    const clearConfirm = () => {
        if (confirmReset) {
            const fn = confirmReset;
            confirmReset = null;
            confirmButton = null;
            fn();
        }
    };
    const onPanelPointerDown = event => {
        if (confirmButton && !confirmButton.contains(event.target)) clearConfirm();
    };
    if (isPanel) document.addEventListener('pointerdown', onPanelPointerDown, true);

    async function value(response) {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
            const detailField = data?.error?.details?.find(detail => typeof detail?.field === 'string')?.field;
            const imageError = data?.error?.code === 'invalid_media' && /^\/images\/\d+\/media$/.test(detailField || '');
            const voiceError = (data?.error?.code === 'invalid_media' && !imageError && /voice|audio/i.test(data?.error?.message || ''))
                || /^\/voice(?:\/|$)/.test(detailField || '');
            const unreadable = imageError
                ? text('Could not read this picture. Please choose another one.', '无法读取这张图片，请换一张。')
                : voiceError && data?.error?.code === 'invalid_media'
                    ? text('Could not read this voice sample. Use audio or video with speech from 2 to 15 seconds long.', '无法读取声音参考，请使用 2–15 秒带人声的音频或视频。')
                    : null;
            const error = new Error(unreadable || data?.error?.message || (typeof data?.error === 'string' && data.error)
                || data?.message || response.statusText || text('Did not finish. Try again.', '没有完成，请重试。'));
            error.status = response.status;
            // Which field it was, e.g. /images/<n>/media or /voice.
            if (imageError) error.field = detailField;
            else if (voiceError) error.field = '/voice';
            throw error;
        }
        return data;
    }
    // The front picture always comes first: the @ popup and the edit dialog both rely on it.
    const get = async id => {
        const card = await value(await agentGet(api, path(id)));
        const images = card.images || [], front = images.find(image => image.label === 'front');
        return {...card, images: front ? [front, ...images.filter(image => image !== front)] : images};
    };
    async function deleteFromList(row, delBtn, delLabel, editBtn) {
        if (disposed || deletingIds.has(row.id)) return;
        if (confirmButton !== delBtn) {
            clearConfirm();
            delBtn.classList.add('fv-cast-confirm');
            delLabel.textContent = text('Confirm delete', '确认删除');
            const timer = setTimeout(() => { if (confirmButton === delBtn) clearConfirm(); }, 3500);
            confirmButton = delBtn;
            confirmReset = () => {
                clearTimeout(timer);
                delBtn.classList.remove('fv-cast-confirm');
                if (!deletingIds.has(row.id)) delLabel.textContent = text('Delete', '删除');
            };
            return;
        }
        clearConfirm();
        showPanelStatus('');
        deletingIds.add(row.id);
        delBtn.disabled = true;
        editBtn.disabled = true;
        delLabel.textContent = text('Deleting…', '正在删除…');
        try {
            const card = await get(row.id);
            await value(await agentSend(api, 'DELETE', path(row.id), {}, {'If-Match': String(card.revision)}));
            deletingIds.delete(row.id);
            try { onDeleted?.(row.id); } catch {}
            await saved();
        } catch (error) {
            deletingIds.delete(row.id);
            if (error?.status === 404) {
                await saved();
            } else if (!disposed) {
                showPanelStatus(error?.message || text('Could not delete character.', '无法删除角色。'));
                render();
            }
        }
    }
    async function toggleCard(row) {
        if (!canToggle || disposed || deletingIds.has(row.id) || togglingIds.has(row.id)) return;
        clearConfirm();
        showPanelStatus('');
        togglingIds.add(row.id);
        render();
        try {
            const res = await onToggle(row);
            if (!disposed && res && res.ok === false && res.message) {
                showPanelStatus(res.message, 5000);
            }
        } catch (error) {
            if (!disposed) showPanelStatus(error?.message || text('Could not update character.', '无法切换角色状态。'), 5000);
        } finally {
            togglingIds.delete(row.id);
            if (!disposed) render();
        }
    }
    function render() {
        clearConfirm();
        if (isPanel) {
            const active = readActiveIds();
            list.replaceChildren();
            empty.hidden = rows.length > 0;
            if (panelHint) panelHint.hidden = !canToggle || rows.length === 0;
            for (const row of rows) {
                const nameText = row.name || text('Untitled', '未命名');
                const isActive = active.has(row.id);
                const isMentioned = mentioned.has(row.id);
                const isToggling = togglingIds.has(row.id);
                const card = el('article', 'fv-cast-card');
                card.classList.toggle('fv-cast-selectable', canToggle);
                card.classList.toggle('fv-cast-active', isActive);
                card.classList.toggle('fv-cast-mentioned', isMentioned);
                card.classList.toggle('fv-cast-toggling', isToggling);
                if (canToggle) {
                    card.tabIndex = 0;
                    card.setAttribute('role', 'button');
                    card.setAttribute('aria-pressed', String(isActive));
                    card.title = isActive
                        ? text(`Included in generation — click to remove ${nameText}`, `已启用 ${nameText}，点击移除`)
                        : text(`Click to include ${nameText} in generation`, `点击启用 ${nameText}`);
                    card.onclick = event => {
                        if (event.target.closest('.fv-cast-card-actions')) return;
                        void toggleCard(row);
                    };
                    card.onkeydown = event => {
                        if (event.target !== card) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            void toggleCard(row);
                        }
                    };
                }
                const head = el('div', 'fv-cast-card-head');
                const nameEl = el('div', 'fv-cast-card-name', nameText);
                nameEl.title = nameText;
                head.append(nameEl);
                const imgCount = Number(row.images) || 0;
                const hasVoice = Boolean(row.voice);
                if (isActive) {
                    head.append(el('span', 'fv-cast-card-badge fv-cast-card-badge-active',
                        isMentioned ? text('✓ Active · @', '✓ 已启用 · @') : text('✓ Active', '✓ 已启用')));
                } else if (isMentioned) {
                    head.append(el('span', 'fv-cast-card-badge', text('In prompt', '已引用')));
                } else if (imgCount > 0 || hasVoice) {
                    const parts = [];
                    if (imgCount > 0) parts.push(imgCount === 1 ? text('1 image', '1 张图') : text(`${imgCount} images`, `${imgCount} 张图`));
                    if (hasVoice) parts.push(text('Voice', '有音色'));
                    head.append(el('span', 'fv-cast-card-meta', parts.join(' · ')));
                }
                const body = el('div', 'fv-cast-card-body');
                const thumb = canToggle ? el('div', 'fv-cast-thumb') : button('fv-cast-thumb', '', () => openDialog(row.id));
                if (!canToggle) {
                    thumb.title = text(`Edit ${nameText}`, `编辑 ${nameText}`);
                    thumb.setAttribute('aria-label', thumb.title);
                }
                const src = row.thumbnail?.file ? viewURL(row.thumbnail.file) : row.thumbnail?.url || '';
                if (src) {
                    const img = el('img');
                    img.src = src; img.alt = nameText; img.loading = 'lazy';
                    thumb.append(img);
                } else {
                    thumb.append(el('span', 'fv-cast-thumb-initial', nameText.slice(0, 1).toUpperCase()));
                }
                if (isActive) {
                    const check = el('span', 'fv-cast-thumb-check', '✓');
                    check.setAttribute('aria-hidden', 'true');
                    thumb.append(check);
                }
                if (hasVoice) {
                    const voicePill = el('span', 'fv-cast-thumb-voice');
                    voicePill.append(iconSpan('voice'));
                    voicePill.title = text('Has reference voice', '已设置参考音色');
                    voicePill.setAttribute('aria-label', voicePill.title);
                    thumb.append(voicePill);
                }
                const actions = el('div', 'fv-cast-card-actions');
                const busy = deletingIds.has(row.id) || isToggling;
                const editBtn = button('fv-cast-card-btn fv-cast-card-edit', '', event => { event.stopPropagation(); openDialog(row.id); });
                editBtn.append(iconSpan('edit'), el('span', '', text('Edit', '编辑')));
                editBtn.setAttribute('aria-label', text(`Edit ${nameText}`, `编辑 ${nameText}`));
                editBtn.disabled = busy;
                const delLabel = el('span', '', deletingIds.has(row.id) ? text('Deleting…', '正在删除…') : text('Delete', '删除'));
                const delBtn = button('fv-cast-card-btn fv-cast-card-delete', '', event => { event.stopPropagation(); deleteFromList(row, delBtn, delLabel, editBtn); });
                delBtn.append(iconSpan('trash'), delLabel);
                delBtn.setAttribute('aria-label', text(`Delete ${nameText}`, `删除 ${nameText}`));
                delBtn.disabled = busy;
                actions.append(editBtn, delBtn);
                body.append(thumb, actions);
                card.append(head, body);
                list.append(card);
            }
            return;
        }
        avatars.replaceChildren(); heading.hidden = !rows.length;
        for (const row of rows) {
            const avatar = button('fv-cast-avatar', '', () => openDialog(row.id));
            avatar.classList.toggle('fv-cast-mentioned', mentioned.has(row.id));
            avatar.classList.toggle('fv-cast-has-voice', Boolean(row.voice));
            const label = row.voice ? `${row.name} · ${text('Voice', '音色')}` : row.name;
            avatar.title = label; avatar.setAttribute('aria-label', label);
            const src = row.thumbnail?.file ? viewURL(row.thumbnail.file) : row.thumbnail?.url || '';
            const image = src ? el('img') : el('span', 'fv-cast-initial', row.name.slice(0, 1));
            if (src) { image.src = src; image.alt = ''; image.loading = 'lazy'; }
            avatar.append(image); avatars.append(avatar);
        }
    }
    async function refresh() {
        if (disposed || !await probe) return rows;
        const serial = ++request;
        const data = await value(await agentGet(api, '/freevideo/agent/cast?kind=character&limit=200'));
        if (!disposed && serial === request) {
            rows = data.cards; showPanelStatus(''); render(); onChange(rows);
            for (const fn of subscribers) fn(rows);
        }
        return rows;
    }
    const changed = () => {
        if (!broadcasting) refresh().catch(error => current?.message(error.message));
    };
    async function saved() {
        broadcasting = true;
        try { window.dispatchEvent(new CustomEvent('freevideo-cast-changed')); }
        finally { broadcasting = false; }
        await refresh();
    }

    function openDialog(id = null) {
        if (disposed || !available) return;
        current?.close();
        let closed = false, loading = !!id, saving = false, revision, active = 'upload';
        let generator = null, aiState = {busy: false, done: false}, deleteTimer = null, confirming = false, frontless = false;
        let voiceState = null, hadInitialVoice = false;
        const slots = Array(6).fill(null), slotUI = [];
        const dialog = el('dialog', 'fv-cast-dialog');
        const top = el('div', 'fv-cast-top');
        const title = el('h2', '', id ? text('Edit character', '编辑角色') : text('New character', '新建角色'));
        dialog.setAttribute('aria-label', title.textContent);
        const closeButton = button('fv-cast-close', '×', () => close());
        closeButton.setAttribute('aria-label', text('Close', '关闭')); top.append(title, closeButton);
        const name = el('input', 'fv-cast-name'); name.type = 'text'; name.maxLength = 120;
        name.placeholder = text('Name', '名字'); name.setAttribute('aria-label', text('Name', '名字'));
        name.oninput = () => sync();
        name.onkeydown = event => { if (event.key === 'Enter') event.preventDefault(); };
        const tabs = el('div', 'fv-cast-tabs'); tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', text('Images', '图片'));
        const uploadTab = button('', text('Upload images', '上传图片'), () => select('upload'));
        const aiTab = button('', text('Generate with AI', 'AI 生成'), () => select('ai')); aiTab.hidden = tabs.hidden = true;
        for (const tab of [uploadTab, aiTab]) tab.setAttribute('role', 'tab');
        // Tab panels are dialog-local, so multiple material panels can coexist.
        const uploadPane = el('div', 'fv-cast-upload'), views = el('div', 'fv-cast-views');
        const aiPane = el('div', 'fv-cast-generate'); aiPane.hidden = true;

        // Optional reference voice (2–15 s audio or video-with-audio); trimmed on save to a WAV clip.
        const voiceSection = el('div', 'fv-cast-voice');
        const voiceHead = el('div', 'fv-cast-voice-head');
        const voiceTitle = el('div', 'fv-cast-voice-title');
        voiceTitle.append(iconSpan('voice'), el('span', '', text('Reference voice', '参考音色')), el('span', 'fv-cast-voice-opt', text('optional · 2–15 s', '可选 · 2–15 秒')));
        const voiceHeadActions = el('div', 'fv-cast-voice-actions');
        const voiceInput = el('input'); voiceInput.type = 'file'; voiceInput.accept = VOICE_ACCEPT; voiceInput.hidden = true;
        const voiceReplaceBtn = button('fv-cast-voice-btn', text('Replace', '更换'), () => voiceInput.click());
        const voiceRemoveBtn = button('fv-cast-voice-btn fv-cast-voice-remove', text('Remove', '移除'), () => {
            releaseVoice();
            setVoiceError('');
            paintVoice();
            sync();
        });
        voiceHeadActions.append(voiceReplaceBtn, voiceRemoveBtn);
        voiceHead.append(voiceTitle, voiceHeadActions);

        const voiceDrop = button('fv-cast-voice-drop', '', () => voiceInput.click());
        voiceDrop.append(
            el('span', 'fv-cast-voice-drop-main', text('+ Add audio or video with voice', '+ 添加带人声的音频或视频')),
            el('span', 'fv-cast-voice-drop-sub', text('MP3, WAV, M4A, OGG, FLAC or MP4/MOV — auto-trimmed to 2–15 s WAV', '支持 MP3/WAV/M4A/OGG/FLAC 或 MP4/MOV，保存时自动裁剪为 2–15 秒 WAV')),
        );
        const voiceBody = el('div', 'fv-cast-voice-body');
        const voiceMeta = el('div', 'fv-cast-voice-meta');
        const voicePlayer = el('audio', 'fv-cast-voice-audio');
        voicePlayer.controls = true;
        voicePlayer.preload = 'metadata';
        const voiceTrim = el('div', 'fv-cast-voice-trim');
        const startLabel = el('label', 'fv-cast-voice-field');
        startLabel.append(el('span', '', text('Start (s)', '起始 (秒)')));
        const voiceStartInput = el('input'); voiceStartInput.type = 'number'; voiceStartInput.min = '0'; voiceStartInput.step = '0.1'; voiceStartInput.value = '0';
        startLabel.append(voiceStartInput);
        const endLabel = el('label', 'fv-cast-voice-field');
        endLabel.append(el('span', '', text('End (s)', '结束 (秒)')));
        const voiceEndInput = el('input'); voiceEndInput.type = 'number'; voiceEndInput.min = '0'; voiceEndInput.step = '0.1'; voiceEndInput.placeholder = text('auto', '自动');
        endLabel.append(voiceEndInput);
        const voiceSpanNote = el('span', 'fv-cast-voice-span');
        voiceTrim.append(startLabel, endLabel, voiceSpanNote);
        voiceBody.append(voiceMeta, voicePlayer, voiceTrim);
        const voiceErrorEl = el('div', 'fv-cast-voice-error'); voiceErrorEl.setAttribute('role', 'alert'); voiceErrorEl.hidden = true;
        voiceSection.append(voiceHead, voiceDrop, voiceBody, voiceErrorEl, voiceInput);

        const status = el('div', 'fv-cast-message'); status.setAttribute('role', 'status'); status.hidden = true;
        const actions = el('div', 'fv-cast-actions');
        const remove = button('fv-cast-delete', text('Delete character', '删除角色'), () => deleteCard()); remove.hidden = !id;
        const cancel = button('', text('Cancel', '取消'), () => close());
        const save = button('fv-cast-save', text('Save', '保存'), () => saveCard());
        actions.append(remove, cancel, save);
        const issue = issueButton(text, () => ({where: CAST_ISSUE, message: status.textContent})); issue.hidden = true;
        dialog.append(top, name, tabs, uploadPane, aiPane, voiceSection, status, issue, actions); tabs.append(uploadTab, aiTab);

        function setVoiceError(content = '') {
            if (closed) return;
            voiceErrorEl.textContent = content;
            voiceErrorEl.hidden = !content;
            voiceSection.classList.toggle('fv-cast-voice-bad', !!content);
        }
        function releaseVoice() {
            try { voicePlayer.pause(); } catch {}
            voicePlayer.removeAttribute('src');
            try { voicePlayer.load(); } catch {}
            if (voiceState?.previewUrl) URL.revokeObjectURL(voiceState.previewUrl);
            voiceState = null;
        }
        function parseVoiceTrim() {
            if (!voiceState) return {ok: true, none: true};
            const startRaw = voiceStartInput.value.trim();
            const endRaw = voiceEndInput.value.trim();
            const start = startRaw === '' ? 0 : Number(startRaw);
            const end = endRaw === '' ? null : Number(endRaw);
            if (!Number.isFinite(start) || start < 0) {
                return {ok: false, message: text('Start time must be 0 or greater.', '起始时间必须大于等于 0。')};
            }
            if (end !== null && (!Number.isFinite(end) || end <= start)) {
                return {ok: false, message: text('End time must be greater than start time.', '结束时间必须大于起始时间。')};
            }
            if (voiceState.kind === 'new' && Number.isFinite(voiceState.duration)) {
                const dur = voiceState.duration;
                if (dur < VOICE_MIN_SEC - 0.05) {
                    return {ok: false, message: text(`Voice sample is too short (${dur.toFixed(1)} s). Need at least 2 seconds.`, `声音参考太短（${dur.toFixed(1)} 秒），至少需要 2 秒。`)};
                }
                if (start >= dur - VOICE_MIN_SEC + 0.05) {
                    return {ok: false, message: text('Start time leaves less than 2 seconds of audio.', '起始时间过晚，剩余音频不足 2 秒。')};
                }
                const effEnd = end !== null ? Math.min(end, dur) : Math.min(dur, start + VOICE_MAX_SEC);
                const span = effEnd - start;
                if (span < VOICE_MIN_SEC - 0.05) {
                    return {ok: false, message: text('Voice segment must be at least 2 seconds long.', '裁剪后的声音片段至少需要 2 秒。')};
                }
                if (end !== null && end - start > VOICE_MAX_SEC + 0.001) {
                    return {ok: false, message: text('Voice segment can be at most 15 seconds long.', '裁剪后的声音片段最多 15 秒。')};
                }
                return {ok: true, start: Math.round(start * 1000) / 1000, end: end !== null ? Math.round(effEnd * 1000) / 1000 : null, span, changed: true};
            }
            if (end !== null) {
                const span = end - start;
                if (span < VOICE_MIN_SEC - 0.001 || span > VOICE_MAX_SEC + 0.001) {
                    return {ok: false, message: text('Voice segment must be between 2 and 15 seconds.', '声音片段时长须在 2 到 15 秒之间。')};
                }
            }
            const changed = voiceState.kind === 'new'
                || Math.abs(start - voiceState.origStart) > 0.005
                || (end !== null ? Math.abs(end - voiceState.origEnd) > 0.005 : false);
            const span = end !== null ? end - start : (voiceState.kind === 'existing' ? Math.max(0, voiceState.origEnd - voiceState.origStart) : null);
            return {ok: true, start: Math.round(start * 1000) / 1000, end: end !== null ? Math.round(end * 1000) / 1000 : null, span, changed};
        }
        function updateVoiceMeta() {
            if (!voiceState) return;
            const parsed = parseVoiceTrim();
            const durText = voiceState.kind === 'new' && Number.isFinite(voiceState.duration)
                ? ` · ${voiceState.duration.toFixed(1)} s`
                : voiceState.kind === 'existing' && voiceState.origEnd > voiceState.origStart
                    ? ` · ${(voiceState.origEnd - voiceState.origStart).toFixed(1)} s`
                    : '';
            voiceMeta.textContent = `${voiceState.label}${durText}`;
            voiceMeta.title = voiceState.label;
            if (!parsed.ok) {
                voiceSpanNote.textContent = text('Need 2–15 s', '需 2–15 秒');
                voiceSpanNote.classList.add('fv-cast-voice-span-bad');
            } else {
                voiceSpanNote.classList.remove('fv-cast-voice-span-bad');
                if (Number.isFinite(parsed.span) && parsed.span > 0) {
                    voiceSpanNote.textContent = text(`Clip: ${parsed.span.toFixed(1)} s`, `片段：${parsed.span.toFixed(1)} 秒`);
                } else {
                    voiceSpanNote.textContent = text('Auto (up to 15 s)', '自动（最长 15 秒）');
                }
            }
        }
        function paintVoice() {
            const has = Boolean(voiceState);
            voiceDrop.hidden = has;
            voiceBody.hidden = !has;
            voiceHeadActions.hidden = !has;
            if (!has) return;
            const src = voiceState.kind === 'new' ? voiceState.previewUrl : voiceState.clipUrl;
            if (voicePlayer.getAttribute('src') !== src) {
                voicePlayer.src = src;
            }
            updateVoiceMeta();
        }
        function chooseVoiceFiles(files) {
            if (loading || saving || closed) return;
            const file = Array.from(files || [])[0];
            if (!file) return;
            if (!VOICE_FILE_RE.test(file.name || '') && !/^(audio|video)\//i.test(file.type || '')) {
                setVoiceError(text('Choose an audio or video file (WAV, MP3, M4A, OGG, FLAC, MP4, MOV, WebM).', '请选择音频或视频文件（WAV、MP3、M4A、OGG、FLAC、MP4、MOV、WebM）。'));
                return;
            }
            releaseVoice();
            setVoiceError('');
            voiceState = {
                kind: 'new',
                file,
                media: null,
                previewUrl: URL.createObjectURL(file),
                label: file.name || 'voice',
                duration: null,
            };
            voiceStartInput.value = '0';
            voiceEndInput.value = '';
            voiceEndInput.placeholder = text('auto', '自动');
            paintVoice();
            sync();
        }
        voiceInput.onchange = () => { chooseVoiceFiles(voiceInput.files); voiceInput.value = ''; };
        voiceSection.ondragover = event => { event.preventDefault(); event.stopPropagation(); voiceSection.classList.add('fv-cast-voice-drag'); };
        voiceSection.ondragleave = event => { if (!voiceSection.contains(event.relatedTarget)) voiceSection.classList.remove('fv-cast-voice-drag'); };
        voiceSection.ondrop = event => {
            event.preventDefault(); event.stopPropagation();
            voiceSection.classList.remove('fv-cast-voice-drag');
            chooseVoiceFiles(event.dataTransfer?.files);
        };
        const onTrimInput = () => { setVoiceError(''); updateVoiceMeta(); };
        voiceStartInput.oninput = onTrimInput;
        voiceEndInput.oninput = onTrimInput;
        voicePlayer.onloadedmetadata = () => {
            if (closed || !voiceState || voiceState.kind !== 'new') return;
            const dur = voicePlayer.duration;
            if (!Number.isFinite(dur) || dur <= 0) return;
            voiceState.duration = dur;
            if (dur < VOICE_MIN_SEC - 0.05) {
                setVoiceError(text(`Voice sample is too short (${dur.toFixed(1)} s). Need at least 2 seconds.`, `声音参考太短（${dur.toFixed(1)} 秒），至少需要 2 秒。`));
            } else if (dur > VOICE_MAX_SEC && !voiceEndInput.value.trim()) {
                voiceEndInput.value = String(VOICE_MAX_SEC);
            } else {
                voiceEndInput.placeholder = formatSec(Math.min(dur, VOICE_MAX_SEC));
            }
            updateVoiceMeta();
        };
        voicePlayer.onplay = () => {
            if (!voiceState || voiceState.kind !== 'new') return;
            const parsed = parseVoiceTrim();
            if (!parsed.ok) return;
            const limitEnd = parsed.end ?? (Number.isFinite(voiceState.duration) ? Math.min(voiceState.duration, parsed.start + VOICE_MAX_SEC) : null);
            if (voicePlayer.currentTime < parsed.start || (limitEnd !== null && voicePlayer.currentTime >= limitEnd - 0.05)) {
                try { voicePlayer.currentTime = parsed.start; } catch {}
            }
        };
        voicePlayer.ontimeupdate = () => {
            if (!voiceState || voiceState.kind !== 'new' || voicePlayer.paused) return;
            const parsed = parseVoiceTrim();
            if (!parsed.ok) return;
            const limitEnd = parsed.end ?? (Number.isFinite(voiceState.duration) ? Math.min(voiceState.duration, parsed.start + VOICE_MAX_SEC) : null);
            if (limitEnd !== null && voicePlayer.currentTime >= limitEnd) {
                voicePlayer.pause();
            }
        };

        // A refresh notice is plain secondary text; only failures are shown as errors.
        const message = (content, notice = false) => {
            if (closed) return;
            status.textContent = content; status.hidden = !content; status.classList.toggle('fv-cast-notice', notice);
            issue.hidden = !content || notice;
        };
        const aiBusy = () => aiState.busy || !!generator?.isBusy();
        // What is still missing before Save works ('' when nothing is); the button says so on hover and when pressed.
        let missing = '';
        const missingNow = () => !name.value.trim() ? text('Enter a name first', '先填写名字')
            : aiBusy() ? text('Wait for the five pictures to finish', '等待五张图生成完成')
            : active === 'upload' ? (frontless ? slots.some(Boolean) : slots[0]) ? '' : frontless ? text('Add an image first', '先添加图片') : text('Add a front image first', '先添加正面图片')
            : aiState.done ? '' : text('Generate the images first', '先生成角色图片');
        function sync() {
            const busy = loading || saving;
            name.disabled = busy; remove.disabled = busy;
            uploadTab.disabled = aiTab.disabled = busy;
            voiceDrop.disabled = voiceReplaceBtn.disabled = voiceRemoveBtn.disabled = busy;
            voiceStartInput.disabled = voiceEndInput.disabled = busy;
            const before = missing;
            missing = busy ? '' : missingNow();
            save.disabled = busy;
            if (missing) { save.setAttribute('aria-disabled', 'true'); save.title = missing; }
            else { save.removeAttribute('aria-disabled'); save.removeAttribute('title'); }
            if (before && before !== missing && status.textContent === before) message('');
            for (let index = 0; index < slotUI.length; index++) {
                slotUI[index].choose.disabled = busy; slotUI[index].remove.disabled = busy;
            }
        }
        // A refused picture is named on its own tile; choosing another picture there, or saving again, clears it.
        // A tile too narrow for the words keeps only its red border, and the words go on the line under the pictures.
        let markedBelow = -1;
        function mark(index, content = '') {
            const {slot, problem} = slotUI[index];
            // Clear the line only while it still holds this tile's words, not a later message.
            if (markedBelow === index) { markedBelow = -1; if (status.textContent === problem.dataset.message) message(''); }
            problem.dataset.message = content;
            // One line per clause, so "这张图片" is never split across lines.
            problem.replaceChildren(...content.replace(/([，。]|\. )/g, '$1\n').split('\n').filter(Boolean).map(part => el('span', 'fv-cast-slot-line', part)));
            if (content) problem.append(issueButton(text, () => ({where: CAST_ISSUE, message: content})));
            problem.hidden = !content; slot.classList.toggle('fv-cast-bad', !!content);
            const width = slot.clientWidth;
            if (content && width > 0 && (width < 100 || problem.scrollWidth > problem.clientWidth || problem.offsetHeight > slot.clientHeight / 2)) {
                problem.hidden = true; markedBelow = index; message(content);
            }
        }
        function select(tab) {
            active = tab;
            uploadPane.hidden = tab !== 'upload'; aiPane.hidden = tab !== 'ai';
            for (const [key, node] of [['upload', uploadTab], ['ai', aiTab]]) {
                node.setAttribute('aria-selected', String(key === tab)); node.tabIndex = key === tab ? 0 : -1;
            }
            sync();
        }
        tabs.onkeydown = event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || aiTab.hidden || saving || loading) return;
            event.preventDefault();
            select(event.key === 'Home' ? 'upload' : event.key === 'End' ? 'ai' : active === 'upload' ? 'ai' : 'upload');
            (active === 'upload' ? uploadTab : aiTab).focus();
        };
        function release(index) {
            if (slots[index]?.preview) URL.revokeObjectURL(slots[index].preview);
            slots[index] = null;
        }
        function paint(index) {
            const {choose, remove} = slotUI[index], picture = slots[index];
            choose.replaceChildren(); let image = null;
            if (picture) {
                image = el('img'); image.alt = '';
                // The remove button waits for the picture, so a slot still loading never looks like a filled one.
                const shown = () => { if (slots[index] === picture) remove.hidden = false; };
                image.onload = image.onerror = shown;
                image.src = picture.preview || viewURL(typeof picture.media === 'string' ? picture.media : picture.media.file);
                choose.append(image);
            } else {
                choose.append(el('span', 'fv-cast-slot-plus', '+'));
                if (!index) choose.append(el('span', '', text('Front image', '正面图片')));
            }
            remove.hidden = true; if (image?.complete) remove.hidden = false; mark(index); sync();
        }
        function chooseFiles(index, files) {
            if (loading || saving || closed) return;
            for (const file of Array.from(files).slice(0, 6 - index)) {
                release(index);
                slots[index] = {file, label: index ? 'other' : 'front', preview: URL.createObjectURL(file)};
                paint(index++);
            }
            message('');
        }
        for (let index = 0; index < 6; index++) {
            const slot = el('div', 'fv-cast-slot' + (index ? '' : ' fv-cast-front'));
            const input = el('input'); input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
            const label = index ? text(`View ${index}`, `视角 ${index}`) : text('Front image', '正面图片');
            const choose = button('fv-cast-choose', '', () => input.click()); choose.setAttribute('aria-label', label);
            const remove = button('fv-cast-remove', '×', () => { release(index); paint(index); });
            remove.setAttribute('aria-label', text('Remove image', '移除图片'));
            input.onchange = () => { chooseFiles(index, input.files); input.value = ''; };
            slot.ondragover = event => { event.preventDefault(); event.stopPropagation(); };
            slot.ondrop = event => { event.preventDefault(); event.stopPropagation(); chooseFiles(index, event.dataTransfer.files); };
            const problem = el('div', 'fv-cast-slot-error'); problem.setAttribute('role', 'alert'); problem.hidden = true;
            // The remove button comes after the text so it stays above it on a narrow tile.
            slot.append(choose, problem, remove, input); slotUI.push({slot, choose, remove, problem});
            (index ? views : uploadPane).append(slot); paint(index);
        }
        uploadPane.append(views);
        function resetDelete() {
            clearTimeout(deleteTimer); deleteTimer = null; confirming = false;
            remove.textContent = text('Delete character', '删除角色'); remove.classList.remove('fv-cast-confirm');
        }
        async function load() {
            loading = true; sync();
            try {
                const card = await get(id);
                if (closed) return;
                revision = card.revision; name.value = card.name;
                for (let i = 0; i < 6; i++) release(i);
                // A card may have no front picture (the API does not require one): all its pictures stay, in order, and
                // saving does not ask for a front; the front slot is only reserved while there is a front to keep first.
                frontless = card.images.length > 0 && card.images[0].label !== 'front';
                card.images.slice(0, 6).forEach((picture, index) => { slots[index] = {...picture}; });
                slotUI.forEach((_, index) => paint(index));
                releaseVoice();
                setVoiceError('');
                hadInitialVoice = Boolean(card.voice?.clip?.file);
                if (hadInitialVoice) {
                    const start = Number(card.voice.start ?? 0);
                    const end = Number(card.voice.end ?? 0);
                    const srcName = (card.voice.media?.file || card.voice.clip?.file || 'voice.wav').split('/').pop();
                    voiceState = {
                        kind: 'existing',
                        sourceMedia: card.voice.media,
                        clipUrl: viewURL(card.voice.clip.file),
                        label: srcName,
                        origStart: start,
                        origEnd: end,
                    };
                    voiceStartInput.value = formatSec(start);
                    voiceEndInput.value = end > start ? formatSec(end) : '';
                    voiceEndInput.placeholder = text('auto', '自动');
                }
                paintVoice();
                generator?.cancel(); aiState = {busy: false, done: false}; select('upload'); resetDelete();
            } finally { loading = false; if (!closed) sync(); }
        }
        async function failure(error) {
            if (closed) return;
            if (error.status === 409 && id) {
                try {
                    await load();
                    message(text('Changed elsewhere. Showing the latest version.', '已在别处修改，已显示最新内容'), true);
                } catch (error) { message(error.message); }
            } else message(error.message);
        }
        const cleanVoiceSource = src => {
            if (typeof src === 'string') return src;
            if (src && typeof src === 'object') {
                if (typeof src.file === 'string') return src.file;
                const {url: _, ...rest} = src;
                return rest;
            }
            return src;
        };
        async function saveCard() {
            if (closed || save.disabled) return;
            if (missing) { message(missing, true); return; }
            setVoiceError('');
            const voiceTrimCheck = parseVoiceTrim();
            if (!voiceTrimCheck.ok) {
                setVoiceError(voiceTrimCheck.message);
                return;
            }
            saving = true; resetDelete(); message(''); slotUI.forEach((_, index) => mark(index)); sync();
            let pictures = [];
            try {
                pictures = active === 'upload' ? slots.filter(Boolean) : generator.getPictures().map((picture, index) => ({
                    ...(typeof picture.file === 'string' ? {media: picture.file} : {file: picture.file}),
                    label: picture.label || (index ? 'other' : 'front'),
                }));
                const frontNeeded = active === 'ai' || !frontless;
                if (!pictures.length || pictures.length > 6 || (frontNeeded && !pictures.some(picture => picture.label === 'front'))) {
                    message(text('Choose one front image and up to 5 more angles', '选一张正面图片，再加最多 5 张其他角度的图片'), true); return;
                }
                const images = [];
                for (const picture of pictures) {
                    if (closed) return;
                    // Cache uploads on the slot so retrying a refused save does not upload twice.
                    if (picture.file && !picture.media) picture.media = (await uploadOne(picture.file)).file;
                    images.push({media: picture.media, label: picture.label});
                }
                if (closed) return;
                const body = {name: name.value.trim(), images};
                if (voiceState?.kind === 'new') {
                    if (!voiceState.media) voiceState.media = (await uploadOne(voiceState.file)).file;
                    if (closed) return;
                    body.voice = {
                        media: voiceState.media,
                        start: voiceTrimCheck.start,
                        ...(voiceTrimCheck.end !== null ? {end: voiceTrimCheck.end} : {}),
                    };
                } else if (voiceState?.kind === 'existing' && voiceTrimCheck.changed) {
                    body.voice = {
                        media: cleanVoiceSource(voiceState.sourceMedia),
                        start: voiceTrimCheck.start,
                        ...(voiceTrimCheck.end !== null ? {end: voiceTrimCheck.end} : {}),
                    };
                } else if (!voiceState && hadInitialVoice && id) {
                    body.voice = null;
                }
                const resultCard = await value(await (id ? agentSend(api, 'PATCH', path(id), {revision, ...body})
                    : agentPost(api, '/freevideo/agent/cast', {kind: 'character', ...body})));
                close(); await saved();
                if (typeof onUpdated === 'function' && resultCard?.id) {
                    try {
                        const fresh = await get(resultCard.id);
                        if (!disposed) onUpdated(fresh);
                    } catch {}
                }
            } catch (error) {
                const at = /^\/images\/(\d+)\/media$/.exec(error.field || '');
                const index = at && active === 'upload' ? slots.indexOf(pictures[Number(at[1])]) : -1;
                if (index >= 0 && !closed) mark(index, error.message);
                else if (error.field === '/voice' && !closed) setVoiceError(error.message);
                else await failure(error);
            }
            finally { saving = false; if (!closed) sync(); }
        }
        async function deleteCard() {
            if (loading || saving || closed || revision === undefined) return;
            if (!confirming) {
                confirming = true; remove.textContent = text('Confirm delete', '确认删除'); remove.classList.add('fv-cast-confirm');
                deleteTimer = setTimeout(resetDelete, 3000); return;
            }
            saving = true; resetDelete(); message(''); sync();
            try {
                await value(await agentSend(api, 'DELETE', path(id), {}, {'If-Match': String(revision)}));
                try { onDeleted?.(id); } catch {}
                close(); await saved();
            } catch (error) { await failure(error); }
            finally { saving = false; if (!closed) sync(); }
        }
        function close() {
            if (closed) return;
            closed = true; clearTimeout(deleteTimer);
            generator?.cancel(); generator?.destroy();
            for (let index = 0; index < 6; index++) release(index);
            releaseVoice();
            if (dialog.open) dialog.close(); dialog.remove();
            if (current?.element === dialog) current = null;
            add.focus();
        }
        // A click anywhere else in the dialog takes the second step back.
        dialog.onpointerdown = event => { if (confirming && event.target !== remove) resetDelete(); };
        dialog.oncancel = event => { event.preventDefault(); close(); };
        dialog.onclose = close;
        current = {element: dialog, message, close};
        name.value = ''; paintVoice(); select('upload'); document.body.append(dialog); dialog.showModal(); name.focus();
        if (id) load().catch(error => message(error.message));
        mountGenerator({container: aiPane, api, text, viewURL, onState: state => {
            if (closed) return;
            aiState = state; sync();
        }}).then(instance => {
            if (closed) { instance?.cancel(); instance?.destroy(); return; }
            generator = instance; aiTab.hidden = tabs.hidden = !instance; sync();
        });
    }

    // The @ popup reports which characters the prompt currently mentions; they get an accent ring.
    const mentions = event => {
        mentioned = new Set(Array.isArray(event.detail) ? event.detail : []); render();
    };
    window.addEventListener('freevideo-cast-mentioned', mentions);
    window.addEventListener('focus', changed);
    window.addEventListener('freevideo-cast-changed', changed);
    render(); changed();
    return {element, list: () => rows, get, refresh, probe, available: () => available,
        syncActive() { if (!disposed) render(); },
        subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
        openNew: () => openDialog(), openEdit: id => openDialog(id),
        destroy() {
            if (disposed) return;
            disposed = true; request++; clearConfirm(); clearTimeout(statusTimer); current?.close(); subscribers.clear(); element.remove();
            if (isPanel) document.removeEventListener('pointerdown', onPanelPointerDown, true);
            window.removeEventListener('freevideo-cast-mentioned', mentions);
            window.removeEventListener('focus', changed);
            window.removeEventListener('freevideo-cast-changed', changed);
        }};
}
