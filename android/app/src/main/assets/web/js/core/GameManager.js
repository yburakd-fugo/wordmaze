/**
 * GameManager - Core game state and screen management.
 * Orchestrates initialization and state transitions.
 */
const GameManager = (() => {
    const State = {
        MENU: 'menu',
        PLAYING: 'playing',
        PAUSED: 'paused',
        LEVEL_COMPLETE: 'level-complete',
        LEVEL_FAILED: 'level-failed',
    };

    let currentState = State.MENU;
    let currentLevel = 1;
    let coins = 0;

    const screens = {};

    function cacheScreens() {
        screens.menu = document.getElementById('screen-menu');
        screens.game = document.getElementById('screen-game');
        screens.levelComplete = document.getElementById('screen-level-complete');
        screens.levelFailed = document.getElementById('screen-level-failed');
        screens.pause = document.getElementById('screen-pause');
        screens.levels = document.getElementById('screen-levels');
        screens.settings = document.getElementById('screen-settings');
        screens.loading = document.getElementById('screen-loading');
    }

    function showScreen(screenKey) {
        document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
        if (screens[screenKey]) {
            screens[screenKey].classList.add('active');
        }
    }

    function setState(newState) {
        const prevState = currentState;
        currentState = newState;

        switch (newState) {
            case State.MENU:
                showScreen('menu');
                PlayerController.stop();
                break;
            case State.PLAYING:
                showScreen('game');
                break;
            case State.PAUSED:
                showScreen('pause');
                InputController.disable();
                break;
            case State.LEVEL_COMPLETE:
                showScreen('levelComplete');
                break;
            case State.LEVEL_FAILED:
                showScreen('levelFailed');
                break;
        }

        EventBus.emit('stateChange', { from: prevState, to: newState });
    }

    /**
     * Load and start a level by number.
     * Uses LevelLoader for hand-crafted or procedural levels.
     * Supports editor test mode via ?editorTest=1 URL param.
     */
    async function startLevel(levelNum) {
        // Editor test mode: load custom level from localStorage
        const params = new URLSearchParams(window.location.search);
        if (params.get('editorTest') === '1') {
            const raw = localStorage.getItem('editorTestLevel');
            if (raw) {
                try {
                    const editorLevel = JSON.parse(raw);
                    localStorage.removeItem('editorTestLevel');
                    // Manually set level in LevelLoader-like fashion
                    const segment = editorLevel.segments[0];
                    GridManager.buildGrid(segment);
                    placePlayerAtSegmentStart(segment);
                    const hudLevel = document.getElementById('hud-level');
                    if (hudLevel) hudLevel.textContent = editorLevel.name || 'Editor Test';
                    return;
                } catch (e) {
                    console.warn('Failed to load editor test level:', e);
                }
            }
        }

        const levelData = await LevelLoader.loadLevel(levelNum);
        const segment = LevelLoader.getCurrentSegment();

        if (!segment) {
            console.error('No segment data for level', levelNum);
            return;
        }

        GridManager.buildGrid(segment);
        placePlayerAtSegmentStart(segment);

        // Update HUD
        const hudLevel = document.getElementById('hud-level');
        if (hudLevel) hudLevel.textContent = levelData.name || `Bölüm ${levelNum}`;
    }

    /**
     * Transition to the next segment within the current level.
     */
    async function advanceSegment() {
        const segment = LevelLoader.nextSegment();
        if (!segment) return;

        const direction = segment.transition || 'up';
        await GridManager.transitionToSegment(segment, direction);
        placePlayerAtSegmentStart(segment);
    }

    function placePlayerAtSegmentStart(segment) {
        const startTile = GridManager.getTile(segment.start.row, segment.start.col);
        if (startTile) {
            PlayerController.placeAtStart(startTile);
        }
        // Set required words AFTER placeAtStart (which calls clear())
        WordBuilder.setRequiredWords(segment.requiredWords || 0);
    }

    function bindButtons() {
        document.getElementById('btn-play').addEventListener('click', async () => {
            setState(State.PLAYING);
            await startLevel(currentLevel);
        });

        document.getElementById('btn-levels').addEventListener('click', () => {
            EventBus.emit('showLevelSelect');
        });

        document.getElementById('btn-pause').addEventListener('click', () => {
            setState(State.PAUSED);
        });

        document.getElementById('btn-resume').addEventListener('click', () => {
            setState(State.PLAYING);
            InputController.enable();
        });

        document.getElementById('btn-next-level').addEventListener('click', async () => {
            currentLevel++;
            setState(State.PLAYING);
            await startLevel(currentLevel);
        });

        document.getElementById('btn-retry').addEventListener('click', async () => {
            setState(State.PLAYING);
            LevelLoader.resetLevel();
            await startLevel(currentLevel);
        });

        document.getElementById('btn-back-menu').addEventListener('click', () => {
            setState(State.MENU);
        });

        document.getElementById('btn-fail-menu').addEventListener('click', () => {
            setState(State.MENU);
        });

        document.getElementById('btn-pause-menu').addEventListener('click', () => {
            setState(State.MENU);
        });

        document.getElementById('btn-undo').addEventListener('click', () => {
            PlayerController.doUndoWord();
        });

        document.getElementById('btn-hint').addEventListener('click', () => {
            EventBus.emit('hintRequested');
        });
    }

    async function init() {
        cacheScreens();
        bindButtons();
        document.getElementById('app').classList.add('theme-garden');

        // Load dictionary — loading screen is visible; dictionaryReady hides it
        try {
            await DictionaryService.loadFromURL('assets/data/dictionary/turkish_words.txt');
            await DictionaryService.loadFrequencies('assets/data/dictionary/word_freq.txt');
        } catch (e) {
            console.warn('Dictionary load failed, game will start without validation:', e);
            UIManager.hideLoading();
        }

        // Restore saved state
        coins = SaveManager.getCoins();
        currentLevel = SaveManager.getCurrentLevel();
        EventBus.emit('coinsChanged', coins);

        // Auto-start if editor test mode
        const params = new URLSearchParams(window.location.search);
        if (params.get('editorTest') === '1' && localStorage.getItem('editorTestLevel')) {
            setState(State.PLAYING);
            await startLevel(currentLevel);
        } else {
            setState(State.MENU);
        }

        // HUD word display
        EventBus.on('wordChanged', ({ word }) => {
            const el = document.getElementById('hud-word');
            if (el) el.textContent = word.toUpperCase();
        });

        // Word count indicator (static — shows optimal path word count)
        EventBus.on('requiredWordsSet', ({ required }) => {
            const counterEl = document.getElementById('hud-word-counter');
            if (counterEl) {
                if (required > 0) {
                    counterEl.textContent = `${required} kelime`;
                    counterEl.classList.remove('hidden');
                } else {
                    counterEl.classList.add('hidden');
                }
            }
        });

        // Exit reached: advance segment or complete level
        EventBus.on('exitReached', ({ word, bankedWords }) => {
            setTimeout(async () => {
                if (LevelLoader.hasNextSegment()) {
                    // Advance to next segment
                    await advanceSegment();
                } else {
                    // Level complete
                    setState(State.LEVEL_COMPLETE);
                    EventBus.emit('addCoins', 10);
                }
            }, 400);
        });

        EventBus.on('levelFailed', () => {
            setState(State.LEVEL_FAILED);
        });

        EventBus.on('addCoins', (amount) => {
            coins += amount;
            SaveManager.setCoins(coins);
            EventBus.emit('coinsChanged', coins);
        });

        console.log('Word Maze initialized');
    }

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        State,
        getState: () => currentState,
        setState,
        startLevel,
        getCurrentLevel: () => currentLevel,
        setCurrentLevel: (level) => { currentLevel = level; SaveManager.setCurrentLevel(level); },
        getCoins: () => coins,
    };
})();
