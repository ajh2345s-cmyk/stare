const { rankLines } = require('../rankUtils');
const shuffled = require('./shuffle');
const { openScoredRound, awardCorrectAnswer, rankScoreboard, scheduleCardRoundEnd } = require('./card_rounds');

const ORDER = 7;

const PICTURES = [
    ['☀️', '해'], ['🌙', '달'], ['☁️', '구름'], ['⭐', '별'], ['🌈', '무지개'], ['⚡', '번개'],
    ['☂️', '우산'], ['🔥', '불꽃'], ['🎈', '풍선'], ['🔑', '열쇠'], ['🎁', '선물'], ['🚀', '로켓'],
    ['⚽', '축구공'], ['🎸', '기타'], ['🚲', '자전거'], ['✈️', '비행기'], ['🚗', '자동차'], ['👑', '왕관'],
    ['🔔', '종'], ['⌚', '손목시계'], ['🍄', '버섯'], ['🌻', '해바라기'], ['🐟', '물고기'], ['🦋', '나비'],
    ['🐢', '거북이'], ['🐱', '고양이'], ['🍋', '레몬'], ['🍓', '딸기'], ['🧩', '퍼즐'], ['🚦', '신호등'], ['🎨', '팔레트'],
    ['🍎', '사과'], ['🍐', '배'], ['🍊', '귤'], ['🍉', '수박'], ['🍒', '체리'], ['🍍', '파인애플'],
    ['🐶', '강아지'], ['🐰', '토끼'], ['🐘', '코끼리'], ['🦉', '부엉이'], ['🐧', '펭귄'], ['🐙', '문어'],
    ['🐝', '벌'], ['🦀', '게'], ['🐴', '말'], ['🦒', '기린'], ['🐬', '돌고래'], ['🦔', '고슴도치'],
    ['🧸', '곰 인형'], ['📷', '카메라'], ['🎺', '트럼펫'], ['✂️', '가위'], ['🥄', '숟가락'], ['🧲', '자석'],
    ['🎩', '모자'], ['🪁', '연']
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
            timeLimitMs: store.settings.pictureMatchSeconds * 1000,
            advanceMode: store.settings.pictureMatchAdvanceMode,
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
        const solution = matchingPicture(ownCard, targetCard);
        const round = openScoredRound(store, game.scores, { number: ++game.roundNumber, ownCard, targetCard, solution }, game.timeLimitMs);
        scheduleCardRoundEnd(store, round, () => this.closeRound(store, logic));
        store.io.emit('pictureMatchState', this.publicState(store));
        this.updateRanking(store);
    },

    publicState(store, id) {
        const game = store.data.pictureMatch;
        const round = store.data.round;
        const player = store.players[id];
        const answer = round.answers.get(player);
        return {
            roundId: round.roundId,
            roundNumber: round.number,
            totalRounds: game.maxRounds,
            participantCount: round.participantCount,
            advanceMode: game.advanceMode,
            serverNow: Date.now(),
            endsAt: round.endsAt,
            closed: store.data.roundClosed,
            ownCard: round.ownCard,
            targetCard: round.targetCard,
            solution: store.data.roundClosed ? round.solution : null,
            answer: answer ? { ...answer, pictureId: round.solution.id } : null,
            score: game.scores.get(player) ?? null
        };
    },

    handleInput(store, logic, id, pictureId) {
        if (store.gameMode !== 'PICTURE_MATCH' || !store.canPlay(id)) return;
        const round = store.data.round;
        const player = store.players[id];
        if (!store.canAnswerRound(round.roundId) || round.answers.has(player)) return;
        if (!round.ownCard.some(picture => picture.id === pictureId)) return;
        if (round.solution.id !== pictureId) {
            store.io.to(id).emit('pictureMatchWrong', { roundId: round.roundId, pictureId });
            return;
        }

        const { scores } = store.data.pictureMatch;
        const answer = awardCorrectAnswer(round, scores, player);
        store.io.to(id).emit('pictureMatchScore', { roundId: round.roundId, answer: { ...answer, pictureId }, score: scores.get(player) });
        this.updateRanking(store);
    },

    closeRound(store, logic) {
        if (!store.closeRound()) return;
        store.clearAllTimers();
        if (store.data.pictureMatch.advanceMode === 'MANUAL') store.io.emit('pictureMatchState', this.publicState(store));
        else this.startRound(store, logic);
    },

    nextRound(store, logic) {
        if (store.data.pictureMatch.advanceMode === 'MANUAL' && store.data.roundClosed) this.startRound(store, logic);
    },

    forceRoundEnd(store, logic) {
        this.closeRound(store, logic);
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
