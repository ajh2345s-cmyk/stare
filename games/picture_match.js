const { rankLines } = require('../rankUtils');
const shuffled = require('./shuffle');
const { enrollScoreboard, rankScoreboard, revealCardRound } = require('./card_rounds');

const ORDER = 5;

const PICTURES = [
    ['☀️', '해'], ['🌙', '달'], ['☁️', '구름'], ['⭐', '별'], ['🌈', '무지개'], ['⚡', '번개'],
    ['☂️', '우산'], ['🔥', '불꽃'], ['🎈', '풍선'], ['🔑', '열쇠'], ['🎁', '선물'], ['🚀', '로켓'],
    ['⚽', '축구공'], ['🎸', '기타'], ['🚲', '자전거'], ['✈️', '비행기'], ['🚗', '자동차'], ['👑', '왕관'],
    ['🔔', '종'], ['⌚', '손목시계'], ['🍄', '버섯'], ['🌻', '해바라기'], ['🐟', '물고기'], ['🦋', '나비'],
    ['🐢', '거북이'], ['🐱', '고양이'], ['🍋', '레몬'], ['🍓', '딸기'], ['🧩', '퍼즐'], ['🚦', '신호등'], ['🎨', '팔레트']
].map(([icon, name], id) => ({ id, icon, name }));

function makeDeck() {
    // Points on two lines intersect once. Parallel lines share one extra symbol for their direction.
    const directions = Array.from({ length: ORDER + 1 }, (_, index) => ORDER * ORDER + index);
    const coordinates = Array.from({ length: ORDER }, (_, index) => index);
    const cards = [directions];
    for (const x of coordinates) cards.push([...coordinates.map(y => x * ORDER + y), directions[ORDER]]);
    for (const slope of coordinates) {
        for (const intercept of coordinates) {
            cards.push([...coordinates.map(x => x * ORDER + ((slope * x + intercept) % ORDER)), directions[slope]]);
        }
    }

    const symbols = shuffled(PICTURES);
    return shuffled(cards.map(card => shuffled(card.map(index => symbols[index]))));
}

function matchingPicture(ownCard, targetCard) {
    return ownCard.find(picture => targetCard.some(target => target.id === picture.id));
}

module.exports = {
    makeDeck,

    run(store, logic) {
        store.data.pictureMatch = {
            deck: makeDeck(),
            maxRounds: store.settings.pictureMatchRounds,
            roundNumber: 0,
            scores: new Map()
        };
        this.startRound(store, logic);
    },

    startRound(store, logic) {
        const game = store.data.pictureMatch;
        if (game.roundNumber === game.maxRounds || !store.students().some(player => player.connected !== false)) {
            this.endGame(store, logic);
            return;
        }

        const ownCard = game.deck[game.roundNumber];
        const targetCard = game.deck[game.roundNumber + 1];
        store.openRound({ number: ++game.roundNumber, ownCard, targetCard });
        enrollScoreboard(store, game.scores);
        store.io.emit('pictureMatchState', this.publicState(store));
        this.updateRanking(store);
    },

    publicState(store, id) {
        const game = store.data.pictureMatch;
        const round = store.data.round;
        return {
            roundId: round.roundId,
            roundNumber: round.number,
            totalRounds: game.maxRounds,
            serverNow: Date.now(),
            closed: store.data.roundClosed,
            ownCard: round.ownCard,
            targetCard: round.targetCard,
            result: round.result ?? null,
            score: game.scores.get(store.players[id]) ?? null
        };
    },

    handleInput(store, logic, id, pictureId) {
        if (store.gameMode !== 'PICTURE_MATCH' || !store.canPlay(id) || store.data.roundClosed) return;
        const round = store.data.round;
        if (!round.ownCard.some(picture => picture.id === pictureId)) return;
        const solution = matchingPicture(round.ownCard, round.targetCard);
        if (solution.id !== pictureId) {
            store.io.to(id).emit('pictureMatchWrong', { roundId: round.roundId, pictureId });
            return;
        }

        const { scores } = store.data.pictureMatch;
        const player = store.players[id];
        scores.set(player, scores.get(player) + 1);
        store.io.to(id).emit('pictureMatchScore', { roundId: round.roundId, score: scores.get(player) });
        this.closeRound(store, logic, { winner: player.name, solution });
        this.updateRanking(store);
    },

    closeRound(store, logic, result) {
        revealCardRound(store, result,
            () => store.io.emit('pictureMatchState', this.publicState(store)),
            () => this.startRound(store, logic));
    },

    forceRoundEnd(store, logic) {
        const round = store.data.round;
        this.closeRound(store, logic, { winner: null, solution: matchingPicture(round.ownCard, round.targetCard) });
    },

    checkFinish(store, logic) {
        if (!store.participants().length && !store.data.roundClosed) this.forceRoundEnd(store, logic);
    },

    updateRanking(store) {
        const rows = rankScoreboard(store, store.data.pictureMatch.scores).map(entry => ({
            rank: entry.rank, name: entry.name, value: String(entry.score) + '점', tone: 'progress'
        }));
        store.io.emit('liveRankUpdate', { rows });
    },

    endGame(store, logic) {
        const ranked = rankScoreboard(store, store.data.pictureMatch.scores);
        const winners = ranked.filter(entry => entry.rank === 1 && entry.score > 0).map(entry => entry.name);
        logic.endGame('🃏 같은 그림 찾기 결과', winners, rankLines(ranked, entry => String(entry.score) + '점'));
    }
};
