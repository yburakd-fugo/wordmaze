/**
 * LevelValidator - Validates that a generated level segment is solvable.
 * Uses BFS from start to exit, respecting edge-based walls.
 */
const LevelValidator = (() => {
    const COLS = 8;

    /** Normalize a wall key (must match ProceduralLevelGenerator/GridManager format). */
    function wallKey(r1, c1, r2, c2) {
        if (r1 < r2 || (r1 === r2 && c1 < c2)) return `${r1},${c1}-${r2},${c2}`;
        return `${r2},${c2}-${r1},${c1}`;
    }

    /**
     * Validate that a segment is solvable.
     * @param {object} segmentData - { rows, tiles, walls, start, exit }
     * @returns {{ valid: boolean, reason: string }}
     */
    function validate(segmentData) {
        const { rows, walls, start, exit } = segmentData;

        if (!start || !exit) {
            return { valid: false, reason: 'missing start or exit' };
        }

        // Build wall set for O(1) lookup
        const wallSet = new Set(walls || []);

        // BFS from start to exit
        const visited = new Set();
        const queue = [`${start.row},${start.col}`];
        visited.add(queue[0]);

        const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const targetKey = `${exit.row},${exit.col}`;

        while (queue.length > 0) {
            const current = queue.shift();
            if (current === targetKey) {
                return { valid: true, reason: 'ok' };
            }

            const [cr, cc] = current.split(',').map(Number);

            for (const [dr, dc] of directions) {
                const nr = cr + dr;
                const nc = cc + dc;
                const nKey = `${nr},${nc}`;

                if (nr < 0 || nr >= rows || nc < 0 || nc >= COLS) continue;
                if (visited.has(nKey)) continue;

                // Check if there's a wall between current and neighbor
                const wKey = wallKey(cr, cc, nr, nc);
                if (wallSet.has(wKey)) continue;

                visited.add(nKey);
                queue.push(nKey);
            }
        }

        return { valid: false, reason: 'exit unreachable from start' };
    }

    return { validate };
})();
