const shuffled = require('./shuffle');

const COLORS = [0, 1, 2, 3, 4];
const GRID_SIDE = 5;
const FAMILIES = [
    { scenes: ['train', 'garden'], columns: [[1, 1, 1, 1, 1]] },
    { scenes: ['animals', 'sea'], columns: [[5]] },
    { scenes: ['people', 'robots'], columns: [[2, 3], [3, 2], [3, 1, 1], [1, 3, 1], [1, 1, 3], [2, 2, 1], [2, 1, 2], [1, 2, 2]] }
];

function permutations(colors) {
    if (!colors.length) return [[]];
    return colors.flatMap(color => permutations(colors.filter(item => item !== color)).map(rest => [color, ...rest]));
}

const ORDERS = permutations(COLORS);

function cardPool({ scenes, columns }) {
    const cards = columns.flatMap(heights => {
        const floor = Math.max(...heights) - 1;
        const cells = heights.flatMap((height, x) => Array.from({ length: height }, (_, level) => [x, floor - level]));
        return ORDERS.map(order => COLORS.map(color => cells[order.indexOf(color)]));
    });
    return { cards: shuffled(cards), scenes: shuffled(scenes), nextScene: 0 };
}

function makeDeck({ rounds }) {
    const pools = shuffled(FAMILIES).map(cardPool);
    const deck = [];
    while (deck.length < rounds) {
        const available = pools.filter(pool => pool.cards.length);
        if (!available.length) break;
        for (const pool of available) {
            if (deck.length >= rounds) break;
            const positions = pool.cards.pop();
            const scene = pool.scenes[pool.nextScene];
            pool.nextScene = (pool.nextScene + 1) % pool.scenes.length;
            deck.push({ prompt: { positions, scene }, solution: positions });
        }
    }
    return deck;
}

function isSolution(prompt, placement) {
    if (!Array.isArray(placement) || placement.length !== COLORS.length) return false;
    const seen = new Set();
    for (const cell of placement) {
        if (!Array.isArray(cell) || cell.length !== 2 ||
            !cell.every(axis => Number.isInteger(axis) && axis >= 0 && axis < GRID_SIDE)) return false;
        const key = cell.join(',');
        if (seen.has(key)) return false;
        seen.add(key);
    }
    // The picture fixes each color's offset, while the player chooses the pattern's origin.
    const dx = placement[0][0] - prompt.positions[0][0];
    const dy = placement[0][1] - prompt.positions[0][1];
    return prompt.positions.every(([x, y], color) => placement[color][0] === x + dx && placement[color][1] === y + dy);
}

module.exports = { makeDeck, isSolution };
