const shuffled = require('./shuffle');

const COLORS = [0, 1, 2, 3, 4];
const SCENES = { ROW: ['train', 'flags', 'boats'], STACK: ['tower', 'lanterns', 'planets'] };

function permutations(colors) {
    if (!colors.length) return [[]];
    return colors.flatMap(color => permutations(colors.filter(item => item !== color)).map(rest => [color, ...rest]));
}

const ORDERS = permutations(COLORS);

function makeDeck({ rounds, direction }) {
    const directions = direction === 'MIX' ? ['ROW', 'STACK'] : [direction];
    const deck = shuffled(directions.flatMap(layout => ORDERS.map(order => ({ layout, order }))));
    return deck.slice(0, rounds).map((solution, index) => {
        const scenes = SCENES[solution.layout];
        return { prompt: { ...solution, scene: scenes[index % scenes.length] }, solution };
    });
}

function isSolution(prompt, placement) {
    return !!placement && placement.layout === prompt.layout && Array.isArray(placement.order) &&
        placement.order.length === COLORS.length && prompt.order.every((color, index) => placement.order[index] === color);
}

module.exports = { makeDeck, isSolution };
