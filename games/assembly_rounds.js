const { rankLines } = require('../rankUtils');
const { openScoredRound, awardCorrectAnswer, rankScoreboard, scheduleCardRoundEnd } = require('./card_rounds');
const tiles = require('./tile_puzzle');
const cups = require('./cup_order');

const SOLUTION_DISPLAY_MS = 5000;

function assemblyGame(mode, title, { makeDeck, isSolution }) {
    function updateRanking(store) {
        const rows = rankScoreboard(store, store.data.assembly.publishedScores).map(entry => ({
            rank: entry.rank, name: entry.name, value: `${entry.score}점`, tone: 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
    }

    function endGame(store, logic) {
        const ranked = rankScoreboard(store, store.data.assembly.scores);
        const winners = ranked.filter(entry => entry.rank === 1 && entry.score > 0).map(entry => entry.name);
        logic.endGame(`${title} 결과`, winners, rankLines(ranked, entry => `${entry.score}점`));
    }

    function publicState(store, id) {
        const game = store.data.assembly;
        const round = store.data.round;
        const player = store.players[id];
        const closed = store.data.roundClosed;
        return {
            mode, roundId: round.roundId, roundNumber: round.number, totalRounds: game.deck.length,
            participantCount: round.participantCount, advanceMode: game.advanceMode, serverNow: Date.now(),
            endsAt: round.endsAt, closed, prompt: round.prompt,
            solution: closed ? round.solution : null, correctCount: closed ? round.answers.size : null,
            answer: round.answers.get(player) ?? null, submission: round.submissions.get(player) ?? null,
            score: game.scores.get(player) ?? null
        };
    }

    function startRound(store, logic) {
        const game = store.data.assembly;
        const challenge = game.deck[game.roundNumber];
        if (!challenge || !store.students().some(player => player.connected !== false)) {
            endGame(store, logic);
            return;
        }
        const round = openScoredRound(store, game.scores, {
            ...challenge, number: ++game.roundNumber, submissions: new Map()
        }, game.timeLimitMs);
        game.publishedScores = new Map(game.scores);
        scheduleCardRoundEnd(store, round, () => closeRound(store, logic));
        store.io.emit('assemblyState', publicState(store));
        updateRanking(store);
    }

    function closeRound(store, logic) {
        if (!store.closeRound()) return;
        store.clearAllTimers();
        const game = store.data.assembly;
        const round = store.data.round;
        game.publishedScores = new Map(game.scores);
        store.io.emit('assemblyState', publicState(store));
        updateRanking(store);
        if (game.advanceMode === 'AUTO') {
            store.timerTask = setTimeout(() => {
                if (store.gameState !== 'PLAYING' || store.data.round !== round || !store.data.roundClosed) return;
                store.timerTask = null;
                startRound(store, logic);
            }, SOLUTION_DISPLAY_MS);
        }
    }

    return {
        run(store, logic) {
            const settings = store.settings.assembly[mode];
            store.data.assembly = {
                deck: makeDeck(settings), advanceMode: settings.advanceMode, timeLimitMs: settings.seconds * 1000,
                roundNumber: 0, scores: new Map(), publishedScores: new Map()
            };
            startRound(store, logic);
        },
        publicState,
        handleInput(store, logic, id, value) {
            const round = store.data.round;
            const player = store.players[id];
            if (store.gameMode !== mode || !store.canPlay(id) || !store.canAnswerRound(round?.roundId) || round.answers.has(player)) return;
            const feedback = { mode, roundId: round.roundId };
            if (isSolution(round.prompt, value)) {
                const { scores } = store.data.assembly;
                const answer = awardCorrectAnswer(round, scores, player);
                round.submissions.set(player, value);
                Object.assign(feedback, { answer, score: scores.get(player), submission: value });
            }
            store.io.to(id).emit('assemblyFeedback', feedback);
            if (round.answers.size === round.participantCount) closeRound(store, logic);
        },
        nextRound(store, logic) {
            if (store.data.roundClosed && store.data.assembly.advanceMode === 'MANUAL') startRound(store, logic);
        },
        forceRoundEnd: closeRound,
        checkFinish(store, logic) {
            if (!store.participants().length && !store.data.roundClosed) closeRound(store, logic);
        },
        updateRanking,
        endGame
    };
}

module.exports = {
    TILE_PUZZLE: assemblyGame('TILE_PUZZLE', '🧩 조각 판 채우기', tiles),
    CUP_ORDER: assemblyGame('CUP_ORDER', '🥤 그림 따라 컵 놓기', cups)
};
