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

    function isSolution(panel, placements) {
        const { pieces, required, mask, width, height } = panel;
        if (!Array.isArray(placements) || placements.length !== pieces.length) return false;
        if (placements.some((pose, index) => pose !== null && !required.includes(index))) return false;
        const remaining = new Set(mask.map(([x, y]) => key(x, y)));
        for (const index of required) {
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

    return { normalize, orient, placedCells, key, isSolution };
})();

if (typeof module !== 'undefined') module.exports = tileGeometry;
