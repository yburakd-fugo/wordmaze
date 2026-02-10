/**
 * ObjectPool - Generic DOM element pool for reuse.
 * Avoids repeated createElement/removeChild during segment transitions.
 */
class ObjectPool {
    /**
     * @param {Function} createFn - Factory that returns a new DOM element.
     * @param {Function} resetFn  - Called when element is returned to pool.
     */
    constructor(createFn, resetFn) {
        this._create = createFn;
        this._reset = resetFn;
        this._pool = [];
    }

    /** Get an element from the pool (or create a new one). */
    get() {
        return this._pool.length > 0 ? this._pool.pop() : this._create();
    }

    /** Return an element to the pool. */
    release(element) {
        this._reset(element);
        this._pool.push(element);
    }

    /** Pre-create elements to avoid initial allocation spike. */
    prewarm(count) {
        for (let i = 0; i < count; i++) {
            this._pool.push(this._create());
        }
    }

    /** Current pool size (available elements). */
    get size() {
        return this._pool.length;
    }
}
