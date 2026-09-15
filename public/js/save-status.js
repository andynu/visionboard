// Toolbar indicator for the autosave state: Saving..., Saved or Save failed.
// canvas-core.js reports the state; clicking the indicator saves now.

(function() {
    'use strict';

    const TITLES = {
        saving: 'Save now',
        saved: 'Save now',
        failed: 'Save failed. Try again',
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

    onReady(() => {
        document.getElementById('save-status')?.addEventListener('click', saveNow);
    });

    window.saveStatus = { show };
})();
