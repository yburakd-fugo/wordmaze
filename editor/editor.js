/**
 * Level Editor — standalone editor for creating Word Maze levels.
 * Loads EventBus + DictionaryService from the game's js/core/.
 */
(() => {
    'use strict';

    // ---- Constants ----
    const EDGE_ZONE = 12; // px from cell border = wall click
    const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    // ---- State ----
    let rows = 10;
    let cols = 8;
    let tiles = [];           // flat array of { row, col, letter, type, meta }
    let wallSet = new Set();   // normalized "r1,c1-r2,c2" keys
    let wordPaths = [];        // [{ cells: [{row,col}], word: string }]
    let startCell = null;      // { row, col }
    let exitCell = null;       // { row, col }
    let mode = 'select';       // 'select' | 'setStart' | 'setExit'
    let pathDesignerEnabled = true;
    let currentDrawPath = [];  // cells being drawn
    let isDrawing = false;
    let pendingManualPath = null; // path waiting for manual word input
    let hoveredPathIdx = -1;     // index of word path hovered in sidebar
    let changingPathIdx = -1;    // index of word path being changed
    let routes = [];             // [Set<"r,c">, ...] — full start-to-exit routes for coloring

    // ---- DOM refs ----
    const gridContainer = document.getElementById('grid-container');
    const inputRows = document.getElementById('input-rows');
    const inputCols = document.getElementById('input-cols');
    const btnNewGrid = document.getElementById('btn-new-grid');
    const btnImport = document.getElementById('btn-import');
    const btnExport = document.getElementById('btn-export');
    const btnTest = document.getElementById('btn-test');
    const btnSetStart = document.getElementById('btn-set-start');
    const btnSetExit = document.getElementById('btn-set-exit');
    const chkAutoWord = document.getElementById('chk-auto-word');
    const wordPathsList = document.getElementById('word-paths-list');
    const btnFillEmpty = document.getElementById('btn-fill-empty');
    const btnRandomWalls = document.getElementById('btn-random-walls');
    const btnClearWalls = document.getElementById('btn-clear-walls');
    const btnGenerate = document.getElementById('btn-generate');
    const inputNumPaths = document.getElementById('input-num-paths');
    const btnClearAll = document.getElementById('btn-clear-all');
    const inputRequiredWords = document.getElementById('input-required-words');
    const requiredWordsHint = document.getElementById('required-words-hint');
    const fileImport = document.getElementById('file-import');
    const toastEl = document.getElementById('toast');
    const wordInputBar = document.getElementById('word-input-bar');
    const wordInput = document.getElementById('word-input');
    const btnWordOk = document.getElementById('btn-word-ok');
    const btnWordCancel = document.getElementById('btn-word-cancel');

    // ---- Wall key normalization ----
    function wallKey(r1, c1, r2, c2) {
        if (r1 < r2 || (r1 === r2 && c1 < c2)) return `${r1},${c1}-${r2},${c2}`;
        return `${r2},${c2}-${r1},${c1}`;
    }

    function hasWall(r1, c1, r2, c2) {
        return wallSet.has(wallKey(r1, c1, r2, c2));
    }

    // ---- Tile helpers ----
    function getTile(r, c) {
        return tiles.find(t => t.row === r && t.col === c);
    }

    function setTileLetter(r, c, letter) {
        const t = getTile(r, c);
        if (t) t.letter = letter;
    }

    function isOnPath(r, c) {
        return wordPaths.some(wp => wp.cells.some(cell => cell.row === r && cell.col === c));
    }

    /**
     * Compute all distinct start-to-exit routes through the word path graph.
     * Two word paths are connected if they share at least one cell.
     * A route starts from a path containing the start cell and ends at a path
     * with a cell wall-free adjacent to the exit cell.
     * Returns array of Set<"r,c"> — each set is one full route's cells.
     */
    function computeRoutes() {
        if (!startCell || !exitCell || wordPaths.length === 0) return [];

        const startKey = `${startCell.row},${startCell.col}`;
        const exitKey = `${exitCell.row},${exitCell.col}`;
        const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

        // Build cell set for each word path
        const pathSets = wordPaths.map(wp => {
            const s = new Set();
            wp.cells.forEach(c => s.add(`${c.row},${c.col}`));
            return s;
        });

        // Find paths that contain the start cell
        const startPaths = [];
        for (let i = 0; i < wordPaths.length; i++) {
            if (pathSets[i].has(startKey)) startPaths.push(i);
        }

        // Find paths that can reach exit (have a cell wall-free adjacent to exit)
        const exitPaths = new Set();
        for (let i = 0; i < wordPaths.length; i++) {
            if (pathSets[i].has(exitKey)) { exitPaths.add(i); continue; }
            for (const c of wordPaths[i].cells) {
                for (const [dr, dc] of DIRS) {
                    if (c.row + dr === exitCell.row && c.col + dc === exitCell.col) {
                        if (!hasWall(c.row, c.col, exitCell.row, exitCell.col)) {
                            exitPaths.add(i);
                        }
                    }
                }
            }
        }

        if (startPaths.length === 0 || exitPaths.size === 0) return [];

        // Build adjacency: two word paths are connected if they share a cell
        const adj = Array.from({ length: wordPaths.length }, () => []);
        for (let i = 0; i < wordPaths.length; i++) {
            for (let j = i + 1; j < wordPaths.length; j++) {
                let shared = false;
                for (const key of pathSets[i]) {
                    if (pathSets[j].has(key)) { shared = true; break; }
                }
                if (shared) {
                    adj[i].push(j);
                    adj[j].push(i);
                }
            }
        }

        // DFS: find all simple paths from any startPath to any exitPath
        const result = [];
        const MAX_ROUTES = 10;

        function dfs(cur, visited, trail) {
            if (result.length >= MAX_ROUTES) return;

            if (exitPaths.has(cur)) {
                const cellSet = new Set();
                for (const idx of trail) {
                    pathSets[idx].forEach(k => cellSet.add(k));
                }
                cellSet.add(exitKey);
                result.push(cellSet);
            }

            for (const next of adj[cur]) {
                if (visited.has(next)) continue;
                visited.add(next);
                trail.push(next);
                dfs(next, visited, trail);
                trail.pop();
                visited.delete(next);
            }
        }

        for (const sp of startPaths) {
            dfs(sp, new Set([sp]), [sp]);
        }

        return result;
    }

    // ---- Toast ----
    let toastTimer = null;
    function showToast(msg, duration = 2000) {
        toastEl.textContent = msg;
        toastEl.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
    }

    // ---- Initialize grid ----
    function initGrid() {
        tiles = [];
        wallSet.clear();
        wordPaths = [];
        routes = [];
        startCell = null;
        exitCell = null;
        currentDrawPath = [];
        pendingManualPath = null;
        wordInputBar.classList.add('hidden');

        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                tiles.push({ row: r, col: c, letter: '', type: 'normal' });
            }
        }

        renderGrid();
        renderWordPaths();
    }

    // ---- Compute wall borders per cell ----
    function computeCellWalls(r, c) {
        return {
            top: r === 0,
            right: c === cols - 1 || hasWall(r, c, r, c + 1),
            bottom: r === rows - 1 || hasWall(r, c, r + 1, c),
            left: c === 0,
        };
    }

    // ---- Render grid ----
    function renderGrid() {
        gridContainer.innerHTML = '';
        gridContainer.style.gridTemplateColumns = `repeat(${cols}, 64px)`;

        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const tile = getTile(r, c);
                const div = document.createElement('div');
                div.className = 'cell';
                div.dataset.row = r;
                div.dataset.col = c;

                // Wall classes
                const walls = computeCellWalls(r, c);
                if (walls.top) div.classList.add('wall-top');
                if (walls.right) div.classList.add('wall-right');
                if (walls.bottom) div.classList.add('wall-bottom');
                if (walls.left) div.classList.add('wall-left');

                // Type classes
                if (startCell && startCell.row === r && startCell.col === c) {
                    div.classList.add('type-start');
                }
                if (exitCell && exitCell.row === r && exitCell.col === c) {
                    div.classList.add('type-exit');
                }

                // Path / route highlight
                const ROUTE_COLORS = 6; // number of CSS route-N classes
                if (routes.length > 0) {
                    const key = `${r},${c}`;
                    const onRoutes = routes.map((s, i) => s.has(key) ? i : -1).filter(i => i >= 0);
                    if (onRoutes.length > 1) {
                        div.classList.add('route-shared');
                    } else if (onRoutes.length === 1) {
                        div.classList.add(`route-${onRoutes[0] % ROUTE_COLORS}`);
                    }
                } else if (isOnPath(r, c)) {
                    div.classList.add('on-path');
                }

                // Drawing path highlight
                if (currentDrawPath.some(p => p.row === r && p.col === c)) {
                    div.classList.add('drawing-path');
                }

                // Hovered word path highlight
                if (hoveredPathIdx >= 0 && hoveredPathIdx < wordPaths.length) {
                    if (wordPaths[hoveredPathIdx].cells.some(p => p.row === r && p.col === c)) {
                        div.classList.add('hover-path');
                    }
                }

                // Letter input
                const input = document.createElement('input');
                input.className = 'cell-letter';
                input.type = 'text';
                input.maxLength = 1;
                input.value = tile ? tile.letter : '';
                input.addEventListener('input', (e) => {
                    const val = e.target.value.toUpperCase();
                    e.target.value = val;
                    if (tile) tile.letter = val;
                });
                // Prevent letter input from stealing drag events
                input.addEventListener('mousedown', (e) => {
                    if (mode !== 'select') e.preventDefault();
                });

                div.appendChild(input);

                // Events
                div.addEventListener('mousedown', onCellMouseDown);
                div.addEventListener('mouseenter', onCellMouseEnter);
                div.addEventListener('mousemove', onCellMouseMove);
                div.addEventListener('mouseleave', onCellMouseLeave);

                gridContainer.appendChild(div);
            }
        }

        document.addEventListener('mouseup', onMouseUp);
    }

    // ---- Edge detection: which edge of cell was clicked? ----
    function detectEdge(cellDiv, event) {
        const rect = cellDiv.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const w = rect.width;
        const h = rect.height;

        const edges = [];
        if (y < EDGE_ZONE) edges.push('top');
        if (x > w - EDGE_ZONE) edges.push('right');
        if (y > h - EDGE_ZONE) edges.push('bottom');
        if (x < EDGE_ZONE) edges.push('left');

        // Pick the closest edge
        if (edges.length === 0) return null;
        if (edges.length === 1) return edges[0];

        // Corner — pick the one closest to the edge
        let best = edges[0];
        let bestDist = Infinity;
        for (const edge of edges) {
            let dist;
            if (edge === 'top') dist = y;
            else if (edge === 'bottom') dist = h - y;
            else if (edge === 'left') dist = x;
            else dist = w - x;
            if (dist < bestDist) { bestDist = dist; best = edge; }
        }
        return best;
    }

    function edgeNeighbor(r, c, edge) {
        if (edge === 'top') return { nr: r - 1, nc: c };
        if (edge === 'bottom') return { nr: r + 1, nc: c };
        if (edge === 'left') return { nr: r, nc: c - 1 };
        if (edge === 'right') return { nr: r, nc: c + 1 };
        return null;
    }

    function isBoundaryEdge(r, c, edge) {
        if (edge === 'top' && r === 0) return true;
        if (edge === 'bottom' && r === rows - 1) return true;
        if (edge === 'left' && c === 0) return true;
        if (edge === 'right' && c === cols - 1) return true;
        return false;
    }

    // ---- Cell event handlers ----
    function onCellMouseDown(e) {
        const div = e.currentTarget;
        const r = +div.dataset.row;
        const c = +div.dataset.col;

        // Mode: set start or exit
        if (mode === 'setStart') {
            startCell = { row: r, col: c };
            const tile = getTile(r, c);
            if (tile) tile.type = 'start';
            // Clear previous start type
            tiles.forEach(t => { if (t.type === 'start' && (t.row !== r || t.col !== c)) t.type = 'normal'; });
            setMode('select');
            renderGrid();
            return;
        }
        if (mode === 'setExit') {
            exitCell = { row: r, col: c };
            const tile = getTile(r, c);
            if (tile) tile.type = 'exit';
            tiles.forEach(t => { if (t.type === 'exit' && (t.row !== r || t.col !== c)) t.type = 'normal'; });
            setMode('select');
            renderGrid();
            return;
        }

        // Check if clicking an edge → toggle wall
        const edge = detectEdge(div, e);
        if (edge && !isBoundaryEdge(r, c, edge)) {
            const { nr, nc } = edgeNeighbor(r, c, edge);
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
                const wk = wallKey(r, c, nr, nc);
                if (wallSet.has(wk)) {
                    wallSet.delete(wk);
                } else {
                    wallSet.add(wk);
                }
                renderGrid();
                return;
            }
        }

        // Center click — start drawing path
        e.preventDefault();
        isDrawing = true;
        currentDrawPath = [{ row: r, col: c }];
        renderGrid();
    }

    function onCellMouseEnter(e) {
        if (!isDrawing) return;

        const div = e.currentTarget;
        const r = +div.dataset.row;
        const c = +div.dataset.col;

        // Must be adjacent to last cell in path
        const last = currentDrawPath[currentDrawPath.length - 1];
        const dr = Math.abs(r - last.row);
        const dc = Math.abs(c - last.col);
        if ((dr + dc) !== 1) return;

        // No revisits
        if (currentDrawPath.some(p => p.row === r && p.col === c)) {
            // Allow backtracking: if this is the second-to-last cell, pop last
            if (currentDrawPath.length >= 2) {
                const prev = currentDrawPath[currentDrawPath.length - 2];
                if (prev.row === r && prev.col === c) {
                    currentDrawPath.pop();
                    renderGrid();
                    return;
                }
            }
            return;
        }

        currentDrawPath.push({ row: r, col: c });
        renderGrid();
    }

    function onCellMouseMove(e) {
        // Highlight edge on hover (visual feedback)
        const div = e.currentTarget;
        const r = +div.dataset.row;
        const c = +div.dataset.col;

        // Remove previous edge highlights
        div.classList.remove('edge-top', 'edge-right', 'edge-bottom', 'edge-left');

        if (isDrawing || mode !== 'select') return;

        const edge = detectEdge(div, e);
        if (edge && !isBoundaryEdge(r, c, edge)) {
            div.classList.add(`edge-${edge}`);
        }
    }

    function onCellMouseLeave(e) {
        const div = e.currentTarget;
        div.classList.remove('edge-top', 'edge-right', 'edge-bottom', 'edge-left');
    }

    function onMouseUp() {
        if (!isDrawing) return;
        isDrawing = false;

        if (currentDrawPath.length < 2) {
            currentDrawPath = [];
            renderGrid();
            return;
        }

        finalizePath([...currentDrawPath]);
        currentDrawPath = [];
        renderGrid();
    }

    // ---- Finalize a drawn path ----
    function finalizePath(path) {
        if (pathDesignerEnabled) {
            // Auto mode — find a word that fits
            const word = findFittingWord(path);
            if (word) {
                applyWordToPath(path, word);
                wordPaths.push({ cells: path, word: word });
                renderGrid();
                renderWordPaths();
                showToast(`Kelime: ${word.toUpperCase()}`);
            } else {
                showToast('Uygun kelime bulunamadı!');
            }
        } else {
            // Manual mode — show input
            pendingManualPath = path;
            // Pre-fill with existing letters
            const existing = path.map(p => {
                const t = getTile(p.row, p.col);
                return (t && t.letter) ? t.letter : '_';
            }).join('');
            wordInput.value = '';
            wordInput.placeholder = `${path.length} harf (${existing})`;
            wordInputBar.classList.remove('hidden');
            wordInput.focus();
            // Highlight the path
            currentDrawPath = path;
            renderGrid();
        }
    }

    // ---- Find a word that fits path constraints ----
    function findFittingWord(path) {
        const len = path.length;

        // Collect constraints: { index: letter }
        const constraints = {};
        for (let i = 0; i < path.length; i++) {
            const t = getTile(path[i].row, path[i].col);
            if (t && t.letter) {
                constraints[i] = DictionaryService.toLowerTR(t.letter);
            }
        }

        // Try random words of correct length
        for (let attempt = 0; attempt < 200; attempt++) {
            const word = DictionaryService.getRandomWordOfLength(len);
            if (!word) break;

            let fits = true;
            for (const [idx, ch] of Object.entries(constraints)) {
                if (word[+idx] !== ch) {
                    fits = false;
                    break;
                }
            }
            if (fits) return word;
        }

        // Try prefix-based search if there are leading constraints
        const prefixChars = [];
        for (let i = 0; i < len; i++) {
            if (constraints[i]) prefixChars.push(constraints[i]);
            else break;
        }

        if (prefixChars.length > 0) {
            const prefix = prefixChars.join('');
            const suggestions = DictionaryService.getSuggestions(prefix, 50);
            for (const word of suggestions) {
                if (word.length !== len) continue;
                let fits = true;
                for (const [idx, ch] of Object.entries(constraints)) {
                    if (word[+idx] !== ch) { fits = false; break; }
                }
                if (fits) return word;
            }
        }

        return null;
    }

    // ---- Apply word letters to path cells ----
    function applyWordToPath(path, word) {
        const upper = DictionaryService.toUpperTR(word);
        for (let i = 0; i < path.length; i++) {
            setTileLetter(path[i].row, path[i].col, upper[i]);
        }
    }

    // ---- Manual word input handlers ----
    function onWordOk() {
        if (!pendingManualPath) return;
        const path = pendingManualPath;
        const input = wordInput.value.trim();

        if (input.length !== path.length) {
            showToast(`Kelime ${path.length} harf olmalı!`);
            return;
        }

        const lower = DictionaryService.toLowerTR(input);
        if (!DictionaryService.isWord(lower)) {
            showToast('Bu kelime sözlükte yok!');
            return;
        }

        applyWordToPath(path, lower);

        if (changingPathIdx >= 0 && changingPathIdx < wordPaths.length) {
            // Replacing an existing word
            wordPaths[changingPathIdx].word = lower;
            changingPathIdx = -1;
        } else {
            // Adding a new word path
            wordPaths.push({ cells: path, word: lower });
        }

        pendingManualPath = null;
        currentDrawPath = [];
        wordInputBar.classList.add('hidden');
        renderGrid();
        renderWordPaths();
        showToast(`Kelime: ${lower.toUpperCase()}`);
    }

    function onWordCancel() {
        pendingManualPath = null;
        changingPathIdx = -1;
        currentDrawPath = [];
        wordInputBar.classList.add('hidden');
        renderGrid();
    }

    // ---- Render word paths list ----
    function renderWordPaths() {
        if (wordPaths.length === 0) {
            wordPathsList.innerHTML = '<p class="empty-hint">Henüz yol yok. Hücreler arasında sürükleyin.</p>';
            return;
        }

        wordPathsList.innerHTML = '';
        wordPaths.forEach((wp, idx) => {
            const item = document.createElement('div');
            item.className = 'word-path-item';
            item.dataset.idx = idx;
            item.innerHTML = `
                <span class="word">${DictionaryService.toUpperTR(wp.word)}</span>
                <span class="path-actions">
                    <button class="change-path" data-idx="${idx}" title="Rastgele kelime">&#x21bb;</button>
                    <button class="edit-path" data-idx="${idx}" title="Kelimeyi düzenle">&#x270E;</button>
                    <button class="delete-path" data-idx="${idx}" title="Yolu sil">&times;</button>
                </span>
            `;

            // Hover: highlight cells in grid
            item.addEventListener('mouseenter', () => {
                hoveredPathIdx = idx;
                renderGrid();
            });
            item.addEventListener('mouseleave', () => {
                hoveredPathIdx = -1;
                renderGrid();
            });

            wordPathsList.appendChild(item);
        });

        // Delete handlers
        wordPathsList.querySelectorAll('.delete-path').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = +e.currentTarget.dataset.idx;
                const deleted = wordPaths[idx];
                wordPaths.splice(idx, 1);

                // Clear letters on cells that no longer belong to any word path
                if (deleted && deleted.cells) {
                    const remaining = new Set();
                    wordPaths.forEach(wp => wp.cells.forEach(c => remaining.add(`${c.row},${c.col}`)));
                    deleted.cells.forEach(c => {
                        if (!remaining.has(`${c.row},${c.col}`)) {
                            setTileLetter(c.row, c.col, '');
                        }
                    });
                }

                hoveredPathIdx = -1;
                renderGrid();
                renderWordPaths();
            });
        });

        // Random change handlers
        wordPathsList.querySelectorAll('.change-path').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = +e.currentTarget.dataset.idx;
                randomChangeWord(idx);
            });
        });

        // Manual edit handlers
        wordPathsList.querySelectorAll('.edit-path').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = +e.currentTarget.dataset.idx;
                editWord(idx);
            });
        });
    }

    // ---- Collect shared-cell constraints for a word path ----
    function getSharedConstraints(pathIdx) {
        const path = wordPaths[pathIdx].cells;
        const constraints = {};
        for (let i = 0; i < path.length; i++) {
            const r = path[i].row, c = path[i].col;
            const shared = wordPaths.some((wp, wpIdx) =>
                wpIdx !== pathIdx && wp.cells.some(cell => cell.row === r && cell.col === c)
            );
            if (shared) {
                const t = getTile(r, c);
                if (t && t.letter) {
                    constraints[i] = DictionaryService.toLowerTR(t.letter);
                }
            }
        }
        return constraints;
    }

    // ---- Find ALL fitting words for a path, respecting shared-cell constraints ----
    function findAllFittingWords(pathIdx) {
        const wp = wordPaths[pathIdx];
        const len = wp.cells.length;
        const constraints = getSharedConstraints(pathIdx);
        const allWords = DictionaryService.getWordsOfLength(len);
        const candidates = [];

        for (const word of allWords) {
            if (word === wp.word) continue;
            let fits = true;
            for (const [idx, ch] of Object.entries(constraints)) {
                if (word[+idx] !== ch) { fits = false; break; }
            }
            if (fits) candidates.push(word);
        }
        return candidates;
    }

    // ---- Random change: pick a random fitting word ----
    function randomChangeWord(idx) {
        const wp = wordPaths[idx];
        if (!wp) return;
        changingPathIdx = idx;

        const candidates = findAllFittingWords(idx);
        if (candidates.length === 0) {
            showToast('Başka uygun kelime bulunamadı!');
            changingPathIdx = -1;
            return;
        }

        // Weighted pick: prefer common words
        // Sort by tier, then pick from top portion
        candidates.sort((a, b) => DictionaryService.getFreqTier(a) - DictionaryService.getFreqTier(b));
        // Weighted index: 60% chance from top third, 30% middle third, 10% bottom third
        const roll = Math.random();
        let pool;
        const t1 = Math.ceil(candidates.length / 3);
        const t2 = Math.ceil(candidates.length * 2 / 3);
        if (roll < 0.6) pool = candidates.slice(0, t1);
        else if (roll < 0.9) pool = candidates.slice(t1, t2);
        else pool = candidates.slice(t2);
        if (pool.length === 0) pool = candidates;

        const newWord = pool[Math.floor(Math.random() * pool.length)];
        applyWordToPath(wp.cells, newWord);
        wp.word = newWord;
        changingPathIdx = -1;
        renderGrid();
        renderWordPaths();
        showToast(`Yeni kelime: ${DictionaryService.toUpperTR(newWord)} (${candidates.length} seçenekten)`);
    }

    // ---- Manual edit: open input bar ----
    function editWord(idx) {
        const wp = wordPaths[idx];
        if (!wp) return;
        changingPathIdx = idx;
        pendingManualPath = wp.cells;

        const existing = wp.cells.map(p => {
            const t = getTile(p.row, p.col);
            return (t && t.letter) ? t.letter : '_';
        }).join('');
        wordInput.value = DictionaryService.toUpperTR(wp.word);
        wordInput.placeholder = `${wp.cells.length} harf (${existing})`;
        wordInputBar.classList.remove('hidden');
        wordInput.focus();
        wordInput.select();
        currentDrawPath = wp.cells;
        renderGrid();
    }

    // ---- Mode management ----
    function setMode(m) {
        mode = m;
        document.querySelectorAll('.mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === m);
        });
    }

    // ---- Random wall generation (Prim's) ----
    function generateRandomWalls() {
        // Collect protected edges from word paths
        const protectedEdges = new Set();
        for (const wp of wordPaths) {
            for (let i = 0; i < wp.cells.length - 1; i++) {
                const a = wp.cells[i];
                const b = wp.cells[i + 1];
                protectedEdges.add(wallKey(a.row, a.col, b.row, b.col));
            }
        }

        // Start with ALL internal walls
        wallSet.clear();
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (c < cols - 1) wallSet.add(wallKey(r, c, r, c + 1));
                if (r < rows - 1) wallSet.add(wallKey(r, c, r + 1, c));
            }
        }

        // Remove protected edges
        for (const edge of protectedEdges) {
            wallSet.delete(edge);
        }

        // Randomized Prim's to carve maze from a random starting cell
        const connected = new Set();
        const startR = Math.floor(Math.random() * rows);
        const startC = Math.floor(Math.random() * cols);
        connected.add(`${startR},${startC}`);

        // Also add all word path cells as initially connected
        for (const wp of wordPaths) {
            for (const cell of wp.cells) {
                connected.add(`${cell.row},${cell.col}`);
            }
        }

        // Build frontier
        const frontier = [];
        function addFrontier(r, c) {
            for (const [dr, dc] of DIRECTIONS) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !connected.has(`${nr},${nc}`)) {
                    frontier.push({ r, c, nr, nc });
                }
            }
        }

        for (const key of connected) {
            const [r, c] = key.split(',').map(Number);
            addFrontier(r, c);
        }

        // Shuffle initial frontier
        for (let i = frontier.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [frontier[i], frontier[j]] = [frontier[j], frontier[i]];
        }

        while (frontier.length > 0) {
            const idx = Math.floor(Math.random() * frontier.length);
            const edge = frontier[idx];
            frontier[idx] = frontier[frontier.length - 1];
            frontier.pop();

            const nKey = `${edge.nr},${edge.nc}`;
            if (connected.has(nKey)) continue;

            // Carve wall
            const wk = wallKey(edge.r, edge.c, edge.nr, edge.nc);
            if (!protectedEdges.has(wk)) {
                wallSet.delete(wk);
            }
            connected.add(nKey);
            addFrontier(edge.nr, edge.nc);
        }

        renderGrid();
        showToast('Rastgele duvarlar oluşturuldu');
    }

    // ---- Fill empty cells ----
    function fillEmpty() {
        const TR_FREQ = 'AAEEİİLRNKMDSTBUYOÜĞŞÇZHVPFJÖ';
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

        function getEmptyCells() {
            return tiles.filter(t => !t.letter && t.type !== 'exit');
        }

        function getFilledRatio() {
            const total = tiles.filter(t => t.type !== 'exit').length;
            const filled = tiles.filter(t => t.letter && t.type !== 'exit').length;
            return total > 0 ? filled / total : 1;
        }

        function canMoveToEmpty(r1, c1, r2, c2) {
            if (r2 < 0 || r2 >= rows || c2 < 0 || c2 >= cols) return false;
            if (hasWall(r1, c1, r2, c2)) return false;
            const t = getTile(r2, c2);
            return t && !t.letter && t.type !== 'exit';
        }

        // Check if a filled cell has at least one adjacent empty cell (no wall)
        function hasAdjacentEmpty(r, c) {
            for (const [dr, dc] of DIRECTIONS) {
                if (canMoveToEmpty(r, c, r + dr, c + dc)) return true;
            }
            return false;
        }

        /**
         * BFS from start to exit respecting walls.
         * Returns path as [{row,col}] or null.
         */
        function findPathStartToExit() {
            if (!startCell || !exitCell) return null;
            const sKey = `${startCell.row},${startCell.col}`;
            const eKey = `${exitCell.row},${exitCell.col}`;
            const visited = new Set([sKey]);
            const parent = new Map();
            const queue = [sKey];
            while (queue.length > 0) {
                const cur = queue.shift();
                if (cur === eKey) {
                    const path = [];
                    let k = eKey;
                    while (k) {
                        const [r, c] = k.split(',').map(Number);
                        path.unshift({ row: r, col: c });
                        k = parent.get(k) || null;
                    }
                    return path;
                }
                const [cr, cc] = cur.split(',').map(Number);
                for (const [dr, dc] of DIRECTIONS) {
                    const nr = cr + dr;
                    const nc = cc + dc;
                    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
                    const nk = `${nr},${nc}`;
                    if (visited.has(nk)) continue;
                    if (hasWall(cr, cc, nr, nc)) continue;
                    visited.add(nk);
                    parent.set(nk, cur);
                    queue.push(nk);
                }
            }
            return null;
        }

        /**
         * BFS ignoring walls to find shortest path, then carve walls along it.
         * Returns the path as [{row,col}].
         */
        function carvePathToExit() {
            if (!startCell || !exitCell) return null;
            const sKey = `${startCell.row},${startCell.col}`;
            const eKey = `${exitCell.row},${exitCell.col}`;
            const visited = new Set([sKey]);
            const parent = new Map();
            const queue = [sKey];
            while (queue.length > 0) {
                const cur = queue.shift();
                if (cur === eKey) break;
                const [cr, cc] = cur.split(',').map(Number);
                for (const [dr, dc] of DIRECTIONS) {
                    const nr = cr + dr;
                    const nc = cc + dc;
                    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
                    const nk = `${nr},${nc}`;
                    if (visited.has(nk)) continue;
                    visited.add(nk);
                    parent.set(nk, cur);
                    queue.push(nk);
                }
            }
            const path = [];
            let k = eKey;
            while (k) {
                const [r, c] = k.split(',').map(Number);
                path.unshift({ row: r, col: c });
                k = parent.get(k) || null;
            }
            for (let i = 0; i < path.length - 1; i++) {
                const a = path[i], b = path[i + 1];
                wallSet.delete(wallKey(a.row, a.col, b.row, b.col));
            }
            return path;
        }

        /**
         * Find a chain of dictionary words covering exactly cellCount lettered cells.
         * Words are chained: each subsequent word starts with previous word's last letter.
         * Returns array of lowercase words, or null.
         */
        function chainWordsForCellCount(cellCount) {
            for (let attempt = 0; attempt < 80; attempt++) {
                const words = [];
                let remaining = cellCount;
                let lastLetter = null;
                let failed = false;

                while (remaining > 0) {
                    const isFirst = words.length === 0;
                    const validLens = [];
                    const minL = 3;
                    const maxL = isFirst ? Math.min(7, remaining) : Math.min(7, remaining + 1);

                    for (let l = minL; l <= maxL; l++) {
                        const newCells = isFirst ? l : l - 1;
                        const after = remaining - newCells;
                        if (after === 0 || after >= 2) validLens.push(l);
                    }

                    if (validLens.length === 0) { failed = true; break; }
                    shuffle(validLens);

                    let found = false;
                    for (const len of validLens) {
                        let word = null;
                        if (lastLetter) {
                            const cands = DictionaryService.getSuggestions(lastLetter, 200);
                            const ok = cands.filter(w => w.length === len && !words.includes(w));
                            if (ok.length > 0) word = ok[Math.floor(Math.random() * ok.length)];
                        } else {
                            word = DictionaryService.getRandomWordOfLength(len);
                        }
                        if (word) {
                            words.push(word);
                            lastLetter = word[word.length - 1];
                            remaining -= isFirst ? len : len - 1;
                            found = true;
                            break;
                        }
                    }
                    if (!found) { failed = true; break; }
                }

                if (!failed && remaining === 0) return words;
            }
            return null;
        }

        /**
         * Build a path starting from a seed cell (which already has a letter)
         * then extending into adjacent empty cells.
         * The seed's letter becomes a constraint for position 0 of the word.
         */
        function buildPathFromSeed(seedR, seedC, maxLen) {
            const path = [{ row: seedR, col: seedC }];
            const visited = new Set([`${seedR},${seedC}`]);

            for (let step = 1; step < maxLen; step++) {
                const last = path[path.length - 1];
                const dirs = shuffle([...DIRECTIONS]);

                let extended = false;
                for (const [dr, dc] of dirs) {
                    const nr = last.row + dr;
                    const nc = last.col + dc;
                    const key = `${nr},${nc}`;
                    if (visited.has(key)) continue;
                    if (!canMoveToEmpty(last.row, last.col, nr, nc)) continue;

                    path.push({ row: nr, col: nc });
                    visited.add(key);
                    extended = true;
                    break;
                }
                if (!extended) break;
            }

            return path;
        }

        /** Build a path starting from a random empty cell (no seed). */
        function buildRandomPath(startR, startC, maxLen) {
            return buildPathFromSeed(startR, startC, maxLen);
        }

        /**
         * Get seed cells: filled cells that have at least one adjacent empty cell.
         * Returns array sorted by priority:
         *   - last cells of existing word paths first (for chaining)
         *   - then other filled cells (for intersecting)
         */
        function getSeedCells() {
            const lastCellKeys = new Set();
            const lastCells = [];
            const otherCells = [];

            // Collect last cells of all word paths
            for (const wp of wordPaths) {
                const last = wp.cells[wp.cells.length - 1];
                const key = `${last.row},${last.col}`;
                if (!lastCellKeys.has(key) && hasAdjacentEmpty(last.row, last.col)) {
                    lastCellKeys.add(key);
                    lastCells.push(last);
                }
            }

            // Collect other filled cells that can seed
            for (const t of tiles) {
                if (!t.letter || t.type === 'exit') continue;
                const key = `${t.row},${t.col}`;
                if (lastCellKeys.has(key)) continue;
                if (hasAdjacentEmpty(t.row, t.col)) {
                    otherCells.push({ row: t.row, col: t.col });
                }
            }

            // Prioritize chain ends, then shuffle within each group
            return [...shuffle(lastCells), ...shuffle(otherCells)];
        }

        /**
         * Try to place a word using seed-based intersection/chaining.
         * Returns true if a word was placed.
         */
        function tryPlaceWordFromSeeds(maxLen) {
            const seeds = getSeedCells();
            for (const seed of seeds) {
                const path = buildPathFromSeed(seed.row, seed.col, maxLen);
                // Need at least 3 cells (seed + 2 empty = 3-letter word)
                if (path.length < 3) continue;

                const word = findFittingWord(path);
                if (word) {
                    applyWordToPath(path, word);
                    wordPaths.push({ cells: path, word });
                    return true;
                }
            }
            return false;
        }

        /**
         * Try to place a word from a random empty cell (no intersection).
         * Returns true if a word was placed.
         */
        function tryPlaceWordRandom(maxLen) {
            const empty = getEmptyCells();
            if (empty.length < 3) return false;

            shuffle(empty);
            for (let i = 0; i < Math.min(5, empty.length); i++) {
                const start = empty[i];
                const path = buildRandomPath(start.row, start.col, maxLen);
                if (path.length < 3) continue;

                const word = findFittingWord(path);
                if (word) {
                    applyWordToPath(path, word);
                    wordPaths.push({ cells: path, word });
                    return true;
                }
            }
            return false;
        }

        // --- Phase 0: Auto-place start & exit at edges if not set ---
        if (!startCell || !exitCell) {
            // Collect edge cells (grid boundary)
            const edgeCells = [];
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
                        edgeCells.push({ row: r, col: c });
                    }
                }
            }

            if (!startCell) {
                // Prefer corners for start
                const corners = shuffle([
                    { row: 0, col: 0 },
                    { row: 0, col: cols - 1 },
                    { row: rows - 1, col: 0 },
                    { row: rows - 1, col: cols - 1 },
                ]);
                startCell = corners[0];
                const tile = getTile(startCell.row, startCell.col);
                if (tile) tile.type = 'start';
                tiles.forEach(t => {
                    if (t.type === 'start' && (t.row !== startCell.row || t.col !== startCell.col)) t.type = 'normal';
                });
            }

            if (!exitCell) {
                // Pick the farthest edge cell from start
                let bestDist = -1;
                let candidates = [];
                for (const cell of edgeCells) {
                    if (cell.row === startCell.row && cell.col === startCell.col) continue;
                    const dist = Math.abs(cell.row - startCell.row) + Math.abs(cell.col - startCell.col);
                    if (dist > bestDist) {
                        bestDist = dist;
                        candidates = [cell];
                    } else if (dist === bestDist) {
                        candidates.push(cell);
                    }
                }
                exitCell = candidates.length > 0
                    ? candidates[Math.floor(Math.random() * candidates.length)]
                    : edgeCells[edgeCells.length - 1];

                const tile = getTile(exitCell.row, exitCell.col);
                if (tile) {
                    tile.type = 'exit';
                    tile.letter = ''; // exit has no letter
                }
                tiles.forEach(t => {
                    if (t.type === 'exit' && (t.row !== exitCell.row || t.col !== exitCell.col)) t.type = 'normal';
                });
            }
        }

        let wordsPlaced = 0;

        // --- Phase 1: Build main word chain from start to exit ---
        // Skip when wordPaths already populated (e.g., from generateLevel)
        if (wordPaths.length === 0) {
        let mainPath = findPathStartToExit();
        if (!mainPath) {
            mainPath = carvePathToExit();
        }

        if (mainPath && mainPath.length >= 4) {
            // Remove existing word paths that overlap with main path
            const mainPathSet = new Set(mainPath.map(c => `${c.row},${c.col}`));
            wordPaths = wordPaths.filter(wp =>
                !wp.cells.some(c => mainPathSet.has(`${c.row},${c.col}`))
            );

            const cellCount = mainPath.length - 1; // exclude exit cell
            const chainWords = chainWordsForCellCount(cellCount);

            if (chainWords) {
                // Apply chained word letters to path cells
                let pathIdx = 0;
                for (let w = 0; w < chainWords.length; w++) {
                    const word = chainWords[w];
                    const upper = DictionaryService.toUpperTR(word);
                    const startI = w === 0 ? 0 : 1; // skip shared first letter for subsequent words
                    for (let i = startI; i < upper.length; i++) {
                        if (pathIdx < mainPath.length - 1) {
                            const cell = mainPath[pathIdx];
                            setTileLetter(cell.row, cell.col, upper[i]);
                            pathIdx++;
                        }
                    }
                }

                // Ensure exit cell has no letter
                const exitTile = getTile(exitCell.row, exitCell.col);
                if (exitTile) exitTile.letter = '';

                // Register chain words as word paths
                let cellIdx = 0;
                for (let w = 0; w < chainWords.length; w++) {
                    const word = chainWords[w];
                    const wordCells = [];
                    if (w > 0) cellIdx--; // back to shared cell
                    for (let i = 0; i < word.length; i++) {
                        wordCells.push(mainPath[cellIdx]);
                        cellIdx++;
                    }
                    wordPaths.push({ cells: wordCells, word });
                    wordsPlaced++;
                }

                // Carve walls along main path to ensure walkability
                for (let i = 0; i < mainPath.length - 1; i++) {
                    const a = mainPath[i], b = mainPath[i + 1];
                    wallSet.delete(wallKey(a.row, a.col, b.row, b.col));
                }

                requiredWordsHint.textContent =
                    `Optimum: ${chainWords.length} kelime (en kısa yol).`;
            }
        }
        } // end Phase 1 skip

        // --- Phase 2: Fill with intersecting/chained words until ~80% ---
        let staleCount = 0;
        while (getFilledRatio() < 0.8 && staleCount < 100) {
            if (getEmptyCells().length < 3) break;

            const maxLen = Math.min(8, getEmptyCells().length + 1);

            // Try seed-based placement first (intersecting/chaining)
            if (tryPlaceWordFromSeeds(maxLen)) {
                wordsPlaced++;
                staleCount = 0;
                continue;
            }

            // Fallback: random placement (for the very first word or isolated areas)
            if (tryPlaceWordRandom(maxLen)) {
                wordsPlaced++;
                staleCount = 0;
                continue;
            }

            staleCount++;
        }

        // --- Phase 3: Fill isolated single empty cells with random letters ---
        for (const t of tiles) {
            if (t.letter || t.type === 'exit') continue;

            let hasEmpty = false;
            for (const [dr, dc] of DIRECTIONS) {
                if (canMoveToEmpty(t.row, t.col, t.row + dr, t.col + dc)) {
                    hasEmpty = true;
                    break;
                }
            }

            if (!hasEmpty) {
                t.letter = randomLetter();
            }
        }

        // --- Phase 4: Try to place 3+ letter words in remaining empty stretches ---
        staleCount = 0;
        while (staleCount < 50) {
            if (getEmptyCells().length < 3) break;

            // Try seed-based first (words touching existing letters)
            if (tryPlaceWordFromSeeds(8)) {
                wordsPlaced++;
                staleCount = 0;
                continue;
            }

            // Fallback to random
            if (tryPlaceWordRandom(8)) {
                wordsPlaced++;
                staleCount = 0;
                continue;
            }

            staleCount++;
        }

        // --- Phase 5: Fill everything remaining with random letters ---
        for (const t of tiles) {
            if (!t.letter && t.type !== 'exit') {
                t.letter = randomLetter();
            }
        }

        renderGrid();
        renderWordPaths();
        showToast(`Boşluklar dolduruldu (${wordsPlaced} kelime)`);
    }

    // ---- Generate Level (Fan pattern: configurable 1/2/3 paths) ----
    function generateLevel() {
        const TR_FREQ = 'AAEEİİLRNKMDSTBUYOÜĞŞÇZHVPFJÖ';
        function _randomLetter() {
            return TR_FREQ[Math.floor(Math.random() * TR_FREQ.length)];
        }
        function _shuffle(arr) {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        }

        /* --- DFS exact-path builder (wander-converge) --- */
        function buildExactPath(gridRows, gridCols, start, exit, targetLen, blocked) {
            const visited = blocked ? new Set(blocked) : new Set();
            const path = [{ ...start }];
            visited.add(`${start.row},${start.col}`);
            let iterations = 0;

            function dfs() {
                if (++iterations > 80000) return false;
                if (path.length === targetLen) {
                    const last = path[path.length - 1];
                    return last.row === exit.row && last.col === exit.col;
                }

                const current = path[path.length - 1];
                const remaining = targetLen - path.length;
                const distToExit = Math.abs(current.row - exit.row) + Math.abs(current.col - exit.col);

                if (distToExit > remaining) return false;
                if ((remaining - distToExit) % 2 !== 0) return false;

                const dirs = _shuffle([[-1, 0], [1, 0], [0, -1], [0, 1]]);
                const progress = path.length / targetLen;
                if (progress < 0.6) {
                    dirs.sort((a, b) => {
                        const dA = Math.abs(current.row + a[0] - exit.row) + Math.abs(current.col + a[1] - exit.col);
                        const dB = Math.abs(current.row + b[0] - exit.row) + Math.abs(current.col + b[1] - exit.col);
                        return dB - dA;
                    });
                } else if (progress > 0.8) {
                    dirs.sort((a, b) => {
                        const dA = Math.abs(current.row + a[0] - exit.row) + Math.abs(current.col + a[1] - exit.col);
                        const dB = Math.abs(current.row + b[0] - exit.row) + Math.abs(current.col + b[1] - exit.col);
                        return dA - dB;
                    });
                }

                for (const [dr, dc] of dirs) {
                    const nr = current.row + dr;
                    const nc = current.col + dc;
                    const key = `${nr},${nc}`;
                    if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols && !visited.has(key)) {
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

        function parityOk(len, from, to) {
            const dist = Math.abs(from.row - to.row) + Math.abs(from.col - to.col);
            const steps = len - 1;
            return dist > 0 && dist <= steps && (steps - dist) % 2 === 0;
        }

        /** Get in-grid 4-way neighbors of a cell. */
        function gridNeighbors(r, c, gridRows, gridCols) {
            const result = [];
            for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                const nr = r + dr, nc = c + dc;
                if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols) {
                    result.push({ row: nr, col: nc });
                }
            }
            return result;
        }

        const numPaths = Math.max(1, Math.min(3, +(inputNumPaths ? inputNumPaths.value : 2)));
        const gridRows = Math.max(4, Math.min(20, +inputRows.value || 10));
        const gridCols = Math.max(4, Math.min(12, +inputCols.value || 8));

        /* ========================================
         *  n=1: Linear chain of 3 words
         * ======================================== */
        if (numPaths === 1) {
            // Build word chain: word1 → word2 → word3
            function buildChain3() {
                for (let attempt = 0; attempt < 100; attempt++) {
                    const w1 = DictionaryService.getRandomWordOfLength(3 + Math.floor(Math.random() * 5));
                    if (!w1) continue;
                    const c2 = DictionaryService.getSuggestions(w1[w1.length - 1], 300)
                        .filter(w => w.length >= 3 && w.length <= 7 && w !== w1);
                    if (c2.length === 0) continue;
                    const w2 = c2[Math.floor(Math.random() * c2.length)];
                    const c3 = DictionaryService.getSuggestions(w2[w2.length - 1], 300)
                        .filter(w => w.length >= 3 && w.length <= 7 && w !== w1 && w !== w2);
                    if (c3.length === 0) continue;
                    const w3 = c3[Math.floor(Math.random() * c3.length)];
                    return [w1, w2, w3];
                }
                return null;
            }

            const chain = buildChain3();
            if (!chain) { showToast('Kelime zinciri oluşturulamadı, tekrar deneyin!'); return; }
            const [w1, w2, w3] = chain;
            // total cells: w1 + (w2-1) + (w3-1) + 1(exit) = w1+w2+w3-1
            const totalLen = w1.length + w2.length + w3.length - 1;

            for (let attempt = 0; attempt < 80; attempt++) {
                const startPos = { row: 0, col: Math.floor(Math.random() * gridCols) };

                // Find exit on boundary, far from start, with parity ok
                const exitCands = [];
                for (let r = 0; r < gridRows; r++) {
                    for (let c = 0; c < gridCols; c++) {
                        if (!(r === 0 || r === gridRows - 1 || c === 0 || c === gridCols - 1)) continue;
                        if (r === startPos.row && c === startPos.col) continue;
                        if (parityOk(totalLen, startPos, { row: r, col: c })) {
                            exitCands.push({ row: r, col: c });
                        }
                    }
                }
                if (exitCands.length === 0) continue;
                exitCands.sort((a, b) => {
                    const da = Math.abs(a.row - startPos.row) + Math.abs(a.col - startPos.col);
                    const db = Math.abs(b.row - startPos.row) + Math.abs(b.col - startPos.col);
                    return db - da;
                });
                const exitPos = exitCands[Math.floor(Math.random() * Math.min(5, exitCands.length))];

                // Build one long path from start to exit
                const fullPath = buildExactPath(gridRows, gridCols, startPos, exitPos, totalLen, null);
                if (!fullPath) continue;

                // === Assemble level ===
                rows = gridRows;
                cols = gridCols;
                tiles = [];
                wallSet.clear();
                wordPaths = [];
                routes = [];
                startCell = { ...startPos };
                exitCell = { ...exitPos };
                currentDrawPath = [];
                pendingManualPath = null;
                wordInputBar.classList.add('hidden');

                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        let type = 'normal';
                        if (r === startPos.row && c === startPos.col) type = 'start';
                        else if (r === exitPos.row && c === exitPos.col) type = 'exit';
                        tiles.push({ row: r, col: c, letter: '', type });
                    }
                }

                // Split path into 3 word segments and assign letters
                const seg1 = fullPath.slice(0, w1.length);
                const seg2 = fullPath.slice(w1.length - 1, w1.length - 1 + w2.length);
                const seg3 = fullPath.slice(w1.length + w2.length - 2, w1.length + w2.length - 2 + w3.length);

                const words = [w1, w2, w3];
                const segs = [seg1, seg2, seg3];
                for (let s = 0; s < 3; s++) {
                    const upper = DictionaryService.toUpperTR(words[s]);
                    const startI = s === 0 ? 0 : 1; // skip shared cell for subsequent words
                    for (let i = startI; i < segs[s].length; i++) {
                        setTileLetter(segs[s][i].row, segs[s][i].col, upper[i]);
                    }
                }
                // Exit cell (last in fullPath) has no letter
                const exitTile = getTile(exitPos.row, exitPos.col);
                if (exitTile) exitTile.letter = '';

                // Register word paths
                wordPaths.push({ cells: [...seg1], word: w1 });
                wordPaths.push({ cells: [...seg2], word: w2 });
                wordPaths.push({ cells: [...seg3], word: w3 });

                // Walls: all → carve path → Prim's
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        if (c < cols - 1) wallSet.add(wallKey(r, c, r, c + 1));
                        if (r < rows - 1) wallSet.add(wallKey(r, c, r + 1, c));
                    }
                }
                for (let i = 0; i < fullPath.length - 1; i++) {
                    wallSet.delete(wallKey(fullPath[i].row, fullPath[i].col, fullPath[i + 1].row, fullPath[i + 1].col));
                }

                // Prim's
                const connected = new Set(fullPath.map(c => `${c.row},${c.col}`));
                const frontier = [];
                function addFrontier(r, c) {
                    for (const [dr, dc] of DIRECTIONS) {
                        const nr = r + dr, nc = c + dc;
                        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !connected.has(`${nr},${nc}`)) {
                            frontier.push({ r, c, nr, nc });
                        }
                    }
                }
                for (const key of connected) {
                    const [r, c] = key.split(',').map(Number);
                    addFrontier(r, c);
                }
                _shuffle(frontier);
                while (frontier.length > 0) {
                    const idx = Math.floor(Math.random() * frontier.length);
                    const edge = frontier[idx];
                    frontier[idx] = frontier[frontier.length - 1];
                    frontier.pop();
                    const nKey = `${edge.nr},${edge.nc}`;
                    if (connected.has(nKey)) continue;
                    wallSet.delete(wallKey(edge.r, edge.c, edge.nr, edge.nc));
                    connected.add(nKey);
                    addFrontier(edge.nr, edge.nc);
                }

                fillEmpty();
                routes = computeRoutes();

                requiredWordsHint.textContent = 'Tek yol: 3 kelime.';

                renderGrid();
                renderWordPaths();
                showToast(`Seviye oluşturuldu: ${words.map(w => DictionaryService.toUpperTR(w)).join(' → ')}`, 4000);
                return;
            }
            showToast('Seviye oluşturulamadı, tekrar deneyin!');
            return;
        }

        /* ========================================
         *  n=2,3: Independent multi-route generation.
         *  Routes diverge at start and follow different grid regions.
         *  Each route has its own 2-word chain.
         * ======================================== */

        /**
         * DFS path builder that creates snake-like winding paths.
         * Uses anti-straight penalty to force turns every 2-3 steps,
         * lateral bias to keep routes in their designated region,
         * and phased convergence toward the end target.
         */
        function buildBiasedPath(gridRows, gridCols, start, end, targetLen, blocked, biasCol) {
            const visited = blocked ? new Set(blocked) : new Set();
            const path = [{ ...start }];
            visited.add(`${start.row},${start.col}`);
            let iterations = 0;
            const MAX_STRAIGHT = 2; // force turn after this many same-direction steps

            function dfs(straightRun, lastDr, lastDc) {
                if (++iterations > 150000) return false;
                if (path.length === targetLen) {
                    const last = path[path.length - 1];
                    return last.row === end.row && last.col === end.col;
                }

                const current = path[path.length - 1];
                const remaining = targetLen - path.length;
                const distToEnd = Math.abs(current.row - end.row) + Math.abs(current.col - end.col);

                if (distToEnd > remaining) return false;
                if ((remaining - distToEnd) % 2 !== 0) return false;

                const dirs = _shuffle([[-1, 0], [1, 0], [0, -1], [0, 1]]);
                const progress = path.length / targetLen;
                const slack = remaining - distToEnd;

                dirs.sort((a, b) => {
                    const nrA = current.row + a[0], ncA = current.col + a[1];
                    const nrB = current.row + b[0], ncB = current.col + b[1];

                    // Base directional score (lower = preferred)
                    // Early: lateral bias + gentle downward pull (no exit-wander)
                    // Mid:   blend lateral + exit convergence
                    // Late:  pure exit convergence
                    let baseA, baseB;
                    if (progress < 0.5) {
                        // Lateral bias keeps route in its lane; mild row pull
                        // avoids horizontal-only zigzag. Anti-straight penalty
                        // creates the actual turns.
                        baseA = Math.abs(ncA - biasCol) * 1.5 + Math.abs(nrA - end.row) * 0.2;
                        baseB = Math.abs(ncB - biasCol) * 1.5 + Math.abs(nrB - end.row) * 0.2;
                    } else if (progress < 0.7) {
                        const latA = Math.abs(ncA - biasCol);
                        const latB = Math.abs(ncB - biasCol);
                        const edA = Math.abs(nrA - end.row) + Math.abs(ncA - end.col);
                        const edB = Math.abs(nrB - end.row) + Math.abs(ncB - end.col);
                        baseA = edA + latA * 0.5;
                        baseB = edB + latB * 0.5;
                    } else {
                        baseA = Math.abs(nrA - end.row) + Math.abs(ncA - end.col);
                        baseB = Math.abs(nrB - end.row) + Math.abs(ncB - end.col);
                    }

                    // Anti-straight penalty: prefer turning when we have slack.
                    // Distributed throughout path — not just at start.
                    let penA = 0, penB = 0;
                    if (slack >= 2 && path.length >= 2) {
                        const contA = (a[0] === lastDr && a[1] === lastDc);
                        const contB = (b[0] === lastDr && b[1] === lastDc);
                        const strength = progress < 0.7 ? 6 : 2;
                        if (straightRun >= MAX_STRAIGHT) {
                            if (contA) penA += strength;
                            if (contB) penB += strength;
                        } else if (straightRun >= 1) {
                            if (contA) penA += strength * 0.6;
                            if (contB) penB += strength * 0.6;
                        }
                    }

                    return (baseA + penA) - (baseB + penB);
                });

                for (const [dr, dc] of dirs) {
                    const nr = current.row + dr;
                    const nc = current.col + dc;
                    const key = `${nr},${nc}`;
                    if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols && !visited.has(key)) {
                        path.push({ row: nr, col: nc });
                        visited.add(key);
                        const newRun = (dr === lastDr && dc === lastDc) ? straightRun + 1 : 1;
                        if (dfs(newRun, dr, dc)) return true;
                        path.pop();
                        visited.delete(key);
                    }
                }
                return false;
            }

            return dfs(0, 0, 0) ? path : null;
        }

        for (let attempt = 0; attempt < 100; attempt++) {
            // Pick start on top row, avoid corners for n=3
            let startCol;
            if (numPaths >= 3) {
                startCol = 1 + Math.floor(Math.random() * (gridCols - 2));
            } else {
                startCol = Math.floor(Math.random() * gridCols);
            }
            const startPos = { row: 0, col: startCol };

            // Pick exit on boundary with >= numPaths in-grid neighbors, far from start
            const exitCands = [];
            for (let r = 0; r < gridRows; r++) {
                for (let c = 0; c < gridCols; c++) {
                    if (!(r === 0 || r === gridRows - 1 || c === 0 || c === gridCols - 1)) continue;
                    if (r === startPos.row && c === startPos.col) continue;
                    const nbrs = gridNeighbors(r, c, gridRows, gridCols);
                    if (nbrs.length < numPaths) continue;
                    const dist = Math.abs(r - startPos.row) + Math.abs(c - startPos.col);
                    if (dist < Math.floor((gridRows + gridCols) / 4)) continue;
                    exitCands.push({ row: r, col: c, nbrs, dist });
                }
            }
            if (exitCands.length === 0) continue;
            // Prefer exit far from start
            exitCands.sort((a, b) => b.dist - a.dist);
            const exitInfo = exitCands[Math.floor(Math.random() * Math.min(5, exitCands.length))];
            const exitPos = { row: exitInfo.row, col: exitInfo.col };

            // Select numPaths exit neighbors as targets (maximize spread)
            let targets;
            if (numPaths === 2 && exitInfo.nbrs.length >= 2) {
                let bestPair = null, bestDist = -1;
                for (let i = 0; i < exitInfo.nbrs.length; i++) {
                    for (let j = i + 1; j < exitInfo.nbrs.length; j++) {
                        const d = Math.abs(exitInfo.nbrs[i].row - exitInfo.nbrs[j].row)
                                + Math.abs(exitInfo.nbrs[i].col - exitInfo.nbrs[j].col);
                        if (d > bestDist) { bestDist = d; bestPair = [exitInfo.nbrs[i], exitInfo.nbrs[j]]; }
                    }
                }
                targets = bestPair;
            } else if (numPaths === 3 && exitInfo.nbrs.length >= 3) {
                // Pick 3 most spread-out neighbors
                let bestTriple = null, bestSum = -1;
                for (let i = 0; i < exitInfo.nbrs.length; i++) {
                    for (let j = i + 1; j < exitInfo.nbrs.length; j++) {
                        for (let k = j + 1; k < exitInfo.nbrs.length; k++) {
                            const sum = Math.abs(exitInfo.nbrs[i].col - exitInfo.nbrs[j].col)
                                      + Math.abs(exitInfo.nbrs[i].col - exitInfo.nbrs[k].col)
                                      + Math.abs(exitInfo.nbrs[j].col - exitInfo.nbrs[k].col);
                            if (sum > bestSum) {
                                bestSum = sum;
                                bestTriple = [exitInfo.nbrs[i], exitInfo.nbrs[j], exitInfo.nbrs[k]];
                            }
                        }
                    }
                }
                targets = bestTriple;
            } else {
                _shuffle(exitInfo.nbrs);
                targets = exitInfo.nbrs.slice(0, numPaths);
            }
            if (!targets || targets.length < numPaths) continue;

            // Sort targets by column for consistent lateral assignment
            targets.sort((a, b) => a.col - b.col);

            // Compute lateral bias columns (spread evenly across grid width)
            const biasCols = [];
            for (let r = 0; r < numPaths; r++) {
                biasCols.push(Math.round((gridCols - 1) * (r + 0.5) / numPaths));
            }

            // Read user's required words setting — this is the minimum (short route).
            // Long routes get +1 word for asymmetry.
            const reqWords = Math.max(1, +inputRequiredWords.value || 2);
            const shortRouteIdx = Math.floor(Math.random() * numPaths);

            // Max word length — keep at 7 for up to 4 words to ensure enough
            // path slack for winding/snake-like routes
            function maxWordLen(nWords) {
                if (nWords <= 4) return 7;
                return 6;
            }

            // For each route: store target info + word count
            const routeInfo = [];
            for (let r = 0; r < numPaths; r++) {
                const dist = Math.abs(startPos.row - targets[r].row) + Math.abs(startPos.col - targets[r].col);
                const nWords = (r === shortRouteIdx) ? reqWords : reqWords + 1;
                routeInfo.push({ target: targets[r], dist, nWords, biasCol: biasCols[r] });
            }

            // Build routes sequentially using generalized N-word chain
            const routePaths = [];
            const routeWords = [];
            let startLetter = null;
            let allRoutesOk = true;
            const usedWords = new Set();

            for (let r = 0; r < numPaths; r++) {
                const info = routeInfo[r];
                const nw = info.nWords;
                const mwl = maxWordLen(nw);
                let routeBuilt = false;

                // Minimum slack: extra steps beyond manhattan distance for winding paths
                const MIN_SLACK = Math.max(2, Math.min(6, Math.floor(info.dist * 0.35)));
                // Compute minimum sum of word lengths to achieve that slack
                const minSum = info.dist + nw + MIN_SLACK;
                // Adaptive min word length: bias toward longer words when distance is large
                const avgNeeded = Math.ceil(minSum / nw);
                const minWL = Math.max(3, Math.min(avgNeeded - 1, mwl - 2));

                for (let wordAttempt = 0; wordAttempt < 60; wordAttempt++) {
                    // Pick random word lengths biased toward longer words
                    const lens = [];
                    for (let w = 0; w < nw; w++) lens.push(minWL + Math.floor(Math.random() * (mwl - minWL + 1)));

                    // Parity check: path = sum - (nw-1), steps = sum - nw
                    // (sum - nw - dist) % 2 === 0 → sum % 2 === (nw + dist) % 2
                    let sum = lens.reduce((a, b) => a + b, 0);
                    if (sum % 2 !== (nw + info.dist) % 2) {
                        // Fix parity by adjusting last word length ±1
                        if (lens[nw - 1] < mwl) lens[nw - 1]++;
                        else if (lens[nw - 1] > 3) lens[nw - 1]--;
                        else continue;
                        sum = lens.reduce((a, b) => a + b, 0);
                    }
                    const totalLen = sum - (nw - 1);
                    if (totalLen - 1 < info.dist) continue; // path too short for manhattan distance

                    // Ensure enough slack for winding paths
                    const slack = totalLen - 1 - info.dist;
                    if (slack < MIN_SLACK) continue;

                    // Pick N words as a chain
                    const words = [];
                    let chainOk = true;
                    for (let w = 0; w < nw; w++) {
                        let word;
                        if (w === 0) {
                            // First word
                            if (r === 0 && startLetter === null) {
                                word = DictionaryService.getRandomWordOfLength(lens[0]);
                                if (!word || usedWords.has(word)) { chainOk = false; break; }
                                startLetter = word[0];
                            } else {
                                const cands = DictionaryService.getSuggestions(startLetter, 500)
                                    .filter(x => x.length === lens[0] && !usedWords.has(x));
                                if (cands.length === 0) { chainOk = false; break; }
                                word = cands[Math.floor(Math.random() * cands.length)];
                            }
                        } else {
                            // Chain from previous word's last letter
                            const chainLetter = words[w - 1][words[w - 1].length - 1];
                            const cands = DictionaryService.getSuggestions(chainLetter, 500)
                                .filter(x => x.length === lens[w] && !usedWords.has(x) && !words.includes(x));
                            if (cands.length === 0) { chainOk = false; break; }
                            word = cands[Math.floor(Math.random() * cands.length)];
                        }
                        words.push(word);
                    }
                    if (!chainOk || words.length !== nw) continue;

                    // Build blocked set
                    const blocked = new Set();
                    for (let prev = 0; prev < r; prev++) {
                        for (let i = 1; i < routePaths[prev].length; i++) {
                            blocked.add(`${routePaths[prev][i].row},${routePaths[prev][i].col}`);
                        }
                    }
                    for (let t = 0; t < numPaths; t++) {
                        if (t !== r) blocked.add(`${targets[t].row},${targets[t].col}`);
                    }
                    blocked.add(`${exitPos.row},${exitPos.col}`);

                    const path = buildBiasedPath(gridRows, gridCols, startPos, info.target, totalLen, blocked, info.biasCol);
                    if (!path) continue;

                    routePaths.push(path);
                    routeWords.push(words);
                    for (const w of words) usedWords.add(w);
                    routeBuilt = true;
                    break;
                }

                if (!routeBuilt) { allRoutesOk = false; break; }
            }
            if (!allRoutesOk) continue;

            // === All routes built — assemble the level ===
            rows = gridRows;
            cols = gridCols;
            tiles = [];
            wallSet.clear();
            wordPaths = [];
            routes = [];
            startCell = { ...startPos };
            exitCell = { ...exitPos };
            currentDrawPath = [];
            pendingManualPath = null;
            wordInputBar.classList.add('hidden');

            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    let type = 'normal';
                    if (r === startPos.row && c === startPos.col) type = 'start';
                    else if (r === exitPos.row && c === exitPos.col) type = 'exit';
                    tiles.push({ row: r, col: c, letter: '', type });
                }
            }

            // Assign letters for each route
            for (let r = 0; r < numPaths; r++) {
                const path = routePaths[r];
                const words = routeWords[r];
                let offset = 0;
                for (let w = 0; w < words.length; w++) {
                    const upper = DictionaryService.toUpperTR(words[w]);
                    const startI = (w === 0) ? 0 : 1; // skip chain overlap cell
                    for (let i = startI; i < words[w].length; i++) {
                        setTileLetter(path[offset + i].row, path[offset + i].col, upper[i]);
                    }
                    offset += words[w].length - 1; // advance by word length minus chain overlap
                }
            }
            // Exit cell has no letter
            const exitTile = getTile(exitPos.row, exitPos.col);
            if (exitTile) exitTile.letter = '';

            // Register word paths
            for (let r = 0; r < numPaths; r++) {
                const path = routePaths[r];
                const words = routeWords[r];
                let offset = 0;
                for (let w = 0; w < words.length; w++) {
                    const seg = path.slice(offset, offset + words[w].length);
                    wordPaths.push({ cells: [...seg], word: words[w] });
                    offset += words[w].length - 1;
                }
            }

            // Walls: all internal → carve route paths → carve target-to-exit → Prim's
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (c < cols - 1) wallSet.add(wallKey(r, c, r, c + 1));
                    if (r < rows - 1) wallSet.add(wallKey(r, c, r + 1, c));
                }
            }
            for (const pathArr of routePaths) {
                for (let i = 0; i < pathArr.length - 1; i++) {
                    wallSet.delete(wallKey(pathArr[i].row, pathArr[i].col, pathArr[i + 1].row, pathArr[i + 1].col));
                }
            }
            for (const target of targets) {
                wallSet.delete(wallKey(target.row, target.col, exitPos.row, exitPos.col));
            }

            // Prim's to connect remaining cells
            const connected = new Set();
            for (const pathArr of routePaths) {
                for (const c of pathArr) connected.add(`${c.row},${c.col}`);
            }
            connected.add(`${exitPos.row},${exitPos.col}`);
            const frontier = [];
            function addFrontier2(r, c) {
                for (const [dr, dc] of DIRECTIONS) {
                    const nr = r + dr, nc = c + dc;
                    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !connected.has(`${nr},${nc}`)) {
                        frontier.push({ r, c, nr, nc });
                    }
                }
            }
            for (const key of connected) {
                const [r, c] = key.split(',').map(Number);
                addFrontier2(r, c);
            }
            _shuffle(frontier);
            while (frontier.length > 0) {
                const idx = Math.floor(Math.random() * frontier.length);
                const edge = frontier[idx];
                frontier[idx] = frontier[frontier.length - 1];
                frontier.pop();
                const nKey = `${edge.nr},${edge.nc}`;
                if (connected.has(nKey)) continue;
                wallSet.delete(wallKey(edge.r, edge.c, edge.nr, edge.nc));
                connected.add(nKey);
                addFrontier2(edge.nr, edge.nc);
            }

            // Build routes array directly (no computeRoutes)
            routes = routePaths.map(p => {
                const s = new Set();
                p.forEach(c => s.add(`${c.row},${c.col}`));
                s.add(`${exitPos.row},${exitPos.col}`);
                return s;
            });

            fillEmpty();

            const minWords = Math.min(...routeWords.map(ws => ws.length));
            requiredWordsHint.textContent =
                `${numPaths} bağımsız yol. Kısa yol: ${minWords}, uzun yol: ${Math.max(...routeWords.map(ws => ws.length))} kelime.`;

            renderGrid();
            renderWordPaths();

            const allWords = routeWords.map(ws =>
                ws.map(w => DictionaryService.toUpperTR(w)).join('→'));
            showToast(`Seviye oluşturuldu: ${allWords.join(' | ')}`, 5000);
            return;
        }

        showToast('Seviye oluşturulamadı, tekrar deneyin!');
    }

    // ---- Export JSON ----
    async function exportJSON() {
        if (!startCell) {
            showToast('Başlangıç hücresi koyun!');
            return;
        }
        if (!exitCell) {
            showToast('Çıkış hücresi koyun!');
            return;
        }

        // Ask for level number
        let levelNum;
        let suggestedNum = '1';

        while (true) {
            const input = prompt(`Level numarası girin:`, suggestedNum);
            if (input === null) return; // cancelled

            levelNum = parseInt(input, 10);
            if (isNaN(levelNum) || levelNum < 1) {
                showToast('Geçersiz level numarası!');
                continue;
            }

            // Check if file already exists
            try {
                const resp = await fetch(`../assets/data/levels/level_${levelNum}.json`);
                if (resp.ok) {
                    const override = confirm(
                        `level_${levelNum}.json zaten mevcut!\n\n` +
                        `Tamam → Üzerine yaz\n` +
                        `İptal → Farklı numara seç`
                    );
                    if (!override) {
                        suggestedNum = String(levelNum + 1);
                        continue; // re-prompt with next number
                    }
                }
            } catch (e) {
                // Fetch failed — file doesn't exist or no server, proceed
            }

            break;
        }

        const reqWords = +inputRequiredWords.value || 3;
        const fileName = `level_${levelNum}.json`;

        // Build tiles
        const exportTiles = tiles.map(t => {
            const obj = { row: t.row, col: t.col, letter: t.letter, type: t.type };
            if (t.type === 'exit') {
                obj.meta = { requiredWords: reqWords };
            }
            return obj;
        });

        const segment = {
            rows,
            tiles: exportTiles,
            walls: [...wallSet],
            start: { row: startCell.row, col: startCell.col },
            exit: { row: exitCell.row, col: exitCell.col },
            requiredWords: reqWords,
            transition: 'up',
        };

        const level = {
            id: levelNum,
            name: `Bölüm ${levelNum}`,
            world: 'garden',
            par: Math.ceil(rows * 1.5),
            segments: [segment],
        };

        const json = JSON.stringify(level, null, 2);

        // Try File System Access API for direct save to levels folder
        if (window.showSaveFilePicker) {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: fileName,
                    types: [{
                        description: 'JSON Files',
                        accept: { 'application/json': ['.json'] },
                    }],
                });
                const writable = await handle.createWritable();
                await writable.write(json);
                await writable.close();
                showToast(`Level ${levelNum} kaydedildi`);
                return;
            } catch (e) {
                if (e.name === 'AbortError') return; // user cancelled picker
                // Fall through to blob download
            }
        }

        // Fallback: blob download
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`${fileName} indirildi`);
    }

    // ---- Import JSON ----
    function importJSON(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                const seg = data.segments ? data.segments[0] : data;

                rows = seg.rows || 10;
                cols = 8;
                inputRows.value = rows;

                // Init tiles
                tiles = [];
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        tiles.push({ row: r, col: c, letter: '', type: 'normal' });
                    }
                }

                // Apply imported tiles
                if (seg.tiles) {
                    for (const t of seg.tiles) {
                        const existing = getTile(t.row, t.col);
                        if (existing) {
                            existing.letter = t.letter || '';
                            existing.type = t.type || 'normal';
                        }
                    }
                }

                // Walls
                wallSet.clear();
                if (seg.walls) {
                    for (const w of seg.walls) wallSet.add(w);
                }

                // Start / exit
                startCell = seg.start || null;
                exitCell = seg.exit || null;

                // Required words
                if (seg.requiredWords) {
                    inputRequiredWords.value = seg.requiredWords;
                }

                wordPaths = [];
                currentDrawPath = [];
                pendingManualPath = null;
                wordInputBar.classList.add('hidden');

                renderGrid();
                renderWordPaths();
                showToast('Level yüklendi');
            } catch (err) {
                showToast('JSON parse hatası: ' + err.message);
            }
        };
        reader.readAsText(file);
    }

    // ---- Test in Game ----
    function testInGame() {
        if (!startCell || !exitCell) {
            showToast('Başlangıç ve çıkış koyun!');
            return;
        }

        const reqWords = +inputRequiredWords.value || 3;
        const exportTiles = tiles.map(t => {
            const obj = { row: t.row, col: t.col, letter: t.letter, type: t.type };
            if (t.type === 'exit') obj.meta = { requiredWords: reqWords };
            return obj;
        });

        const segment = {
            rows,
            tiles: exportTiles,
            walls: [...wallSet],
            start: { row: startCell.row, col: startCell.col },
            exit: { row: exitCell.row, col: exitCell.col },
            requiredWords: reqWords,
            transition: 'up',
        };

        const level = {
            id: 999,
            name: 'Editor Test',
            world: 'garden',
            par: Math.ceil(rows * 1.5),
            segments: [segment],
        };

        localStorage.setItem('editorTestLevel', JSON.stringify(level));
        window.open('../index.html?editorTest=1', '_blank');
        showToast('Oyun yeni sekmede açıldı');
    }

    // ---- Clear functions ----
    function clearWalls() {
        wallSet.clear();
        renderGrid();
        showToast('Duvarlar temizlendi');
    }

    function clearAll() {
        if (!confirm('Tüm veriyi silmek istediğinize emin misiniz?')) return;
        initGrid();
        showToast('Her şey temizlendi');
    }

    // ---- Bind events ----
    btnNewGrid.addEventListener('click', () => {
        rows = Math.max(4, Math.min(20, +inputRows.value || 10));
        cols = Math.max(4, Math.min(12, +inputCols.value || 8));
        inputRows.value = rows;
        inputCols.value = cols;
        initGrid();
    });

    btnSetStart.addEventListener('click', () => setMode(mode === 'setStart' ? 'select' : 'setStart'));
    btnSetExit.addEventListener('click', () => setMode(mode === 'setExit' ? 'select' : 'setExit'));

    chkAutoWord.addEventListener('change', () => {
        pathDesignerEnabled = chkAutoWord.checked;
    });

    btnGenerate.addEventListener('click', generateLevel);
    btnFillEmpty.addEventListener('click', fillEmpty);
    btnRandomWalls.addEventListener('click', generateRandomWalls);
    btnClearWalls.addEventListener('click', clearWalls);
    btnClearAll.addEventListener('click', clearAll);
    btnExport.addEventListener('click', exportJSON);
    btnTest.addEventListener('click', testInGame);

    btnImport.addEventListener('click', () => fileImport.click());
    fileImport.addEventListener('change', (e) => {
        if (e.target.files[0]) importJSON(e.target.files[0]);
        e.target.value = '';
    });

    btnWordOk.addEventListener('click', onWordOk);
    btnWordCancel.addEventListener('click', onWordCancel);
    wordInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') onWordOk();
        if (e.key === 'Escape') onWordCancel();
    });

    // ---- Load dictionary and init ----
    EventBus.on('dictionaryReady', async () => {
        console.log('Dictionary ready, loading frequencies...');
        await DictionaryService.loadFrequencies('../assets/data/dictionary/word_freq.txt');
        initGrid();
    });

    DictionaryService.loadFromURL('../assets/data/dictionary/turkish_words.txt');
})();
