module.exports = {
    io: null,
    players: {},
    gameMode: 'LOBBY',
    gameState: 'WAITING',
    adminId: null,
    matchId: 0,
    roundSequence: 0,
    timerMain: null,
    timerTask: null,
    data: { isLocked: false, isStudentRankVisible: true },

    settings: {
        updownMax: 100,
        bondMode: 'MIX',
        bondRanges: ['9'],
        bondDisplay: 'NUM',
        fiftyMode: 'NORMAL',
        fiftyTargetId: null,
        wolfSpeed: 5,
        wolfShuffles: 15,
        wolfSheepCount: 8,
        wolfCount: 1,
        missingCategory: 'animal',
        missingSpeed: 10,
        missingCount: 5,
        missingOptionCount: 4,
        memoryCount: 4,
        mathStairsMode: 'MATH',
        sudokuType: '2X2',
        sudokuDifficulty: 'EASY',
        fruitBellSeats: 3,
        fruitBellRounds: 5,
        fruitBellCardSeconds: 3,
        fruitBellAdvanceMode: 'AUTO',
        pictureMatchRounds: 5,
        pictureMatchSeconds: 10,
        pictureMatchAdvanceMode: 'AUTO',
        assembly: {
            TILE_PUZZLE: { rounds: 5, seconds: 60, advanceMode: 'AUTO', pieceCount: 5 },
            CUP_ORDER: { rounds: 5, seconds: 25, advanceMode: 'AUTO', direction: 'MIX' }
        }
    },

    students() {
        return Object.values(this.players).filter(player => !player.isAdmin && !player.isBot);
    },

    participants() {
        return this.students().filter(player => player.isAlive);
    },

    enrollConnectedStudents() {
        for (const player of this.students()) {
            player.isAlive = player.connected !== false;
            if (player.isAlive) player.hasPlayed = true;
        }
    },

    openRound(view, previewMs = 0, durationMs = null) {
        this.enrollConnectedStudents();
        const startedAt = Date.now();
        this.data.round = {
            ...view,
            roundId: ++this.roundSequence,
            startedAt,
            readyAt: startedAt + previewMs,
            endsAt: durationMs === null ? null : startedAt + durationMs
        };
        this.data.roundClosed = false;
        this.io.emit('updateUserList', this.players);
        return this.data.round;
    },

    closeRound() {
        if (!this.data.round || this.data.roundClosed) return false;
        this.data.roundClosed = true;
        return true;
    },

    canPlay(id) {
        const player = this.players[id];
        return this.gameState === 'PLAYING' && player?.isAlive && !player.isAdmin && player.connected !== false;
    },

    canAnswerRound(roundId) {
        const round = this.data.round;
        const now = Date.now();
        return round && round.roundId === roundId && !this.data.roundClosed && now >= round.readyAt &&
            (round.endsAt === null || now < round.endsAt);
    },

    clearAllTimers() {
        clearInterval(this.timerMain);
        clearTimeout(this.timerTask);
        this.timerMain = null;
        this.timerTask = null;
    }
};
