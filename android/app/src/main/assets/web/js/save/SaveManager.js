/**
 * SaveManager - Centralized localStorage persistence.
 *
 * Data schema:
 * {
 *   version: 1,
 *   coins: number,
 *   currentLevel: number,
 *   maxUnlocked: number,
 *   settings: { music: bool, sfx: bool },
 *   levels: { [id]: { completed: bool, stars: number, bestMoves: number } }
 * }
 */
const SaveManager = (() => {
    const STORAGE_KEY = 'wordmaze_save';
    const VERSION = 1;

    let data = null;
    let saveTimer = null;

    /** Default save data. */
    function defaultData() {
        return {
            version: VERSION,
            coins: 0,
            currentLevel: 1,
            maxUnlocked: 1,
            settings: { music: true, sfx: true },
            levels: {},
        };
    }

    /** Load from localStorage. */
    function load() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                data = JSON.parse(raw);
                // Migration: add any missing fields
                if (!data.version) data.version = VERSION;
                if (!data.settings) data.settings = { music: true, sfx: true };
                if (!data.levels) data.levels = {};
                if (data.coins === undefined) data.coins = 0;
                if (!data.maxUnlocked) data.maxUnlocked = 1;
                if (!data.currentLevel) data.currentLevel = 1;
            } else {
                data = defaultData();
            }
        } catch {
            data = defaultData();
        }

        // Migrate from old key if present
        try {
            const oldRaw = localStorage.getItem('wordmaze_progress');
            if (oldRaw && !localStorage.getItem(STORAGE_KEY)) {
                const old = JSON.parse(oldRaw);
                if (old.maxUnlocked) data.maxUnlocked = old.maxUnlocked;
                if (old.levels) {
                    Object.assign(data.levels, old.levels);
                }
                localStorage.removeItem('wordmaze_progress');
                save();
            }
        } catch { /* ignore */ }

        EventBus.emit('saveLoaded', data);
        return data;
    }

    /** Persist to localStorage (debounced). */
    function save() {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            } catch (e) {
                console.warn('SaveManager: write failed', e);
            }
        }, 300);
    }

    /** Force immediate save (for beforeunload). */
    function saveNow() {
        if (saveTimer) clearTimeout(saveTimer);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch { /* ignore */ }
    }

    /* ---- Coins ---- */
    function getCoins() { return data.coins; }
    function setCoins(val) { data.coins = val; save(); }
    function addCoins(amount) { data.coins += amount; save(); }

    /* ---- Level Progress ---- */
    function getMaxUnlocked() { return data.maxUnlocked; }

    function setMaxUnlocked(level) {
        data.maxUnlocked = Math.max(data.maxUnlocked, level);
        save();
    }

    function getCurrentLevel() { return data.currentLevel; }

    function setCurrentLevel(level) {
        data.currentLevel = level;
        save();
    }

    function getLevelData(levelId) {
        return data.levels[levelId] || null;
    }

    function saveLevelResult(levelId, stars, moves) {
        const prev = data.levels[levelId];
        data.levels[levelId] = {
            completed: true,
            stars: Math.max(stars, prev ? prev.stars : 0),
            bestMoves: prev ? Math.min(moves, prev.bestMoves) : moves,
        };
        data.maxUnlocked = Math.max(data.maxUnlocked, levelId + 1);
        save();
    }

    function getTotalStars() {
        let total = 0;
        Object.values(data.levels).forEach(l => {
            if (l.stars) total += l.stars;
        });
        return total;
    }

    function getCompletedCount() {
        return Object.values(data.levels).filter(l => l.completed).length;
    }

    /* ---- Settings ---- */
    function getSettings() { return { ...data.settings }; }

    function updateSetting(key, value) {
        data.settings[key] = value;
        save();
    }

    /* ---- Reset ---- */
    function resetAll() {
        data = defaultData();
        saveNow();
        EventBus.emit('saveReset');
    }

    /* ---- Event Bindings ---- */
    function bindEvents() {
        EventBus.on('addCoins', (amount) => {
            addCoins(amount);
        });

        EventBus.on('settingChanged', ({ setting, value }) => {
            updateSetting(setting, value);
        });

        // Save before page unload
        window.addEventListener('beforeunload', saveNow);
        // Also save on visibility change (mobile tab switch)
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) saveNow();
        });
    }

    function init() {
        load();
        bindEvents();
    }

    // Initialize early
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        load,
        save: saveNow,
        getCoins,
        setCoins,
        addCoins,
        getMaxUnlocked,
        setMaxUnlocked,
        getCurrentLevel,
        setCurrentLevel,
        getLevelData,
        saveLevelResult,
        getTotalStars,
        getCompletedCount,
        getSettings,
        updateSetting,
        resetAll,
        getData: () => ({ ...data }),
    };
})();
