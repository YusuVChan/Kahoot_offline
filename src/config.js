const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST_PIN = (process.env.HOST_PIN && String(process.env.HOST_PIN).trim())
    ? String(process.env.HOST_PIN).trim()
    : String(crypto.randomInt(100000, 999999));

const MAX_POINTS = 1000;
const MAX_IMPORT_QUESTIONS = 500;
const MAX_NAME_LENGTH = 24;
const VALID_COLORS = new Set(['Merah', 'Biru', 'Kuning', 'Hijau']);

const DATA_DIR = path.join(ROOT_DIR, 'data');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'questions.json');
const MATAKULIAH_DIR = path.join(DATA_DIR, 'matakuliah');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MUSIC_DIR = path.join(ROOT_DIR, 'music');
const ALLOWED_MUSIC_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm']);

module.exports = {
    ROOT_DIR,
    PORT,
    HOST_PIN,
    MAX_POINTS,
    MAX_IMPORT_QUESTIONS,
    MAX_NAME_LENGTH,
    VALID_COLORS,
    DATA_DIR,
    LEGACY_DB_FILE,
    MATAKULIAH_DIR,
    PUBLIC_DIR,
    MUSIC_DIR,
    ALLOWED_MUSIC_EXTS
};
