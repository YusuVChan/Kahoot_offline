const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = Number(process.env.PORT) || 3000;

function getLocalUrls() {
    const interfaces = os.networkInterfaces();
    const urls = [];
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name] || []) {
            if (iface.family === 'IPv4' && !iface.internal) {
                urls.push(`http://${iface.address}:${PORT}`);
            }
        }
    }
    if (urls.length === 0) urls.push(`http://localhost:${PORT}`);
    return urls;
}

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/server-info', (req, res) => {
    res.json({ port: PORT, urls: getLocalUrls() });
});

app.use(express.static('public', {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store');
        }
    }
}));

const DB_FILE = path.join(__dirname, 'data', 'questions.json');
const MATAKULIAH_DIR = path.join(__dirname, 'data', 'matakuliah');

function normalizeQuestion(q, fallbackMk) {
    const mk = (q && q.matakuliah ? String(q.matakuliah).trim() : '') || fallbackMk || 'Umum';
    return { ...q, matakuliah: mk };
}

function toMatakuliahSlug(name) {
    const base = String(name || 'umum')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return base || 'matakuliah';
}

let matakuliahFileMap = {};
let registeredCourses = new Set();

function ensureMatakuliahDir() {
    if (!fs.existsSync(MATAKULIAH_DIR)) {
        fs.mkdirSync(MATAKULIAH_DIR, { recursive: true });
    }
}

function allocateFileNameForMatakuliah(mkName) {
    if (matakuliahFileMap[mkName]) return matakuliahFileMap[mkName];
    const usedFiles = new Set(Object.values(matakuliahFileMap));
    const baseSlug = toMatakuliahSlug(mkName);
    let candidate = `${baseSlug}.json`;
    let n = 2;
    while (usedFiles.has(candidate)) {
        candidate = `${baseSlug}-${n}.json`;
        n++;
    }
    matakuliahFileMap[mkName] = candidate;
    return candidate;
}

function writeMatakuliahFile(mkName, questionsArray) {
    ensureMatakuliahDir();
    const cleanName = String(mkName || '').trim() || 'Umum';
    const fileName = allocateFileNameForMatakuliah(cleanName);
    const filePath = path.join(MATAKULIAH_DIR, fileName);
    const mkQuestions = (questionsArray || []).filter(q => q.matakuliah === cleanName);
    try {
        fs.writeFileSync(filePath, JSON.stringify({
            matakuliah: cleanName,
            questions: mkQuestions
        }, null, 4));
        registeredCourses.add(cleanName);
    } catch (err) {
        console.error('Gagal menyimpan file matakuliah:', filePath, err);
    }
}

function seedMatakuliahFilesFromLegacyDb() {
    ensureMatakuliahDir();
    const existingFiles = fs.readdirSync(MATAKULIAH_DIR).filter(f => f.toLowerCase().endsWith('.json'));
    if (existingFiles.length > 0) return;
    if (!fs.existsSync(DB_FILE)) return;
    try {
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        const grouped = {};
        for (const rawQ of parsed) {
            const q = normalizeQuestion(rawQ);
            if (!grouped[q.matakuliah]) grouped[q.matakuliah] = [];
            grouped[q.matakuliah].push(q);
        }
        for (const [mkName, list] of Object.entries(grouped)) {
            writeMatakuliahFile(mkName, list);
        }
    } catch (err) {
        console.error('Gagal migrasi awal questions.json:', err);
    }
}

function loadQuestions() {
    seedMatakuliahFilesFromLegacyDb();
    ensureMatakuliahDir();
    matakuliahFileMap = {};
    registeredCourses = new Set();
    const allQuestions = [];
    const files = fs.readdirSync(MATAKULIAH_DIR)
        .filter(f => f.toLowerCase().endsWith('.json'))
        .sort((a, b) => a.localeCompare(b));

    for (const fileName of files) {
        const filePath = path.join(MATAKULIAH_DIR, fileName);
        try {
            const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            const fallbackName = path.basename(fileName, '.json').replace(/[-_]+/g, ' ').trim() || 'Umum';
            let mkName = fallbackName;
            let list = [];
            if (Array.isArray(raw)) {
                list = raw;
            } else if (raw && typeof raw === 'object') {
                mkName = (raw.matakuliah ? String(raw.matakuliah).trim() : '') || fallbackName;
                list = Array.isArray(raw.questions) ? raw.questions : [];
            }
            matakuliahFileMap[mkName] = fileName;
            registeredCourses.add(mkName);
            for (const item of list) {
                const q = normalizeQuestion(item, mkName);
                q.matakuliah = mkName;
                if (!q.id) q.id = Math.random().toString(36).substr(2, 9);
                allQuestions.push(q);
            }
        } catch (err) {
            console.error('Gagal membaca file matakuliah:', fileName, err);
        }
    }
    return allQuestions;
}

function saveQuestions(questionsArray, affectedMatakuliah) {
    if (affectedMatakuliah) {
        writeMatakuliahFile(affectedMatakuliah, questionsArray);
        return;
    }
    const allNames = new Set([
        ...registeredCourses,
        ...(questionsArray || []).map(q => q.matakuliah || 'Umum')
    ]);
    for (const mkName of allNames) {
        writeMatakuliahFile(mkName, questionsArray);
    }
}

let players = {}; 
let socketMap = {}; 
let isRoomLocked = false;
let currentQuestionIndex = -1;
let questionStartTime = null;
let currentPhaseTimeout = null; 
let currentPhase = 'idle';
const MAX_POINTS = 1000;
let questions = loadQuestions();
let activeMatakuliah = 'ALL';
let activeSessionQuestions = [];

let answersThisRound = new Set();
let answersMapThisRound = {};
let roundPointsThisRound = {};
let lastTimeUpPayload = null;
let lastFinalLeaderboard = null;

function generateId() { return Math.random().toString(36).substr(2, 9); }

function getQuestionsForMatakuliah(mk) {
    if (!mk || mk === 'ALL') return questions;
    return questions.filter(q => q.matakuliah === mk);
}

function getMatakuliahPayload() {
    const counts = {};
    for (const mk of registeredCourses) counts[mk] = 0;
    for (const q of questions) {
        const mk = q.matakuliah || 'Umum';
        counts[mk] = (counts[mk] || 0) + 1;
    }
    const list = Object.keys(counts)
        .sort((a, b) => a.localeCompare(b))
        .map(name => ({
            name,
            count: counts[name],
            fileName: matakuliahFileMap[name] || `${toMatakuliahSlug(name)}.json`
        }));
    return {
        activeMatakuliah,
        totalForActive: getQuestionsForMatakuliah(activeMatakuliah).length,
        courses: list
    };
}

app.get('/api/matakuliah/:name/export', (req, res) => {
    const mkName = decodeURIComponent(req.params.name || '').trim();
    const list = mkName === 'ALL' ? questions : getQuestionsForMatakuliah(mkName);
    const fileSlug = mkName === 'ALL' ? 'semua-matakuliah' : toMatakuliahSlug(mkName);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileSlug}.json"`);
    res.send(JSON.stringify({
        matakuliah: mkName === 'ALL' ? 'Semua Matakuliah' : mkName,
        questions: list
    }, null, 4));
});

function getCurrentQuestion() {
    const pool = activeSessionQuestions.length > 0 ? activeSessionQuestions : questions;
    return pool[currentQuestionIndex] || null;
}

function getLeaderboard() {
    return Object.entries(players)
        .map(([id, data]) => ({ id, ...data }))
        .sort((a, b) => b.score - a.score)
        .map((player, index) => ({
            id: player.id, name: player.name, score: player.score, rank: index + 1
        }));
}

function getAnswerCounts() {
    const counts = { Merah: 0, Biru: 0, Kuning: 0, Hijau: 0 };
    for (const ans of Object.values(answersMapThisRound)) {
        if (Object.prototype.hasOwnProperty.call(counts, ans)) counts[ans]++;
    }
    return counts;
}

function emitAnswerProgress() {
    io.emit('answer-progress', {
        answeredCount: answersThisRound.size,
        totalPlayers: Object.keys(players).length,
        answeredPlayerIds: Array.from(answersThisRound)
    });
}

function triggerTimeUp() {
    currentPhase = 'idle';
    if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
    const currentQ = getCurrentQuestion();
    const leaderboard = getLeaderboard();
    lastTimeUpPayload = {
        correctAnswer: currentQ ? currentQ.correctAnswer : null,
        leaderboard: leaderboard,
        answerCounts: getAnswerCounts(),
        roundPoints: { ...roundPointsThisRound }
    };
    io.emit('time-up', lastTimeUpPayload);
}

io.on('connection', (socket) => {
    socket.emit('update-question-list', questions);
    socket.emit('matakuliah-changed', getMatakuliahPayload());
    socket.emit('update-players', players);

    socket.on('save-question', (qData) => {
        const normalized = normalizeQuestion(qData);
        let oldMk = null;
        if (normalized.id) {
            const idx = questions.findIndex(q => q.id === normalized.id);
            if (idx !== -1) {
                oldMk = questions[idx].matakuliah;
                questions[idx] = normalized;
            }
        } else {
            normalized.id = generateId();
            questions.push(normalized);
        }
        registeredCourses.add(normalized.matakuliah);
        saveQuestions(questions, normalized.matakuliah);
        if (oldMk && oldMk !== normalized.matakuliah) {
            saveQuestions(questions, oldMk);
        }
        io.emit('update-question-list', questions); 
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('delete-question', (id) => {
        const target = questions.find(q => q.id === id);
        const mkOfDeleted = target ? target.matakuliah : null;
        questions = questions.filter(q => q.id !== id);
        if (mkOfDeleted) {
            saveQuestions(questions, mkOfDeleted);
        } else {
            saveQuestions(questions);
        }
        io.emit('update-question-list', questions);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('create-matakuliah', (rawName) => {
        const cleanName = (rawName ? String(rawName).trim() : '');
        if (!cleanName) return;
        if (!registeredCourses.has(cleanName)) {
            registeredCourses.add(cleanName);
            writeMatakuliahFile(cleanName, questions);
        }
        if (currentQuestionIndex === -1) {
            activeMatakuliah = cleanName;
        }
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('delete-matakuliah', (rawName) => {
        const cleanName = (rawName ? String(rawName).trim() : '');
        if (!cleanName || cleanName === 'ALL') return;
        const fileName = matakuliahFileMap[cleanName];
        if (fileName) {
            const fp = path.join(MATAKULIAH_DIR, fileName);
            if (fs.existsSync(fp)) {
                try { fs.unlinkSync(fp); } catch (e) { console.error(e); }
            }
            delete matakuliahFileMap[cleanName];
        }
        registeredCourses.delete(cleanName);
        questions = questions.filter(q => q.matakuliah !== cleanName);
        if (activeMatakuliah === cleanName) activeMatakuliah = 'ALL';
        io.emit('update-question-list', questions);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('import-matakuliah', (payload) => {
        if (!payload) return;
        const mkName = (payload.matakuliah ? String(payload.matakuliah).trim() : '') || 'Impor Baru';
        const list = Array.isArray(payload.questions) ? payload.questions : [];
        const replace = Boolean(payload.replace);
        if (replace) {
            questions = questions.filter(q => q.matakuliah !== mkName);
        }
        for (const item of list) {
            if (!item || !item.text) continue;
            const q = normalizeQuestion(item, mkName);
            q.matakuliah = mkName;
            q.id = generateId();
            questions.push(q);
        }
        registeredCourses.add(mkName);
        writeMatakuliahFile(mkName, questions);
        if (currentQuestionIndex === -1) activeMatakuliah = mkName;
        io.emit('update-question-list', questions);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('reload-matakuliah-files', () => {
        questions = loadQuestions();
        if (activeMatakuliah !== 'ALL' && !registeredCourses.has(activeMatakuliah)) {
            activeMatakuliah = 'ALL';
        }
        io.emit('update-question-list', questions);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('set-matakuliah', (mk) => {
        const nextMk = (mk && String(mk).trim()) ? String(mk).trim() : 'ALL';
        if (currentQuestionIndex === -1) {
            activeMatakuliah = nextMk;
            io.emit('matakuliah-changed', getMatakuliahPayload());
        }
    });

    socket.on('rename-matakuliah', (payload) => {
        const oldName = (payload && payload.oldName ? String(payload.oldName).trim() : '');
        const newName = (payload && payload.newName ? String(payload.newName).trim() : '');
        if (!oldName || !newName || oldName === newName) return;
        const oldFileName = matakuliahFileMap[oldName];
        questions = questions.map(q => q.matakuliah === oldName ? { ...q, matakuliah: newName } : q);
        registeredCourses.delete(oldName);
        registeredCourses.add(newName);
        delete matakuliahFileMap[oldName];
        if (oldFileName) {
            const oldPath = path.join(MATAKULIAH_DIR, oldFileName);
            if (fs.existsSync(oldPath)) {
                try { fs.unlinkSync(oldPath); } catch (e) { console.error(e); }
            }
        }
        writeMatakuliahFile(newName, questions);
        if (activeMatakuliah === oldName) activeMatakuliah = newName;
        io.emit('update-question-list', questions);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('join-game', (data) => {
        const { name, playerId } = data;
        if (players[playerId]) {
            socketMap[socket.id] = playerId; 
            players[playerId].name = name; 
            socket.emit('join-success');
            if (currentPhase !== 'idle' && currentQuestionIndex >= 0) {
                const currentQ = getCurrentQuestion();
                const sessionTotal = activeSessionQuestions.length > 0 ? activeSessionQuestions.length : questions.length;
                if (answersThisRound.has(playerId)) {
                    socket.emit('player-restore-result', {
                        correctAnswer: currentQ ? currentQ.correctAnswer : null,
                        leaderboard: getLeaderboard(),
                        answerCounts: getAnswerCounts(),
                        roundPoints: { ...roundPointsThisRound },
                        myAnswer: answersMapThisRound[playerId] || null,
                        questionNumber: currentQuestionIndex + 1,
                        totalQuestions: sessionTotal,
                        isRoundActive: true
                    });
                } else if (currentQ) {
                    let timeTakenMs = Date.now() - questionStartTime;
                    
                    // Emit full data including images
                    let qPayload = {
                        question: currentQ.text, image: currentQ.image,
                        optMerah: currentQ.optMerah, imgMerah: currentQ.imgMerah,
                        optBiru: currentQ.optBiru, imgBiru: currentQ.imgBiru,
                        optKuning: currentQ.optKuning, imgKuning: currentQ.imgKuning,
                        optHijau: currentQ.optHijau, imgHijau: currentQ.imgHijau,
                        matakuliah: currentQ.matakuliah,
                        activeMatakuliah: activeMatakuliah,
                        questionNumber: currentQuestionIndex + 1, totalQuestions: sessionTotal
                    };
                    
                    if (currentPhase === 'reading') {
                        qPayload.time = Math.max(0, currentQ.readTime - Math.floor(timeTakenMs/1000));
                        socket.emit('phase-reading', qPayload);
                    } else if (currentPhase === 'answering') {
                        qPayload.time = 0;
                        socket.emit('phase-reading', qPayload);
                        socket.emit('phase-answering', { time: Math.max(0, currentQ.answerTime - Math.floor(timeTakenMs/1000)) });
                    }
                }
            } else if (lastFinalLeaderboard !== null) {
                socket.emit('quiz-finished', lastFinalLeaderboard);
            } else if (lastTimeUpPayload !== null) {
                socket.emit('player-restore-result', {
                    ...lastTimeUpPayload,
                    myAnswer: answersMapThisRound[playerId] || null
                });
            }
        } else {
            if (isRoomLocked) { socket.emit('join-rejected', "Maaf, kuis sudah berlangsung!"); return; }
            players[playerId] = { name: name, score: 0 };
            socketMap[socket.id] = playerId;
            socket.emit('join-success');
        }
        io.emit('update-players', players);
    });
    
    socket.on('request-players-update', () => { socket.emit('update-players', players); });

    socket.on('next-question', () => {
        if (currentQuestionIndex === -1) {
            activeSessionQuestions = getQuestionsForMatakuliah(activeMatakuliah);
            if (activeSessionQuestions.length === 0) {
                socket.emit('host-error', 'Belum ada soal pada matakuliah yang dipilih!');
                return;
            }
        }
        if (!isRoomLocked) isRoomLocked = true;
        currentQuestionIndex++;
        if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
        answersThisRound.clear();
        answersMapThisRound = {};
        roundPointsThisRound = {};
        lastTimeUpPayload = null;

        if (currentQuestionIndex < activeSessionQuestions.length) {
            const currentQ = activeSessionQuestions[currentQuestionIndex];
            currentPhase = 'reading';
            questionStartTime = Date.now();
            
            io.emit('phase-reading', {
                question: currentQ.text, image: currentQ.image,
                optMerah: currentQ.optMerah, imgMerah: currentQ.imgMerah,
                optBiru: currentQ.optBiru, imgBiru: currentQ.imgBiru,
                optKuning: currentQ.optKuning, imgKuning: currentQ.imgKuning,
                optHijau: currentQ.optHijau, imgHijau: currentQ.imgHijau,
                matakuliah: currentQ.matakuliah,
                activeMatakuliah: activeMatakuliah,
                time: currentQ.readTime, questionNumber: currentQuestionIndex + 1, totalQuestions: activeSessionQuestions.length
            });
            emitAnswerProgress();

            currentPhaseTimeout = setTimeout(() => {
                currentPhase = 'answering';
                questionStartTime = Date.now();
                const totalPlayers = Object.keys(players).length;
                if (totalPlayers === 0) { triggerTimeUp(); return; }
                
                io.emit('phase-answering', { time: currentQ.answerTime });
                emitAnswerProgress();
                currentPhaseTimeout = setTimeout(() => { triggerTimeUp(); }, currentQ.answerTime * 1000);
            }, currentQ.readTime * 1000);
        } else {
            currentPhase = 'idle';
            lastFinalLeaderboard = getLeaderboard();
            io.emit('quiz-finished', lastFinalLeaderboard);
            io.emit('podium-data', lastFinalLeaderboard);
        }
    });

    socket.on('submit-answer', (answer) => {
        if (currentPhase !== 'answering') return;
        const playerId = socketMap[socket.id];
        const player = players[playerId];
        const currentQ = getCurrentQuestion();
        
        if (player && questionStartTime && currentQ && !answersThisRound.has(playerId)) {
            answersThisRound.add(playerId);
            answersMapThisRound[playerId] = answer;
            const timeTaken = Date.now() - questionStartTime;
            let pointsEarned = 0;
            const maxTimeMs = currentQ.answerTime * 1000;
            if (answer === currentQ.correctAnswer && timeTaken <= maxTimeMs) {
                pointsEarned = Math.round((1 - (timeTaken / maxTimeMs) / 2) * MAX_POINTS);
            }
            player.score += pointsEarned;
            roundPointsThisRound[playerId] = pointsEarned;

            socket.emit('answer-result', {
                myAnswer: answer,
                correctAnswer: currentQ.correctAnswer,
                pointsEarned: pointsEarned,
                totalScore: player.score,
                leaderboard: getLeaderboard(),
                roundPoints: { ...roundPointsThisRound },
                questionNumber: currentQuestionIndex + 1
            });
            
            io.emit('receive-answer', { playerId: playerId, name: player.name, answer: answer, points: pointsEarned });
            io.emit('update-players', players);
            emitAnswerProgress();

            if (answersThisRound.size >= Object.keys(players).length) triggerTimeUp();
        }
    });

    socket.on('force-stop', (opts) => {
        currentPhase = 'idle'; currentQuestionIndex = -1; isRoomLocked = false;
        activeSessionQuestions = [];
        lastFinalLeaderboard = null;
        lastTimeUpPayload = null;
        answersMapThisRound = {};
        roundPointsThisRound = {};
        answersThisRound.clear();
        if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
        questionStartTime = null;
        for (let id in players) players[id].score = 0; 
        if (opts && typeof opts === 'object' && opts.nextMatakuliah) {
            activeMatakuliah = String(opts.nextMatakuliah).trim() || 'ALL';
        }
        io.emit('game-reset'); io.emit('update-players', players);
        io.emit('matakuliah-changed', getMatakuliahPayload());
    });

    socket.on('get-podium', () => {
        socket.emit('podium-data', lastFinalLeaderboard || getLeaderboard());
    });

    function removePlayerFromSession(playerId, { kicked = false } = {}) {
        if (!playerId || !players[playerId]) return false;
        delete players[playerId];
        answersThisRound.delete(playerId);
        delete answersMapThisRound[playerId];
        delete roundPointsThisRound[playerId];

        for (const [sid, pid] of Object.entries(socketMap)) {
            if (pid === playerId) {
                if (kicked) {
                    io.to(sid).emit('kicked', 'Kamu dikeluarkan oleh Host dari room.');
                }
                delete socketMap[sid];
            }
        }

        if (lastTimeUpPayload !== null) {
            lastTimeUpPayload.leaderboard = getLeaderboard();
            lastTimeUpPayload.answerCounts = getAnswerCounts();
            lastTimeUpPayload.roundPoints = { ...roundPointsThisRound };
        }
        if (lastFinalLeaderboard !== null) {
            lastFinalLeaderboard = getLeaderboard();
            io.emit('podium-data', lastFinalLeaderboard);
        }

        io.emit('update-players', players);
        emitAnswerProgress();

        if (currentPhase === 'answering' && answersThisRound.size >= Object.keys(players).length) {
            triggerTimeUp();
        }
        return true;
    }

    socket.on('kick-player', (playerId) => {
        removePlayerFromSession(playerId, { kicked: true });
    });

    socket.on('get-host-state', () => {
        const pool = activeSessionQuestions.length > 0 ? activeSessionQuestions : questions;
        const currentQ = currentQuestionIndex >= 0 && currentQuestionIndex < pool.length
            ? pool[currentQuestionIndex]
            : null;
        let remainingTime = 0;
        if (currentQ && questionStartTime) {
            const elapsed = Math.floor((Date.now() - questionStartTime) / 1000);
            if (currentPhase === 'reading') remainingTime = Math.max(0, currentQ.readTime - elapsed);
            else if (currentPhase === 'answering') remainingTime = Math.max(0, currentQ.answerTime - elapsed);
        }
        socket.emit('host-state', {
            phase: currentPhase,
            isRoomLocked: isRoomLocked,
            activeMatakuliah: activeMatakuliah,
            questionIndex: currentQuestionIndex,
            totalQuestions: pool.length,
            remainingTime: remainingTime,
            questionPayload: currentQ ? {
                question: currentQ.text,
                image: currentQ.image,
                optMerah: currentQ.optMerah, imgMerah: currentQ.imgMerah,
                optBiru: currentQ.optBiru, imgBiru: currentQ.imgBiru,
                optKuning: currentQ.optKuning, imgKuning: currentQ.imgKuning,
                optHijau: currentQ.optHijau, imgHijau: currentQ.imgHijau,
                matakuliah: currentQ.matakuliah,
                activeMatakuliah: activeMatakuliah,
                questionNumber: currentQuestionIndex + 1,
                totalQuestions: pool.length
            } : null,
            lastTimeUpPayload: lastTimeUpPayload,
            lastFinalLeaderboard: lastFinalLeaderboard,
            answerProgress: {
                answeredCount: answersThisRound.size,
                totalPlayers: Object.keys(players).length,
                answeredPlayerIds: Array.from(answersThisRound)
            }
        });
    });

    socket.on('leave-game', (playerId) => {
        const pid = playerId || socketMap[socket.id];
        removePlayerFromSession(pid, { kicked: false });
    });

    socket.on('disconnect', () => { delete socketMap[socket.id]; });
});

server.listen(PORT, '0.0.0.0', () => { console.log(`Server running on port ${PORT}`); });
