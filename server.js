const express = require('express');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');

const { PORT, HOST_PIN, PUBLIC_DIR, MUSIC_DIR, ALLOWED_MUSIC_EXTS } = require('./src/config');
const { QuestionStore } = require('./src/questionStore');
const { GameEngine } = require('./src/gameEngine');
const { registerSocketHandlers } = require('./src/socketHandlers');

if (!fs.existsSync(MUSIC_DIR)) {
    fs.mkdirSync(MUSIC_DIR, { recursive: true });
}

function listMusicTracks() {
    try {
        if (!fs.existsSync(MUSIC_DIR)) return [];
        const entries = fs.readdirSync(MUSIC_DIR, { withFileTypes: true });
        return entries
            .filter(entry => entry.isFile())
            .map(entry => entry.name)
            .filter(name => ALLOWED_MUSIC_EXTS.has(path.extname(name).toLowerCase()))
            .sort((a, b) => a.localeCompare(b, 'id'))
            .map(fileName => ({
                fileName,
                name: path.basename(fileName, path.extname(fileName)).replace(/[-_]+/g, ' ').trim() || fileName,
                url: `/music/${encodeURIComponent(fileName)}`
            }));
    } catch (err) {
        console.error('Gagal membaca folder music:', err);
        return [];
    }
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const questionStore = new QuestionStore();
const gameEngine = new GameEngine(questionStore, io);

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

// Header keamanan dasar
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
});

app.get('/', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/api/server-info', (req, res) => {
    res.json({ port: PORT, urls: getLocalUrls() });
});

app.get('/api/music', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ folder: '/music', tracks: listMusicTracks() });
});

app.use('/music', (req, res, next) => {
    const ext = path.extname(decodeURIComponent(req.path || '')).toLowerCase();
    if (!ALLOWED_MUSIC_EXTS.has(ext)) {
        return res.status(403).json({ error: 'Hanya file audio yang diizinkan diakses dari /music.' });
    }
    return next();
}, express.static(MUSIC_DIR));

app.get('/api/matakuliah/:name/export', (req, res) => {
    const pin = String(req.query.pin || req.headers['x-host-pin'] || '').trim();
    if (pin !== HOST_PIN) {
        return res.status(403).json({ error: 'Akses ditolak: PIN Host tidak valid.' });
    }
    const mkName = decodeURIComponent(req.params.name || '').trim();
    const { fileSlug, body } = questionStore.buildExportData(mkName);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileSlug}.json"`);
    return res.send(JSON.stringify(body, null, 4));
});

app.use(express.static(PUBLIC_DIR, {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store');
        }
    }
}));

registerSocketHandlers(io, questionStore, gameEngine);

function gracefulShutdown(signal) {
    console.log(`\nMenerima ${signal}, menutup server dengan aman...`);
    gameEngine.shutdown();
    io.close();
    server.close(() => {
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

if (require.main === module) {
    server.listen(PORT, '0.0.0.0', () => {
        const urls = getLocalUrls();
        console.log('===============================================');
        console.log(`Kahoot! Lokal berjalan pada port ${PORT}`);
        console.log(`URL Lokal : http://localhost:${PORT}`);
        console.log(`URL LAN   : ${urls.join(', ')}`);
        console.log(`PIN HOST  : ${HOST_PIN}`);
        console.log('===============================================');
    });
}

module.exports = { app, server, io, questionStore, gameEngine, HOST_PIN };
