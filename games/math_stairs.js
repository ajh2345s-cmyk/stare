const crypto = require('crypto');
const { competitionRanks, rankLines } = require('../rankUtils');

const CHARACTERS = ['circle', 'square', 'triangle', 'star'];

function stairDuration(floor) {
    if (floor >= 250) return 500;
    if (floor >= 200) return 1000;
    if (floor >= 150) return 2000;
    if (floor >= 100) return 3000;
    if (floor >= 50) return 4000;
    return 5000;
}

function timeLeft(progress) {
    return Math.max(0, progress.remainingMs - (progress.timerAt === null ? 0 : Date.now() - progress.timerAt));
}

module.exports = {
    run(store) {
        store.data.mathStairsScores = {};
        store.data.mathStairsSeed = crypto.randomBytes(4).readUInt32LE(0) || 1;
        store.data.mathStairsProblems = this.generateProblems(store.data.mathStairsSeed);
        store.data.mathStairsMode = store.settings.mathStairsMode;
        const startedAt = Date.now();

        for (const player of store.participants()) {
            store.data.mathStairsScores[player.id] = {
                floor: 1, score: 0, state: 'playing', phase: 'climb',
                character: player.mathStairsProfile?.character || 'circle',
                colorIndex: player.mathStairsProfile?.colorIndex || 0,
                x: 0, y: 0, facing: 1, remainingMs: stairDuration(1), timerAt: startedAt
            };
        }
        store.io.emit('mathStairsStart', this.publicState(store));
        this.updateRanking(store);
    },

    publicState(store, id) {
        const progress = store.data.mathStairsScores[id];
        return {
            mapSeed: store.data.mathStairsSeed,
            mathProblems: store.data.mathStairsProblems,
            mathMode: store.data.mathStairsMode,
            progress: progress ? { ...progress, remainingMs: timeLeft(progress) } : null
        };
    },

    handleProgress(store, id, data) {
        if (store.gameMode !== 'MATHSTAIRS' || !store.canPlay(id)) return;
        const prev = store.data.mathStairsScores[id];
        if (!prev || prev.state === 'gameover') return;
        const { floor, score, state } = data || {};
        const sameStep = floor === prev.floor && score === prev.score;
        const now = Date.now();

        if (sameStep && state === 'pause' && prev.phase === 'climb') {
            prev.remainingMs = timeLeft(prev);
            prev.timerAt = null;
            prev.phase = 'paused';
            return;
        }
        if (sameStep && state === 'resume' && prev.phase === 'paused') {
            prev.timerAt = now;
            prev.phase = 'climb';
            return;
        }
        if (sameStep && state === 'checkpointSolved' && prev.phase === 'question') {
            prev.remainingMs = stairDuration(floor) + 420;
            prev.timerAt = now;
            prev.phase = 'climb';
            return;
        }

        const step = state === 'playing' && prev.phase === 'climb' &&
            floor === prev.floor + 1 && score === prev.score + 1 && floor <= 10000;
        const penalty = state === 'penalty' && prev.phase === 'question' &&
            floor === Math.max(1, prev.floor - 15) && score === floor - 1;
        if (!step && !penalty) return;

        const question = step && store.data.mathStairsMode === 'MATH' && floor % 25 === 0;
        store.data.mathStairsScores[id] = {
            ...prev,
            floor, score,
            phase: question ? 'question' : 'climb',
            remainingMs: question ? 10120 : stairDuration(floor) + (penalty ? 520 : 0),
            timerAt: now,
            x: Number.isFinite(data.x) ? data.x : prev.x,
            y: Number.isFinite(data.y) ? data.y : prev.y,
            facing: data.facing < 0 ? -1 : 1
        };
        this.updateRanking(store);
    },

    handleProfile(store, id, data) {
        if (!store.gameMode.startsWith('MATHSTAIRS')) return;
        const player = store.players[id];
        if (!player || player.isAdmin || player.connected === false) return;
        const profile = {
            character: CHARACTERS.includes(data?.character) ? data.character : 'circle',
            colorIndex: Number.isInteger(data?.colorIndex) ? Math.max(0, Math.min(5, data.colorIndex)) : 0
        };
        player.mathStairsProfile = profile;
        const progress = store.data.mathStairsScores?.[id];
        if (progress) {
            Object.assign(progress, profile);
            if (store.gameState === 'PLAYING') this.updateRanking(store);
        }
    },

    handleGameOver(store, id, data, logic) {
        if (store.gameMode !== 'MATHSTAIRS' || !store.canPlay(id)) return;
        const progress = store.data.mathStairsScores[id];
        if (!progress || progress.state === 'gameover') return;
        progress.state = 'gameover';
        progress.timerAt = null;
        progress.remainingMs = 0;
        this.updateRanking(store);
        this.checkFinish(store, logic);
    },

    handleDisconnect(store, id) {
        const progress = store.data.mathStairsScores?.[id];
        if (progress?.state !== 'playing' || progress.timerAt === null) return;
        progress.remainingMs = timeLeft(progress);
        progress.timerAt = null;
    },

    handleReconnect(store, id) {
        const progress = store.data.mathStairsScores?.[id];
        if (progress?.state === 'playing' && progress.phase !== 'paused' && progress.timerAt === null) {
            progress.timerAt = Date.now();
        }
    },

    checkFinish(store, logic) {
        if (store.participants().every(player => store.data.mathStairsScores[player.id]?.state === 'gameover')) {
            this.endGame(store, logic);
        }
    },

    updateRanking(store) {
        const entries = store.students().filter(player => player.hasPlayed)
            .map(player => {
                const { floor, score, state, character, colorIndex, x, y, facing } = store.data.mathStairsScores[player.id];
                return { id: player.id, name: player.name, floor, score, state, character, colorIndex, x, y, facing };
            })
            .sort((a, b) => b.floor - a.floor || b.score - a.score || a.name.localeCompare(b.name));
        const ranked = competitionRanks(entries, entry => `${entry.floor}:${entry.score}`);
        const rows = ranked.map(entry => ({
            rank: entry.rank, name: entry.name, value: `${entry.floor}층`,
            status: entry.state === 'gameover' ? '💥 끝' : '▶ 진행',
            tone: entry.state === 'gameover' ? 'success' : 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
        store.io.emit('mathStairsPlayersUpdate', entries);
    },

    generateProblems: function(seed) {
        // 게임 시작 때 서버에서 한 번 생성하고 모든 학생에게 같은 문제 세트를 전달한다.
        let t = (Number(seed) >>> 0) || 1;
        const rand = () => {
            t = (t + 0x6D2B79F5) >>> 0;
            let r = Math.imul(t ^ (t >>> 15), 1 | t);
            r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
        const problems = {};
        for (let floor = 25; floor <= 10000; floor += 25) {
            const plus = rand() < 0.5;
            let a, b;
            if (plus) {
                a = Math.floor(rand() * 11);
                b = Math.floor(rand() * (11 - a));
            } else {
                a = Math.floor(rand() * 11);
                b = Math.floor(rand() * (a + 1));
            }
            problems[floor] = plus
                ? { q: `${a} + ${b} = ?`, answer: a + b }
                : { q: `${a} − ${b} = ?`, answer: a - b };
        }
        return problems;
    },
    endGame: function(store, logic) {
        const entries = Object.keys(store.players)
            .filter(id => store.players[id].hasPlayed)
            .map(id => {
                const s = (store.data.mathStairsScores || {})[id] || { floor: 1, score: 0 };
                return { name: store.players[id].name, floor: s.floor || 1, score: s.score || 0 };
            })
            .sort((a,b) => b.floor - a.floor || b.score - a.score);
        const ranked = competitionRanks(entries, e => `${e.floor}:${e.score}`);
        const winners = ranked.filter(e => e.rank === 1).map(e => e.name);
        const rankMsg = rankLines(ranked, e => `${e.floor}층`);
        logic.endGame('🪜 수학의 계단 결과', winners, rankMsg || '참여한 학생이 없습니다.');
    }
};
