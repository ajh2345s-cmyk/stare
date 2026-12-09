const { rankLines } = require('../rankUtils');
const shuffled = require('./shuffle');
const { openScoredRound, awardCorrectAnswer, rankScoreboard, scheduleCardRoundEnd } = require('./card_rounds');

const FRUITS = [
    { name: '사과', icon: '🍎' },
    { name: '배', icon: '🍐' },
    { name: '귤', icon: '🍊' },
    { name: '복숭아', icon: '🍑' }
];
const COUNTS = [1, 1, 2, 2, 3, 3, 4, 4, 5];
const FRUIT_DECK = FRUITS.flatMap((_, fruit) => COUNTS.map(count => ({ fruit, count })));

function fiveOfAKind(cards) {
    const totals = FRUITS.map(() => 0);
    for (const card of cards) {
        if (card) totals[card.fruit] += card.count;
    }
    return totals.flatMap((total, fruit) => total === 5 ? [fruit] : []);
}

module.exports = {
    run(store, logic) {
        store.data.fruitBell = {
            maxRounds: store.settings.fruitBellRounds,
            advanceMode: store.settings.fruitBellAdvanceMode,
            cardDisplayMs: Math.round(store.settings.fruitBellCardSeconds * 1000),
            roundNumber: 0,
            cards: Array(store.settings.fruitBellSeats).fill(null),
            deck: shuffled(FRUIT_DECK),
            scores: new Map(),
            publishedScores: new Map(),
            tried: new Set(),
            turn: 0,
            seat: -1
        };
        this.startRound(store, logic);
    },

    startRound(store, logic) {
        const game = store.data.fruitBell;
        if (game.roundNumber === game.maxRounds || !store.students().some(player => player.connected !== false)) {
            this.endGame(store, logic);
            return;
        }
        openScoredRound(store, game.scores, { number: ++game.roundNumber });
        game.publishedScores = new Map(game.scores);
        game.cards.fill(null);
        this.flipNext(store, logic);
        this.updateRanking(store);
    },

    publicState(store, id) {
        const game = store.data.fruitBell;
        const round = store.data.round;
        const player = store.players[id];
        const closed = store.data.roundClosed;
        return {
            roundId: round.roundId,
            roundNumber: round.number,
            totalRounds: game.maxRounds,
            participantCount: round.participantCount,
            advanceMode: game.advanceMode,
            serverNow: Date.now(),
            closed,
            cards: game.cards.map(card => card && { ...card, ...FRUITS[card.fruit] }),
            turn: game.turn,
            seat: game.seat,
            winningFruits: closed ? fiveOfAKind(game.cards) : [],
            tried: game.tried.has(player),
            answer: round.answers.get(player) ?? null,
            correctCount: closed ? round.answers.size : 0,
            score: game.scores.get(player) ?? null
        };
    },

    flipNext(store, logic) {
        const game = store.data.fruitBell;
        const round = store.data.round;
        if (!game.deck.length) game.deck = shuffled(FRUIT_DECK);
        game.seat = (game.seat + 1) % game.cards.length;
        game.cards[game.seat] = game.deck.pop();
        game.turn++;
        game.tried.clear();
        // Schedule each card before accepting guesses so a ring cannot change the visible timing.
        const variation = Math.round(game.cardDisplayMs * 0.1);
        const displayMs = game.cardDisplayMs - variation + Math.floor(Math.random() * (2 * variation + 1));
        round.endsAt = Date.now() + displayMs;
        scheduleCardRoundEnd(store, round, () => {
            if (round.answers.size) this.closeRound(store, logic);
            else this.flipNext(store, logic);
        });
        store.io.emit('fruitBellState', this.publicState(store));
    },

    handleInput(store, id, turn) {
        if (store.gameMode !== 'FRUIT_BELL' || !store.canPlay(id)) return;
        const game = store.data.fruitBell;
        const round = store.data.round;
        const player = store.players[id];
        if (!store.canAnswerRound(round.roundId) || turn !== game.turn || game.tried.has(player) ||
            round.answers.has(player)) return;

        let answer = null;
        if (fiveOfAKind(game.cards).length) {
            answer = awardCorrectAnswer(round, game.scores, player);
        } else {
            game.tried.add(player);
            game.scores.set(player, game.scores.get(player) - 1);
        }
        store.io.to(id).emit('fruitBellFeedback', { roundId: round.roundId, turn, answer, score: game.scores.get(player) });
    },

    closeRound(store, logic) {
        if (!store.closeRound()) return;
        store.clearAllTimers();
        const game = store.data.fruitBell;
        if (game.advanceMode === 'MANUAL') {
            game.publishedScores = new Map(game.scores);
            store.io.emit('fruitBellState', this.publicState(store));
            this.updateRanking(store);
        } else {
            this.startRound(store, logic);
        }
    },

    nextRound(store, logic) {
        if (store.data.fruitBell.advanceMode === 'MANUAL' && store.data.roundClosed) this.startRound(store, logic);
    },

    forceRoundEnd(store, logic) {
        this.closeRound(store, logic);
    },

    checkFinish(store, logic) {
        if (!store.participants().length && !store.data.roundClosed) this.forceRoundEnd(store, logic);
    },

    updateRanking(store) {
        const rows = rankScoreboard(store, store.data.fruitBell.publishedScores).map(entry => ({
            rank: entry.rank, name: entry.name, value: `${entry.score}점`, tone: 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
    },

    endGame(store, logic) {
        const ranked = rankScoreboard(store, store.data.fruitBell.scores);
        const winners = ranked.filter(entry => entry.rank === 1 && entry.score > 0).map(entry => entry.name);
        logic.endGame('🔔 과일 다섯 결과', winners, rankLines(ranked, entry => `${entry.score}점`));
    }
};
