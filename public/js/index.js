(function () {
    const socket = io();
    if (window.KahootUI) window.KahootUI.initContrastTheme();
    const quickNamaInput = document.getElementById('quickNamaInput');
    const btnPortalPlayer = document.getElementById('btnPortalPlayer');

    const savedName = (localStorage.getItem('kahoot_playerName') || '').trim();
    if (savedName) quickNamaInput.value = savedName;

    if (localStorage.getItem('kahoot_playerJoined') === '1' && savedName) {
        document.getElementById('portalResumeNama').textContent = savedName;
        document.getElementById('portalResumeBanner').classList.remove('layar_sembunyi');
    }

    function persistQuickName() {
        const val = (quickNamaInput.value || '').trim().slice(0, 24);
        if (val) localStorage.setItem('kahoot_playerName', val);
    }

    btnPortalPlayer.addEventListener('click', persistQuickName);
    quickNamaInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            persistQuickName();
            window.location.href = '/player.html';
        }
    });

    socket.on('public-stats', (stats) => {
        if (!stats) return;
        document.getElementById('portalStatSoal').textContent = `📝 ${stats.totalQuestions || 0} Soal Tersedia`;
        document.getElementById('portalStatPemain').textContent = `👥 ${stats.totalPlayers || 0} Pemain Online`;
    });
})();
