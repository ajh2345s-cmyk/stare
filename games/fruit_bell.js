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
const TURN_MS = 2200;
const ANSWER_WINDOW_MS = 5000;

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
        openScoredRound(store, game.scores, { number: ++game.roundNumber });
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
            participantCount: round.participantCount,
            advanceMode: game.advanceMode,
            serverNow: Date.now(),
            closed: store.data.roundClosed,
            endsAt: round.endsAt,
            cards: game.cards.map(card => card && { ...card, ...FRUITS[card.fruit] }),
            turn: game.turn,
            seat: game.seat,
            winningFruits: store.data.roundClosed ? fiveOfAKind(game.cards) : [],
            tried: game.tried.has(player),
            answer: round.answers.get(player) ?? null,
            correctCount: round.answers.size,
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
            if (store.gameState === 'PLAYING' && store.data.round === round && !store.data.roundClosed && round.endsAt === null) {
                this.flipNext(store);
            }
        }, TURN_MS);
        store.io.emit('fruitBellState', this.publicState(store));
    },

    handleInput(store, logic, id, turn) {
        if (store.gameMode !== 'FRUIT_BELL' || !store.canPlay(id)) return;
        const game = store.data.fruitBell;
        const round = store.data.round;
        const player = store.players[id];
        const now = Date.now();
        const collectingAnswers = round.endsAt !== null;
        if (!store.canAnswerRound(round.roundId) || turn !== game.turn || game.tried.has(player) ||
            round.answers.has(player) || (!collectingAnswers && now >= game.flipAt)) return;

        let answer = null;
        if (collectingAnswers || fiveOfAKind(game.cards).length) {
            answer = awardCorrectAnswer(round, game.scores, player);
            if (!collectingAnswers) {
                round.endsAt = now + ANSWER_WINDOW_MS;
                scheduleCardRoundEnd(store, round, () => this.closeRound(store, logic));
            }
        } else {
            game.tried.add(player);
            game.scores.set(player, game.scores.get(player) - 1);
        }
        store.io.to(id).emit('fruitBellFeedback', { roundId: round.roundId, turn, answer, score: game.scores.get(player) });
        if (answer) store.io.emit('fruitBellState', this.publicState(store));
        this.updateRanking(store);
    },

    closeRound(store, logic) {
        if (!store.closeRound()) return;
        store.clearAllTimers();
        if (store.data.fruitBell.advanceMode === 'MANUAL') store.io.emit('fruitBellState', this.publicState(store));
        else this.startRound(store, logic);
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
