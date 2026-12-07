// Modul Audio Terpusat: Sound Effect (Web Audio API) + Musik Latar (Folder /music)
(function (global) {
    function createSoundEngine(storageKey = 'kahoot_sfx_enabled') {
        // Migrasi halus dari key lama 'kahoot_sound' jika belum ada setting SFX terpisah
        const stored = localStorage.getItem(storageKey);
        const legacy = storageKey === 'kahoot_sfx_enabled' ? localStorage.getItem('kahoot_sound') : null;
        let sfxEnabled = stored !== null ? stored !== 'off' : legacy !== 'off';
        let audioCtx = null;

        function ensureContext() {
            if (!sfxEnabled) return null;
            if (!audioCtx) {
                const Ctx = global.AudioContext || global.webkitAudioContext;
                if (Ctx) audioCtx = new Ctx();
            }
            if (audioCtx && audioCtx.state === 'suspended') {
                audioCtx.resume().catch(() => {});
            }
            return audioCtx;
        }

        function playTone(freq, duration = 0.12, type = 'sine', gainVal = 0.12, delay = 0) {
            const ctx = ensureContext();
            if (!ctx) return;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
            gain.gain.setValueAtTime(gainVal, ctx.currentTime + delay);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + delay);
            osc.stop(ctx.currentTime + delay + duration);
        }

        function play(kind) {
            if (!sfxEnabled) return;
            if (kind === 'tick') {
                playTone(680, 0.06, 'triangle', 0.08, 0);
            } else if (kind === 'start') {
                playTone(523, 0.1, 'sine', 0.12, 0);
                playTone(659, 0.14, 'sine', 0.14, 0.09);
            } else if (kind === 'timeup') {
                playTone(440, 0.18, 'triangle', 0.15, 0);
                playTone(330, 0.28, 'triangle', 0.15, 0.14);
            } else if (kind === 'finish' || kind === 'fanfare') {
                playTone(523.25, 0.14, 'triangle', 0.14, 0);
                playTone(659.25, 0.14, 'triangle', 0.14, 0.12);
                playTone(783.99, 0.14, 'triangle', 0.14, 0.24);
                playTone(1046.5, 0.35, 'triangle', 0.16, 0.36);
            } else if (kind === 'lock') {
                playTone(580, 0.08, 'triangle', 0.1, 0);
            } else if (kind === 'correct') {
                playTone(523, 0.1, 'sine', 0.13, 0);
                playTone(659, 0.12, 'sine', 0.14, 0.09);
                playTone(784, 0.22, 'sine', 0.15, 0.18);
            } else if (kind === 'wrong') {
                playTone(280, 0.16, 'sawtooth', 0.09, 0);
                playTone(210, 0.25, 'sawtooth', 0.09, 0.14);
            }
        }

        return {
            ensureContext,
            play,
            isEnabled: () => sfxEnabled,
            setEnabled(nextVal) {
                sfxEnabled = Boolean(nextVal);
                if (storageKey) localStorage.setItem(storageKey, sfxEnabled ? 'on' : 'off');
                return sfxEnabled;
            },
            toggle() {
                sfxEnabled = !sfxEnabled;
                if (storageKey) localStorage.setItem(storageKey, sfxEnabled ? 'on' : 'off');
                return sfxEnabled;
            }
        };
    }

    function createMusicPlayer(options = {}) {
        const storageKey = options.storageKey || 'kahoot_music_enabled';
        const volumeKey = options.volumeKey || 'kahoot_music_volume';
        const trackKey = options.trackKey || 'kahoot_music_track';
        const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};

        let enabled = localStorage.getItem(storageKey) !== 'off';
        const savedVol = parseFloat(localStorage.getItem(volumeKey));
        let volume = Number.isFinite(savedVol) ? Math.min(1, Math.max(0, savedVol)) : 0.45;
        let selectedFileName = localStorage.getItem(trackKey) || '';
        let tracks = [];
        let isPlaying = false;
        let autoplayBlocked = false;

        const audio = new Audio();
        audio.preload = 'auto';
        audio.volume = volume;

        function getCurrentTrackIndex() {
            if (tracks.length === 0) return -1;
            const idx = tracks.findIndex(t => t.fileName === selectedFileName);
            return idx >= 0 ? idx : 0;
        }

        function getCurrentTrack() {
            const idx = getCurrentTrackIndex();
            return idx >= 0 ? tracks[idx] : null;
        }

        function notify() {
            onChange({
                enabled,
                volume,
                tracks,
                currentTrack: getCurrentTrack(),
                isPlaying,
                autoplayBlocked
            });
        }

        function syncSource() {
            const track = getCurrentTrack();
            if (!track) {
                audio.pause();
                audio.removeAttribute('src');
                isPlaying = false;
                return false;
            }
            selectedFileName = track.fileName;
            localStorage.setItem(trackKey, selectedFileName);
            const targetUrl = new URL(track.url, global.location.origin).href;
            if (audio.src !== targetUrl) {
                audio.src = track.url;
            }
            audio.loop = tracks.length === 1;
            return true;
        }

        function playIfEnabled() {
            if (!enabled) {
                audio.pause();
                isPlaying = false;
                autoplayBlocked = false;
                notify();
                return Promise.resolve(false);
            }
            if (!syncSource()) {
                notify();
                return Promise.resolve(false);
            }
            return audio.play()
                .then(() => {
                    isPlaying = true;
                    autoplayBlocked = false;
                    notify();
                    return true;
                })
                .catch(() => {
                    isPlaying = false;
                    autoplayBlocked = true;
                    notify();
                    return false;
                });
        }

        function pause() {
            audio.pause();
            isPlaying = false;
            notify();
        }

        function nextTrack() {
            if (tracks.length === 0) return;
            const idx = getCurrentTrackIndex();
            const nextIdx = (idx + 1) % tracks.length;
            selectedFileName = tracks[nextIdx].fileName;
            localStorage.setItem(trackKey, selectedFileName);
            audio.currentTime = 0;
            if (enabled) {
                playIfEnabled();
            } else {
                syncSource();
                notify();
            }
        }

        audio.addEventListener('ended', () => {
            if (tracks.length > 1 && enabled) {
                nextTrack();
            }
        });

        audio.addEventListener('error', () => {
            isPlaying = false;
            notify();
        });

        // Coba lanjutkan musik otomatis pada klik pertama jika sebelumnya diblokir kebijakan autoplay browser
        function handleFirstGesture() {
            if (enabled && autoplayBlocked && tracks.length > 0) {
                playIfEnabled();
            }
        }
        document.addEventListener('pointerdown', handleFirstGesture, { passive: true });
        document.addEventListener('keydown', handleFirstGesture, { passive: true });

        function loadTracks({ autoPlay = false } = {}) {
            return fetch('/api/music', { cache: 'no-store' })
                .then(r => r.json())
                .then(data => {
                    tracks = Array.isArray(data && data.tracks) ? data.tracks : [];
                    if (tracks.length > 0 && !tracks.some(t => t.fileName === selectedFileName)) {
                        selectedFileName = tracks[0].fileName;
                        localStorage.setItem(trackKey, selectedFileName);
                    }
                    syncSource();
                    if (autoPlay && enabled && tracks.length > 0) {
                        return playIfEnabled().then(() => tracks);
                    }
                    notify();
                    return tracks;
                })
                .catch(() => {
                    tracks = [];
                    notify();
                    return [];
                });
        }

        return {
            loadTracks,
            playIfEnabled,
            pause,
            nextTrack,
            isEnabled: () => enabled,
            getVolume: () => volume,
            getTracks: () => tracks,
            getCurrentTrack,
            setEnabled(nextVal) {
                enabled = Boolean(nextVal);
                localStorage.setItem(storageKey, enabled ? 'on' : 'off');
                if (enabled) {
                    playIfEnabled();
                } else {
                    pause();
                }
                return enabled;
            },
            toggle() {
                return this.setEnabled(!enabled);
            },
            setVolume(val) {
                const clamped = Math.min(1, Math.max(0, Number(val) || 0));
                volume = clamped;
                audio.volume = volume;
                localStorage.setItem(volumeKey, String(volume));
                notify();
                return volume;
            },
            selectTrack(fileName) {
                if (!tracks.some(t => t.fileName === fileName)) return;
                selectedFileName = fileName;
                localStorage.setItem(trackKey, selectedFileName);
                audio.currentTime = 0;
                if (enabled) {
                    playIfEnabled();
                } else {
                    syncSource();
                    notify();
                }
            }
        };
    }

    global.KahootAudio = { createSoundEngine, createMusicPlayer };
})(window);
