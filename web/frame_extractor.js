// Helper to extract a single video frame as a PNG file blob from a video URL in the browser
export async function captureVideoFrame(videoUrl, timeSeconds = 0) {
    if (!videoUrl) throw new Error('No video URL provided');
    return new Promise((resolve, reject) => {
        const v = document.createElement('video');
        v.preload = 'auto';
        v.muted = true;
        v.playsInline = true;

        let settled = false;
        const done = (err, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            v.onloadedmetadata = null;
            v.onseeked = null;
            v.onerror = null;
            v.oncanplay = null;
            try { v.pause(); v.removeAttribute('src'); v.load(); } catch {}
            v.remove();
            if (err) reject(err);
            else resolve(result);
        };

        const timeout = setTimeout(() => {
            done(new Error(`Video frame capture timed out for ${videoUrl}`));
        }, 12000);

        v.onerror = () => {
            done(new Error(`Failed to load video for frame capture: ${v.error?.message || 'unknown error'}`));
        };

        const extractFrame = () => {
            try {
                const width = v.videoWidth || 1344;
                const height = v.videoHeight || 768;
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(v, 0, 0, width, height);
                canvas.toBlob(blob => {
                    if (!blob) {
                        done(new Error('Failed to create frame blob from canvas'));
                        return;
                    }
                    const file = new File([blob], `frame-${Date.now()}.png`, { type: 'image/png' });
                    done(null, file);
                }, 'image/png');
            } catch (err) {
                done(err);
            }
        };

        v.onloadedmetadata = () => {
            const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
            let targetTime = 0;
            if (timeSeconds === 'last') {
                targetTime = Math.max(0, duration - 0.15);
            } else if (timeSeconds === 'first') {
                targetTime = 0;
            } else if (typeof timeSeconds === 'number') {
                targetTime = Math.max(0, Math.min(timeSeconds, Math.max(0, duration - 0.15)));
            }

            // If we are already at targetTime (e.g. 0), extract immediately once data is ready
            if (Math.abs(v.currentTime - targetTime) < 0.05) {
                if (v.readyState >= 2) {
                    extractFrame();
                } else {
                    v.oncanplay = () => extractFrame();
                }
            } else {
                let seekFired = false;
                v.onseeked = () => {
                    seekFired = true;
                    if (v.readyState >= 2) {
                        extractFrame();
                    } else {
                        v.oncanplay = () => extractFrame();
                    }
                };
                // Fallback in case seeked doesn't fire within 3s
                setTimeout(() => {
                    if (!seekFired && !settled) {
                        if (v.readyState >= 2) extractFrame();
                        else v.oncanplay = () => extractFrame();
                    }
                }, 3000);
                v.currentTime = targetTime;
            }
        };

        v.src = videoUrl;
        v.load();
    });
}
