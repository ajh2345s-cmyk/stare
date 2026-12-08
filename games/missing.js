const { competitionRanks, rankLines } = require('../rankUtils');
const CATEGORY_DB = {
    animal: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐻‍❄️','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐒','🦍','🦧','🐕','🐺','🦝','🐅','🐆','🐴','🦓','🦌','🦬','🐄','🐏','🐐','🐪','🦒','🐘','🦏','🦛','🐁','🐇','🐿️','🦔','🦇','🦥','🦦','🦘','🦃','🐔','🐤','🐦','🐧','🦅','🦆','🦢','🦉','🦩','🦚','🦜','🐊','🐢','🦎','🐍','🐲','🦕','🦖','🐳','🐬','🦭','🐟','🐡','🦈','🐙','🦑','🦐','🦀','🐌','🦋','🐛','🐜','🐝','🐞','🦗','🕷️'],
    food: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶️','🌽','🥕','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧈','🥞','🧇','🥓','🥩','🍗','🍖','🌭','🍔','🍟','🍕','🥪','🌮','🌯','🥗','🥘','🍝','🍜','🍲','🍛','🍣','🍱','🥟','🍤','🍙','🍚','🍘','🍥','🍢','🍡','🍧','🍨','🍦','🥧','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍿','🍩','🍪','🌰','🥜','🍯','🥛','🍼','☕','🍵','🧃'],
    object: ['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','📷','📸','📹','🎥','📞','☎️','📺','📻','🎙️','🧭','⏱️','⏰','⏳','🔋','🔌','💡','🔦','🕯️','💸','💵','🪙','💰','💳','💎','⚖️','🪜','🧰','🪛','🔧','🔨','⛏️','🪚','⚙️','🧱','🧲','🔫','💣','🪓','🔪','🗡️','🛡️','🔮','🧿','🔭','🔬','🩹','🩺','💊','💉','🩸','🧬','🦠','🧪','🌡️','🧹','🧺','🧻','🚽','🚰','🚿','🛁','🧼','🪥','🧽','🪣','🔑','🚪','🪑','🛋️','🛏️','🧸','🖼️','🪞','🛍️','🛒','🎁','🎈','🎀','🪄','🎊','🎉','✉️','📦','🏷️','📫','📜','📄','📊','📅','🗑️','📁','📰','📓','📚','📖','✂️','펜','🔍'],
    vehicle: ['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🚚','🚜','🛴','🚲','🛵','🏍️','🚨','🚔','🚍','🚡','🚠','🚃','🚋','🚄','🚅','🚂','🚆','🚇','🚉','✈️','🛫','🛩️','🚀','🛸','🚁','🛶','⛵','🚤','🛳️','🚢','⚓','🚥','🚦','🗿','🗽','🗼','🏰','🏯','🏟️','🎡','🎢','🎠','⛲','⛱️','🏝️','🌋','⛰️','🏕️','⛺','🏠','🏡','🏢','🏬','🏥','🏦','🏨','🏪','🏫','⛪'],
    character: ['👮','🕵️','💂','🥷','👷','🤴','👸','👳','👲','🧕','🤵','👰','🤰','👼','🎅','🤶','🦸','🦹','🧙','🧚','🧛','🧜','🧝','🧞','🧟','💆','💇','🚶','🏃','💃','🕺','🧗','🤺','🏇','⛷️','🏂','🏌️','🏄','🚣','🏊','⛹️','🏋️','🚴','🤸','🤼','🤽','🤹','🧑‍🍳','🧑‍🌾','🧑‍🏫','🧑‍🏭','🧑‍💻','🧑‍🔬','🧑‍🎨','🧑‍🚒','🧑‍🚀','🧑‍⚖️']
};
CATEGORY_DB.all = [...CATEGORY_DB.animal, ...CATEGORY_DB.food, ...CATEGORY_DB.object, ...CATEGORY_DB.vehicle, ...CATEGORY_DB.character];

module.exports = {
    run(store) {
        store.data.missingScores = {};
        store.data.missingRound = 0;
        this.nextRound(store);
    },

    nextRound(store) {
        const category = CATEGORY_DB[store.settings.missingCategory] ? store.settings.missingCategory : 'animal';
        const speed = store.settings.missingSpeed * 100;
        const sourcePool = CATEGORY_DB[category];
        const flashCount = Math.max(2, Math.min(sourcePool.length - 1, Number.parseInt(store.settings.missingCount, 10) || 5));
        const optionCount = Math.max(2, Math.min(12, flashCount + 1, Number.parseInt(store.settings.missingOptionCount, 10) || 4));

        let pool = [...sourcePool].sort(() => Math.random() - 0.5);
        let shownEmojis = pool.slice(0, flashCount);
        let correctAnswer = pool[flashCount];
        store.data.currentMissingTarget = correctAnswer;

        let wrongOptions = [...shownEmojis].sort(() => Math.random() - 0.5).slice(0, optionCount - 1);
        let options = [...wrongOptions, correctAnswer].sort(() => Math.random() - 0.5);

        store.openRound({ round: ++store.data.missingRound, shownEmojis, options, speed }, (shownEmojis.length + 1) * speed + 500);
        store.data.missingStatus = {};
        for (const player of store.participants()) {
            store.data.missingScores[player.id] ??= 0;
            store.data.missingStatus[player.id] = null;
        }
        store.io.emit('missingStartRound', this.publicState(store));
        this.updateAdminStatus(store);
        this.updateRanking(store);
    },

    publicState(store, id) {
        return {
            ...store.data.round,
            serverNow: Date.now(),
            closed: store.data.roundClosed,
            status: store.data.missingStatus[id] ?? null,
            target: store.data.roundClosed ? store.data.currentMissingTarget : null
        };
    },

    handleInput: function(store, logic, socketId, choice) {
        if (store.gameState !== 'PLAYING' || store.gameMode !== 'MISSING') return;
        const p = store.players[socketId];
        if (!p || !p.isAlive || p.connected === false || p.isAdmin || store.data.missingStatus[socketId] !== null) return; 
        if (!store.data.round.options.includes(choice)) return;

        if (choice === store.data.currentMissingTarget) {
            // [NaN 방지]
            store.data.missingScores[socketId] = (store.data.missingScores[socketId] || 0) + 1; 
            store.data.missingStatus[socketId] = 'correct';
            store.io.to(socketId).emit('missingResult', { roundId: store.data.round.roundId, correct: true });
        } else {
            store.data.missingStatus[socketId] = 'wrong';
            store.io.to(socketId).emit('missingResult', { roundId: store.data.round.roundId, correct: false });
        }

        this.updateRanking(store); this.updateAdminStatus(store);

        this.checkFinish(store);
    },

    checkFinish(store) {
        if (store.participants().every(player => store.data.missingStatus[player.id] != null)) this.closeRound(store);
    },

    closeRound(store) {
        if (store.closeRound()) {
            store.io.emit('missingRoundComplete', { roundId: store.data.round.roundId, target: store.data.currentMissingTarget });
        }
    },

    forceRoundEnd(store) {
        if (store.data.roundClosed) return;
        for (const p of store.participants()) {
            if (store.data.missingStatus[p.id] === null) {
                store.data.missingStatus[p.id] = 'wrong';
                store.io.to(p.id).emit('missingResult', { roundId: store.data.round.roundId, correct: false });
            }
        }
        this.closeRound(store);
        this.updateRanking(store); this.updateAdminStatus(store);
    },

    updateAdminStatus: function(store) {
        if (!store.adminId) return;
        const statusList = { correct: [], wrong: [], yet: [] };
        Object.keys(store.players).forEach(id => {
            const p = store.players[id];
            if (p.isAdmin) return;
            const stat = store.data.missingStatus[id];
            if (stat === 'correct') statusList.correct.push(p.name);
            else if (stat === 'wrong') statusList.wrong.push(p.name);
            else if (p.isAlive) statusList.yet.push(p.connected === false ? `${p.name} (재접속 대기)` : p.name);
        });
        store.io.to(store.adminId).emit('statusBoardUpdate', statusList);
    },

    updateRanking: function(store) {
        let entries = Object.entries(store.data.missingScores).filter(([id]) => store.players[id] && !store.players[id].isAdmin).sort((a, b) => b[1] - a[1]);
        const ranked = competitionRanks(entries.map(([id, score]) => ({ id, score })), e => e.score);
        const rows = ranked.map(entry => {
            const p = store.players[entry.id];
            return { rank: entry.rank, name: p.name, value: `${entry.score}점`, tone: 'progress' };
        });
        store.io.emit('liveRankUpdate', { rows });
    },

    endGame: function(store, logic) {
        let entries = Object.entries(store.data.missingScores).filter(([id]) => store.players[id] && !store.players[id].isAdmin).sort((a, b) => b[1] - a[1]);
        if (entries.length === 0) { logic.endGame("깜빡 퀴즈 종료", [], "참여한 학생이 없습니다."); return; }
        const ranked = competitionRanks(entries.map(([id, score]) => ({ name: store.players[id].name, score })), e => e.score);
        let winners = ranked.filter(e => e.rank === 1).map(e => e.name);
        let rankMsg = rankLines(ranked.slice(0, 10), e => `${e.score}점`);
        logic.endGame("🕵️ 깜빡 퀴즈 명예의 전당", winners, rankMsg);
    }
};
