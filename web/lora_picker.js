// Collapsible folder-grouped LoRA browser and floating picker.
// Supports arbitrary nesting inside ComfyUI's models/loras folder, empty folders,
// persistent expand/collapse per folder, instant search, and top-layer <dialog> anchoring.

const OPEN_FOLDERS_KEY = 'freevideo_lora_open_folders';
const ROOT_FOLDER_KEY = '__root__';

const el = (tag, cls = null, text = null) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
};

const svg = (paths, size = 14) => {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', String(size));
    icon.setAttribute('height', String(size));
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = paths;
    return icon;
};

const ICON_CHEVRON = '<polyline points="9 18 15 12 9 6"/>';
const ICON_FOLDER = '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>';
const ICON_SEARCH = '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>';
const ICON_REFRESH = '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>';
const ICON_EXPAND = '<polyline points="7 8 12 3 17 8"/><polyline points="7 16 12 21 17 16"/>';
const ICON_COLLAPSE = '<polyline points="7 4 12 9 17 4"/><polyline points="7 20 12 15 17 20"/>';

const compareText = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

export function normalizeLoraName(name) {
    return String(name ?? '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

export function splitLoraPath(name) {
    const raw = String(name ?? '');
    if (!raw || raw === 'None') {
        return { raw, norm: raw, folder: '', segments: [], base: raw, display: raw };
    }
    const norm = normalizeLoraName(raw);
    const parts = norm.split('/').filter(Boolean);
    const base = parts.length ? parts[parts.length - 1] : raw;
    const segments = parts.slice(0, -1);
    const folder = segments.join('/');
    const display = base.replace(/\.safetensors$/i, '');
    return { raw, norm, folder, segments, base, display };
}

export function ancestorFolderPaths(name) {
    const { segments } = splitLoraPath(name);
    const out = [];
    for (let i = 1; i <= segments.length; i++) out.push(segments.slice(0, i).join('/'));
    return out;
}

export function resolveMovedLoraName(name, files = []) {
    if (typeof name !== 'string' || !name || !Array.isArray(files) || !files.length) return null;
    if (files.includes(name)) return name;
    const normReq = normalizeLoraName(name);
    const byNorm = files.find(f => typeof f === 'string' && normalizeLoraName(f) === normReq);
    if (byNorm) return byNorm;
    const baseReq = splitLoraPath(name).base.toLowerCase();
    if (!baseReq) return null;
    const matches = files.filter(f => typeof f === 'string' && splitLoraPath(f).base.toLowerCase() === baseReq);
    return matches.length === 1 ? matches[0] : null;
}

export function buildLoraTree(files = [], folders = [], { query = '' } = {}) {
    const q = String(query ?? '').trim().toLowerCase();
    const root = { name: '', path: '', folders: new Map(), files: [], totalFiles: 0 };

    const ensureFolder = segments => {
        let cur = root;
        const acc = [];
        for (const seg of segments) {
            if (!seg || seg === '.' || seg === '..') continue;
            acc.push(seg);
            const path = acc.join('/');
            let child = cur.folders.get(seg);
            if (!child) {
                child = { name: seg, path, folders: new Map(), files: [], totalFiles: 0 };
                cur.folders.set(seg, child);
            }
            cur = child;
        }
        return cur;
    };

    for (const folder of Array.isArray(folders) ? folders : []) {
        if (typeof folder !== 'string') continue;
        const norm = normalizeLoraName(folder);
        if (!norm) continue;
        ensureFolder(norm.split('/').filter(Boolean));
    }

    const seen = new Set();
    for (const raw of Array.isArray(files) ? files : []) {
        if (typeof raw !== 'string' || !raw || raw === 'None' || seen.has(raw)) continue;
        seen.add(raw);
        const info = splitLoraPath(raw);
        const parent = ensureFolder(info.segments);
        parent.files.push({
            name: raw,
            norm: info.norm,
            folder: info.folder,
            base: info.base,
            display: info.display,
        });
    }

    const finalize = (node, ancestorMatched) => {
        const folderMatched = ancestorMatched || (q && node.path && node.name.toLowerCase().includes(q));
        const childFolders = [];
        for (const child of node.folders.values()) {
            const built = finalize(child, folderMatched);
            if (built) childFolders.push(built);
        }
        childFolders.sort((a, b) => compareText(a.name, b.name));

        let filesOut = node.files;
        if (q && !folderMatched) {
            filesOut = node.files.filter(item =>
                item.norm.toLowerCase().includes(q) || item.display.toLowerCase().includes(q));
        }
        filesOut = [...filesOut].sort((a, b) => compareText(a.base, b.base));

        const totalFiles = filesOut.length + childFolders.reduce((sum, child) => sum + child.totalFiles, 0);
        if (q && node.path && totalFiles === 0 && !folderMatched) return null;

        return {
            name: node.name,
            path: node.path,
            folders: childFolders,
            files: filesOut,
            totalFiles,
        };
    };

    return finalize(root, false);
}

export function collectFolderPaths(node, out = []) {
    if (!node) return out;
    if (node.path) out.push(node.path);
    for (const child of node.folders || []) collectFolderPaths(child, out);
    return out;
}

export function countActiveInNode(node, activeNormSet) {
    if (!node || !activeNormSet?.size) return 0;
    let count = 0;
    for (const file of node.files || []) {
        if (activeNormSet.has(file.norm)) count++;
    }
    for (const child of node.folders || []) {
        count += countActiveInNode(child, activeNormSet);
    }
    return count;
}

function loadOpenFolders() {
    try {
        const raw = globalThis.localStorage?.getItem(OPEN_FOLDERS_KEY);
        const parsed = JSON.parse(raw || '[]');
        return new Set(Array.isArray(parsed) ? parsed.filter(v => typeof v === 'string') : []);
    } catch {
        return new Set();
    }
}

function saveOpenFolders(set) {
    try {
        globalThis.localStorage?.setItem(OPEN_FOLDERS_KEY, JSON.stringify([...set].slice(0, 200)));
    } catch {}
}

export function renderLoraButtonLabel(button, name, t = en => en) {
    button.replaceChildren();
    const raw = String(name ?? '');
    const wrap = el('span', 'fv-lora-select-text');
    if (!raw || raw === 'None') {
        wrap.append(el('span', 'fv-lora-select-name', raw === 'None' ? t('None', '无') : t('Choose LoRA…', '选择 LoRA…')));
    } else {
        const info = splitLoraPath(raw);
        if (info.folder) {
            wrap.append(el('span', 'fv-lora-select-folder', `${info.folder} / `));
        }
        wrap.append(el('span', 'fv-lora-select-name', info.base));
    }
    const caret = svg(ICON_CHEVRON, 12);
    caret.classList.add('fv-lora-select-caret');
    button.append(wrap, caret);
    button.title = raw || t('Choose LoRA', '选择 LoRA');
}

export function createLoraTreeBrowser({
    t = en => en,
    mode = 'browse', // 'browse' (inline toggle stack) | 'pick' (single selection popover)
    allowNone = false,
    onSelect = null,
    onToggle = null,
    onInfo = null,
    onRefresh = null,
} = {}) {
    const rootEl = el('div', 'fv-lora-browser');
    rootEl.dataset.mode = mode;

    // Toolbar: Search + Expand/Collapse all + Refresh
    const bar = el('div', 'fv-lora-browser-bar');
    const searchWrap = el('div', 'fv-lora-search-wrap');
    const searchIcon = svg(ICON_SEARCH, 13);
    searchIcon.classList.add('fv-lora-search-icon');
    const searchInput = el('input', 'fv-lora-search');
    searchInput.type = 'search';
    searchInput.placeholder = t('Search LoRAs or folders…', '搜索 LoRA 或文件夹…');
    searchInput.setAttribute('aria-label', searchInput.placeholder);
    const clearSearchBtn = el('button', 'fv-lora-search-clear', '×');
    clearSearchBtn.type = 'button';
    clearSearchBtn.hidden = true;
    clearSearchBtn.setAttribute('aria-label', t('Clear search', '清除搜索'));
    searchWrap.append(searchIcon, searchInput, clearSearchBtn);

    const toggleAllBtn = el('button', 'fv-lora-bar-btn');
    toggleAllBtn.type = 'button';
    toggleAllBtn.hidden = true;

    const refreshBtn = el('button', 'fv-lora-bar-btn');
    refreshBtn.type = 'button';
    refreshBtn.append(svg(ICON_REFRESH, 13));
    refreshBtn.title = t('Refresh folders', '刷新文件夹');
    refreshBtn.setAttribute('aria-label', refreshBtn.title);

    bar.append(searchWrap, toggleAllBtn, refreshBtn);

    const treeEl = el('div', 'fv-lora-tree');
    treeEl.setAttribute('role', 'tree');
    rootEl.append(bar, treeEl);

    let state = {
        files: [],
        folders: [],
        activeNames: [],
        currentName: null,
        recent: [],
    };
    let query = '';
    let openFolders = loadOpenFolders();
    let rootTouched = false;
    let lastStructureKey = '';
    let renderedTree = null;
    const itemElsByNorm = new Map();
    const folderElsByPath = new Map();

    const activeNormSet = () => new Set((state.activeNames || []).map(normalizeLoraName).filter(Boolean));
    const currentNorm = () => state.currentName ? normalizeLoraName(state.currentName) : '';

    function isFolderOpen(path, rootFileCount = 0) {
        if (query.trim()) return true;
        if (path === ROOT_FOLDER_KEY) {
            if (rootTouched || openFolders.has(ROOT_FOLDER_KEY)) return openFolders.has(ROOT_FOLDER_KEY);
            return rootFileCount <= 6;
        }
        return openFolders.has(path);
    }

    function setFolderOpen(path, open) {
        if (path === ROOT_FOLDER_KEY) rootTouched = true;
        if (open) openFolders.add(path);
        else openFolders.delete(path);
        saveOpenFolders(openFolders);
    }

    function updateToggleAllButton(allPaths) {
        if (!allPaths.length) {
            toggleAllBtn.hidden = true;
            return;
        }
        toggleAllBtn.hidden = false;
        const anyClosed = allPaths.some(p => !isFolderOpen(p, renderedTree?.files?.length || 0));
        toggleAllBtn.replaceChildren(svg(anyClosed ? ICON_EXPAND : ICON_COLLAPSE, 13));
        toggleAllBtn.title = anyClosed ? t('Expand all folders', '展开全部文件夹') : t('Collapse all folders', '折叠全部文件夹');
        toggleAllBtn.setAttribute('aria-label', toggleAllBtn.title);
    }

    function createFileItem(file) {
        const row = el('div', 'fv-lora-item');
        row.setAttribute('role', 'treeitem');
        row.dataset.name = file.name;
        row.dataset.norm = file.norm;

        const main = el('button', 'fv-lora-item-main');
        main.type = 'button';
        main.title = file.name;

        const mark = el('span', 'fv-lora-item-mark');
        const label = el('span', 'fv-lora-item-name', file.base);
        main.append(mark, label);

        main.onclick = event => {
            event.stopPropagation();
            if (mode === 'browse') onToggle?.(file.name);
            else onSelect?.(file.name);
        };

        row.append(main);

        if (onInfo) {
            const infoBtn = el('button', 'fv-lora-item-info', '?');
            infoBtn.type = 'button';
            infoBtn.title = t('LoRA description & Civitai link', '查看 LoRA 说明与 Civitai 链接');
            infoBtn.setAttribute('aria-label', infoBtn.title);
            infoBtn.onclick = event => {
                event.stopPropagation();
                onInfo(file.name);
            };
            row.append(infoBtn);
        }

        const list = itemElsByNorm.get(file.norm) || [];
        list.push({ row, mark });
        itemElsByNorm.set(file.norm, list);
        return row;
    }

    function renderFolderNode(node, depth, { isVirtualRoot = false } = {}) {
        const key = isVirtualRoot ? ROOT_FOLDER_KEY : node.path;
        const expanded = isFolderOpen(key, node.files.length);

        const wrap = el('div', 'fv-lora-folder');
        wrap.dataset.path = key;
        wrap.dataset.depth = String(depth);
        wrap.dataset.open = String(expanded);

        const head = el('button', 'fv-lora-folder-head');
        head.type = 'button';
        head.setAttribute('aria-expanded', String(expanded));
        head.title = isVirtualRoot ? t('Root loras folder', 'LoRA 根目录') : node.path;

        const chevron = svg(ICON_CHEVRON, 12);
        chevron.classList.add('fv-lora-folder-chevron');
        const folderIcon = svg(ICON_FOLDER, 13);
        folderIcon.classList.add('fv-lora-folder-icon');
        const title = el('span', 'fv-lora-folder-name', isVirtualRoot ? t('Root (unsorted)', '根目录（未分组）') : node.name);
        const activePill = el('span', 'fv-lora-folder-active');
        activePill.hidden = true;
        const count = el('span', 'fv-lora-folder-count', String(node.totalFiles));

        head.append(chevron, folderIcon, title, activePill, count);

        const body = el('div', 'fv-lora-folder-body');
        body.setAttribute('role', 'group');
        body.hidden = !expanded;

        for (const child of node.folders) {
            body.append(renderFolderNode(child, depth + 1));
        }
        for (const file of node.files) {
            body.append(createFileItem(file));
        }
        if (!node.folders.length && !node.files.length) {
            body.append(el('div', 'fv-lora-folder-empty', t('Empty folder', '空文件夹')));
        }

        head.onclick = event => {
            event.stopPropagation();
            const next = body.hidden;
            body.hidden = !next;
            wrap.dataset.open = String(next);
            head.setAttribute('aria-expanded', String(next));
            if (!query.trim()) setFolderOpen(key, next);
            const allPaths = collectFolderPaths(renderedTree, []);
            if (renderedTree?.folders?.length && renderedTree?.files?.length) allPaths.push(ROOT_FOLDER_KEY);
            updateToggleAllButton(allPaths);
        };

        wrap.append(head, body);
        folderElsByPath.set(key, { wrap, head, body, activePill, node });
        return wrap;
    }

    function syncBadges() {
        const active = activeNormSet();
        const cur = currentNorm();
        for (const [norm, entries] of itemElsByNorm.entries()) {
            const isActive = active.has(norm);
            const isCurrent = Boolean(cur && norm === cur);
            for (const { row, mark } of entries) {
                row.dataset.active = String(isActive);
                row.dataset.current = String(isCurrent);
                if (mode === 'browse') {
                    mark.textContent = isActive ? '✓' : '+';
                } else {
                    mark.textContent = isCurrent ? '✓' : (isActive ? '•' : '');
                }
            }
        }
        for (const { activePill, node } of folderElsByPath.values()) {
            const activeCount = countActiveInNode(node, active);
            activePill.hidden = activeCount === 0;
            activePill.textContent = activeCount > 0 ? String(activeCount) : '';
            activePill.title = activeCount > 0 ? t(`${activeCount} active in this folder`, `此文件夹已启用 ${activeCount} 个`) : '';
        }
    }

    function rebuildTree() {
        const prevScroll = treeEl.scrollTop;
        itemElsByNorm.clear();
        folderElsByPath.clear();
        treeEl.replaceChildren();

        const tree = buildLoraTree(state.files, state.folders, { query });
        renderedTree = tree;
        const trimmedQuery = query.trim();

        // Optional None row (for single-LoRA legacy node)
        if (allowNone && !trimmedQuery) {
            const noneRow = el('div', 'fv-lora-item fv-lora-item-none');
            noneRow.dataset.current = String(state.currentName === 'None');
            const btn = el('button', 'fv-lora-item-main');
            btn.type = 'button';
            btn.append(el('span', 'fv-lora-item-mark', state.currentName === 'None' ? '✓' : ''), el('span', 'fv-lora-item-name', t('None', '无')));
            btn.onclick = event => {
                event.stopPropagation();
                onSelect?.('None');
            };
            noneRow.append(btn);
            treeEl.append(noneRow);
        }

        // Compact Recent chips in pick mode when not searching
        const validFilesSet = new Set(state.files);
        const recentList = mode === 'pick' && !trimmedQuery
            ? (state.recent || []).filter(n => validFilesSet.has(n)).slice(0, 3)
            : [];
        if (recentList.length) {
            const recentWrap = el('div', 'fv-lora-recent');
            recentWrap.append(el('div', 'fv-lora-recent-label', t('Recent', '最近使用')));
            const chips = el('div', 'fv-lora-recent-chips');
            for (const name of recentList) {
                const info = splitLoraPath(name);
                const chip = el('button', 'fv-lora-recent-chip', info.display);
                chip.type = 'button';
                chip.title = name;
                chip.dataset.current = String(normalizeLoraName(name) === currentNorm());
                chip.onclick = event => {
                    event.stopPropagation();
                    onSelect?.(name);
                };
                chips.append(chip);
            }
            recentWrap.append(chips);
            treeEl.append(recentWrap);
        }

        const hasFolders = tree.folders.length > 0;
        const hasRootFiles = tree.files.length > 0;

        if (!hasFolders && !hasRootFiles) {
            const emptyMsg = trimmedQuery
                ? t('No matching LoRAs or folders.', '没有匹配的 LoRA 或文件夹。')
                : t('Put LoRA files (.safetensors) in models/loras. Subfolders become collapsible groups.', '把 LoRA 文件（.safetensors）放进 models/loras；子文件夹会自动分组并可折叠。');
            treeEl.append(el('div', 'fv-lora-empty', emptyMsg));
            updateToggleAllButton([]);
            return;
        }

        for (const folder of tree.folders) {
            treeEl.append(renderFolderNode(folder, 0));
        }

        if (hasRootFiles) {
            if (hasFolders) {
                const virtualRoot = { name: '', path: ROOT_FOLDER_KEY, folders: [], files: tree.files, totalFiles: tree.files.length };
                treeEl.append(renderFolderNode(virtualRoot, 0, { isVirtualRoot: true }));
            } else {
                const flat = el('div', 'fv-lora-flat');
                for (const file of tree.files) flat.append(createFileItem(file));
                treeEl.append(flat);
            }
        }

        const allPaths = collectFolderPaths(tree, []);
        if (hasFolders && hasRootFiles) allPaths.push(ROOT_FOLDER_KEY);
        updateToggleAllButton(allPaths);
        syncBadges();
        treeEl.scrollTop = prevScroll;
    }

    searchInput.addEventListener('input', () => {
        query = searchInput.value;
        clearSearchBtn.hidden = !query;
        rebuildTree();
    });

    clearSearchBtn.onclick = event => {
        event.stopPropagation();
        query = '';
        searchInput.value = '';
        clearSearchBtn.hidden = true;
        rebuildTree();
        searchInput.focus();
    };

    toggleAllBtn.onclick = event => {
        event.stopPropagation();
        if (!renderedTree) return;
        const allPaths = collectFolderPaths(renderedTree, []);
        if (renderedTree.folders.length && renderedTree.files.length) allPaths.push(ROOT_FOLDER_KEY);
        const expand = allPaths.some(p => !isFolderOpen(p, renderedTree.files.length));
        for (const p of allPaths) setFolderOpen(p, expand);
        rebuildTree();
    };

    refreshBtn.onclick = async event => {
        event.stopPropagation();
        if (!onRefresh) return;
        refreshBtn.disabled = true;
        refreshBtn.classList.add('fv-spinning');
        try {
            await onRefresh();
        } finally {
            refreshBtn.disabled = false;
            refreshBtn.classList.remove('fv-spinning');
        }
    };

    return {
        element: rootEl,
        focusSearch() {
            searchInput.focus();
        },
        revealName(name) {
            if (!name || name === 'None') return;
            const ancestors = ancestorFolderPaths(name);
            let changed = false;
            if (ancestors.length) {
                for (const path of ancestors) {
                    if (!openFolders.has(path)) {
                        openFolders.add(path);
                        changed = true;
                    }
                }
            } else if (renderedTree?.folders?.length && renderedTree?.files?.length) {
                rootTouched = true;
                if (!openFolders.has(ROOT_FOLDER_KEY)) {
                    openFolders.add(ROOT_FOLDER_KEY);
                    changed = true;
                }
            }
            if (changed) {
                saveOpenFolders(openFolders);
                rebuildTree();
            }
            const target = itemElsByNorm.get(normalizeLoraName(name))?.[0]?.row;
            target?.scrollIntoView?.({ block: 'nearest' });
        },
        sync(next = {}, { force = false } = {}) {
            state = { ...state, ...next };
            const structureKey = JSON.stringify([state.files, state.folders, mode === 'pick' ? state.recent : null]);
            if (force || structureKey !== lastStructureKey) {
                lastStructureKey = structureKey;
                openFolders = loadOpenFolders();
                rebuildTree();
            } else {
                syncBadges();
            }
        },
    };
}

let activePopoverClose = null;
let activePopoverAnchor = null;

export function openLoraPopover({
    anchor,
    t = en => en,
    files = [],
    folders = [],
    currentName = null,
    activeNames = [],
    recent = [],
    allowNone = false,
    onSelect = null,
    onInfo = null,
    onRefresh = null,
} = {}) {
    if (anchor && activePopoverAnchor === anchor && activePopoverClose) {
        activePopoverClose();
        return null;
    }
    activePopoverClose?.();

    const host = anchor?.closest?.('dialog') || document.body;
    const popover = el('div', 'fv-lora-popover');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', t('Choose LoRA', '选择 LoRA'));

    // Keep clicks/keys/scroll inside the popover from leaking to canvas or editor shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress', 'wheel', 'mousedown']) {
        popover.addEventListener(type, e => {
            if (type === 'keydown' && e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
                anchor?.focus?.();
                return;
            }
            e.stopPropagation();
        });
    }

    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        if (activePopoverClose === close) {
            activePopoverClose = null;
            activePopoverAnchor = null;
        }
        window.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', position);
        window.removeEventListener('scroll', onScroll, true);
        popover.remove();
    };
    activePopoverClose = close;
    activePopoverAnchor = anchor || null;

    const browser = createLoraTreeBrowser({
        t,
        mode: 'pick',
        allowNone,
        onSelect: name => {
            close();
            onSelect?.(name);
        },
        onInfo: onInfo ? name => onInfo(name) : null,
        onRefresh: onRefresh ? async () => {
            const refreshed = await onRefresh();
            if (!closed && refreshed) {
                browser.sync({
                    files: refreshed.files ?? files,
                    folders: refreshed.folders ?? folders,
                }, { force: true });
            }
        } : null,
    });

    browser.sync({ files, folders, currentName, activeNames, recent }, { force: true });
    popover.append(browser.element);
    host.append(popover);

    function position() {
        if (closed || !anchor?.isConnected) {
            close();
            return;
        }
        const rect = anchor.getBoundingClientRect();
        const pad = 10;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(360, Math.max(290, rect.width + 64), vw - pad * 2);
        popover.style.width = `${Math.round(width)}px`;

        const spaceBelow = vh - rect.bottom - pad;
        const spaceAbove = rect.top - pad;
        const maxH = Math.min(420, Math.max(180, Math.max(spaceBelow, spaceAbove) - 8));
        popover.style.maxHeight = `${Math.round(maxH)}px`;

        let left = rect.left;
        if (left + width > vw - pad) left = vw - pad - width;
        if (left < pad) left = pad;

        const actualH = Math.min(popover.scrollHeight || maxH, maxH);
        let top = rect.bottom + 4;
        if (spaceBelow < Math.min(260, actualH) && spaceAbove > spaceBelow) {
            top = Math.max(pad, rect.top - actualH - 4);
        }
        popover.style.left = `${Math.round(left)}px`;
        popover.style.top = `${Math.round(top)}px`;
    }

    const onOutside = event => {
        const target = event.target;
        if (!target) return;
        if (popover.contains(target) || anchor?.contains?.(target)) return;
        // Keep popover open while inspecting a LoRA's Civitai info modal.
        if (target.closest?.('dialog.fv-lora-info-dialog')) return;
        close();
    };
    const onScroll = event => {
        if (popover.contains(event.target)) return;
        position();
    };

    position();
    browser.revealName(currentName);
    requestAnimationFrame(() => {
        if (!closed) {
            position();
            browser.focusSearch();
        }
    });

    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', onScroll, true);

    return { close, sync: (next, opts) => !closed && browser.sync(next, opts) };
}
