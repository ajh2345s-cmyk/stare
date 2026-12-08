const { competitionRanks } = require('../rankUtils');

const ANSWER_DISPLAY_MS = 5000;
const MAX_CARD_ROUNDS = 30;

function enrollScoreboard(store, scores) {
    for (const player of store.participants()) {
        if (!scores.has(player)) scores.set(player, 0);
    }
}

function rankScoreboard(store, scores) {
    const entries = store.students().filter(player => scores.has(player))
        .map(player => ({ name: player.name, score: scores.get(player) }))
        .sort((a, b) => b.score - a.score);
    return competitionRanks(entries, entry => entry.score);
}

function revealCardRound(store, result, publish, advance) {
    if (!store.closeRound()) return;
    const round = store.data.round;
    clearTimeout(store.timerTask);
    round.result = { ...result, advanceAt: Date.now() + ANSWER_DISPLAY_MS };
    store.timerTask = setTimeout(() => {
        if (store.gameState !== 'PLAYING' || store.data.round !== round) return;
        store.timerTask = null;
        advance();
    }, ANSWER_DISPLAY_MS);
    publish();
}

module.exports = { MAX_CARD_ROUNDS, enrollScoreboard, rankScoreboard, revealCardRound };
