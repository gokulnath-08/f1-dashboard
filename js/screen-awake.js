(() => {
    const button = document.getElementById('screen-awake-toggle');
    const status = document.getElementById('screen-awake-status');
    if (!button || !status) return;

    const mobileQuery = window.matchMedia('(hover: none) and (pointer: coarse), (max-width: 768px)');
    const isMobileDevice = () => mobileQuery.matches || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    let enabled = false;
    let lock = null;
    let pending = false;
    try { enabled = localStorage.getItem('f1-screen-awake') === 'on'; } catch {}

    function update(message) {
        button.setAttribute('aria-pressed', String(enabled));
        status.textContent = message;
    }

    async function acquire() {
        if (!isMobileDevice() || !enabled || pending || (lock && !lock.released) || document.hidden) return;
        pending = true;
        update('Requesting…');
        try {
            const acquired = await navigator.wakeLock.request('screen');
            if (!enabled || document.hidden) {
                await acquired.release();
                return;
            }
            lock = acquired;
            update('Screen awake');
            acquired.addEventListener('release', () => {
                if (lock !== acquired) return;
                lock = null;
                if (enabled) update('Paused · toggle to retry');
            }, { once: true });
        } catch {
            if (enabled) update('Unavailable · toggle to retry');
        } finally {
            pending = false;
        }
    }

    if (!window.isSecureContext || !navigator.wakeLock) {
        button.disabled = true;
        update(window.isSecureContext ? 'Unsupported in this browser' : 'Open the HTTPS dashboard on Android');
        return;
    }

    button.addEventListener('click', () => {
        enabled = !enabled;
        try { localStorage.setItem('f1-screen-awake', enabled ? 'on' : 'off'); } catch {}
        if (enabled) {
            acquire();
        } else {
            const previous = lock;
            lock = null;
            if (previous) previous.release().catch(() => {});
            update('Off');
        }
    });
    document.addEventListener('visibilitychange', acquire);
    window.addEventListener('pageshow', acquire);
    update('Off');
    acquire();
})();
