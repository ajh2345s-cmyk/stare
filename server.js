const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const crypto = require('crypto');

const store = require('./gameStore');
const logic = require('./gameLogic');
const bond = require('./games/bond');
const fifty = require('./games/fifty');
const missing = require('./games/missing');
const memory = require('./games/memory');
const mathStairs = require('./games/math_stairs');
const sudoku = require('./games/sudoku');
const wolf = require('./games/wolf');
const fruitBell = require('./games/fruit_bell');
const pictureMatch = require('./games/picture_match');
const assemblyGames = require('./games/assembly_rounds');
const { MAX_CARD_ROUNDS, MAX_PICTURE_SECONDS } = require('./games/card_rounds');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    reconnection: true,
    pingInterval: 10000,
    pingTimeout: 20000,
    maxHttpBufferSize: 100000
});

store.io = io;
store.tokens = store.tokens || {}; 

const clampInt = (value, min, max, fallback) => {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const newToken = () => crypto.randomBytes(24).toString('hex');
const reconnectTimers = new Map();
const RECONNECT_GRACE_MS = 15000;
const playerDataKeys = [
    'updownScores', 'updownHistory', 'fiftyScores', 'fiftyFinishTimes', 'bondScores', 'bondStatus', 'wolfScores',
    'wolfStatus', 'wolfFound', 'missingScores', 'missingStatus', 'memoryScores', 'memoryStatus',
    'mathStairsScores', 'sudokuScores', 'sudokuBoards'
];

function clearReconnectTimer(id) {
    clearTimeout(reconnectTimers.get(id));
    reconnectTimers.delete(id);
}

function updatePlayers() {
    io.emit('updateUserList', store.players);
    logic.refreshGame();
}

function initializeSocket(socket) {
    const player = store.players[socket.id];
    socket.emit('initData', {
        myId: socket.id,
        isAdmin: player.isAdmin,
        gameMode: store.gameMode,
        gameState: store.gameState,
        matchId: store.matchId,
        serverNow: Date.now(),
        countdownEndsAt: store.data.countdownEndsAt,
        players: store.players,
        settings: store.settings,
        isStudentRankVisible: store.data.isStudentRankVisible,
        playerState: logic.playerState(socket.id),
        result: store.data.lastResult,
        isLocked: store.data.isLocked
    });
    updatePlayers();
}
function normalizeNickname(value) {
    const name = String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!name || Array.from(name).length > 6) return null;
    if (!/^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 ]+$/.test(name)) return null;
    return name;
}

// [핵심 추가] 3시간 무응답 시 자동 폭파 타이머
let inactivityTimer = null;
const THREE_HOURS = 3 * 60 * 60 * 1000; 

function resetInactivityTimer() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(() => {
        console.log("⏳ [자동 초기화] 3시간 동안 활동이 없어 방을 완전히 초기화합니다.");
        for (const id of reconnectTimers.keys()) clearReconnectTimer(id);
        
        // 1. 모든 플레이어 및 비밀 도장 파기
        store.players = {};
        store.tokens = {};
        store.adminId = null;
        
        // 2. 게임 상태 대기실로 리셋
        if (logic && logic.resetGame) logic.resetGame('LOBBY');
        
        // 3. 접속 중인 모든 기기 강제 로그아웃 (비밀 도장 삭제 후 로그인 창으로 튕겨냄)
        io.emit('kicked');
    }, THREE_HOURS);
}

// 서버 시작 시 타이머 최초 가동
resetInactivityTimer();

app.use(express.static(path.join(__dirname, 'public'))); 

io.on('connection', (socket) => {
    // 누군가 접속하면 타이머 연장
    resetInactivityTimer();

    // 클라이언트가 어떤 행동이든 서버로 보내면 타이머 연장
    socket.use((packet, next) => {
        resetInactivityTimer();
        next();
    });

    socket.on('joinGame', (data) => {
        try {
            // [1] 도장을 들고 온 경우
            if (data && data.token) {
                const oldId = store.tokens[data.token];
                const player = store.players[oldId];
                if (!player) {
                    socket.emit('requireLogin');
                    return;
                }

                clearReconnectTimer(oldId);
                if (oldId !== socket.id) {
                    delete store.players[oldId];
                    store.players[socket.id] = player;
                    for (const key of playerDataKeys) {
                        const values = store.data[key];
                        if (values && Object.hasOwn(values, oldId)) {
                            values[socket.id] = values[oldId];
                            delete values[oldId];
                        }
                    }
                    if (store.settings.fiftyTargetId === oldId) store.settings.fiftyTargetId = socket.id;
                }
                player.id = socket.id;
                player.connected = true;
                player.disconnectedAt = null;
                if (player.isAdmin) store.adminId = socket.id;
                if (store.gameMode === 'MATHSTAIRS' && store.gameState === 'PLAYING' && player.isAlive) {
                    mathStairs.handleReconnect(store, socket.id);
                }
                store.tokens[data.token] = socket.id;
                initializeSocket(socket);
                return;
            }

            // [2] 처음 코드를 치고 들어온 경우
            const { code } = data || {};
            const nickname = code === 'gmltn' ? '선생님' : normalizeNickname(data && data.nickname);
            if (code !== 'gmltn' && !nickname) { socket.emit('joinError', '이름은 한글·영문·숫자로 1~6자까지 입력하세요.'); return; }
            const isExist = Object.values(store.players).some(p => p && !p.isAdmin && p.name === nickname);
            if (isExist && code !== 'gmltn') { socket.emit('joinError', '이미 존재하는 이름입니다. 기존 기기라면 잠시 후 자동 재접속됩니다.'); return; }

            if (code === 'gmltn') {
                // 새로운 선생님 접속 시 기존 선생님 밀어내기 (분신술 방지)
                Object.keys(store.players).forEach(id => {
                    if (store.players[id].isAdmin) {
                        delete store.players[id];
                        for (let t in store.tokens) {
                            if (store.tokens[t] === id) delete store.tokens[t];
                        }
                    }
                });

                store.adminId = socket.id;
                store.players[socket.id] = { id: socket.id, name: nickname || '선생님', isAdmin: true, isBot: false, isAlive: true, connected: true, disconnectedAt: null };

                const token = newToken();
                store.tokens[token] = socket.id;
                socket.emit('tokenAssigned', token);

            } else {
                if (store.data.isLocked) { socket.emit('joinError', '입장 제한'); return; }
                store.players[socket.id] = {
                    id: socket.id, name: nickname, isAdmin: false, isAlive: false,
                    hasPlayed: false, connected: true, disconnectedAt: null
                };

                const token = newToken();
                store.tokens[token] = socket.id;
                socket.emit('tokenAssigned', token);
            }
            
            initializeSocket(socket);
        } catch (e) { console.error(e); }
    });

    socket.on('changeModeRequest', (mode) => { 
        try { 
            if (store.players[socket.id]?.isAdmin) {
                const allowedModes = ['LOBBY', 'UPDOWN_READY', 'FIFTY_READY', 'BOND_READY', 'WOLF_READY', 'MISSING_READY', 'MEMORY_READY', 'MATHSTAIRS_READY', 'SUDOKU_READY', 'FRUIT_BELL_READY', 'PICTURE_MATCH_READY', 'TILE_PUZZLE_READY', 'CUP_ORDER_READY'];
                if (!allowedModes.includes(mode)) return;
                const wasLocked = store.data.isLocked; 
                logic.resetGame(mode); 
                store.data.isLocked = wasLocked; 
                io.emit('lockStatus', store.data.isLocked);
            } 
        } catch (e) { console.error('[changeModeRequest]', e); } 
    });

    socket.on('explicitLogout', () => {
        try {
            const targetId = socket.id;
            if (store.players[targetId] && !store.players[targetId].isAdmin) {
                clearReconnectTimer(targetId);
                delete store.players[targetId];
                for (let token in store.tokens) {
                    if (store.tokens[token] === targetId) { delete store.tokens[token]; break; }
                }
                updatePlayers();
            }
        } catch(e) { console.error('[socket]', e); }
    });

    socket.on('startGameSignal', () => {
        try {
            if (!store.players[socket.id]?.isAdmin) return;
            if ((store.gameMode || '').includes('WOLF') && Number.parseInt(store.settings.wolfCount, 10) === 0) {
                socket.emit('adminWarning', '늑대가 0마리라 게임을 시작할 수 없습니다. 늑대 마리수를 1마리 이상으로 설정하세요.');
                return;
            }
            logic.startGame(socket);
        } catch(e) { console.error('[socket]', e); }
    });
    socket.on('adminForceEnd', () => { try { if (store.players[socket.id]?.isAdmin) logic.forceEndGame(); } catch(e) { console.error('[socket]', e); } });
    socket.on('adminForceRoundEnd', () => { try { if (store.players[socket.id]?.isAdmin) logic.forceRoundEnd(); } catch(e) { console.error('[adminForceRoundEnd]', e); } });

    socket.on('toggleLock', () => { 
        try { 
            if (store.players[socket.id]?.isAdmin) { 
                store.data.isLocked = !store.data.isLocked; 
                io.emit('lockStatus', store.data.isLocked); 
            } 
        } catch(e) { console.error('[socket]', e); } 
    });
    
    socket.on('kickUser', (targetId) => { 
        try { 
            if (store.players[socket.id]?.isAdmin && store.players[targetId]) { 
                io.to(targetId).emit('kicked'); 
                clearReconnectTimer(targetId);
                delete store.players[targetId]; 
                
                for (let token in store.tokens) {
                    if (store.tokens[token] === targetId) { delete store.tokens[token]; break; }
                }
                updatePlayers();
            } 
        } catch(e) { console.error('[socket]', e); } 
    });

    socket.on('toggleRankVisibility', () => {
        try {
            if (store.players[socket.id]?.isAdmin) {
                store.data.isStudentRankVisible = !store.data.isStudentRankVisible;
                io.emit('rankVisibilityUpdated', store.data.isStudentRankVisible);
            }
        } catch(e) { console.error('[socket]', e); }
    });

    const broadcastSettings = () => io.emit('settingsUpdated', store.settings);
    socket.on('setUpdownMax', (max) => { if (store.players[socket.id]?.isAdmin) { store.settings.updownMax = clampInt(max, 2, 10000, 100); broadcastSettings(); } });
    socket.on('setBondSettings', (data) => {
        if (!store.players[socket.id]?.isAdmin) return;
        const modes = ['MIX', 'SPLIT', 'GATHER'];
        const displays = ['NUM', 'DOT', 'MIX'];
        const allowedRanges = ['9', '10', '19_BASIC', '19_HARD'];
        const ranges = Array.isArray(data?.ranges) ? [...new Set(data.ranges.filter(v => allowedRanges.includes(v)))].slice(0, 4) : [];
        store.settings.bondMode = modes.includes(data?.mode) ? data.mode : 'MIX';
        store.settings.bondRanges = ranges.length ? ranges : ['9'];
        store.settings.bondDisplay = displays.includes(data?.display) ? data.display : 'NUM';
        broadcastSettings();
    });
    socket.on('setFiftySettings', (data) => {
        if (!store.players[socket.id]?.isAdmin) return;
        store.settings.fiftyMode = ['NORMAL', 'AVERAGE', 'BEAT'].includes(data?.mode) ? data.mode : 'NORMAL';
        const target = store.players[data?.targetId];
        store.settings.fiftyTargetId = target && !target.isAdmin ? data.targetId : null;
        broadcastSettings();
    });
    socket.on('setWolfSettings', (data) => {
        if (!store.players[socket.id]?.isAdmin) return;
        const rawSheep = Number.parseInt(data?.sheepCount, 10);
        const rawWolf = Number.parseInt(data?.wolfCount, 10);
        const sheepCount = Number.isFinite(rawSheep) ? Math.max(1, Math.min(60, rawSheep)) : 8;
        const wolfCount = Number.isFinite(rawWolf) ? Math.max(0, Math.min(10, rawWolf)) : 1;
        const speed = Math.max(1, Math.min(10, Number.parseInt(data?.speed, 10) || 5));
        const shuffles = Math.max(1, Math.min(50, Number.parseInt(data?.shuffles, 10) || 15));
        store.settings.wolfSheepCount = sheepCount;
        store.settings.wolfCount = wolfCount;
        store.settings.wolfSpeed = speed;
        store.settings.wolfShuffles = shuffles;
        broadcastSettings();
    });
    socket.on('setMissingSettings', (data) => {
        if (!store.players[socket.id]?.isAdmin) return;
        const categories = ['animal', 'food', 'object', 'vehicle', 'character', 'all'];
        store.settings.missingCategory = categories.includes(data?.category) ? data.category : 'animal';
        store.settings.missingSpeed = clampInt(data?.speed, 1, 30, 10);
        store.settings.missingCount = clampInt(data?.count, 2, 30, 5);
        store.settings.missingOptionCount = clampInt(data?.optionCount, 2, 12, 4);
        broadcastSettings();
    });
    socket.on('setMemorySettings', (data) => {
        if (store.players[socket.id]?.isAdmin) {
            const rawCount = Number.parseInt(data?.count, 10);
            store.settings.memoryCount = Number.isFinite(rawCount) ? Math.max(4, Math.min(12, rawCount)) : 4;
            broadcastSettings();
        }
    });
    socket.on('setMathStairsSettings', (data) => {
        if (store.players[socket.id]?.isAdmin) {
            store.settings.mathStairsMode = data?.mode === 'NORMAL' ? 'NORMAL' : 'MATH';
            broadcastSettings();
        }
    });
    socket.on('setSudokuSettings', (data) => {
        if (!store.players[socket.id]?.isAdmin) return;
        store.settings.sudokuType = ['2X2', '3X2', '3X3'].includes(data?.type) ? data.type : '2X2';
        store.settings.sudokuDifficulty = ['EASY', 'MEDIUM', 'HARD'].includes(data?.difficulty) ? data.difficulty : 'EASY';
        broadcastSettings();
    });
    for (const [event, setting, min, max] of [
        ['setFruitBellSeats', 'fruitBellSeats', 2, 4],
        ['setFruitBellRounds', 'fruitBellRounds', 1, MAX_CARD_ROUNDS],
        ['setPictureMatchRounds', 'pictureMatchRounds', 1, MAX_CARD_ROUNDS],
        ['setPictureMatchSeconds', 'pictureMatchSeconds', 1, MAX_PICTURE_SECONDS]
    ]) {
        socket.on(event, value => {
            if (!store.players[socket.id]?.isAdmin || store.gameState !== 'WAITING') return;
            store.settings[setting] = clampInt(value, min, max, store.settings[setting]);
            broadcastSettings();
        });
    }
    socket.on('setFruitBellCardSeconds', value => {
        if (!store.players[socket.id]?.isAdmin || store.gameState !== 'WAITING') return;
        const seconds = Number.parseFloat(value);
        if (Number.isFinite(seconds)) store.settings.fruitBellCardSeconds = Math.max(1, Math.min(10, Math.round(seconds * 10) / 10));
        broadcastSettings();
    });
    for (const [event, setting] of [
        ['setFruitBellAdvanceMode', 'fruitBellAdvanceMode'],
        ['setPictureMatchAdvanceMode', 'pictureMatchAdvanceMode']
    ]) {
        socket.on(event, value => {
            if (!store.players[socket.id]?.isAdmin || store.gameState !== 'WAITING') return;
            if (value !== 'AUTO' && value !== 'MANUAL') return;
            store.settings[setting] = value;
            broadcastSettings();
        });
    }

    socket.on('setAssemblySetting', data => {
        if (!store.players[socket.id]?.isAdmin || store.gameState !== 'WAITING' || !data) return;
        const { mode, field, value } = data;
        if ((mode !== 'TILE_PUZZLE' && mode !== 'CUP_ORDER') || store.gameMode.replace(/_READY$/, '') !== mode ||
            (typeof value !== 'string' && typeof value !== 'number')) return;
        const settings = store.settings.assembly[mode];
        if (field === 'rounds') settings.rounds = clampInt(value, 1, MAX_CARD_ROUNDS, settings.rounds);
        else if (field === 'seconds') settings.seconds = mode === 'TILE_PUZZLE' ?
            clampInt(value, 10, 180, settings.seconds) : clampInt(value, 5, 120, settings.seconds);
        else if (field === 'advanceMode' && ['AUTO', 'MANUAL'].includes(value)) settings.advanceMode = value;
        else if (field === 'pieceCount' && mode === 'TILE_PUZZLE') settings.pieceCount = clampInt(value, 3, 5, settings.pieceCount);
        else if (field === 'direction' && mode === 'CUP_ORDER' && ['MIX', 'ROW', 'STACK'].includes(value)) settings.direction = value;
        else return;
        broadcastSettings();
    });

    socket.on('adminNextRound', () => {
        try { if (store.players[socket.id]?.isAdmin) logic.nextRound(socket); }
        catch (error) { console.error('[adminNextRound]', error); }
    });

    function onPlay(event, handler, roundBased = false) {
        socket.on(event, (value, context) => {
            if (!store.canPlay(socket.id) || context?.matchId !== store.matchId) return;
            if (roundBased && !store.canAnswerRound(context.roundId)) return;
            try { handler(value); }
            catch (error) { console.error(`[${event}]`, error); }
        });
    }

    onPlay('updownSubmit', value => logic.handleUpdownInput(socket.id, value));
    onPlay('fiftyClick', value => fifty.handleInput(store, logic, socket.id, value));
    onPlay('bondSubmit', value => bond.handleInput(store, logic, socket.id, value), true);
    onPlay('wolfSubmit', value => wolf.handleInput(store, logic, socket.id, value), true);
    onPlay('missingSubmit', value => missing.handleInput(store, logic, socket.id, value), true);
    onPlay('memorySubmit', value => memory.handleInput(store, logic, socket.id, value), true);
    onPlay('sudokuProgress', board => sudoku.handleProgress(store, logic, socket.id, board));
    onPlay('sudokuSubmit', board => sudoku.handleProgress(store, logic, socket.id, board, true));
    onPlay('fruitBellRing', turn => fruitBell.handleInput(store, socket.id, turn), true);
    onPlay('pictureMatchSelect', pictureId => pictureMatch.handleInput(store, logic, socket.id, pictureId), true);
    onPlay('assemblySubmit', value => assemblyGames[store.gameMode]?.handleInput(store, logic, socket.id, value), true);
    onPlay('mathStairsProgress', value => mathStairs.handleProgress(store, socket.id, value));
    onPlay('mathStairsGameOver', value => mathStairs.handleGameOver(store, socket.id, value, logic));
    socket.on('mathStairsProfile', (data) => { try { mathStairs.handleProfile(store, socket.id, data); } catch(e) { console.error('[socket]', e); } });

    socket.on('disconnect', () => {
        try {
            const leaving = store.players[socket.id];
            if (!leaving) return;
            leaving.connected = false;
            leaving.disconnectedAt = Date.now();
            if (leaving.isAdmin) store.adminId = null;
            if (!leaving.isAdmin && leaving.isAlive && store.gameState === 'PLAYING') {
                if (store.gameMode === 'MATHSTAIRS') mathStairs.handleDisconnect(store, socket.id);
                const timer = setTimeout(() => {
                    reconnectTimers.delete(socket.id);
                    if (store.players[socket.id] !== leaving || leaving.connected || !leaving.isAlive) return;
                    leaving.isAlive = false;
                    updatePlayers();
                }, RECONNECT_GRACE_MS);
                reconnectTimers.set(socket.id, timer);
            }
            updatePlayers();
        } catch (e) { console.error('[disconnect]', e); }
    });

});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => { console.log(`✅ 수학 놀이 도구 서버 실행 중: ${PORT}`); });
