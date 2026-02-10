/**
 * WordBuilder - Tracks the letter sequence as the player moves through tiles.
 * Validates prefixes and complete words against DictionaryService.
 * Supports word banking with undo history.
 */
const WordBuilder = (() => {
    let path = [];           // Array of Tile references
    let word = '';            // Current accumulated string
    let visitedKeys = null;   // Set of "row,col" strings for O(1) containsTile

    // Banking state
    let bankedWords = [];     // Array of completed word strings
    let requiredWords = 0;    // Words needed before exit (0 = no banking / tutorial)
    let bankHistory = [];     // Stack of pre-bank snapshots for undo

    function tileKey(tile) {
        return tile.row + ',' + tile.col;
    }

    function rebuildVisited() {
        visitedKeys = new Set(path.map(t => tileKey(t)));
    }

    return {
        /**
         * Add a tile to the current path.
         * @param {Tile} tile
         * @returns {{ word: string, isPrefix: boolean, isWord: boolean }}
         */
        addTile(tile) {
            path.push(tile);
            word += tile.letter;
            if (visitedKeys) {
                visitedKeys.add(tileKey(tile));
            } else {
                rebuildVisited();
            }

            const result = {
                word,
                isPrefix: DictionaryService.isPrefix(word),
                isWord: word.length >= 2 && DictionaryService.isWord(word),
            };

            EventBus.emit('wordChanged', result);
            return result;
        },

        /**
         * Remove the last tile (undo). Returns the removed tile or null.
         * @returns {Tile|null}
         */
        removeLast() {
            if (path.length <= 1) return null; // Can't undo past start
            const removed = path.pop();
            word = word.slice(0, -removed.letter.length);
            if (visitedKeys) {
                visitedKeys.delete(tileKey(removed));
            }

            EventBus.emit('wordChanged', {
                word,
                isPrefix: DictionaryService.isPrefix(word),
                isWord: word.length >= 2 && DictionaryService.isWord(word),
            });

            return removed;
        },

        /** Get the current word string. */
        getCurrentWord: () => word,

        /** Get the full path of tiles. */
        getPath: () => [...path],

        /** Get the number of tiles in the path. */
        getLength: () => path.length,

        /** Get the last tile in the path (current player position). */
        getLastTile: () => path.length > 0 ? path[path.length - 1] : null,

        /** Check if a tile is already in the path. O(1). */
        containsTile(tile) {
            if (!visitedKeys) return false;
            return visitedKeys.has(tileKey(tile));
        },

        /** Check if a tile is the second-to-last (for backtracking). */
        isPreviousTile(tile) {
            if (path.length < 2) return false;
            const prev = path[path.length - 2];
            return prev.row === tile.row && prev.col === tile.col;
        },

        /** Set the number of words required before exit. */
        setRequiredWords(count) {
            requiredWords = count;
            EventBus.emit('requiredWordsSet', { required: count });
        },

        /** Get the required words count. */
        getRequiredWords: () => requiredWords,

        /** Get the banked words array. */
        getBankedWords: () => [...bankedWords],

        /** Get the number of banked words. */
        getBankedCount: () => bankedWords.length,

        /** Check if enough words are banked to exit. */
        canExit() {
            return bankedWords.length >= requiredWords;
        },

        /** Check if there's a bank to undo. */
        canUndoBank: () => bankHistory.length > 0,

        /**
         * Bank the current word: push to bankedWords, mark path tiles as BANKED,
         * restart path from current tile. Saves snapshot for undo.
         * @returns {string} the banked word
         */
        bankCurrentWord() {
            const bankedWord = word;

            // Save snapshot for undo
            bankHistory.push({
                path: [...path],
                word: word,
            });

            bankedWords.push(bankedWord);

            // Mark all path tiles except the current (last) as BANKED
            const currentTile = path[path.length - 1];
            for (let i = 0; i < path.length - 1; i++) {
                path[i].setState(Tile.State.BANKED);
            }

            // Restart path from current tile only
            path = [currentTile];
            word = currentTile.letter;
            rebuildVisited();

            EventBus.emit('wordBanked', {
                word: bankedWord,
                bankedCount: bankedWords.length,
                required: requiredWords,
            });
            EventBus.emit('wordChanged', {
                word,
                isPrefix: DictionaryService.isPrefix(word),
                isWord: word.length >= 2 && DictionaryService.isWord(word),
            });

            return bankedWord;
        },

        /**
         * Undo the last bank: restore previous path, remove last banked word.
         * @returns {boolean} true if a bank was undone
         */
        undoBank() {
            if (bankHistory.length === 0) return false;

            const prev = bankHistory.pop();
            bankedWords.pop();

            // Reset current tile (post-bank start) to NORMAL
            if (path.length > 0) {
                path[0].setState(Tile.State.NORMAL);
            }

            // Restore previous path and word
            path = prev.path;
            word = prev.word;
            rebuildVisited();

            // Restore tile states: all but last → VISITED, last → CURRENT
            for (let i = 0; i < path.length - 1; i++) {
                path[i].setState(Tile.State.VISITED);
            }
            if (path.length > 0) {
                path[path.length - 1].setState(Tile.State.CURRENT);
            }

            EventBus.emit('wordUnbanked', {
                bankedCount: bankedWords.length,
                required: requiredWords,
            });
            EventBus.emit('wordChanged', {
                word,
                isPrefix: DictionaryService.isPrefix(word),
                isWord: word.length >= 2 && DictionaryService.isWord(word),
            });

            return true;
        },

        /** Reset the word builder completely. */
        clear() {
            path = [];
            word = '';
            visitedKeys = new Set();
            bankedWords = [];
            requiredWords = 0;
            bankHistory = [];
            EventBus.emit('wordChanged', { word: '', isPrefix: false, isWord: false });
        },
    };
})();
