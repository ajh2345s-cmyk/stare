const tileGeometry = (() => {
    function normalize(cells) {
        const left = Math.min(...cells.map(([x]) => x));
        const top = Math.min(...cells.map(([, y]) => y));
        return cells.map(([x, y]) => [x - left, y - top]).sort(([ax, ay], [bx, by]) => ay - by || ax - bx);
    }

    function orient(cells, turns, flipped) {
        let result = flipped ? cells.map(([x, y]) => [-x, y]) : cells;
        for (let turn = 0; turn < turns; turn++) result = result.map(([x, y]) => [-y, x]);
        return normalize(result);
    }

    function placedCells(piece, pose) {
        const cells = orient(piece, pose.turns, pose.flipped);
        const [anchorX, anchorY] = cells[0];
        return cells.map(([x, y]) => [x + pose.x - anchorX, y + pose.y - anchorY]);
    }

    const key = (x, y) => `${x},${y}`;

    return { normalize, orient, placedCells, key };
})();

if (typeof module !== 'undefined') module.exports = tileGeometry;
