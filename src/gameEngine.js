const crypto = require('crypto');
const { MAX_POINTS, MAX_NAME_LENGTH, VALID_COLORS } = require('./config');

class GameEngine {
    constructor(questionStore, io) {
        this.questionStore = questionStore;
        this.io = io;

        this.players = new Map();        // playerId -> { name, score, sessionToken }
        this.socketToPlayer = new Map(); // socket.id -> playerId

        this.isRoomLocked = false;
        this.currentQuestionIndex = -1;
        this.questionStartTime = null;
        this.currentPhaseTimeout = null;
        this.currentPhase = 'idle'; // 'idle' | 'reading' | 'answering'

        this.activeMatakuliah = 'ALL';
        this.activeSessionQuestions = [];

        this.answersThisRound = new Set();
        this.answersMapThisRound = new Map();
        this.roundPointsThisRound = new Map();

        this.lastTimeUpPayload = null;
        this.lastFinalLeaderboard = null;

        this.playerBroadcastTimer = null;
    }

    buildQuestionPayload(q, questionNumber, totalQuestions, extra = {}) {
        if (!q) return null;
        return {
            question: q.text,
            image: q.image,
            optMerah: q.optMerah,
            imgMerah: q.imgMerah,
            optBiru: q.optBiru,
            imgBiru: q.imgBiru,
            optKuning: q.optKuning,
            imgKuning: q.imgKuning,
            optHijau: q.optHijau,
            imgHijau: q.imgHijau,
            matakuliah: q.matakuliah,
            activeMatakuliah: this.activeMatakuliah,
            questionNumber,
            totalQuestions,
            ...extra
        };
    }

    getCurrentQuestion() {
        if (this.currentQuestionIndex < 0 || this.currentQuestionIndex >= this.activeSessionQuestions.length) {
            return null;
        }
        return this.activeSessionQuestions[this.currentQuestionIndex];
    }

    serializePlayersForHost() {
        const obj = {};
        for (const [id, data] of this.players.entries()) {
            obj[id] = { name: data.name, score: data.score };
        }
        return obj;
    }

    getLeaderboard() {
        return Array.from(this.players.entries())
            .map(([id, data]) => ({ id, name: data.name, score: data.score }))
            .sort((a, b) => b.score - a.score)
            .map((player, index) => ({
                id: player.id,
                name: player.name,
                score: player.score,
                rank: index + 1
            }));
    }

    getAnswerCounts() {
        const counts = { Merah: 0, Biru: 0, Kuning: 0, Hijau: 0 };
        for (const ans of this.answersMapThisRound.values()) {
            if (Object.prototype.hasOwnProperty.call(counts, ans)) counts[ans]++;
        }
        return counts;
    }

    getRoundPointsObject() {
        const obj = {};
        for (const [pid, pts] of this.roundPointsThisRound.entries()) {
            obj[pid] = pts;
        }
        return obj;
    }

    getAnswerProgressPayload() {
        return {
            answeredCount: this.answersThisRound.size,
            totalPlayers: this.players.size,
            answeredPlayerIds: Array.from(this.answersThisRound)
        };
    }

    getPublicStatsPayload() {
        return {
            totalQuestions: this.questionStore.getAll().length,
            totalPlayers: this.players.size
        };
    }

    emitAnswerProgress() {
        this.io.to('hosts').emit('answer-progress', this.getAnswerProgressPayload());
    }

    broadcastPlayersNow() {
        if (this.playerBroadcastTimer) {
            clearTimeout(this.playerBroadcastTimer);
            this.playerBroadcastTimer = null;
        }
        this.io.to('hosts').emit('update-players', this.serializePlayersForHost());
        this.io.emit('public-stats', this.getPublicStatsPayload());
    }

    schedulePlayersBroadcast() {
        if (this.playerBroadcastTimer) return;
        this.playerBroadcastTimer = setTimeout(() => {
            this.playerBroadcastTimer = null;
            this.io.to('hosts').emit('update-players', this.serializePlayersForHost());
            this.io.emit('public-stats', this.getPublicStatsPayload());
        }, 120);
    }

    setMatakuliah(rawMk) {
        const nextMk = (rawMk && String(rawMk).trim()) ? String(rawMk).trim() : 'ALL';
        if (this.currentQuestionIndex === -1) {
            if (nextMk !== 'ALL' && !this.questionStore.hasCourse(nextMk)) {
                this.activeMatakuliah = 'ALL';
            } else {
                this.activeMatakuliah = nextMk;
            }
            this.io.emit('matakuliah-changed', this.questionStore.getMatakuliahPayload(this.activeMatakuliah));
        }
    }

    ensureActiveMatakuliahValid() {
        if (this.activeMatakuliah !== 'ALL' && !this.questionStore.hasCourse(this.activeMatakuliah)) {
            this.activeMatakuliah = 'ALL';
        }
    }

    triggerTimeUp() {
        this.currentPhase = 'idle';
        if (this.currentPhaseTimeout) {
            clearTimeout(this.currentPhaseTimeout);
            this.currentPhaseTimeout = null;
        }
        const currentQ = this.getCurrentQuestion();
        const leaderboard = this.getLeaderboard();
        this.lastTimeUpPayload = {
            correctAnswer: currentQ ? currentQ.correctAnswer : null,
            leaderboard,
            answerCounts: this.getAnswerCounts(),
            roundPoints: this.getRoundPointsObject()
        };
        this.broadcastPlayersNow();
        this.emitAnswerProgress();
        this.io.emit('time-up', this.lastTimeUpPayload);
    }

    joinPlayer(socket, data) {
        if (!data || typeof data !== 'object') {
            socket.emit('join-rejected', 'Data login tidak valid.');
            return;
        }
        const cleanName = String(data.name || '').trim().slice(0, MAX_NAME_LENGTH);
        if (!cleanName) {
            socket.emit('join-rejected', 'Masukkan nama panggilan terlebih dahulu.');
            return;
        }

        const reqPlayerId = typeof data.playerId === 'string' ? data.playerId.trim() : '';
        const reqToken = typeof data.sessionToken === 'string' ? data.sessionToken.trim() : '';
        const existing = reqPlayerId ? this.players.get(reqPlayerId) : null;

        if (existing) {
            if (!reqToken || existing.sessionToken !== reqToken) {
                socket.emit('join-rejected', 'Sesi tidak valid atau sudah digunakan perangkat lain. Silakan gabung ulang.');
                return;
            }

            this.socketToPlayer.set(socket.id, reqPlayerId);
            existing.name = cleanName;
            socket.emit('join-success', {
                playerId: reqPlayerId,
                sessionToken: existing.sessionToken,
                name: existing.name,
                score: existing.score,
                reconnected: true
            });

            if (this.currentPhase !== 'idle' && this.currentQuestionIndex >= 0) {
                const currentQ = this.getCurrentQuestion();
                const sessionTotal = this.activeSessionQuestions.length;
                if (this.answersThisRound.has(reqPlayerId)) {
                    socket.emit('player-restore-result', {
                        correctAnswer: currentQ ? currentQ.correctAnswer : null,
                        leaderboard: this.getLeaderboard(),
                        answerCounts: this.getAnswerCounts(),
                        roundPoints: this.getRoundPointsObject(),
                        myAnswer: this.answersMapThisRound.get(reqPlayerId) || null,
                        totalScore: existing.score,
                        questionNumber: this.currentQuestionIndex + 1,
                        totalQuestions: sessionTotal,
                        isRoundActive: true
                    });
                } else if (currentQ) {
                    const elapsedSec = this.questionStartTime
                        ? Math.floor((Date.now() - this.questionStartTime) / 1000)
                        : 0;
                    const qPayload = this.buildQuestionPayload(
                        currentQ,
                        this.currentQuestionIndex + 1,
                        sessionTotal
                    );

                    if (this.currentPhase === 'reading') {
                        qPayload.time = Math.max(0, currentQ.readTime - elapsedSec);
                        qPayload.totalTime = currentQ.readTime;
                        socket.emit('phase-reading', qPayload);
                    } else if (this.currentPhase === 'answering') {
                        qPayload.time = 0;
                        qPayload.totalTime = currentQ.readTime;
                        socket.emit('phase-reading', qPayload);
                        socket.emit('phase-answering', {
                            time: Math.max(0, currentQ.answerTime - elapsedSec),
                            totalTime: currentQ.answerTime
                        });
                    }
                }
            } else if (this.lastFinalLeaderboard !== null) {
                socket.emit('quiz-finished', this.lastFinalLeaderboard);
            } else if (this.lastTimeUpPayload !== null) {
                socket.emit('player-restore-result', {
                    ...this.lastTimeUpPayload,
                    totalScore: existing.score,
                    myAnswer: this.answersMapThisRound.get(reqPlayerId) || null
                });
            }
        } else {
            if (this.isRoomLocked) {
                socket.emit('join-rejected', 'Maaf, kuis sudah berlangsung!');
                return;
            }
            const newId = crypto.randomUUID();
            const newToken = crypto.randomBytes(16).toString('hex');
            this.players.set(newId, {
                name: cleanName,
                score: 0,
                sessionToken: newToken
            });
            this.socketToPlayer.set(socket.id, newId);
            socket.emit('join-success', {
                playerId: newId,
                sessionToken: newToken,
                name: cleanName,
                score: 0,
                reconnected: false
            });
        }

        this.broadcastPlayersNow();
    }

    nextQuestion(hostSocket) {
        // Cegah double-click atau tab Host ganda melewati soal saat ronde aktif
        if (this.currentPhase !== 'idle') return;
        if (this.lastFinalLeaderboard !== null) return;

        if (this.currentQuestionIndex === -1) {
            this.activeSessionQuestions = [...this.questionStore.getByMatakuliah(this.activeMatakuliah)];
            if (this.activeSessionQuestions.length === 0) {
                hostSocket.emit('host-error', 'Belum ada soal pada matakuliah yang dipilih!');
                return;
            }
        }

        if (!this.isRoomLocked) this.isRoomLocked = true;
        this.currentQuestionIndex++;
        if (this.currentPhaseTimeout) {
            clearTimeout(this.currentPhaseTimeout);
            this.currentPhaseTimeout = null;
        }

        this.answersThisRound.clear();
        this.answersMapThisRound.clear();
        this.roundPointsThisRound.clear();
        this.lastTimeUpPayload = null;

        if (this.currentQuestionIndex < this.activeSessionQuestions.length) {
            const currentQ = this.activeSessionQuestions[this.currentQuestionIndex];
            this.currentPhase = 'reading';
            this.questionStartTime = Date.now();

            const payload = this.buildQuestionPayload(
                currentQ,
                this.currentQuestionIndex + 1,
                this.activeSessionQuestions.length,
                { time: currentQ.readTime, totalTime: currentQ.readTime }
            );

            this.io.emit('phase-reading', payload);
            this.emitAnswerProgress();

            this.currentPhaseTimeout = setTimeout(() => {
                this.currentPhase = 'answering';
                this.questionStartTime = Date.now();

                if (this.players.size === 0) {
                    this.triggerTimeUp();
                    return;
                }

                this.io.emit('phase-answering', {
                    time: currentQ.answerTime,
                    totalTime: currentQ.answerTime
                });
                this.emitAnswerProgress();

                this.currentPhaseTimeout = setTimeout(() => {
                    this.triggerTimeUp();
                }, currentQ.answerTime * 1000);
            }, currentQ.readTime * 1000);
        } else {
            this.currentPhase = 'idle';
            this.lastFinalLeaderboard = this.getLeaderboard();
            this.io.emit('quiz-finished', this.lastFinalLeaderboard);
            this.io.emit('podium-data', this.lastFinalLeaderboard);
        }
    }

    submitAnswer(socket, answer) {
        if (this.currentPhase !== 'answering') return;
        if (!VALID_COLORS.has(answer)) return;

        const playerId = this.socketToPlayer.get(socket.id);
        const player = playerId ? this.players.get(playerId) : null;
        const currentQ = this.getCurrentQuestion();

        if (!player || !this.questionStartTime || !currentQ || this.answersThisRound.has(playerId)) {
            return;
        }

        this.answersThisRound.add(playerId);
        this.answersMapThisRound.set(playerId, answer);

        const maxTimeMs = Math.max(1000, (Number(currentQ.answerTime) || 15) * 1000);
        const clampedTime = Math.min(Math.max(0, Date.now() - this.questionStartTime), maxTimeMs);

        let pointsEarned = 0;
        if (answer === currentQ.correctAnswer) {
            pointsEarned = Math.round((1 - (clampedTime / maxTimeMs) / 2) * MAX_POINTS);
        }

        player.score += pointsEarned;
        this.roundPointsThisRound.set(playerId, pointsEarned);

        socket.emit('answer-result', {
            myAnswer: answer,
            correctAnswer: currentQ.correctAnswer,
            pointsEarned,
            totalScore: player.score,
            leaderboard: this.getLeaderboard(),
            roundPoints: this.getRoundPointsObject(),
            questionNumber: this.currentQuestionIndex + 1
        });

        this.schedulePlayersBroadcast();
        this.emitAnswerProgress();

        if (this.answersThisRound.size >= this.players.size) {
            this.triggerTimeUp();
        }
    }

    forceStop(opts) {
        this.currentPhase = 'idle';
        this.currentQuestionIndex = -1;
        this.isRoomLocked = false;
        this.activeSessionQuestions = [];
        this.lastFinalLeaderboard = null;
        this.lastTimeUpPayload = null;
        this.answersMapThisRound.clear();
        this.roundPointsThisRound.clear();
        this.answersThisRound.clear();

        if (this.currentPhaseTimeout) {
            clearTimeout(this.currentPhaseTimeout);
            this.currentPhaseTimeout = null;
        }
        this.questionStartTime = null;

        for (const player of this.players.values()) {
            player.score = 0;
        }

        if (opts && typeof opts === 'object' && opts.nextMatakuliah) {
            const candidate = String(opts.nextMatakuliah).trim() || 'ALL';
            this.activeMatakuliah = (candidate === 'ALL' || this.questionStore.hasCourse(candidate))
                ? candidate
                : 'ALL';
        }

        this.io.emit('game-reset');
        this.broadcastPlayersNow();
        this.io.emit('matakuliah-changed', this.questionStore.getMatakuliahPayload(this.activeMatakuliah));
    }

    removePlayer(playerId, { kicked = false } = {}) {
        if (!playerId || !this.players.has(playerId)) return false;

        this.players.delete(playerId);
        this.answersThisRound.delete(playerId);
        this.answersMapThisRound.delete(playerId);
        this.roundPointsThisRound.delete(playerId);

        for (const [sid, pid] of this.socketToPlayer.entries()) {
            if (pid === playerId) {
                if (kicked) {
                    this.io.to(sid).emit('kicked', 'Kamu dikeluarkan oleh Host dari room.');
                }
                this.socketToPlayer.delete(sid);
            }
        }

        if (this.lastTimeUpPayload !== null) {
            this.lastTimeUpPayload.leaderboard = this.getLeaderboard();
            this.lastTimeUpPayload.answerCounts = this.getAnswerCounts();
            this.lastTimeUpPayload.roundPoints = this.getRoundPointsObject();
        }
        if (this.lastFinalLeaderboard !== null) {
            this.lastFinalLeaderboard = this.getLeaderboard();
            this.io.emit('podium-data', this.lastFinalLeaderboard);
        }

        this.broadcastPlayersNow();
        this.emitAnswerProgress();

        if (this.currentPhase === 'answering' && this.answersThisRound.size >= this.players.size) {
            this.triggerTimeUp();
        }
        return true;
    }

    getHostStatePayload() {
        const pool = this.activeSessionQuestions;
        const currentQ = this.getCurrentQuestion();
        let remainingTime = 0;
        let totalTime = 1;

        if (currentQ && this.questionStartTime) {
            const elapsed = Math.floor((Date.now() - this.questionStartTime) / 1000);
            if (this.currentPhase === 'reading') {
                remainingTime = Math.max(0, currentQ.readTime - elapsed);
                totalTime = currentQ.readTime;
            } else if (this.currentPhase === 'answering') {
                remainingTime = Math.max(0, currentQ.answerTime - elapsed);
                totalTime = currentQ.answerTime;
            }
        }

        return {
            phase: this.currentPhase,
            isRoomLocked: this.isRoomLocked,
            activeMatakuliah: this.activeMatakuliah,
            questionIndex: this.currentQuestionIndex,
            totalQuestions: pool.length,
            remainingTime,
            totalTime,
            questionPayload: currentQ
                ? this.buildQuestionPayload(currentQ, this.currentQuestionIndex + 1, pool.length)
                : null,
            lastTimeUpPayload: this.lastTimeUpPayload,
            lastFinalLeaderboard: this.lastFinalLeaderboard,
            answerProgress: this.getAnswerProgressPayload()
        };
    }

    handleDisconnect(socketId) {
        this.socketToPlayer.delete(socketId);
    }

    shutdown() {
        if (this.currentPhaseTimeout) {
            clearTimeout(this.currentPhaseTimeout);
            this.currentPhaseTimeout = null;
        }
        if (this.playerBroadcastTimer) {
            clearTimeout(this.playerBroadcastTimer);
            this.playerBroadcastTimer = null;
        }
    }
}

module.exports = { GameEngine };
