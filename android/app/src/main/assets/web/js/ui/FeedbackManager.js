/**
 * FeedbackManager - Centralized visual and audio feedback for game events.
 * Manages HUD word state coloring, tile animations, popups, and celebrations.
 */
const FeedbackManager = (() => {
    let hudWordEl = null;
    let hudCoinsEl = null;
    let gridContainerEl = null;

    function cache() {
        hudWordEl = document.getElementById('hud-word');
        hudCoinsEl = document.getElementById('hud-coins');
        gridContainerEl = document.getElementById('grid-container');
    }

    /* ---- HUD Word Color ---- */
    function setWordState(state) {
        if (!hudWordEl) return;
        hudWordEl.classList.remove(
            'hud-word--neutral',
            'hud-word--prefix',
            'hud-word--valid',
            'hud-word--invalid'
        );
        hudWordEl.classList.add(`hud-word--${state}`);
    }

    /* ---- Coin Popup ---- */
    function showCoinPopup(amount) {
        if (!gridContainerEl) return;
        const popup = document.createElement('div');
        popup.className = 'coin-popup';
        popup.textContent = `+${amount}`;
        gridContainerEl.appendChild(popup);
        popup.addEventListener('animationend', () => popup.remove());
    }

    /* ---- Gate Denied Tooltip ---- */
    function showGateDenied(tile, required, current) {
        if (!tile || !tile.element) return;
        const tip = document.createElement('div');
        tip.className = 'gate-tooltip';
        tip.textContent = `${required} harf gerekli!`;
        tile.element.appendChild(tip);
        setTimeout(() => tip.remove(), 1500);
    }

    /* ---- Word Complete Burst ---- */
    function showWordBurst() {
        if (!gridContainerEl) return;
        const burst = document.createElement('div');
        burst.className = 'word-burst';
        gridContainerEl.appendChild(burst);
        burst.addEventListener('animationend', () => burst.remove());
    }

    /* ---- Word Banked Popup ---- */
    function showBankedWordPopup(word) {
        if (!gridContainerEl) return;
        const popup = document.createElement('div');
        popup.className = 'banked-word-popup';
        popup.textContent = `${word.toUpperCase()} \u2713`;
        gridContainerEl.appendChild(popup);
        popup.addEventListener('animationend', () => popup.remove());
    }

    /* ---- Exit Denied Tooltip ---- */
    function showExitDenied(tile, remaining) {
        if (!tile || !tile.element) return;
        const tip = document.createElement('div');
        tip.className = 'exit-tooltip';
        tip.textContent = `${remaining} kelime daha!`;
        tile.element.appendChild(tip);
        setTimeout(() => tip.remove(), 1500);
    }

    /* ---- Invalid Prefix Indicator ---- */
    function flashHudInvalid() {
        if (!hudWordEl) return;
        hudWordEl.classList.remove('hud-word--shake');
        void hudWordEl.offsetWidth;
        hudWordEl.classList.add('hud-word--shake');
        hudWordEl.addEventListener('animationend', () => {
            hudWordEl.classList.remove('hud-word--shake');
        }, { once: true });
    }

    /* ---- Path Trail Pulse ---- */
    function pulseTrail(path) {
        path.forEach((tile, i) => {
            if (!tile.element) return;
            setTimeout(() => {
                tile.element.classList.remove('tile--trail-pulse');
                void tile.element.offsetWidth;
                tile.element.classList.add('tile--trail-pulse');
                tile.element.addEventListener('animationend', () => {
                    tile.element.classList.remove('tile--trail-pulse');
                }, { once: true });
            }, i * 60);
        });
    }

    /* ---- Level Complete Celebration ---- */
    function celebrate() {
        // Pulse the entire path
        const path = WordBuilder.getPath();
        pulseTrail(path);

        // Show burst
        showWordBurst();

        // Flash valid word in HUD
        setWordState('valid');
        if (hudWordEl) {
            hudWordEl.classList.add('hud-word--celebrate');
            setTimeout(() => {
                hudWordEl.classList.remove('hud-word--celebrate');
            }, 1000);
        }
    }

    /* ---- Event Listeners ---- */
    function bindEvents() {
        EventBus.on('wordChanged', ({ word, isPrefix, isWord }) => {
            if (!word || word.length === 0) {
                setWordState('neutral');
            } else if (isWord) {
                setWordState('valid');
            } else if (isPrefix) {
                setWordState('prefix');
            } else {
                setWordState('neutral');
            }
        });

        EventBus.on('invalidPrefix', () => {
            setWordState('invalid');
            flashHudInvalid();
            // Reset to neutral after a moment
            setTimeout(() => setWordState('neutral'), 600);
        });

        EventBus.on('gateDenied', ({ tile, required, current }) => {
            flashHudInvalid();
            if (tile) {
                showGateDenied(tile, required, current);
            }
        });

        EventBus.on('wordBanked', ({ word }) => {
            showBankedWordPopup(word);
        });

        EventBus.on('exitDenied', ({ tile, bankedCount, required }) => {
            const remaining = required - bankedCount;
            showExitDenied(tile, remaining);
            flashHudInvalid();
        });

        // exitUnlocked visual removed — exit tile stays same color always

        EventBus.on('exitReached', () => {
            celebrate();
        });

        EventBus.on('addCoins', (amount) => {
            showCoinPopup(amount);
        });

        EventBus.on('playerMoved', ({ tile, word }) => {
            // Small scale bounce on the HUD word
            if (hudWordEl) {
                hudWordEl.classList.remove('hud-word--bounce');
                void hudWordEl.offsetWidth;
                hudWordEl.classList.add('hud-word--bounce');
                hudWordEl.addEventListener('animationend', () => {
                    hudWordEl.classList.remove('hud-word--bounce');
                }, { once: true });
            }
        });
    }

    function init() {
        cache();
        bindEvents();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        setWordState,
        showCoinPopup,
        showBankedWordPopup,
        showExitDenied,
        celebrate,
        pulseTrail,
    };
})();
