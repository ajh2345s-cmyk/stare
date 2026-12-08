const { rankLines } = require('../rankUtils');
const shuffled = require('./shuffle');
const { enrollScoreboard, rankScoreboard, revealCardRound } = require('./card_rounds');

const FRUITS = [
    { name: '사과', icon: '🍎' },
    { name: '배', icon: '🍐' },
    { name: '귤', icon: '🍊' },
    { name: '복숭아', icon: '🍑' }
];
const COUNTS = [1, 1, 2, 2, 3, 3, 4, 4, 5];
const FRUIT_DECK = FRUITS.flatMap((_, fruit) => COUNTS.map(count => ({ fruit, count })));
const TURN_MS = 2200;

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
            roundNumber: 0,
            cards: Array(store.settings.fruitBellSeats).fill(null),
            deck: shuffled(FRUIT_DECK),
            scores: new Map(),
            tried: new Set(),
            turn: 0,
            seat: -1,
            flipAt: 0
        };
        this.startRound(store, logic);
    },

    startRound(store, logic) {
        const game = store.data.fruitBell;
        if (game.roundNumber === game.maxRounds || !store.students().some(player => player.connected !== false)) {
            this.endGame(store, logic);
            return;
        }
        store.openRound({ number: ++game.roundNumber });
        enrollScoreboard(store, game.scores);
        game.cards.fill(null);
        this.flipNext(store);
        this.updateRanking(store);
    },

    publicState(store, id) {
        const game = store.data.fruitBell;
        const round = store.data.round;
        const player = store.players[id];
        return {
            roundId: round.roundId,
            roundNumber: round.number,
            totalRounds: game.maxRounds,
            serverNow: Date.now(),
            closed: store.data.roundClosed,
            cards: game.cards.map(card => card && { ...card, ...FRUITS[card.fruit] }),
            turn: game.turn,
            seat: game.seat,
            result: round.result ?? null,
            tried: game.tried.has(player),
            score: game.scores.get(player) ?? null
        };
    },

    flipNext(store) {
        const game = store.data.fruitBell;
        const round = store.data.round;
        if (!game.deck.length) game.deck = shuffled(FRUIT_DECK);
        game.seat = (game.seat + 1) % game.cards.length;
        game.cards[game.seat] = game.deck.pop();
        game.turn++;
        game.tried.clear();
        game.flipAt = Date.now() + TURN_MS;
        store.timerTask = setTimeout(() => {
            if (store.gameState === 'PLAYING' && store.data.round === round && !store.data.roundClosed) this.flipNext(store);
        }, TURN_MS);
        store.io.emit('fruitBellState', this.publicState(store));
    },

    handleInput(store, logic, id, turn) {
        if (store.gameMode !== 'FRUIT_BELL' || !store.canPlay(id) || store.data.roundClosed) return;
        const game = store.data.fruitBell;
        const player = store.players[id];
        if (turn !== game.turn || game.tried.has(player) || Date.now() >= game.flipAt) return;

        game.tried.add(player);
        const fruitIds = fiveOfAKind(game.cards);
        const correct = fruitIds.length > 0;
        const score = game.scores.get(player) + (correct ? 1 : -1);
        game.scores.set(player, score);
        store.io.to(id).emit('fruitBellFeedback', { roundId: store.data.round.roundId, turn, correct, score });
        if (correct) this.closeRound(store, logic, { winner: player.name, fruitIds });
        this.updateRanking(store);
    },

    closeRound(store, logic, result) {
        revealCardRound(store, result,
            () => store.io.emit('fruitBellState', this.publicState(store)),
            () => this.startRound(store, logic));
    },

    forceRoundEnd(store, logic) {
        this.closeRound(store, logic, { winner: null, fruitIds: fiveOfAKind(store.data.fruitBell.cards) });
    },

    checkFinish(store, logic) {
        if (!store.participants().length && !store.data.roundClosed) this.forceRoundEnd(store, logic);
    },

    updateRanking(store) {
        const rows = rankScoreboard(store, store.data.fruitBell.scores).map(entry => ({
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
