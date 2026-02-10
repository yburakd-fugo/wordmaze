/**
 * EventBus - Publish/Subscribe event system.
 * Central communication hub between game modules.
 */
const EventBus = (() => {
    const listeners = {};

    return {
        /**
         * Subscribe to an event.
         * @param {string} event
         * @param {Function} callback
         * @returns {Function} unsubscribe function
         */
        on(event, callback) {
            if (!listeners[event]) {
                listeners[event] = [];
            }
            listeners[event].push(callback);
            return () => this.off(event, callback);
        },

        /**
         * Unsubscribe from an event.
         * @param {string} event
         * @param {Function} callback
         */
        off(event, callback) {
            if (!listeners[event]) return;
            listeners[event] = listeners[event].filter(cb => cb !== callback);
        },

        /**
         * Emit an event with optional data.
         * @param {string} event
         * @param {*} data
         */
        emit(event, data) {
            if (!listeners[event]) return;
            listeners[event].forEach(cb => cb(data));
        },

        /**
         * Subscribe to an event once.
         * @param {string} event
         * @param {Function} callback
         */
        once(event, callback) {
            const wrapper = (data) => {
                callback(data);
                this.off(event, wrapper);
            };
            this.on(event, wrapper);
        },

        /** Remove all listeners for an event, or all events if none specified. */
        clear(event) {
            if (event) {
                delete listeners[event];
            } else {
                Object.keys(listeners).forEach(key => delete listeners[key]);
            }
        }
    };
})();
