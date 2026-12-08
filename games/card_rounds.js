const { competitionRanks } = require('../rankUtils');

const MAX_CARD_ROUNDS = 30;
const MAX_PICTURE_SECONDS = 120;

function openScoredRound(store, scores, view, durationMs = null) {
    const round = store.openRound(view, 0, durationMs);
    const participants = store.participants();
    round.participantCount = participants.length;
    round.answers = new Map();
    for (const player of participants) {
        if (!scores.has(player)) scores.set(player, 0);
    }
    return round;
}

function awardCorrectAnswer(round, scores, player) {
    if (round.answers.has(player)) return null;
    const place = round.answers.size + 1;
    const base = Math.ceil(round.participantCount / 2);
    const points = place === 1 ? base + 1 : Math.max(1, base - place + 1);
    const answer = { place, points };
    round.answers.set(player, answer);
    scores.set(player, scores.get(player) + points);
    return answer;
}

function rankScoreboard(store, scores) {
    const entries = store.students().filter(player => scores.has(player))
        .map(player => ({ name: player.name, score: scores.get(player) }))
        .sort((a, b) => b.score - a.score);
    return competitionRanks(entries, entry => entry.score);
}

function scheduleCardRoundEnd(store, round, onEnd) {
    clearTimeout(store.timerTask);
    store.timerTask = setTimeout(() => {
        if (store.gameState !== 'PLAYING' || store.data.round !== round || store.data.roundClosed) return;
        store.timerTask = null;
        onEnd();
    }, Math.max(0, round.endsAt - Date.now()));
}

module.exports = { MAX_CARD_ROUNDS, MAX_PICTURE_SECONDS, openScoredRound, awardCorrectAnswer, rankScoreboard, scheduleCardRoundEnd };
