(function () {
    const socket = io();
    const sound = window.KahootAudio.createSoundEngine('kahoot_sfx_enabled');
    window.KahootUI.initContrastTheme();

    const btnToggleMusicPodium = document.getElementById('btnToggleMusicPodium');
    const btnToggleSfxPodium = document.getElementById('btnToggleSfxPodium');

    const music = window.KahootAudio.createMusicPlayer({
        onChange(state) {
            if (!btnToggleMusicPodium) return;
            if (!state.enabled) {
                btnToggleMusicPodium.textContent = '🔇 Lagu: OFF';
            } else if (state.tracks.length === 0) {
                btnToggleMusicPodium.textContent = '🎵 Lagu: Kosong';
            } else {
                btnToggleMusicPodium.textContent = '🎵 Lagu: ON';
            }
        }
    });

    function refreshSfxBtn() {
        if (btnToggleSfxPodium) {
            btnToggleSfxPodium.textContent = sound.isEnabled() ? '🔊 SFX: ON' : '🔇 SFX: OFF';
        }
    }
    refreshSfxBtn();

    if (btnToggleSfxPodium) {
        btnToggleSfxPodium.addEventListener('click', () => {
            const on = sound.toggle();
            refreshSfxBtn();
            if (on) sound.play('start');
        });
    }
    if (btnToggleMusicPodium) {
        btnToggleMusicPodium.addEventListener('click', () => {
            music.toggle();
        });
    }

    music.loadTracks({ autoPlay: true });

    const panggungPodium = document.getElementById('panggungPodium');
    const infoKosong = document.getElementById('infoKosong');
    const peringkatLainnyaWrap = document.getElementById('peringkatLainnyaWrap');
    const listPeringkatLainnya = document.getElementById('listPeringkatLainnya');

    const MAX_CONFETTI = 300;
    const confettiCanvas = document.getElementById('confettiCanvas');
    const confettiCtx = confettiCanvas.getContext('2d');

    let confettiPieces = [];
    let confettiRaf = null;
    let lastCelebratedKey = '';

    function resizeConfetti() {
        confettiCanvas.width = window.innerWidth;
        confettiCanvas.height = window.innerHeight;
    }
    window.addEventListener('resize', resizeConfetti);
    resizeConfetti();

    function launchConfetti() {
        const isProj = window.KahootUI.isProjectorTheme();
        const colors = isProj
            ? ['#B45309', '#C81E1E', '#0052CC', '#047857', '#7C3AED', '#111827']
            : ['#FFD700', '#FF3A20', '#06BEE1', '#6BD425', '#F49F0A', '#ffffff'];
        const roomLeft = Math.max(0, MAX_CONFETTI - confettiPieces.length);
        const spawnCount = Math.min(120, roomLeft);

        for (let i = 0; i < spawnCount; i++) {
            confettiPieces.push({
                x: Math.random() * confettiCanvas.width,
                y: -20 - Math.random() * confettiCanvas.height * 0.4,
                w: 7 + Math.random() * 6,
                h: 10 + Math.random() * 8,
                vx: (Math.random() - 0.5) * 3.5,
                vy: 2.5 + Math.random() * 4,
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 0.16,
                color: colors[i % colors.length],
                life: 260 + Math.random() * 120
            });
        }
        if (!confettiRaf && confettiPieces.length > 0) animateConfetti();
    }

    function animateConfetti() {
        confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiPieces = confettiPieces.filter(p => p.life > 0 && p.y < confettiCanvas.height + 40);
        for (const p of confettiPieces) {
            p.x += p.vx;
            p.y += p.vy;
            p.rot += p.vrot;
            p.life--;
            confettiCtx.save();
            confettiCtx.translate(p.x, p.y);
            confettiCtx.rotate(p.rot);
            confettiCtx.fillStyle = p.color;
            confettiCtx.globalAlpha = Math.min(1, p.life / 45);
            confettiCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            confettiCtx.restore();
        }
        if (confettiPieces.length > 0) {
            confettiRaf = requestAnimationFrame(animateConfetti);
        } else {
            confettiRaf = null;
        }
    }

    function replayPodiumAnimation() {
        document.querySelectorAll('#panggungPodium .kartu_pemain_podium, #panggungPodium .tiang_podium').forEach(el => {
            el.style.animation = 'none';
            void el.offsetWidth;
            el.style.animation = '';
        });
        launchConfetti();
        sound.play('fanfare');
    }

    document.getElementById('btnRayakanPodium').addEventListener('click', replayPodiumAnimation);
    document.getElementById('btnFullscreenPodium').addEventListener('click', window.KahootUI.toggleFullscreen);

    function renderTop3(leaderboard, { celebrate = true } = {}) {
        const list = Array.isArray(leaderboard) ? leaderboard : [];
        const sorted = [...list].sort((a, b) => b.score - a.score);

        if (sorted.length === 0) {
            panggungPodium.classList.add('layar_sembunyi');
            infoKosong.classList.remove('layar_sembunyi');
            peringkatLainnyaWrap.classList.add('layar_sembunyi');
            return;
        }

        panggungPodium.classList.remove('layar_sembunyi');
        infoKosong.classList.add('layar_sembunyi');

        [1, 2, 3].forEach((rank) => {
            const player = sorted[rank - 1];
            const slot = document.getElementById(`slotJuara${rank}`);
            const namaEl = document.getElementById(`namaJuara${rank}`);
            const skorEl = document.getElementById(`skorJuara${rank}`);
            if (player) {
                slot.style.visibility = 'visible';
                namaEl.textContent = player.name;
                skorEl.textContent = `${player.score} Pts`;
            } else {
                slot.style.visibility = 'hidden';
                namaEl.textContent = '-';
                skorEl.textContent = '0 Pts';
            }
        });

        const others = sorted.slice(3);
        listPeringkatLainnya.innerHTML = '';
        if (others.length > 0) {
            peringkatLainnyaWrap.classList.remove('layar_sembunyi');
            others.forEach((p, idx) => {
                const row = document.createElement('div');
                row.className = 'item_peringkat_lain';
                const left = document.createElement('span');
                left.textContent = `#${idx + 4} ${p.name}`;
                const right = document.createElement('span');
                right.textContent = `${p.score} Pts`;
                row.appendChild(left);
                row.appendChild(right);
                listPeringkatLainnya.appendChild(row);
            });
        } else {
            peringkatLainnyaWrap.classList.add('layar_sembunyi');
        }

        const key = sorted.slice(0, 3).map(p => `${p.name}:${p.score}`).join('|');
        if (celebrate && key && key !== lastCelebratedKey) {
            lastCelebratedKey = key;
            launchConfetti();
        }
    }

    socket.emit('get-podium');
    socket.on('podium-data', (data) => renderTop3(data, { celebrate: true }));
    socket.on('quiz-finished', (data) => renderTop3(data, { celebrate: true }));
})();
