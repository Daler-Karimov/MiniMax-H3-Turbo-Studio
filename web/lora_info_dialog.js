// Modal displaying Civitai metadata, media previews (images/videos), link, SHA-256 hash, triggers, and description for a LoRA file.

const infoCache = new Map();

const STYLE_ID = 'fv-lora-info-style';
const STYLE_CSS = `
dialog.fv-lora-info-dialog {
    padding: 0;
    border: 1px solid var(--fv-border, #2a3443);
    border-radius: 14px;
    background: var(--fv-bg, #111720);
    color: var(--fv-ink, #e5ebf3);
    width: min(680px, calc(100vw - 32px));
    max-height: min(88dvh, 840px);
    overflow: hidden;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    font: 13.5px/1.55 var(--fv-font, system-ui, -apple-system, sans-serif);
    color-scheme: dark;
}
dialog.fv-lora-info-dialog::backdrop {
    background: rgba(5, 8, 14, 0.72);
    backdrop-filter: blur(4px);
}
dialog.fv-lora-info-dialog[open] {
    display: flex;
    flex-direction: column;
}
.fv-lora-info-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 18px 14px;
    border-bottom: 1px solid var(--fv-border, #2a3443);
    background: var(--fv-card, #18202c);
}
.fv-lora-info-heading {
    min-width: 0;
    flex: 1;
}
.fv-lora-info-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--fv-ink, #f1f5f9);
    line-height: 1.3;
    word-break: break-word;
}
.fv-lora-info-sub {
    margin-top: 5px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--fv-muted, #94a3b8);
}
.fv-lora-info-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    border: 1px solid var(--fv-border, #2a3443);
    background: var(--fv-raised, #212a37);
    color: var(--fv-muted, #cbd5e1);
}
.fv-lora-info-badge[data-source="civitai"] {
    border-color: color-mix(in srgb, var(--fv-accent, #6db8fa) 45%, transparent);
    background: color-mix(in srgb, var(--fv-accent, #6db8fa) 14%, transparent);
    color: var(--fv-accent, #6db8fa);
}
.fv-lora-info-close {
    flex: none;
    width: 30px;
    height: 30px;
    min-height: 30px;
    padding: 0;
    border: 1px solid var(--fv-border, #2a3443);
    border-radius: 8px;
    background: var(--fv-raised, #212a37);
    color: var(--fv-muted, #cbd5e1);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.fv-lora-info-close:hover {
    background: var(--fv-hover, #2b3647);
    color: #fff;
}
.fv-lora-info-body {
    flex: 1 1 auto;
    min-height: 140px;
    overflow-y: auto;
    padding: 16px 18px 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    scrollbar-width: thin;
    scrollbar-color: var(--fv-border, #2a3443) transparent;
}
.fv-lora-info-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 36px 12px;
    color: var(--fv-muted, #94a3b8);
    font-size: 13px;
}
.fv-lora-info-spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--fv-border, #2a3443);
    border-top-color: var(--fv-accent, #6db8fa);
    border-radius: 50%;
    animation: fv-lora-spin 0.8s linear infinite;
}
@keyframes fv-lora-spin {
    to { transform: rotate(360deg); }
}
.fv-lora-info-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}
.fv-lora-info-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 8px;
    background: var(--fv-accent, #6db8fa);
    color: #0b121c;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    transition: opacity 0.15s ease;
}
.fv-lora-info-link:hover {
    opacity: 0.9;
}
.fv-lora-info-btn-small {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    min-height: 32px;
    padding: 0 10px;
    border: 1px solid var(--fv-border, #2a3443);
    border-radius: 8px;
    background: var(--fv-raised, #212a37);
    color: var(--fv-ink, #e5ebf3);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
}
.fv-lora-info-btn-small:hover:not(:disabled) {
    background: var(--fv-hover, #2b3647);
    border-color: color-mix(in srgb, var(--fv-accent, #6db8fa) 45%, var(--fv-border, #2a3443));
}
.fv-lora-info-btn-small:disabled {
    opacity: 0.5;
    cursor: wait;
}
.fv-lora-info-hash {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    color: var(--fv-muted, #a5b3c6);
}
.fv-lora-info-warn {
    padding: 9px 12px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--fv-warning, #f59e0b) 45%, transparent);
    background: color-mix(in srgb, var(--fv-warning, #f59e0b) 10%, transparent);
    color: var(--fv-warning, #fbbf24);
    font-size: 12.5px;
}
/* Media gallery */
.fv-lora-info-gallery {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.fv-lora-info-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #080c12;
    border: 1px solid var(--fv-border, #2a3443);
    border-radius: 10px;
    overflow: hidden;
    min-height: 220px;
    max-height: 360px;
}
.fv-lora-info-stage video,
.fv-lora-info-stage img {
    display: block;
    max-width: 100%;
    max-height: 360px;
    width: auto;
    height: auto;
    object-fit: contain;
    background: #000;
}
.fv-lora-info-stage a.fv-lora-info-media-open {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
}
.fv-lora-info-nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    z-index: 3;
    width: 32px;
    height: 32px;
    min-height: 32px;
    padding: 0;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(11, 17, 26, 0.78);
    color: #f8fafc;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.fv-lora-info-nav:hover {
    background: rgba(59, 130, 246, 0.85);
    border-color: rgba(147, 197, 253, 0.8);
}
.fv-lora-info-nav.prev { left: 10px; }
.fv-lora-info-nav.next { right: 10px; }
.fv-lora-info-stage-meta {
    position: absolute;
    top: 8px;
    left: 10px;
    right: 10px;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    pointer-events: none;
}
.fv-lora-info-stage-pill {
    pointer-events: auto;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(11, 17, 26, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: #e2e8f0;
    font-size: 11px;
    font-weight: 600;
    text-decoration: none;
    cursor: default;
}
button.fv-lora-info-stage-pill,
a.fv-lora-info-stage-pill {
    cursor: pointer;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
}
button.fv-lora-info-stage-pill:hover,
a.fv-lora-info-stage-pill:hover {
    background: rgba(59, 130, 246, 0.85);
    border-color: rgba(147, 197, 253, 0.8);
    color: #fff;
}
.fv-lora-info-thumbs {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding: 2px 1px;
    scrollbar-width: thin;
    scrollbar-color: var(--fv-border, #2a3443) transparent;
}
.fv-lora-info-thumb {
    position: relative;
    flex: none;
    width: 72px;
    height: 50px;
    min-height: 50px;
    padding: 0;
    border-radius: 7px;
    border: 2px solid transparent;
    background: #0b1018;
    overflow: hidden;
    cursor: pointer;
    opacity: 0.72;
    transition: opacity 0.15s ease, border-color 0.15s ease;
}
.fv-lora-info-thumb:hover {
    opacity: 0.95;
}
.fv-lora-info-thumb[aria-current="true"] {
    opacity: 1;
    border-color: var(--fv-accent, #6db8fa);
}
.fv-lora-info-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}
.fv-lora-info-thumb-play {
    position: absolute;
    right: 4px;
    bottom: 4px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.72);
    color: #fff;
    font-size: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}
.fv-lora-info-section {
    display: flex;
    flex-direction: column;
    gap: 7px;
}
.fv-lora-info-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
.fv-lora-info-label {
    font-size: 11.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--fv-muted, #94a3b8);
}
.fv-lora-info-triggers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.fv-lora-info-chip {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--fv-accent, #6db8fa) 35%, var(--fv-border, #2a3443));
    background: color-mix(in srgb, var(--fv-accent, #6db8fa) 10%, var(--fv-card, #18202c));
    color: var(--fv-ink, #e5ebf3);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
}
.fv-lora-info-chip:hover {
    background: color-mix(in srgb, var(--fv-accent, #6db8fa) 22%, var(--fv-card, #18202c));
    border-color: var(--fv-accent, #6db8fa);
}
.fv-lora-info-desc {
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--fv-border, #2a3443);
    background: var(--fv-card, #18202c);
    color: var(--fv-ink, #e2e8f0);
    font-size: 13px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 280px;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--fv-border, #2a3443) transparent;
}
.fv-lora-info-empty {
    color: var(--fv-muted, #94a3b8);
    font-style: italic;
}
.fv-lora-info-sample summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
    color: var(--fv-muted, #94a3b8);
    user-select: none;
}
.fv-lora-info-sample pre {
    margin: 8px 0 0;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--fv-border, #2a3443);
    background: var(--fv-card, #18202c);
    color: var(--fv-ink, #cbd5e1);
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 180px;
    overflow-y: auto;
}
`;

function ensureStyles() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.append(style);
    }
    style.textContent = STYLE_CSS;
}

const el = (tag, cls = null, text = null) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
};

async function copyText(text, button, labelAfter) {
    try {
        await navigator.clipboard.writeText(text);
        const orig = button.textContent;
        button.textContent = labelAfter;
        setTimeout(() => { if (button.isConnected) button.textContent = orig; }, 1400);
    } catch {}
}

async function fetchLoraInfo(api, name, refresh = false) {
    if (!refresh && infoCache.has(name)) {
        const cached = infoCache.get(name);
        if (!cached.lookup_error) return cached;
    }
    const params = new URLSearchParams({ name });
    if (refresh) params.set('refresh', '1');
    const resp = await api.fetchApi('/freevideo/lora/info?' + params.toString(), {
        cache: 'no-store',
        signal: AbortSignal.timeout(25000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
    }
    if (!data.lookup_error) {
        infoCache.set(name, data);
    }
    return data;
}

function releaseMedia(container) {
    for (const v of container.querySelectorAll('video')) {
        try { v.pause(); } catch {}
        v.removeAttribute('src');
        try { v.load(); } catch {}
    }
}

function buildGallery(media, t) {
    const wrap = el('div', 'fv-lora-info-gallery');
    const stage = el('div', 'fv-lora-info-stage');
    const thumbs = el('div', 'fv-lora-info-thumbs');
    wrap.append(stage);
    if (media.length > 1) wrap.append(thumbs);

    let activeIndex = 0;
    const thumbButtons = [];

    function renderStage(index) {
        activeIndex = (index + media.length) % media.length;
        releaseMedia(stage);
        stage.replaceChildren();
        const item = media[activeIndex];

        if (item.kind === 'video') {
            const video = el('video');
            video.controls = true;
            video.playsInline = true;
            video.loop = true;
            video.muted = true;
            video.preload = 'metadata';
            if (item.thumb_url) video.poster = item.thumb_url;
            video.src = item.url;
            stage.append(video);
        } else {
            const link = el('a', 'fv-lora-info-media-open');
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.title = t('Open original in new tab', '在新标签页打开原图');
            const img = el('img');
            img.src = item.url;
            img.loading = 'lazy';
            img.alt = '';
            link.append(img);
            stage.append(link);
        }

        const overlay = el('div', 'fv-lora-info-stage-meta');
        const leftGroup = el('div', 'fv-lora-info-toolbar');
        const badgeText = media.length > 1
            ? `${activeIndex + 1} / ${media.length} · ${item.kind === 'video' ? t('Video', '视频') : t('Image', '图片')}`
            : (item.kind === 'video' ? t('Video', '视频') : t('Image', '图片'));
        leftGroup.append(el('span', 'fv-lora-info-stage-pill', badgeText));
        overlay.append(leftGroup);

        const rightGroup = el('div', 'fv-lora-info-toolbar');
        if (item.prompt) {
            const copyPromptBtn = el('button', 'fv-lora-info-stage-pill', t('Copy prompt', '复制提示词'));
            copyPromptBtn.type = 'button';
            copyPromptBtn.onclick = () => copyText(item.prompt, copyPromptBtn, t('Copied ✓', '已复制 ✓'));
            rightGroup.append(copyPromptBtn);
        }
        const openRaw = el('a', 'fv-lora-info-stage-pill', '↗');
        openRaw.href = item.url;
        openRaw.target = '_blank';
        openRaw.rel = 'noopener noreferrer';
        openRaw.title = t('Open media in new tab', '在新标签页打开');
        rightGroup.append(openRaw);
        overlay.append(rightGroup);
        stage.append(overlay);

        if (media.length > 1) {
            const prevBtn = el('button', 'fv-lora-info-nav prev', '‹');
            prevBtn.type = 'button';
            prevBtn.setAttribute('aria-label', t('Previous', '上一个'));
            prevBtn.onclick = () => renderStage(activeIndex - 1);

            const nextBtn = el('button', 'fv-lora-info-nav next', '›');
            nextBtn.type = 'button';
            nextBtn.setAttribute('aria-label', t('Next', '下一个'));
            nextBtn.onclick = () => renderStage(activeIndex + 1);

            stage.append(prevBtn, nextBtn);
        }

        thumbButtons.forEach((btn, i) => {
            btn.setAttribute('aria-current', i === activeIndex ? 'true' : 'false');
        });
    }

    if (media.length > 1) {
        media.forEach((item, i) => {
            const btn = el('button', 'fv-lora-info-thumb');
            btn.type = 'button';
            btn.setAttribute('aria-label', `${item.kind === 'video' ? t('Video', '视频') : t('Image', '图片')} ${i + 1}`);
            const img = el('img');
            img.src = item.thumb_url || item.url;
            img.loading = 'lazy';
            img.alt = '';
            btn.append(img);
            if (item.kind === 'video') {
                btn.append(el('span', 'fv-lora-info-thumb-play', '▶'));
            }
            btn.onclick = () => renderStage(i);
            thumbButtons.push(btn);
            thumbs.append(btn);
        });
    }

    renderStage(0);
    return wrap;
}

export function openLoraInfoDialog({ api, name, t = en => en, onApplyTriggers = null } = {}) {
    if (!name) return;
    ensureStyles();

    // Remove any previous instance
    for (const old of document.querySelectorAll('dialog.fv-lora-info-dialog')) {
        releaseMedia(old);
        try { old.close(); } catch {}
        old.remove();
    }

    const dialog = el('dialog', 'fv-lora-info-dialog');
    dialog.setAttribute('aria-label', `${name} — ${t('LoRA info', 'LoRA 信息')}`);

    // Prevent clicks/keys inside the modal from leaking to ComfyUI canvas or editor shortcuts
    for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'click', 'wheel']) {
        dialog.addEventListener(type, e => e.stopPropagation());
    }

    const header = el('div', 'fv-lora-info-header');
    const heading = el('div', 'fv-lora-info-heading');
    const titleEl = el('h3', 'fv-lora-info-title', name);
    const subEl = el('div', 'fv-lora-info-sub');
    heading.append(titleEl, subEl);

    const closeBtn = el('button', 'fv-lora-info-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', t('Close', '关闭'));
    closeBtn.onclick = () => dialog.close();
    header.append(heading, closeBtn);

    const body = el('div', 'fv-lora-info-body');
    dialog.append(header, body);

    dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        releaseMedia(dialog);
        dialog.remove();
    });

    document.body.append(dialog);
    try {
        dialog.showModal();
    } catch {
        dialog.setAttribute('open', '');
    }

    let requestToken = 0;

    function renderLoading(refreshing = false) {
        releaseMedia(body);
        body.replaceChildren();
        const box = el('div', 'fv-lora-info-loading');
        box.append(
            el('span', 'fv-lora-info-spinner'),
            el('span', null, refreshing
                ? t('Refreshing from Civitai…', '正在从 Civitai 刷新…')
                : t('Looking up LoRA on Civitai by SHA-256 hash…', '正在通过 SHA-256 查询 Civitai 信息…'))
        );
        body.append(box);
    }

    function renderError(message) {
        releaseMedia(body);
        body.replaceChildren();
        const warn = el('div', 'fv-lora-info-warn', message);
        const retry = el('button', 'fv-lora-info-btn-small', t('Retry', '重试'));
        retry.type = 'button';
        retry.onclick = () => load(true);
        const row = el('div', 'fv-lora-info-toolbar');
        row.append(retry);
        body.append(warn, row);
    }

    function renderInfo(info) {
        titleEl.textContent = info.model_name || name;
        subEl.replaceChildren();

        const fileSpan = el('span', null, info.file_name || name);
        subEl.append(fileSpan);

        if (info.version_name && info.version_name !== info.model_name) {
            subEl.append(el('span', 'fv-lora-info-badge', info.version_name));
        }
        if (info.base_model) {
            subEl.append(el('span', 'fv-lora-info-badge', info.base_model));
        }
        if (info.creator) {
            subEl.append(el('span', null, `by ${info.creator}`));
        }
        const sourceBadge = el('span', 'fv-lora-info-badge',
            info.source === 'civitai' ? 'Civitai'
                : info.source === 'safetensors' ? t('Local metadata', '本地元数据')
                    : (info.source || 'Cache'));
        sourceBadge.dataset.source = info.source || '';
        subEl.append(sourceBadge);

        releaseMedia(body);
        body.replaceChildren();

        // Top toolbar: Civitai link + SHA-256 copy + Refresh
        const toolbar = el('div', 'fv-lora-info-toolbar');
        if (info.civitai_url) {
            const link = el('a', 'fv-lora-info-link', t('Open on Civitai ↗', '在 Civitai 打开 ↗'));
            link.href = info.civitai_url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            toolbar.append(link);
        } else {
            const missing = el('span', 'fv-lora-info-badge',
                t('Not found on Civitai (by hash)', 'Civitai 未收录该哈希'));
            toolbar.append(missing);
        }

        if (info.sha256) {
            const shortSha = `${info.sha256.slice(0, 10)}…${info.sha256.slice(-6)}`;
            const hashBtn = el('button', 'fv-lora-info-btn-small fv-lora-info-hash', `SHA-256: ${shortSha}`);
            hashBtn.type = 'button';
            hashBtn.title = `${info.sha256} (${t('Click to copy', '点击复制')})`;
            hashBtn.onclick = () => copyText(info.sha256, hashBtn, t('SHA-256 copied ✓', '已复制 SHA-256 ✓'));
            toolbar.append(hashBtn);
        }

        const refreshBtn = el('button', 'fv-lora-info-btn-small', t('Refresh from Civitai', '从 Civitai 刷新'));
        refreshBtn.type = 'button';
        refreshBtn.onclick = () => load(true);
        toolbar.append(refreshBtn);
        body.append(toolbar);

        if (info.lookup_error) {
            body.append(el('div', 'fv-lora-info-warn',
                `${t('Civitai request failed', 'Civitai 请求失败')}: ${info.lookup_error}`));
        }

        // Media preview gallery (images / videos from Civitai)
        const media = Array.isArray(info.media)
            ? info.media.filter(item => item && typeof item.url === 'string' && item.url)
            : [];
        if (media.length) {
            const mediaSec = el('div', 'fv-lora-info-section');
            mediaSec.append(
                el('span', 'fv-lora-info-label', t('Preview examples', '示例预览')),
                buildGallery(media, t)
            );
            body.append(mediaSec);
        }

        // Trigger words
        const triggers = Array.isArray(info.trained_words)
            ? info.trained_words.map(w => String(w || '').trim()).filter(Boolean)
            : [];
        if (triggers.length) {
            const sec = el('div', 'fv-lora-info-section');
            const head = el('div', 'fv-lora-info-section-head');
            head.append(el('span', 'fv-lora-info-label', t('Trigger words', '触发词')));

            const trigActions = el('div', 'fv-lora-info-toolbar');
            const copyAll = el('button', 'fv-lora-info-btn-small', t('Copy', '复制'));
            copyAll.type = 'button';
            copyAll.onclick = () => copyText(triggers.join(', '), copyAll, t('Copied ✓', '已复制 ✓'));
            trigActions.append(copyAll);

            if (typeof onApplyTriggers === 'function') {
                const applyBtn = el('button', 'fv-lora-info-btn-small', t('Use in Trigger words', '填入触发词'));
                applyBtn.type = 'button';
                applyBtn.onclick = async () => {
                    applyBtn.disabled = true;
                    try {
                        await onApplyTriggers(triggers.join(', '));
                        applyBtn.textContent = t('Applied ✓', '已填入 ✓');
                        setTimeout(() => {
                            if (applyBtn.isConnected) {
                                applyBtn.textContent = t('Use in Trigger words', '填入触发词');
                                applyBtn.disabled = false;
                            }
                        }, 1400);
                    } catch {
                        applyBtn.disabled = false;
                    }
                };
                trigActions.append(applyBtn);
            }
            head.append(trigActions);

            const chips = el('div', 'fv-lora-info-triggers');
            for (const word of triggers) {
                const chip = el('button', 'fv-lora-info-chip', word);
                chip.type = 'button';
                chip.title = t('Click to copy', '点击复制');
                chip.onclick = () => copyText(word, chip, t('Copied ✓', '已复制 ✓'));
                chips.append(chip);
            }
            sec.append(head, chips);
            body.append(sec);
        }

        // Description
        const descSec = el('div', 'fv-lora-info-section');
        descSec.append(el('span', 'fv-lora-info-label', t('Description', '模型说明')));
        const descText = String(info.description || '').trim();
        const descBox = el('div', 'fv-lora-info-desc');
        if (descText) {
            descBox.textContent = descText;
        } else {
            descBox.classList.add('fv-lora-info-empty');
            descBox.textContent = t('No description provided for this LoRA.', '该 LoRA 没有提供说明。');
        }
        descSec.append(descBox);
        body.append(descSec);

        // Optional sample prompt
        if (info.sample_prompt && String(info.sample_prompt).trim()) {
            const sample = el('details', 'fv-lora-info-sample');
            sample.append(el('summary', null, t('Sample prompt from Civitai', 'Civitai 示例提示词')));
            const pre = el('pre', null, String(info.sample_prompt).trim());
            const copySample = el('button', 'fv-lora-info-btn-small', t('Copy sample prompt', '复制示例提示词'));
            copySample.type = 'button';
            copySample.style.marginTop = '8px';
            copySample.onclick = () => copyText(String(info.sample_prompt).trim(), copySample, t('Copied ✓', '已复制 ✓'));
            sample.append(pre, copySample);
            body.append(sample);
        }
    }

    async function load(refresh = false) {
        const token = ++requestToken;
        renderLoading(refresh);
        try {
            const info = await fetchLoraInfo(api, name, refresh);
            if (!dialog.isConnected || token !== requestToken) return;
            renderInfo(info);
        } catch (err) {
            if (!dialog.isConnected || token !== requestToken) return;
            renderError(err?.message || t('Could not load LoRA info.', '无法读取 LoRA 信息。'));
        }
    }

    void load(false);
}
