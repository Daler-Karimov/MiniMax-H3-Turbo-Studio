/**
 * Real-time storage synchronization client for FreeVideo.
 * Bridges Studio, Edit mode, Creations dialog, SwarmUI History, and ComfyUI Assets
 * across tabs, windows, and iframes without requiring page refreshes.
 */

export function notifySwarmHistory() {
    try {
        if (window.parent && window.parent !== window && window.parent.imageHistoryBrowser) {
            if (typeof window.parent.imageHistoryBrowser.refresh === 'function') {
                window.parent.imageHistoryBrowser.refresh();
            } else if (typeof window.parent.imageHistoryBrowser.lightRefresh === 'function') {
                window.parent.imageHistoryBrowser.lightRefresh();
            }
        }
    } catch (e) {}

    try {
        if (window.imageHistoryBrowser) {
            if (typeof window.imageHistoryBrowser.refresh === 'function') {
                window.imageHistoryBrowser.refresh();
            } else if (typeof window.imageHistoryBrowser.lightRefresh === 'function') {
                window.imageHistoryBrowser.lightRefresh();
            }
        }
    } catch (e) {}
}

export function broadcastStorageSync(eventData) {
    if (!eventData || typeof eventData !== 'object') return;
    const payload = {
        ...eventData,
        _timestamp: Date.now()
    };

    // 1. BroadcastChannel across all iframes and browser tabs on this origin
    try {
        if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('freevideo_storage_sync');
            bc.postMessage(payload);
            setTimeout(() => { try { bc.close(); } catch (e) {} }, 100);
        }
    } catch (e) {}

    // 2. localStorage event across independent browser windows/tabs
    try {
        localStorage.setItem('freevideo_storage_sync_event', JSON.stringify(payload));
    } catch (e) {}

    // 3. Local CustomEvents for in-window components
    try {
        if (payload.action === 'deleted') {
            window.dispatchEvent(new CustomEvent('freevideo-library-deleted', { detail: payload }));
            if (window.parent && window.parent !== window) {
                window.parent.dispatchEvent(new CustomEvent('freevideo-library-deleted', { detail: payload }));
            }
        } else if (payload.action === 'created') {
            window.dispatchEvent(new CustomEvent('freevideo-result', { detail: { value: { video: payload.video } } }));
            if (window.parent && window.parent !== window) {
                window.parent.dispatchEvent(new CustomEvent('freevideo-result', { detail: { value: { video: payload.video } } }));
            }
        }
    } catch (e) {}

    // 4. Notify SwarmUI History browser
    notifySwarmHistory();
}

export function subscribeStorageSync(callback) {
    if (typeof callback !== 'function') return () => {};

    let bc = null;
    try {
        if (typeof BroadcastChannel !== 'undefined') {
            bc = new BroadcastChannel('freevideo_storage_sync');
            bc.onmessage = ev => {
                if (ev?.data) {
                    notifySwarmHistory();
                    callback(ev.data);
                }
            };
        }
    } catch (e) {}

    const onStorage = ev => {
        if (ev.key === 'freevideo_storage_sync_event' && ev.newValue) {
            try {
                const data = JSON.parse(ev.newValue);
                notifySwarmHistory();
                callback(data);
            } catch (e) {}
        }
    };
    window.addEventListener('storage', onStorage);

    return () => {
        if (bc) {
            try { bc.close(); } catch (e) {}
        }
        window.removeEventListener('storage', onStorage);
    };
}
