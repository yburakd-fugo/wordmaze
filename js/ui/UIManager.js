/**
 * UIManager - Manages level select, settings, level complete stats, and loading screen.
 * Uses SaveManager for all persistence.
 */
const UIManager = (() => {
    const TOTAL_LEVELS = 20;
    let moveCount = 0;

    /* ---- Level Select ---- */
    function buildLevelSelect() {
        const grid = document.getElementById('levels-grid');
        if (!grid) return;
        grid.innerHTML = '';

        const maxUnlocked = SaveManager.getMaxUnlocked();

        for (let i = 1; i <= TOTAL_LEVELS; i++) {
            const btn = document.createElement('button');
            btn.className = 'level-btn';

            const saved = SaveManager.getLevelData(i);

            if (i > maxUnlocked) {
                btn.classList.add('level-btn--locked');
                btn.innerHTML = `<span class="level-btn__number">${i}</span>`;
            } else if (saved && saved.completed) {
                btn.classList.add('level-btn--completed');
                btn.innerHTML = `
                    <span class="level-btn__number">${i}</span>
                    <span class="level-btn__stars">${starsString(saved.stars)}</span>
                `;
                btn.addEventListener('click', () => selectLevel(i));
            } else {
                btn.classList.add('level-btn--unlocked');
                btn.innerHTML = `<span class="level-btn__number">${i}</span>`;
                btn.addEventListener('click', () => selectLevel(i));
            }

            grid.appendChild(btn);
        }
    }

    function selectLevel(levelNum) {
        GameManager.setCurrentLevel(levelNum);
        SaveManager.setCurrentLevel(levelNum);
        GameManager.setState(GameManager.State.PLAYING);
        GameManager.startLevel(levelNum);
    }

    function starsString(count) {
        let s = '';
        for (let i = 0; i < 3; i++) {
            s += i < count ? '\u2605' : '\u2606';
        }
        return s;
    }

    /* ---- Level Complete Stats ---- */
    function calculateStars(moves, par) {
        if (moves <= par) return 3;
        if (moves <= par * 1.5) return 2;
        return 1;
    }

    function showLevelComplete(word, moves, par, bankedWords) {
        const stars = calculateStars(moves, par);
        const levelNum = GameManager.getCurrentLevel();

        // Stars display
        const starsEl = document.getElementById('level-stars');
        if (starsEl) {
            starsEl.innerHTML = '';
            for (let i = 0; i < 3; i++) {
                const span = document.createElement('span');
                span.className = i < stars ? 'star star--filled' : 'star star--empty';
                span.textContent = '\u2605';
                if (i < stars) {
                    span.style.animationDelay = `${i * 0.2}s`;
                }
                starsEl.appendChild(span);
            }
        }

        // Stats — show all words (banked + final)
        const statWord = document.getElementById('stat-word');
        const statMoves = document.getElementById('stat-moves');
        const statCoins = document.getElementById('stat-coins');

        if (statWord) {
            if (bankedWords && bankedWords.length > 0) {
                // Show all banked words plus the final word
                const allWords = [...bankedWords];
                if (word) allWords.push(word);
                statWord.textContent = allWords.map(w => w.toUpperCase()).join(', ');
            } else {
                statWord.textContent = word ? word.toUpperCase() : '\u2014';
            }
        }
        if (statMoves) statMoves.textContent = moves;
        if (statCoins) statCoins.textContent = '+10';

        // Save via SaveManager
        SaveManager.saveLevelResult(levelNum, stars, moves);
    }

    /* ---- Settings ---- */
    function restoreSettings() {
        const settings = SaveManager.getSettings();
        const musicBtn = document.getElementById('toggle-music');
        const sfxBtn = document.getElementById('toggle-sfx');
        if (musicBtn) musicBtn.classList.toggle('active', settings.music);
        if (sfxBtn) sfxBtn.classList.toggle('active', settings.sfx);
        // Apply to AudioManager
        AudioManager.setMusicEnabled(settings.music);
        AudioManager.setSFXEnabled(settings.sfx);
    }

    function bindSettings() {
        document.querySelectorAll('.toggle-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                btn.classList.toggle('active');
                const setting = btn.dataset.setting;
                const isActive = btn.classList.contains('active');
                EventBus.emit('settingChanged', { setting, value: isActive });
            });
        });
    }

    /* ---- Loading Screen ---- */
    function hideLoading() {
        const loading = document.getElementById('screen-loading');
        if (loading) loading.classList.remove('active');
    }

    /* ---- Move Counter ---- */
    function resetMoveCount() { moveCount = 0; }
    function getMoveCount() { return moveCount; }

    /* ---- Event Bindings ---- */
    function bindEvents() {
        EventBus.on('showLevelSelect', () => {
            buildLevelSelect();
            showScreen('levels');
        });

        document.getElementById('btn-levels-back').addEventListener('click', () => {
            showScreen('menu');
        });

        document.getElementById('btn-settings').addEventListener('click', () => {
            showScreen('settings');
        });

        document.getElementById('btn-settings-back').addEventListener('click', () => {
            showScreen('menu');
        });

        EventBus.on('playerMoved', () => { moveCount++; });
        EventBus.on('playerUndid', () => { moveCount = Math.max(0, moveCount - 1); });
        EventBus.on('levelLoaded', () => { resetMoveCount(); });

        EventBus.on('exitReached', ({ word, bankedWords }) => {
            const level = LevelLoader.getCurrentLevel();
            const par = level ? level.par : 10;
            setTimeout(() => {
                showLevelComplete(word, moveCount, par, bankedWords);
            }, 100);
        });

        EventBus.on('dictionaryReady', () => { hideLoading(); });

        EventBus.on('coinsChanged', (coins) => {
            const el = document.getElementById('hud-coins-value');
            if (el) el.textContent = coins;
        });
    }

    function showScreen(screenKey) {
        const map = {
            menu: 'screen-menu',
            levels: 'screen-levels',
            settings: 'screen-settings',
        };
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        const id = map[screenKey];
        if (id) document.getElementById(id).classList.add('active');
    }

    function init() {
        bindEvents();
        bindSettings();
        restoreSettings();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        buildLevelSelect,
        showLevelComplete,
        hideLoading,
        getMoveCount,
        resetMoveCount,
    };
})();
