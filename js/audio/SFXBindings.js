/**
 * SFXBindings - Connects game events to AudioManager SFX.
 */
(() => {
    // Player movement
    EventBus.on('playerMoved', ({ tile }) => {
        if (tile.type === Tile.Type.CRACKED) {
            AudioManager.playSFX('crack');
        } else {
            AudioManager.playSFX('move');
        }
    });

    // Undo
    EventBus.on('playerUndid', () => {
        AudioManager.playSFX('undo');
    });

    // Invalid move / prefix
    EventBus.on('invalidPrefix', () => {
        AudioManager.playSFX('invalid');
    });

    // Gate denied
    EventBus.on('gateDenied', () => {
        AudioManager.playSFX('gateDenied');
    });

    // Gate unlocked
    EventBus.on('gateUnlocked', () => {
        AudioManager.playSFX('gateUnlock');
    });

    // Valid word formed (word changed to a complete word)
    EventBus.on('wordChanged', ({ isWord, word }) => {
        if (isWord && word.length >= 2) {
            AudioManager.playSFX('validWord');
        }
    });

    // Word banked
    EventBus.on('wordBanked', () => {
        AudioManager.playSFX('wordBank');
    });

    // Exit denied
    EventBus.on('exitDenied', () => {
        AudioManager.playSFX('exitDenied');
    });

    // Exit unlocked (reuse gate unlock sound)
    EventBus.on('exitUnlocked', () => {
        AudioManager.playSFX('gateUnlock');
    });

    // Exit reached / level complete
    EventBus.on('exitReached', () => {
        AudioManager.playSFX('levelComplete');
    });

    // Level failed
    EventBus.on('levelFailed', () => {
        AudioManager.playSFX('levelFail');
    });

    // Coins
    EventBus.on('addCoins', () => {
        AudioManager.playSFX('coin');
    });

    // Settings toggles
    EventBus.on('settingChanged', ({ setting, value }) => {
        if (setting === 'music') {
            AudioManager.setMusicEnabled(value);
        } else if (setting === 'sfx') {
            AudioManager.setSFXEnabled(value);
        }
    });

    // Button clicks — attach to all .btn and .hud-btn elements
    document.addEventListener('click', (e) => {
        if (e.target.closest('.btn') || e.target.closest('.hud-btn') || e.target.closest('.level-btn')) {
            AudioManager.playSFX('buttonClick');
        }
    });

    // State changes — manage music
    EventBus.on('stateChange', ({ to }) => {
        if (to === 'playing') {
            // Could start music here when a music file is available:
            // AudioManager.playMusic('assets/audio/music/garden.mp3');
        } else if (to === 'menu') {
            AudioManager.stopMusic();
        }
    });
})();
