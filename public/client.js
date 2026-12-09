const socket = io(window.location.origin);
const $ = id => document.getElementById(id);

let myId, isAdmin = false, mode = 'LOBBY', players = {};
let gameState = 'WAITING';
let matchId = 0;
let sessionReady = false;
let clockOffsetMs = 0;
let round = null;
let mathStairsState = null;
let mathStairsPlayers = [];
const gameplayTimers = new Set();
const roundGames = ['BOND', 'WOLF', 'MISSING', 'MEMORY'];
const cardRoundGames = ['FRUIT_BELL', 'PICTURE_MATCH', 'TILE_PUZZLE', 'CUP_ORDER'];
const narrowScreen = window.matchMedia('(max-width: 600px)');

let updownBuffer = '';
let updownLock = true;
let updownMax = 100;
let fiftyTarget = 1;
let fiftyPenalty = false;
let fiftyHintTimer = null;
let fiftyClockTimer = null;
let bondBuffer = '';
let isBondFinished = true;

let wolfAnimals = [];
let wolfLock = true;
let missingLock = true;
let memoryLock = true;
let memoryPreviewTimer = null;
let sudokuBoard = []; let sudokuPuzzle = []; let sudokuConfig = null; let sudokuSelected = null; let sudokuFinished = false;

let studentDoneMap = {}; 
let isStudentRankVisible = true; 
const HEART_EMOJIS = ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '🩷', '🩵', '🩶'];

const gameTitleMap = {
    'LOBBY': '🏫 대기실', 'UPDOWN_READY': '↕️ 업다운 게임', 'UPDOWN': '↕️ 업다운 게임',
    'FIFTY_READY': '🔢 1 to 50', 'FIFTY': '🔢 1 to 50', 'BOND_READY': '🍒 가르기 모으기', 'BOND': '🍒 가르기 모으기',
    'WOLF_READY': '🐺 늑대를 찾아라', 'WOLF': '🐺 늑대를 찾아라', 'MISSING_READY': '🕵️ 깜빡 퀴즈', 'MISSING': '🕵️ 깜빡 퀴즈',
    'MEMORY_READY': '🧠 기억력 게임', 'MEMORY': '🧠 기억력 게임',
    'MATHSTAIRS_READY': '🪜 수학의 계단', 'MATHSTAIRS': '🪜 수학의 계단',
    'SUDOKU_READY': '🧩 스도쿠', 'SUDOKU': '🧩 스도쿠',
    'FRUIT_BELL_READY': '🔔 과일 다섯', 'FRUIT_BELL': '🔔 과일 다섯',
    'PICTURE_MATCH_READY': '🃏 같은 그림 찾기', 'PICTURE_MATCH': '🃏 같은 그림 찾기',
    'TILE_PUZZLE_READY': '🧩 조각 판 채우기', 'TILE_PUZZLE': '🧩 조각 판 채우기',
    'CUP_ORDER_READY': '🥤 그림 따라 컵 놓기', 'CUP_ORDER': '🥤 그림 따라 컵 놓기'
};

const currentMode = () => mode.replace(/_READY$/, '');
const gameElementName = game => game === 'MATHSTAIRS' ? 'math-stairs' : game.toLowerCase().replaceAll('_', '-');
const serverTime = () => Date.now() + clockOffsetMs;

function syncClock(data) {
    if (Number.isFinite(data.serverNow)) clockOffsetMs = data.serverNow - Date.now();
}

function afterDelay(callback, delay) {
    const timer = setTimeout(() => {
        gameplayTimers.delete(timer);
        callback();
    }, Math.max(0, delay));
    gameplayTimers.add(timer);
    return timer;
}

function cancelDelay(timer) {
    clearTimeout(timer);
    gameplayTimers.delete(timer);
}

function clearGameplayTimers() {
    for (const timer of gameplayTimers) clearTimeout(timer);
    gameplayTimers.clear();
    fiftyHintTimer = null;
    fiftyClockTimer = null;
    memoryPreviewTimer = null;
}

function canPlay() {
    return sessionReady && socket.connected && gameState === 'PLAYING' && !isAdmin && players[myId]?.isAlive;
}

function sendPlay(event, value) {
    if (!canPlay() || round?.closed) return false;
    socket.emit(event, value, { matchId, roundId: round?.roundId });
    return true;
}

socket.on('connect', () => {
    const savedToken = localStorage.getItem('mathGameToken');
    if (savedToken) {
        socket.emit('joinGame', { token: savedToken });
    }
});

socket.on('disconnect', () => {
    sessionReady = false;
    clearGameplayTimers();
    cardGames.setInputAvailability();
    assemblyGames.setInputAvailability();
    safeDisplay('countdown-modal', 'none');
    if (!myId) return;
    safeDisplay('connection-status', 'block');
    if (currentMode() === 'MATHSTAIRS') notifyMathStairsFrame('suspend');
});

socket.on('requireLogin', () => {
    localStorage.removeItem('mathGameToken');
    safeDisplay('connection-status', 'none');
    safeDisplay('login-screen', 'flex');
});

socket.on('tokenAssigned', (token) => {
    localStorage.setItem('mathGameToken', token);
});

function logout() {
    if(confirm("이름을 변경하고 다시 입장하시겠습니까? (현재 점수는 초기화됩니다)")) {
        socket.emit('explicitLogout'); 
        localStorage.removeItem('mathGameToken');
        setTimeout(() => { location.reload(); }, 100); 
    }
}

function safeDisplay(id, state) { const el = $(id); if (el) el.style.setProperty('display', state, 'important'); }
function safeText(id, text) { const el = $(id); if (el) el.innerText = text; }
function setRankCollapsed(collapsed) {
    $('live-rank').classList.toggle('collapsed', collapsed);
    $('rank-toggle-btn').textContent = collapsed ? '순위 보기' : '접기';
    $('rank-toggle-btn').setAttribute('aria-expanded', String(!collapsed));
}
function toggleRankUI() { setRankCollapsed(!$('live-rank').classList.contains('collapsed')); }
narrowScreen.addEventListener('change', event => { if (event.matches && !isAdmin) setRankCollapsed(true); });

function clearStatusBoard() {
    if(isAdmin) {
        safeText('stat-o', ''); safeText('stat-x', ''); safeText('stat-yet', '');
        studentDoneMap = {};
        updateUserListAdmin();
    }
}

function openSettings() { $('settings-modal').style.display = 'block'; }
function applyBondSettings() {
    const mode = $('modal-bond-mode').value; const display = $('modal-bond-display').value;
    const checkboxes = document.querySelectorAll('input[name="modal_bond_range"]:checked');
    let ranges = Array.from(checkboxes).map(cb => cb.value); if(ranges.length === 0) ranges = ['9'];
    socket.emit('setBondSettings', { mode, ranges, display });
    $('settings-modal').style.display = 'none'; alert("설정이 적용되었습니다.");
}
function updateFiftySettings() { socket.emit('setFiftySettings', { mode: $('fifty-mode-select').value, targetId: $('fifty-target-select').value }); }
function toggleFiftyTargetSelect() {
    const isBeat = $('fifty-mode-select').value === 'BEAT';
    $('fifty-target-label').style.display = isBeat ? 'block' : 'none';
    $('fifty-target-select').style.display = isBeat ? 'block' : 'none';
}
function updateWolfSettings() { socket.emit('setWolfSettings', { sheepCount: parseInt($('wolf-sheep-cnt').value), wolfCount: parseInt($('wolf-cnt').value), speed: parseInt($('wolf-speed').value), shuffles: parseInt($('wolf-shuffles').value) }); }
function updateMissingSettings() { socket.emit('setMissingSettings', { category: $('missing-cat').value, speed: parseInt($('missing-spd').value), count: parseInt($('missing-cnt').value), optionCount: parseInt($('missing-opt').value) }); }
function updateMemorySettings() { socket.emit('setMemorySettings', { count: parseInt($('memory-cnt').value) }); }
function updateMathStairsSettings() { socket.emit('setMathStairsSettings', { mode: $('math-stairs-mode-select').value }); }
function updateSudokuSettings() { socket.emit('setSudokuSettings', { type: $('sudoku-type-select').value, difficulty: $('sudoku-difficulty-select').value }); }

function confirmReset() { if (confirm("대기실로 돌아가시겠습니까?")) req('LOBBY'); }
function confirmForceRoundEnd() {
    const message = cardRoundGames.includes(currentMode()) ? '이 라운드를 종료하시겠습니까?' :
        '진행 중인 라운드를 강제로 종료하시겠습니까? (미응답자는 오답처리)';
    if (confirm(message)) socket.emit('adminForceRoundEnd');
}

function join() {
    const code = $('code-in').value; const nick = $('nick-in').value.trim();
    if (!socket.connected) { alert("서버 연결 중입니다. 새로고침 후 다시 시도해주세요."); return; }
    if (code === 'gmltn') socket.emit('joinGame', { nickname: '선생님', code: code });
    else { if (!nick) { alert("이름을 입력하세요"); return; } socket.emit('joinGame', { nickname: nick, code: code }); }
}

socket.on('joinError', msg => alert(msg));
socket.on('adminWarning', msg => alert(msg));

function updateMemoryReadyDisplay(settings) {
    if (!settings) return;
    let count = settings.memoryCount || 4;
    let emojis = HEART_EMOJIS.slice(0, count);
    safeText('memory-target-display', `외울 순서: ${emojis.join(' ➔ ')}`);
}

socket.on('initData', d => {
    if (!myId && !d.isAdmin && narrowScreen.matches) setRankCollapsed(true);
    myId = d.myId;
    isAdmin = d.isAdmin;
    mode = d.gameMode;
    players = d.players;
    gameState = d.gameState;
    matchId = d.matchId;
    sessionReady = true;
    isStudentRankVisible = d.isStudentRankVisible;
    syncClock(d);
    resetGameView();
    showLockStatus(d.isLocked);
    safeDisplay('login-screen', 'none');
    safeDisplay('connection-status', 'none');
    safeDisplay('admin-panel', isAdmin ? 'flex' : 'none');
    if (isAdmin) updateUserListAdmin();
    applySettings(d.settings, true);
    updateUI();

    if (d.gameState === 'COUNTDOWN') renderCountdown(d.countdownEndsAt);
    if (d.playerState) {
        const restore = {
            UPDOWN: startUpdown, FIFTY: startFifty, BOND: startBond, WOLF: startWolf,
            MISSING: startMissing, MEMORY: startMemory, MATHSTAIRS: startMathStairs, SUDOKU: startSudoku,
            FRUIT_BELL: cardGames.startFruitBell, PICTURE_MATCH: cardGames.startPictureMatch,
            TILE_PUZZLE: assemblyGames.start, CUP_ORDER: assemblyGames.start
        }[currentMode()];
        restore(d.playerState);
    }
    if (d.result) showResult(d.result);
});

function applySettings(settings, syncControls = false) {
    updateMemoryReadyDisplay(settings);
    cardGames.configure(settings);
    assemblyGames.configure(settings.assembly);
    if (gameState !== 'PLAYING' && currentMode() === 'UPDOWN') showUpdownRange(settings.updownMax);
    if (!isAdmin || !syncControls) return;
    const inputs = {
        updownMax: 'updown-max-input', bondMode: 'modal-bond-mode', bondDisplay: 'modal-bond-display',
        fiftyMode: 'fifty-mode-select', fiftyTargetId: 'fifty-target-select', wolfSpeed: 'wolf-speed',
        wolfShuffles: 'wolf-shuffles', wolfSheepCount: 'wolf-sheep-cnt', wolfCount: 'wolf-cnt',
        missingCategory: 'missing-cat', missingSpeed: 'missing-spd', missingCount: 'missing-cnt',
        missingOptionCount: 'missing-opt', memoryCount: 'memory-cnt', mathStairsMode: 'math-stairs-mode-select',
        sudokuType: 'sudoku-type-select', sudokuDifficulty: 'sudoku-difficulty-select'
    };
    for (const [key, id] of Object.entries(inputs)) $(id).value = settings[key] ?? '';
    document.querySelectorAll('input[name="modal_bond_range"]').forEach(input => {
        input.checked = settings.bondRanges.includes(input.value);
    });
    toggleFiftyTargetSelect();
}

socket.on('settingsUpdated', applySettings);

socket.on('rankVisibilityUpdated', isVisible => {
    isStudentRankVisible = isVisible;
    updateUI();
});

function renderLobbyGrid() {
    const grid = $('lobby-grid'); if (!grid) return; grid.innerHTML = ''; 
    Object.values(players).forEach(p => {
        if(p.isBot) return; 
        const card = document.createElement('div'); card.className = 'lobby-card';
        if (p.isAdmin) card.classList.add('admin'); if (p.id === myId) card.classList.add('me');
        card.innerText = (p.isAdmin ? '👑 ' : '') + p.name; grid.appendChild(card);
    });
}

function updateUI() {
    const game = currentMode();
    const playing = gameState === 'PLAYING';
    const waitingForTurn = playing && !isAdmin && !players[myId]?.isAlive;
    const hasRounds = roundGames.includes(game);
    const manualCardRounds = cardRoundGames.includes(game) && round?.advanceMode === 'MANUAL';
    document.body.classList.toggle('student-view', !!myId && !isAdmin);
    document.body.classList.toggle('assembly-view', game === 'TILE_PUZZLE' || game === 'CUP_ORDER');
    let stuCount = Object.values(players).filter(p => !p.isAdmin).length;
    let onlineCount = Object.values(players).filter(p => !p.isAdmin && p.connected !== false).length;
    safeText('game-title-badge', (gameTitleMap[mode] || "수학 놀이 도구") + ` (${stuCount}명)`);
    
    const adminLabel = $('admin-label-users');
    if (adminLabel) adminLabel.innerHTML = `학생 관리 <span style="color:#f1c40f;font-size:10px;">(접속 ${onlineCount}/${stuCount}명)</span> <span class="toggle-btn">[접기]</span>`;

    ['lobby-view', 'updown-game-area', 'fifty-game-area', 'bond-game-area', 'wolf-game-area', 'missing-game-area', 'memory-game-area', 'math-stairs-game-area', 'sudoku-game-area', 'fruit-bell-game-area', 'picture-match-game-area', 'tile-puzzle-game-area', 'cup-order-game-area', 'live-rank', 'status-panel'].forEach(id => safeDisplay(id, 'none'));

    safeDisplay('game-waiting', waitingForTurn ? 'grid' : 'none');
    if (waitingForTurn) safeText('game-waiting', hasRounds || cardRoundGames.includes(game) ? '다음 문제부터 참여할 수 있어요.' : '다음 판부터 참여할 수 있어요.');
    if (mode !== 'LOBBY' && (isAdmin || isStudentRankVisible)) safeDisplay('live-rank', 'block');

    if (isAdmin) {
        const modeBtns = document.querySelectorAll('.mode-select-btn');
        ['admin-start-btn', 'admin-next-btn', 'admin-stop-btn', 'admin-force-end-btn', 'admin-force-round-end-btn', 'setting-row-updown', 'admin-updown-answer-box', 'setting-row-fifty', 'setting-row-bond', 'setting-row-wolf', 'setting-row-missing', 'setting-row-memory', 'setting-row-math-stairs', 'setting-row-sudoku', 'setting-row-fruit-bell', 'setting-row-picture-match', 'setting-row-tile-puzzle', 'setting-row-cup-order', 'logout-btn'].forEach(id => safeDisplay(id, 'none'));
        if(modeBtns) modeBtns.forEach(b => b.style.display = 'none');

        const visBtn = $('toggle-rank-vis-btn');
        if (visBtn) {
            visBtn.innerText = isStudentRankVisible ? '👁️ 학생 랭킹 보이는 중' : '🙈 학생 랭킹 안 보이는 중';
            visBtn.style.background = isStudentRankVisible ? '#8e44ad' : '#27ae60';
        }

        if (hasRounds) safeDisplay('status-panel', 'block');

        if (mode === 'LOBBY') { if(modeBtns) modeBtns.forEach(b => b.style.display = 'block'); }
        else {
            safeDisplay('admin-stop-btn', 'block');
            safeDisplay('setting-row-' + gameElementName(game), 'block');
            if (cardRoundGames.includes(game)) {
                $('setting-row-' + gameElementName(game)).querySelectorAll('input, select').forEach(input => {
                    input.disabled = gameState !== 'WAITING';
                });
            }
            if (game === 'UPDOWN') safeDisplay('admin-updown-answer-box', 'block');
            if (gameState === 'WAITING') safeDisplay('admin-start-btn', 'block');
            else safeDisplay('admin-force-end-btn', 'block');
            if (playing && (hasRounds || manualCardRounds)) {
                safeDisplay('admin-next-btn', 'block');
                $('admin-next-btn').disabled = !round?.closed;
                safeText('admin-next-btn', manualCardRounds ?
                    (round.roundNumber === round.totalRounds ? '결과 보기' : '다음 라운드') : '▶ 다음 문제/라운드');
            }
            if (playing && (hasRounds || cardRoundGames.includes(game))) {
                safeDisplay('admin-force-round-end-btn', 'block');
                $('admin-force-round-end-btn').disabled = !round || round.closed;
            }
        }
    }

    if (mode === 'LOBBY') { 
        safeDisplay('lobby-view', 'flex'); 
        renderLobbyGrid(); 
        if (!isAdmin) safeDisplay('logout-btn', 'block'); 
    } 
    else {
        safeDisplay('logout-btn', 'none');
        if (waitingForTurn) return;
        safeDisplay(gameElementName(game) + '-game-area', 'flex');
        if (game === 'FIFTY' && gameState !== 'PLAYING' && !$('fifty-grid').hasChildNodes()) {
            $('fifty-grid').innerHTML = Array(16).fill('<div class="fifty-cell placeholder"></div>').join('');
        }
    }
}

socket.on('updateUserList', p => { players = p || {}; if (mode === 'LOBBY') renderLobbyGrid(); if (isAdmin) updateUserListAdmin(); updateUI(); });

function updateUserListAdmin() {
    const list = $('admin-user-list'); const ts = $('fifty-target-select'); let curr = ts ? ts.value : "";
    if (list) list.replaceChildren();
    if (ts) { ts.replaceChildren(); const base = document.createElement('option'); base.value = ''; base.textContent = '-- 타겟 선택 --'; ts.appendChild(base); }
    Object.values(players).forEach(p => {
        if (p.isAdmin) return;
        let statusIcon = '';
        if (gameState === 'PLAYING' && roundGames.includes(currentMode())) statusIcon = studentDoneMap[p.name] || (p.isAlive ? '⏳' : '다음 문제 대기');
        if (list) {
            const row = document.createElement('div'); row.className = 'kick-row';
            const label = document.createElement('span');
            label.textContent = `${p.connected === false ? '🔴' : '🟢'} ${p.name}${p.connected === false ? ' (연결 끊김)' : ''}${statusIcon ? ` ${statusIcon}` : ''}`;
            const button = document.createElement('button'); button.className = 'x-btn'; button.textContent = '✕';
            button.addEventListener('click', () => kickUser(p.id)); row.append(label, button); list.appendChild(row);
        }
        if (ts && p.connected !== false) { const option = document.createElement('option'); option.value = p.id; option.textContent = p.name; ts.appendChild(option); }
    });
    if (ts && curr) ts.value = curr;
}

function req(m) { socket.emit('changeModeRequest', m); }
function kickUser(id) { if (confirm('내보내시겠습니까?')) socket.emit('kickUser', id); }
function toggleLock() { socket.emit('toggleLock'); }

function showLockStatus(l) {
    const b = $('lock-btn'); 
    if (b) { 
        b.innerText = l ? '🔒 입장 제한됨' : '🔓 입장 허용 중'; 
        b.style.background = l ? '#ff7675' : '#636e72'; 
    } 
}

socket.on('lockStatus', showLockStatus);

socket.on('kicked', () => { 
    localStorage.removeItem('mathGameToken');
    alert('선생님에 의해 퇴장되었습니다.'); 
    location.reload(); 
});

function resetGameView() {
    clearGameplayTimers();
    round = null;
    cardGames.reset();
    assemblyGames.reset();
    clearStatusBoard();
    mathStairsState = null;
    mathStairsPlayers = [];
    notifyMathStairsFrame('reset');
    safeDisplay('countdown-modal', 'none');
    safeDisplay('modal-layer', 'none');
    for (const id of ['updown-history', 'fifty-grid', 'wolf-stage', 'missing-options', 'sudoku-grid', 'sudoku-keypad', 'rank-content']) {
        $(id).replaceChildren();
    }
    updownBuffer = '';
    updownLock = true;
    safeText('updown-display', '0');
    safeText('updown-feedback', '시작 대기');
    safeText('admin-updown-answer-text', '???');
    fiftyPenalty = false;
    $('fifty-grid').classList.remove('blind');
    safeText('fifty-target', '1');
    safeText('fifty-timer-display', '⏱️ 0.00초');
    bondBuffer = '';
    isBondFinished = true;
    safeText('bond-display', '');
    safeText('bond-msg', '');
    safeText('bond-solution', '');
    safeDisplay('bond-solution', 'none');
    for (const id of ['bond-top', 'bond-left', 'bond-right']) {
        $(id).replaceChildren();
        $(id).classList.remove('question', 'revealed');
        $(id).removeAttribute('aria-label');
    }
    wolfAnimals = [];
    wolfLock = true;
    safeText('wolf-msg', '선생님이 시작하면 늑대를 찾아보세요!');
    missingLock = true;
    safeDisplay('missing-quiz-view', 'none');
    safeDisplay('missing-stage-view', 'flex');
    safeText('missing-msg', '선생님이 시작하면 그림을 잘 보세요!');
    safeText('missing-emoji-display', '');
    memoryLock = true;
    safeText('memory-msg', '선생님이 게임을 시작할 때까지 기다리세요!');
    safeDisplay('memory-timer-display', 'none');
    safeDisplay('memory-replay-btn', 'none');
    document.querySelectorAll('.mem-box').forEach(box => box.classList.remove('show-heart', 'active', 'incorrect', 'preview-white'));
    sudokuBoard = []; sudokuPuzzle = []; sudokuConfig = null; sudokuSelected = null; sudokuFinished = false;
    safeText('sudoku-feedback', ''); safeText('sudoku-info', '선생님이 게임을 시작할 때까지 기다리세요!');
}

socket.on('hardReset', d => {
    mode = d.mode;
    players = d.players;
    gameState = 'WAITING';
    resetGameView();
    applySettings(d.settings, true);
    updateUI();
});

function renderCountdown(endsAt) {
    const remaining = endsAt - serverTime();
    if (remaining <= 0) {
        safeDisplay('countdown-modal', 'none');
        return;
    }
    const count = Math.ceil((remaining - 500) / 1000);
    safeText('countdown-modal', count > 0 ? count : '시작!');
    safeDisplay('countdown-modal', 'flex');
    afterDelay(() => renderCountdown(endsAt), Math.min(100, remaining));
}

socket.on('startCountdown', d => {
    gameState = 'COUNTDOWN';
    matchId = d.matchId;
    syncClock(d);
    resetGameView();
    updateUI();
    renderCountdown(d.countdownEndsAt);
});

function beginGameView(game, data, roundBased = false) {
    clearGameplayTimers();
    safeDisplay('countdown-modal', 'none');
    mode = game;
    gameState = 'PLAYING';
    syncClock(data);
    round = roundBased ? { ...data } : null;
    if (roundBased) clearStatusBoard();
    updateUI();
    return isAdmin || canPlay();
}

function finishRoundView(data) {
    if (!round || data.roundId !== round.roundId || gameState !== 'PLAYING') return false;
    clearGameplayTimers();
    round.closed = true;
    updateUI();
    return true;
}

function toggleAdmin(id, btn) {
    const el = $(id); const span = btn.querySelector('.toggle-btn');
    if (el.style.display === 'none') { el.style.display = 'block'; span.innerText = '[접기]'; } 
    else { el.style.display = 'none'; span.innerText = '[펼치기]'; }
}

socket.on('gameResult', showResult);

function showResult(result) {
    clearGameplayTimers();
    gameState = 'WAITING';
    cardGames.finish();
    assemblyGames.finish();
    round = null;
    mathStairsState = null;
    notifyMathStairsFrame('reset');
    safeDisplay('countdown-modal', 'none');
    safeDisplay('memory-replay-btn', 'none');
    $('fifty-grid').classList.remove('blind');
    stopMemoryPreview();
    updateUI();

    const modal = $('modal-layer');
    const title = document.createElement('h2');
    title.textContent = result.title;
    modal.replaceChildren(title);
    if (result.winners.length) {
        const winners = document.createElement('div');
        winners.textContent = '명예의 전당: ' + result.winners.join(', ');
        modal.appendChild(winners);
    }
    if (result.message) {
        const message = document.createElement('div');
        message.className = 'result-message';
        message.innerHTML = result.message;
        modal.appendChild(message);
    }
    const close = document.createElement('button');
    close.className = 'close-result-btn';
    close.textContent = '닫기';
    close.onclick = () => safeDisplay('modal-layer', 'none');
    modal.appendChild(close);
    safeDisplay('modal-layer', 'block');
}

function showQRCode() { 
    const c = $('qr-code-display'); 
    if(c) { 
        c.innerHTML = ''; 
        new QRCode(c, { text: window.location.href, width: 200, height: 200 }); 
        $('qr-modal').style.display = 'block'; 
        c.classList.remove('qr-fullscreen');
    } 
}
function toggleQRFullscreen() {
    const c = $('qr-code-display');
    if(c) c.classList.toggle('qr-fullscreen');
}
function closeQR() {
    $('qr-modal').style.display = 'none';
    const c = $('qr-code-display');
    if(c) c.classList.remove('qr-fullscreen');
}


function notifyMathStairsFrame(type) {
    const frame = $('math-stairs-frame');
    if (!frame?.contentWindow) return;
    frame.contentWindow.postMessage({
        source: 'math-stairs', type, isAdmin, selfId: myId,
        game: mathStairsState, players: mathStairsPlayers
    }, window.location.origin);
}

function startMathStairs(data) {
    if (!beginGameView('MATHSTAIRS', data)) return;
    mathStairsState = data;
    notifyMathStairsFrame('start');
}

window.addEventListener('message', event => {
    const frame = $('math-stairs-frame');
    if (event.origin !== window.location.origin || event.source !== frame?.contentWindow) return;
    const data = event.data;
    if (data?.source !== 'math-stairs') return;
    if (data.type === 'ready') {
        notifyMathStairsFrame(mathStairsState ? 'start' : 'reset');
    } else if (currentMode() === 'MATHSTAIRS') {
        if (data.type === 'progress') sendPlay('mathStairsProgress', data);
        if (data.type === 'gameOver') sendPlay('mathStairsGameOver', data);
        if (data.type === 'profile' && sessionReady && socket.connected && !isAdmin) {
            socket.emit('mathStairsProfile', data);
        }
    }
});

socket.on('mathStairsStart', startMathStairs);
socket.on('mathStairsPlayersUpdate', list => {
    mathStairsPlayers = Array.isArray(list) ? list : [];
    notifyMathStairsFrame('players');
});

socket.on('liveRankUpdate', payload => {
    const c = $('rank-content'); if (!c) return;
    c.replaceChildren();
    const rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
    if (!rows.length) { const empty = document.createElement('div'); empty.className = 'rank-empty'; empty.textContent = '대기 중...'; c.appendChild(empty); return; }
    const rankCounts = rows.reduce((map, item) => map.set(item.rank, (map.get(item.rank) || 0) + 1), new Map());
    rows.forEach(item => {
        const row = document.createElement('div'); row.className = 'rank-row';
        const rank = document.createElement('span'); rank.className = 'rank-position'; rank.textContent = `${rankCounts.get(item.rank) > 1 ? '공동 ' : ''}${item.rank}위`;
        const name = document.createElement('span'); name.className = 'rank-name'; name.textContent = String(item.name || '');
        if (item.status) { const status = document.createElement('small'); status.className = 'rank-status'; status.textContent = ` ${item.status}`; name.appendChild(status); }
        const value = document.createElement('span'); value.className = `rank-value ${item.tone === 'success' ? 'success' : 'progress'}`; value.textContent = String(item.value || '');
        row.append(rank, name, value); c.appendChild(row);
    });
});

socket.on('statusBoardUpdate', list => {
    if (!isAdmin) return;
    safeText('stat-o', list.correct.join(', ')); 
    safeText('stat-x', list.wrong.join(', ')); 
    safeText('stat-yet', list.yet.join(', '));
    
    studentDoneMap = {};
    const extractName = (str) => str.split('(')[0].trim();
    list.correct.forEach(n => studentDoneMap[extractName(n)] = "✅");
    list.wrong.forEach(n => studentDoneMap[extractName(n)] = "✅");
    list.yet.forEach(n => studentDoneMap[extractName(n)] = "⏳");
    updateUserListAdmin();

    if (list.message) {
        if (mode.includes('BOND')) safeText('bond-msg', list.message);
        if (mode.includes('WOLF')) safeText('wolf-msg', list.message);
        if (mode.includes('MISSING')) safeText('missing-msg', list.message);
        if (mode.includes('MEMORY')) safeText('memory-msg', list.message);
    }
});

const updownFeedback = {
    UP: { text: '🔺 업', className: 'ud-up' },
    DOWN: { text: '🔻 다운', className: 'ud-down' },
    CORRECT: { text: '🎉 정답', className: 'ud-correct' }
};

function showUpdownRange(max) {
    updownMax = max;
    safeText('updown-range', `1~${max} 사이의 수를 맞혀 보세요.`);
}

function showUpdownGuess(entry) {
    const feedback = updownFeedback[entry.result];
    const label = document.createElement('span');
    label.className = feedback.className;
    label.textContent = feedback.text;
    $('updown-feedback').replaceChildren(label);
    const row = document.createElement('div');
    row.className = 'ud-hist-item';
    const guess = document.createElement('span');
    guess.textContent = entry.guess;
    row.append(guess, label.cloneNode(true));
    $('updown-history').prepend(row);
}

function startUpdown(data) {
    if (!beginGameView('UPDOWN', data)) return;
    updownBuffer = '';
    updownLock = !!data.finished;
    showUpdownRange(data.max);
    safeText('updown-display', '?');
    safeText('updown-feedback', '시작!');
    $('updown-history').replaceChildren();
    for (const guess of data.history || []) showUpdownGuess(guess);
    if (isAdmin && data.answer !== null && data.answer !== undefined) safeText('admin-updown-answer-text', data.answer);
}

function showUpdownInvalid(max) {
    updownBuffer = '';
    updownLock = false;
    safeText('updown-display', '0');
    safeText('updown-feedback', `1~${max} 사이의 숫자를 입력하세요.`);
}

socket.on('updownStart', startUpdown);
socket.on('updownResult', entry => {
    showUpdownGuess(entry);
    updownBuffer = '';
    updownLock = entry.result === 'CORRECT';
    safeText('updown-display', '0');
});
socket.on('updownInvalid', showUpdownInvalid);
socket.on('updownAnswer', answer => safeText('admin-updown-answer-text', answer));

function toggleAdminAnswer() {
    const answer = $('admin-updown-answer-text');
    answer.style.display = answer.style.display === 'none' ? 'block' : 'none';
}

function udIn(number) {
    if (!canPlay() || updownLock || updownBuffer.length >= 5) return;
    updownBuffer += number;
    safeText('updown-display', Number(updownBuffer));
}

function udDel() {
    if (!canPlay() || updownLock) return;
    updownBuffer = updownBuffer.slice(0, -1);
    safeText('updown-display', updownBuffer || '0');
}

function udSubmit() {
    if (!canPlay() || updownLock || !updownBuffer) return;
    const guess = Number(updownBuffer);
    if (guess < 1 || guess > updownMax) showUpdownInvalid(updownMax);
    else if (sendPlay('updownSubmit', guess)) updownLock = true;
}

function startFiftyHintTimer() {
    cancelDelay(fiftyHintTimer);
    document.querySelectorAll('.fifty-cell.hint-blink').forEach(cell => cell.classList.remove('hint-blink'));
    if (!canPlay() || fiftyTarget > 50) return;
    fiftyHintTimer = afterDelay(() => {
        const hint = [...document.querySelectorAll('.fifty-cell')].find(cell => Number(cell.textContent) === fiftyTarget);
        hint?.classList.add('hint-blink');
    }, 3000);
}

function renderFiftyClock(startTime) {
    const elapsed = Math.max(0, serverTime() - startTime) / 1000;
    safeText('fifty-timer-display', `⏱️ ${elapsed.toFixed(2)}초`);
    fiftyClockTimer = afterDelay(() => renderFiftyClock(startTime), 50);
}

function finishFifty(time) {
    cancelDelay(fiftyHintTimer);
    cancelDelay(fiftyClockTimer);
    safeText('fifty-target', `기록: ${time}초`);
    safeText('fifty-timer-display', `⏱️ ${time}초 (완료)`);
}

function setFiftyCell(cell, value) {
    cell.textContent = value <= 50 ? value : '';
    cell.classList.toggle('empty', value > 50);
    cell.disabled = value > 50 || isAdmin;
}

function startFifty(data) {
    if (!beginGameView('FIFTY', data)) return;
    fiftyTarget = data.target;
    fiftyPenalty = false;
    const grid = $('fifty-grid');
    grid.replaceChildren();
    grid.classList.remove('blind');
    const count = data.seed.length;
    const color = `hsl(${Math.floor(Math.random() * 360)}, 60%, 50%)`;
    safeText('fifty-target', fiftyTarget);

    for (const initial of data.seed) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'fifty-cell';
        cell.style.background = color;
        const played = Math.max(0, Math.ceil((fiftyTarget - initial) / count));
        setFiftyCell(cell, initial + played * count);
        cell.addEventListener('click', () => {
            if (!canPlay() || fiftyPenalty || fiftyTarget > 50) return;
            const number = Number(cell.textContent);
            if (number === fiftyTarget) {
                if (!sendPlay('fiftyClick', number)) return;
                fiftyTarget++;
                safeText('fifty-target', fiftyTarget <= 50 ? fiftyTarget : '완주!');
                setFiftyCell(cell, number + count);
                startFiftyHintTimer();
            } else {
                fiftyPenalty = true;
                grid.classList.add('blind');
                afterDelay(() => {
                    grid.classList.remove('blind');
                    fiftyPenalty = false;
                }, 500);
            }
        });
        grid.appendChild(cell);
    }
    if (data.finishTime !== null) finishFifty(data.finishTime);
    else {
        renderFiftyClock(data.startTime);
        startFiftyHintTimer();
    }
}

socket.on('fiftyStart', startFifty);
socket.on('fiftyFinish', finishFifty);

function renderBondProblem(problem) {
    const values = { top: problem.whole, left: problem.part1, right: problem.part2 };
    for (const [position, value] of Object.entries(values)) {
        const cell = $('bond-' + position);
        const target = position === problem.targetPos;
        cell.replaceChildren();
        cell.classList.toggle('question', target && !problem.closed);
        cell.classList.toggle('revealed', target && problem.closed);
        cell.removeAttribute('aria-label');
        if (value === null) cell.textContent = '?';
        else if (problem.displayType === 'DOT') {
            const dots = document.createElement('div');
            dots.className = 'dots-container';
            for (let index = 0; index < value; index++) {
                const dot = document.createElement('span');
                dot.className = 'dot';
                dots.appendChild(dot);
            }
            cell.setAttribute('aria-label', `${value}개`);
            cell.appendChild(dots);
        } else cell.textContent = value;
    }
}

function showBondStatus(status) {
    if (isAdmin) safeText('bond-msg', round.closed ? '라운드 종료! 다음 문제를 시작할 수 있어요.' : '학생들의 답을 기다리는 중이에요.');
    else if (status === 'correct') safeText('bond-msg', '⭕ 정답!');
    else if (status === 'wrong') safeText('bond-msg', round.closed ? '❌ 오답. 아래 풀이를 확인해 보세요.' : '❌ 오답! 풀이가 공개될 때까지 기다리세요.');
    else safeText('bond-msg', round.closed ? '풀이를 확인해 보세요.' : '빈칸에 들어갈 수를 찾아보세요.');
}

function showBondSolution(problem) {
    renderBondProblem(problem);
    const solution = `${problem.whole} = ${problem.part1} + ${problem.part2}`;
    safeText('bond-solution', problem.displayType === 'DOT' ? `바둑돌을 세어 보세요. ${solution}` : solution);
    safeDisplay('bond-solution', 'block');
}

function startBond(data) {
    if (!beginGameView('BOND', data, true)) return;
    bondBuffer = '';
    isBondFinished = !!data.status || data.closed;
    safeText('bond-display', '');
    safeDisplay('bond-solution', 'none');
    renderBondProblem(data);
    showBondStatus(data.status);
    if (data.closed) showBondSolution(data);
}

function bondIn(number) {
    if (!canPlay() || !round || isBondFinished || bondBuffer.length >= 2) return;
    bondBuffer += number;
    safeText('bond-display', bondBuffer);
}

function bondDel() {
    if (!canPlay() || isBondFinished) return;
    bondBuffer = bondBuffer.slice(0, -1);
    safeText('bond-display', bondBuffer);
}

function bondSubmit() {
    if (!isBondFinished && bondBuffer && sendPlay('bondSubmit', Number(bondBuffer))) isBondFinished = true;
}

socket.on('bondNext', startBond);
socket.on('bondFeedback', data => {
    if (round?.roundId !== data.roundId) return;
    round.status = data.status;
    bondBuffer = '';
    isBondFinished = true;
    safeText('bond-display', '');
    showBondStatus(data.status);
});
socket.on('bondRoundComplete', data => {
    if (!finishRoundView(data)) return;
    isBondFinished = true;
    showBondStatus(round.status);
    showBondSolution(data);
});

let wolfStepsApplied = 0;

function placeWolfAnimal(animal, duration = 0) {
    const { gridCols, gridRows } = round;
    animal.element.style.transitionDuration = `${duration}ms`;
    animal.element.style.left = `${((animal.position % gridCols + 0.5) / gridCols) * 100}%`;
    animal.element.style.top = `${((Math.floor(animal.position / gridCols) + 0.5) / gridRows) * 100}%`;
}

function applyWolfSteps(count, duration = 0) {
    while (wolfStepsApplied < count) {
        const mapping = round.shuffleSteps[wolfStepsApplied++];
        for (const animal of wolfAnimals) {
            animal.position = mapping[animal.position];
            placeWolfAnimal(animal, wolfStepsApplied === count ? duration : 0);
        }
    }
}

function showWolves(reveal) {
    const found = round.found || [];
    for (const animal of wolfAnimals) {
        const alreadyFound = found.includes(animal.position);
        animal.element.textContent = animal.isWolf && (reveal || alreadyFound) ? '🐺' : '🐑';
        animal.element.disabled = wolfLock || isAdmin || alreadyFound;
    }
}

function renderWolfStage() {
    const elapsed = serverTime() - round.startedAt;
    const count = round.shuffleSteps.length;
    if (round.closed || round.status) {
        applyWolfSteps(count);
        wolfLock = true;
        showWolves(true);
        if (isAdmin) safeText('wolf-msg', '라운드 종료! 다음 라운드를 시작할 수 있어요.');
        else if (round.status === 'correct') safeText('wolf-msg', `⭕ 정답입니다! 늑대 ${round.wolfCount}마리를 모두 찾았어요!`);
        else if (round.status === 'wrong') safeText('wolf-msg', '❌ 늑대는 여기 있었어요!');
        else safeText('wolf-msg', '라운드가 종료되었어요.');
        return;
    }
    if (elapsed < round.rememberMs) {
        showWolves(true);
        safeText('wolf-msg', `[ROUND ${round.round}] 늑대 ${round.wolfCount}마리를 기억하세요!`);
        afterDelay(renderWolfStage, round.rememberMs - elapsed);
    } else if (elapsed < round.shuffleDelayMs) {
        showWolves(false);
        safeText('wolf-msg', '늑대가 양으로 변했습니다! 곧 섞입니다.');
        afterDelay(renderWolfStage, round.shuffleDelayMs - elapsed);
    } else if (serverTime() < round.readyAt) {
        showWolves(false);
        safeText('wolf-msg', '모두 동시에 이동합니다...');
        const step = Math.floor((elapsed - round.shuffleDelayMs) / round.shuffleStepMs);
        const remaining = round.shuffleDelayMs + (step + 1) * round.shuffleStepMs - elapsed;
        applyWolfSteps(step);
        applyWolfSteps(step + 1, remaining * 0.96);
        afterDelay(renderWolfStage, remaining);
    } else {
        applyWolfSteps(count);
        wolfLock = false;
        showWolves(false);
        safeText('wolf-msg', round.found.length ? `⭕ 늑대 발견! ${round.found.length}/${round.wolfCount}마리` : '늑대는 어디 있을까요? 클릭하세요!');
    }
}

function startWolf(data) {
    if (!beginGameView('WOLF', data, true)) return;
    const stage = $('wolf-stage');
    stage.replaceChildren();
    const size = Math.max(28, Math.min(82, Math.min(stage.clientWidth / data.gridCols, stage.clientHeight / data.gridRows) * 0.62));
    wolfLock = true;
    wolfStepsApplied = 0;
    wolfAnimals = [];
    for (let index = 0; index < data.animalCount; index++) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'animal';
        element.id = 'animal' + index;
        element.style.width = element.style.height = size + 'px';
        element.style.fontSize = Math.max(20, size * 0.74) + 'px';
        const animal = { element, position: index, isWolf: data.targets.includes(index) };
        placeWolfAnimal(animal);
        element.addEventListener('click', () => {
            if (!wolfLock && !round.found.includes(animal.position) && sendPlay('wolfSubmit', animal.position)) {
                wolfLock = true;
                showWolves(false);
            }
        });
        stage.appendChild(element);
        wolfAnimals.push(animal);
    }
    renderWolfStage();
}

socket.on('wolfStartRound', startWolf);
socket.on('wolfResult', data => {
    if (round?.roundId !== data.roundId) return;
    round.found = data.found;
    if (data.complete) round.status = data.correct ? 'correct' : 'wrong';
    renderWolfStage();
});
socket.on('wolfRoundComplete', data => {
    if (finishRoundView(data)) renderWolfStage();
});

function showMissingOptions() {
    safeDisplay('missing-stage-view', 'none');
    safeDisplay('missing-quiz-view', 'flex');
    const options = $('missing-options');
    if (!options.hasChildNodes()) {
        round.options.forEach((option, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'option-btn';
            button.dataset.choice = option;
            const number = document.createElement('span');
            number.className = 'option-number';
            number.textContent = index + 1;
            const emoji = document.createElement('span');
            emoji.className = 'option-emoji';
            emoji.textContent = option;
            button.append(number, emoji);
            button.addEventListener('click', () => {
                if (!missingLock && sendPlay('missingSubmit', option)) {
                    missingLock = true;
                    showMissingOptions();
                }
            });
            options.appendChild(button);
        });
    }
    for (const button of options.children) {
        button.disabled = isAdmin || missingLock || round.closed;
        button.classList.toggle('correct-option', round.closed && button.dataset.choice === round.target);
    }
    if (round.closed) safeText('missing-quiz-msg', `라운드 종료! 정답은 ${round.target}입니다.`);
    else if (round.status) safeText('missing-quiz-msg', round.status === 'correct' ? '⭕ 정답입니다!' : '❌ 오답입니다.');
    else safeText('missing-quiz-msg', '아까 나오지 않은 것은 몇 번일까요?');
}

function renderMissingStage() {
    const now = serverTime();
    if (round.closed || now >= round.readyAt) {
        missingLock = round.closed || !!round.status;
        showMissingOptions();
        return;
    }
    const elapsed = now - round.startedAt;
    const frame = Math.floor(elapsed / round.speed);
    const display = $('missing-emoji-display');
    display.textContent = round.shownEmojis[frame - 1] || '';
    display.classList.remove('pop-effect');
    if (display.textContent) {
        void display.offsetWidth;
        display.classList.add('pop-effect');
    }
    afterDelay(renderMissingStage, Math.min(round.readyAt - now, (frame + 1) * round.speed - elapsed));
}

function startMissing(data) {
    if (!beginGameView('MISSING', data, true)) return;
    missingLock = true;
    $('missing-options').replaceChildren();
    safeDisplay('missing-stage-view', 'flex');
    safeDisplay('missing-quiz-view', 'none');
    safeText('missing-msg', `[ROUND ${data.round}] 화면을 잘 보세요!`);
    renderMissingStage();
}

socket.on('missingStartRound', startMissing);
socket.on('missingResult', data => {
    if (round?.roundId !== data.roundId) return;
    round.status = data.correct ? 'correct' : 'wrong';
    missingLock = true;
    if (serverTime() >= round.readyAt) showMissingOptions();
});
socket.on('missingRoundComplete', data => {
    if (!finishRoundView(data)) return;
    round.target = data.target;
    renderMissingStage();
});

const memoryBoxes = [...document.querySelectorAll('.mem-box')];

function renderMemoryBoxes(preview) {
    memoryBoxes.forEach((box, index) => {
        const position = round.positions.indexOf(index);
        const found = position >= 0 && position < round.index;
        box.querySelector('.mem-heart').textContent = position >= 0 ? round.emojis[position] : '';
        box.classList.toggle('active', found);
        box.classList.toggle('preview-white', preview);
        box.classList.toggle('show-heart', found || (preview && position >= 0));
    });
}

function stopMemoryPreview() {
    memoryBoxes.forEach(box => {
        box.classList.remove('preview-white', 'incorrect');
        if (!box.classList.contains('active')) box.classList.remove('show-heart');
    });
}

function updateMemoryPreview() {
    cancelDelay(memoryPreviewTimer);
    const now = serverTime();
    const previewUntil = Math.max(round.readyAt, round.replayUntil);
    const preview = !round.closed && !round.finished && now < previewUntil;
    memoryLock = preview || round.closed || round.finished || now >= round.endsAt;
    renderMemoryBoxes(preview);
    safeDisplay('memory-replay-btn', !isAdmin && !memoryLock ? 'block' : 'none');
    if (preview) {
        safeText('memory-msg', now < round.readyAt ? '3초간 하트 위치를 외우세요!' : '다시보기 (-50점)');
        memoryPreviewTimer = afterDelay(updateMemoryPreview, previewUntil - now);
    } else if (round.finished || round.closed) {
        safeText('memory-msg', round.message || (round.status === '시간초과' ? '⏳ 시간이 끝났어요.' : (round.finished && round.index === round.positions.length ? '통과! 모든 칸을 골랐어요.' : '라운드가 종료되었어요.')));
    } else {
        safeText('memory-msg', '순서대로 박스를 클릭하세요!');
    }
}

function renderMemoryTime() {
    const remaining = Math.max(0, round.endsAt - serverTime());
    const seconds = Math.ceil(remaining / 1000);
    safeText('memory-timer-display', `⏳ 남은 시간: ${seconds}초`);
    if (!round.closed && seconds > 0) afterDelay(renderMemoryTime, remaining - (seconds - 1) * 1000);
}

function startMemory(data) {
    if (!beginGameView('MEMORY', data, true)) return;
    stopMemoryPreview();
    safeText('memory-target-display', '외울 순서: ' + data.emojis.join(' ➔ '));
    safeDisplay('memory-timer-display', 'block');
    updateMemoryPreview();
    renderMemoryTime();
}

function memoryClick(index) {
    if (memoryLock || memoryBoxes[index].classList.contains('active') || serverTime() >= round.endsAt) return;
    if (sendPlay('memorySubmit', { type: 'SELECT', index })) memoryLock = true;
}

$('memory-replay-btn').addEventListener('click', () => {
    if (memoryLock || serverTime() >= round.endsAt) return;
    if (sendPlay('memorySubmit', 'REPLAY')) memoryLock = true;
});

socket.on('memoryStartRound', startMemory);
socket.on('memoryFeedback', data => {
    if (round?.roundId !== data.roundId) return;
    Object.assign(round, { index: data.index, replayUntil: data.replayUntil, finished: data.finished, message: data.message });
    updateMemoryPreview();
    safeText('memory-msg', data.message);
    if (data.type === 'wrong') {
        memoryLock = true;
        const box = memoryBoxes[data.selected];
        box.classList.add('incorrect');
        afterDelay(() => {
            box.classList.remove('incorrect');
            updateMemoryPreview();
        }, 1000);
    }
});
socket.on('memoryRoundComplete', data => {
    if (!finishRoundView(data)) return;
    stopMemoryPreview();
    if (!round.finished) round.message = data.unfinishedStatus === '시간초과' ? '⏳ 시간이 끝났어요.' : '라운드가 종료되었어요.';
    if (isAdmin) round.message = '라운드 종료! 다음 라운드를 시작할 수 있어요.';
    updateMemoryPreview();
    if (data.unfinishedStatus === '시간초과') renderMemoryTime();
});


const sudokuDifficultyNames = { EASY: '초급', MEDIUM: '중급', HARD: '고급' };

function startSudoku(data) {
    if (!data || !Array.isArray(data.puzzle) || !data.config) return;
    if (!beginGameView('SUDOKU', data)) return;
    sudokuPuzzle = data.puzzle.map(row => row.slice());
    sudokuBoard = Array.isArray(data.board) && data.board.length === data.config.size ? data.board.map(row => row.slice()) : data.puzzle.map(row => row.slice());
    sudokuConfig = data.config;
    sudokuSelected = null; sudokuFinished = data.finished;
    const grid = $('sudoku-grid'); const keypad = $('sudoku-keypad');
    if (!grid || !keypad) return;
    grid.replaceChildren(); keypad.replaceChildren();
    grid.style.setProperty('--sudoku-size', sudokuConfig.size);
    grid.style.setProperty('--sudoku-box-cols', sudokuConfig.boxCols);
    keypad.style.setProperty('--sudoku-size', sudokuConfig.size);
    grid.className = `sudoku-size-${sudokuConfig.size}`;
    keypad.className = grid.className;
    for (let r = 0; r < sudokuConfig.size; r++) for (let c = 0; c < sudokuConfig.size; c++) {
        const cell = document.createElement('button');
        cell.type = 'button'; cell.className = 'sudoku-cell'; cell.dataset.row = r; cell.dataset.col = c;
        if (sudokuPuzzle[r][c]) { cell.classList.add('fixed'); cell.textContent = sudokuPuzzle[r][c]; }
        else { cell.addEventListener('click', () => sudokuSelect(r, c)); }
        if ((c + 1) % sudokuConfig.boxCols === 0 && c + 1 < sudokuConfig.size) cell.classList.add('box-right');
        if ((r + 1) % sudokuConfig.boxRows === 0 && r + 1 < sudokuConfig.size) cell.classList.add('box-bottom');
        grid.appendChild(cell);
    }
    for (let n = 1; n <= sudokuConfig.size; n++) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'sudoku-number-btn'; button.textContent = n;
        button.addEventListener('click', () => sudokuSetValue(n)); keypad.appendChild(button);
    }
    const typeName = `${sudokuConfig.boxCols}×${sudokuConfig.boxRows} 블록 · ${sudokuConfig.size}×${sudokuConfig.size}`;
    safeText('sudoku-info', `${typeName} · ${sudokuDifficultyNames[sudokuConfig.difficulty] || '초급'}`);
    safeText('sudoku-feedback', isAdmin ? '학생들과 같은 문제를 보고 있습니다.' :
        (sudokuFinished ? `완성! ${data.time.toFixed(2)}초` : '빈칸을 선택하고 숫자를 눌러보세요.'));
    safeDisplay('sudoku-keypad', isAdmin ? 'none' : 'grid');
    safeDisplay('sudoku-erase-btn', isAdmin ? 'none' : 'inline-block');
    safeDisplay('sudoku-submit-btn', isAdmin ? 'none' : 'inline-block');
    renderSudoku();
}

function sudokuSelect(row, col) {
    if (!canPlay() || sudokuFinished || sudokuPuzzle[row]?.[col]) return;
    sudokuSelected = { row, col }; renderSudoku();
}

function sudokuSetValue(value) {
    if (!canPlay() || sudokuFinished || !sudokuSelected || !sudokuConfig) return;
    const { row, col } = sudokuSelected;
    if (sudokuPuzzle[row][col]) return;
    sudokuBoard[row][col] = Number(value) || 0;
    renderSudoku();
    sendPlay('sudokuProgress', sudokuBoard);
}

function sudokuConflicts(row, col, value) {
    if (!value || !sudokuConfig) return false;
    for (let i = 0; i < sudokuConfig.size; i++) {
        if (i !== col && sudokuBoard[row][i] === value) return true;
        if (i !== row && sudokuBoard[i][col] === value) return true;
    }
    const r0 = Math.floor(row / sudokuConfig.boxRows) * sudokuConfig.boxRows;
    const c0 = Math.floor(col / sudokuConfig.boxCols) * sudokuConfig.boxCols;
    for (let r = r0; r < r0 + sudokuConfig.boxRows; r++) for (let c = c0; c < c0 + sudokuConfig.boxCols; c++) {
        if ((r !== row || c !== col) && sudokuBoard[r][c] === value) return true;
    }
    return false;
}

function renderSudoku() {
    if (!sudokuConfig) return;
    document.querySelectorAll('#sudoku-grid .sudoku-cell').forEach(cell => {
        const r = Number(cell.dataset.row), c = Number(cell.dataset.col), value = sudokuBoard[r][c];
        cell.textContent = value || '';
        cell.classList.toggle('selected', !!sudokuSelected && sudokuSelected.row === r && sudokuSelected.col === c);
        cell.classList.toggle('conflict', !sudokuPuzzle[r][c] && sudokuConflicts(r, c, value));
    });
}

function sudokuSubmit() {
    if (!canPlay() || sudokuFinished || !sudokuConfig) return;
    if (sudokuBoard.some(row => row.some(value => !value))) { safeText('sudoku-feedback', '아직 빈칸이 남아 있어요.'); return; }
    sendPlay('sudokuSubmit', sudokuBoard);
}

socket.on('sudokuStart', data => startSudoku(data));
socket.on('sudokuFeedback', data => {
    safeText('sudoku-feedback', data?.message || '');
    if (data?.correct) { sudokuFinished = true; sudokuSelected = null; renderSudoku(); }
});

cardGames.bind();
assemblyGames.bind();
