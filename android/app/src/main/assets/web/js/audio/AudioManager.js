/**
 * AudioManager - Procedural SFX via Web Audio API + background music.
 *
 * All SFX are synthesized (no external files needed).
 * Music can be loaded from an audio file when available.
 */
const AudioManager = (() => {
    let ctx = null;
    let musicEnabled = true;
    let sfxEnabled = true;
    let musicElement = null;
    let initialized = false;

    /** Lazy-init AudioContext (must happen after user gesture). */
    function ensureContext() {
        if (!ctx) {
            ctx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (ctx.state === 'suspended') {
            ctx.resume();
        }
        return ctx;
    }

    /** Resume context on first user interaction (autoplay policy). */
    function initOnInteraction() {
        if (initialized) return;
        const resume = () => {
            ensureContext();
            initialized = true;
            document.removeEventListener('click', resume);
            document.removeEventListener('touchstart', resume);
        };
        document.addEventListener('click', resume, { once: true });
        document.addEventListener('touchstart', resume, { once: true });
    }

    /* ==== Synth Helpers ==== */

    function playTone(freq, duration, type = 'sine', volume = 0.15) {
        if (!sfxEnabled) return;
        const c = ensureContext();
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(volume, c.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start(c.currentTime);
        osc.stop(c.currentTime + duration);
    }

    function playNoise(duration, volume = 0.08) {
        if (!sfxEnabled) return;
        const c = ensureContext();
        const bufferSize = c.sampleRate * duration;
        const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * volume;
        }
        const source = c.createBufferSource();
        const gain = c.createGain();
        source.buffer = buffer;
        gain.gain.setValueAtTime(volume, c.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
        source.connect(gain);
        gain.connect(c.destination);
        source.start();
    }

    /* ==== SFX Library ==== */

    const sfx = {
        /** Soft click when stepping on a tile. */
        move() {
            playTone(880, 0.08, 'sine', 0.1);
        },

        /** Quick two-note boop for undo. */
        undo() {
            playTone(660, 0.06, 'sine', 0.1);
            setTimeout(() => playTone(440, 0.1, 'sine', 0.08), 60);
        },

        /** Harsh buzz for invalid move. */
        invalid() {
            playTone(200, 0.15, 'square', 0.08);
            playNoise(0.1, 0.06);
        },

        /** Rising chime when a valid word is formed. */
        validWord() {
            playTone(523, 0.12, 'sine', 0.12);
            setTimeout(() => playTone(659, 0.12, 'sine', 0.12), 80);
            setTimeout(() => playTone(784, 0.18, 'sine', 0.12), 160);
        },

        /** Triumphant fanfare for level complete. */
        levelComplete() {
            const notes = [523, 659, 784, 1047];
            notes.forEach((freq, i) => {
                setTimeout(() => playTone(freq, 0.25, 'sine', 0.14), i * 120);
            });
        },

        /** Descending sad tones for level failed. */
        levelFail() {
            playTone(440, 0.2, 'triangle', 0.1);
            setTimeout(() => playTone(370, 0.2, 'triangle', 0.1), 150);
            setTimeout(() => playTone(330, 0.35, 'triangle', 0.08), 300);
        },

        /** Metallic clang for gate denied. */
        gateDenied() {
            playTone(150, 0.12, 'square', 0.1);
            setTimeout(() => playTone(120, 0.15, 'square', 0.08), 80);
        },

        /** Sparkly unlock for gate passed. */
        gateUnlock() {
            playTone(700, 0.1, 'sine', 0.12);
            setTimeout(() => playTone(1050, 0.15, 'sine', 0.1), 70);
        },

        /** Soft pop for UI button press. */
        buttonClick() {
            playTone(600, 0.05, 'sine', 0.08);
        },

        /** Coin collection jingle. */
        coin() {
            playTone(1200, 0.06, 'sine', 0.1);
            setTimeout(() => playTone(1600, 0.1, 'sine', 0.1), 50);
        },

        /** Cracked tile crumble. */
        crack() {
            playNoise(0.12, 0.1);
            playTone(180, 0.1, 'triangle', 0.06);
        },

        /** Star pop on level complete screen. */
        starPop() {
            playTone(1000, 0.08, 'sine', 0.1);
        },

        /** Ascending 3-tone "cha-ching" for word banking. */
        wordBank() {
            playTone(600, 0.1, 'sine', 0.12);
            setTimeout(() => playTone(800, 0.1, 'sine', 0.12), 80);
            setTimeout(() => playTone(1000, 0.15, 'sine', 0.14), 160);
        },

        /** Low denial tone for exit denied. */
        exitDenied() {
            playTone(300, 0.15, 'triangle', 0.1);
            setTimeout(() => playTone(250, 0.2, 'triangle', 0.08), 100);
        },
    };

    /* ==== Music ==== */

    function playMusic(src) {
        if (!musicEnabled) return;
        if (musicElement) {
            musicElement.pause();
        }
        if (src) {
            musicElement = new Audio(src);
            musicElement.loop = true;
            musicElement.volume = 0.3;
            musicElement.play().catch(() => {
                // Autoplay blocked — will retry on next user interaction
            });
        }
    }

    function stopMusic() {
        if (musicElement) {
            musicElement.pause();
            musicElement.currentTime = 0;
        }
    }

    function setMusicVolume(vol) {
        if (musicElement) musicElement.volume = vol;
    }

    /* ==== Public API ==== */

    function playSFX(name) {
        if (!sfxEnabled) return;
        if (sfx[name]) sfx[name]();
    }

    function setMusicEnabled(val) {
        musicEnabled = val;
        if (!val) stopMusic();
    }

    function setSFXEnabled(val) {
        sfxEnabled = val;
    }

    // Init autoplay workaround
    initOnInteraction();

    return {
        playSFX,
        playMusic,
        stopMusic,
        setMusicVolume,
        setMusicEnabled,
        setSFXEnabled,
        isMusicEnabled: () => musicEnabled,
        isSFXEnabled: () => sfxEnabled,
    };
})();
