/**
 * LevelLoader - Loads hand-crafted level JSONs and manages segment progression.
 * Falls back to ProceduralLevelGenerator when no hand-crafted level exists.
 */
const LevelLoader = (() => {
    let currentLevel = null;
    let currentSegmentIndex = 0;

    /**
     * Load a level by ID.
     * Tries hand-crafted JSON first, falls back to procedural generation.
     * @param {number} levelId
     * @returns {object} levelData
     */
    async function loadLevel(levelId) {
        let levelData = null;

        // Always try to load a hand-crafted JSON first
        try {
            const url = `assets/data/levels/level_${levelId}.json`;
            console.log(`LevelLoader: trying to fetch ${url}`);
            const res = await fetch(url);
            console.log(`LevelLoader: fetch status ${res.status} for level ${levelId}`);
            if (res.ok) {
                levelData = await res.json();
                console.log(`LevelLoader: loaded hand-crafted level ${levelId}`, levelData.name);
            }
        } catch (e) {
            console.warn(`LevelLoader: fetch failed for level ${levelId}:`, e);
        }

        // Procedural fallback
        if (!levelData) {
            console.log(`LevelLoader: generating procedural level ${levelId}`);
            const difficulty = Math.min(levelId, 10);
            const segmentCount = levelId <= 5 ? 1 : Math.min(Math.ceil(levelId / 5), 3);
            levelData = ProceduralLevelGenerator.generateLevel(levelId, segmentCount, difficulty);
        }

        currentLevel = levelData;
        currentSegmentIndex = 0;

        EventBus.emit('levelLoaded', {
            id: levelData.id,
            name: levelData.name,
            segmentCount: levelData.segments.length,
        });

        return levelData;
    }

    /** Get the current segment data. */
    function getCurrentSegment() {
        if (!currentLevel) return null;
        return currentLevel.segments[currentSegmentIndex] || null;
    }

    /** Check if there's a next segment. */
    function hasNextSegment() {
        if (!currentLevel) return false;
        return currentSegmentIndex < currentLevel.segments.length - 1;
    }

    /**
     * Advance to the next segment.
     * @returns {object|null} next segment data or null if no more segments
     */
    function nextSegment() {
        if (!hasNextSegment()) return null;
        currentSegmentIndex++;
        const segment = currentLevel.segments[currentSegmentIndex];

        EventBus.emit('segmentChanged', {
            index: currentSegmentIndex,
            total: currentLevel.segments.length,
            transition: segment.transition || 'up',
        });

        return segment;
    }

    /** Reset to first segment. */
    function resetLevel() {
        currentSegmentIndex = 0;
    }

    return {
        loadLevel,
        getCurrentSegment,
        hasNextSegment,
        nextSegment,
        resetLevel,
        getCurrentLevel: () => currentLevel,
        getSegmentIndex: () => currentSegmentIndex,
        getSegmentCount: () => currentLevel ? currentLevel.segments.length : 0,
    };
})();
