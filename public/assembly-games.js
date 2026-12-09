const assemblyGames = (() => {
    const draftKey = 'classroomAssemblyBoard';
    const artwork = { TILE_PUZZLE: ['puzzle-landscapes.webp'], CUP_ORDER: ['cup-characters.webp', 'cup-characters-extra.webp'] };
    const preloaded = new Set();
    let view = null;
    let board = null;
    let score = 0;
    let pending = false;
    let timer = null;

    function canEdit() {
        return !!view && !view.closed && !view.answer && !pending && canPlay() && serverTime() < view.endsAt;
    }

    function setInputAvailability() {
        board?.paint(canEdit());
    }

    function announce(message) {
        safeText(gameElementName(view.mode) + '-status', message);
    }

    function draftIdentity() {
        return [view.mode, view.roundId, view.endsAt].join('/');
    }

    function readDraft() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(draftKey));
            return saved?.round === draftIdentity() ? saved.value : null;
        } catch {
            return null;
        }
    }

    function recordEdit() {
        try {
            sessionStorage.setItem(draftKey, JSON.stringify({ round: draftIdentity(), value: board.draft() }));
        } catch {}
        announce(instruction());
        if (view.mode === 'TILE_PUZZLE' && board.complete()) submit();
        else setInputAvailability();
    }

    function submit() {
        if (!canEdit() || !board.complete()) return;
        pending = sendPlay('assemblySubmit', board.value());
        if (pending) announce('정답을 확인하고 있어요.');
        setInputAvailability();
    }

    function runClock() {
        cancelDelay(timer);
        const prefix = gameElementName(view.mode);
        if (view.closed) {
            safeText(prefix + '-timer', '라운드 종료');
            return;
        }
        const left = Math.max(0, view.endsAt - serverTime());
        const seconds = Math.ceil(left / 1000);
        safeText(prefix + '-timer', seconds + '초');
        if (left > 0) timer = afterDelay(runClock, left - (seconds - 1) * 1000);
        else setInputAvailability();
    }

    function instruction() {
        return view.mode === 'TILE_PUZZLE' ? '표시된 조각을 골라 빈 모양을 채우세요.' : '그림처럼 컵을 놓고 종을 쳐요.';
    }

    function showAnswer() {
        const { answer, closed, correctCount, mode } = view;
        const label = answer ? answer.place + '번째 정답! +' + answer.points + '점' : '';
        if (closed) {
            const solution = mode === 'TILE_PUZZLE' && !answer ? '예시 풀이' : '';
            announce([label, solution, '정답 ' + correctCount + '명'].filter(Boolean).join(' · '));
        } else announce(label || instruction());
    }

    function start(data) {
        const continuing = view?.roundId === data.roundId && view.mode === data.mode;
        if (gameState !== 'PLAYING' || currentMode() !== data.mode || round?.roundId !== data.roundId) {
            if (!beginGameView(data.mode, data, true)) return;
        } else {
            syncClock(data);
            if (round.closed !== data.closed) {
                round.closed = data.closed;
                updateUI();
            }
        }
        const prefix = gameElementName(data.mode);
        view = {
            ...data, answer: data.answer ?? (continuing ? view.answer : null),
            submission: data.submission ?? (continuing ? view.submission : null)
        };
        score = data.score ?? score;
        pending = false;
        if (!continuing) {
            const work = $(prefix + '-work');
            work.replaceChildren($(prefix + '-template').content.cloneNode(true));
            const tileMode = data.mode === 'TILE_PUZZLE';
            const factory = tileMode ? makeTileBoard : makeCupBoard;
            board = factory(work, view.prompt, {
                enabled: canEdit, paint: setInputAvailability, announce, changed: recordEdit, submit
            });
            if (isAdmin) work.querySelectorAll('[data-assembly-action]').forEach(node => { node.hidden = true; });
            work.closest('.assembly-game').classList.toggle('assembly-teacher', isAdmin);
            if (view.submission || view.solution) board.load(view.submission ?? view.solution);
            else if (!isAdmin) board.restoreDraft(readDraft());
        } else if (view.closed) {
            board.load(view.submission ?? view.solution);
        }
        const label = '라운드 ' + view.roundNumber + ' / ' + view.totalRounds;
        safeText(prefix + '-progress', isAdmin ? label + ' · 참여 ' + view.participantCount + '명' : label);
        safeText(prefix + '-score', score + '점');
        showAnswer();
        runClock();
        setInputAvailability();
        if (!continuing && data.mode === 'TILE_PUZZLE' && canEdit() && board.complete()) submit();
    }

    function reset() {
        cancelDelay(timer);
        timer = null;
        view = null;
        board = null;
        score = 0;
        pending = false;
        for (const prefix of ['tile-puzzle', 'cup-order']) {
            $(prefix + '-work').replaceChildren();
            for (const field of ['progress', 'status', 'timer']) safeText(prefix + '-' + field, '');
            safeText(prefix + '-score', '0점');
        }
    }

    function finish() {
        cancelDelay(timer);
        setInputAvailability();
    }

    function configure(settings) {
        for (const file of artwork[currentMode()] ?? []) {
            if (preloaded.has(file)) continue;
            const preload = document.createElement('link');
            preload.rel = 'preload';
            preload.as = 'image';
            preload.href = 'game-art/' + file;
            document.head.appendChild(preload);
            preloaded.add(file);
        }
        for (const input of document.querySelectorAll('[data-assembly-mode] [data-setting]')) {
            if (input.type === 'number' && document.activeElement === input) continue;
            const mode = input.closest('[data-assembly-mode]').dataset.assemblyMode;
            input.value = settings[mode][input.dataset.setting];
        }
    }

    function bind() {
        for (const input of document.querySelectorAll('[data-assembly-mode] [data-setting]')) {
            input.addEventListener('change', () => {
                if (!isAdmin || !socket.connected) return;
                socket.emit('setAssemblySetting', {
                    mode: input.closest('[data-assembly-mode]').dataset.assemblyMode,
                    field: input.dataset.setting, value: input.value
                });
            });
        }
        window.addEventListener('resize', setInputAvailability);
        socket.on('assemblyState', start);
        socket.on('assemblyFeedback', data => {
            if (!view || view.closed || data.mode !== view.mode || data.roundId !== view.roundId || currentMode() !== view.mode) return;
            pending = false;
            if (data.answer) {
                view.answer = data.answer;
                view.submission = data.submission;
                score = data.score;
                safeText(gameElementName(view.mode) + '-score', score + '점');
                showAnswer();
            } else {
                announce('배열을 다시 확인해 보세요.');
            }
            setInputAvailability();
        });
    }

    return { start, reset, finish, configure, bind, setInputAvailability };
})();
