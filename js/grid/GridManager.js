/**
 * GridManager - Creates and manages the 8-column tile grid.
 * Uses ObjectPool for DOM element reuse during segment transitions.
 */
const GridManager = (() => {
    const COLS = 8;

    let rows = 0;
    let grid = [];       // 2D array of Tile instances
    let gridEl = null;   // .grid DOM element
    let containerEl = null;
    let pool = null;
    let wallSet = new Set(); // Set of normalized "r1,c1-r2,c2" wall edge keys

    /** Normalize a wall key so smaller coordinate pair comes first. */
    function wallKey(r1, c1, r2, c2) {
        if (r1 < r2 || (r1 === r2 && c1 < c2)) return `${r1},${c1}-${r2},${c2}`;
        return `${r2},${c2}-${r1},${c1}`;
    }

    /** Check if a wall exists between two adjacent cells. */
    function hasWall(r1, c1, r2, c2) {
        return wallSet.has(wallKey(r1, c1, r2, c2));
    }

    /** Check if movement is possible between two cells (adjacent + no wall). */
    function canMoveBetween(r1, c1, r2, c2) {
        return isAdjacent(r1, c1, r2, c2) && !hasWall(r1, c1, r2, c2);
    }

    /** Populate wallSet from an array of wall key strings, plus boundary walls. */
    function setWalls(wallsArray, numRows) {
        wallSet = new Set(wallsArray || []);
        // Add boundary walls (outer edges) — these prevent moving off-grid
        // Not strictly needed since getTile returns null for out-of-bounds,
        // but ensures tile.walls renders outer borders correctly
    }

    /**
     * Compute wall borders for each tile based on wallSet and grid boundaries.
     * Each cell owns its BOTTOM and RIGHT edges to avoid double-thickness internal walls.
     * TOP/LEFT are only set for boundary cells (row 0 / col 0).
     */
    function computeTileWalls(numRows) {
        for (let r = 0; r < numRows; r++) {
            for (let c = 0; c < COLS; c++) {
                const tile = grid[r][c];
                if (!tile) continue;
                tile.walls = {
                    top: r === 0,
                    right: c === COLS - 1 || hasWall(r, c, r, c + 1),
                    bottom: r === numRows - 1 || hasWall(r, c, r + 1, c),
                    left: c === 0,
                };
            }
        }
    }

    function initPool() {
        pool = new ObjectPool(
            () => {
                const el = document.createElement('div');
                el.className = 'tile';
                return el;
            },
            (el) => {
                el.className = 'tile';
                el.textContent = '';
                delete el.dataset.row;
                delete el.dataset.col;
            }
        );
        // Prewarm for a typical grid (8 cols x 12 rows)
        pool.prewarm(COLS * 12);
    }

    /**
     * Build the grid from segment data.
     * @param {object} segmentData - { rows: number, tiles: Array<{ row, col, letter, type, meta }>, start: {row,col}, exit: {row,col} }
     */
    function buildGrid(segmentData) {
        clearGrid();

        rows = segmentData.rows;
        grid = [];

        // Initialize empty grid
        for (let r = 0; r < rows; r++) {
            grid[r] = [];
            for (let c = 0; c < COLS; c++) {
                grid[r][c] = new Tile(r, c, '', Tile.Type.EMPTY);
            }
        }

        // Place tiles from data
        segmentData.tiles.forEach(td => {
            const tile = new Tile(td.row, td.col, td.letter || '', td.type || Tile.Type.NORMAL, td.meta || {});
            grid[td.row][td.col] = tile;
        });

        // Mark start and exit
        if (segmentData.start) {
            const st = grid[segmentData.start.row][segmentData.start.col];
            st.type = Tile.Type.START;
        }
        if (segmentData.exit) {
            const ex = grid[segmentData.exit.row][segmentData.exit.col];
            ex.type = Tile.Type.EXIT;
        }

        // Set up edge-based walls
        setWalls(segmentData.walls, rows);
        computeTileWalls(rows);

        renderGrid();
        EventBus.emit('gridBuilt', { rows, cols: COLS });
    }

    /** Render grid to DOM. */
    function renderGrid() {
        containerEl = document.getElementById('grid-container');
        containerEl.innerHTML = '';

        gridEl = document.createElement('div');
        gridEl.className = 'grid';
        gridEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

        const frag = document.createDocumentFragment();
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < COLS; c++) {
                const tile = grid[r][c];
                const el = pool.get();
                tile.bindElement(el);
                frag.appendChild(el);
            }
        }
        gridEl.appendChild(frag);

        containerEl.appendChild(gridEl);
    }

    /** Release all tile elements back to the pool and clear the grid. */
    function clearGrid() {
        for (let r = 0; r < grid.length; r++) {
            for (let c = 0; c < COLS; c++) {
                const tile = grid[r][c];
                if (tile && tile.element) {
                    pool.release(tile.element);
                    tile.element = null;
                }
            }
        }
        grid = [];
        rows = 0;
        wallSet = new Set();
        if (gridEl && gridEl.parentNode) {
            gridEl.parentNode.removeChild(gridEl);
        }
        gridEl = null;
    }

    /**
     * Get a tile at (row, col).
     * @returns {Tile|null}
     */
    function getTile(row, col) {
        if (row < 0 || row >= rows || col < 0 || col >= COLS) return null;
        return grid[row][col];
    }

    /**
     * Get 4-way adjacent walkable tiles.
     * @returns {Tile[]}
     */
    function getAdjacentTiles(row, col) {
        const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]]; // up, down, left, right
        const result = [];
        directions.forEach(([dr, dc]) => {
            const nr = row + dr;
            const nc = col + dc;
            const tile = getTile(nr, nc);
            if (tile && tile.isWalkable() && canMoveBetween(row, col, nr, nc)) {
                result.push(tile);
            }
        });
        return result;
    }

    /**
     * Check if a tile is adjacent (4-way) to another.
     */
    function isAdjacent(row1, col1, row2, col2) {
        const dr = Math.abs(row1 - row2);
        const dc = Math.abs(col1 - col2);
        return (dr + dc) === 1;
    }

    /**
     * Transition to a new segment with slide animation.
     * @param {object} segmentData
     * @param {string} direction - 'up', 'down', 'left', 'right'
     * @returns {Promise} resolves when transition completes
     */
    function transitionToSegment(segmentData, direction = 'up') {
        return new Promise((resolve) => {
            containerEl = document.getElementById('grid-container');
            const oldGrid = gridEl;

            // Set exit animation direction on old grid
            if (oldGrid) {
                oldGrid.style.setProperty('--slide-dir', direction);
                oldGrid.classList.add('grid--exiting');
            }

            // Build the new grid off-screen
            clearGridData();
            rows = segmentData.rows;
            grid = [];

            for (let r = 0; r < rows; r++) {
                grid[r] = [];
                for (let c = 0; c < COLS; c++) {
                    grid[r][c] = new Tile(r, c, '', Tile.Type.EMPTY);
                }
            }

            segmentData.tiles.forEach(td => {
                const tile = new Tile(td.row, td.col, td.letter || '', td.type || Tile.Type.NORMAL, td.meta || {});
                grid[td.row][td.col] = tile;
            });

            if (segmentData.start) {
                grid[segmentData.start.row][segmentData.start.col].type = Tile.Type.START;
            }
            if (segmentData.exit) {
                grid[segmentData.exit.row][segmentData.exit.col].type = Tile.Type.EXIT;
            }

            // Set up edge-based walls
            setWalls(segmentData.walls, rows);
            computeTileWalls(rows);

            // Create new grid element
            gridEl = document.createElement('div');
            gridEl.className = 'grid grid--entering';
            gridEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

            const frag = document.createDocumentFragment();
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < COLS; c++) {
                    const tile = grid[r][c];
                    const el = pool.get();
                    tile.bindElement(el);
                    frag.appendChild(el);
                }
            }
            gridEl.appendChild(frag);

            containerEl.appendChild(gridEl);

            // Clean up after animations
            const cleanup = () => {
                if (oldGrid && oldGrid.parentNode) {
                    // Release old tile elements
                    oldGrid.querySelectorAll('.tile').forEach(el => pool.release(el));
                    oldGrid.parentNode.removeChild(oldGrid);
                }
                gridEl.classList.remove('grid--entering');
                EventBus.emit('gridBuilt', { rows, cols: COLS });
                resolve();
            };

            gridEl.addEventListener('animationend', cleanup, { once: true });

            // Fallback timeout in case animation doesn't fire
            setTimeout(cleanup, 600);
        });
    }

    /** Clear grid data without touching DOM (used by transitionToSegment). */
    function clearGridData() {
        grid = [];
        rows = 0;
        wallSet = new Set();
    }

    // Initialize pool when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPool);
    } else {
        initPool();
    }

    return {
        COLS,
        buildGrid,
        clearGrid,
        renderGrid,
        transitionToSegment,
        getTile,
        getAdjacentTiles,
        isAdjacent,
        canMoveBetween,
        hasWall,
        getRows: () => rows,
        getGrid: () => grid,
    };
})();
