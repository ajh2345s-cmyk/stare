function makeCupBoard(work, prompt, actions) {
    const { colors, marks, node, attachDrag } = assemblyInput;
    const side = 5;
    const sceneTitles = {
        train: '알록달록 기차', animals: '숲속 친구들', people: '축제 무대',
        garden: '꽃 정원', sea: '바닷속 친구들', robots: '우주 로봇'
    };
    const stage = work.querySelector('.cup-stage');
    const card = work.querySelector('.cup-card');
    const clue = work.querySelector('.cup-clue');
    const grid = work.querySelector('.cup-grid');
    const tray = work.querySelector('.cup-tray');
    const bell = work.querySelector('.cup-submit');
    let positions = marks.map(() => null);
    let selected = null;
    let preview = null;

    card.dataset.scene = prompt.scene;
    if (['garden', 'sea', 'robots'].includes(prompt.scene)) card.dataset.art = 'extra';
    const columns = Math.max(...prompt.positions.map(([x]) => x)) + 1;
    const rows = Math.max(...prompt.positions.map(([, y]) => y)) + 1;
    stage.dataset.layout = rows === 1 ? 'row' : columns === 1 ? 'stack' : 'mixed';
    work.querySelector('.cup-card-title').textContent = sceneTitles[prompt.scene];
    clue.style.setProperty('--clue-columns', columns);
    clue.style.setProperty('--clue-rows', rows);
    prompt.positions.forEach(([x, y], color) => {
        const figure = node('div', 'cup-clue-figure', colors[color] + ' · ' + (y + 1) + '행 ' + (x + 1) + '열');
        figure.dataset.tint = color;
        figure.style.gridColumnStart = x + 1;
        figure.style.gridRowStart = y + 1;
        const character = node('span', 'cup-character');
        character.dataset.color = color;
        character.setAttribute('aria-hidden', 'true');
        const mark = node('span', 'cup-clue-mark');
        mark.textContent = marks[color];
        mark.setAttribute('aria-hidden', 'true');
        figure.append(character, mark);
        clue.appendChild(figure);
    });

    function cup(color) {
        const icon = node('span', 'cup-token');
        icon.dataset.tint = color;
        icon.setAttribute('aria-hidden', 'true');
        const symbol = node('span', 'cup-symbol');
        symbol.textContent = marks[color];
        icon.appendChild(symbol);
        return icon;
    }

    function cupAt(x, y) {
        return positions.findIndex(position => position && position[0] === x && position[1] === y);
    }

    const cells = Array.from({ length: side * side }, (_, index) => {
        const x = index % side;
        const y = Math.floor(index / side);
        const cell = node('button', 'cup-cell');
        cell.dataset.x = x;
        cell.dataset.y = y;
        cell.style.zIndex = side - y;
        cell.addEventListener('click', () => {
            if (!actions.enabled()) return;
            const occupant = cupAt(x, y);
            if (selected === null) {
                selected = occupant < 0 ? null : occupant;
                actions.paint();
            } else if (occupant === selected) {
                selected = null;
                actions.paint();
            } else place(selected, x, y);
        });
        grid.appendChild(cell);
        return cell;
    });

    const reserve = marks.map((_, color) => {
        const button = node('button', 'cup-reserve');
        button.dataset.reserve = color;
        button.appendChild(cup(color));
        button.addEventListener('click', () => {
            if (!actions.enabled()) return;
            if (positions[color]) returnCup(color);
            else {
                selected = selected === color ? null : color;
                actions.paint();
            }
        });
        tray.appendChild(button);
        return button;
    });

    function load(value) {
        positions = marks.map(() => null);
        if (Array.isArray(value) && value.length === marks.length) {
            value.forEach((position, color) => {
                if (Array.isArray(position) && position.length === 2 &&
                    position.every(axis => Number.isInteger(axis) && axis >= 0 && axis < side) &&
                    cupAt(...position) < 0) positions[color] = position;
            });
        }
        selected = null;
    }

    function paint(interactive) {
        for (const cell of cells) {
            const x = Number(cell.dataset.x);
            const y = Number(cell.dataset.y);
            const color = cupAt(x, y);
            const occupied = color >= 0;
            cell.disabled = !interactive;
            cell.classList.toggle('is-selected', occupied && color === selected && interactive);
            cell.toggleAttribute('data-nested', occupied && cupAt(x, y + 1) >= 0);
            const label = (y + 1) + '행 ' + (x + 1) + '열 ';
            cell.setAttribute('aria-label', label + (occupied ? colors[color] + ' 컵' : '빈칸'));
            if (occupied) {
                if (cell.dataset.cup !== String(color)) cell.replaceChildren(cup(color));
                cell.dataset.cup = color;
            } else if (cell.dataset.cup !== undefined) {
                cell.replaceChildren();
                delete cell.dataset.cup;
            }
        }
        reserve.forEach((button, color) => {
            const placed = !!positions[color];
            button.toggleAttribute('data-placed', placed);
            button.setAttribute('aria-label', colors[color] + (placed ? ' 컵 보관대로 빼기' : ' 컵 고르기'));
            button.setAttribute('aria-pressed', selected === color && interactive);
            button.disabled = !interactive;
        });
        bell.disabled = !interactive || !complete();
    }

    function place(color, x, y) {
        const occupant = cupAt(x, y);
        if (occupant >= 0 && occupant !== color) positions[occupant] = positions[color];
        positions[color] = [x, y];
        selected = null;
        actions.changed();
    }

    function returnCup(color) {
        if (!positions[color]) return;
        positions[color] = null;
        selected = color;
        actions.changed();
    }

    function complete() {
        return positions.every(position => position !== null);
    }

    function clearPreview() {
        preview?.classList.remove('is-preview');
        preview = null;
    }

    bell.addEventListener('click', actions.submit);
    attachDrag(stage, {
        enabled: actions.enabled,
        pick(event) {
            const source = event.target.closest('[data-cup], [data-reserve]:not([data-placed])');
            return source ? { color: Number(source.dataset.cup ?? source.dataset.reserve) } : null;
        },
        makeGhost: item => cup(item.color),
        move(_, ghost, event, target) {
            ghost.style.left = event.clientX + 'px';
            ghost.style.top = event.clientY + 'px';
            clearPreview();
            preview = target?.closest('.cup-cell');
            preview?.classList.add('is-preview');
        },
        drop(item, _, target) {
            const cell = target?.closest('.cup-cell');
            if (cell) place(item.color, Number(cell.dataset.x), Number(cell.dataset.y));
            else if (target?.closest('.cup-tray')) returnCup(item.color);
        },
        clearPreview
    });

    return { load, restoreDraft: load, paint, value: () => positions, draft: () => positions, complete };
}
