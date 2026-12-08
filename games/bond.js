const { competitionRanks } = require('../rankUtils');
module.exports = {
    run(store) {
        store.data.bondScores = {};
        this.nextRound(store);
    },

    nextRound(store) {
        const mode = store.settings.bondMode || 'MIX'; 
        let ranges = store.settings.bondRanges || ['9'];
        if (ranges.length === 0) ranges = ['9'];
        const display = store.settings.bondDisplay || 'NUM';

        const selectedRange = ranges[Math.floor(Math.random() * ranges.length)];

        let whole, part1, part2;
        if (selectedRange === '9') {
            whole = Math.floor(Math.random() * 8) + 2;
            part1 = Math.floor(Math.random() * (whole - 1)) + 1;
            part2 = whole - part1;
        } 
        else if (selectedRange === '10') {
            whole = 10;
            part1 = Math.floor(Math.random() * 9) + 1;
            part2 = 10 - part1;
        }
        else if (selectedRange === '19_BASIC') {
            whole = Math.floor(Math.random() * 9) + 11;
            if (Math.random() < 0.5) { part1 = 10; part2 = whole - 10; } 
            else { part1 = whole - 10; part2 = 10; }
        }
        else if (selectedRange === '19_HARD') {
            whole = Math.floor(Math.random() * 8) + 11;
            do { part1 = Math.floor(Math.random() * (whole - 2)) + 2; } while (part1 === 10 || (whole - part1) === 10);
            part2 = whole - part1;
        }
        else {
            whole = Math.floor(Math.random() * 8) + 2;
            part1 = Math.floor(Math.random() * (whole - 1)) + 1;
            part2 = whole - part1;
        }

        let currentType = mode;
        if (currentType === 'MIX') currentType = Math.random() < 0.5 ? 'SPLIT' : 'GATHER';

        let targetPos = '';
        if (currentType === 'GATHER') targetPos = 'top'; 
        else targetPos = Math.random() < 0.5 ? 'left' : 'right'; 

        let showType = display;
        if (showType === 'MIX') showType = Math.random() < 0.5 ? 'NUM' : 'DOT';

        store.openRound({ whole, part1, part2, targetPos, displayType: showType });
        store.data.bondStatus = {};
        for (const player of store.participants()) {
            store.data.bondScores[player.id] ??= 0;
            store.data.bondStatus[player.id] = null;
        }
        store.io.emit('bondNext', this.publicState(store));
        this.updateAdminStatus(store);
        this.updateRanking(store);
    },

    publicState(store, id) {
        const { whole, part1, part2, targetPos, displayType, roundId } = store.data.round;
        const closed = store.data.roundClosed;
        return {
            roundId, targetPos, displayType, closed,
            whole: closed || targetPos !== 'top' ? whole : null,
            part1: closed || targetPos !== 'left' ? part1 : null,
            part2: closed || targetPos !== 'right' ? part2 : null,
            status: store.data.bondStatus[id] ?? null
        };
    },

    handleInput(store, logic, socketId, answer) {
        if (store.gameState !== 'PLAYING' || store.gameMode !== 'BOND') return;
        const p = store.players[socketId];
        if (!p || !p.isAlive || p.connected === false || p.isAdmin) return;
        if (store.data.bondStatus[socketId] !== null) return; 
        const parsedAnswer = Number.parseInt(answer, 10);
        if (!Number.isInteger(parsedAnswer) || parsedAnswer < 0 || parsedAnswer > 100) return;

        const prob = store.data.round;
        let correctAnswer;

        if (prob.targetPos === 'top') correctAnswer = prob.whole;
        else if (prob.targetPos === 'left') correctAnswer = prob.part1;
        else correctAnswer = prob.part2;

        if (parsedAnswer === correctAnswer) {
            store.data.bondScores[socketId]++;
            store.data.bondStatus[socketId] = 'correct';
            store.io.to(socketId).emit('bondFeedback', { roundId: prob.roundId, status: 'correct' });
        } else {
            store.data.bondStatus[socketId] = 'wrong';
            store.io.to(socketId).emit('bondFeedback', { roundId: prob.roundId, status: 'wrong' });
        }

        this.updateRanking(store);
        this.updateAdminStatus(store);
        this.checkFinish(store);
    },

    checkFinish(store) {
        if (store.participants().every(player => store.data.bondStatus[player.id] != null)) this.closeRound(store);
    },

    closeRound(store) {
        if (store.closeRound()) store.io.emit('bondRoundComplete', this.publicState(store));
    },

    forceRoundEnd(store) {
        if (store.data.roundClosed) return;
        for (const p of store.participants()) {
            if (store.data.bondStatus[p.id] === null) {
                store.data.bondStatus[p.id] = 'wrong';
                store.io.to(p.id).emit('bondFeedback', { roundId: store.data.round.roundId, status: 'wrong' });
            }
        }
        this.closeRound(store);
        this.updateAdminStatus(store);
    },

    updateAdminStatus: function(store) {
        if (!store.adminId) return;
        const statusList = { correct: [], wrong: [], yet: [] };
        Object.keys(store.players).forEach(id => {
            const p = store.players[id];
            if (p.isAdmin) return;
            const stat = store.data.bondStatus[id];
            if (stat === 'correct') statusList.correct.push(p.name);
            else if (stat === 'wrong') statusList.wrong.push(p.name);
            else if (p.isAlive) statusList.yet.push(p.connected === false ? `${p.name} (재접속 대기)` : p.name);
        });
        store.io.to(store.adminId).emit('statusBoardUpdate', statusList);
    },

    updateRanking: function(store) {
        let entries = Object.entries(store.data.bondScores)
            .filter(([id, s]) => store.players[id] && !store.players[id].isAdmin)
            .sort((a, b) => b[1] - a[1]);

        const ranked = competitionRanks(entries.map(([id, score]) => ({ id, score })), e => e.score);
        const rows = ranked.map(entry => {
            const p = store.players[entry.id];
            return { rank: entry.rank, name: p.name, value: `${entry.score}개`, tone: 'progress' };
        });
        store.io.emit('liveRankUpdate', { rows });
    },

    endGame: function(store, logic) {
        this.closeRound(store);
        let entries = Object.entries(store.data.bondScores)
            .filter(([id, s]) => store.players[id] && !store.players[id].isAdmin)
            .sort((a, b) => b[1] - a[1]);

        if (entries.length === 0) { logic.endGame("가르기 모으기 종료", [], "참여한 학생이 없습니다."); return; }

        const ranked = competitionRanks(entries.map(([id, score]) => ({ name: store.players[id].name, score })), e => e.score);
        const finalRank = [];
        ranked.filter(e => e.rank <= 3).forEach(e => {
            let group = finalRank.find(g => g.rank === e.rank);
            if (!group) { group = { rank: e.rank, score: e.score, names: [] }; finalRank.push(group); }
            group.names.push(e.name);
        });

        let htmlMsg = finalRank.map(r => `<div style="margin:5px 0;"><span style="font-size:20px; color:#f1c40f;">${r.names.length > 1 ? '공동 ' : ''}${r.rank}등</span> <span style="font-size:14px;">(${r.score}개)</span><br><span style="font-weight:bold; font-size:18px;">${r.names.join(', ')}</span></div>`).join('<hr style="border:0; border-top:1px dashed #aaa; margin:5px 0;">');
        logic.endGame("🎉 명예의 전당 (Top 3)", [], htmlMsg);
    }
};
