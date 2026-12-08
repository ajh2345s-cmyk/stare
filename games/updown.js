const { competitionRanks, rankLines } = require('../rankUtils');

module.exports = {
    run(store) {
        const max = Number(store.settings.updownMax) || 100;
        store.data.updownMax = max;
        store.data.updownTarget = Math.floor(Math.random() * max) + 1;
        store.data.updownScores = {};
        store.data.updownHistory = {};

        for (const player of store.participants()) {
            player.updownFinished = false;
            player.updownAttempts = 0;
            store.data.updownScores[player.id] = 0;
            store.data.updownHistory[player.id] = [];
        }
        store.io.emit('updownStart', { max });
        if (store.adminId) store.io.to(store.adminId).emit('updownAnswer', store.data.updownTarget);
        this.updateRanking(store);
    },

    publicState(store, id) {
        const player = store.players[id];
        return {
            max: store.data.updownMax,
            history: store.data.updownHistory[id] || [],
            finished: !!player.updownFinished,
            answer: player.isAdmin ? store.data.updownTarget : null
        };
    },

    handleInput(store, logic, id, value) {
        if (store.gameMode !== 'UPDOWN' || !store.canPlay(id)) return;
        const player = store.players[id];
        if (player.updownFinished) return;

        const guess = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
        if (!Number.isInteger(guess) || guess < 1 || guess > store.data.updownMax) {
            store.io.to(id).emit('updownInvalid', store.data.updownMax);
            return;
        }

        const target = store.data.updownTarget;
        const result = guess === target ? 'CORRECT' : (guess < target ? 'UP' : 'DOWN');
        player.updownAttempts++;
        player.updownFinished = result === 'CORRECT';
        store.data.updownScores[id] = player.updownAttempts;
        const entry = { guess, result };
        store.data.updownHistory[id].push(entry);

        store.io.to(id).emit('updownResult', entry);
        this.updateRanking(store);
        this.checkFinish(store, logic);
    },

    checkFinish(store, logic) {
        if (store.participants().every(player => player.updownFinished)) this.endGame(store, logic);
    },

    endGame(store, logic) {
        const students = store.students().filter(player => player.hasPlayed);
        const solved = students.filter(player => player.updownFinished).sort((a, b) => a.updownAttempts - b.updownAttempts);
        const ranked = competitionRanks(solved, player => player.updownAttempts);
        const winners = ranked.filter(player => player.rank === 1).map(player => player.name);
        const unfinished = students.filter(player => !player.updownFinished).map(player => player.name);
        const ranking = rankLines(ranked, player => `${player.updownAttempts}회`);
        const message = [ranking || '정답자 없음', unfinished.length ? `미완료: ${unfinished.join(', ')}` : ''].filter(Boolean).join('<br>');
        logic.endGame('업다운 게임 종료', winners, message);
    },

    updateRanking(store) {
        const entries = store.students().filter(player => player.hasPlayed).sort((a, b) =>
            Number(b.updownFinished) - Number(a.updownFinished) || a.updownAttempts - b.updownAttempts
        );
        const ranked = competitionRanks(entries, player => `${player.updownFinished}:${player.updownAttempts}`);
        const rows = ranked.map(player => ({
            rank: player.rank,
            name: player.name,
            value: `${player.updownAttempts}회`,
            status: player.updownFinished ? '✅' : (player.isAlive ? '도전중' : '미완료'),
            tone: player.updownFinished ? 'success' : 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
    }
};
