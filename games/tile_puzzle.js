const { normalize, orient, placedCells, key } = require('../public/tile-geometry');
const shuffled = require('./shuffle');

const MAX_SIDE = 6;
const PANELS_PER_LEVEL = 96;
const SHAPES = {
    2: [[[0, 0], [1, 0]]],
    3: [[[0, 0], [1, 0], [2, 0]], [[0, 0], [0, 1], [1, 1]]],
    4: [
        [[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [2, 0], [1, 1]],
        [[0, 0], [1, 0], [2, 0], [0, 1]], [[0, 0], [1, 0], [1, 1], [2, 1]]
    ],
    5: [
        [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1]], [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]],
        [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]], [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]
    ]
};
const CELL_COUNTS = { 3: [2, 3, 4], 4: [2, 3, 3, 4], 5: [2, 3, 3, 4, 5] };
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const catalogues = new Map();

function orientations(piece, allowFlip) {
    const distinct = new Map();
    for (const flipped of allowFlip ? [false, true] : [false]) {
        for (let turns = 0; turns < 4; turns++) {
            const cells = orient(piece, turns, flipped);
            const signature = cells.map(([x, y]) => key(x, y)).join(';');
            if (!distinct.has(signature)) distinct.set(signature, { cells, turns, flipped, signature });
        }
    }
    return [...distinct.values()];
}

function assemblePanel(pieces, pick) {
    const occupied = new Set();
    const placements = Array(pieces.length);
    const largestFirst = pieces.map((cells, index) => ({ cells, index })).sort((a, b) => b.cells.length - a.cells.length);
    for (const { cells, index } of largestFirst) {
        const choices = [];
        for (const shape of orientations(cells, pieces.length > 3)) {
            const { turns, flipped } = shape;
            const [anchorX, anchorY] = shape.cells[0];
            const maxX = Math.max(...shape.cells.map(([x]) => x));
            const maxY = Math.max(...shape.cells.map(([, y]) => y));
            for (let y = 0; y < MAX_SIDE - maxY; y++) {
                for (let x = 0; x < MAX_SIDE - maxX; x++) {
                    if (shape.cells.some(([dx, dy]) => occupied.has(key(x + dx, y + dy)))) continue;
                    if (occupied.size && !shape.cells.some(([dx, dy]) => NEIGHBORS.some(([nx, ny]) =>
                        occupied.has(key(x + dx + nx, y + dy + ny))))) continue;
                    choices.push({ x: x + anchorX, y: y + anchorY, turns, flipped });
                }
            }
        }
        if (!choices.length) return null;
        const pose = pick(choices);
        placements[index] = pose;
        for (const [x, y] of placedCells(cells, pose)) occupied.add(key(x, y));
    }

    const coordinates = [...occupied].map(cell => cell.split(',').map(Number));
    const left = Math.min(...coordinates.map(([x]) => x));
    const top = Math.min(...coordinates.map(([, y]) => y));
    const mask = normalize(coordinates);
    const width = Math.max(...mask.map(([x]) => x)) + 1;
    const height = Math.max(...mask.map(([, y]) => y)) + 1;
    if (Math.min(width, height) < 2) return null;
    return {
        prompt: { width, height, mask, pieces },
        solution: placements.map(pose => ({ ...pose, x: pose.x - left, y: pose.y - top }))
    };
}

function panelCatalogue(pieceCount) {
    if (catalogues.has(pieceCount)) return catalogues.get(pieceCount);
    let seed = 14629 + pieceCount;
    const pick = values => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return values[Math.floor(seed / 4294967296 * values.length)];
    };
    const seen = new Set();
    const panels = [];
    // Place the pieces first so every resulting board has a working solution.
    for (let attempt = 0; attempt < PANELS_PER_LEVEL * 20 && panels.length < PANELS_PER_LEVEL; attempt++) {
        const pieces = CELL_COUNTS[pieceCount].map(size => pick(SHAPES[size]));
        if (pieces.length !== new Set(pieces).size) continue;
        const panel = assemblePanel(pieces, pick);
        if (!panel) continue;
        const silhouette = orientations(panel.prompt.mask, true).map(shape => shape.signature).sort()[0];
        if (seen.has(silhouette)) continue;
        seen.add(silhouette);
        panels.push(panel);
    }
    catalogues.set(pieceCount, panels);
    return panels;
}

function makeDeck({ rounds, pieceCount }) {
    return shuffled(panelCatalogue(pieceCount)).slice(0, rounds);
}

function isSolution(panel, placements) {
    const { pieces, mask, width, height } = panel;
    if (!Array.isArray(placements) || placements.length !== pieces.length) return false;
    const remaining = new Set(mask.map(([x, y]) => key(x, y)));
    for (let index = 0; index < pieces.length; index++) {
        const pose = placements[index];
        if (!pose || !Number.isInteger(pose.x) || !Number.isInteger(pose.y) || pose.x < 0 || pose.x >= width ||
            pose.y < 0 || pose.y >= height || !Number.isInteger(pose.turns) || pose.turns < 0 || pose.turns > 3 ||
            typeof pose.flipped !== 'boolean') return false;
        for (const [x, y] of placedCells(pieces[index], pose)) {
            if (!remaining.delete(key(x, y))) return false;
        }
    }
    return remaining.size === 0;
}

module.exports = { makeDeck, isSolution };
