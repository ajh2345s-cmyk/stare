const cardGames = (() => {
    let configuredSeats = 3;
    let fruitState = null;
    let fruitScore = 0;
    let bellPending = false;
    let pictureState = null;
    let pictureScore = 0;
    let picturePending = false;
    let countdownTimer = null;

    function acceptsAnswer(view) {
        return view && !view.closed && !view.answer && (view.endsAt === null || serverTime() < view.endsAt);
    }

    function setInputAvailability() {
        $('fruit-bell-ring').disabled = !canPlay() || !acceptsAnswer(fruitState) || fruitState.tried || bellPending;
        const allowPictures = canPlay() && acceptsAnswer(pictureState) && !picturePending;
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

    function showCountdown(id, data) {
        cancelDelay(countdownTimer);
        if (data.closed || data.endsAt === null) {
            safeText(id, '');
            return;
        }
        const remaining = Math.max(0, data.endsAt - serverTime());
        const seconds = Math.ceil(remaining / 1000);
        safeText(id, `남은 시간 ${seconds}초`);
        if (remaining > 0) countdownTimer = afterDelay(() => showCountdown(id, data), remaining - (seconds - 1) * 1000);
        else setInputAvailability();
    }

    function roundLabel(data) {
        const label = `라운드 ${data.roundNumber} / ${data.totalRounds}`;
        return isAdmin ? `${label} · 참여 ${data.participantCount}명` : label;
    }

    function answerLabel(answer) {
        return `${answer.place}번째 정답! +${answer.points}점`;
    }

    function finish() {
        cancelDelay(countdownTimer);
        countdownTimer = null;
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
        $('fruit-bell-advance-mode').value = settings.fruitBellAdvanceMode;
        $('picture-match-round-count').value = settings.pictureMatchRounds;
        $('picture-match-seconds').value = settings.pictureMatchSeconds;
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
        const previous = fruitState;
        const sameTurn = previous?.roundId === data.roundId && previous.turn === data.turn;
        if (!sameTurn || data.closed) bellPending = false;
        fruitState = { ...data };
        if (data.score !== null) fruitScore = data.score;
        else if (sameTurn) {
            fruitState.answer = previous.answer;
            fruitState.tried = previous.tried;
        }
        safeDisplay('fruit-bell-score-box', isAdmin ? 'none' : 'inline');
        safeText('fruit-bell-score', `${fruitScore}점`);
        safeText('fruit-bell-progress', roundLabel(data));
        showFruitSeats(data.cards, data.seat, data.winningFruits);
        if (data.closed) {
            const names = [...new Set(data.cards.filter(card => card && data.winningFruits.includes(card.fruit)).map(card => card.name))];
            const solution = names.length ? `${names.join('·')} ${names.length > 1 ? '각각 ' : ''}5개 · ` : '';
            safeText('fruit-bell-status', `${solution}정답 ${data.correctCount}명. 교사가 다음으로 넘겨요.`);
        } else if (fruitState.answer) safeText('fruit-bell-status', answerLabel(fruitState.answer));
        else if (data.endsAt !== null) safeText('fruit-bell-status', '지금 펼쳐진 카드로 종을 칠 수 있어요.');
        else if (fruitState.tried) safeText('fruit-bell-status', '다음 카드가 펼쳐지면 다시 누를 수 있어요.');
        else safeText('fruit-bell-status', `자동 ${data.seat + 1}의 카드가 펼쳐졌어요.`);
        showCountdown('fruit-bell-countdown', data);
        setInputAvailability();
    }

    function startFruitBell(data) {
        if (syncRound('FRUIT_BELL', data)) renderFruitBell(data);
    }

    function drawPictureCard(element, pictures, interactive, solutionId) {
        const sizes = [0.98, 0.76, 1.18, 0.87, 1.07, 0.82, 1.14, 0.91];
        const shift = pictures[0].id;
        const tilt = (shift % 5 - 2) * 0.07;
        const tiles = pictures.map((picture, index) => {
            const tile = document.createElement(interactive ? 'button' : 'span');
            tile.className = 'picture-tile';
            tile.classList.toggle('picture-correct', picture.id === solutionId);
            tile.dataset.pictureId = picture.id;
            tile.setAttribute('aria-label', picture.name);
            const angle = -Math.PI / 2 + (index - 1) * 2 * Math.PI / (pictures.length - 1) + tilt;
            const radius = index === 0 ? 0 : 31;
            tile.style.left = `${50 + Math.cos(angle) * radius}%`;
            tile.style.top = `${50 + Math.sin(angle) * radius}%`;
            tile.style.setProperty('--picture-angle', `${(picture.id * 3 + index * 5) % 35 - 17}deg`);
            tile.style.setProperty('--picture-scale', sizes[(index + shift) % sizes.length]);
            const icon = document.createElement('span');
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = picture.icon;
            tile.appendChild(icon);
            if (interactive) {
                tile.type = 'button';
                tile.addEventListener('click', () => {
                    if (picturePending || !acceptsAnswer(pictureState)) return;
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
        drawPictureCard($('picture-match-target'), data.targetCard, false, data.answer?.pictureId);
        drawPictureCard(own, data.ownCard, !isAdmin, data.answer?.pictureId);
        safeText('picture-match-progress', roundLabel(data));
        safeDisplay('picture-match-score-box', isAdmin ? 'none' : 'inline');
        safeText('picture-match-score', `${pictureScore}점`);
        safeText('picture-match-own-label', isAdmin ? '학생 카드' : '내 카드');
        safeText('picture-match-status', data.answer ? answerLabel(data.answer) : '');
        showCountdown('picture-match-countdown', data);
        setInputAvailability();
        if (restoreKeyboardFocus && acceptsAnswer(data)) own.querySelector('button')?.focus({ preventScroll: true });
    }

    function startPictureMatch(data) {
        if (syncRound('PICTURE_MATCH', data)) renderPictureMatch(data);
    }

    function bind() {
        for (const [id, event] of [
            ['fruit-bell-seat-count', 'setFruitBellSeats'],
            ['fruit-bell-round-count', 'setFruitBellRounds'],
            ['fruit-bell-advance-mode', 'setFruitBellAdvanceMode'],
            ['picture-match-round-count', 'setPictureMatchRounds'],
            ['picture-match-seconds', 'setPictureMatchSeconds']
        ]) {
            $(id).addEventListener('change', input => {
                if (isAdmin && socket.connected) socket.emit(event, input.target.value);
            });
        }
        $('fruit-bell-ring').addEventListener('click', () => {
            if (!acceptsAnswer(fruitState) || fruitState.tried || bellPending) return;
            if (sendPlay('fruitBellRing', fruitState.turn)) {
                bellPending = true;
                setInputAvailability();
            }
        });
        socket.on('fruitBellState', startFruitBell);
        socket.on('fruitBellFeedback', data => {
            if (fruitState?.roundId !== data.roundId || fruitState.turn !== data.turn || currentMode() !== 'FRUIT_BELL') return;
            fruitState.answer = data.answer;
            fruitState.tried = !data.answer;
            fruitScore = data.score;
            bellPending = false;
            safeText('fruit-bell-score', `${fruitScore}점`);
            safeText('fruit-bell-status', data.answer ? answerLabel(data.answer) : '정확히 5개인 과일이 없어요. −1점');
            setInputAvailability();
        });
        socket.on('pictureMatchState', startPictureMatch);
        socket.on('pictureMatchScore', data => {
            if (pictureState?.roundId !== data.roundId) return;
            pictureState.answer = data.answer;
            picturePending = false;
            pictureScore = data.score;
            safeText('picture-match-score', `${pictureScore}점`);
            document.querySelectorAll('.picture-match-circle .picture-tile').forEach(tile => {
                tile.classList.remove('picture-wrong');
                tile.classList.toggle('picture-correct', Number(tile.dataset.pictureId) === data.answer.pictureId);
            });
            safeText('picture-match-status', answerLabel(data.answer));
            setInputAvailability();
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
