// Toolbar indicator for the autosave state: Saving..., Saved or Save failed.
// canvas-core.js reports the state; clicking the indicator or pressing Ctrl+S
// (Cmd+S) saves now.

(function() {
    'use strict';

    const TITLES = {
        saving: 'Save now (Ctrl+S)',
        saved: 'Save now (Ctrl+S)',
        failed: 'Save failed. Try again (Ctrl+S)',
    };

    function show(state) {
        const indicator = document.getElementById('save-status');
        if (!indicator) return;
        indicator.dataset.state = state;
        indicator.title = TITLES[state];
    }

    function saveNow() {
        window.canvasCore?.saveCanvas();
    }

    function isSaveShortcut(event) {
        return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
            && event.key.toLowerCase() === 's';
    }

    onReady(() => {
        document.getElementById('save-status')?.addEventListener('click', saveNow);
        document.addEventListener('keydown', (event) => {
            if (!isSaveShortcut(event)) return;
            // Also in text fields, so the browser never opens its Save Page dialog.
            event.preventDefault();
            if (!event.repeat) saveNow();
        });
    });

    window.saveStatus = { show };
})();
