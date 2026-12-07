(function () {
    const socket = io();
    const sound = window.KahootAudio.createSoundEngine('kahoot_player_sound');
    const dialog = window.KahootUI.createDialogController('modalDialogPlayer');
    window.KahootUI.initContrastTheme();

    // Referensi DOM
    const pLogin = document.getElementById('panelLogin');
    const pTunggu = document.getElementById('panelTunggu');
    const pGame = document.getElementById('panelGame');
    const pHasil = document.getElementById('panelHasil');
    const pApresiasi = document.getElementById('panelApresiasi');
    const ALL_PANELS = [pLogin, pTunggu, pGame, pHasil, pApresiasi];

    const statusPlayer = document.getElementById('statusTindakanPlayer');
    const statusKoneksiEl = document.getElementById('statusKoneksiPlayer');
    const inputNamaEl = document.getElementById('inputNamaPemain');
    const pesanErrorLogin = document.getElementById('pesanErrorLogin');
    const elTimerJawabPlayer = document.getElementById('timerJawabPlayer');
    const playerTimerBar = document.getElementById('playerTimerBar');
    const btnSoundPlayer = document.getElementById('btnToggleSoundPlayer');

    // State terpusat (semua dideklarasikan di atas — bebas TDZ)
    let myPlayerId = localStorage.getItem('kahoot_playerId') || '';
    let mySessionToken = localStorage.getItem('kahoot_sessionToken') || '';
    let myCurrentName = (localStorage.getItem('kahoot_playerName') || '').trim() || 'Pemain';
    let isPlayerJoined = false;
    let sudahMenjawab = false;
    let jawabanSaya = null;
    let sudahTampilHasilRonde = false;
    let currentStreak = parseInt(sessionStorage.getItem('kahoot_streak') || '0', 10) || 0;
    let lastKnownScore = parseInt(sessionStorage.getItem('kahoot_score') || '0', 10) || 0;
    let countdownJawabPlayer = null;
    let readingBarTimer = null;

    const warnaBadgeMap = {
        Merah: { label: '▲ A • Merah', bg: '#C81E1E' },
        Biru: { label: '◆ B • Biru', bg: '#0052CC' },
        Kuning: { label: '● C • Kuning', bg: '#B45309' },
        Hijau: { label: '■ D • Hijau', bg: '#047857' }
    };

    function resetPageBackground() {
        document.body.style.backgroundColor = '';
        document.body.style.color = '';
    }

    if (localStorage.getItem('kahoot_playerName')) {
        inputNamaEl.value = localStorage.getItem('kahoot_playerName');
    }

    function showOnlyPanel(targetPanel) {
        ALL_PANELS.forEach((panel) => {
            if (!panel) return;
            panel.classList.toggle('layar_tampil', panel === targetPanel);
            panel.classList.toggle('layar_sembunyi', panel !== targetPanel);
        });
    }

    function setTombolAktif(aktif) {
        ['btnMerah', 'btnBiru', 'btnKuning', 'btnHijau'].forEach((id) => {
            const btn = document.getElementById(id);
            if (btn) btn.disabled = !aktif;
        });
    }

    function refreshSoundPlayerBtn() {
        if (btnSoundPlayer) btnSoundPlayer.textContent = sound.isEnabled() ? '🔊 SFX' : '🔇 SFX';
    }
    refreshSoundPlayerBtn();
    if (btnSoundPlayer) {
        btnSoundPlayer.addEventListener('click', () => {
            const on = sound.toggle();
            refreshSoundPlayerBtn();
            if (on) sound.play('lock');
        });
    }

    function hentikanTimerJawabPlayer() {
        if (countdownJawabPlayer) {
            clearInterval(countdownJawabPlayer);
            countdownJawabPlayer = null;
        }
        if (elTimerJawabPlayer) {
            elTimerJawabPlayer.classList.add('layar_sembunyi');
            elTimerJawabPlayer.textContent = '';
        }
    }

    function hentikanProgressBar() {
        if (readingBarTimer) {
            clearInterval(readingBarTimer);
            readingBarTimer = null;
        }
    }

    function mulaiTimerJawabPlayer(durasi) {
        hentikanTimerJawabPlayer();
        if (!elTimerJawabPlayer) return;
        let sisa = Math.max(0, parseInt(durasi, 10) || 0);
        elTimerJawabPlayer.textContent = `⏱️ ${sisa} detik`;
        elTimerJawabPlayer.classList.remove('layar_sembunyi');
        countdownJawabPlayer = setInterval(() => {
            sisa--;
            if (sisa >= 0) {
                elTimerJawabPlayer.textContent = `⏱️ ${sisa} detik`;
            } else {
                clearInterval(countdownJawabPlayer);
                countdownJawabPlayer = null;
            }
        }, 1000);
    }

    function startProgressBar(remainingSec, totalSec, isReading) {
        hentikanProgressBar();
        const total = Math.max(1, parseInt(totalSec, 10) || parseInt(remainingSec, 10) || 1);
        let sisa = Math.max(0, Math.min(total, parseInt(remainingSec, 10) || 0));
        if (playerTimerBar) {
            playerTimerBar.style.width = `${(sisa / total) * 100}%`;
            playerTimerBar.style.background = isReading
                ? 'linear-gradient(90deg, #06BEE1 0%, #7b2cbf 100%)'
                : 'linear-gradient(90deg, #6BD425 0%, #F49F0A 60%, #FF3A20 100%)';
        }
        readingBarTimer = setInterval(() => {
            sisa--;
            if (sisa >= 0 && playerTimerBar) {
                playerTimerBar.style.width = `${Math.max(0, (sisa / total) * 100)}%`;
            } else {
                hentikanProgressBar();
            }
        }, 1000);
    }

    function updateHudSkor() {
        const hudSkor = document.getElementById('hudSkorPlayer');
        if (hudSkor) hudSkor.textContent = `👤 ${myCurrentName} • 🏆 ${lastKnownScore} Pts`;
    }

    function clearRoundStorage() {
        sessionStorage.removeItem('kahoot_lastAnswer');
        sessionStorage.removeItem('kahoot_streak');
        sessionStorage.removeItem('kahoot_score');
        currentStreak = 0;
        lastKnownScore = 0;
    }

    function resetLocalSessionState({ clearAuth = false } = {}) {
        isPlayerJoined = false;
        sudahTampilHasilRonde = false;
        sudahMenjawab = false;
        jawabanSaya = null;
        localStorage.removeItem('kahoot_playerJoined');
        if (clearAuth) {
            myPlayerId = '';
            mySessionToken = '';
            localStorage.removeItem('kahoot_playerId');
            localStorage.removeItem('kahoot_sessionToken');
        }
        clearRoundStorage();
        hentikanTimerJawabPlayer();
        hentikanProgressBar();
        resetPageBackground();
    }

    function keluarRoomPlayer() {
        socket.emit('leave-game');
        resetLocalSessionState({ clearAuth: true });
        showOnlyPanel(pLogin);
    }

    function kirimJawaban(warna) {
        if (!isPlayerJoined || sudahMenjawab) return;
        sudahMenjawab = true;
        jawabanSaya = warna;
        setTombolAktif(false);
        hentikanTimerJawabPlayer();
        hentikanProgressBar();
        sound.play('lock');
        sessionStorage.setItem('kahoot_lastAnswer', warna);
        socket.emit('submit-answer', warna);
    }

    // Bind tombol opsi jawaban & keyboard 1-4
    [
        ['btnMerah', 'Merah'],
        ['btnBiru', 'Biru'],
        ['btnKuning', 'Kuning'],
        ['btnHijau', 'Hijau']
    ].forEach(([id, warna]) => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => kirimJawaban(warna));
    });

    document.addEventListener('keydown', (e) => {
        if (pGame.classList.contains('layar_sembunyi')) return;
        const keyMap = { '1': 'Merah', '2': 'Biru', '3': 'Kuning', '4': 'Hijau' };
        const warna = keyMap[e.key];
        if (warna) {
            const btn = document.getElementById('btn' + warna);
            if (btn && !btn.disabled) btn.click();
        }
    });

    // Login & navigasi lobby
    function submitJoin() {
        sound.ensureContext();
        const trimmed = (inputNamaEl.value || '').trim().slice(0, 24);
        if (!trimmed) {
            pesanErrorLogin.textContent = 'Masukkan nama panggilan terlebih dahulu!';
            pesanErrorLogin.classList.remove('layar_sembunyi');
            inputNamaEl.focus();
            return;
        }
        pesanErrorLogin.classList.add('layar_sembunyi');
        myCurrentName = trimmed;
        localStorage.setItem('kahoot_playerName', trimmed);
        socket.emit('join-game', {
            name: trimmed,
            playerId: myPlayerId || undefined,
            sessionToken: mySessionToken || undefined
        });
    }

    document.getElementById('btnGabung').addEventListener('click', submitJoin);
    inputNamaEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitJoin();
        }
    });

    document.getElementById('btnUbahNama').addEventListener('click', () => {
        showOnlyPanel(pLogin);
        inputNamaEl.focus();
    });

    document.getElementById('btnKeluarRoom').addEventListener('click', async () => {
        const ok = await dialog.confirm('Keluar dari sesi game saat ini?', {
            title: 'Keluar Room',
            okText: 'Keluar',
            danger: true
        });
        if (ok) keluarRoomPlayer();
    });

    function emitAutoRejoin() {
        if (localStorage.getItem('kahoot_playerJoined') === '1') {
            const savedNama = (localStorage.getItem('kahoot_playerName') || '').trim();
            if (savedNama) {
                socket.emit('join-game', {
                    name: savedNama,
                    playerId: myPlayerId || undefined,
                    sessionToken: mySessionToken || undefined
                });
            }
        }
    }

    // Tampilkan layar tunggu sementara jika sesi sebelumnya aktif
    if (localStorage.getItem('kahoot_playerJoined') === '1' && (localStorage.getItem('kahoot_playerName') || '').trim()) {
        showOnlyPanel(pTunggu);
        document.getElementById('teksTunggu').textContent = 'Menyambungkan kembali...';
    }
    if (socket.connected) emitAutoRejoin();

    // Render hasil ronde (aman — seluruh node menggunakan DOM API & textContent)
    function renderRoundResult(data, { fromImmediateAnswer = false, fromRestore = false } = {}) {
        if (!isPlayerJoined || !data) return;
        if (data.myAnswer !== undefined) jawabanSaya = data.myAnswer;

        hentikanProgressBar();
        hentikanTimerJawabPlayer();
        showOnlyPanel(pHasil);
        document.body.style.color = 'white';

        const myData = (data.leaderboard || []).find(p => p.id === myPlayerId);
        const myRank = myData ? myData.rank : '-';
        const myScore = typeof data.totalScore === 'number'
            ? data.totalScore
            : (myData ? myData.score : 0);
        const gained = typeof data.pointsEarned === 'number'
            ? data.pointsEarned
            : ((data.roundPoints && typeof data.roundPoints[myPlayerId] === 'number')
                ? data.roundPoints[myPlayerId]
                : Math.max(0, myScore - lastKnownScore));

        lastKnownScore = myScore;
        sessionStorage.setItem('kahoot_score', String(lastKnownScore));
        updateHudSkor();

        const isCorrect = Boolean(jawabanSaya && data.correctAnswer && jawabanSaya === data.correctAnswer);
        if (!window.KahootUI.isProjectorTheme()) {
            document.body.style.backgroundColor = isCorrect ? '#15803D' : '#B91C1C';
        } else {
            document.body.style.backgroundColor = '';
        }

        if (!fromRestore) {
            if (isCorrect) {
                currentStreak++;
                sound.play('correct');
            } else {
                currentStreak = 0;
                sound.play('wrong');
            }
            sessionStorage.setItem('kahoot_streak', String(currentStreak));
        }

        const wadah = document.getElementById('wadahPesanHasil');
        wadah.innerHTML = '';

        const title = document.createElement('h1');
        if (isCorrect) {
            title.style.color = '#1e7e34';
            title.className = 'anim_pop';
            title.textContent = 'BENAR! 🎉';
        } else if (jawabanSaya === null) {
            title.style.color = '#c82333';
            title.className = 'anim_shake';
            title.textContent = 'WAKTU HABIS! ⏱️';
        } else {
            title.style.color = '#c82333';
            title.className = 'anim_shake';
            title.textContent = 'SALAH! ❌';
        }
        wadah.appendChild(title);

        if (isCorrect) {
            const plus = document.createElement('span');
            plus.className = 'hasil_poin_plus anim_pop';
            plus.textContent = `+${gained} Poin`;
            wadah.appendChild(plus);
            if (currentStreak >= 2) {
                const streakEl = document.createElement('span');
                streakEl.className = 'hasil_streak';
                streakEl.textContent = `🔥 Streak ${currentStreak}x!`;
                wadah.appendChild(streakEl);
            }
        } else if (data.correctAnswer && warnaBadgeMap[data.correctAnswer]) {
            const ansInfo = document.createElement('p');
            ansInfo.style.cssText = 'color:#555; margin-top:8px; font-weight:700;';
            ansInfo.textContent = `Jawaban benar: ${warnaBadgeMap[data.correctAnswer].label}`;
            wadah.appendChild(ansInfo);
        }

        if (jawabanSaya && warnaBadgeMap[jawabanSaya]) {
            const badge = document.createElement('div');
            badge.className = 'pilihan_terkunci_badge anim_pop';
            badge.style.backgroundColor = warnaBadgeMap[jawabanSaya].bg;
            badge.textContent = `Pilihanmu: ${warnaBadgeMap[jawabanSaya].label}`;
            wadah.appendChild(badge);
        }

        const box = document.createElement('div');
        box.style.cssText = 'background:#f4f4f4; padding:15px; border-radius:10px; margin-top:15px; color:#222;';
        const rankH2 = document.createElement('h2');
        rankH2.id = 'hasilRankText';
        rankH2.textContent = `Posisi #${myRank} 🏆`;
        const scoreP = document.createElement('p');
        scoreP.id = 'hasilSkorText';
        scoreP.style.fontWeight = '700';
        scoreP.textContent = `Total Skor: ${myScore} Pts`;
        box.appendChild(rankH2);
        box.appendChild(scoreP);
        wadah.appendChild(box);

        const statusNext = document.createElement('p');
        statusNext.id = 'statusMenungguSoalBerikutnya';
        statusNext.style.cssText = 'color:#666; font-size:0.9rem; font-weight:600; margin-top:12px;';
        statusNext.textContent = (fromImmediateAnswer || data.isRoundActive)
            ? 'Ronde masih berjalan. Menunggu soal berikutnya...'
            : 'Menunggu Host lanjut ke soal berikutnya...';
        wadah.appendChild(statusNext);

        sudahTampilHasilRonde = true;
    }

    function renderFinalApresiasi(finalLeaderboard) {
        const wadah = document.getElementById('wadahApresiasi');
        if (!wadah) return;
        wadah.innerHTML = '';

        const myData = (finalLeaderboard || []).find(p => p.id === myPlayerId);
        if (myData) {
            const medali = myData.rank <= 3 ? window.KahootUI.getRankMedal(myData.rank) : '👏';

            const pIntro = document.createElement('p');
            pIntro.style.cssText = 'color:#666; font-size:1.2rem;';
            pIntro.textContent = 'Selamat! Kamu menduduki peringkat ke-';

            const rankDiv = document.createElement('div');
            rankDiv.className = 'teks_emas';
            rankDiv.textContent = `#${myData.rank}`;

            const scoreH2 = document.createElement('h2');
            scoreH2.style.color = '#333';
            scoreH2.textContent = `${medali} dengan ${myData.score} Poin ${medali}`;

            const pThanks = document.createElement('p');
            pThanks.style.cssText = 'color:#888; margin-top:15px;';
            pThanks.textContent = 'Terima kasih sudah berpartisipasi!';

            wadah.appendChild(pIntro);
            wadah.appendChild(rankDiv);
            wadah.appendChild(scoreH2);
            wadah.appendChild(pThanks);
        } else {
            const pEmpty = document.createElement('p');
            pEmpty.style.cssText = 'color:#666; font-size:1.2rem;';
            pEmpty.textContent = 'Terima kasih sudah bermain!';
            wadah.appendChild(pEmpty);
        }

        const link = document.createElement('a');
        link.href = '/podium.html';
        link.className = 'tombol tombol_mulai';
        link.style.cssText = 'display:inline-block; margin-top:18px; text-decoration:none;';
        link.textContent = '🏆 Lihat Podium Juara';
        wadah.appendChild(link);

        const btnOut = document.createElement('button');
        btnOut.type = 'button';
        btnOut.className = 'btn_ganti_nama';
        btnOut.style.cssText = 'display:block; margin:12px auto 0 auto; color:#dc3545;';
        btnOut.textContent = 'Keluar dari Room';
        btnOut.addEventListener('click', async () => {
            const ok = await dialog.confirm('Keluar dari sesi game saat ini?', {
                title: 'Keluar Room',
                okText: 'Keluar',
                danger: true
            });
            if (ok) keluarRoomPlayer();
        });
        wadah.appendChild(btnOut);
    }

    // === 1 LISTENER TERKONSOLIDASI PER EVENT SOCKET.IO ===
    socket.on('connect', () => {
        if (statusKoneksiEl) statusKoneksiEl.textContent = '🟢 Terhubung';
        emitAutoRejoin();
    });

    socket.on('disconnect', () => {
        if (statusKoneksiEl) statusKoneksiEl.textContent = '🔴 Terputus';
    });

    socket.on('public-stats', (stats) => {
        if (!stats) return;
        const countEl = document.getElementById('infoLobbyCount');
        if (countEl) countEl.textContent = `👥 ${stats.totalPlayers || 0} Pemain di Lobby`;
    });

    socket.on('matakuliah-changed', (payload) => {
        if (!payload) return;
        const mkEl = document.getElementById('infoMatakuliahTunggu');
        if (mkEl) {
            const label = payload.activeMatakuliah === 'ALL' ? 'Semua Matakuliah' : payload.activeMatakuliah;
            mkEl.textContent = `📚 ${label} (${payload.totalForActive || 0} Soal)`;
        }
    });

    socket.on('join-success', (info) => {
        isPlayerJoined = true;
        if (info && info.playerId) {
            myPlayerId = info.playerId;
            localStorage.setItem('kahoot_playerId', myPlayerId);
        }
        if (info && info.sessionToken) {
            mySessionToken = info.sessionToken;
            localStorage.setItem('kahoot_sessionToken', mySessionToken);
        }
        if (info && info.name) {
            myCurrentName = info.name;
            localStorage.setItem('kahoot_playerName', myCurrentName);
        }
        // Jika bukan reconnect (mis. server habis restart), bersihkan skor/streak basi dari sesi lama
        if (info && info.reconnected === false) {
            clearRoundStorage();
        }
        if (info && typeof info.score === 'number') {
            lastKnownScore = info.score;
            sessionStorage.setItem('kahoot_score', String(lastKnownScore));
        }

        localStorage.setItem('kahoot_playerJoined', '1');
        pesanErrorLogin.classList.add('layar_sembunyi');
        document.getElementById('teksTunggu').textContent = 'Kamu sudah masuk!';
        document.getElementById('infoNamaTunggu').textContent = `Bermain sebagai: ${myCurrentName}`;
        updateHudSkor();
        showOnlyPanel(pTunggu);
    });

    socket.on('join-rejected', (pesan) => {
        resetLocalSessionState({ clearAuth: true });
        showOnlyPanel(pLogin);
        pesanErrorLogin.textContent = pesan || 'Gagal bergabung ke room.';
        pesanErrorLogin.classList.remove('layar_sembunyi');
    });

    socket.on('kicked', (pesan) => {
        resetLocalSessionState({ clearAuth: true });
        showOnlyPanel(pLogin);
        pesanErrorLogin.textContent = pesan || 'Kamu dikeluarkan oleh Host.';
        pesanErrorLogin.classList.remove('layar_sembunyi');
    });

    socket.on('phase-reading', (d) => {
        if (!isPlayerJoined) return;
        sudahMenjawab = false;
        jawabanSaya = null;
        sudahTampilHasilRonde = false;
        sessionStorage.removeItem('kahoot_lastAnswer');

        hentikanTimerJawabPlayer();
        resetPageBackground();
        showOnlyPanel(pGame);
        setTombolAktif(false);
        statusPlayer.textContent = '⏳ WAKTU BACA SOAL...';

        if (d && d.questionNumber) {
            const mkTag = d.matakuliah ? `${d.matakuliah} • ` : '';
            document.getElementById('hudSoalPlayer').textContent = `📚 ${mkTag}Soal ${d.questionNumber} / ${d.totalQuestions}`;
        }
        if (d && typeof d.time === 'number') {
            startProgressBar(d.time, d.totalTime || d.time, true);
        }
    });

    socket.on('phase-answering', (d) => {
        if (!isPlayerJoined) return;
        setTombolAktif(true);
        statusPlayer.textContent = '⚡ CEPAT PILIH!';
        if (d && typeof d.time === 'number') {
            mulaiTimerJawabPlayer(d.time);
            startProgressBar(d.time, d.totalTime || d.time, false);
        }
    });

    socket.on('answer-result', (data) => {
        renderRoundResult(data, { fromImmediateAnswer: true });
    });

    socket.on('time-up', (data) => {
        hentikanTimerJawabPlayer();
        if (!isPlayerJoined) return;
        if (sudahTampilHasilRonde) {
            const myData = (data && data.leaderboard || []).find(p => p.id === myPlayerId);
            const rankEl = document.getElementById('hasilRankText');
            const scoreEl = document.getElementById('hasilSkorText');
            const statusEl = document.getElementById('statusMenungguSoalBerikutnya');
            if (myData) {
                if (rankEl) rankEl.textContent = `Posisi #${myData.rank} 🏆`;
                if (scoreEl) scoreEl.textContent = `Total Skor: ${myData.score} Pts`;
                lastKnownScore = myData.score;
                sessionStorage.setItem('kahoot_score', String(lastKnownScore));
                updateHudSkor();
            }
            if (statusEl) statusEl.textContent = 'Menunggu Host lanjut ke soal berikutnya...';
            return;
        }
        renderRoundResult(data);
    });

    socket.on('player-restore-result', (data) => {
        renderRoundResult(data, { fromRestore: true });
    });

    socket.on('quiz-finished', (finalLeaderboard) => {
        hentikanTimerJawabPlayer();
        hentikanProgressBar();
        if (!isPlayerJoined) return;
        resetPageBackground();
        showOnlyPanel(pApresiasi);
        renderFinalApresiasi(finalLeaderboard);
    });

    socket.on('game-reset', () => {
        hentikanTimerJawabPlayer();
        hentikanProgressBar();
        if (!isPlayerJoined) return;
        clearRoundStorage();
        sudahMenjawab = false;
        jawabanSaya = null;
        sudahTampilHasilRonde = false;
        resetPageBackground();
        updateHudSkor();
        showOnlyPanel(pTunggu);
        document.getElementById('teksTunggu').textContent = 'Admin kembali ke panel awal.';
    });
})();
