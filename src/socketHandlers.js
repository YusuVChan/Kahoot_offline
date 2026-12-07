const { HOST_PIN } = require('./config');

function requireHost(socket, handler) {
    return (...args) => {
        if (!socket.data.isHost) {
            socket.emit('host-auth-required', 'Akses ditolak: autentikasi PIN Host diperlukan.');
            return;
        }
        handler(...args);
    };
}

function registerSocketHandlers(io, questionStore, gameEngine) {
    function broadcastQuestionsAndCourses() {
        io.to('hosts').emit('update-question-list', questionStore.getAll());
        io.emit('matakuliah-changed', questionStore.getMatakuliahPayload(gameEngine.activeMatakuliah));
        io.emit('public-stats', gameEngine.getPublicStatsPayload());
    }

    io.on('connection', (socket) => {
        socket.data.isHost = false;

        // Klien publik hanya menerima metadata aman (tanpa correctAnswer & tanpa playerId/token)
        socket.emit('matakuliah-changed', questionStore.getMatakuliahPayload(gameEngine.activeMatakuliah));
        socket.emit('public-stats', gameEngine.getPublicStatsPayload());

        // Autentikasi Host berbasis PIN
        socket.on('host-auth', (rawPin, ack) => {
            const candidate = String(rawPin || '').trim();
            if (candidate && candidate === HOST_PIN) {
                socket.data.isHost = true;
                socket.join('hosts');
                socket.emit('update-question-list', questionStore.getAll());
                socket.emit('matakuliah-changed', questionStore.getMatakuliahPayload(gameEngine.activeMatakuliah));
                socket.emit('update-players', gameEngine.serializePlayersForHost());
                socket.emit('host-state', gameEngine.getHostStatePayload());
                if (typeof ack === 'function') ack({ ok: true });
            } else {
                socket.data.isHost = false;
                if (typeof ack === 'function') ack({ ok: false, error: 'PIN Host salah. Periksa terminal server.' });
            }
        });

        // === EVENT ADMINISTRATIF HOST (TERLINDUNGI requireHost) ===
        socket.on('save-question', requireHost(socket, (qData) => {
            const res = questionStore.saveQuestion(qData);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('delete-question', requireHost(socket, (id) => {
            const res = questionStore.deleteQuestion(id);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('create-matakuliah', requireHost(socket, (rawName) => {
            const res = questionStore.createMatakuliah(rawName);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            if (gameEngine.currentQuestionIndex === -1) {
                gameEngine.activeMatakuliah = res.name;
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('delete-matakuliah', requireHost(socket, (rawName) => {
            const res = questionStore.deleteMatakuliah(rawName);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            if (gameEngine.activeMatakuliah === res.name) {
                gameEngine.activeMatakuliah = 'ALL';
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('rename-matakuliah', requireHost(socket, (payload) => {
            const oldName = payload && payload.oldName;
            const newName = payload && payload.newName;
            const res = questionStore.renameMatakuliah(oldName, newName);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            if (gameEngine.activeMatakuliah === res.oldName) {
                gameEngine.activeMatakuliah = res.newName;
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('import-matakuliah', requireHost(socket, (payload) => {
            const res = questionStore.importMatakuliah(payload);
            if (!res.ok) {
                socket.emit('host-error', res.error);
                return;
            }
            if (gameEngine.currentQuestionIndex === -1) {
                gameEngine.activeMatakuliah = res.name;
            }
            broadcastQuestionsAndCourses();
        }));

        socket.on('reload-matakuliah-files', requireHost(socket, () => {
            questionStore.load();
            gameEngine.ensureActiveMatakuliahValid();
            broadcastQuestionsAndCourses();
        }));

        socket.on('set-matakuliah', requireHost(socket, (mk) => {
            gameEngine.setMatakuliah(mk);
        }));

        socket.on('request-players-update', requireHost(socket, () => {
            socket.emit('update-players', gameEngine.serializePlayersForHost());
        }));

        socket.on('next-question', requireHost(socket, () => {
            gameEngine.nextQuestion(socket);
        }));

        socket.on('force-stop', requireHost(socket, (opts) => {
            gameEngine.forceStop(opts);
        }));

        socket.on('kick-player', requireHost(socket, (playerId) => {
            gameEngine.removePlayer(playerId, { kicked: true });
        }));

        socket.on('get-host-state', requireHost(socket, () => {
            socket.emit('host-state', gameEngine.getHostStatePayload());
        }));

        // === EVENT PUBLIK / PEMAIN ===
        socket.on('join-game', (data) => {
            gameEngine.joinPlayer(socket, data);
        });

        socket.on('submit-answer', (answer) => {
            gameEngine.submitAnswer(socket, answer);
        });

        socket.on('leave-game', () => {
            // Hanya mengizinkan socket menghapus pemain miliknya sendiri
            const pid = gameEngine.socketToPlayer.get(socket.id);
            if (pid) {
                gameEngine.removePlayer(pid, { kicked: false });
            }
        });

        socket.on('get-podium', () => {
            socket.emit('podium-data', gameEngine.lastFinalLeaderboard || gameEngine.getLeaderboard());
        });

        socket.on('disconnect', () => {
            gameEngine.handleDisconnect(socket.id);
        });
    });
}

module.exports = { registerSocketHandlers };
