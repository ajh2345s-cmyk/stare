const cardGames = (() => {
    let configuredSeats = 3;
    let fruitState = null;
    let fruitScore = 0;
    let bellPending = false;
    let pictureState = null;
    let pictureScore = 0;
    let picturePending = false;
    let revealTimer = null;

    function setInputAvailability() {
        $('fruit-bell-ring').disabled = !canPlay() || !fruitState || fruitState.tried || fruitState.closed || bellPending;
        const allowPictures = canPlay() && !!pictureState && !pictureState.closed && !picturePending;
        $('picture-match-own').querySelectorAll('button').forEach(button => { button.disabled = !allowPictures; });
    }

    function syncRound(game, data) {
        if (gameState !== 'PLAYING' || currentMode() !== game || round?.roundId !== data.roundId) {
            return beginGameView(game, data, true);
        }
        syncClock(data);
        if (round.closed !== data.closed) {
            round.closed = data.closed;
            updateUI();
        }
        return isAdmin || canPlay();
    }

    function showRevealCountdown(id, data) {
        cancelDelay(revealTimer);
        if (!data.result) {
            safeText(id, '');
            return;
        }
        const remaining = Math.max(0, data.result.advanceAt - serverTime());
        const seconds = Math.ceil(remaining / 1000);
        const next = data.roundNumber === data.totalRounds ? '결과' : '다음 라운드';
        safeText(id, `${next}까지 ${seconds}초`);
        if (remaining > 0) revealTimer = afterDelay(() => showRevealCountdown(id, data), remaining - (seconds - 1) * 1000);
    }

    function finish() {
        cancelDelay(revealTimer);
        revealTimer = null;
        safeText('fruit-bell-countdown', '');
        safeText('picture-match-countdown', '');
        setInputAvailability();
    }

    function showFruitSeats(cards, activeSeat, winningFruits = []) {
        $('fruit-bell-table').dataset.seats = cards.length;
        const seats = cards.map((card, index) => {
            const seat = document.createElement('div');
            seat.className = 'fruit-seat';
            seat.style.gridArea = `seat-${index + 1}`;
            seat.classList.toggle('active-seat', index === activeSeat);
            const label = document.createElement('span');
            label.className = 'fruit-seat-label';
            label.textContent = `자동 ${index + 1}`;
            const face = document.createElement('div');
            face.className = 'fruit-card';
            if (card) {
                face.dataset.fruit = card.fruit;
                face.dataset.count = card.count;
                face.classList.toggle('winning-fruit', winningFruits.includes(card.fruit));
                face.setAttribute('aria-label', `${card.name} ${card.count}개`);
                face.setAttribute('role', 'img');
                for (let count = 0; count < card.count; count++) {
                    const icon = document.createElement('span');
                    icon.textContent = card.icon;
                    icon.setAttribute('aria-hidden', 'true');
                    face.appendChild(icon);
                }
            } else {
                face.classList.add('face-down');
                face.setAttribute('aria-hidden', 'true');
            }
            seat.append(label, face);
            return seat;
        });
        $('fruit-bell-seats').replaceChildren(...seats);
    }

    function configure(settings) {
        configuredSeats = settings.fruitBellSeats;
        $('fruit-bell-seat-count').value = configuredSeats;
        $('fruit-bell-round-count').value = settings.fruitBellRounds;
        $('picture-match-round-count').value = settings.pictureMatchRounds;
        if (!fruitState) showFruitSeats(Array(configuredSeats).fill(null), -1);
    }

    function reset() {
        fruitState = null;
        fruitScore = 0;
        bellPending = false;
        pictureState = null;
        pictureScore = 0;
        picturePending = false;
        showFruitSeats(Array(configuredSeats).fill(null), -1);
        safeDisplay('fruit-bell-score-box', isAdmin ? 'none' : 'inline');
        safeDisplay('picture-match-score-box', isAdmin ? 'none' : 'inline');
        safeText('fruit-bell-progress', '');
        safeText('fruit-bell-score', '0점');
        safeText('fruit-bell-status', '게임이 시작되면 자동 플레이어가 차례로 카드를 펼쳐요.');
        $('picture-match-target').replaceChildren();
        $('picture-match-own').replaceChildren();
        safeText('picture-match-progress', '');
        safeText('picture-match-score', '0점');
        safeText('picture-match-status', '');
        finish();
    }

    function renderFruitBell(data) {
        if (data.turn !== fruitState?.turn || data.result) bellPending = false;
        fruitState = data;
        if (data.score !== null) fruitScore = data.score;
        safeDisplay('fruit-bell-score-box', isAdmin ? 'none' : 'inline');
        safeText('fruit-bell-score', `${fruitScore}점`);
        safeText('fruit-bell-progress', `라운드 ${data.roundNumber} / ${data.totalRounds}`);
        showFruitSeats(data.cards, data.seat, data.result?.fruitIds);
        if (data.result) {
            const names = [...new Set(data.cards.filter(card => card && data.result.fruitIds.includes(card.fruit)).map(card => card.name))];
            const message = data.result.winner ?
                (data.result.winner === players[myId]?.name ? '가장 먼저 눌렀어요. +1점' : `${data.result.winner}님이 먼저 눌렀어요.`) :
                '선생님이 라운드를 종료했어요.';
            const answer = names.length ? `${names.join('·')} ${names.length > 1 ? '각각 ' : ''}5개! ` : '';
            safeText('fruit-bell-status', answer + message);
        } else if (data.tried) safeText('fruit-bell-status', '다음 카드가 펼쳐지면 다시 누를 수 있어요.');
        else safeText('fruit-bell-status', `자동 ${data.seat + 1}의 카드가 펼쳐졌어요.`);
        showRevealCountdown('fruit-bell-countdown', data);
        setInputAvailability();
    }

    function startFruitBell(data) {
        if (syncRound('FRUIT_BELL', data)) renderFruitBell(data);
    }

    function drawPictureCard(element, pictures, interactive, solutionId) {
        const tiles = (pictures || []).map((picture, index) => {
            const tile = document.createElement(interactive ? 'button' : 'span');
            tile.className = 'picture-tile';
            tile.classList.toggle('picture-correct', picture.id === solutionId);
            tile.dataset.pictureId = picture.id;
            tile.setAttribute('aria-label', picture.name);
            tile.style.setProperty('--picture-angle', `${(picture.id * 3 + index * 5) % 21 - 10}deg`);
            tile.style.setProperty('--picture-scale', 0.86 + ((picture.id + index) % 4) * 0.1);
            const icon = document.createElement('span');
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = picture.icon;
            tile.appendChild(icon);
            if (interactive) {
                tile.type = 'button';
                tile.addEventListener('click', () => {
                    if (picturePending || !pictureState || pictureState.closed) return;
                    if (sendPlay('pictureMatchSelect', picture.id)) {
                        picturePending = true;
                        setInputAvailability();
                    }
                });
            } else tile.setAttribute('role', 'img');
            return tile;
        });
        element.replaceChildren(...tiles);
    }

    function renderPictureMatch(data) {
        const own = $('picture-match-own');
        const restoreKeyboardFocus = own.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
        pictureState = data;
        if (data.score !== null) pictureScore = data.score;
        picturePending = false;
        drawPictureCard($('picture-match-target'), data.targetCard, false, data.result?.solution.id);
        drawPictureCard(own, data.ownCard, !isAdmin, data.result?.solution.id);
        safeText('picture-match-progress', `라운드 ${data.roundNumber} / ${data.totalRounds}`);
        safeDisplay('picture-match-score-box', isAdmin ? 'none' : 'inline');
        safeText('picture-match-score', `${pictureScore}점`);
        safeText('picture-match-own-label', isAdmin ? '학생 카드' : '내 카드');
        if (data.result) {
            const winner = data.result.winner;
            const message = winner ? (winner === players[myId]?.name ? '가장 먼저 찾았어요. +1점' : `${winner}님이 먼저 찾았어요.`) : '선생님이 라운드를 종료했어요.';
            safeText('picture-match-status', `정답은 ${data.result.solution.name}! ${message}`);
        } else safeText('picture-match-status', '');
        showRevealCountdown('picture-match-countdown', data);
        setInputAvailability();
        if (restoreKeyboardFocus && !data.closed) own.querySelector('button')?.focus({ preventScroll: true });
    }

    function startPictureMatch(data) {
        if (syncRound('PICTURE_MATCH', data)) renderPictureMatch(data);
    }

    function bind() {
        $('fruit-bell-seat-count').addEventListener('change', event => {
            if (isAdmin && socket.connected) socket.emit('setFruitBellSeats', Number(event.target.value));
        });
        for (const [id, event] of [['fruit-bell-round-count', 'setFruitBellRounds'], ['picture-match-round-count', 'setPictureMatchRounds']]) {
            $(id).addEventListener('change', input => {
                if (isAdmin && socket.connected) socket.emit(event, Number(input.target.value));
            });
        }
        $('fruit-bell-ring').addEventListener('click', () => {
            if (!fruitState || fruitState.tried || fruitState.closed || bellPending) return;
            if (sendPlay('fruitBellRing', fruitState.turn)) {
                bellPending = true;
                setInputAvailability();
            }
        });
        socket.on('fruitBellState', startFruitBell);
        socket.on('fruitBellFeedback', data => {
            if (fruitState?.roundId !== data.roundId || fruitState.turn !== data.turn || currentMode() !== 'FRUIT_BELL') return;
            fruitState.tried = true;
            fruitScore = data.score;
            bellPending = false;
            safeText('fruit-bell-score', `${fruitScore}점`);
            if (!data.correct) safeText('fruit-bell-status', '정확히 5개인 과일이 없어요. −1점');
            setInputAvailability();
        });
        socket.on('pictureMatchState', startPictureMatch);
        socket.on('pictureMatchScore', data => {
            if (pictureState?.roundId !== data.roundId) return;
            pictureScore = data.score;
            safeText('picture-match-score', `${pictureScore}점`);
        });
        socket.on('pictureMatchWrong', data => {
            if (pictureState?.roundId !== data.roundId || pictureState.closed || currentMode() !== 'PICTURE_MATCH') return;
            picturePending = false;
            $('picture-match-own').querySelectorAll('button').forEach(button => {
                button.classList.toggle('picture-wrong', Number(button.dataset.pictureId) === data.pictureId);
            });
            safeText('picture-match-status', '다른 그림이에요. 두 카드에서 다시 찾아보세요.');
            setInputAvailability();
        });
    }

    return { bind, configure, reset, finish, setInputAvailability, startFruitBell, startPictureMatch };
})();
