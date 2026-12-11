// Two-cell start and end media picker directly under "Describe your scene".
import { uploadMedia } from './media_upload.js';
import { captureVideoFrame } from './frame_extractor.js';

const el = (tag, cls = null, text = null) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};

const START_FRAME_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="5" x2="3" y2="19"/><rect x="7" y="5" width="14" height="14" rx="2"/><path d="M14 9.5v5M11.5 12h5"/></svg>';
const END_FRAME_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M10 9.5v5M7.5 12h5"/><line x1="21" y1="5" x2="21" y2="19"/></svg>';

export function createStartEndSlots({ node, getMediaNode, extension, syncExtension, t, api }) {
    const container = el('div', 'fv-slots-widget');
    const grid = el('div', 'fv-slots-grid');

    function viewURL(file, type = 'input') {
        if (!file) return '';
        const split = file.lastIndexOf('/');
        return api.apiURL('/view?' + new URLSearchParams({
            filename: file.slice(split + 1),
            subfolder: split < 0 ? '' : file.slice(0, split),
            type,
        }));
    }

    function getRows() {
        const m = getMediaNode?.();
        if (!m) return [];
        const w = m.widgets?.find(w => w.name === 'assets');
        try {
            const arr = JSON.parse(w?.value || '[]');
            return Array.isArray(arr) ? arr : [];
        } catch {
            return [];
        }
    }

    function setRows(rows) {
        const m = getMediaNode?.();
        if (!m) return;
        const w = m.widgets?.find(w => w.name === 'assets');
        if (w) {
            w.value = JSON.stringify(rows);
            m.graph?.change();
            window.dispatchEvent(new CustomEvent('freevideo-media', { detail: m.id }));
        }
    }

    function makeSlot(role, titleText, iconSvg) {
        const slot = el('div', `fv-slot fv-slot-${role}`);
        slot.dataset.role = role;

        // Header
        const header = el('div', 'fv-slot-header');
        const title = el('span', 'fv-slot-title', titleText);
        const clearBtn = el('button', 'fv-slot-clear', '×');
        clearBtn.type = 'button';
        clearBtn.title = t('Clear', '清除');
        clearBtn.hidden = true;
        header.append(title, clearBtn);

        // Body / Dropzone
        const dropzone = el('div', 'fv-slot-dropzone');
        const fileInput = el('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*,video/*';
        fileInput.hidden = true;

        const emptyArea = el('div', 'fv-slot-empty');
        const iconSpan = el('span', 'fv-slot-icon');
        iconSpan.innerHTML = iconSvg;
        const labelSpan = el('span', 'fv-slot-label', t('Choose file', '选择文件'));
        emptyArea.append(iconSpan, labelSpan);

        const previewArea = el('div', 'fv-slot-preview');
        previewArea.hidden = true;
        const img = el('img');
        const video = el('video');
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        const nameBadge = el('span', 'fv-slot-filename');
        previewArea.append(img, video, nameBadge);

        dropzone.append(fileInput, emptyArea, previewArea);
        slot.append(header, dropzone);

        // Click to browse
        dropzone.addEventListener('click', (e) => {
            if (e.target === clearBtn || e.target.closest('.fv-slot-clear')) return;
            fileInput.click();
        });

        // File select
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            fileInput.value = '';
            await handleFile(file);
        });

        // Drag & drop
        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropzone.classList.add('fv-slot-dragover');
        });
        dropzone.addEventListener('dragleave', () => {
            dropzone.classList.remove('fv-slot-dragover');
        });
        dropzone.addEventListener('drop', async (e) => {
            e.preventDefault();
            dropzone.classList.remove('fv-slot-dragover');
            const file = e.dataTransfer?.files?.[0];
            if (!file) return;
            await handleFile(file);
        });

        // Clear
        clearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (role === 'first' && extension?.source) {
                extension.remove();
                syncExtension?.();
            }
            let rows = getRows().filter(r => r.role !== role && !/^frame-\d+\.png$/i.test(r.file || ''));
            setRows(rows);
            updateUI();
        });

        async function handleFile(file) {
            emptyArea.style.opacity = '0.5';
            const isVideo = file.type?.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name);

            // Continuing from video: Native latent continuation with motion inertia!
            // Do NOT extract a static PNG frame!
            if (role === 'first' && isVideo) {
                labelSpan.textContent = t('Loading video…', 'Загрузка видео…');
                try {
                    const videoUrl = URL.createObjectURL(file);
                    const v = document.createElement('video');
                    v.preload = 'metadata';
                    const geom = await new Promise((resolve) => {
                        v.onloadedmetadata = () => resolve({
                            width: v.videoWidth || 1344,
                            height: v.videoHeight || 768,
                            seconds: v.duration || 10,
                            fps: 24
                        });
                        v.onerror = () => resolve({ width: 1344, height: 768, seconds: 10, fps: 24 });
                        v.src = videoUrl;
                    });
                    URL.revokeObjectURL(videoUrl);

                    labelSpan.textContent = t('Uploading…', 'Загрузка…');
                    const res = await uploadMedia(api, file);
                    const fileName = res.name || res.file;

                    // Clean any stale static first frame from rows
                    let rows = getRows().filter(r => r.role !== 'first' && !/^frame-\d+\.png$/i.test(r.file || ''));
                    setRows(rows);

                    if (extension?.enter) {
                        extension.enter({
                            video: fileName,
                            type: 'input',
                            geometry: geom
                        });
                        syncExtension?.();
                    } else {
                        const wContinue = node.widgets?.find(w => w.name === 'continue_from');
                        if (wContinue) {
                            wContinue.value = fileName;
                            node.graph?.change();
                        }
                    }
                } catch (err) {
                    console.error('[FreeVideo] Slot upload error:', err);
                    alert(err.message || 'Upload error');
                } finally {
                    emptyArea.style.opacity = '1';
                    labelSpan.textContent = t('Choose file', '选择文件');
                    updateUI();
                }
                return;
            }

            // Image-to-video for first slot: remove video extension mode if active
            if (role === 'first' && !isVideo && extension?.source) {
                extension.remove();
                syncExtension?.();
            }

            labelSpan.textContent = isVideo ? t('Extracting frame…', 'Извлечение кадра…') : t('Uploading…', 'Загрузка…');
            try {
                let fileToUpload = file;
                let frameMode = null;
                if (isVideo) {
                    frameMode = 'first';
                    const videoUrl = URL.createObjectURL(file);
                    try {
                        fileToUpload = await captureVideoFrame(videoUrl, frameMode);
                    } finally {
                        URL.revokeObjectURL(videoUrl);
                    }
                }
                labelSpan.textContent = t('Uploading…', 'Загрузка…');
                const res = await uploadMedia(api, fileToUpload);
                const fileName = res.name || res.file;
                let rows = getRows().filter(r => r.role !== role && !/^frame-\d+\.png$/i.test(r.file || ''));
                const row = { file: fileName, role, enabled: true };
                if (isVideo) {
                    row.sourceVideo = file.name;
                    row.frame = frameMode;
                }
                rows.push(row);
                setRows(rows);
            } catch (err) {
                console.error('[FreeVideo] Slot upload error:', err);
                alert(err.message || 'Upload error');
            } finally {
                emptyArea.style.opacity = '1';
                labelSpan.textContent = t('Choose file', '选择文件');
                updateUI();
            }
        }

        function setContent(item) {
            if (!item || item.enabled === false) {
                emptyArea.hidden = false;
                previewArea.hidden = true;
                clearBtn.hidden = true;
                slot.classList.remove('fv-slot-filled');
            } else {
                emptyArea.hidden = true;
                previewArea.hidden = false;
                clearBtn.hidden = false;
                slot.classList.add('fv-slot-filled');
                if (item.isContinuation) {
                    if (item.thumbnail) {
                        video.hidden = true;
                        img.hidden = false;
                        img.src = item.thumbnail.startsWith('/') || item.thumbnail.startsWith('data:') ? item.thumbnail : viewURL(item.thumbnail, item.type || 'output');
                    } else {
                        img.hidden = true;
                        video.hidden = false;
                        video.src = viewURL(item.file, item.type || 'output');
                    }
                    const shortName = (item.sourceVideo || item.file).split('/').pop().split('\\').pop();
                    nameBadge.textContent = shortName + ` (${t('continuation', 'инерция видео')})`;
                } else {
                    const isVideo = /\.(mp4|webm|mov|mkv|m4v)$/i.test(item.file);
                    const url = viewURL(item.file);
                    if (isVideo) {
                        img.hidden = true;
                        video.hidden = false;
                        video.src = url;
                    } else {
                        video.hidden = true;
                        img.hidden = false;
                        img.src = url;
                    }
                    const shortName = (item.sourceVideo || item.file).split('/').pop().split('\\').pop();
                    const frameTag = item.frame ? (item.frame === 'last' ? ` (${t('end', 'конец')})` : ` (${t('start', 'начало')})`) : '';
                    nameBadge.textContent = shortName + frameTag;
                }
            }
        }

        return { slot, setContent };
    }

    const slotStart = makeSlot('first', t('Start', '首帧'), START_FRAME_ICON);
    const slotEnd = makeSlot('last', t('End', '尾帧'), END_FRAME_ICON);

    grid.append(slotStart.slot, slotEnd.slot);
    container.append(grid);

    function updateUI() {
        const rows = getRows();
        const extSource = extension?.source;
        if (extSource) {
            slotStart.setContent({
                file: extSource.video,
                type: extSource.type || 'output',
                isContinuation: true,
                sourceVideo: extSource.video,
                thumbnail: extSource.thumbnail || null,
                geometry: extSource.geometry,
                enabled: true
            });
        } else {
            const first = rows.find(r => r.role === 'first' && r.enabled !== false && !/^frame-\d+\.png$/i.test(r.file || ''));
            slotStart.setContent(first);
        }
        const last = rows.find(r => r.role === 'last' && r.enabled !== false && !/^frame-\d+\.png$/i.test(r.file || ''));
        slotEnd.setContent(last);
    }

    window.addEventListener('freevideo-media', updateUI);
    updateUI();

    return {
        element: container,
        refresh: updateUI,
        dispose() {
            window.removeEventListener('freevideo-media', updateUI);
        }
    };
}
