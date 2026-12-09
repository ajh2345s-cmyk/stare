const store = require('./gameStore');

const games = {
    UPDOWN: require('./games/updown'),
    FIFTY: require('./games/fifty'),
    BOND: require('./games/bond'),
    WOLF: require('./games/wolf'),
    MISSING: require('./games/missing'),
    MEMORY: require('./games/memory'),
    MATHSTAIRS: require('./games/math_stairs'),
    SUDOKU: require('./games/sudoku'),
    FRUIT_BELL: require('./games/fruit_bell'),
    PICTURE_MATCH: require('./games/picture_match'),
    ...require('./games/assembly_rounds')
};

const currentGame = () => games[store.gameMode.replace(/_READY$/, '')];

const logic = {
    resetGame(mode = 'LOBBY') {
        store.clearAllTimers();
        store.gameState = 'WAITING';
        store.gameMode = mode;
        const { isLocked, isStudentRankVisible } = store.data;
        store.data = { isLocked, isStudentRankVisible };
        for (const player of store.students()) {
            player.isAlive = false;
            player.hasPlayed = false;
        }
        store.io.emit('hardReset', { mode, players: store.players, settings: store.settings });
    },

    endGame(title, winners = [], message = '', extra = null) {
        store.clearAllTimers();
        store.gameState = 'WAITING';
        store.data.countdownEndsAt = null;
        const result = { title, winners, message: message || (winners.length ? '' : '기록 없음'), extra };
        store.data.lastResult = result;
        store.io.emit('gameResult', result);
    },

    startGame(socket) {
        const game = currentGame();
        if (!game || store.gameState !== 'WAITING') return;
        if (!store.students().some(player => player.connected !== false)) {
            socket.emit('adminWarning', '학생이 한 명 이상 입장해야 게임을 시작할 수 있습니다.');
            return;
        }

        store.matchId++;
        store.gameState = 'COUNTDOWN';
        store.data.lastResult = null;
        store.data.round = null;
        store.data.roundClosed = false;
        const serverNow = Date.now();
        const countdownEndsAt = serverNow + 3500;
        store.data.countdownEndsAt = countdownEndsAt;
        store.io.emit('startCountdown', { matchId: store.matchId, countdownEndsAt, serverNow });
        store.timerTask = setTimeout(() => {
            store.timerTask = null;
            for (const player of store.students()) player.hasPlayed = false;
            store.enrollConnectedStudents();
            if (!store.participants().length) {
                this.resetGame(store.gameMode);
                store.io.to(store.adminId).emit('adminWarning', '연결된 학생이 없어 시작을 취소했습니다.');
                return;
            }

            store.gameMode = store.gameMode.replace(/_READY$/, '');
            store.gameState = 'PLAYING';
            store.data.countdownEndsAt = null;
            store.io.emit('updateUserList', store.players);
            game.run(store, this);
        }, countdownEndsAt - serverNow);
    },

    forceEndGame() {
        if (store.gameState === 'COUNTDOWN') {
            this.endGame('게임 시작 취소', [], '선생님이 게임 시작을 취소했습니다.');
        } else if (store.gameState === 'PLAYING') {
            currentGame()?.endGame(store, this);
        }
    },

    forceRoundEnd() {
        if (store.gameState === 'PLAYING') currentGame()?.forceRoundEnd?.(store, this);
    },

    nextRound(socket) {
        const game = currentGame();
        if (store.gameState !== 'PLAYING' || !game?.nextRound) return;
        if (!store.data.roundClosed) {
            socket.emit('adminWarning', '아직 응답을 기다리고 있습니다. 학생 관리에서 상태를 확인하거나 라운드를 종료하세요.');
            return;
        }
        if (!store.students().some(player => player.connected !== false)) {
            socket.emit('adminWarning', '현재 연결된 학생이 없습니다.');
            return;
        }
        game.nextRound(store, this);
    },

    playerState(id) {
        const player = store.players[id];
        if (store.gameState !== 'PLAYING' || (!player.isAdmin && !player.isAlive)) return null;
        return currentGame()?.publicState(store, id) || null;
    },

    refreshGame() {
        if (store.gameState !== 'PLAYING') return;
        const game = currentGame();
        game?.checkFinish?.(store, this);
        game?.updateAdminStatus?.(store);
        game?.updateRanking?.(store);
    },

    handleUpdownInput(id, value) {
        games.UPDOWN.handleInput(store, this, id, value);
    }
};

module.exports = logic;
