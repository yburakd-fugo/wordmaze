/**
 * InputController - Handles touch, mouse, and keyboard input on the grid.
 *
 * Supports three input modes:
 * 1. Tap/click a tile — emits 'tileSelected'
 * 2. Drag across tiles — emits 'tileSelected' for each tile entered during drag
 * 3. Keyboard arrows/WASD — emits 'swipeDirection'
 */
const InputController = (() => {
    const TAP_THRESHOLD = 10; // max px movement to count as a tap (not drag)

    let enabled = false;
    let startX = 0;
    let startY = 0;
    let isDragging = false;
    let lastDragTile = null; // { row, col } of last tile entered during drag

    function getTileAt(x, y) {
        const el = document.elementFromPoint(x, y);
        if (!el) return null;
        const tileEl = el.closest('.tile');
        if (!tileEl || tileEl.dataset.row === undefined) return null;
        return {
            row: parseInt(tileEl.dataset.row, 10),
            col: parseInt(tileEl.dataset.col, 10),
        };
    }

    function getTileFromEvent(e) {
        const target = e.target.closest('.tile');
        if (!target || target.dataset.row === undefined) return null;
        return {
            row: parseInt(target.dataset.row, 10),
            col: parseInt(target.dataset.col, 10),
        };
    }

    function sameTile(a, b) {
        if (!a || !b) return false;
        return a.row === b.row && a.col === b.col;
    }

    function emitTile(tile) {
        if (tile) {
            EventBus.emit('tileSelected', tile);
        }
    }

    function directionToDelta(dir) {
        switch (dir) {
            case 'up':    return { dr: -1, dc: 0 };
            case 'down':  return { dr: 1, dc: 0 };
            case 'left':  return { dr: 0, dc: -1 };
            case 'right': return { dr: 0, dc: 1 };
        }
        return null;
    }

    // --- Touch handlers ---
    function onTouchStart(e) {
        if (!enabled) return;
        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        isDragging = false;
        lastDragTile = getTileAt(touch.clientX, touch.clientY);
        EventBus.emit('gestureStart');
    }

    function onTouchMove(e) {
        if (!enabled) return;
        e.preventDefault();
        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;

        if (!isDragging && Math.sqrt(dx * dx + dy * dy) > TAP_THRESHOLD) {
            isDragging = true;
        }

        if (isDragging) {
            const tile = getTileAt(touch.clientX, touch.clientY);
            if (tile && !sameTile(tile, lastDragTile)) {
                lastDragTile = tile;
                emitTile(tile);
            }
        }
    }

    function onTouchEnd(e) {
        if (!enabled) return;
        if (!isDragging) {
            // Tap — select the tile under the finger
            const touch = e.changedTouches[0];
            const tile = getTileAt(touch.clientX, touch.clientY);
            emitTile(tile);
        }
        isDragging = false;
        lastDragTile = null;
        EventBus.emit('gestureEnd');
    }

    // --- Mouse handlers ---
    function onMouseDown(e) {
        if (!enabled) return;
        startX = e.clientX;
        startY = e.clientY;
        isDragging = false;
        lastDragTile = getTileFromEvent(e);
        EventBus.emit('gestureStart');
    }

    function onMouseMove(e) {
        if (!enabled) return;
        if (e.buttons === 0) return; // no button held

        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        if (!isDragging && Math.sqrt(dx * dx + dy * dy) > TAP_THRESHOLD) {
            isDragging = true;
        }

        if (isDragging) {
            const tile = getTileAt(e.clientX, e.clientY);
            if (tile && !sameTile(tile, lastDragTile)) {
                lastDragTile = tile;
                emitTile(tile);
            }
        }
    }

    function onMouseUp(e) {
        if (!enabled) return;
        if (!isDragging) {
            // Click — select the tile
            const tile = getTileFromEvent(e);
            emitTile(tile);
        }
        isDragging = false;
        lastDragTile = null;
        EventBus.emit('gestureEnd');
    }

    // --- Keyboard (desktop testing) ---
    function onKeyDown(e) {
        if (!enabled) return;
        let direction = null;
        switch (e.key) {
            case 'ArrowUp':    case 'w': direction = 'up'; break;
            case 'ArrowDown':  case 's': direction = 'down'; break;
            case 'ArrowLeft':  case 'a': direction = 'left'; break;
            case 'ArrowRight': case 'd': direction = 'right'; break;
            case 'Backspace': case 'z':
                EventBus.emit('undoRequested');
                e.preventDefault();
                return;
        }
        if (direction) {
            e.preventDefault();
            EventBus.emit('gestureStart');
            const delta = directionToDelta(direction);
            EventBus.emit('swipeDirection', { direction, ...delta });
            EventBus.emit('gestureEnd');
        }
    }

    function bind() {
        const container = document.getElementById('grid-container');
        container.addEventListener('touchstart', onTouchStart, { passive: true });
        container.addEventListener('touchmove', onTouchMove, { passive: false });
        container.addEventListener('touchend', onTouchEnd, { passive: true });
        container.addEventListener('mousedown', onMouseDown);
        container.addEventListener('mousemove', onMouseMove);
        container.addEventListener('mouseup', onMouseUp);
        document.addEventListener('keydown', onKeyDown);
    }

    function enable() { enabled = true; }
    function disable() { enabled = false; }

    // Bind listeners when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }

    return {
        enable,
        disable,
        isEnabled: () => enabled,
    };
})();
