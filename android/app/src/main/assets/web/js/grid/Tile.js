/**
 * Tile - Represents a single cell in the grid.
 */
class Tile {
    static Type = {
        NORMAL: 'normal',
        WALL: 'wall',
        EMPTY: 'empty',
        START: 'start',
        EXIT: 'exit',
        GATE: 'gate',
        CRACKED: 'cracked',
    };

    static State = {
        NORMAL: 'normal',
        VISITED: 'visited',
        CURRENT: 'current',
        BANKED: 'banked',
    };

    /**
     * @param {number} row
     * @param {number} col
     * @param {string} letter
     * @param {string} type - Tile.Type value
     * @param {object} [meta] - Extra data (e.g. { requiredLength: 4 } for gates, { maxUses: 2 } for cracked)
     */
    constructor(row, col, letter = '', type = Tile.Type.NORMAL, meta = {}) {
        this.row = row;
        this.col = col;
        this.letter = letter;
        this.type = type;
        this.state = Tile.State.NORMAL;
        this.meta = meta;

        // Cracked tile usage tracking
        this.usesRemaining = type === Tile.Type.CRACKED ? (meta.maxUses || 2) : 0;

        // Edge-based walls (set by GridManager after construction)
        this.walls = { top: false, right: false, bottom: false, left: false };

        this.element = null;
    }

    /** Bind this tile's data to a pooled DOM element. */
    bindElement(el) {
        this.element = el;
        this.render();
    }

    /** Update the DOM element to reflect current tile state. */
    render() {
        const el = this.element;
        if (!el) return;

        // Reset classes
        el.className = 'tile';
        el.classList.add(`tile--${this.type}`);

        // State class (only for interactive tiles)
        if (this.state !== Tile.State.NORMAL && this.type !== Tile.Type.WALL && this.type !== Tile.Type.EMPTY) {
            el.classList.add(`tile--${this.state}`);
        }

        // Cracked damage level
        if (this.type === Tile.Type.CRACKED) {
            if (this.usesRemaining <= 0) {
                el.classList.add('tile--broken');
            } else if (this.usesRemaining === 1) {
                el.classList.add('tile--cracked-1');
            }
        }

        // Letter content
        el.textContent = this.letter.toUpperCase();

        // Gate label
        if (this.type === Tile.Type.GATE && this.meta.requiredLength) {
            el.textContent = this.letter.toUpperCase();
            const label = document.createElement('span');
            label.className = 'gate-label';
            label.textContent = this.meta.requiredLength;
            el.appendChild(label);
        }

        // Exit tile label (required words count)
        if (this.type === Tile.Type.EXIT && this.meta.requiredWords > 0) {
            const label = document.createElement('span');
            label.className = 'exit-label';
            label.textContent = this.meta.requiredWords;
            el.appendChild(label);
        }

        // Wall border classes
        if (this.walls.top) el.classList.add('wall-top');
        if (this.walls.right) el.classList.add('wall-right');
        if (this.walls.bottom) el.classList.add('wall-bottom');
        if (this.walls.left) el.classList.add('wall-left');

        // Data attributes for event handling
        el.dataset.row = this.row;
        el.dataset.col = this.col;
    }

    /** Change tile visual state — optimized partial update instead of full re-render. */
    setState(newState) {
        const prev = this.state;
        this.state = newState;
        const el = this.element;
        if (!el) return;

        // Remove old state class, add new
        if (prev !== Tile.State.NORMAL) {
            el.classList.remove(`tile--${prev}`);
        }
        if (newState !== Tile.State.NORMAL && this.type !== Tile.Type.WALL && this.type !== Tile.Type.EMPTY) {
            el.classList.add(`tile--${newState}`);
        }
    }

    /** Check if this tile is walkable. */
    isWalkable() {
        if (this.type === Tile.Type.WALL || this.type === Tile.Type.EMPTY) return false;
        if (this.type === Tile.Type.CRACKED && this.usesRemaining <= 0) return false;
        return true;
    }

    /** Use a cracked tile (decrement counter). Returns true if still usable after. */
    useCracked() {
        if (this.type !== Tile.Type.CRACKED) return true;
        this.usesRemaining--;
        this.render();
        return this.usesRemaining > 0;
    }

    /** Check if player can pass through a gate with the given word length. */
    canPassGate(wordLength) {
        if (this.type !== Tile.Type.GATE) return true;
        return wordLength >= (this.meta.requiredLength || 0);
    }

    /** Flash a feedback animation class, then remove it. */
    flash(animClass) {
        if (!this.element) return;
        this.element.classList.remove(animClass);
        // Force reflow for re-triggering
        void this.element.offsetWidth;
        this.element.classList.add(animClass);
        this.element.addEventListener('animationend', () => {
            this.element.classList.remove(animClass);
        }, { once: true });
    }
}
