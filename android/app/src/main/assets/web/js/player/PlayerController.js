/**
 * PlayerController - Manages player position, movement validation, and game flow.
 * Listens to InputController events and coordinates GridManager, WordBuilder, DictionaryService.
 *
 * Maze mode: free movement during gestures, validation on gesture end.
 * If accumulated word is valid → auto-bank. If not a valid prefix → rollback gesture.
 */
const PlayerController = (() => {
    let currentTile = null;
    let active = false;
    let gestureStartLen = 0; // path length at start of gesture (for rollback)

    /**
     * Start the player at the given tile.
     * @param {Tile} startTile
     */
    function placeAtStart(startTile) {
        WordBuilder.clear();
        currentTile = startTile;
        currentTile.setState(Tile.State.CURRENT);
        WordBuilder.addTile(currentTile);
        gestureStartLen = WordBuilder.getLength();
        active = true;
        InputController.enable();
    }

    /**
     * Attempt to move to a specific tile (from tap/drag).
     * @param {Tile} targetTile
     * @returns {boolean}
     */
    function tryMoveTo(targetTile) {
        if (!active || !currentTile) return false;

        // Backtracking: if tapping the previous tile, undo
        if (WordBuilder.isPreviousTile(targetTile)) {
            return doUndo();
        }

        // Must be adjacent and no wall between
        if (!GridManager.canMoveBetween(currentTile.row, currentTile.col, targetTile.row, targetTile.col)) {
            return false;
        }

        return executeMove(targetTile);
    }

    /**
     * Attempt to move in a direction (from swipe/keyboard).
     * @param {number} dr - Row delta (-1, 0, 1)
     * @param {number} dc - Col delta (-1, 0, 1)
     * @returns {boolean}
     */
    function tryMoveDirection(dr, dc) {
        if (!active || !currentTile) return false;

        const nr = currentTile.row + dr;
        const nc = currentTile.col + dc;
        const targetTile = GridManager.getTile(nr, nc);
        if (!targetTile) return false;

        // Backtracking (check before wall — previous tile was already traversed)
        if (WordBuilder.isPreviousTile(targetTile)) {
            return doUndo();
        }

        // Check wall between current and target
        if (!GridManager.canMoveBetween(currentTile.row, currentTile.col, nr, nc)) {
            return false;
        }

        return executeMove(targetTile);
    }

    /**
     * Commit a move to the target tile.
     */
    function commitMove(targetTile) {
        // Handle cracked tile usage
        if (targetTile.type === Tile.Type.CRACKED) {
            targetTile.useCracked();
        }

        // Gate unlock flash
        if (targetTile.type === Tile.Type.GATE) {
            targetTile.flash('tile--gate-unlock');
            EventBus.emit('gateUnlocked', { tile: targetTile });
        }

        // Update tile states
        currentTile.setState(Tile.State.VISITED);
        targetTile.setState(Tile.State.CURRENT);
        currentTile = targetTile;

        // Update word
        const result = WordBuilder.addTile(targetTile);

        // Flash valid feedback
        targetTile.flash('tile--valid-flash');
        EventBus.emit('playerMoved', { tile: targetTile, word: result.word });

        // Check if reached exit
        if (targetTile.type === Tile.Type.EXIT) {
            // Auto-bank current word if valid (don't wait for gestureEnd)
            const currentWord = WordBuilder.getCurrentWord();
            if (currentWord.length >= 2 && DictionaryService.isWord(currentWord)) {
                WordBuilder.bankCurrentWord();
                gestureStartLen = WordBuilder.getLength();
            }

            if (WordBuilder.canExit()) {
                active = false;
                InputController.disable();
                EventBus.emit('exitReached', {
                    word: WordBuilder.getCurrentWord(),
                    bankedWords: WordBuilder.getBankedWords(),
                });
            } else {
                EventBus.emit('exitDenied', {
                    tile: targetTile,
                    bankedCount: WordBuilder.getBankedCount(),
                    required: WordBuilder.getRequiredWords(),
                });
            }
        }

        return true;
    }

    /**
     * Core move logic — validates and executes a move to the target tile.
     * In maze mode: always allow movement (validation happens on gestureEnd).
     */
    function executeMove(targetTile) {
        // Already visited?
        if (WordBuilder.containsTile(targetTile)) {
            flashInvalid(currentTile);
            return false;
        }

        // Walkable?
        if (!targetTile.isWalkable()) {
            flashInvalid(currentTile);
            return false;
        }

        // Gate check
        if (!targetTile.canPassGate(WordBuilder.getLength())) {
            flashInvalid(targetTile);
            EventBus.emit('gateDenied', {
                tile: targetTile,
                required: targetTile.meta.requiredLength,
                current: WordBuilder.getLength(),
            });
            return false;
        }

        // In maze mode: allow all moves, defer validation to gestureEnd
        return commitMove(targetTile);
    }

    /**
     * Called on gestureEnd — validate the accumulated word.
     * Valid word → bank. Valid prefix → keep building. Neither → rollback gesture.
     */
    function validateOnGestureEnd() {
        if (!active) return;

        const word = WordBuilder.getCurrentWord();

        // Skip validation for single-character paths from start (nothing to validate yet)
        if (word.length <= 1 && WordBuilder.getBankedCount() === 0) {
            return;
        }

        const isWord = word.length >= 2 && DictionaryService.isWord(word);
        const isPrefix = DictionaryService.isPrefix(word);

        if (isWord) {
            // Complete valid word — bank it
            WordBuilder.bankCurrentWord();
            // Update gestureStartLen to current position (post-bank)
            gestureStartLen = WordBuilder.getLength();

            // Re-check exit: player may have swiped onto exit in the same gesture
            if (currentTile && currentTile.type === Tile.Type.EXIT && WordBuilder.canExit()) {
                active = false;
                InputController.disable();
                EventBus.emit('exitReached', {
                    word: WordBuilder.getCurrentWord(),
                    bankedWords: WordBuilder.getBankedWords(),
                });
            }
        } else if (isPrefix) {
            // Valid prefix — player is building a word, keep going
            gestureStartLen = WordBuilder.getLength();
        } else {
            // Not a valid prefix — rollback this gesture's moves
            const rollbackCount = WordBuilder.getLength() - gestureStartLen;
            if (rollbackCount > 0) {
                for (let i = 0; i < rollbackCount; i++) {
                    doUndo();
                }
                EventBus.emit('invalidPrefix', { attempted: word });
            }
        }
    }

    /** Undo the entire current word, or undo the last banked word in one press. */
    function doUndoWord() {
        // Helper: strip all tiles down to path length 1, resetting their state
        function stripPath() {
            while (WordBuilder.getLength() > 1) {
                const tile = WordBuilder.removeLast();
                if (!tile) break;
                tile.setState(Tile.State.NORMAL);
                if (tile.type === Tile.Type.CRACKED) {
                    tile.usesRemaining = Math.min(tile.usesRemaining + 1, tile.meta.maxUses || 2);
                    tile.render();
                }
            }
        }

        // If building a partial word (path > 1), clear it first
        if (WordBuilder.getLength() > 1) {
            stripPath();
            currentTile = WordBuilder.getLastTile();
            if (currentTile) currentTile.setState(Tile.State.CURRENT);
            gestureStartLen = WordBuilder.getLength();
            EventBus.emit('playerUndid', { tile: currentTile, word: WordBuilder.getCurrentWord() });
            return true;
        }

        // At bank point — undo the last bank AND strip its restored tiles
        if (WordBuilder.undoBank()) {
            // undoBank restored the previous word path with VISITED states.
            // Strip those tiles so the player jumps back to before that word started.
            stripPath();
            currentTile = WordBuilder.getLastTile();
            if (currentTile) currentTile.setState(Tile.State.CURRENT);
            gestureStartLen = WordBuilder.getLength();
            EventBus.emit('playerUndid', { tile: currentTile, word: WordBuilder.getCurrentWord() });
            return true;
        }

        return false;
    }

    /** Undo the last move, or undo the last bank if at path start. */
    function doUndo() {
        const removed = WordBuilder.removeLast();
        if (!removed) {
            // Can't remove a tile — try undoing the last bank
            if (WordBuilder.undoBank()) {
                currentTile = WordBuilder.getLastTile();
                gestureStartLen = WordBuilder.getLength();
                return true;
            }
            return false;
        }

        // Restore removed tile state
        removed.setState(Tile.State.NORMAL);

        // Restore cracked tile if needed (re-add a use)
        if (removed.type === Tile.Type.CRACKED) {
            removed.usesRemaining = Math.min(removed.usesRemaining + 1, removed.meta.maxUses || 2);
            removed.render();
        }

        // Update current tile
        currentTile = WordBuilder.getLastTile();
        if (currentTile) {
            currentTile.setState(Tile.State.CURRENT);
        }

        EventBus.emit('playerUndid', { tile: removed, word: WordBuilder.getCurrentWord() });
        return true;
    }

    function flashInvalid(tile) {
        if (tile) tile.flash('tile--invalid-shake');
    }

    function stop() {
        active = false;
        InputController.disable();
    }

    // --- Listen to input events ---
    EventBus.on('tileSelected', ({ row, col }) => {
        const tile = GridManager.getTile(row, col);
        if (tile) tryMoveTo(tile);
    });

    EventBus.on('swipeDirection', ({ dr, dc }) => {
        tryMoveDirection(dr, dc);
    });

    EventBus.on('undoRequested', () => {
        doUndo();
    });

    EventBus.on('gestureStart', () => {
        if (active) {
            gestureStartLen = WordBuilder.getLength();
        }
    });

    EventBus.on('gestureEnd', () => {
        if (active) {
            validateOnGestureEnd();
        }
    });

    return {
        placeAtStart,
        tryMoveTo,
        tryMoveDirection,
        doUndo,
        doUndoWord,
        stop,
        getCurrentTile: () => currentTile,
        isActive: () => active,
    };
})();
