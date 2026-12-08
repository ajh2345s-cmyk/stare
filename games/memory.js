const { competitionRanks, rankLines } = require('../rankUtils');

const HEART_EMOJIS = ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '🩷', '🩵', '🩶'];
const PREVIEW_MS = 3000;
const ROUND_MS = 30000;

module.exports = {
    run(store, logic) {
        store.data.memoryScores = {};
        store.data.memoryRound = 0;
        this.nextRound(store, logic);
    },

    nextRound(store, logic) {
        if (store.data.memoryRound === 5) {
            this.endGame(store, logic);
            return;
        }

        const count = store.settings.memoryCount;
        const boxes = Array.from({ length: HEART_EMOJIS.length }, (_, index) => index);
        for (let index = boxes.length - 1; index > 0; index--) {
            const swap = Math.floor(Math.random() * (index + 1));
            [boxes[index], boxes[swap]] = [boxes[swap], boxes[index]];
        }
        const round = store.openRound({
            round: ++store.data.memoryRound,
            positions: boxes.slice(0, count),
            emojis: HEART_EMOJIS.slice(0, count)
        }, PREVIEW_MS, ROUND_MS);

        store.data.memoryStatus = {};
        for (const player of store.participants()) {
            player.memoryIndex = 0;
            player.memoryFinished = false;
            player.memoryReplayUntil = 0;
            store.data.memoryScores[player.id] ??= 0;
            store.data.memoryStatus[player.id] = '진행중';
        }

        store.io.emit('memoryStartRound', this.publicState(store));
        this.updateAdminStatus(store);
        this.updateRanking(store);

        store.clearAllTimers();
        store.timerTask = setTimeout(() => {
            if (store.data.round === round) this.closeRound(store, '시간초과');
        }, Math.max(0, round.endsAt - Date.now()));
    },

    publicState(store, id) {
        const player = store.players[id];
        return {
            ...store.data.round,
            serverNow: Date.now(),
            closed: store.data.roundClosed,
            index: player?.memoryIndex || 0,
            replayUntil: player?.memoryReplayUntil || 0,
            finished: !!player?.memoryFinished,
            status: store.data.memoryStatus[id] || ''
        };
    },

    handleInput(store, logic, id, action) {
        if (store.gameMode !== 'MEMORY' || !store.canPlay(id)) return;
        const player = store.players[id];
        const round = store.data.round;
        const now = Date.now();
        if (player.memoryFinished || now < player.memoryReplayUntil) return;

        let type;
        let message;
        const selected = action?.index;
        if (action === 'REPLAY') {
            player.memoryReplayUntil = Math.min(round.endsAt, now + PREVIEW_MS);
            store.data.memoryScores[id] -= 50;
            store.data.memoryStatus[id] = '다시보기(-50)';
            type = 'replay';
            message = '다시보기 (-50점)';
        } else if (action?.type === 'SELECT' && Number.isInteger(selected) && selected >= 0 && selected < HEART_EMOJIS.length) {
            if (selected !== round.positions[player.memoryIndex]) {
                player.memoryIndex = 0;
                store.data.memoryScores[id] -= 50;
                store.data.memoryStatus[id] = '틀림(-50)';
                type = 'wrong';
                message = '틀렸어요. 처음부터 다시 선택하세요! (-50점)';
            } else {
                player.memoryIndex++;
                type = 'progress';
                message = '맞았어요! 다음 칸을 선택하세요.';
                if (player.memoryIndex === round.positions.length) {
                    player.memoryFinished = true;
                    store.data.memoryStatus[id] = '완료 🏁';
                    const remainingSeconds = Math.ceil((round.endsAt - now) / 1000);
                    const earned = 600 + Math.floor(400 * (remainingSeconds / (ROUND_MS / 1000)));
                    store.data.memoryScores[id] += earned;
                    type = 'finish';
                    message = `통과! +${earned}점 획득!`;
                } else {
                    store.data.memoryStatus[id] = '진행중';
                }
            }
        } else {
            return;
        }

        store.io.to(id).emit('memoryFeedback', {
            roundId: round.roundId, type, message, selected,
            index: player.memoryIndex,
            replayUntil: player.memoryReplayUntil,
            finished: player.memoryFinished
        });
        this.checkFinish(store);
        this.updateRanking(store);
        this.updateAdminStatus(store);
    },

    checkFinish(store) {
        if (store.participants().every(player => player.memoryFinished)) this.closeRound(store);
    },

    closeRound(store, unfinishedStatus = '종료됨') {
        if (!store.closeRound()) return;
        store.clearAllTimers();
        for (const player of store.participants()) {
            if (player.memoryFinished) continue;
            player.memoryFinished = true;
            store.data.memoryStatus[player.id] = unfinishedStatus;
        }
        store.io.emit('memoryRoundComplete', { roundId: store.data.round.roundId, unfinishedStatus });
        this.updateRanking(store);
        this.updateAdminStatus(store);
    },

    forceRoundEnd(store) {
        this.closeRound(store);
    },

    updateAdminStatus(store) {
        if (!store.adminId) return;
        const status = { correct: [], wrong: [], yet: [] };
        for (const player of store.participants()) {
            const value = store.data.memoryStatus[player.id];
            if (value === '완료 🏁') status.correct.push(player.name);
            else if (player.memoryFinished) status.wrong.push(player.name);
            else status.yet.push(player.connected === false ? `${player.name} (재접속 대기)` : player.name);
        }
        store.io.to(store.adminId).emit('statusBoardUpdate', status);
    },

    updateRanking(store) {
        const entries = store.students().filter(player => player.hasPlayed).map(player => ({
            name: player.name,
            score: store.data.memoryScores[player.id],
            status: store.data.memoryStatus[player.id] || '다음 라운드 대기',
            finished: player.memoryFinished
        })).sort((a, b) => b.score - a.score);
        const rows = competitionRanks(entries, entry => entry.score).map(entry => ({
            rank: entry.rank, name: entry.name, value: `${entry.score}점`,
            status: entry.status, tone: entry.finished ? 'success' : 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
    },

    endGame(store, logic) {
        const entries = store.students().filter(player => player.hasPlayed).map(player => ({
            name: player.name, score: store.data.memoryScores[player.id]
        })).sort((a, b) => b.score - a.score);
        const ranked = competitionRanks(entries, entry => entry.score);
        const winners = ranked.filter(entry => entry.rank === 1).map(entry => entry.name);
        logic.endGame('🧠 기억력 게임 최종 순위!', winners, rankLines(ranked.slice(0, 10), entry => `${entry.score}점`));
    }
};
