// Utilitas UI Terpusat (Fullscreen, Toast, Medali, Modal Non-Blocking, Validasi URL)
(function (global) {
    function toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else {
            document.exitFullscreen().catch(() => {});
        }
    }

    function showToast(elementId, message, durationMs = 2500) {
        const toast = document.getElementById(elementId);
        if (!toast) return;
        toast.textContent = message;
        toast.classList.add('tampil');
        clearTimeout(toast._toastTimer);
        toast._toastTimer = setTimeout(() => toast.classList.remove('tampil'), durationMs);
    }

    function getRankMedal(rank) {
        if (rank === 1) return '🥇';
        if (rank === 2) return '🥈';
        if (rank === 3) return '🥉';
        return `#${rank}`;
    }

    function isSafeImageUrl(url) {
        const val = String(url || '').trim();
        if (!val) return false;
        if (val.startsWith('/images/') && !val.includes('..') && !val.includes('\\')) {
            return true;
        }
        try {
            const parsed = new URL(val);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }

    function createDialogController(overlayId) {
        const overlay = document.getElementById(overlayId);
        const titleEl = overlay ? overlay.querySelector('[data-dialog-title]') : null;
        const msgEl = overlay ? overlay.querySelector('[data-dialog-message]') : null;
        const inputEl = overlay ? overlay.querySelector('[data-dialog-input]') : null;
        const btnCancel = overlay ? overlay.querySelector('[data-dialog-cancel]') : null;
        const btnOk = overlay ? overlay.querySelector('[data-dialog-ok]') : null;

        let activeResolve = null;

        function close(value) {
            if (!overlay) return;
            overlay.classList.add('layar_sembunyi');
            const resolver = activeResolve;
            activeResolve = null;
            if (resolver) resolver(value);
        }

        if (overlay) {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) close(null);
            });
            document.addEventListener('keydown', (e) => {
                if (!activeResolve) return;
                if (e.key === 'Escape') close(null);
                else if (e.key === 'Enter' && inputEl && !inputEl.classList.contains('layar_sembunyi')) {
                    e.preventDefault();
                    close(inputEl.value);
                }
            });
        }
        if (btnCancel) btnCancel.addEventListener('click', () => close(null));
        if (btnOk) {
            btnOk.addEventListener('click', () => {
                if (inputEl && !inputEl.classList.contains('layar_sembunyi')) {
                    close(inputEl.value);
                } else {
                    close(true);
                }
            });
        }

        function openDialog({ title, message, mode = 'alert', defaultValue = '', okText = 'OK', okClass = 'tombol tombol_mulai', placeholder = '' }) {
            if (!overlay) return Promise.resolve(mode === 'prompt' ? defaultValue : true);
            if (activeResolve) close(null);

            return new Promise((resolve) => {
                activeResolve = resolve;
                if (titleEl) titleEl.textContent = title || 'Informasi';
                if (msgEl) msgEl.textContent = message || '';

                if (inputEl) {
                    if (mode === 'prompt') {
                        inputEl.classList.remove('layar_sembunyi');
                        inputEl.value = defaultValue;
                        inputEl.placeholder = placeholder;
                    } else {
                        inputEl.classList.add('layar_sembunyi');
                        inputEl.value = '';
                    }
                }

                if (btnCancel) {
                    btnCancel.classList.toggle('layar_sembunyi', mode === 'alert');
                }
                if (btnOk) {
                    btnOk.textContent = okText;
                    btnOk.className = okClass;
                }

                overlay.classList.remove('layar_sembunyi');
                if (mode === 'prompt' && inputEl) {
                    inputEl.focus();
                    inputEl.select();
                } else if (btnOk) {
                    btnOk.focus();
                }
            });
        }

        return {
            alert: (message, title = 'Informasi') => openDialog({ title, message, mode: 'alert', okText: 'Mengerti' }),
            confirm: (message, { title = 'Konfirmasi', okText = 'Ya, Lanjutkan', danger = false } = {}) =>
                openDialog({
                    title,
                    message,
                    mode: 'confirm',
                    okText,
                    okClass: danger ? 'tombol tombol_berhenti' : 'tombol tombol_mulai'
                }).then(Boolean),
            prompt: (message, { title = 'Masukkan Nilai', defaultValue = '', placeholder = '', okText = 'Simpan' } = {}) =>
                openDialog({
                    title,
                    message,
                    mode: 'prompt',
                    defaultValue,
                    placeholder,
                    okText,
                    okClass: 'tombol tombol_tambah'
                })
        };
    }

    const THEME_STORAGE_KEY = 'kahoot_theme';

    function isProjectorTheme() {
        return localStorage.getItem(THEME_STORAGE_KEY) === 'projector';
    }

    function applyContrastTheme(onThemeChange) {
        const active = isProjectorTheme();
        document.body.classList.toggle('theme-projector', active);
        document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
            const compact = btn.getAttribute('data-theme-compact') === '1';
            btn.textContent = active
                ? (compact ? '☀️ Proyektor' : '☀️ Kontras Proyektor: ON')
                : (compact ? '🌙 Standar' : '🌙 Kontras Proyektor: OFF');
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.classList.toggle('aktif', active);
        });
        if (typeof onThemeChange === 'function') onThemeChange(active);
        return active;
    }

    function initContrastTheme(onThemeChange) {
        applyContrastTheme(onThemeChange);
        document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
            if (btn._themeBound) return;
            btn._themeBound = true;
            btn.addEventListener('click', () => {
                const next = !isProjectorTheme();
                localStorage.setItem(THEME_STORAGE_KEY, next ? 'projector' : 'default');
                applyContrastTheme(onThemeChange);
            });
        });
        global.addEventListener('storage', (e) => {
            if (e.key === THEME_STORAGE_KEY) {
                applyContrastTheme(onThemeChange);
            }
        });
    }

    global.KahootUI = {
        toggleFullscreen,
        showToast,
        getRankMedal,
        isSafeImageUrl,
        createDialogController,
        isProjectorTheme,
        initContrastTheme
    };
})(window);
