/**
 * DictionaryService - Word validation with O(1) lookup and prefix Trie.
 *
 * Usage:
 *   await DictionaryService.loadFromURL('assets/data/dictionary/tr_words.json');
 *   DictionaryService.isWord('araba');   // true
 *   DictionaryService.isPrefix('ara');   // true
 */
const DictionaryService = (() => {
    /* ---- Turkish locale helpers ---- */
    const TR_LOWER_MAP = { 'İ': 'i', 'I': 'ı' };
    const TR_UPPER_MAP = { 'i': 'İ', 'ı': 'I' };

    function toLowerTR(str) {
        let out = '';
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            out += TR_LOWER_MAP[ch] || ch.toLowerCase();
        }
        return out;
    }

    function toUpperTR(str) {
        let out = '';
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            out += TR_UPPER_MAP[ch] || ch.toUpperCase();
        }
        return out;
    }

    /* ---- Trie ---- */
    function createTrieNode() {
        return { children: {}, end: false };
    }

    const root = createTrieNode();
    const wordSet = new Set();
    const wordsByLength = new Map(); // length -> string[]
    const freqTier = new Map();      // word -> 1|2|3 (1 = common, 3 = rare)
    // Weighted buckets per length for frequency-biased random selection
    // wordsByLengthTier: Map<length, { t1: string[], t2: string[], t3: string[] }>
    const wordsByLengthTier = new Map();
    let loaded = false;

    function insertTrie(word) {
        let node = root;
        for (let i = 0; i < word.length; i++) {
            const ch = word[i];
            if (!node.children[ch]) {
                node.children[ch] = createTrieNode();
            }
            node = node.children[ch];
        }
        node.end = true;
    }

    function addWord(raw) {
        const word = toLowerTR(raw.trim());
        if (word.length < 2 || word.includes(' ')) return;
        wordSet.add(word);
        insertTrie(word);
        if (!wordsByLength.has(word.length)) {
            wordsByLength.set(word.length, []);
        }
        wordsByLength.get(word.length).push(word);
    }

    /** Rebuild tier buckets after frequency data or words change. */
    function rebuildTierBuckets() {
        wordsByLengthTier.clear();
        for (const [len, words] of wordsByLength) {
            const buckets = { t1: [], t2: [], t3: [] };
            for (const w of words) {
                const tier = freqTier.get(w) || 3;
                if (tier === 1) buckets.t1.push(w);
                else if (tier === 2) buckets.t2.push(w);
                else buckets.t3.push(w);
            }
            wordsByLengthTier.set(len, buckets);
        }
    }

    /* ---- Public API ---- */
    return {
        /**
         * Load words from a JSON file (array of strings) or a plain text file (one word per line).
         * @param {string} url
         */
        async loadFromURL(url) {
            const res = await fetch(url);
            const contentType = res.headers.get('content-type') || '';

            let words;
            if (contentType.includes('json') || url.endsWith('.json')) {
                words = await res.json();
            } else {
                const text = await res.text();
                words = text.split(/\r?\n/);
            }

            this.loadFromArray(words);
        },

        /**
         * Load frequency tiers from a TSV file (word\ttier per line).
         * Call after loadFromURL/loadFromArray.
         * @param {string} url
         */
        async loadFrequencies(url) {
            try {
                const res = await fetch(url);
                const text = await res.text();
                let count = 0;
                for (const line of text.split(/\r?\n/)) {
                    if (!line) continue;
                    const [word, tier] = line.split('\t');
                    if (word && tier) {
                        const lower = toLowerTR(word);
                        if (wordSet.has(lower)) {
                            freqTier.set(lower, parseInt(tier, 10));
                            count++;
                        }
                    }
                }
                rebuildTierBuckets();
                console.log(`DictionaryService: ${count} frequency tiers loaded`);
            } catch (e) {
                console.warn('DictionaryService: frequency file not found, using uniform weights');
            }
        },

        /**
         * Load words from an array of strings.
         * @param {string[]} words
         */
        loadFromArray(words) {
            words.forEach(w => addWord(w));
            loaded = true;
            rebuildTierBuckets();
            EventBus.emit('dictionaryReady', { count: wordSet.size });
            console.log(`DictionaryService: ${wordSet.size} words loaded`);
        },

        /**
         * Check if a word exists in the dictionary. O(1).
         * @param {string} word
         * @returns {boolean}
         */
        isWord(word) {
            return wordSet.has(toLowerTR(word));
        },

        /**
         * Check if a string is a valid prefix of any word. O(m) where m = prefix length.
         * @param {string} prefix
         * @returns {boolean}
         */
        isPrefix(prefix) {
            const lower = toLowerTR(prefix);
            let node = root;
            for (let i = 0; i < lower.length; i++) {
                const ch = lower[i];
                if (!node.children[ch]) return false;
                node = node.children[ch];
            }
            return true;
        },

        /**
         * Get up to `limit` words that start with the given prefix.
         * @param {string} prefix
         * @param {number} limit
         * @returns {string[]}
         */
        getSuggestions(prefix, limit = 10) {
            const lower = toLowerTR(prefix);
            let node = root;
            for (let i = 0; i < lower.length; i++) {
                const ch = lower[i];
                if (!node.children[ch]) return [];
                node = node.children[ch];
            }

            // Collect more than needed so we can sort by frequency
            const collectLimit = Math.min(limit * 3, limit + 200);
            const results = [];
            const stack = [[node, lower]];
            while (stack.length > 0 && results.length < collectLimit) {
                const [current, path] = stack.pop();
                if (current.end) results.push(path);
                const keys = Object.keys(current.children);
                for (let i = keys.length - 1; i >= 0; i--) {
                    stack.push([current.children[keys[i]], path + keys[i]]);
                }
            }
            // Sort by frequency tier (common first), then return top `limit`
            results.sort((a, b) => (freqTier.get(a) || 3) - (freqTier.get(b) || 3));
            return results.slice(0, limit);
        },

        /**
         * Get a random word of a specific length, preferring common words.
         * Tier weights: tier1 60%, tier2 30%, tier3 10%.
         * Falls back to uniform if no frequency data loaded.
         * @param {number} len
         * @returns {string|null} lowercase Turkish word or null
         */
        getRandomWordOfLength(len) {
            const buckets = wordsByLengthTier.get(len);
            if (!buckets) {
                const words = wordsByLength.get(len);
                if (!words || words.length === 0) return null;
                return words[Math.floor(Math.random() * words.length)];
            }
            // Weighted tier selection: 60% tier1, 30% tier2, 10% tier3
            const roll = Math.random();
            let pool;
            if (roll < 0.6 && buckets.t1.length > 0) pool = buckets.t1;
            else if (roll < 0.9 && buckets.t2.length > 0) pool = buckets.t2;
            else if (buckets.t3.length > 0) pool = buckets.t3;
            else pool = buckets.t1.length > 0 ? buckets.t1 : buckets.t2.length > 0 ? buckets.t2 : buckets.t3;
            if (!pool || pool.length === 0) return null;
            return pool[Math.floor(Math.random() * pool.length)];
        },

        /** @returns {boolean} Whether a dictionary has been loaded. */
        isLoaded: () => loaded,

        /** @returns {number} Total word count. */
        wordCount: () => wordSet.size,

        /** Get frequency tier of a word (1=common, 2=medium, 3=rare). */
        getFreqTier(word) { return freqTier.get(toLowerTR(word)) || 3; },

        /** Get all words of a specific length. */
        getWordsOfLength(len) { return wordsByLength.get(len) || []; },

        /** Turkish-aware lowercase. */
        toLowerTR,

        /** Turkish-aware uppercase. */
        toUpperTR,
    };
})();
