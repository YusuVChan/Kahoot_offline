(function () {
    const socket = io();
    const sound = window.KahootAudio.createSoundEngine('kahoot_sfx_enabled');
    const dialog = window.KahootUI.createDialogController('modalDialogHost');
    const toast = (msg) => window.KahootUI.showToast('toastHost', msg);

    window.KahootUI.initContrastTheme((isProj) => {
        const settingThemeBtn = document.querySelector('#modalAudioSettings [data-theme-toggle]');
        if (settingThemeBtn) {
            settingThemeBtn.textContent = isProj ? 'ON' : 'OFF';
        }
    });

    // State
    let activeHostPin = sessionStorage.getItem('kahoot_hostPin') || '';
    let isHostAuthenticated = false;
    let dbQuestions = [];
    let visualCountdown = null;
    let lastPlayersObj = {};
    let answeredPlayerIdSet = new Set();
    let selectedFilterMatakuliah = 'ALL';
    let serverActiveMatakuliah = 'ALL';
    let matakuliahCourses = [];
    let currentJoinUrl = window.location.origin;

    // Elemen Autentikasi Host
    const modalAuthHost = document.getElementById('modalAuthHost');
    const formAuthHost = document.getElementById('formAuthHost');
    const inputPinHost = document.getElementById('inputPinHost');
    const authHostError = document.getElementById('authHostError');

    // Elemen Panel Utama
    const headerAdmin = document.getElementById('headerAdmin');
    const panelAdmin = document.getElementById('panelAdmin');
    const panelLobby = document.getElementById('panelLobby');
    const panelGame = document.getElementById('panelGame');
    const panelPodium = document.getElementById('panelPodium');

    // Elemen Admin & Form
    const formSoal = document.getElementById('formSoal');
    const daftarSoalData = document.getElementById('daftarSoalData');
    const listNamaPemain = document.getElementById('listNamaPemain');
    const jumlahPemain = document.getElementById('jumlahPemain');
    const podiumList = document.getElementById('podiumList');

    const btnBukaLobby = document.getElementById('btnBukaLobby');
    const btnKembaliAdmin = document.getElementById('btnKembaliAdmin');
    const btnMulaiGame = document.getElementById('btnMulaiGame');
    const btnLanjutSoal = document.getElementById('btnLanjutSoal');
    const btnHentiPaksa = document.getElementById('btnHentiPaksa');
    const btnSelesaiGame = document.getElementById('btnSelesaiGame');
    const editBanner = document.getElementById('editBanner');
    const btnBatalEdit = document.getElementById('btnBatalEdit');
    const btnSimpanSoal = document.getElementById('btnSimpanSoal');
    const cariSoalInput = document.getElementById('cariSoalInput');
    const inputMatakuliah = document.getElementById('inputMatakuliah');
    const datalistMatakuliah = document.getElementById('datalistMatakuliah');
    const barMatakuliahAdmin = document.getElementById('barMatakuliahAdmin');
    const btnRenameMatakuliah = document.getElementById('btnRenameMatakuliah');
    const btnBuatMatakuliah = document.getElementById('btnBuatMatakuliah');
    const btnImportMatakuliah = document.getElementById('btnImportMatakuliah');
    const fileImportMatakuliah = document.getElementById('fileImportMatakuliah');
    const btnReloadFiles = document.getElementById('btnReloadFiles');
    const barFileMatakuliahAktif = document.getElementById('barFileMatakuliahAktif');
    const infoFileMatakuliah = document.getElementById('infoFileMatakuliah');
    const btnExportMatakuliah = document.getElementById('btnExportMatakuliah');
    const btnHapusMatakuliah = document.getElementById('btnHapusMatakuliah');
    const selectMatakuliahAdmin = document.getElementById('selectMatakuliahAdmin');
    const selectMatakuliahLobby = document.getElementById('selectMatakuliahLobby');
    const selectMatakuliahPodium = document.getElementById('selectMatakuliahPodium');
    const btnMainMatakuliahBerikutnya = document.getElementById('btnMainMatakuliahBerikutnya');
    const inputGambarEl = document.getElementById('inputGambar');
    const previewGambarUtama = document.getElementById('previewGambarUtama');
    const modalZoom = document.getElementById('modalZoomGambar');
    const modalZoomImg = document.getElementById('modalZoomImg');

    // === AUTENTIKASI HOST ===
    function showHostAuthModal(errorMessage = '') {
        isHostAuthenticated = false;
        modalAuthHost.classList.remove('layar_sembunyi');
        if (errorMessage) {
            authHostError.textContent = errorMessage;
            authHostError.classList.remove('layar_sembunyi');
        } else {
            authHostError.classList.add('layar_sembunyi');
        }
        inputPinHost.focus();
    }

    function authenticateHost(pin, { silent = false } = {}) {
        const cleanPin = String(pin || '').trim();
        if (!cleanPin) {
            if (!silent) showHostAuthModal('Masukkan PIN Host terlebih dahulu.');
            return;
        }
        socket.emit('host-auth', cleanPin, (res) => {
            if (res && res.ok) {
                activeHostPin = cleanPin;
                isHostAuthenticated = true;
                sessionStorage.setItem('kahoot_hostPin', cleanPin);
                modalAuthHost.classList.add('layar_sembunyi');
                authHostError.classList.add('layar_sembunyi');
                inputPinHost.value = '';
                renderMatakuliahControls();
                if (!silent) toast('Autentikasi Host berhasil!');
            } else {
                activeHostPin = '';
                sessionStorage.removeItem('kahoot_hostPin');
                showHostAuthModal(silent ? '' : (res && res.error) || 'PIN Host salah.');
            }
        });
    }

    formAuthHost.addEventListener('submit', (e) => {
        e.preventDefault();
        authenticateHost(inputPinHost.value);
    });

    const btnLockHost = document.getElementById('btnLockHost');
    if (btnLockHost) {
        btnLockHost.addEventListener('click', () => {
            sessionStorage.removeItem('kahoot_hostPin');
            activeHostPin = '';
            showHostAuthModal('Panel Host dikunci. Masukkan PIN untuk masuk kembali.');
        });
    }

    socket.on('connect', () => {
        if (activeHostPin) {
            authenticateHost(activeHostPin, { silent: true });
        } else {
            showHostAuthModal();
        }
    });

    socket.on('host-auth-required', (msg) => {
        showHostAuthModal(msg || 'Autentikasi Host diperlukan.');
    });

    // === UTILITAS AUDIO (SFX + MUSIK /music), FULLSCREEN, URL & ZOOM ===
    const modalAudioSettings = document.getElementById('modalAudioSettings');
    const btnSettingSfx = document.getElementById('btnSettingSfx');
    const btnSettingMusic = document.getElementById('btnSettingMusic');
    const inputMusicVolume = document.getElementById('inputMusicVolume');
    const labelMusicVolume = document.getElementById('labelMusicVolume');
    const selectMusicTrack = document.getElementById('selectMusicTrack');
    const statusMusicInfo = document.getElementById('statusMusicInfo');

    function updateSfxButtons() {
        const on = sound.isEnabled();
        const label = on ? '🔊 SFX: ON' : '🔇 SFX: OFF';
        ['btnToggleSfxHeader', 'btnToggleSfxGame'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = label;
        });
        if (btnSettingSfx) {
            btnSettingSfx.textContent = on ? 'ON' : 'OFF';
            btnSettingSfx.classList.toggle('aktif', on);
        }
    }

    function renderMusicUI(state) {
        const on = state.enabled;
        const hasTracks = state.tracks.length > 0;
        const label = !on ? '🔇 Lagu: OFF' : (hasTracks ? '🎵 Lagu: ON' : '🎵 Lagu: Kosong');
        ['btnToggleMusicHeader', 'btnToggleMusicLobby', 'btnToggleMusicGame'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = label;
        });
        if (btnSettingMusic) {
            btnSettingMusic.textContent = on ? 'ON' : 'OFF';
            btnSettingMusic.classList.toggle('aktif', on);
        }

        const volPct = Math.round((state.volume || 0) * 100);
        if (inputMusicVolume) inputMusicVolume.value = String(volPct);
        if (labelMusicVolume) labelMusicVolume.textContent = `${volPct}%`;

        if (selectMusicTrack) {
            selectMusicTrack.innerHTML = '';
            if (!hasTracks) {
                const opt = document.createElement('option');
                opt.value = '';
                opt.textContent = '(Folder /music masih kosong)';
                selectMusicTrack.appendChild(opt);
                selectMusicTrack.disabled = true;
            } else {
                selectMusicTrack.disabled = false;
                state.tracks.forEach((t) => {
                    const opt = document.createElement('option');
                    opt.value = t.fileName;
                    opt.textContent = `🎵 ${t.name}`;
                    selectMusicTrack.appendChild(opt);
                });
                if (state.currentTrack) selectMusicTrack.value = state.currentTrack.fileName;
            }
        }

        if (statusMusicInfo) {
            if (!hasTracks) {
                statusMusicInfo.textContent = 'Folder /music belum berisi file audio. Salin file .mp3 / .ogg / .wav ke folder music/ lalu klik "Scan Folder /music".';
            } else if (!on) {
                statusMusicInfo.textContent = `Musik dimatikan (${state.tracks.length} lagu tersedia di /music).`;
            } else if (state.isPlaying && state.currentTrack) {
                statusMusicInfo.textContent = `Sedang memutar: ${state.currentTrack.name} (${state.tracks.length} lagu di /music)`;
            } else if (state.autoplayBlocked && state.currentTrack) {
                statusMusicInfo.textContent = `Siap memutar: ${state.currentTrack.name} (klik tombol apa saja atau aktifkan ulang untuk mulai memutar).`;
            } else if (state.currentTrack) {
                statusMusicInfo.textContent = `Lagu terpilih: ${state.currentTrack.name} — akan otomatis diputar saat Lobby/Game dibuka.`;
            }
        }
    }

    const music = window.KahootAudio.createMusicPlayer({
        onChange: renderMusicUI
    });
    music.loadTracks({ autoPlay: false });

    function handleToggleSfx() {
        const on = sound.toggle();
        updateSfxButtons();
        if (on) sound.play('start');
        toast(on ? 'Sound Effect (SFX) diaktifkan' : 'Sound Effect (SFX) dimatikan');
    }

    function handleToggleMusic() {
        const on = music.toggle();
        if (on && music.getTracks().length === 0) {
            toast('Musik ON, tetapi folder /music masih kosong.');
        } else {
            toast(on ? 'Musik Latar diaktifkan' : 'Musik Latar dimatikan');
        }
    }

    function openAudioSettings() {
        music.loadTracks({ autoPlay: false });
        modalAudioSettings.classList.remove('layar_sembunyi');
    }

    function closeAudioSettings() {
        modalAudioSettings.classList.add('layar_sembunyi');
    }

    updateSfxButtons();
    ['btnToggleSfxHeader', 'btnToggleSfxGame', 'btnSettingSfx'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', handleToggleSfx);
    });
    ['btnToggleMusicHeader', 'btnToggleMusicLobby', 'btnToggleMusicGame', 'btnSettingMusic'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', handleToggleMusic);
    });
    ['btnOpenAudioSettings', 'btnOpenAudioSettingsLobby', 'btnOpenAudioSettingsGame'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', openAudioSettings);
    });
    document.getElementById('btnCloseAudioSettings').addEventListener('click', closeAudioSettings);
    modalAudioSettings.addEventListener('click', (e) => {
        if (e.target === modalAudioSettings) closeAudioSettings();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modalAudioSettings.classList.contains('layar_sembunyi')) {
            closeAudioSettings();
        }
    });

    inputMusicVolume.addEventListener('input', (e) => {
        music.setVolume(Number(e.target.value) / 100);
    });
    selectMusicTrack.addEventListener('change', (e) => {
        if (e.target.value) music.selectTrack(e.target.value);
    });
    document.getElementById('btnNextMusicTrack').addEventListener('click', () => {
        if (music.getTracks().length === 0) {
            toast('Belum ada lagu di folder /music.');
            return;
        }
        music.nextTrack();
    });
    document.getElementById('btnReloadMusicTracks').addEventListener('click', async () => {
        const list = await music.loadTracks({ autoPlay: false });
        toast(list.length > 0 ? `Ditemukan ${list.length} lagu di folder /music!` : 'Folder /music masih kosong.');
    });

    document.getElementById('btnFullscreenLobby').addEventListener('click', window.KahootUI.toggleFullscreen);
    document.getElementById('btnFullscreenGame').addEventListener('click', window.KahootUI.toggleFullscreen);

    fetch('/api/server-info')
        .then(r => r.json())
        .then(info => {
            if (info && Array.isArray(info.urls) && info.urls.length > 0) {
                currentJoinUrl = info.urls[0];
            }
            document.getElementById('adminJoinUrl').textContent = currentJoinUrl;
            document.getElementById('lobbyJoinUrl').textContent = currentJoinUrl;
        })
        .catch(() => {
            document.getElementById('adminJoinUrl').textContent = currentJoinUrl;
            document.getElementById('lobbyJoinUrl').textContent = currentJoinUrl;
        });

    function copyJoinUrl() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(currentJoinUrl)
                .then(() => toast('Link join disalin: ' + currentJoinUrl))
                .catch(() => toast('Link: ' + currentJoinUrl));
        } else {
            toast('Link: ' + currentJoinUrl);
        }
    }
    document.getElementById('btnCopyUrlAdmin').addEventListener('click', copyJoinUrl);
    document.getElementById('btnCopyUrlLobby').addEventListener('click', copyJoinUrl);

    function refreshPreviewGambarForm() {
        const val = (inputGambarEl.value || '').trim();
        if (window.KahootUI.isSafeImageUrl(val)) {
            previewGambarUtama.src = val;
            previewGambarUtama.classList.remove('layar_sembunyi');
        } else {
            previewGambarUtama.classList.add('layar_sembunyi');
            previewGambarUtama.removeAttribute('src');
        }
    }
    inputGambarEl.addEventListener('input', refreshPreviewGambarForm);
    previewGambarUtama.addEventListener('error', () => previewGambarUtama.classList.add('layar_sembunyi'));

    document.getElementById('gambarSoalLive').addEventListener('click', () => {
        const src = document.getElementById('gambarSoalLive').getAttribute('src');
        if (src && window.KahootUI.isSafeImageUrl(src)) {
            modalZoomImg.src = src;
            modalZoom.classList.remove('layar_sembunyi');
        }
    });
    modalZoom.addEventListener('click', () => modalZoom.classList.add('layar_sembunyi'));

    // === NAVIGASI PANEL ===
    function showHostView(view) {
        panelAdmin.classList.toggle('layar_sembunyi', view !== 'admin');
        headerAdmin.classList.toggle('layar_sembunyi', view !== 'admin');
        panelLobby.classList.toggle('layar_sembunyi', view !== 'lobby');
        panelGame.classList.toggle('layar_sembunyi', view !== 'game');
        panelPodium.classList.toggle('layar_sembunyi', view !== 'podium');

        if (view === 'lobby') renderLobbyPlayers();
        else if (view === 'game') renderLiveLeaderboard();
    }

    // === MANAJEMEN MATAKULIAH & SOAL ===
    cariSoalInput.addEventListener('input', renderDaftarSoal);

    function resetModeFormSoal() {
        formSoal.reset();
        document.getElementById('inputId').value = '';
        inputMatakuliah.value = selectedFilterMatakuliah !== 'ALL' ? selectedFilterMatakuliah : 'Umum';
        editBanner.classList.add('layar_sembunyi');
        btnSimpanSoal.textContent = 'Simpan Soal Permanen';
        refreshPreviewGambarForm();
    }
    btnBatalEdit.addEventListener('click', resetModeFormSoal);

    function populateMatakuliahSelect(selectEl, activeValue) {
        if (!selectEl) return;
        selectEl.innerHTML = '';
        const optAll = document.createElement('option');
        optAll.value = 'ALL';
        optAll.textContent = `Semua Matakuliah (${dbQuestions.length} Soal)`;
        selectEl.appendChild(optAll);

        matakuliahCourses.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.name;
            opt.textContent = `${c.name} (${c.count} Soal)`;
            selectEl.appendChild(opt);
        });

        selectEl.value = activeValue && Array.from(selectEl.options).some(o => o.value === activeValue)
            ? activeValue
            : 'ALL';
    }

    function renderMatakuliahControls() {
        datalistMatakuliah.innerHTML = '';
        matakuliahCourses.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.name;
            datalistMatakuliah.appendChild(opt);
        });

        barMatakuliahAdmin.innerHTML = '';
        const makePill = (val, label) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `mk_pill ${selectedFilterMatakuliah === val ? 'aktif' : ''}`.trim();
            btn.textContent = label;
            btn.addEventListener('click', () => {
                selectedFilterMatakuliah = val;
                if (!document.getElementById('inputId').value) {
                    inputMatakuliah.value = val !== 'ALL' ? val : 'Umum';
                }
                if (isHostAuthenticated) socket.emit('set-matakuliah', val);
                renderMatakuliahControls();
                renderDaftarSoal();
            });
            return btn;
        };

        barMatakuliahAdmin.appendChild(makePill('ALL', `Semua (${dbQuestions.length})`));
        matakuliahCourses.forEach(c => {
            barMatakuliahAdmin.appendChild(makePill(c.name, `📚 ${c.name} (${c.count})`));
        });

        const selectedCourseObj = matakuliahCourses.find(c => c.name === selectedFilterMatakuliah);
        if (selectedFilterMatakuliah !== 'ALL' && selectedCourseObj) {
            barFileMatakuliahAktif.classList.remove('layar_sembunyi');
            infoFileMatakuliah.textContent = `📄 File: data/matakuliah/${selectedCourseObj.fileName || 'matakuliah.json'} (${selectedCourseObj.count} soal)`;
            btnExportMatakuliah.href = `/api/matakuliah/${encodeURIComponent(selectedCourseObj.name)}/export?pin=${encodeURIComponent(activeHostPin)}`;
        } else {
            barFileMatakuliahAktif.classList.add('layar_sembunyi');
        }

        populateMatakuliahSelect(selectMatakuliahAdmin, serverActiveMatakuliah);
        populateMatakuliahSelect(selectMatakuliahLobby, serverActiveMatakuliah);
        populateMatakuliahSelect(selectMatakuliahPodium, serverActiveMatakuliah);

        const activeCourseObj = matakuliahCourses.find(c => c.name === serverActiveMatakuliah);
        const activeCount = serverActiveMatakuliah === 'ALL' ? dbQuestions.length : (activeCourseObj ? activeCourseObj.count : 0);
        const activeLabel = serverActiveMatakuliah === 'ALL' ? 'Semua Matakuliah' : serverActiveMatakuliah;
        document.getElementById('lobbyTotalSoal').textContent = `📚 ${activeLabel} • ${activeCount} Soal Siap`;
    }

    function handleSelectMatakuliahChange(val) {
        selectedFilterMatakuliah = val;
        if (isHostAuthenticated) socket.emit('set-matakuliah', val);
        renderMatakuliahControls();
        renderDaftarSoal();
    }
    selectMatakuliahAdmin.addEventListener('change', (e) => handleSelectMatakuliahChange(e.target.value));
    selectMatakuliahLobby.addEventListener('change', (e) => handleSelectMatakuliahChange(e.target.value));

    btnRenameMatakuliah.addEventListener('click', async () => {
        if (selectedFilterMatakuliah === 'ALL') return;
        const baru = await dialog.prompt(`Ubah nama matakuliah "${selectedFilterMatakuliah}" menjadi:`, {
            title: 'Ubah Nama Matakuliah',
            defaultValue: selectedFilterMatakuliah,
            okText: 'Simpan Nama'
        });
        if (baru && baru.trim() && baru.trim() !== selectedFilterMatakuliah) {
            const cleanNew = baru.trim();
            if (cleanNew.toUpperCase() === 'ALL') {
                await dialog.alert('Nama "ALL" tidak diperbolehkan.', 'Nama Tidak Valid');
                return;
            }
            socket.emit('rename-matakuliah', { oldName: selectedFilterMatakuliah, newName: cleanNew });
            selectedFilterMatakuliah = cleanNew;
            toast(`Matakuliah diubah menjadi "${cleanNew}"`);
        }
    });

    btnBuatMatakuliah.addEventListener('click', async () => {
        const nama = await dialog.prompt('Masukkan nama matakuliah baru (akan dibuatkan file .json sendiri):', {
            title: 'Buat File Matakuliah Baru',
            placeholder: 'Contoh: Pemrograman Web',
            okText: 'Buat File'
        });
        if (nama && nama.trim()) {
            const cleanName = nama.trim();
            if (cleanName.toUpperCase() === 'ALL') {
                await dialog.alert('Nama "ALL" tidak diperbolehkan.', 'Nama Tidak Valid');
                return;
            }
            selectedFilterMatakuliah = cleanName;
            inputMatakuliah.value = cleanName;
            socket.emit('create-matakuliah', cleanName);
            toast(`File matakuliah "${cleanName}" dibuat!`);
        }
    });

    btnReloadFiles.addEventListener('click', () => {
        socket.emit('reload-matakuliah-files');
        toast('File soal di folder data/matakuliah dimuat ulang!');
    });

    btnHapusMatakuliah.addEventListener('click', async () => {
        if (selectedFilterMatakuliah === 'ALL') return;
        const ok = await dialog.confirm(
            `Hapus permanen file matakuliah "${selectedFilterMatakuliah}" beserta seluruh soal di dalamnya?`,
            { title: 'Hapus File Matakuliah', okText: 'Hapus Permanen', danger: true }
        );
        if (ok) {
            const target = selectedFilterMatakuliah;
            selectedFilterMatakuliah = 'ALL';
            socket.emit('delete-matakuliah', target);
            toast(`File matakuliah "${target}" dihapus.`);
        }
    });

    btnImportMatakuliah.addEventListener('click', () => fileImportMatakuliah.click());
    fileImportMatakuliah.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const parsed = JSON.parse(String(reader.result || ''));
                const defaultName = file.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ').trim() || 'Impor Baru';
                let mkName = defaultName;
                let list = [];
                if (Array.isArray(parsed)) {
                    list = parsed;
                } else if (parsed && typeof parsed === 'object') {
                    mkName = (parsed.matakuliah || '').trim() || defaultName;
                    list = Array.isArray(parsed.questions) ? parsed.questions : [];
                }
                if (list.length === 0) {
                    await dialog.alert('File JSON tidak berisi array soal yang valid!', 'Gagal Impor');
                    return;
                }
                const finalName = await dialog.prompt(`Simpan ${list.length} soal ini ke matakuliah:`, {
                    title: 'Impor Soal JSON',
                    defaultValue: mkName,
                    okText: 'Impor Soal'
                });
                if (finalName && finalName.trim()) {
                    const cleanName = finalName.trim();
                    selectedFilterMatakuliah = cleanName;
                    socket.emit('import-matakuliah', {
                        matakuliah: cleanName,
                        questions: list,
                        replace: false
                    });
                    toast(`${list.length} soal diimpor ke "${cleanName}"!`);
                }
            } catch (err) {
                await dialog.alert('Gagal membaca file JSON: ' + err.message, 'Format JSON Error');
            } finally {
                fileImportMatakuliah.value = '';
            }
        };
        reader.readAsText(file);
    });

    formSoal.addEventListener('submit', (e) => {
        e.preventDefault();
        const isEditing = Boolean(document.getElementById('inputId').value);
        const mkName = (inputMatakuliah.value || '').trim() || 'Umum';
        const readTime = Math.max(1, parseInt(document.getElementById('inputWaktuBaca').value, 10) || 5);
        const answerTime = Math.max(5, parseInt(document.getElementById('inputWaktuJawab').value, 10) || 15);

        socket.emit('save-question', {
            id: document.getElementById('inputId').value || null,
            matakuliah: mkName,
            text: document.getElementById('inputTeks').value,
            image: document.getElementById('inputGambar').value,
            optMerah: document.getElementById('optMerah').value,
            imgMerah: document.getElementById('imgMerah').value,
            optBiru: document.getElementById('optBiru').value,
            imgBiru: document.getElementById('imgBiru').value,
            optKuning: document.getElementById('optKuning').value,
            imgKuning: document.getElementById('imgKuning').value,
            optHijau: document.getElementById('optHijau').value,
            imgHijau: document.getElementById('imgHijau').value,
            correctAnswer: document.getElementById('inputJawabanBenar').value,
            readTime,
            answerTime
        });
        resetModeFormSoal();
        toast(isEditing ? 'Perubahan soal disimpan!' : `Soal baru ditambahkan ke "${mkName}"!`);
    });

    function editSoal(id) {
        const q = dbQuestions.find(x => x.id === id);
        if (!q) return;
        document.getElementById('inputId').value = q.id;
        inputMatakuliah.value = q.matakuliah || 'Umum';
        document.getElementById('inputTeks').value = q.text;
        document.getElementById('inputGambar').value = q.image || '';
        document.getElementById('optMerah').value = q.optMerah;
        document.getElementById('imgMerah').value = q.imgMerah || '';
        document.getElementById('optBiru').value = q.optBiru;
        document.getElementById('imgBiru').value = q.imgBiru || '';
        document.getElementById('optKuning').value = q.optKuning;
        document.getElementById('imgKuning').value = q.imgKuning || '';
        document.getElementById('optHijau').value = q.optHijau;
        document.getElementById('imgHijau').value = q.imgHijau || '';
        document.getElementById('inputJawabanBenar').value = q.correctAnswer;
        document.getElementById('inputWaktuBaca').value = q.readTime;
        document.getElementById('inputWaktuJawab').value = q.answerTime;
        editBanner.classList.remove('layar_sembunyi');
        btnSimpanSoal.textContent = 'Simpan Perubahan Soal';
        refreshPreviewGambarForm();
        formSoal.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async function hapusSoal(id) {
        const ok = await dialog.confirm('Hapus soal ini secara permanen?', {
            title: 'Hapus Soal',
            okText: 'Hapus',
            danger: true
        });
        if (ok) {
            socket.emit('delete-question', id);
            toast('Soal dihapus.');
        }
    }

    function renderDaftarSoal() {
        daftarSoalData.innerHTML = '';
        const keyword = (cariSoalInput.value || '').trim().toLowerCase();
        const colorClassMap = { Merah: 'badge_merah', Biru: 'badge_biru', Kuning: 'badge_kuning', Hijau: 'badge_hijau' };

        const filtered = dbQuestions.filter(q => {
            const matchMk = selectedFilterMatakuliah === 'ALL' || (q.matakuliah || 'Umum') === selectedFilterMatakuliah;
            const matchText = !keyword || (q.text || '').toLowerCase().includes(keyword) || (q.matakuliah || '').toLowerCase().includes(keyword);
            return matchMk && matchText;
        });

        if (filtered.length === 0) {
            const emptyLi = document.createElement('li');
            emptyLi.className = 'item_soal';
            emptyLi.style.justifyContent = 'center';
            emptyLi.style.color = '#777';
            emptyLi.textContent = keyword ? 'Tidak ada soal yang cocok dengan pencarian.' : 'Belum ada soal untuk matakuliah ini.';
            daftarSoalData.appendChild(emptyLi);
            return;
        }

        const fragment = document.createDocumentFragment();
        filtered.forEach((q, idxInFilter) => {
            const li = document.createElement('li');
            li.className = 'item_soal';

            const infoWrap = document.createElement('div');
            infoWrap.className = 'soal_info_wrap';

            if (q.image && window.KahootUI.isSafeImageUrl(q.image)) {
                const thumb = document.createElement('img');
                thumb.className = 'soal_thumb_mini';
                thumb.src = q.image;
                thumb.alt = 'Thumb';
                thumb.onerror = () => thumb.remove();
                infoWrap.appendChild(thumb);
            }

            const textCol = document.createElement('div');
            textCol.style.minWidth = '0';

            const titleEl = document.createElement('div');
            const strongEl = document.createElement('strong');
            strongEl.textContent = `${idxInFilter + 1}. ${q.text}`;
            titleEl.appendChild(strongEl);
            textCol.appendChild(titleEl);

            const meta = document.createElement('div');
            meta.className = 'soal_meta_badges';

            const mkBadge = document.createElement('span');
            mkBadge.className = 'badge_pill';
            mkBadge.style.cssText = 'padding:2px 8px; font-size:0.76rem; background:#ede7f6; color:#2F004F;';
            mkBadge.textContent = `📚 ${q.matakuliah || 'Umum'}`;

            const ansBadge = document.createElement('span');
            ansBadge.className = `badge_pill ${colorClassMap[q.correctAnswer] || ''}`;
            ansBadge.style.padding = '2px 8px';
            ansBadge.style.fontSize = '0.76rem';
            ansBadge.textContent = `Benar: ${q.correctAnswer}`;

            const timeSpan = document.createElement('span');
            timeSpan.textContent = `⏱️ Baca ${q.readTime}s • Jawab ${q.answerTime}s`;

            meta.appendChild(mkBadge);
            meta.appendChild(ansBadge);
            meta.appendChild(timeSpan);
            textCol.appendChild(meta);
            infoWrap.appendChild(textCol);

            const aksiDiv = document.createElement('div');
            aksiDiv.className = 'aksi_soal';

            const btnEdit = document.createElement('button');
            btnEdit.type = 'button';
            btnEdit.className = 'tombol tombol_edit';
            btnEdit.textContent = 'Edit';
            btnEdit.addEventListener('click', () => editSoal(q.id));

            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'tombol tombol_hapus';
            btnDel.textContent = 'Hapus';
            btnDel.addEventListener('click', () => hapusSoal(q.id));

            aksiDiv.appendChild(btnEdit);
            aksiDiv.appendChild(btnDel);

            li.appendChild(infoWrap);
            li.appendChild(aksiDiv);
            fragment.appendChild(li);
        });
        daftarSoalData.appendChild(fragment);
    }

    // === KONTROL LOBBY & GAME ===
    btnBukaLobby.addEventListener('click', async () => {
        const activeCount = serverActiveMatakuliah === 'ALL'
            ? dbQuestions.length
            : dbQuestions.filter(q => (q.matakuliah || 'Umum') === serverActiveMatakuliah).length;
        if (activeCount === 0) {
            await dialog.alert('Belum ada soal untuk matakuliah yang dipilih!', 'Soal Kosong');
            return;
        }
        sound.ensureContext();
        music.playIfEnabled();
        showHostView('lobby');
        socket.emit('request-players-update');
    });

    btnKembaliAdmin.addEventListener('click', () => {
        music.pause();
        showHostView('admin');
    });

    btnMulaiGame.addEventListener('click', () => {
        sound.ensureContext();
        music.playIfEnabled();
        showHostView('game');
        socket.emit('next-question');
    });

    btnHentiPaksa.addEventListener('click', async () => {
        const ok = await dialog.confirm('Hentikan permainan paksa dan reset skor semua pemain?', {
            title: 'Henti Paksa Permainan',
            okText: 'Ya, Hentikan',
            danger: true
        });
        if (ok) {
            clearInterval(visualCountdown);
            socket.emit('force-stop');
            showHostView('lobby');
        }
    });

    btnLanjutSoal.addEventListener('click', () => {
        btnLanjutSoal.classList.add('layar_sembunyi');
        socket.emit('next-question');
    });

    btnSelesaiGame.addEventListener('click', () => {
        music.pause();
        socket.emit('force-stop');
        showHostView('admin');
    });

    btnMainMatakuliahBerikutnya.addEventListener('click', () => {
        const chosen = selectMatakuliahPodium.value || 'ALL';
        selectedFilterMatakuliah = chosen;
        socket.emit('force-stop', { nextMatakuliah: chosen });
        showHostView('lobby');
        socket.emit('request-players-update');
        toast(`Sesi baru siap: ${chosen === 'ALL' ? 'Semua Matakuliah' : chosen}`);
    });

    async function confirmKickPlayer(playerId, playerName, context) {
        const lokasi = context === 'game' ? 'permainan yang sedang berlangsung' : 'lobby';
        const ok = await dialog.confirm(`Keluarkan "${playerName}" dari ${lokasi}?`, {
            title: 'Keluarkan Pemain?',
            okText: 'Keluarkan',
            danger: true
        });
        if (ok) {
            socket.emit('kick-player', playerId);
            toast(`"${playerName}" dikeluarkan dari ${context === 'game' ? 'permainan' : 'lobby'}.`);
        }
    }

    // Pisahkan render Lobby vs Leaderboard agar hanya merender panel yang sedang terlihat
    function renderLobbyPlayers() {
        const entries = Object.entries(lastPlayersObj);
        jumlahPemain.textContent = `${entries.length} Pemain Bergabung`;
        if (panelLobby.classList.contains('layar_sembunyi')) return;

        listNamaPemain.innerHTML = '';
        const fragment = document.createDocumentFragment();
        entries.forEach(([pid, p]) => {
            const div = document.createElement('div');
            div.className = 'nama_pemain';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = p.name;

            const kickBtn = document.createElement('button');
            kickBtn.type = 'button';
            kickBtn.className = 'btn_kick_pemain';
            kickBtn.title = 'Keluarkan pemain';
            kickBtn.setAttribute('aria-label', `Keluarkan ${p.name}`);
            kickBtn.textContent = '×';
            kickBtn.addEventListener('click', () => confirmKickPlayer(pid, p.name, 'lobby'));

            div.appendChild(nameSpan);
            div.appendChild(kickBtn);
            fragment.appendChild(div);
        });
        listNamaPemain.appendChild(fragment);
    }

    function renderLiveLeaderboard() {
        if (panelGame.classList.contains('layar_sembunyi')) return;
        const listPemainLeaderboard = document.getElementById('listPemain');
        listPemainLeaderboard.innerHTML = '';

        const sortedPlayers = Object.entries(lastPlayersObj)
            .map(([id, data]) => ({ id, ...data }))
            .sort((a, b) => b.score - a.score);

        const fragment = document.createDocumentFragment();
        sortedPlayers.forEach((p, idx) => {
            const li = document.createElement('li');
            li.className = 'item_soal';

            const left = document.createElement('span');
            const rank = document.createElement('strong');
            rank.textContent = `${window.KahootUI.getRankMedal(idx + 1)} `;
            left.appendChild(rank);
            left.appendChild(document.createTextNode(p.name));

            if (answeredPlayerIdSet.has(p.id)) {
                const chk = document.createElement('span');
                chk.className = 'badge_sudah_jawab';
                chk.title = 'Sudah menjawab';
                chk.textContent = '✓';
                left.appendChild(chk);
            }

            const right = document.createElement('span');
            right.className = 'skor_aksi_pemain';

            const scoreSpan = document.createElement('span');
            scoreSpan.className = 'skor_pemain_live';
            scoreSpan.textContent = `${p.score} Pts`;

            const kickBtn = document.createElement('button');
            kickBtn.type = 'button';
            kickBtn.className = 'btn_kick_pemain btn_kick_game';
            kickBtn.title = 'Keluarkan pemain dari permainan';
            kickBtn.setAttribute('aria-label', `Keluarkan ${p.name} dari permainan`);
            kickBtn.textContent = '×';
            kickBtn.addEventListener('click', () => confirmKickPlayer(p.id, p.name, 'game'));

            right.appendChild(scoreSpan);
            right.appendChild(kickBtn);
            li.appendChild(left);
            li.appendChild(right);
            fragment.appendChild(li);
        });
        listPemainLeaderboard.appendChild(fragment);
    }

    function updatePlayersUI(players) {
        lastPlayersObj = players || {};
        const count = Object.keys(lastPlayersObj).length;
        document.getElementById('statPemainOnline').textContent = `👥 ${count} Pemain Online`;
        renderLobbyPlayers();
        renderLiveLeaderboard();
    }

    // === TIMER & RENDER SOAL LIVE ===
    function jalankanTimer(durasi, teks, totalDurasi = durasi) {
        clearInterval(visualCountdown);
        let s = Math.max(0, parseInt(durasi, 10) || 0);
        const maxS = Math.max(1, parseInt(totalDurasi, 10) || s || 1);
        const bar = document.getElementById('hostTimerBar');

        const updateView = () => {
            document.getElementById('statusTimer').textContent = `${teks} ${s}`;
            if (bar) bar.style.width = `${Math.max(0, Math.min(100, (s / maxS) * 100))}%`;
        };
        updateView();

        visualCountdown = setInterval(() => {
            s--;
            if (s >= 0) {
                updateView();
                if (s > 0 && s <= 5 && teks.includes('SISA WAKTU')) sound.play('tick');
            } else {
                clearInterval(visualCountdown);
            }
        }, 1000);
    }

    function resetHighlightOpsiHost() {
        document.querySelectorAll('#opsiJawabanLive .kotak_opsi').forEach(box => {
            box.classList.remove('opsi_benar', 'opsi_salah');
        });
        ['Merah', 'Biru', 'Kuning', 'Hijau'].forEach(w => {
            const badge = document.getElementById('hasil' + w);
            if (badge) {
                badge.classList.add('layar_sembunyi');
                badge.textContent = '';
            }
        });
    }

    function renderQuestionHost(d) {
        resetHighlightOpsiHost();
        btnLanjutSoal.classList.add('layar_sembunyi');
        const badgeMk = document.getElementById('badgeMatakuliahHost');
        if (badgeMk) badgeMk.textContent = `📚 ${d.matakuliah || serverActiveMatakuliah || 'Umum'}`;

        document.getElementById('teksStatusGame').textContent = `Soal ${d.questionNumber} dari ${d.totalQuestions}`;
        document.getElementById('teksPertanyaanLive').textContent = d.question;

        const qImg = document.getElementById('gambarSoalLive');
        if (d.image && window.KahootUI.isSafeImageUrl(d.image)) {
            qImg.src = d.image;
            qImg.classList.remove('layar_sembunyi');
        } else {
            qImg.classList.add('layar_sembunyi');
            qImg.removeAttribute('src');
        }

        document.getElementById('lblMerah').textContent = d.optMerah;
        document.getElementById('lblBiru').textContent = d.optBiru;
        document.getElementById('lblKuning').textContent = d.optKuning;
        document.getElementById('lblHijau').textContent = d.optHijau;

        const setOpsiGambar = (id, imgUrl) => {
            const el = document.getElementById(id);
            if (imgUrl && window.KahootUI.isSafeImageUrl(imgUrl)) {
                el.src = imgUrl;
                el.classList.remove('layar_sembunyi');
            } else {
                el.classList.add('layar_sembunyi');
                el.removeAttribute('src');
            }
        };
        setOpsiGambar('gmbMerah', d.imgMerah);
        setOpsiGambar('gmbBiru', d.imgBiru);
        setOpsiGambar('gmbKuning', d.imgKuning);
        setOpsiGambar('gmbHijau', d.imgHijau);

        const opsiWrap = document.getElementById('opsiJawabanLive');
        opsiWrap.classList.remove('layar_sembunyi');
        opsiWrap.classList.add('layar_flex');
    }

    function applyTimeUpUI(data) {
        clearInterval(visualCountdown);
        const bar = document.getElementById('hostTimerBar');
        if (bar) bar.style.width = '0%';
        const phasePill = document.getElementById('badgePhaseHost');
        phasePill.className = 'phase_pill timeup';
        phasePill.textContent = '🔔 WAKTU HABIS';
        document.getElementById('statusTimer').textContent = 'WAKTU HABIS / SEMUA MENJAWAB!';
        btnLanjutSoal.classList.remove('layar_sembunyi');

        if (data && data.correctAnswer) {
            const counts = data.answerCounts || {};
            document.querySelectorAll('#opsiJawabanLive .kotak_opsi').forEach(box => {
                const w = box.getAttribute('data-warna');
                const isCorrect = w === data.correctAnswer;
                box.classList.toggle('opsi_benar', isCorrect);
                box.classList.toggle('opsi_salah', !isCorrect);
                const badge = document.getElementById('hasil' + w);
                if (badge) {
                    const c = counts[w] || 0;
                    badge.textContent = isCorrect ? `✓ BENAR • ${c} pilih` : `${c} pilih`;
                    badge.classList.remove('layar_sembunyi');
                }
            });
        }
    }

    function renderFinalPodiumHost(finalLeaderboard) {
        showHostView('podium');
        podiumList.innerHTML = '';
        const fragment = document.createDocumentFragment();
        (finalLeaderboard || []).forEach(p => {
            const rankClass = p.rank <= 3 ? `rank-${p.rank}` : '';
            const medal = window.KahootUI.getRankMedal(p.rank);
            const item = document.createElement('div');
            item.className = `podium_item ${rankClass}`.trim();

            const left = document.createElement('span');
            left.textContent = `${medal} ${p.name}`;

            const right = document.createElement('span');
            right.textContent = `${p.score} Pts`;

            item.appendChild(left);
            item.appendChild(right);
            fragment.appendChild(item);
        });
        podiumList.appendChild(fragment);
    }

    // === EVENT SOCKET HOST ===
    socket.on('matakuliah-changed', (payload) => {
        if (!payload) return;
        serverActiveMatakuliah = payload.activeMatakuliah || 'ALL';
        matakuliahCourses = Array.isArray(payload.courses) ? payload.courses : [];
        if (selectedFilterMatakuliah !== 'ALL' && !matakuliahCourses.some(c => c.name === selectedFilterMatakuliah)) {
            selectedFilterMatakuliah = 'ALL';
        }
        renderMatakuliahControls();
        renderDaftarSoal();
    });

    socket.on('host-error', (msg) => {
        dialog.alert(msg || 'Terjadi kesalahan pada sesi.', 'Peringatan Host');
    });

    socket.on('update-question-list', (questions) => {
        dbQuestions = Array.isArray(questions) ? questions : [];
        document.getElementById('statJumlahSoal').textContent = `📝 ${dbQuestions.length} Soal`;
        document.getElementById('badgeTotalSoal').textContent = `(${dbQuestions.length})`;
        renderMatakuliahControls();
        renderDaftarSoal();
    });

    socket.on('update-players', updatePlayersUI);

    socket.on('answer-progress', (prog) => {
        if (!prog) return;
        answeredPlayerIdSet = new Set(prog.answeredPlayerIds || []);
        const el = document.getElementById('badgeAnsweredHost');
        if (el) el.textContent = `✅ ${prog.answeredCount || 0} / ${prog.totalPlayers || 0} Menjawab`;
        renderLiveLeaderboard();
    });

    socket.on('phase-reading', (d) => {
        if (!isHostAuthenticated) return;
        answeredPlayerIdSet.clear();
        showHostView('game');
        const phasePill = document.getElementById('badgePhaseHost');
        phasePill.className = 'phase_pill';
        phasePill.textContent = '⏳ MEMBACA SOAL';
        renderQuestionHost(d);
        jalankanTimer(d.time, 'MEMBACA:', d.totalTime || d.time);
    });

    socket.on('phase-answering', (d) => {
        if (!isHostAuthenticated) return;
        const phasePill = document.getElementById('badgePhaseHost');
        phasePill.className = 'phase_pill answering';
        phasePill.textContent = '⚡ WAKTU MENJAWAB';
        sound.play('start');
        jalankanTimer(d.time, 'SISA WAKTU:', d.totalTime || d.time);
    });

    socket.on('time-up', (data) => {
        if (!isHostAuthenticated) return;
        sound.play('timeup');
        applyTimeUpUI(data);
    });

    socket.on('quiz-finished', (finalLeaderboard) => {
        if (!isHostAuthenticated) return;
        sound.play('finish');
        renderFinalPodiumHost(finalLeaderboard);
    });

    // Sinkronisasi multi-tab Host jika tab lain menekan force-stop
    socket.on('game-reset', () => {
        clearInterval(visualCountdown);
        answeredPlayerIdSet.clear();
        if (!panelGame.classList.contains('layar_sembunyi')) {
            showHostView('lobby');
        }
    });

    socket.on('host-state', (st) => {
        if (!st || !isHostAuthenticated) return;
        if (st.answerProgress) {
            answeredPlayerIdSet = new Set(st.answerProgress.answeredPlayerIds || []);
            document.getElementById('badgeAnsweredHost').textContent =
                `✅ ${st.answerProgress.answeredCount || 0} / ${st.answerProgress.totalPlayers || 0} Menjawab`;
        }
        if (st.lastFinalLeaderboard) {
            renderFinalPodiumHost(st.lastFinalLeaderboard);
        } else if (st.phase === 'reading' && st.questionPayload) {
            showHostView('game');
            const phasePill = document.getElementById('badgePhaseHost');
            phasePill.className = 'phase_pill';
            phasePill.textContent = '⏳ MEMBACA SOAL';
            renderQuestionHost(st.questionPayload);
            jalankanTimer(st.remainingTime, 'MEMBACA:', st.totalTime || st.remainingTime || 1);
        } else if (st.phase === 'answering' && st.questionPayload) {
            showHostView('game');
            const phasePill = document.getElementById('badgePhaseHost');
            phasePill.className = 'phase_pill answering';
            phasePill.textContent = '⚡ WAKTU MENJAWAB';
            renderQuestionHost(st.questionPayload);
            jalankanTimer(st.remainingTime, 'SISA WAKTU:', st.totalTime || st.remainingTime || 1);
        } else if (st.lastTimeUpPayload && st.questionPayload) {
            showHostView('game');
            renderQuestionHost(st.questionPayload);
            applyTimeUpUI(st.lastTimeUpPayload);
        }
    });
})();
