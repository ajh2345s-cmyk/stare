const assemblyGames = (() => {
    const { orient, placedCells, key } = tileGeometry;
    const colors = ['빨강', '노랑', '초록', '파랑', '보라'];
    const marks = ['●', '◆', '▲', '■', '✦'];
    const draftKey = 'classroomAssemblyDraft';
    let view = null;
    let board = null;
    let score = 0;
    let pending = false;
    let timer = null;

    function child(tag, className, label) {
        const node = document.createElement(tag);
        node.className = className;
        if (tag === 'button') node.type = 'button';
        if (label) node.setAttribute('aria-label', label);
        return node;
    }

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
            sessionStorage.setItem(draftKey, JSON.stringify({ round: draftIdentity(), value: board.value() }));
        } catch {}
        announce('');
        if (view.mode === 'TILE_PUZZLE' && board.complete()) submit();
        else setInputAvailability();
    }

    function submit() {
        if (!canEdit() || !board.complete()) return;
        pending = sendPlay('assemblySubmit', board.value());
        if (pending) announce('정답을 확인하고 있어요.');
        setInputAvailability();
    }

    function attachDrag(root, source, ghostFor, preview, drop) {
        let gesture = null;
        let ghost = null;
        let suppressClick = false;
        const targetAt = event => document.elementFromPoint(event.clientX, event.clientY);

        function clear() {
            if (ghost) {
                ghost.remove();
                preview(null, null);
            }
            ghost = null;
            gesture = null;
        }

        root.addEventListener('click', event => {
            if (!suppressClick || !event.isTrusted || event.detail === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            suppressClick = false;
        }, true);
        root.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            clear();
            suppressClick = false;
            if (!canEdit()) return;
            const item = source(event.target);
            const button = event.pointerType === 'touch' ? event.target.closest('button:not(:disabled)') : null;
            if (item || button) gesture = { item, button, id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        });
        root.addEventListener('pointermove', event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            if (!ghost) {
                if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 8) return;
                gesture.moved = true;
                if (!gesture.item) return;
                root.setPointerCapture(event.pointerId);
                ghost = ghostFor(gesture.item);
                ghost.classList.add('assembly-drag-ghost');
                root.appendChild(ghost);
            }
            ghost.style.left = event.clientX + 'px';
            ghost.style.top = event.clientY + 'px';
            preview(gesture.item, targetAt(event));
        });
        root.addEventListener('pointerup', event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            if (ghost) {
                suppressClick = true;
                if (canEdit()) drop(gesture.item, targetAt(event));
            } else if (gesture.button && !gesture.moved && canEdit() && targetAt(event)?.closest('button') === gesture.button) {
                // A tablet can omit the native click when a tap immediately follows a drag.
                suppressClick = true;
                gesture.button.click();
            }
            clear();
        });
        root.addEventListener('pointercancel', event => {
            if (gesture?.id === event.pointerId) clear();
        });
        root.addEventListener('lostpointercapture', event => {
            if (event.target === root && gesture?.id === event.pointerId) clear();
        });
    }

    function miniPiece(piece, pose, index) {
        const figure = child('span', 'tile-mini');
        const cells = orient(piece, pose.turns, pose.flipped);
        const maxX = Math.max(...cells.map(([x]) => x));
        const maxY = Math.max(...cells.map(([, y]) => y));
        figure.style.setProperty('--figure-cols', maxX + 1);
        figure.style.setProperty('--figure-rows', maxY + 1);
        figure.dataset.tint = index;
        figure.setAttribute('aria-hidden', 'true');
        cells.forEach(([x, y], cellIndex) => {
            const square = child('span', 'tile-mini-square');
            square.style.gridColumnStart = x + 1;
            square.style.gridRowStart = y + 1;
            if (cellIndex === 0) square.dataset.anchor = '';
            figure.appendChild(square);
        });
        return figure;
    }

    function tileBoard(work, prompt) {
        const { pieces, width, height, mask } = prompt;
        const stage = work.querySelector('.tile-stage');
        const panel = work.querySelector('.tile-panel');
        const tray = work.querySelector('.tile-tray');
        const rotate = work.querySelector('.tile-turn');
        const flip = work.querySelector('.tile-flip');
        const remove = work.querySelector('.tile-remove');
        const allowed = new Set(mask.map(([x, y]) => key(x, y)));
        const grid = new Map();
        const blankPose = () => ({ x: null, y: null, turns: 0, flipped: false });
        let poses = pieces.map(blankPose);
        let selected = 0;
        let previewed = [];

        panel.style.setProperty('--panel-width', width);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const cellKey = key(x, y);
                if (!allowed.has(cellKey)) {
                    panel.appendChild(child('span', 'tile-gap'));
                    continue;
                }
                const cell = child('button', 'tile-cell');
                cell.dataset.cell = cellKey;
                cell.dataset.x = x;
                cell.dataset.y = y;
                grid.set(cellKey, cell);
                panel.appendChild(cell);
            }
        }

        const buttons = pieces.map((_, index) => {
            const button = child('button', 'tile-piece', colors[index] + ' 조각');
            button.dataset.piece = index;
            button.addEventListener('click', () => {
                selected = index;
                setInputAvailability();
            });
            tray.appendChild(button);
            return button;
        });

        function filledCells(except = null) {
            const filled = new Map();
            poses.forEach((pose, index) => {
                if (pose.x === null || index === except) return;
                for (const [x, y] of placedCells(pieces[index], pose)) filled.set(key(x, y), index);
            });
            return filled;
        }

        function fits(index, pose) {
            const occupied = filledCells(index);
            return placedCells(pieces[index], pose).every(([x, y]) => allowed.has(key(x, y)) && !occupied.has(key(x, y)));
        }

        function load(saved) {
            poses = pieces.map(blankPose);
            if (Array.isArray(saved) && saved.length === pieces.length) {
                saved.forEach((pose, index) => {
                    if (!pose || !Number.isInteger(pose.turns) || pose.turns < 0 || pose.turns > 3 ||
                        typeof pose.flipped !== 'boolean') return;
                    poses[index] = { ...blankPose(), turns: pose.turns, flipped: pose.flipped };
                    if (Number.isInteger(pose.x) && Number.isInteger(pose.y) && fits(index, pose)) {
                        poses[index] = { ...poses[index], x: pose.x, y: pose.y };
                    }
                });
            }
            const next = poses.findIndex(pose => pose.x === null);
            selected = next < 0 ? null : next;
        }

        function paint(interactive) {
            const occupied = filledCells();
            for (const [cellKey, cell] of grid) {
                const occupant = occupied.get(cellKey);
                cell.disabled = !interactive;
                delete cell.dataset.piece;
                delete cell.dataset.tint;
                delete cell.dataset.anchor;
                if (occupant !== undefined) {
                    cell.dataset.piece = occupant;
                    cell.dataset.tint = occupant;
                    if (cellKey === key(poses[occupant].x, poses[occupant].y)) cell.dataset.anchor = '';
                }
                cell.classList.toggle('is-selected', occupant !== undefined && occupant === selected && interactive);
                const position = (Number(cell.dataset.y) + 1) + '행 ' + (Number(cell.dataset.x) + 1) + '열';
                cell.setAttribute('aria-label', occupant === undefined ? position + ' 빈칸' : position + ' ' + colors[occupant] + ' 조각');
            }
            buttons.forEach((button, index) => {
                button.disabled = !interactive;
                button.setAttribute('aria-pressed', index === selected && interactive);
                button.classList.toggle('is-placed', poses[index].x !== null);
                button.replaceChildren(miniPiece(pieces[index], poses[index], index));
            });
            for (const button of [rotate, flip, remove]) button.disabled = !interactive || selected === null;
            if (!remove.disabled) remove.disabled = poses[selected].x === null;
        }

        function place(index, x, y) {
            const pose = { ...poses[index], x, y };
            if (!fits(index, pose)) {
                selected = index;
                announce('빈칸에 맞게 조각을 옮겨 보세요.');
                setInputAvailability();
                return;
            }
            poses[index] = pose;
            const next = poses.findIndex(value => value.x === null);
            selected = next < 0 ? null : next;
            recordEdit();
        }

        function returnPiece(index) {
            poses[index] = { ...poses[index], x: null, y: null };
            selected = index;
            recordEdit();
        }

        function turn(transform) {
            if (!canEdit() || selected === null) return;
            const pose = transform(poses[selected]);
            const movedToTray = pose.x !== null && !fits(selected, pose);
            poses[selected] = movedToTray ? { ...pose, x: null, y: null } : pose;
            recordEdit();
            if (movedToTray) announce('돌린 조각을 다시 놓아 보세요.');
        }

        rotate.addEventListener('click', () => turn(pose => ({ ...pose, turns: (pose.turns + 1) % 4 })));
        flip.addEventListener('click', () => turn(pose => ({ ...pose, flipped: !pose.flipped })));
        remove.addEventListener('click', () => {
            if (canEdit() && selected !== null) returnPiece(selected);
        });
        panel.addEventListener('click', event => {
            const cell = event.target.closest('.tile-cell');
            if (!cell || !canEdit()) return;
            if (cell.dataset.piece !== undefined) {
                selected = Number(cell.dataset.piece);
                setInputAvailability();
            } else if (selected !== null) {
                place(selected, Number(cell.dataset.x), Number(cell.dataset.y));
            }
        });

        attachDrag(stage, target => {
            const node = target.closest('[data-piece]');
            if (!node) return null;
            const index = Number(node.dataset.piece);
            const fromPanel = node.classList.contains('tile-cell');
            return {
                index,
                dx: fromPanel ? Number(node.dataset.x) - poses[index].x : 0,
                dy: fromPanel ? Number(node.dataset.y) - poses[index].y : 0
            };
        }, item => miniPiece(pieces[item.index], poses[item.index], item.index), (item, target) => {
            previewed.forEach(cell => cell.classList.remove('is-preview'));
            previewed = [];
            const cell = target?.closest('.tile-cell');
            if (!item || !cell) return;
            const x = Number(cell.dataset.x) - item.dx;
            const y = Number(cell.dataset.y) - item.dy;
            const pose = { ...poses[item.index], x, y };
            if (fits(item.index, pose)) {
                previewed = placedCells(pieces[item.index], pose).map(([px, py]) => grid.get(key(px, py)));
                previewed.forEach(node => node.classList.add('is-preview'));
            }
        }, (item, target) => {
            const cell = target?.closest('.tile-cell');
            if (cell) place(item.index, Number(cell.dataset.x) - item.dx, Number(cell.dataset.y) - item.dy);
            else if (target?.closest('.tile-tray')) returnPiece(item.index);
        });

        return { load, paint, value: () => poses, complete: () => poses.every(pose => pose.x !== null) };
    }

    function cupIcon(color) {
        const cup = child('span', 'cup-icon');
        cup.dataset.tint = color;
        cup.setAttribute('aria-hidden', 'true');
        cup.textContent = marks[color];
        return cup;
    }

    function cupBoard(work, prompt) {
        const stage = work.querySelector('.cup-stage');
        const comparison = work.querySelector('.cup-comparison');
        const clue = work.querySelector('.cup-clue');
        const slots = work.querySelector('.cup-slots');
        const tray = work.querySelector('.cup-tray');
        const row = work.querySelector('.cup-layout-row');
        const stack = work.querySelector('.cup-layout-stack');
        const remove = work.querySelector('.cup-remove');
        const bell = work.querySelector('.cup-submit');
        let layout = 'ROW';
        let order = colors.map(() => null);
        let selected = null;
        let highlighted = null;

        clue.dataset.scene = prompt.scene;
        clue.dataset.layout = prompt.layout;
        comparison.dataset.cardLayout = prompt.layout;
        const direction = prompt.layout === 'ROW' ? '왼쪽에서 오른쪽' : '위에서 아래';
        work.querySelector('.cup-clue-direction').textContent = direction;
        clue.setAttribute('aria-label', direction + ' ' + prompt.order.map(color => colors[color]).join(', '));
        clue.replaceChildren(...prompt.order.map(color => {
            const shape = child('span', 'cup-clue-shape');
            shape.dataset.tint = color;
            shape.textContent = marks[color];
            return shape;
        }));

        const slotButtons = colors.map((_, index) => {
            const button = child('button', 'cup-slot');
            button.dataset.slot = index;
            button.addEventListener('click', () => {
                if (!canEdit()) return;
                if (selected === null) {
                    selected = order[index];
                    setInputAvailability();
                } else {
                    place(selected, index);
                }
            });
            slots.appendChild(button);
            return button;
        });
        const trayButtons = colors.map((color, index) => {
            const button = child('button', 'cup-reserve', color + ' 컵');
            button.dataset.cup = index;
            button.appendChild(cupIcon(index));
            button.addEventListener('click', () => {
                selected = index;
                setInputAvailability();
            });
            tray.appendChild(button);
            return button;
        });

        function load(value) {
            layout = value?.layout === 'STACK' ? 'STACK' : 'ROW';
            const used = new Set();
            order = colors.map((_, index) => {
                const color = value?.order?.[index];
                if (!Number.isInteger(color) || color < 0 || color >= colors.length || used.has(color)) return null;
                used.add(color);
                return color;
            });
            selected = null;
        }

        const complete = () => order.every(color => color !== null);

        function paint(interactive) {
            comparison.dataset.workLayout = layout;
            slots.dataset.layout = layout;
            for (let index = 0; index < slotButtons.length; index++) {
                const button = slotButtons[index];
                const color = order[index];
                button.disabled = !interactive;
                if (color === null) delete button.dataset.cup;
                else button.dataset.cup = color;
                button.classList.toggle('is-selected', color !== null && color === selected && interactive);
                button.setAttribute('aria-label', (index + 1) + '번 자리 ' + (color === null ? '빈칸' : colors[color] + ' 컵'));
                if (color === null) button.textContent = index + 1;
                else button.replaceChildren(cupIcon(color));
            }
            trayButtons.forEach((button, color) => {
                const used = order.includes(color);
                button.disabled = used || !interactive;
                button.classList.toggle('is-placed', used);
                button.setAttribute('aria-pressed', !used && selected === color && interactive);
            });
            row.disabled = stack.disabled = !interactive;
            row.setAttribute('aria-pressed', layout === 'ROW');
            stack.setAttribute('aria-pressed', layout === 'STACK');
            remove.disabled = !interactive || selected === null || !order.includes(selected);
            bell.disabled = !interactive || !complete();
        }

        function place(color, slot) {
            const from = order.indexOf(color);
            if (from >= 0) order[from] = order[slot];
            order[slot] = color;
            selected = null;
            recordEdit();
        }

        function returnCup(color) {
            const from = order.indexOf(color);
            if (from < 0) return;
            order[from] = null;
            selected = color;
            recordEdit();
        }

        function changeLayout(next) {
            if (!canEdit()) return;
            layout = next;
            recordEdit();
        }

        row.addEventListener('click', () => changeLayout('ROW'));
        stack.addEventListener('click', () => changeLayout('STACK'));
        remove.addEventListener('click', () => {
            if (canEdit() && selected !== null) returnCup(selected);
        });
        bell.addEventListener('click', submit);
        attachDrag(stage, target => {
            const cup = target.closest('[data-cup]');
            return cup ? { color: Number(cup.dataset.cup) } : null;
        }, item => cupIcon(item.color), (_, target) => {
            highlighted?.classList.remove('is-preview');
            highlighted = target?.closest('.cup-slot');
            highlighted?.classList.add('is-preview');
        }, (item, target) => {
            const slot = target?.closest('.cup-slot');
            if (slot) place(item.color, Number(slot.dataset.slot));
            else if (target?.closest('.cup-tray')) returnCup(item.color);
        });

        return { load, paint, value: () => ({ layout, order }), complete };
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

    function showAnswer() {
        const { answer, closed, correctCount, mode } = view;
        const label = answer ? answer.place + '번째 정답! +' + answer.points + '점' : '';
        if (closed) {
            const solution = mode === 'TILE_PUZZLE' && !answer ? '예시 풀이' : '';
            announce([label, solution, '정답 ' + correctCount + '명'].filter(Boolean).join(' · '));
        } else announce(label);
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
            board = (tileMode ? tileBoard : cupBoard)(work, view.prompt);
            if (isAdmin) work.querySelectorAll('[data-assembly-action]').forEach(node => { node.hidden = true; });
            work.closest('.assembly-game').classList.toggle('assembly-teacher', isAdmin);
            board.load(view.submission ?? view.solution ?? (!isAdmin ? readDraft() : null));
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
