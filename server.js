const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const DB_FILE = path.join(__dirname, 'data', 'questions.json');

function loadQuestions() {
    try {
        if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        else return [];
    } catch (err) { return []; }
}
function saveQuestions(questionsArray) {
    try { fs.writeFileSync(DB_FILE, JSON.stringify(questionsArray, null, 4)); } 
    catch (err) { console.error(err); }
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

let answersThisRound = new Set();

function generateId() { return Math.random().toString(36).substr(2, 9); }

function getLeaderboard() {
    return Object.entries(players)
        .map(([id, data]) => ({ id, ...data }))
        .sort((a, b) => b.score - a.score)
        .map((player, index) => ({
            id: player.id, name: player.name, score: player.score, rank: index + 1
        }));
}

function triggerTimeUp() {
    currentPhase = 'idle';
    if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
    const currentQ = questions[currentQuestionIndex];
    const leaderboard = getLeaderboard();
    io.emit('time-up', { correctAnswer: currentQ ? currentQ.correctAnswer : null, leaderboard: leaderboard });
}

io.on('connection', (socket) => {
    socket.emit('update-question-list', questions);
    socket.emit('update-players', players);

    socket.on('save-question', (qData) => {
        if (qData.id) {
            const idx = questions.findIndex(q => q.id === qData.id);
            if (idx !== -1) questions[idx] = qData;
        } else {
            qData.id = generateId();
            questions.push(qData);
        }
        saveQuestions(questions);
        io.emit('update-question-list', questions); 
    });

    socket.on('delete-question', (id) => {
        questions = questions.filter(q => q.id !== id);
        saveQuestions(questions);
        io.emit('update-question-list', questions);
    });

    socket.on('join-game', (data) => {
        const { name, playerId } = data;
        if (players[playerId]) {
            socketMap[socket.id] = playerId; 
            players[playerId].name = name; 
            socket.emit('join-success');
            if (currentPhase !== 'idle' && currentQuestionIndex >= 0) {
                const currentQ = questions[currentQuestionIndex];
                if (answersThisRound.has(playerId)) {
                    socket.emit('reconnect-locked');
                } else {
                    let timeTakenMs = Date.now() - questionStartTime;
                    
                    // Emit full data including images
                    let qPayload = {
                        question: currentQ.text, image: currentQ.image,
                        optMerah: currentQ.optMerah, imgMerah: currentQ.imgMerah,
                        optBiru: currentQ.optBiru, imgBiru: currentQ.imgBiru,
                        optKuning: currentQ.optKuning, imgKuning: currentQ.imgKuning,
                        optHijau: currentQ.optHijau, imgHijau: currentQ.imgHijau,
                        questionNumber: currentQuestionIndex + 1, totalQuestions: questions.length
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
        if (!isRoomLocked) isRoomLocked = true;
        currentQuestionIndex++;
        if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
        answersThisRound.clear();

        if (currentQuestionIndex < questions.length) {
            const currentQ = questions[currentQuestionIndex];
            currentPhase = 'reading';
            questionStartTime = Date.now();
            
            io.emit('phase-reading', {
                question: currentQ.text, image: currentQ.image,
                optMerah: currentQ.optMerah, imgMerah: currentQ.imgMerah,
                optBiru: currentQ.optBiru, imgBiru: currentQ.imgBiru,
                optKuning: currentQ.optKuning, imgKuning: currentQ.imgKuning,
                optHijau: currentQ.optHijau, imgHijau: currentQ.imgHijau,
                time: currentQ.readTime, questionNumber: currentQuestionIndex + 1, totalQuestions: questions.length
            });

            currentPhaseTimeout = setTimeout(() => {
                currentPhase = 'answering';
                questionStartTime = Date.now();
                const totalPlayers = Object.keys(players).length;
                if (totalPlayers === 0) { triggerTimeUp(); return; }
                
                io.emit('phase-answering', { time: currentQ.answerTime });
                currentPhaseTimeout = setTimeout(() => { triggerTimeUp(); }, currentQ.answerTime * 1000);
            }, currentQ.readTime * 1000);
        } else {
            currentPhase = 'idle';
            io.emit('quiz-finished', getLeaderboard());
        }
    });

    socket.on('submit-answer', (answer) => {
        if (currentPhase !== 'answering') return;
        const playerId = socketMap[socket.id];
        const player = players[playerId];
        const currentQ = questions[currentQuestionIndex];
        
        if (player && questionStartTime && currentQ && !answersThisRound.has(playerId)) {
            answersThisRound.add(playerId);
            const timeTaken = Date.now() - questionStartTime;
            let pointsEarned = 0;
            const maxTimeMs = currentQ.answerTime * 1000;
            if (answer === currentQ.correctAnswer && timeTaken <= maxTimeMs) {
                pointsEarned = Math.round((1 - (timeTaken / maxTimeMs) / 2) * MAX_POINTS);
            }
            player.score += pointsEarned;
            
            io.emit('receive-answer', { name: player.name, answer: answer, points: pointsEarned });
            io.emit('update-players', players);

            if (answersThisRound.size >= Object.keys(players).length) triggerTimeUp();
        }
    });

    socket.on('force-stop', () => {
        currentPhase = 'idle'; currentQuestionIndex = -1; isRoomLocked = false;
        if (currentPhaseTimeout) clearTimeout(currentPhaseTimeout);
        questionStartTime = null;
        for (let id in players) players[id].score = 0; 
        io.emit('game-reset'); io.emit('update-players', players);
    });

    socket.on('disconnect', () => { delete socketMap[socket.id]; });
});

server.listen(3000, '0.0.0.0', () => { console.log('Server running on port 3000'); });
