import {editorIcon} from './editor_icons.js';
import {sourceKey} from './editor_store.js?v=20261210-v72';
import {issueButton} from './issue_button.js';
import {connectionLostText} from './browser_extension.js';
import {broadcastStorageSync, subscribeStorageSync} from './storage_sync_client.js';
import {showMediaInfo} from './media_info_dialog.js?v=20261118-v4';
import * as model from './editor_model.js?v=20261210-v72';
const LIBRARY_ISSUE = ['Editor media library', '剪辑器素材库'];
const SCOPE_STORAGE_KEY = 'freevideo_editor_library_scope';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const stamp = frames => { const seconds = Math.floor((frames || 0) / 24); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
const FORMATS = 'MP4, MOV, WebM, MKV, M4V, WAV, MP3, FLAC, OGG, M4A, AAC, Opus';
const normalizePath = value => typeof value === 'string'
    ? value.replace(/\\/g, '/').replace(/^\/+/, '').trim()
    : '';
const workIdFromPath = value => {
    const norm = normalizePath(value);
    if (norm.startsWith('FreeVideo/') && norm.endsWith('/video.mp4')) {
        return norm.slice('FreeVideo/'.length, -'/video.mp4'.length) || null;
    }
    return null;
};

export function collectProjectMedia(record, sourcesMap = null) {
    const keys = new Set();
    const paths = new Set();
    const workKeys = new Set();
    const importKeys = new Set();
    const addEntry = (key, rawPath = null) => {
        if (typeof key === 'string' && key) {
            keys.add(key);
            if (key.startsWith('work:')) {
                workKeys.add(key);
                const id = key.slice(5);
                if (id) paths.add(`FreeVideo/${id}/video.mp4`);
            } else if (key.startsWith('import:')) {
                importKeys.add(key);
            } else if (key.startsWith('generated:')) {
                const p = normalizePath(key.slice(10));
                if (p) {
                    paths.add(p);
                    const wid = workIdFromPath(p);
                    if (wid) { keys.add(`work:${wid}`); workKeys.add(`work:${wid}`); }
                }
            }
        }
        const norm = normalizePath(rawPath);
        if (norm) {
            paths.add(norm);
            const wid = workIdFromPath(norm);
            if (wid) { keys.add(`work:${wid}`); workKeys.add(`work:${wid}`); }
        }
    };
    const addSource = src => {
        if (!src || typeof src !== 'object') return;
        const key = sourceKey(src);
        const meta = key && sourcesMap?.get ? sourcesMap.get(key) : null;
        addEntry(key, meta?.path || (src.kind === 'generated' ? src.id : null));
    };
    if (record && typeof record === 'object') {
        const trackClips = (record.tracks || []).flatMap(track => track?.clips || []);
        const replClips = (record.replacements || []).flatMap(r => [...(r?.originals || []), ...(r?.clips || [])].flatMap(t => t?.clips || []));
        for (const clip of [...trackClips, ...replClips]) {
            if (!clip || typeof clip !== 'object') continue;
            addSource(clip.source);
            for (const ver of (clip.versions || [])) addSource(ver);
        }
        const saved = record.settings?.project_media;
        if (Array.isArray(saved)) {
            for (const entry of saved) {
                if (typeof entry !== 'string' || !entry.trim()) continue;
                const trimmed = entry.trim();
                if (/^(?:work|import|generated):/.test(trimmed)) addEntry(trimmed);
                else addEntry(null, trimmed);
            }
        }
    }
    return {keys, paths, workKeys, importKeys};
}

export function isProjectMediaItem(row, kind, projectMedia, sourcesMap = null) {
    if (!row || !projectMedia) return false;
    if (kind === 'import' && row.sending) return true;
    const key = `${kind}:${row.id}`;
    if (projectMedia.keys.has(key)) return true;
    const cachedPath = sourcesMap?.get ? sourcesMap.get(key)?.path : null;
    const videoPath = normalizePath(row.video || cachedPath || (kind === 'work' ? `FreeVideo/${row.id}/video.mp4` : ''));
    return Boolean(videoPath && projectMedia.paths.has(videoPath));
}

function loadSavedScope() {
    try {
        return globalThis.localStorage?.getItem(SCOPE_STORAGE_KEY) === 'project' ? 'project' : 'all';
    } catch { return 'all'; }
}

function saveScope(value) {
    try { globalThis.localStorage?.setItem(SCOPE_STORAGE_KEY, value); } catch {}
}

export function createEditorLibrary(host, {store, t, actions, state}) {
    const tabs = el('div', 'fv-ed-tabs fv-pass-mode'); tabs.setAttribute('role', 'tablist');
    const works = el('button', null, t('Creations', '作品')), imports = el('button', null, t('Imported', '已导入'));
    for (const tab of [works, imports]) { tab.type = 'button'; tab.setAttribute('role', 'tab'); tabs.append(tab); }
    const scopeTabs = el('div', 'fv-ed-scope fv-pass-mode'); scopeTabs.setAttribute('role', 'tablist');
    scopeTabs.setAttribute('aria-label', t('Media scope', '素材范围'));
    const scopeAll = el('button', null, t('All', '全部'));
    const scopeProject = el('button', null);
    const scopeProjectLabel = el('span', null, t('This project', '当前项目'));
    const scopeProjectCount = el('span', 'fv-ed-scope-count');
    scopeProjectCount.hidden = true;
    scopeProject.append(scopeProjectLabel, scopeProjectCount);
    for (const btn of [scopeAll, scopeProject]) { btn.type = 'button'; btn.setAttribute('role', 'tab'); scopeTabs.append(btn); }
    const search = el('input', 'fv-ed-search'); search.type = 'search'; search.placeholder = t('Search', '搜索'); search.setAttribute('aria-label', search.placeholder); search.value = '';
    const searchTools = el('div', 'fv-ed-library-tools'), importButton = el('button', 'fv-ed-library-import', t('Import', '导入'));
    importButton.type = 'button'; searchTools.append(search, importButton);
    const grid = el('div', 'fv-ed-library-grid'); grid.setAttribute('role', 'tabpanel');
    const message = el('p', 'fv-ed-library-message'); message.setAttribute('role', 'status');
    const file = el('input'); file.type = 'file'; file.multiple = true; file.hidden = true;
    file.accept = '.mp4,.mov,.webm,.mkv,.m4v,.wav,.mp3,.flac,.ogg,.m4a,.aac,.opus';
    importButton.onclick = () => file.click();
    const header = el('div', 'fv-ed-library-header');
    header.append(tabs, scopeTabs, searchTools);
    const scrollBody = el('div', 'fv-ed-library-scroll');
    scrollBody.append(grid, message);
    host.append(header, scrollBody, file);
    let tab = 'work', scope = loadSavedScope(), rows = [], imported = [], next = null, disposed = false, loading = false;
    let lastProjectSig = '';
    let listRead = Promise.resolve(), refreshTask = null, retryTimer = null, finishRetry = null, refreshAgain = false;
    const expectedOutputs = new Set();
    const uploading = new Map(), recentImports = new Map(), pendingAdds = new Map();
    const preparing = () => t('Preparing this clip. It goes on the timeline when ready.', 'Подготовка клипа. Он появится на таймлайне после обработки.');
    const cannotOpen = () => t('This file cannot be opened. Supported formats: ', 'Этот файл не удалось открыть. Поддерживаемые форматы: ') + FORMATS;
    // Why an import did not work, and where to report it: only a file that could not be read lists the formats and asks for a report.
    const importFailure = (reason, status) => status === 413 ? [t('This file is over 8 GiB. Trim or compress it, then try again.', 'Файл превышает 8 ГБ. Обрежьте или сожмите его и попробуйте снова.')]
        : reason === 'disk_full' ? [t('The disk is full. Free some space, then import again.', 'Диск заполнен. Освободите место и попробуйте снова.')]
        : status === 403 ? [t('Access denied (cross-origin error).', 'Доступ отклонен (ошибка источника запроса / CORS).')]
        : reason === 'import_failed' ? [connectionLostText(t)] : [cannotOpen(), LIBRARY_ISSUE];
    function metadata(row, kind) {
        const g = row.geometry || row, cached = store.sources.get(`${kind}:${row.id}`);
        return {frames: cached?.frames || Math.round(g.frames || (g.seconds || 0) * (g.fps || 24)), hasVideo: cached?.has_video ?? (kind === 'work' || row.kind === 'video'),
            hasAudio: cached?.has_audio ?? (kind === 'work' ? row.has_audio !== false : row.has_audio === true || row.kind === 'audio')};
    }
    // The "＋" puts a video after the last picture and a sound at the play position;
    // a double click leaves the place to the page, which appends.
    async function add(row, kind, plus = false, {queued = false, project = actions.projectToken?.()} = {}) {
        const source = {kind, id: row.id}, key = sourceKey(source), playhead = state?.playhead;
        await store.getSources([key]);
        if (disposed || project != null && project !== actions.projectToken?.()) return;
        const value = store.sources.get(key), fallback = metadata(row, kind), hasVideo = value?.has_video ?? fallback.hasVideo;
        const pictures = state?.record.tracks.find(track => track.id === 'v1')?.clips || [];
        const at = !plus || !state ? undefined : hasVideo ? Math.max(0, ...pictures.map(clip => clip.start + clip.frames)) : playhead;
        const result = await actions.insertSource({source, at, frames: value?.frames || fallback.frames,
            hasVideo, hasAudio: value?.has_audio ?? fallback.hasAudio});
        if (queued && !disposed && result?.ok !== false) actions.notify?.(t('Added to the timeline.', '已放到时间线上。'));
    }
    function requestAdd(row, kind, plus = false) {
        if (disposed) return;
        if (kind === 'work' || row.state === 'ready') return add(row, kind, plus).catch(actions.error);
        if (row.state === 'failed') { actions.notify?.(...importFailure(row.reason)); return; }
        const key = `${kind}:${row.id}`;
        if (!pendingAdds.has(key)) pendingAdds.set(key, {plus, project: actions.projectToken?.()});
        actions.notify?.(preparing());
    }
    function startPending(items) {
        for (const row of items) {
            const key = `import:${row.id}`, pending = pendingAdds.get(key);
            if (!pending) continue;
            if (pending.project != null && pending.project !== actions.projectToken?.()) { pendingAdds.delete(key); continue; }
            if (row.state === 'ready') {
                pendingAdds.delete(key);
                add(row, 'import', pending.plus, {...pending, queued: true}).catch(actions.error);
            } else if (row.state === 'failed') { pendingAdds.delete(key); actions.notify?.(...importFailure(row.reason)); }
        }
    }
    function card(row, kind) {
        const container = el('div', 'fv-ed-source-card');
        const button = el('button', 'fv-ed-source'); button.type = 'button'; button.dataset.key = `${kind}:${row.id}`;
        const videoPath = normalizePath(row.video || store.sources.get(`${kind}:${row.id}`)?.path || (kind === 'work' ? `FreeVideo/${row.id}/video.mp4` : ''));
        if (videoPath) button.dataset.video = videoPath;
        const ready = kind === 'work' || row.state === 'ready';
        const label = row.name || row.text || new Date(row.created_at).toLocaleDateString();
        button.setAttribute('aria-label', label); button.draggable = ready; button.disabled = false;
        const picture = el('div', 'fv-ed-source-picture');
        const url = kind === 'work' ? (store.sources.get(`work:${row.id}`)?.thumbnail
            || '/freevideo/library/thumbnail?' + new URLSearchParams({id: row.id})) : row.thumbnail;
        if (url) { const image = el('img'); image.src = actions.mediaURL(url); image.alt = ''; image.loading = 'lazy'; image.onerror = () => { image.hidden = true; }; picture.append(image); }
        else if (row.kind === 'audio') picture.append(el('span', 'fv-ed-audio-icon', '♫'));
        if (ready) picture.append(el('span', 'fv-ed-source-time', stamp(metadata(row, kind).frames)));
        if (kind === 'work' && row.preview) picture.append(el('span', 'fv-ed-source-preview-badge', t('Preview', '预览')));
        else if (row.state === 'failed') {
            picture.append(el('span', 'fv-ed-source-preparing', row.reason === 'disk_full' ? t('Disk full', '磁盘已满') : t('Cannot open', '打不开')));
        } else {
            // Sending, then waiting behind another import, then being made; only the first and the last have a percentage.
            const percent = Number.isFinite(row.fraction) ? ` ${Math.round(Math.max(0, Math.min(1, row.fraction)) * 100)}%` : '';
            picture.append(el('span', 'fv-ed-source-preparing', row.sending ? t('Uploading', '上传中') + percent
                : row.started ? t('Processing', '处理中') + percent : t('Queued', '排队中')));
        }
        button.append(picture);
        const used = el('span', 'fv-ed-source-used'); used.append(editorIcon('check')); used.setAttribute('aria-label', t('Used', '已用')); used.hidden = true; picture.append(used);
        button.ondblclick = () => requestAdd(row, kind);
        button.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); requestAdd(row, kind); } };
        button.ondragstart = event => {
            if (!ready) { event.preventDefault(); return; }
            const value = metadata(row, kind), key = `${kind}:${row.id}`;
            event.dataTransfer.effectAllowed = 'copy';
            event.dataTransfer.setData('application/x-freevideo-source', JSON.stringify({key, ...value}));
            store.getSources([key]).catch(actions.error);
        };
        // Single click previews the source; double click also inserts it.
        button.onclick = () => { if (ready) Promise.resolve().then(() => actions.previewSource?.({kind, id: row.id})).catch(actions.error); else requestAdd(row, kind); };
        const plus = el('button', 'fv-ed-source-add', '＋'); plus.type = 'button'; plus.disabled = button.disabled; plus.title = button.title;
        plus.setAttribute('aria-label', `${t('Add to the tracks', '加到轨道上')}: ${label}`);
        const insert = event => { event.preventDefault(); event.stopPropagation(); if (!(event.detail > 1)) requestAdd(row, kind, true); };
        plus.onclick = insert;
        plus.ondblclick = event => { event.preventDefault(); event.stopPropagation(); };
        plus.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') insert(event); };
        container.append(button, plus);
        if (kind === 'work') {
            const infoBtn = el('button', 'fv-ed-source-info');
            infoBtn.type = 'button';
            infoBtn.title = t('Generation details (prompt, LoRAs, parameters)', 'Информация о генерации (промпт, LoRA, параметры)');
            infoBtn.setAttribute('aria-label', infoBtn.title);
            infoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
            infoBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                showMediaInfo({ id: row.id, row, t, actions, parent: host.closest('.fv-editor') || document.body });
            };
            container.append(infoBtn);

            const del = el('button', 'fv-ed-source-delete');
            del.type = 'button';
            del.title = t('Delete', 'Удалить');
            del.setAttribute('aria-label', `${t('Delete', 'Удалить')}: ${label}`);
            del.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 6v5M9 6v5"/></svg>';
            del.onclick = async event => {
                event.preventDefault();
                event.stopPropagation();
                const {keys: usedKeys, paths: usedPaths} = collectUsedSources();
                const isUsedOnTimeline = usedKeys.has(`work:${row.id}`) || Boolean(videoPath && usedPaths.has(videoPath));
                const confirmMsg = isUsedOnTimeline
                    ? t('This video is currently used on your timeline. Delete from media library?', 'Это видео сейчас используется на дорожке. Все равно удалить из медиа?')
                    : t('Delete this creation?', 'Удалить это видео?');
                if (!confirm(confirmMsg)) return;
                try {
                    let resp = await fetch('/freevideo/library/delete', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({id: row.id, force: true})
                    });
                    let res = await resp.json().catch(() => ({}));
                    if (!resp.ok && res.reason === 'editor-in-use') {
                        const edits = (res.kept || []).join(', ');
                        const msg = edits
                            ? t(`This video is used in saved project (${edits}). Delete anyway?`,
                                `Это видео упоминается в проекте (${edits}). Все равно удалить?`)
                            : t('This video is used in a saved project. Delete anyway?',
                                'Это видео используется в проекте. Все равно удалить?');
                        if (confirm(msg)) {
                            resp = await fetch('/freevideo/library/delete', {
                                method: 'POST',
                                headers: {'Content-Type': 'application/json'},
                                body: JSON.stringify({id: row.id, force: true})
                            });
                            res = await resp.json().catch(() => ({}));
                        } else {
                            return;
                        }
                    }
                    if (!resp.ok || !res.deleted) {
                        const reasonMsg = res.reason === 'foreign-files'
                            ? t('Files in folder are locked or not owned by FreeVideo.', 'Файлы в папке заблокированы системой.')
                            : (res.reason || 'Failed');
                        throw new Error(reasonMsg);
                    }
                    broadcastStorageSync({action: 'deleted', video: row.video, id: row.id});
                    rows = rows.filter(r => r.id !== row.id && r.video !== row.video);
                    container.remove();
                    store.sources.delete(`work:${row.id}`);
                    window.dispatchEvent(new CustomEvent('freevideo-library-deleted', {detail: {video: row.video, id: row.id}}));
                } catch (err) {
                    actions.notify?.(t('Could not delete: ', 'Не удалось удалить: ') + (err.message || err));
                }
            };
            container.append(del);
        }
        if (kind !== 'work' && row.state === 'failed' && row.reason !== 'disk_full') container.append(issueButton(t, () => ({where: LIBRARY_ISSUE, message: t('Cannot open', '打不开')})));
        return container;
    }
    function collectUsedSources() {
        const keys = new Set();
        const paths = new Set();
        for (const track of (state?.record?.tracks || [])) {
            for (const clip of (track.clips || [])) {
                const src = clip?.source;
                if (!src) continue;
                const key = sourceKey(src);
                if (key) keys.add(key);
                const meta = key ? store.sources.get(key) : null;
                const candidates = [
                    meta?.path,
                    src.kind === 'generated' ? src.id : null,
                    src.kind === 'work' ? `FreeVideo/${src.id}/video.mp4` : null,
                ];
                for (const rawPath of candidates) {
                    const norm = normalizePath(rawPath);
                    if (!norm) continue;
                    paths.add(norm);
                    const workId = workIdFromPath(norm);
                    if (workId) keys.add(`work:${workId}`);
                }
            }
        }
        return {keys, paths};
    }
    function updateScopeCounts(projectMedia = collectProjectMedia(state?.record, store.sources)) {
        const count = tab === 'work'
            ? rows.filter(row => row.video && isProjectMediaItem(row, 'work', projectMedia, store.sources)).length
            : [...imported, ...uploading.values()].filter(row => isProjectMediaItem(row, 'import', projectMedia, store.sources)).length;
        const totalExpected = tab === 'work' ? Math.max(count, projectMedia.workKeys.size) : Math.max(count, projectMedia.importKeys.size);
        scopeProjectCount.textContent = String(totalExpected);
        scopeProjectCount.hidden = totalExpected === 0;
    }
    function updateUsed() {
        const {keys, paths} = collectUsedSources();
        for (const button of grid.querySelectorAll('.fv-ed-source')) {
            const isUsed = keys.has(button.dataset.key)
                || Boolean(button.dataset.video && paths.has(button.dataset.video));
            button.querySelector('.fv-ed-source-used').hidden = !isUsed;
        }
        updateScopeCounts();
    }
    function render({resetScroll = false} = {}) {
        if (disposed) return;
        const scroll = resetScroll ? 0 : (scrollBody.scrollTop || 0), top = scrollBody.getBoundingClientRect().top;
        const anchor = scroll > 0 ? [...grid.querySelectorAll('.fv-ed-source')].find(node => node.getBoundingClientRect().bottom > top) : null;
        const anchorTop = anchor?.getBoundingClientRect().top;
        works.setAttribute('aria-selected', String(tab === 'work')); imports.setAttribute('aria-selected', String(tab === 'import'));
        works.setAttribute('aria-pressed', String(tab === 'work')); imports.setAttribute('aria-pressed', String(tab === 'import'));
        works.classList.toggle('fv-active', tab === 'work'); imports.classList.toggle('fv-active', tab === 'import');
        scopeAll.setAttribute('aria-selected', String(scope === 'all')); scopeProject.setAttribute('aria-selected', String(scope === 'project'));
        scopeAll.setAttribute('aria-pressed', String(scope === 'all')); scopeProject.setAttribute('aria-pressed', String(scope === 'project'));
        scopeAll.classList.toggle('fv-active', scope === 'all'); scopeProject.classList.toggle('fv-active', scope === 'project');
        const projectMedia = collectProjectMedia(state?.record, store.sources);
        lastProjectSig = `${state?.record?.id || ''}|${[...projectMedia.keys].sort().join(',')}`;
        grid.replaceChildren();
        if (tab === 'import') {
            const add = el('button', 'fv-ed-import', t('Import', '导入')); add.type = 'button'; add.onclick = () => file.click(); grid.append(add);
        }
        const term = (search.value || '').trim().toLocaleLowerCase();
        const baseItems = tab === 'work'
            ? rows.filter(row => row.video && (!term || [row.name, row.text, row.created_at, row.id].some(value => String(value || '').toLocaleLowerCase().includes(term))))
            : [...imported, ...uploading.values()].filter(row => !term || [row.name, row.id].some(value => String(value || '').toLocaleLowerCase().includes(term)));
        const shown = scope === 'project'
            ? baseItems.filter(row => isProjectMediaItem(row, tab, projectMedia, store.sources))
            : baseItems;
        for (const row of shown) grid.append(card(row, tab));
        updateUsed();
        message.replaceChildren();
        const failed = shown.findLast(row => row.state === 'failed');
        if (failed) {
            const [text, where] = importFailure(failed.reason); message.textContent = text;
            if (where) message.append(issueButton(t, () => ({where, message: text})));
        } else if (scope === 'project' && !shown.length && !loading) {
            const emptyText = term
                ? t('No matching media in this project.', '当前项目中没有匹配的素材。')
                : tab === 'work'
                    ? t('No creations in this project yet.', '当前项目还没有生成的作品。')
                    : t('No imported media in this project yet.', '当前项目还没有导入的素材。');
            const showAllBtn = el('button', 'fv-ed-library-show-all', t('Show all', '显示全部'));
            showAllBtn.type = 'button';
            showAllBtn.onclick = () => chooseScope('all');
            message.append(el('span', null, emptyText), showAllBtn);
        }
        if (resetScroll) {
            scrollBody.scrollTop = 0;
        } else if (scroll > 0) {
            const replacement = anchor && [...grid.querySelectorAll('.fv-ed-source')].find(node => node.dataset.key === anchor.dataset.key);
            scrollBody.scrollTop = replacement ? scroll + replacement.getBoundingClientRect().top - anchorTop : scroll;
        }
    }
    function load(append = false, merge = false) {
        const read = listRead.then(async () => {
            if (disposed || (append && !next)) return null;
            loading = true; let succeeded = false;
            try {
                const value = await store.works(append ? next : null); if (disposed) return null;
                const items = value.items || [], ids = new Set(items.map(row => row.id));
                if (merge && rows.length) {
                    // The returned prefix is authoritative, including removals after a
                    // joined result hides its inputs. Keep already loaded older pages.
                    const covered = value.next ? rows.reduce((end, row, i) => ids.has(row.id) ? i + 1 : end, 0) : rows.length;
                    rows = [...items, ...rows.slice(covered).filter(row => !ids.has(row.id))];
                    if (!value.next) next = null;
                } else {
                    rows = append ? [...rows, ...items.filter(row => !rows.some(old => old.id === row.id))] : items;
                    next = value.next;
                }
                succeeded = true; render();
                store.getSources(items.filter(row => row.video).map(row => `work:${row.id}`)).then(render).catch(value => { if (!disposed) actions.error(value); });
                return value;
            } catch (error) { if (!disposed) actions.error(error); return null; }
            finally { loading = false; if (succeeded) scheduleMore(); }
        });
        listRead = read; return read;
    }
    function refresh({outputs = []} = {}) {
        if (disposed) return Promise.resolve();
        outputs.forEach(output => expectedOutputs.add(output)); refreshAgain = true;
        if (refreshTask) return refreshTask;
        refreshTask = (async () => {
            while (refreshAgain && !disposed) {
                refreshAgain = false;
                const expected = [...expectedOutputs]; expectedOutputs.clear();
                for (let attempt = 0; attempt < 4 && !disposed; attempt++) {
                    const value = await load(false, true);
                    if (value && expected.every(output => value.items?.some(row => row.video === output))) break;
                    if (attempt === 3) break;
                    await new Promise(resolve => {
                        finishRetry = resolve;
                        retryTimer = setTimeout(() => { retryTimer = null; finishRetry = null; resolve(); }, [250, 750, 1500][attempt]);
                    });
                }
            }
        })().finally(() => { refreshTask = null; });
        return refreshTask;
    }
    function choose(value) { tab = value; render({resetScroll: true}); scheduleMore(); }
    function chooseScope(value) {
        scope = value === 'project' ? 'project' : 'all';
        saveScope(scope);
        render({resetScroll: true});
        scheduleMore();
    }
    works.onclick = () => choose('work'); imports.onclick = () => choose('import');
    scopeAll.onclick = () => chooseScope('all'); scopeProject.onclick = () => chooseScope('project');
    tabs.onkeydown = event => { if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); choose(tab === 'work' ? 'import' : 'work'); (tab === 'work' ? works : imports).focus(); } };
    scopeTabs.onkeydown = event => { if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); chooseScope(scope === 'all' ? 'project' : 'all'); (scope === 'all' ? scopeAll : scopeProject).focus(); } };
    search.oninput = () => { render(); scheduleMore(); };
    let moreFrame = null, pagePending = false;
    function hasUnloadedProjectWorks() {
        if (scope !== 'project' || tab !== 'work') return false;
        const projectMedia = collectProjectMedia(state?.record, store.sources);
        if (!projectMedia.workKeys.size) return false;
        const loaded = new Set(rows.map(r => `work:${r.id}`));
        for (const key of projectMedia.workKeys) {
            if (!loaded.has(key)) return true;
        }
        return false;
    }
    function scheduleMore() {
        if (disposed || !next || tab !== 'work' || moreFrame != null) return;
        moreFrame = requestAnimationFrame(() => { moreFrame = null; loadMore(); });
    }
    function loadMore() {
        if (disposed || tab !== 'work' || loading || pagePending || !next) return;
        if (!search.value && !hasUnloadedProjectWorks() && !(scrollBody.clientHeight > 0 && scrollBody.scrollTop + scrollBody.clientHeight >= scrollBody.scrollHeight - 2)) return;
        pagePending = true;
        load(true).finally(() => { pagePending = false; });
    }
    scrollBody.addEventListener('scroll', scheduleMore, {passive: true});
    const resize = new ResizeObserver(scheduleMore); resize.observe(scrollBody);
    // Files dropped on the tracks go to the drop point once ready, in drop order.
    const placing = [];
    let placed = Promise.resolve();
    function placeReady(items) {
        while (placing.length && !disposed) {
            const head = placing[0], row = items.find(item => item.id === head.id);
            if (row?.state === 'preparing' || (!row && recentImports.has(head.id))) return;
            placing.shift();
            if (row?.state !== 'ready') continue;
            const value = metadata(row, 'import'), at = head.place.at;
            if (value.hasVideo) head.place.at += value.frames;
            const insert = {source: {kind: 'import', id: row.id}, at, frames: value.frames, hasVideo: value.hasVideo, hasAudio: value.hasAudio};
            placed = placed.then(() => disposed ? null : actions.insertSource(insert, {loadMetadata: true})).catch(actions.error);
        }
    }
    async function importFiles(files, {at} = {}) {
        choose('import');
        const place = Number.isSafeInteger(at) && at >= 0 ? {at} : null;
        for (const value of files) {
            if (disposed) break;
            const id = 'upload-' + Math.random(), row = {id, name: value.name, kind: value.type.startsWith('audio') ? 'audio' : 'video', state: 'preparing', fraction: 0, sending: true};
            uploading.set(id, row); render();
            try {
                const item = await store.upload(value, fraction => { row.fraction = fraction; render(); });
                if (item && !disposed) {
                    const pending = pendingAdds.get(`import:${id}`);
                    pendingAdds.delete(`import:${id}`);
                    if (pending) pendingAdds.set(`import:${item.id}`, pending);
                    recentImports.set(item.id, item);
                    imported = [item, ...imported.filter(existing => existing.id !== item.id)];
                    actions.rememberProjectMedia?.([`import:${item.id}`]);
                    if (place) { placing.push({id: item.id, place}); placeReady(imported); }
                    else startPending([item]);
                }
            } catch (error) { actions.notify(...importFailure(error?.message === 'import_failed' ? 'import_failed' : error?.reason, error?.status)); }
            finally { pendingAdds.delete(`import:${id}`); uploading.delete(id); render(); }
        }
    }
    file.onchange = () => { importFiles([...file.files]); file.value = ''; };
    const stop = store.watchImports(items => {
        for (const item of items) recentImports.delete(item.id);
        // A list request started before an upload may finish after it.
        imported = [...recentImports.values(), ...items]; render();
        placeReady(imported); startPending(imported);
    });
    const syncProjectScope = () => {
        if (disposed) return;
        const projectMedia = collectProjectMedia(state?.record, store.sources);
        const sig = `${state?.record?.id || ''}|${[...projectMedia.keys].sort().join(',')}`;
        if (scope === 'project' && sig !== lastProjectSig) {
            render();
            scheduleMore();
        } else {
            updateUsed();
        }
    };
    const stopUsed = state?.subscribe(event => { if (event.type === 'record') syncProjectScope(); });
    const stopSources = store.subscribeSources?.(() => { if (!disposed) syncProjectScope(); });
    const onLibraryDeleted = event => {
        const video = event.detail?.video, id = event.detail?.id;
        if ((!video && !id) || disposed) return;
        rows = rows.filter(r => (video ? r.video !== video : true) && (id ? r.id !== id : true));
        render();
    };
    window.addEventListener('freevideo-library-deleted', onLibraryDeleted);
    const stopSync = subscribeStorageSync(data => {
        if (disposed) return;
        if (data?.action === 'deleted') {
            const video = data.video, id = data.id;
            rows = rows.filter(r => (video ? r.video !== video : true) && (id ? r.id !== id : true));
            render();
        } else if (data?.action === 'created') {
            load();
        }
    });
    render(); load();
    return {element: host, importFiles, refresh, openTab: tabName => choose(tabName === 'import' ? 'import' : 'work'), dispose() { disposed = true; pendingAdds.clear(); scrollBody.removeEventListener('scroll', scheduleMore); resize.disconnect(); cancelAnimationFrame(moreFrame); stop(); stopSync(); stopUsed?.(); stopSources?.(); window.removeEventListener('freevideo-library-deleted', onLibraryDeleted); clearTimeout(retryTimer); finishRetry?.(); }};
}
