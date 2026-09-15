// Shared notification module
// Displays brief toast notifications using the autosave-notification element

(function() {
    'use strict';

    // Default timeout duration
    const DEFAULT_TIMEOUT = 1200;

    // Track timeout for clearing when showing new notification quickly
    let hideTimeout = null;

    /**
     * Show a brief notification toast
     * @param {string} message - The message to display
     * @param {Object} options - Optional configuration
     * @param {string} options.type - 'info' (default) for confirmations, 'error' for failures
     * @param {number} options.timeout - Duration in ms before hiding (default: 1200)
     */
    function showNotification(message, options = {}) {
        const notification = document.getElementById('autosave-notification');
        if (!notification) return;

        // Clear any pending hide timeout
        if (hideTimeout) {
            clearTimeout(hideTimeout);
            hideTimeout = null;
        }

        notification.textContent = message;
        // Resetting the class list drops the previous toast's type
        notification.className = 'autosave-notification';
        if (options.type === 'error') {
            notification.classList.add('error');
        }
        notification.classList.add('show');

        const timeout = options.timeout || DEFAULT_TIMEOUT;
        hideTimeout = setTimeout(() => {
            notification.classList.remove('show');
            hideTimeout = null;
        }, timeout);
    }

    // Export to global scope
    window.showNotification = showNotification;
})();
