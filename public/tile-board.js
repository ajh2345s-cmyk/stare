function makeTileBoard(work, prompt, actions) {
    const { orient, placedCells, key, isSolution } = tileGeometry;
    const { colors, node, attachDrag } = assemblyInput;
    const { pieces, required, width, height, mask, scene } = prompt;
    const stage = work.querySelector('.tile-stage');
    const table = work.querySelector('.tile-table');
    const card = work.querySelector('.tile-card');
    const panel = work.querySelector('.tile-panel');
    const rack = work.querySelector('.tile-tray');
    const layer = work.querySelector('.tile-pieces');
    const controls = work.querySelector('.tile-piece-actions');
    const rotate = controls.querySelector('.tile-turn');
    const flip = controls.querySelector('.tile-flip');
    const allowed = new Set(mask.map(([x, y]) => key(x, y)));
    const needed = new Set(required);
    const snapReach = 0.64;
    const pieceHint = '카드 위에 표시된 조각을 골라요.';
    const placementHint = '빈칸의 모양에 맞춰 다시 놓아 보세요.';
    const cells = new Map();
    const shapes = new Map();
    const initial = () => ({ turns: 0, flipped: false, pose: null, loose: null });
    let items = pieces.map(initial);
    let selected = null;
    let preview = [];

    card.dataset.scene = scene;
    table.style.setProperty('--puzzle-columns', width);
    table.style.setProperty('--puzzle-rows', height);

    function geometry(index, state) {
        const shapeKey = [index, state.turns, Number(state.flipped)].join('/');
        if (shapes.has(shapeKey)) return shapes.get(shapeKey);
        const oriented = orient(pieces[index], state.turns, state.flipped);
        const columns = Math.max(...oriented.map(([x]) => x)) + 1;
        const rows = Math.max(...oriented.map(([, y]) => y)) + 1;
        const occupied = new Set(oriented.map(([x, y]) => key(x, y)));
        const edges = new Map();
        for (const [x, y] of oriented) {
            if (!occupied.has(key(x, y - 1))) edges.set(key(x, y), [x + 1, y]);
            if (!occupied.has(key(x + 1, y))) edges.set(key(x + 1, y), [x + 1, y + 1]);
            if (!occupied.has(key(x, y + 1))) edges.set(key(x + 1, y + 1), [x, y + 1]);
            if (!occupied.has(key(x - 1, y))) edges.set(key(x, y + 1), [x, y]);
        }
        const points = [];
        let vertex = oriented[0];
        for (let edge = 0; edge < edges.size; edge++) {
            points.push((vertex[0] / columns * 100) + '% ' + (vertex[1] / rows * 100) + '%');
            vertex = edges.get(key(...vertex));
        }
        const result = { columns, rows, cells: oriented, anchor: oriented[0], outline: 'polygon(' + points.join(',') + ')' };
        shapes.set(shapeKey, result);
        return result;
    }

    function figureFor(index) {
        const figure = node('span', 'poly-figure');
        figure.dataset.tint = index;
        figure.setAttribute('aria-hidden', 'true');
        return figure;
    }

    function drawFigure(figure, shape) {
        figure.style.setProperty('--fig-cols', shape.columns);
        figure.style.setProperty('--fig-rows', shape.rows);
        figure.style.setProperty('--poly-outline', shape.outline);
    }

    const ruler = work.querySelector('.tile-clue-pieces');
    for (const index of required) {
        const figure = figureFor(index);
        drawFigure(figure, geometry(index, initial()));
        ruler.appendChild(figure);
    }
    ruler.setAttribute('aria-label', required.map(index => colors[index] + ' 조각').join(', '));

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const id = key(x, y);
            if (!allowed.has(id)) {
                panel.appendChild(node('span', 'tile-cutout-gap'));
                continue;
            }
            const cell = node('button', 'tile-cutout', (y + 1) + '행 ' + (x + 1) + '열');
            cell.dataset.cell = id;
            cell.addEventListener('click', () => {
                if (selected === null || !actions.enabled()) return;
                if (!needed.has(selected)) {
                    actions.announce(pieceHint);
                    return;
                }
                const pose = { x, y, turns: items[selected].turns, flipped: items[selected].flipped };
                if (fits(selected, pose)) snap(selected, pose);
                else actions.announce(placementHint);
            });
            cells.set(id, cell);
            panel.appendChild(cell);
        }
    }

    const trayPieces = pieces.map((_, index) => {
        const button = node('button', 'tile-rack-slot', colors[index] + ' 조각');
        const figure = figureFor(index);
        figure.classList.add('rack-piece');
        button.dataset.rack = index;
        button.toggleAttribute('data-needed', needed.has(index));
        button.appendChild(figure);
        button.addEventListener('click', () => {
            if (!actions.enabled()) return;
            if (items[index].pose || items[index].loose) stash(index);
            else select(index);
        });
        rack.appendChild(button);
        return { button, figure };
    });

    const tablePieces = pieces.map((_, index) => {
        const frame = node('div', 'table-piece');
        const button = node('button', 'tile-pick', colors[index] + ' 조각 옮기기');
        const figure = figureFor(index);
        button.dataset.piece = index;
        button.addEventListener('click', () => {
            if (actions.enabled()) select(index);
        });
        frame.append(figure, button);
        frame.hidden = true;
        layer.appendChild(frame);
        return { frame, button, figure };
    });

    function select(index) {
        selected = selected === index ? null : index;
        actions.paint();
    }

    function measure() {
        const tableRect = table.getBoundingClientRect();
        const grid = panel.getBoundingClientRect();
        return { table: tableRect, grid, unit: grid.width / width };
    }

    function frameAt(index, layout, item = items[index]) {
        if (!item.pose && !item.loose) return null;
        const shape = geometry(index, item);
        const w = layout.unit * shape.columns;
        const h = layout.unit * shape.rows;
        if (item.pose) {
            const [anchorX, anchorY] = shape.anchor;
            return { left: layout.grid.left + (item.pose.x - anchorX) * layout.unit,
                top: layout.grid.top + (item.pose.y - anchorY) * layout.unit, width: w, height: h };
        }
        const { table: bounds } = layout;
        const x = item.loose.x * bounds.width - w / 2;
        const y = item.loose.y * bounds.height - h / 2;
        return {
            left: bounds.left + Math.max(0, Math.min(x, bounds.width - w)),
            top: bounds.top + Math.max(0, Math.min(y, bounds.height - h)), width: w, height: h
        };
    }

    function fits(index, pose) {
        if (!needed.has(index)) return false;
        const taken = new Set();
        items.forEach((item, other) => {
            if (other === index || !item.pose) return;
            for (const cell of placedCells(pieces[other], item.pose)) taken.add(key(...cell));
        });
        return placedCells(pieces[index], pose).every(cell => {
            const id = key(...cell);
            return allowed.has(id) && !taken.has(id);
        });
    }

    function nearbyPose(index, state, layout, left, top) {
        if (!needed.has(index)) return null;
        const [anchorX, anchorY] = geometry(index, state).anchor;
        const offsetX = (left - layout.grid.left) / layout.unit;
        const offsetY = (top - layout.grid.top) / layout.unit;
        let nearest = null;
        let distance = Infinity;
        for (let y = Math.ceil(offsetY - snapReach); y <= Math.floor(offsetY + snapReach); y++) {
            for (let x = Math.ceil(offsetX - snapReach); x <= Math.floor(offsetX + snapReach); x++) {
                const delta = Math.hypot(x - offsetX, y - offsetY);
                const pose = { x: x + anchorX, y: y + anchorY, turns: state.turns, flipped: state.flipped };
                if (delta < distance && fits(index, pose)) {
                    nearest = pose;
                    distance = delta;
                }
            }
        }
        return nearest;
    }

    function coversCutout(index, item, frame, layout) {
        const offsetX = (frame.left - layout.grid.left) / layout.unit;
        const offsetY = (frame.top - layout.grid.top) / layout.unit;
        return geometry(index, item).cells.some(([x, y]) => mask.some(([cx, cy]) =>
            Math.abs(offsetX + x - cx) < 0.99 && Math.abs(offsetY + y - cy) < 0.99));
    }

    function snap(index, pose) {
        items[index] = { turns: pose.turns, flipped: pose.flipped, pose, loose: null };
        selected = index;
        actions.changed();
    }

    function looseAt(x, y, layout) {
        return {
            x: Math.min(1, Math.max(0, (x - layout.table.left) / layout.table.width)),
            y: Math.min(1, Math.max(0, (y - layout.table.top) / layout.table.height))
        };
    }

    function stash(index) {
        items[index] = { ...items[index], pose: null, loose: null };
        selected = index;
        actions.changed();
    }

    function paint(interactive) {
        const layout = measure();
        if (!layout.unit) return;
        layer.style.setProperty('--poly-unit', layout.unit + 'px');
        items.forEach((item, index) => {
            const shape = geometry(index, item);
            let point = frameAt(index, layout);
            // A resize or an older draft can move a loose piece over the white cells.
            if (point && item.loose && coversCutout(index, item, point, layout)) {
                item.loose = null;
                point = null;
            }
            const rackNode = trayPieces[index];
            const tableNode = tablePieces[index];
            rackNode.button.disabled = !interactive;
            rackNode.button.toggleAttribute('data-on-table', !!point);
            rackNode.button.setAttribute('aria-pressed', !point && selected === index && interactive);
            rackNode.button.setAttribute('aria-label', colors[index] + (point ? ' 조각 보관대로 빼기' : ' 조각'));
            drawFigure(rackNode.figure, shape);
            tableNode.frame.hidden = !point;
            if (!point) return;
            tableNode.button.disabled = !interactive;
            tableNode.button.setAttribute('aria-pressed', selected === index && interactive);
            tableNode.frame.classList.toggle('is-selected', selected === index && interactive);
            tableNode.frame.style.left = (point.left - layout.table.left) + 'px';
            tableNode.frame.style.top = (point.top - layout.table.top) + 'px';
            tableNode.button.style.clipPath = shape.outline;
            drawFigure(tableNode.figure, shape);
        });
        cells.forEach(cell => { cell.disabled = !interactive; });
        positionControls(interactive, layout);
    }

    function positionControls(interactive, layout) {
        controls.hidden = !interactive || selected === null;
        if (controls.hidden) return;
        const bounds = stage.getBoundingClientRect();
        const onTable = frameAt(selected, layout);
        const current = onTable ?? trayPieces[selected].button.getBoundingClientRect();
        const menuWidth = controls.offsetWidth;
        const menuHeight = controls.offsetHeight;
        const top = current.top - bounds.top;
        if (!onTable) {
            const centered = current.left - bounds.left + (current.width - menuWidth) / 2;
            controls.style.left = Math.max(3, Math.min(centered, bounds.width - menuWidth - 3)) + 'px';
            controls.style.top = Math.max(0, top - menuHeight - 4) + 'px';
            return;
        }
        const right = current.left - bounds.left + current.width + 5;
        const left = current.left - bounds.left - menuWidth - 5;
        const beside = right + menuWidth <= bounds.width ? right : left;
        controls.style.left = Math.max(3, Math.min(beside, bounds.width - menuWidth - 3)) + 'px';
        controls.style.top = (beside < 3 ? Math.max(0, top - menuHeight - 4) : Math.max(0, top)) + 'px';
    }

    function transform(change) {
        if (selected === null || !actions.enabled()) return;
        const index = selected;
        const layout = measure();
        const current = frameAt(index, layout);
        const item = items[index];
        const next = change(item);
        let returned = false;
        if (!current || !item.pose) {
            items[index] = next;
            const turned = frameAt(index, layout, next);
            if (turned && next.loose && coversCutout(index, next, turned, layout)) {
                next.loose = null;
                returned = true;
            }
        } else {
            const middleX = current.left + current.width / 2;
            const middleY = current.top + current.height / 2;
            const shape = geometry(index, next);
            const pose = nearbyPose(index, next, layout, middleX - shape.columns * layout.unit / 2,
                middleY - shape.rows * layout.unit / 2);
            items[index] = { ...next, pose, loose: null };
            returned = !pose;
        }
        actions.changed();
        if (returned) actions.announce('돌린 조각을 보관대에서 다시 놓아 보세요.');
    }

    rotate.addEventListener('click', () => transform(item => ({ ...item, turns: (item.turns + 1) % 4 })));
    flip.addEventListener('click', () => transform(item => ({ ...item, flipped: !item.flipped })));

    function validOrientation(value) {
        return value && Number.isInteger(value.turns) && value.turns >= 0 && value.turns < 4 && typeof value.flipped === 'boolean';
    }

    function restoreDraft(saved) {
        items = pieces.map(initial);
        selected = null;
        if (!Array.isArray(saved) || saved.length !== pieces.length) return;
        saved.forEach((item, index) => {
            if (!validOrientation(item)) return;
            const { pose, loose, turns, flipped } = item;
            items[index] = { turns, flipped, pose: null, loose: null };
            if (pose && Number.isInteger(pose.x) && Number.isInteger(pose.y) && pose.x >= 0 && pose.x < width &&
                pose.y >= 0 && pose.y < height && fits(index, { x: pose.x, y: pose.y, turns, flipped })) {
                items[index].pose = { x: pose.x, y: pose.y, turns, flipped };
            } else if (loose && [loose.x, loose.y].every(axis => Number.isFinite(axis) && axis >= 0 && axis <= 1)) {
                items[index].loose = { x: loose.x, y: loose.y };
            }
        });
    }

    function load(value) {
        const saved = Array.isArray(value) ? value.map(pose => pose && { ...pose, pose }) : null;
        restoreDraft(saved);
    }

    function clearPreview() {
        preview.forEach(cell => cell.classList.remove('is-preview'));
        preview = [];
    }

    function dragFrame(item, event) {
        const layout = measure();
        const shape = geometry(item.index, items[item.index]);
        const left = event.clientX - item.dx * layout.unit;
        // Lift a finger-dragged piece just enough to keep its edge visible.
        const top = event.clientY - item.dy * layout.unit - item.lift;
        return { layout, left, top, width: shape.columns * layout.unit, height: shape.rows * layout.unit };
    }

    attachDrag(stage, {
        enabled: actions.enabled,
        pick(event) {
            const source = event.target.closest('[data-piece], [data-rack]:not([data-on-table])');
            if (!source) return null;
            const index = Number(source.dataset.piece ?? source.dataset.rack);
            const shape = geometry(index, items[index]);
            const figure = source.dataset.piece === undefined ? trayPieces[index].figure : tablePieces[index].figure;
            const rect = figure.getBoundingClientRect();
            return {
                index,
                dx: Math.max(0, Math.min(shape.columns, (event.clientX - rect.left) / rect.width * shape.columns)),
                dy: Math.max(0, Math.min(shape.rows, (event.clientY - rect.top) / rect.height * shape.rows)),
                lift: event.pointerType === 'touch' ? 9 : 0
            };
        },
        makeGhost(item) {
            const figure = figureFor(item.index);
            figure.classList.add('tile-drag-figure');
            drawFigure(figure, geometry(item.index, items[item.index]));
            tablePieces[item.index].frame.classList.add('is-being-dragged');
            return figure;
        },
        move(item, ghost, event) {
            const position = dragFrame(item, event);
            ghost.style.setProperty('--poly-unit', position.layout.unit + 'px');
            const pose = nearbyPose(item.index, items[item.index], position.layout, position.left, position.top);
            const { grid, unit } = position.layout;
            const [anchorX, anchorY] = geometry(item.index, items[item.index]).anchor;
            ghost.style.left = (pose ? grid.left + (pose.x - anchorX) * unit : position.left) + 'px';
            ghost.style.top = (pose ? grid.top + (pose.y - anchorY) * unit : position.top) + 'px';
            clearPreview();
            if (!pose) return;
            preview = placedCells(pieces[item.index], pose).map(coordinate => cells.get(key(...coordinate)));
            preview.forEach(cell => cell.classList.add('is-preview'));
        },
        drop(item, event, target) {
            if (target?.closest('.tile-tray')) {
                stash(item.index);
                return;
            }
            const position = dragFrame(item, event);
            const { layout, left, top } = position;
            const { table: bounds } = layout;
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
            const pose = nearbyPose(item.index, items[item.index], layout, left, top);
            if (pose) {
                snap(item.index, pose);
                return;
            }
            const state = { ...items[item.index], pose: null,
                loose: looseAt(left + position.width / 2, top + position.height / 2, layout) };
            selected = item.index;
            if (coversCutout(item.index, state, frameAt(item.index, layout, state), layout)) {
                actions.paint();
                actions.announce(needed.has(item.index) ? placementHint : pieceHint);
                return;
            }
            items[item.index] = state;
            actions.changed();
        },
        clearPreview() {
            clearPreview();
            tablePieces.forEach(({ frame }) => frame.classList.remove('is-being-dragged'));
        }
    });

    const value = () => items.map(item => item.pose);
    return { load, restoreDraft, paint, value, draft: () => items, complete: () => isSolution(prompt, value()) };
}
