import {isText} from './editor_text_model.js?v=20261210-v72';
import * as model from './editor_model.js?v=20261210-v72';
import {pictureSession} from './editor_picture_session.js?v=20261210-v72';
import {createPreviewPicture} from './editor_preview_picture.js?v=20261210-v72';
import {sourceKey, mediaURL} from './editor_store.js?v=20261210-v72';
import {clipPictureSize, createPictureGuide} from './editor_frame.js?v=20261210-v72';
import {createPlaybackClock} from './editor_transport_model.js';
import {createAudioPreview} from './editor_audio.js?v=20261210-v72';
import {previewSpeed, speedAudioFrame, separateSpeedAudio} from './editor_speed.js?v=20261210-v72';
import {sourceFrame, percent} from './editor_speed_model.js?v=20261210-v72';
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
export function audioSeconds(clip, sourceFrame) {
    // The chain receipt counts samples at 32 kHz, even if the media is 48 kHz.
    return clip.splice ? clip.splice.audio_samples / 32000 + (sourceFrame - clip.splice.frames) / 24 : sourceFrame / 24;
}
export const transportTime = frames => {
    const seconds = Math.floor(Math.max(0, frames) / 24);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

// Only changes to playable audio ask the server again; transport ticks never do.
export const playbackAudioSignature = record => JSON.stringify([record.id, record.tracks.filter(t => t.kind === 'audio').map(track =>
    [track.id, track.clips.map(c => [c.id, c.source, c.start, c.frames, c.in, c.length, c.volume, c.splice])])]);
export function selectAudioChain(chains, track, clip, position, volumePreview = new Map()) {
    const chain = chains.find(c => c.ready && c.audio && c.track === track && c.clips.includes(clip?.id)
        && position >= c.start && position < c.start + c.frames
        && !c.clips.some(id => volumePreview.has(id) && volumePreview.get(id) !== 1));
    return chain ? {chain, seconds: (position - chain.start) / 24 + (chain.offset || 0)} : null;
}
export function createEditorPlayer(host, transport, {state, sources, api, t, error = () => {}, readAudioSamples = null, preservePreview = () => false, prepareAudio = () => true, viewModeState = null}) {
    const frame = el('div', 'fv-ed-picture'); frame.setAttribute('aria-label', t('Video preview', '视频预览'));
    const empty = el('div', 'fv-ed-empty-preview'), pictureIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    pictureIcon.setAttribute('viewBox', '0 0 24 24'); pictureIcon.setAttribute('aria-hidden', 'true');
    const picturePath = document.createElementNS(pictureIcon.namespaceURI, 'path');
    picturePath.setAttribute('d', 'M3 4h18v16H3zM3 16l5-6 5 6 3-4 5 6M15 8h.01'); pictureIcon.append(picturePath);
    empty.append(pictureIcon); frame.append(empty);
    const closePreview = el('button', 'fv-ed-preview-close'); closePreview.type = 'button'; closePreview.hidden = true;
    closePreview.setAttribute('aria-label', t('Close preview', '关闭预览'));
    const closeIcon = document.createElementNS(pictureIcon.namespaceURI, 'svg'), closePath = document.createElementNS(pictureIcon.namespaceURI, 'path');
    closeIcon.setAttribute('viewBox', '0 0 16 16'); closeIcon.setAttribute('aria-hidden', 'true'); closePath.setAttribute('d', 'm4 4 8 8M12 4l-8 8'); closeIcon.append(closePath); closePreview.append(closeIcon); frame.append(closePreview);
    const videoPools = new Map();
    const audio = [];
    const chainAudio = new Map(); // Separate players keep the other track's media slot stable.
    const allVideos = () => [...videoPools.values()].flatMap(pool => pool.slots);
    const allMedia = () => [...allVideos(), ...audio, ...chainAudio.values()];
    const activeVideoElement = () => pictureView?.picture?.video || null;
    const pictureGuide = createPictureGuide(host, frame, {state, t, viewModeState});
    const pictureEdit = pictureSession(state, t);
    const picturePreview = createPreviewPicture(host, frame, {state, t});
    const playButton = el('button', 'fv-ed-play'); playButton.type = 'button'; playButton.title = t('Space', '空格');
    const time = el('span', 'fv-ed-time'); time.setAttribute('aria-live', 'off'); transport.append(playButton, time);
    frame.addEventListener('click', event => {
        if (event.target.closest('.fv-ed-preview-close, .fv-ed-picture-handle, button, .fv-ed-picture-crop-box')) return;
        if (pictureEdit.panelOpen && pictureEdit.selected()) return;
        playing ? pause() : play(false);
    });
    let playing = false, disposed = false, raf = null, clockStart = 0, frameStart = 0, ticking = false, preview = null, previewSize = null, previewProject = null;
    let audioContext = null, textRenderer = null, chains = [], chainSignature = null, chainRequest = null, chainEpoch = 0;
    const failedChains = new Set(), entries = new Map();
    let seekGeneration = 0, forcePosition = false, pictureView = null, processedSound = false;
    const chainSeconds = (chain, position) => Math.max(0, (position - chain.start) / 24 + (chain.offset || 0));
    const playback = createPlaybackClock();
    const gains = new WeakMap(), volumePreview = new Map();
    const audioPreview = createAudioPreview({state, sources, api, volumePreview, readSamples: readAudioSamples, error});
    const clipVolume = clip => volumePreview.get(clip?.id) ?? clip?.volume ?? 1;
    function volume(media, value) {
        // HTMLMediaElement stops at 1. A GainNode implements the record's 0–2 range.
        if (value > 1 || gains.has(media)) {
            try {
                audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
                if (!gains.has(media)) { const source = audioContext.createMediaElementSource(media), gain = audioContext.createGain(); source.connect(gain); gain.connect(audioContext.destination); gains.set(media, gain); }
                media.volume = 1; gains.get(media).gain.value = value; if (playing) audioContext.resume().catch(() => {}); return;
            } catch { /* Browser without Web Audio: retain sound up to unity. */ }
        }
        media.volume = Math.min(1, Math.max(0, value));
    }
    // SwarmUI's /ComfyBackendDirect/view proxy strips HTTP Range / Accept-Ranges headers,
    // which prevents Chromium <video>/<audio> from seeking to arbitrary timestamps.
    // Caching clips locally as blob: URLs gives instant, frame-accurate random-access seeking.
    const blobCache = new Map();
    const BLOB_CACHE_MAX_BYTES = 128 * 1024 * 1024;
    const isDirectBlobOrData = url => !url || /^(?:blob:|data:)/i.test(url);
    function ensureSeekableURL(url) {
        if (isDirectBlobOrData(url)) return Promise.resolve(url);
        const existing = blobCache.get(url);
        if (existing) {
            if (existing.blobUrl) return Promise.resolve(existing.blobUrl);
            if (existing.failed) return Promise.resolve(url);
            return existing.promise;
        }
        const entry = {blobUrl: null, failed: false, promise: null};
        entry.promise = (async () => {
            try {
                const resp = await fetch(url);
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                const acceptRanges = (resp.headers.get('accept-ranges') || '').toLowerCase();
                const contentLength = Number(resp.headers.get('content-length') || 0);
                if (acceptRanges === 'bytes' && contentLength > BLOB_CACHE_MAX_BYTES) {
                    entry.failed = true;
                    return url;
                }
                const blob = await resp.blob();
                if (disposed) return url;
                entry.blobUrl = URL.createObjectURL(blob);
                return entry.blobUrl;
            } catch {
                entry.failed = true;
                return url;
            }
        })();
        blobCache.set(url, entry);
        return entry.promise;
    }
    function warmTimelineBlobs(record) {
        if (disposed || !record?.tracks) return;
        for (const track of record.tracks) {
            for (const clip of (track.clips || [])) {
                if (!clip?.source) continue;
                const meta = sources.get(sourceKey(clip.source));
                if (!meta || meta.missing) continue;
                if (meta.video) void ensureSeekableURL(mediaURL(api, meta.video));
                if (meta.audio && meta.audio !== meta.video) void ensureSeekableURL(mediaURL(api, meta.audio));
            }
        }
    }
    function clampedTarget(media, seconds) {
        const s = Math.max(0, Number(seconds) || 0);
        if (Number.isFinite(media.duration) && media.duration > 0) {
            return Math.min(s, Math.max(0, media.duration - 0.001));
        }
        return s;
    }
    function startMedia(media) {
        if (disposed || media._loadingBlob || !media._editorRunning || !media.paused || media.seeking || media.readyState < 2 || media._editorPlay || media._editorPlayFailed) return;
        const attempt = {url: media.dataset.source}; media._editorPlay = attempt;
        const current = () => !disposed && media._editorRunning && media._editorPlay === attempt && media.dataset.source === attempt.url;
        // A rejected play() is usually an interruption (a seek or load in flight), so the clip
        // holds off for a moment and then tries again; only a source change or stop resets it sooner.
        const rejected = () => {
            if (!current()) return;
            media._editorPlay = null; media._editorPlayFailed = true;
            setTimeout(() => {
                if (disposed || media.dataset.source !== attempt.url) return;
                media._editorPlayFailed = false; startMedia(media);
            }, 120);
        };
        try {
            Promise.resolve(media.play()).then(() => {
                if (!current()) { if (disposed || !media._editorRunning) media.pause(); return; }
                media._editorPlay = null;
            }, rejected);
        } catch { rejected(); }
    }
    function seekMedia(media, url, seconds, running, gain = 1, force = forcePosition) {
        if (media.tagName === 'AUDIO') media.muted ||= playback.rate < 0;
        running = running && playback.rate > 0;
        const changed = media.dataset.source !== url;
        if (changed) {
            stopMedia(media);
            media.dataset.source = url;
            media._editorPlayFailed = false;
            const cached = blobCache.get(url);
            if (isDirectBlobOrData(url) || cached?.blobUrl || cached?.failed) {
                media._loadingBlob = false;
                media.src = cached?.blobUrl || url;
                media.load();
            } else {
                media._loadingBlob = true;
                media.removeAttribute('src');
                ensureSeekableURL(url).then(resolved => {
                    if (disposed || media.dataset.source !== url) return;
                    media._loadingBlob = false;
                    media.src = resolved;
                    media.load();
                });
            }
        }
        if (running && !media._editorRunning) media._editorPlayFailed = false;
        media._editorTime = Math.max(0, seconds); media._editorRunning = running;
        volume(media, gain);
        if (media._loadingBlob) return;
        const target = clampedTarget(media, media._editorTime);
        const drift = Math.abs(media.currentTime - target);
        // Forward speed uses the native media clock. Exact paused/reverse frames
        // and explicit seeks still position precisely; ticks never cancel a seek.
        if (media.readyState >= 1 && (force || !running || !media.seeking)) {
            const threshold = !running ? .001 : (changed || force ? .06 : .35);
            if (drift > threshold) {
                try { media.currentTime = target; } catch {}
            } else if (running && drift > .05) {
                const delta = target - media.currentTime;
                media.playbackRate = Math.max(0.5, Math.min(2.0, (playback.rate || 1) * (delta > 0 ? 1.03 : 0.97)));
            } else if (running) {
                media.playbackRate = playback.rate || 1;
            }
        }
        if (running) startMedia(media); else stopMedia(media);
    }
    function stopMedia(media) { if (!media.paused || media._editorPlay) media.pause(); media._editorPlay = null; media._editorRunning = false; delete media.dataset.audioChain; }
    function metadataHandler(media) {
        media.onloadedmetadata = () => {
            if (disposed || media._loadingBlob) return;
            const target = clampedTarget(media, media._editorTime || 0);
            if (!media.seeking && Math.abs(media.currentTime - target) > .01) {
                try { media.currentTime = target; } catch {}
            }
            startMedia(media);
            if (pictureView?.visibleVideos?.has(media)) showPicture();
        };
        const ready = () => {
            if (disposed || media._loadingBlob) return;
            startMedia(media);
            if (pictureView?.visibleVideos?.has(media)) showPicture();
        };
        media.addEventListener('seeked', ready);
        media.addEventListener('canplay', ready);
        media.addEventListener('loadeddata', ready);
    }
    function makeVideoElement() {
        const video = el('video');
        video.playsInline = true; video.preload = 'auto'; video.controls = false;
        video.setAttribute('aria-hidden', 'true');
        metadataHandler(video);
        return video;
    }
    function getVideoPool(trackId) {
        let pool = videoPools.get(trackId);
        if (!pool) {
            pool = {slots: [makeVideoElement(), makeVideoElement()], active: 0, clipId: null};
            videoPools.set(trackId, pool);
            for (const v of pool.slots) frame.insertBefore(v, closePreview);
        }
        return pool;
    }
    function syncVideoPools(videoTracks) {
        const keep = new Set(videoTracks.map(t => t.id));
        for (const [id, pool] of videoPools) {
            if (keep.has(id)) continue;
            for (const v of pool.slots) {
                stopMedia(v); v.onloadedmetadata = null; v.removeAttribute('src'); delete v.dataset.source; v.load(); v.remove();
            }
            videoPools.delete(id);
        }
        // Keep video elements in ascending track order (v1 bottom, v2+ above) before overlays.
        let cursor = closePreview;
        for (let i = videoTracks.length - 1; i >= 0; i--) {
            const pool = getVideoPool(videoTracks[i].id);
            for (let s = pool.slots.length - 1; s >= 0; s--) {
                const node = pool.slots[s];
                if (node.nextSibling !== cursor) frame.insertBefore(node, cursor);
                cursor = node;
            }
        }
    }
    function getAudioSlot(index) {
        while (audio.length <= index) {
            const node = el('audio'); node.preload = 'auto';
            metadataHandler(node); frame.append(node); audio.push(node);
        }
        return audio[index];
    }
    getVideoPool('v1');
    getAudioSlot(0); getAudioSlot(1);
    function failChain(media) {
        if (disposed || media._chainEpoch !== chainEpoch) return;
        clearTimeout(media._startTimer);
        failedChains.add(media._chain.key);
        stopMedia(media); media.muted = true; media._attempt = null;
        render();
    }
    function chainMedia(chain) {
        if (!chainAudio.has(chain.key)) {
            const media = el('audio'); media.preload = 'auto'; media.muted = true;
            media._chain = chain; media._chainEpoch = chainEpoch;
            media.dataset.preparedChain = chain.key;
            const logicalUrl = mediaURL(api, chain.audio);
            media.dataset.source = logicalUrl;
            const prepared = () => {
                if (disposed || media._chainEpoch !== chainEpoch) return;
                if (!media._editorRunning && !media.seeking) {
                    const target = chainSeconds(chain, state.playhead);
                    if (Math.abs(media.currentTime - target) > .001) {
                        try { media.currentTime = target; } catch {}
                    }
                }
            };
            media.onloadedmetadata = prepared;
            media.onerror = () => failChain(media);
            media.onwaiting = media.onstalled = () => {
                // Once selected, a buffer underrun restores the original path.
                if (media._editorRunning) failChain(media);
            };
            chainAudio.set(chain.key, media); frame.append(media);
            const cached = blobCache.get(logicalUrl);
            if (isDirectBlobOrData(logicalUrl) || cached?.blobUrl || cached?.failed) {
                media.src = cached?.blobUrl || logicalUrl;
                media.load();
            } else {
                ensureSeekableURL(logicalUrl).then(resolved => {
                    if (disposed || media._chainEpoch !== chainEpoch || !chainAudio.has(chain.key)) return;
                    media.src = resolved;
                    media.load();
                });
            }
        }
        return chainAudio.get(chain.key);
    }
    function resetEntries() {
        seekGeneration++; entries.clear();
        for (const media of chainAudio.values()) {
            clearTimeout(media._startTimer);
            stopMedia(media); media.muted = true; media.playbackRate = 1; media._attempt = null;
            const target = chainSeconds(media._chain, state.playhead);
            if (media.readyState >= 1 && Math.abs(media.currentTime - target) > .001) {
                try { media.currentTime = target; } catch {}
            }
        }
    }
    function removeChains() {
        resetEntries();
        for (const media of chainAudio.values()) {
            media.onloadedmetadata = media.onerror = media.onwaiting = media.onstalled = null;
            media.removeAttribute('src'); media.load(); media.remove();
        }
        chainAudio.clear();
    }
    function useChain(joined, track) {
        if (!joined) { entries.delete(track); return null; }
        const {chain, seconds} = joined, media = chainMedia(chain);
        if (!playing) {
            stopMedia(media); media.muted = true; media._editorTime = seconds;
            if (media.readyState >= 1 && !media.seeking && Math.abs(media.currentTime - seconds) > .001) {
                try { media.currentTime = seconds; } catch {}
            }
            // Paused positioning is preparation, never a sound takeover.
            media.dataset.audioChain = chain.key;
            return null;
        }
        let entry = entries.get(track);
        if (!entry || entry.key !== chain.key) {
            entry = {key: chain.key, mode: 'legacy', epoch: chainEpoch, generation: seekGeneration};
            entries.set(track, entry);
            // Lock this passage to originals if data or the seek target is not ready.
            if (media.readyState < 3 || media.seeking || Math.abs(media.currentTime - seconds) > .08) return null;
            entry.mode = 'starting'; media._editorRunning = true; media.muted = true;
            media.dataset.audioChain = chain.key; media._attempt = entry;
            const url = media.dataset.source;
            const current = () => !disposed && playing && entries.get(track) === entry
                && entry.epoch === chainEpoch && entry.generation === seekGeneration
                && media._attempt === entry && media.dataset.source === url;
            const rejected = () => { if (current()) failChain(media); };
            media._startTimer = setTimeout(rejected, 1500);
            try {
                Promise.resolve(media.play()).then(() => {
                    if (!current()) return;
                    const target = chainSeconds(chain, state.playhead);
                    if (media.paused || media.seeking || media.readyState < 3 || Math.abs(media.currentTime - target) > .08) {
                        rejected(); return;
                    }
                    clearTimeout(media._startTimer); entry.mode = 'active'; render();
                }, rejected);
            } catch { rejected(); }
        }
        if (entry.mode !== 'active') return null;
        if (media.paused || media.seeking || media.readyState < 3) { failChain(media); return null; }
        const drift = seconds - media.currentTime;
        // 80 ms triggers gentle clock correction, not a bound on presented A/V.
        // Explicit user seeks reset the entry; normal ticks do not repeatedly seek.
        if (Math.abs(drift) > .25) { failChain(media); return null; }
        media.playbackRate = Math.abs(drift) > .08 ? (drift > 0 ? 1.03 : .97) : 1;
        media.muted = false; media.dataset.audioChain = chain.key;
        return joined;
    }
    function refreshChains() {
        if (!prepareAudio()) return;
        const signature = playbackAudioSignature(state.record);
        if (chainSignature === signature) return;
        chainSignature = signature; chains = []; failedChains.clear(); chainRequest?.abort(); removeChains();
        const epoch = ++chainEpoch;
        if (typeof api.fetchApi !== 'function') return;
        chainRequest = new AbortController();
        // Send the current edit, including unsaved trims; do not wait for autosave.
        api.fetchApi('/freevideo/editor/audio-chains', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({project: model.serialize(state.record)}), signal: chainRequest.signal})
            .then(response => response.ok ? response.json() : null).then(value => {
                if (disposed || epoch !== chainEpoch) return;
                chains = Array.isArray(value?.chains) ? value.chains : [];
                // Preload independently of selection; a late response never takes
                // over a passage which started with the original sound.
                for (const chain of chains) if (chain.ready && chain.audio) {
                    chainMedia(chain);
                    if (playing && state.playhead >= chain.start && state.playhead < chain.start + chain.frames)
                        entries.set(chain.track, {key: chain.key, mode: 'legacy'});
                }
                render();
            }).catch(() => { /* Missing route, cancellation or preparation failure: ordinary playback. */ });
    }
    function located(record, position) {
        // The model owns which content covers the frame. Normalize its query rows.
        const value = model.at(record, position);
        const rows = Array.isArray(value) ? value : Object.entries(value || {}).map(([track, row]) => ({track, ...row}));
        const result = new Map();
        for (const row of rows) {
            if (!row) continue;
            const track = row.track?.id || row.track || row.trackId;
            const clip = row.clip || (row.id ? row : null);
            if (clip) result.set(track, {clip, frame: row.frame ?? row.sourceFrame ?? clip.in + position - clip.start});
        }
        return result;
    }
    function showPicture() {
        if (disposed || !pictureView) return;
        const {guide, picture, visibleVideos} = pictureView, video = picture.video;
        pictureGuide.update(guide);
        // Keep the outgoing decoded picture while an incoming part is loading
        // or seeking. Its slot is recycled only after the new picture is shown.
        if (picture.clip && picture.playing && !picture.preview && video && (video.seeking && video.readyState < 2)) return;
        for (const v of allVideos()) {
            const show = !!picture.clip && visibleVideos.has(v);
            v.classList.toggle('fv-ed-visible', show);
            if (!show) v.removeAttribute('style');
        }
        picturePreview.update(picture);
    }
    function render() {
        if (disposed) return;
        refreshChains();
        // The total is what export writes (picture and sound); text past it is not exported.
        const record = state.record, position = state.playhead, total = model.exportFrames(record);
        warmTimelineBlobs(record);
        const hasContent = record.tracks.some(track => track.clips.some(clip => clip.source || isText(clip)));
        empty.hidden = hasContent || preview?.tagName === 'VIDEO'; frame.dataset.empty = String(!empty.hidden);
        playButton.disabled = !total || !hasContent;
        time.textContent = `${transportTime(position)} / ${transportTime(total)}`;
        transport.dataset.rate = String(playing ? playback.rate : 0);
        if (playButton.dataset.playing !== String(playing)) {
            playButton.dataset.playing = String(playing);
            const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); glyph.setAttribute('viewBox', '0 0 16 16'); glyph.setAttribute('aria-hidden', 'true'); glyph.style.width = glyph.style.height = '16px';
            const path = document.createElementNS(glyph.namespaceURI, 'path'); path.setAttribute('d', playing ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'm5 3 8 5-8 5z'); path.setAttribute('fill', 'currentColor'); glyph.append(path); playButton.replaceChildren(glyph);
        }
        playButton.setAttribute('aria-label', playing ? t('Pause', '暂停') : t('Play', '播放'));
        const shown = Math.min(position, Math.max(0, model.duration(record) - 1));
        const map = located(record, shown);
        const videoTracks = record.tracks.filter(track => track.kind === 'video');
        const audioTrackIds = new Set(record.tracks.filter(track => track.kind === 'audio').map(track => track.id));
        syncVideoPools(videoTracks);
        const activeLayers = [];
        for (const vt of videoTracks) {
            const row = map.get(vt.id);
            const src = row?.clip?.source && sources.get(sourceKey(row.clip.source));
            if (src?.video && !src.missing) {
                activeLayers.push({trackId: vt.id, row, clip: row.clip, source: src, onPlayhead: true, video: null});
            }
        }
        if (!playing) {
            const editTarget = pictureEdit.draft ? model.find(record, pictureEdit.draft.id)
                : (!activeLayers.length && pictureEdit.panelOpen ? pictureEdit.selected() : null);
            if (editTarget?.source && !activeLayers.some(layer => layer.clip.id === editTarget.id)) {
                const editSrc = sources.get(sourceKey(editTarget.source));
                const editTrack = videoTracks.find(t => t.clips.some(c => c.id === editTarget.id));
                if (editSrc?.video && !editSrc.missing && editTrack) {
                    const row = {clip: editTarget, frame: editTarget.in + Math.max(0, Math.min(editTarget.frames - 1, shown - editTarget.start))};
                    const replaced = activeLayers.findIndex(layer => layer.trackId === editTrack.id);
                    const entry = {trackId: editTrack.id, row, clip: editTarget, source: editSrc, onPlayhead: false, video: null};
                    if (replaced >= 0) activeLayers[replaced] = entry;
                    else activeLayers.push(entry);
                }
            }
        }
        const selectedVideo = pictureEdit.selected();
        let primaryLayer = null;
        if (!playing && pictureEdit.draft) {
            primaryLayer = activeLayers.find(layer => layer.clip.id === pictureEdit.draft.id) || activeLayers.at(-1) || null;
        } else if (selectedVideo && activeLayers.some(layer => layer.clip.id === selectedVideo.id)) {
            primaryLayer = activeLayers.find(layer => layer.clip.id === selectedVideo.id);
        } else {
            primaryLayer = activeLayers.at(-1) || null;
        }
        const clip = primaryLayer?.clip || null;
        const hasPicture = !!primaryLayer;
        const anyVideoSource = videoTracks.some(track => track.clips.some(c => c.source));
        const fallbackSize = record.size_mode === 'fixed' || anyVideoSource ? record : {width: 1344, height: 768};
        const multiLayer = activeLayers.length > 1;
        const primarySize = hasPicture && clipPictureSize(clip, sources);
        const guide = {size: previewSize || (multiLayer ? {width: record.width, height: record.height} : primarySize) || fallbackSize, record, clip,
            preview: !!preview, playing};
        const activeByTrack = new Map(activeLayers.map(layer => [layer.trackId, layer]));
        const visibleVideos = new Set();
        for (const vt of videoTracks) {
            const pool = getVideoPool(vt.id);
            const layer = activeByTrack.get(vt.id);
            if (!layer) {
                pool.clipId = null;
                pool.slots.forEach(video => { video.classList.remove('fv-ed-visible'); stopMedia(video); });
                continue;
            }
            const url = mediaURL(api, layer.source.video);
            if (pool.clipId !== layer.clip.id) {
                if (pool.clipId !== null || pool.slots[1 - pool.active].dataset.source === url) pool.active = 1 - pool.active;
                pool.clipId = layer.clip.id;
            }
            layer.video = pool.slots[pool.active];
            visibleVideos.add(layer.video);
            pool.slots.forEach((value, index) => { if (index !== pool.active) stopMedia(value); });
        }
        const processedAudio = audioPreview.render({record, position, playing: playing && playback.rate > 0, playbackRate: playback.rate});
        processedSound = !!processedAudio;
        // The joined sound is the plain forward path only: sound edits, changed speed and
        // backward playback keep their own routes and the original sound.
        const plainSpeed = id => !separateSpeedAudio(model.find(record, id));
        const availableChains = processedAudio || playback.rate !== 1 ? [] : chains.filter(c => !failedChains.has(c.key) && c.clips.every(plainSpeed));
        const selected = new Map([...map].filter(([track]) => audioTrackIds.has(track)).map(([track, row]) =>
            [track, useChain(selectAudioChain(availableChains, track, row.clip, position, volumePreview), track)]));
        const carriedAudioIds = new Set();
        for (const layer of activeLayers) {
            const linked = [...map.entries()].find(([tid, row]) => audioTrackIds.has(tid) && row.clip.id === layer.clip.link)?.[1] || null;
            const linkedChain = linked && [...selected.values()].some(value => value?.chain.clips.includes(linked.clip.id));
            const originalSeparate = processedAudio || !!linked?.clip.splice || separateSpeedAudio(linked?.clip);
            const separate = originalSeparate || linkedChain;
            const video = layer.video, speedPlayback = previewSpeed(video, layer.clip, playing, linked?.clip);
            const carry = !!linked && !separate && playback.rate >= 0 && !speedPlayback.muted && layer.onPlayhead;
            video.muted = !carry;
            if (carry) carriedAudioIds.add(linked.clip.id);
            video._timelineClip = layer.clip;
            delete video.dataset.preparedClip;
            seekMedia(video, mediaURL(api, layer.source.video), (layer.row.frame + (playing && playback.rate > 0 ? 0 : .5)) / 24, speedPlayback.running && layer.onPlayhead, clipVolume(linked?.clip));
        }
        const primaryLayerIndex = primaryLayer ? activeLayers.indexOf(primaryLayer) : -1;
        const extraLayers = multiLayer ? activeLayers.filter(layer => layer !== primaryLayer).map(layer => ({
            clip: layer.clip,
            size: clipPictureSize(layer.clip, sources) || {width: layer.video.videoWidth || record.width, height: layer.video.videoHeight || record.height},
            video: layer.video,
        })) : [];
        pictureView = {
            guide,
            visibleVideos,
            picture: {
                clip: hasPicture ? clip : null,
                size: primarySize,
                video: primaryLayer?.video || null,
                preview: !!preview,
                playing,
                forceOutput: multiLayer,
                hasUnderlay: primaryLayerIndex > 0,
                extraLayers,
            },
        };
        showPicture();
        let slot = 0;
        const usedChains = new Set();
        for (const [track, row] of map) {
            if (processedAudio) break;
            if (isText(row.clip) || !audioTrackIds.has(track)) continue;
            const metadata = sources.get(sourceKey(row.clip.source));
            if (!metadata || metadata.missing) continue;
            const carriedByVideo = carriedAudioIds.has(row.clip.id);
            const joined = selected.get(track);
            if (joined) {
                usedChains.add(joined.chain.key);
                // Reserve precisely the slot this row used before joining.
                if (!carriedByVideo && metadata.audio) stopMedia(getAudioSlot(slot++));
                continue;
            }
            if (carriedByVideo) continue;
            const url = mediaURL(api, metadata.audio); if (!url) continue;
            const media = getAudioSlot(slot++), speed = previewSpeed(media, row.clip, playing); delete media.dataset.audioChain; media.muted = speed.muted;
            media._timelineClip = row.clip;
            seekMedia(media, url, audioSeconds(row.clip, speedAudioFrame(row.clip, shown - row.clip.start)), speed.running, clipVolume(row.clip));
        }
        while (slot < audio.length) stopMedia(audio[slot++]);
        for (const [key, media] of chainAudio) if (!usedChains.has(key)) {
            if (media._attempt && entries.get(media._chain.track) === media._attempt && media._attempt.mode === 'starting') continue;
            const pausedSelection = !playing && availableChains.some(c => c.key === key
                && selectAudioChain([c], c.track, map.get(c.track)?.clip, position, volumePreview));
            stopMedia(media); media.muted = true;
            if (pausedSelection) media.dataset.audioChain = key;
        }
        for (const vt of videoTracks) {
            const pool = getVideoPool(vt.id);
            const curLayer = activeByTrack.get(vt.id);
            const next = vt.clips.find(value => value.start >= (curLayer ? curLayer.clip.start + curLayer.clip.frames : position) && value.source);
            const metadata = next && sources.get(sourceKey(next.source));
            if (metadata?.video && !metadata.missing && (!curLayer || curLayer.video.matches('.fv-ed-visible'))) {
                const idle = pool.slots[1 - pool.active]; idle.muted = true;
                const url = mediaURL(api, metadata.video), seconds = sourceFrame(next, 0) / 24;
                const prepared = JSON.stringify([next.id, url, seconds]);
                if (idle.dataset.preparedClip !== prepared) {
                    seekMedia(idle, url, seconds, false, 1, true); idle.dataset.preparedClip = prepared;
                }
            }
        }
        textRenderer?.();
        forcePosition = false;
    }
    function mediaFrame() {
        // Edited sound and reverse playback retain their existing clocks. For
        // native forward playback, track the emitted media clock when actively playing.
        if (playback.rate !== 1 || processedSound) return null;
        const usable = media => media._editorRunning && !media._loadingBlob && !media.error && !media._editorPlayFailed && typeof media.duration === 'number';
        const ready = media => media.readyState >= 2 && !media.seeking && (!media.paused || media.ended)
            && (Math.abs(media.currentTime - (media._editorTime || 0)) <= 1.0 || (media._editorTime || 0) >= media.duration);
        for (const media of chainAudio.values()) if (usable(media) && ['starting', 'active'].includes(media._attempt?.mode)
            && entries.get(media._chain.track) === media._attempt && ready(media))
            return media.ended ? media._chain.start + media._chain.frames
                : media._chain.start + (media.currentTime - (media._chain.offset || 0)) * 24;
        const primaryVideo = activeVideoElement();
        const original = [...audio.filter(media => !media.muted), ...(primaryVideo ? [primaryVideo] : [])];
        for (const media of original) {
            const clip = media._timelineClip;
            if (!usable(media) || !clip || clip.reverse) continue;
            // A shortened proxy or stale duration receipt must not pin the
            // transport forever beyond the media's physical end.
            if (media._editorTime >= media.duration && media.currentTime < media._editorTime - .001) return null;
            if (!ready(media)) continue;
            const start = media.tagName === 'AUDIO' ? audioSeconds(clip, clip.in) : clip.in / 24;
            if (start < 0) continue;
            const position = clip.start + ((media.currentTime - start) * 24 - (clip.speed_phase || 0) / 100) / (percent(clip) / 100);
            return media.ended && position < clip.start + clip.frames - .01 ? null : position;
        }
        return null;
    }
    let bufferWaitSince = 0;
    function tick(now) {
        if (!playing || disposed) return;
        const activeVideo = activeVideoElement();
        const waitingForMedia = playback.rate === 1 && !processedSound && activeVideo && activeVideo._editorRunning
            && !activeVideo.error && !activeVideo._editorPlayFailed
            && (activeVideo._loadingBlob || activeVideo.seeking || (activeVideo.paused && !activeVideo.ended && activeVideo.readyState < 3));
        if (waitingForMedia) {
            if (!bufferWaitSince) bufferWaitSince = now;
            if (now - bufferWaitSince < 1500) {
                clockStart = now;
                frameStart = state.playhead;
                playback.reset(clockStart, frameStart);
                startMedia(activeVideo);
                raf = requestAnimationFrame(tick);
                return;
            }
        } else {
            bufferWaitSince = 0;
        }
        const emitted = mediaFrame();
        if (emitted !== null && Number.isFinite(emitted) && Math.abs(emitted - state.playhead) <= 12) {
            clockStart = now;
            frameStart = Math.max(state.playhead, Math.floor(emitted + .0001));
            playback.reset(clockStart, frameStart);
        }
        const total = model.exportFrames(state.record), {frame: position, stop} = playback.advance(now, total);
        const target = stop && playback.rate > 0 && !playback.range ? Math.max(0, total - 1) : position;
        // A loop that starts over is a jump like a user's: the joined sound and the clock start again from there.
        const previous = state.playhead, start = Math.min(total, playback.range?.start ?? 0), end = Math.min(total, playback.range?.end ?? total);
        const raw = frameStart + Math.floor(Math.max(0, now - clockStart) * 24 / 1000) * playback.rate;
        const wrapped = playback.loop && end > start && (playback.rate > 0 ? raw >= end : raw < start);
        ticking = !wrapped && (target - previous) * playback.rate >= 0; state.seek(target); ticking = false;
        if (wrapped && target === previous) {
            resetEntries(); forcePosition = true; render(); clockStart = performance.now(); frameStart = target; playback.reset(clockStart, frameStart);
        }
        if (stop) { pause(); return; }
        raf = requestAnimationFrame(tick);
    }
    const pictureLayout = record => JSON.stringify([record.width, record.height, record.tracks, record.replacements]);
    function clearPreview() { if (preview) { preview.onended = null; preview.pause(); preview.removeAttribute('src'); preview.load(); preview.remove(); preview = null; } previewSize = previewProject = null; closePreview.hidden = true; }
    closePreview.onclick = () => { clearPreview(); render(); };
    function play(isRange = false) {
        if (disposed || playing || playButton.disabled) return;
        clearPreview();
        if (!isRange) playback.range = null;
        const total = model.exportFrames(state.record), restart = !playback.range && !playback.loop && playback.rate > 0 && state.playhead >= Math.max(0, total - 1);
        state.seek(playback.begin(restart ? 0 : state.playhead, total));
        bufferWaitSince = 0;
        resetEntries(); playing = true; frameStart = state.playhead; forcePosition = true; render();
        // Preview preparation can include a decode and layout. Start the clock
        // after that work so its cost is not charged as already-played frames.
        clockStart = performance.now(); raf = requestAnimationFrame(tick);
        playback.reset(clockStart, frameStart);
    }
    function pause() { playing = false; bufferWaitSince = 0; playback.rate = 1; resetEntries(); forcePosition = true; cancelAnimationFrame(raf); allMedia().forEach(stopMedia); render(); }
    playButton.onclick = () => playing ? pause() : play(false);
    const unsubscribe = state.subscribe(event => {
        if (event.type === 'selection') {
            if (pictureEdit.panelOpen && pictureEdit.selected()) clearPreview();
            render();
            return;
        }
        if (event.type !== 'playhead' && event.type !== 'record') return;
        if (preview && preservePreview()) previewProject = pictureLayout(state.record);
        else if (event.type === 'playhead' || previewProject !== pictureLayout(state.record)) clearPreview();
        if (!ticking) { bufferWaitSince = 0; resetEntries(); forcePosition = true; }
        if (playing && !ticking) frameStart = state.playhead;
        render();
        if (playing && !ticking) { clockStart = performance.now(); playback.reset(clockStart, frameStart); }
    });
    const stopPictureEdit = pictureEdit.subscribe(() => {
        // Draft geometry updates in picturePreview; only a changed preview part
        // needs media routing, otherwise slider/crop movement would re-seek video.
        const currentClipId = pictureView?.picture?.clip?.id || null;
        const draftId = pictureEdit.draft?.id || null;
        const selectedId = pictureEdit.panelOpen ? pictureEdit.selected()?.id || null : null;
        if (preview && pictureEdit.panelOpen && pictureEdit.selected()) { clearPreview(); render(); }
        else if (draftId && draftId !== currentClipId) render();
        else if (!draftId && selectedId && !currentClipId) render();
    });
    render();
    return {element: frame, playback, picturePreview, play, pause, toggle: (isRange = false) => playing ? pause() : play(isRange), refresh: render,
        clearPreview() { clearPreview(); render(); },
        get playing() { return playing; },
        setTextRenderer(callback) { textRenderer = callback; },
        previewVolume(id, value) { volumePreview.set(id, value); render(); },
        clearVolumePreview() { volumePreview.clear(); render(); },
        async previewSource(source) {
            if (disposed) return;
            const previousSize = previewSize || {width: state.record.width, height: state.record.height};
            pause(); clearPreview(); const metadata = sources.get(sourceKey(source)); if (!metadata?.video && !metadata?.audio) { render(); return; }
            const targetPreview = el(metadata.video ? 'video' : 'audio', 'fv-ed-source-preview'); targetPreview.controls = true; targetPreview.playsInline = true;
            preview = targetPreview;
            if (metadata.video && Number.isFinite(metadata.width) && Number.isFinite(metadata.height) && metadata.width >= 2 && metadata.height >= 2)
                previewSize = {width: metadata.width, height: metadata.height};
            else if (!metadata.video) previewSize = previousSize;
            previewProject = pictureLayout(state.record);
            targetPreview.onended = () => { clearPreview(); render(); };
            frame.append(targetPreview); closePreview.hidden = false; render();
            const logicalUrl = mediaURL(api, metadata.video || metadata.audio);
            const resolvedUrl = await ensureSeekableURL(logicalUrl);
            if (disposed || preview !== targetPreview) return;
            targetPreview.src = resolvedUrl;
            targetPreview.play().catch(() => {});
        },
        dispose() { disposed = true; playing = false; chainRequest?.abort(); removeChains(); cancelAnimationFrame(raf); unsubscribe(); stopPictureEdit(); clearPreview(); audioPreview.dispose();
            allMedia().forEach(media => { media.pause(); media.onloadedmetadata = media.onerror = null; media.removeAttribute('src'); delete media.dataset.source; media.load(); media.remove(); });
            for (const entry of blobCache.values()) { if (entry.blobUrl) try { URL.revokeObjectURL(entry.blobUrl); } catch {} }
            blobCache.clear();
            playButton.onclick = closePreview.onclick = null; picturePreview.dispose(); pictureGuide.dispose(); audioContext?.close().catch(() => {}); },
    };
}
