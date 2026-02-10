/**
 * ProceduralLevelGenerator - Generates playable maze segments algorithmically.
 *
 * Uses edge-based walls: all cells have letters, walls are borders between cells.
 * Algorithm:
 *  1. Build word path through grid
 *  2. Start with ALL internal walls
 *  3. Carve passages along word path
 *  4. Use randomized Prim's to extend maze until EVERY cell is reachable
 *  Result: a proper maze where every tile is accessible but walls create corridors.
 */
const ProceduralLevelGenerator = (() => {
    const COLS = 8;
    const TR_FREQ = 'AAEEİİLRNKMDSTBUYOÜĞŞÇZHVPFJÖ';
    const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    function randomLetter() {
        return TR_FREQ[Math.floor(Math.random() * TR_FREQ.length)];
    }

    function shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    /** Normalize a wall key so smaller coordinate pair comes first. */
    function wallKey(r1, c1, r2, c2) {
        if (r1 < r2 || (r1 === r2 && c1 < c2)) return `${r1},${c1}-${r2},${c2}`;
        return `${r2},${c2}-${r1},${c1}`;
    }

    /**
     * Build a path of exactly `targetLen` tiles from start to exit
     * using DFS with pruning.
     *
     * Direction priority: wander AWAY from exit early on, then head toward
     * exit in the final stretch. This creates winding, maze-like paths
     * instead of straight lines.
     */
    function buildExactPath(rows, start, exit, targetLen, blocked) {
        const visited = blocked ? new Set(blocked) : new Set();
        const path = [{ ...start }];
        visited.add(`${start.row},${start.col}`);

        function dfs() {
            if (path.length === targetLen) {
                const last = path[path.length - 1];
                return last.row === exit.row && last.col === exit.col;
            }

            const current = path[path.length - 1];
            const remaining = targetLen - path.length;
            const distToExit = Math.abs(current.row - exit.row) + Math.abs(current.col - exit.col);

            if (distToExit > remaining) return false;
            if ((remaining - distToExit) % 2 !== 0) return false;

            const dirs = shuffle([[-1, 0], [1, 0], [0, -1], [0, 1]]);

            // Wander phase: in the first 60% of the path, prefer moving AWAY from exit.
            // Converge phase: in the last 40%, prefer moving TOWARD exit.
            const progress = path.length / targetLen;
            if (progress < 0.6) {
                // Sort: farthest from exit first (wander away)
                dirs.sort((a, b) => {
                    const distA = Math.abs(current.row + a[0] - exit.row) + Math.abs(current.col + a[1] - exit.col);
                    const distB = Math.abs(current.row + b[0] - exit.row) + Math.abs(current.col + b[1] - exit.col);
                    return distB - distA;
                });
            } else if (progress > 0.8) {
                // Sort: closest to exit first (converge)
                dirs.sort((a, b) => {
                    const distA = Math.abs(current.row + a[0] - exit.row) + Math.abs(current.col + a[1] - exit.col);
                    const distB = Math.abs(current.row + b[0] - exit.row) + Math.abs(current.col + b[1] - exit.col);
                    return distA - distB;
                });
            }
            // Middle 20%: fully random (already shuffled)

            for (const [dr, dc] of dirs) {
                const nr = current.row + dr;
                const nc = current.col + dc;
                const key = `${nr},${nc}`;

                if (nr >= 0 && nr < rows && nc >= 0 && nc < COLS && !visited.has(key)) {
                    path.push({ row: nr, col: nc });
                    visited.add(key);
                    if (dfs()) return true;
                    path.pop();
                    visited.delete(key);
                }
            }

            return false;
        }

        return dfs() ? path : null;
    }

    /* ==== Word Chaining ==== */

    function selectChainedWords(count, minLen, maxLen) {
        let firstWord = null;
        for (let len = maxLen; len >= minLen; len--) {
            firstWord = DictionaryService.getRandomWordOfLength(len);
            if (firstWord) break;
        }
        if (!firstWord) return null;

        const chain = [firstWord];

        for (let i = 1; i < count; i++) {
            const prevWord = chain[i - 1];
            const lastLetter = prevWord[prevWord.length - 1];

            const candidates = DictionaryService.getSuggestions(lastLetter, 100);
            const filtered = candidates.filter(w => w.length >= minLen && w.length <= maxLen && !chain.includes(w));

            if (filtered.length === 0) {
                const fallback = candidates.filter(w => w.length >= 3 && w.length <= maxLen + 1 && !chain.includes(w));
                if (fallback.length === 0) return chain.length >= 3 ? chain : null;
                chain.push(fallback[Math.floor(Math.random() * fallback.length)]);
            } else {
                chain.push(filtered[Math.floor(Math.random() * filtered.length)]);
            }
        }

        return chain;
    }

    /* ==== Wall Set Operations ==== */

    /** Build a Set containing ALL internal wall edges for a grid. */
    function buildAllWalls(rows) {
        const walls = new Set();
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < COLS; c++) {
                if (c < COLS - 1) walls.add(wallKey(r, c, r, c + 1));
                if (r < rows - 1) walls.add(wallKey(r, c, r + 1, c));
            }
        }
        return walls;
    }

    /** Remove walls along consecutive cells in a path array. */
    function carvePathWalls(walls, path) {
        for (let i = 0; i < path.length - 1; i++) {
            walls.delete(wallKey(path[i].row, path[i].col, path[i + 1].row, path[i + 1].col));
        }
    }

    /* ==== Maze Extension (Randomized Prim's) ==== */

    /**
     * Extend the connected region to include ALL cells in the grid.
     * Uses randomized Prim's algorithm: starts from already-connected cells
     * (the word path) and grows outward, removing one wall at a time to
     * connect each unvisited cell. Creates a spanning tree over unvisited
     * cells, guaranteeing every cell is reachable while keeping plenty of walls.
     *
     * @param {Set} walls - mutable wall set (walls will be removed)
     * @param {Set} connected - "r,c" keys of already-connected cells
     * @param {number} rows - grid row count
     */
    function extendMazeToAllCells(walls, connected, rows) {
        // Collect frontier edges: walls between a connected cell and an unconnected cell
        const frontier = [];

        for (const key of connected) {
            const [r, c] = key.split(',').map(Number);
            for (const [dr, dc] of DIRECTIONS) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < rows && nc >= 0 && nc < COLS && !connected.has(`${nr},${nc}`)) {
                    frontier.push({ r, c, nr, nc });
                }
            }
        }

        // Randomize initial frontier order
        shuffle(frontier);

        while (frontier.length > 0) {
            // Pick a random frontier edge
            const idx = Math.floor(Math.random() * frontier.length);
            const edge = frontier[idx];
            // Swap-remove for O(1)
            frontier[idx] = frontier[frontier.length - 1];
            frontier.pop();

            const nKey = `${edge.nr},${edge.nc}`;

            // Skip if target cell is already connected (stale frontier entry)
            if (connected.has(nKey)) continue;

            // Carve wall and connect the cell
            walls.delete(wallKey(edge.r, edge.c, edge.nr, edge.nc));
            connected.add(nKey);

            // Add new frontier edges from the newly connected cell
            for (const [dr, dc] of DIRECTIONS) {
                const nnr = edge.nr + dr;
                const nnc = edge.nc + dc;
                if (nnr >= 0 && nnr < rows && nnc >= 0 && nnc < COLS && !connected.has(`${nnr},${nnc}`)) {
                    frontier.push({ r: edge.nr, c: edge.nc, nr: nnr, nc: nnc });
                }
            }
        }
    }

    /* ==== Start/Exit Placement ==== */

    /**
     * Pick start and exit positions on opposite corners/edges of the grid.
     * Filters by parity: Manhattan distance must match pathLength parity
     * so buildExactPath can actually find a solution.
     *
     * @param {number} rows - grid row count
     * @param {number} pathLength - required path length (for parity matching)
     * @returns {{ start: {row,col}, exit: {row,col} }}
     */
    function pickStartExitPositions(rows, pathLength) {
        const lastRow = rows - 1;
        const lastCol = COLS - 1;

        // All candidate patterns — opposite corners and edges
        const allPatterns = [
            // Opposite corners
            { start: { row: lastRow, col: 0 },         exit: { row: 0, col: lastCol } },
            { start: { row: lastRow, col: lastCol },    exit: { row: 0, col: 0 } },
            { start: { row: 0, col: 0 },                exit: { row: lastRow, col: lastCol } },
            { start: { row: 0, col: lastCol },           exit: { row: lastRow, col: 0 } },
            // Near-corner offsets
            { start: { row: lastRow, col: 1 },          exit: { row: 0, col: lastCol - 1 } },
            { start: { row: lastRow, col: lastCol - 1 }, exit: { row: 0, col: 1 } },
            { start: { row: lastRow - 1, col: 0 },      exit: { row: 1, col: lastCol } },
            { start: { row: lastRow - 1, col: lastCol }, exit: { row: 1, col: 0 } },
            // Near-corner offsets (other pair)
            { start: { row: lastRow, col: 0 },          exit: { row: 1, col: lastCol } },
            { start: { row: lastRow, col: lastCol },     exit: { row: 1, col: 0 } },
            { start: { row: lastRow - 1, col: 0 },      exit: { row: 0, col: lastCol } },
            { start: { row: lastRow - 1, col: lastCol }, exit: { row: 0, col: 0 } },
            // Opposite edges (left vs right, mid-row)
            { start: { row: Math.floor(rows * 0.75), col: 0 },       exit: { row: Math.floor(rows * 0.25), col: lastCol } },
            { start: { row: Math.floor(rows * 0.75), col: lastCol },  exit: { row: Math.floor(rows * 0.25), col: 0 } },
        ];

        // Filter patterns by parity: (pathLength - manhattanDist) must be even
        const valid = allPatterns.filter(p => {
            const dist = Math.abs(p.start.row - p.exit.row) + Math.abs(p.start.col - p.exit.col);
            return dist <= pathLength && (pathLength - dist) % 2 === 0;
        });

        if (valid.length > 0) {
            return valid[Math.floor(Math.random() * valid.length)];
        }

        // Fallback: pick any corner pair and accept it
        return allPatterns[Math.floor(Math.random() * allPatterns.length)];
    }

    /* ==== Maze Segment Generation ==== */

    function generateMazeSegment(options = {}) {
        const difficulty = options.difficulty || 5;
        const minWordLen = Math.max(3, Math.floor(difficulty / 4) + 2);
        const maxWordLen = Math.min(6, minWordLen + 2);
        const wordCount = Math.min(5, 3 + Math.floor((difficulty - 1) / 3));

        let words = selectChainedWords(wordCount, minWordLen, maxWordLen);
        if (!words || words.length < 3) {
            return generateSingleWordSegment(options);
        }

        // Calculate total path length
        let totalPathLen = words[0].length;
        for (let i = 1; i < words.length; i++) {
            totalPathLen += words[i].length - 1;
        }
        totalPathLen += 1; // exit tile

        // Grid dimensions
        const baseRows = Math.max(10, Math.ceil(totalPathLen * 0.8) + 2);
        const numRows = Math.min(16, baseRows + Math.floor(difficulty / 3));

        // Build the main path with opposite-corner placement
        let path = null;
        let startPos = null;
        let exitPos = null;

        for (let attempt = 0; attempt < 30 && !path; attempt++) {
            const positions = pickStartExitPositions(numRows, totalPathLen);
            startPos = positions.start;
            exitPos = positions.exit;
            path = buildExactPath(numRows, startPos, exitPos, totalPathLen, null);
        }

        if (!path) {
            return generateSingleWordSegment(options);
        }

        // Assign letters along the path from chained words
        const pathLetters = [];
        const wordsUpper = words.map(w => DictionaryService.toUpperTR(w));

        for (let i = 0; i < wordsUpper[0].length; i++) {
            pathLetters.push(wordsUpper[0][i]);
        }
        for (let w = 1; w < wordsUpper.length; w++) {
            for (let i = 1; i < wordsUpper[w].length; i++) {
                pathLetters.push(wordsUpper[w][i]);
            }
        }
        pathLetters.push(''); // exit tile — no letter

        const pathSet = new Set(path.map(p => `${p.row},${p.col}`));
        const actualRows = Math.max(numRows, ...path.map(p => p.row + 1));

        // Build ALL walls, carve word path, then extend maze to all cells
        const walls = buildAllWalls(actualRows);
        carvePathWalls(walls, path);
        const connected = new Set(pathSet);
        extendMazeToAllCells(walls, connected, actualRows);

        // Build tile array — ALL cells get letters
        const tiles = [];
        for (let r = 0; r < actualRows; r++) {
            for (let c = 0; c < COLS; c++) {
                const key = `${r},${c}`;

                if (r === startPos.row && c === startPos.col) {
                    tiles.push({
                        row: r, col: c,
                        letter: pathLetters[0],
                        type: Tile.Type.START,
                    });
                } else if (r === exitPos.row && c === exitPos.col) {
                    tiles.push({
                        row: r, col: c,
                        letter: '',
                        type: Tile.Type.EXIT,
                        meta: { requiredWords: words.length },
                    });
                } else if (pathSet.has(key)) {
                    const pathIdx = path.findIndex(p => p.row === r && p.col === c);
                    tiles.push({
                        row: r, col: c,
                        letter: pathLetters[pathIdx],
                        type: Tile.Type.NORMAL,
                    });
                } else {
                    tiles.push({
                        row: r, col: c,
                        letter: randomLetter(),
                        type: Tile.Type.NORMAL,
                    });
                }
            }
        }

        // Place cracked tiles on inner path
        const crackedCount = difficulty >= 3 ? Math.floor(difficulty / 4) : 0;
        if (crackedCount > 0) {
            const innerPath = path.slice(1, -1);
            const shuffledInner = shuffle([...innerPath]);
            let placed = 0;
            for (let i = 0; i < shuffledInner.length && placed < crackedCount; i++) {
                const tile = tiles.find(t => t.row === shuffledInner[i].row && t.col === shuffledInner[i].col);
                if (tile && tile.type === Tile.Type.NORMAL) {
                    tile.type = Tile.Type.CRACKED;
                    tile.meta = { maxUses: 2 };
                    placed++;
                }
            }
        }

        return {
            rows: actualRows,
            tiles,
            walls: [...walls],
            start: { row: startPos.row, col: startPos.col },
            exit: { row: exitPos.row, col: exitPos.col },
            requiredWords: words.length,
            transition: 'up',
        };
    }

    /* ==== Single-Word Segment (Fallback) ==== */

    function generateSingleWordSegment(options = {}) {
        const difficulty = options.difficulty || 5;
        const crackedCount = options.crackedCount || 0;
        const gateCount = options.gateCount || 0;

        const minLen = Math.max(3, Math.floor(difficulty / 3) + 2);
        const maxLen = Math.min(7, minLen + 2);

        let word = null;
        for (let len = maxLen; len >= minLen; len--) {
            word = DictionaryService.getRandomWordOfLength(len);
            if (word) break;
        }
        if (!word) word = 'al';

        const wordUpper = DictionaryService.toUpperTR(word);
        const pathLen = word.length + 1;
        const numRows = Math.max(word.length + 1, Math.ceil(pathLen * 0.7) + 2);

        let path = null;
        let startPos = null;
        let exitPos = null;

        for (let attempt = 0; attempt < 20 && !path; attempt++) {
            const positions = pickStartExitPositions(numRows, pathLen);
            startPos = positions.start;
            exitPos = positions.exit;
            path = buildExactPath(numRows, startPos, exitPos, pathLen, null);
        }

        if (!path) {
            // Fallback: straight vertical path
            const col = Math.floor(COLS / 2);
            startPos = { row: pathLen - 1, col };
            exitPos = { row: 0, col };
            path = [];
            for (let r = pathLen - 1; r >= 0; r--) {
                path.push({ row: r, col });
            }
        }

        const pathSet = new Set(path.map(p => `${p.row},${p.col}`));
        const actualRows = Math.max(numRows, ...path.map(p => p.row + 1));

        // Build ALL walls, carve word path, then extend maze to all cells
        const walls = buildAllWalls(actualRows);
        carvePathWalls(walls, path);
        const connected = new Set(pathSet);
        extendMazeToAllCells(walls, connected, actualRows);

        // Build tiles — ALL cells have letters
        const tiles = [];
        for (let r = 0; r < actualRows; r++) {
            for (let c = 0; c < COLS; c++) {
                if (r === startPos.row && c === startPos.col) {
                    tiles.push({
                        row: r, col: c,
                        letter: wordUpper[0],
                        type: Tile.Type.START,
                    });
                } else if (r === exitPos.row && c === exitPos.col) {
                    tiles.push({
                        row: r, col: c,
                        letter: '',
                        type: Tile.Type.EXIT,
                    });
                } else if (pathSet.has(`${r},${c}`)) {
                    const pathIdx = path.findIndex(p => p.row === r && p.col === c);
                    tiles.push({
                        row: r, col: c,
                        letter: wordUpper[pathIdx],
                        type: Tile.Type.NORMAL,
                    });
                } else {
                    tiles.push({
                        row: r, col: c,
                        letter: randomLetter(),
                        type: Tile.Type.NORMAL,
                    });
                }
            }
        }

        // Place cracked tiles
        const innerPath = path.slice(1, -1);
        const shuffledInner = shuffle([...innerPath]);
        let placed = 0;
        for (let i = 0; i < shuffledInner.length && placed < crackedCount; i++) {
            const tile = tiles.find(t => t.row === shuffledInner[i].row && t.col === shuffledInner[i].col);
            if (tile && tile.type === Tile.Type.NORMAL) {
                tile.type = Tile.Type.CRACKED;
                tile.meta = { maxUses: 2 };
                placed++;
            }
        }

        // Place gates
        placed = 0;
        for (let i = 0; i < shuffledInner.length && placed < gateCount; i++) {
            const tile = tiles.find(t => t.row === shuffledInner[i].row && t.col === shuffledInner[i].col);
            if (tile && tile.type === Tile.Type.NORMAL) {
                const pathIdx = path.findIndex(p => p.row === tile.row && p.col === tile.col);
                tile.type = Tile.Type.GATE;
                tile.meta = { requiredLength: Math.min(pathIdx, 2 + Math.floor(Math.random() * 2)) };
                placed++;
            }
        }

        return {
            rows: actualRows,
            tiles,
            walls: [...walls],
            start: { row: startPos.row, col: startPos.col },
            exit: { row: exitPos.row, col: exitPos.col },
            requiredWords: 0,
            transition: 'up',
        };
    }

    /* ==== Public API ==== */

    function generateLevel(levelId, segmentCount = 1, difficulty = 1) {
        const segments = [];

        for (let s = 0; s < segmentCount; s++) {
            const segment = generateMazeSegment({ difficulty });
            segments.push(segment);
        }

        return {
            id: levelId,
            name: `Bölüm ${levelId}`,
            world: 'garden',
            par: segments.reduce((sum, s) => sum + Math.ceil(s.rows * 1.2), 0),
            segments,
        };
    }

    return {
        generateSegment: generateSingleWordSegment,
        generateMazeSegment,
        generateLevel,
    };
})();
