const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    LEGACY_DB_FILE,
    MATAKULIAH_DIR,
    VALID_COLORS,
    MAX_IMPORT_QUESTIONS
} = require('./config');

function generateId() {
    return crypto.randomUUID();
}

function toMatakuliahSlug(name) {
    const base = String(name || 'umum')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return base || 'matakuliah';
}

function isReservedCourseName(name) {
    const clean = String(name || '').trim();
    return !clean || clean.toUpperCase() === 'ALL';
}

function sanitizeImageUrl(url) {
    const val = String(url || '').trim();
    if (!val) return '';
    if (val.startsWith('/images/') && !val.includes('..') && !val.includes('\\')) {
        return val;
    }
    try {
        const parsed = new URL(val);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return val;
        }
    } catch {
        // Abaikan URL tidak valid / protokol berbahaya (javascript:, data:, dll.)
    }
    return '';
}

function clampInt(value, min, max, fallback) {
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function normalizeQuestion(raw, fallbackMk) {
    if (!raw || typeof raw !== 'object') return null;
    const text = String(raw.text || '').trim();
    if (!text) return null;

    const rawMk = String(raw.matakuliah || fallbackMk || 'Umum').trim();
    const matakuliah = isReservedCourseName(rawMk) ? (fallbackMk && !isReservedCourseName(fallbackMk) ? fallbackMk : 'Umum') : rawMk;

    const correctAnswer = VALID_COLORS.has(raw.correctAnswer) ? raw.correctAnswer : 'Merah';
    const readTime = clampInt(raw.readTime, 1, 300, 5);
    const answerTime = clampInt(raw.answerTime, 5, 600, 15);

    return {
        id: (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : null,
        matakuliah,
        text,
        image: sanitizeImageUrl(raw.image),
        optMerah: String(raw.optMerah || '').trim(),
        imgMerah: sanitizeImageUrl(raw.imgMerah),
        optBiru: String(raw.optBiru || '').trim(),
        imgBiru: sanitizeImageUrl(raw.imgBiru),
        optKuning: String(raw.optKuning || '').trim(),
        imgKuning: sanitizeImageUrl(raw.imgKuning),
        optHijau: String(raw.optHijau || '').trim(),
        imgHijau: sanitizeImageUrl(raw.imgHijau),
        correctAnswer,
        readTime,
        answerTime
    };
}

function atomicWriteJsonSync(filePath, dataObj) {
    const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(dataObj, null, 4), 'utf8');
    fs.renameSync(tmpPath, filePath);
}

class QuestionStore {
    constructor() {
        this.questions = [];
        this.matakuliahFileMap = new Map();
        this.registeredCourses = new Set();
        this.load();
    }

    ensureMatakuliahDir() {
        if (!fs.existsSync(MATAKULIAH_DIR)) {
            fs.mkdirSync(MATAKULIAH_DIR, { recursive: true });
        }
    }

    allocateFileNameForMatakuliah(mkName) {
        if (this.matakuliahFileMap.has(mkName)) {
            return this.matakuliahFileMap.get(mkName);
        }
        const usedFiles = new Set(Array.from(this.matakuliahFileMap.values()).map(f => f.toLowerCase()));
        const baseSlug = toMatakuliahSlug(mkName);
        let candidate = `${baseSlug}.json`;
        let n = 2;
        while (usedFiles.has(candidate.toLowerCase())) {
            candidate = `${baseSlug}-${n}.json`;
            n++;
        }
        this.matakuliahFileMap.set(mkName, candidate);
        return candidate;
    }

    writeMatakuliahFile(mkName, questionsArray = this.questions) {
        this.ensureMatakuliahDir();
        const cleanName = isReservedCourseName(mkName) ? 'Umum' : String(mkName).trim();
        const fileName = this.allocateFileNameForMatakuliah(cleanName);
        const filePath = path.join(MATAKULIAH_DIR, fileName);
        const mkQuestions = (questionsArray || []).filter(q => q.matakuliah === cleanName);
        try {
            atomicWriteJsonSync(filePath, {
                matakuliah: cleanName,
                questions: mkQuestions
            });
            this.registeredCourses.add(cleanName);
        } catch (err) {
            console.error('Gagal menyimpan file matakuliah:', filePath, err);
        }
    }

    seedMatakuliahFilesFromLegacyDb() {
        this.ensureMatakuliahDir();
        const existingFiles = fs.readdirSync(MATAKULIAH_DIR).filter(f => f.toLowerCase().endsWith('.json'));
        if (existingFiles.length > 0) return;
        if (!fs.existsSync(LEGACY_DB_FILE)) return;
        try {
            const parsed = JSON.parse(fs.readFileSync(LEGACY_DB_FILE, 'utf8'));
            if (!Array.isArray(parsed) || parsed.length === 0) return;
            const grouped = new Map();
            for (const rawQ of parsed) {
                const q = normalizeQuestion(rawQ, 'Umum');
                if (!q) continue;
                q.id = q.id || generateId();
                if (!grouped.has(q.matakuliah)) grouped.set(q.matakuliah, []);
                grouped.get(q.matakuliah).push(q);
            }
            for (const [mkName, list] of grouped.entries()) {
                this.writeMatakuliahFile(mkName, list);
            }
        } catch (err) {
            console.error('Gagal migrasi awal questions.json:', err);
        }
    }

    load() {
        this.seedMatakuliahFilesFromLegacyDb();
        this.ensureMatakuliahDir();
        this.matakuliahFileMap = new Map();
        this.registeredCourses = new Set();

        const allQuestions = [];
        const seenIds = new Set();
        const dirtyCourses = new Set();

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
                let wasLegacyArray = false;

                if (Array.isArray(raw)) {
                    list = raw;
                    wasLegacyArray = true;
                } else if (raw && typeof raw === 'object') {
                    const candidate = String(raw.matakuliah || '').trim();
                    mkName = isReservedCourseName(candidate) ? fallbackName : candidate;
                    list = Array.isArray(raw.questions) ? raw.questions : [];
                }

                this.matakuliahFileMap.set(mkName, fileName);
                this.registeredCourses.add(mkName);

                if (wasLegacyArray) {
                    dirtyCourses.add(mkName);
                }

                for (const item of list) {
                    const q = normalizeQuestion(item, mkName);
                    if (!q) continue;
                    q.matakuliah = mkName;
                    if (!q.id || seenIds.has(q.id)) {
                        q.id = generateId();
                        dirtyCourses.add(mkName);
                    }
                    seenIds.add(q.id);
                    allQuestions.push(q);
                }
            } catch (err) {
                console.error('Gagal membaca file matakuliah:', fileName, err);
            }
        }

        this.questions = allQuestions;

        // Tulis ulang secara atomik file yang mengalami deduplikasi ID atau normalisasi format legacy array
        for (const mkName of dirtyCourses) {
            this.writeMatakuliahFile(mkName, this.questions);
        }

        return this.questions;
    }

    getAll() {
        return this.questions;
    }

    getByMatakuliah(mk) {
        if (!mk || mk === 'ALL') return this.questions;
        return this.questions.filter(q => q.matakuliah === mk);
    }

    hasCourse(mkName) {
        return this.registeredCourses.has(mkName);
    }

    saveQuestion(rawData) {
        const normalized = normalizeQuestion(rawData);
        if (!normalized) {
            return { ok: false, error: 'Data soal tidak valid. Pastikan pertanyaan terisi.' };
        }

        let oldMk = null;
        if (normalized.id) {
            const idx = this.questions.findIndex(q => q.id === normalized.id);
            if (idx !== -1) {
                oldMk = this.questions[idx].matakuliah;
                this.questions[idx] = normalized;
            } else {
                normalized.id = generateId();
                this.questions.push(normalized);
            }
        } else {
            normalized.id = generateId();
            this.questions.push(normalized);
        }

        this.registeredCourses.add(normalized.matakuliah);
        this.writeMatakuliahFile(normalized.matakuliah, this.questions);
        if (oldMk && oldMk !== normalized.matakuliah) {
            this.writeMatakuliahFile(oldMk, this.questions);
        }

        return { ok: true, question: normalized };
    }

    deleteQuestion(id) {
        const cleanId = typeof id === 'string' ? id.trim() : '';
        if (!cleanId) return { ok: false, error: 'ID soal tidak valid.' };

        const target = this.questions.find(q => q.id === cleanId);
        if (!target) return { ok: false, error: 'Soal tidak ditemukan.' };

        const mkOfDeleted = target.matakuliah;
        this.questions = this.questions.filter(q => q.id !== cleanId);
        this.writeMatakuliahFile(mkOfDeleted, this.questions);
        return { ok: true, matakuliah: mkOfDeleted };
    }

    createMatakuliah(rawName) {
        const cleanName = String(rawName || '').trim();
        if (isReservedCourseName(cleanName)) {
            return { ok: false, error: 'Nama matakuliah tidak valid atau menggunakan nama terlarang ("ALL").' };
        }
        if (this.registeredCourses.has(cleanName)) {
            return { ok: false, error: `Matakuliah "${cleanName}" sudah ada.` };
        }
        this.registeredCourses.add(cleanName);
        this.writeMatakuliahFile(cleanName, this.questions);
        return { ok: true, name: cleanName };
    }

    deleteMatakuliah(rawName) {
        const cleanName = String(rawName || '').trim();
        if (isReservedCourseName(cleanName) || !this.registeredCourses.has(cleanName)) {
            return { ok: false, error: 'Matakuliah tidak ditemukan.' };
        }
        const fileName = this.matakuliahFileMap.get(cleanName);
        if (fileName) {
            const fp = path.join(MATAKULIAH_DIR, fileName);
            if (fs.existsSync(fp)) {
                try { fs.unlinkSync(fp); } catch (e) { console.error(e); }
            }
            this.matakuliahFileMap.delete(cleanName);
        }
        this.registeredCourses.delete(cleanName);
        this.questions = this.questions.filter(q => q.matakuliah !== cleanName);
        return { ok: true, name: cleanName };
    }

    renameMatakuliah(rawOldName, rawNewName) {
        const oldName = String(rawOldName || '').trim();
        const newName = String(rawNewName || '').trim();
        if (!oldName || isReservedCourseName(newName)) {
            return { ok: false, error: 'Nama matakuliah baru tidak valid.' };
        }
        if (oldName === newName) {
            return { ok: false, error: 'Nama baru sama dengan nama sebelumnya.' };
        }
        if (!this.registeredCourses.has(oldName)) {
            return { ok: false, error: 'Matakuliah asal tidak ditemukan.' };
        }
        if (this.registeredCourses.has(newName)) {
            return { ok: false, error: `Matakuliah "${newName}" sudah ada. Gunakan nama lain.` };
        }

        const oldFileName = this.matakuliahFileMap.get(oldName);
        this.questions = this.questions.map(q => q.matakuliah === oldName ? { ...q, matakuliah: newName } : q);
        this.registeredCourses.delete(oldName);
        this.registeredCourses.add(newName);
        this.matakuliahFileMap.delete(oldName);

        if (oldFileName) {
            const oldPath = path.join(MATAKULIAH_DIR, oldFileName);
            if (fs.existsSync(oldPath)) {
                try { fs.unlinkSync(oldPath); } catch (e) { console.error(e); }
            }
        }

        this.writeMatakuliahFile(newName, this.questions);
        return { ok: true, oldName, newName };
    }

    importMatakuliah(payload) {
        if (!payload || typeof payload !== 'object') {
            return { ok: false, error: 'Payload impor tidak valid.' };
        }
        const rawName = String(payload.matakuliah || '').trim() || 'Impor Baru';
        if (isReservedCourseName(rawName)) {
            return { ok: false, error: 'Nama matakuliah tidak valid ("ALL" tidak diperbolehkan).' };
        }
        const list = Array.isArray(payload.questions) ? payload.questions : [];
        if (list.length === 0) {
            return { ok: false, error: 'Daftar soal impor kosong.' };
        }
        if (list.length > MAX_IMPORT_QUESTIONS) {
            return { ok: false, error: `Maksimal impor ${MAX_IMPORT_QUESTIONS} soal per file.` };
        }

        const replace = Boolean(payload.replace);
        if (replace) {
            this.questions = this.questions.filter(q => q.matakuliah !== rawName);
        }

        let importedCount = 0;
        for (const item of list) {
            const q = normalizeQuestion(item, rawName);
            if (!q) continue;
            q.matakuliah = rawName;
            q.id = generateId();
            this.questions.push(q);
            importedCount++;
        }

        if (importedCount === 0) {
            return { ok: false, error: 'Tidak ada soal valid yang dapat diimpor.' };
        }

        this.registeredCourses.add(rawName);
        this.writeMatakuliahFile(rawName, this.questions);
        return { ok: true, name: rawName, importedCount };
    }

    getMatakuliahPayload(activeMatakuliah) {
        const counts = new Map();
        for (const mk of this.registeredCourses) counts.set(mk, 0);
        for (const q of this.questions) {
            const mk = q.matakuliah || 'Umum';
            counts.set(mk, (counts.get(mk) || 0) + 1);
        }
        const courses = Array.from(counts.keys())
            .sort((a, b) => a.localeCompare(b))
            .map(name => ({
                name,
                count: counts.get(name),
                fileName: this.matakuliahFileMap.get(name) || `${toMatakuliahSlug(name)}.json`
            }));
        return {
            activeMatakuliah,
            totalForActive: this.getByMatakuliah(activeMatakuliah).length,
            totalAll: this.questions.length,
            courses
        };
    }

    buildExportData(rawMkName) {
        const mkName = String(rawMkName || '').trim();
        const list = mkName === 'ALL' ? this.questions : this.getByMatakuliah(mkName);
        const fileSlug = mkName === 'ALL' ? 'semua-matakuliah' : toMatakuliahSlug(mkName);
        return {
            fileSlug,
            body: {
                matakuliah: mkName === 'ALL' ? 'Semua Matakuliah' : mkName,
                questions: list
            }
        };
    }
}

module.exports = {
    QuestionStore,
    generateId,
    toMatakuliahSlug,
    sanitizeImageUrl,
    normalizeQuestion,
    isReservedCourseName
};
