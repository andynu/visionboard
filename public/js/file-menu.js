// The File menu at the start of the toolbar. Its items keep the ids export.js and
// tree-nav.js bind their click handlers to.

(function () {
    let button = null;
    let menu = null;

    const isOpen = () => menu.classList.contains('visible');
    const items = () => [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')];

    function open(focusLast = false) {
        // Measured at the origin, where the menu's shrink-to-fit width has the whole viewport.
        menu.style.left = '0px';
        menu.style.top = '0px';
        menu.classList.add('visible');
        button.setAttribute('aria-expanded', 'true');

        const margin = 8;
        const anchor = button.getBoundingClientRect();
        const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - margin));
        menu.style.left = `${left}px`;
        menu.style.top = `${anchor.bottom + 4}px`;

        const list = items();
        list[focusLast ? list.length - 1 : 0].focus();
    }

    function close(returnFocus) {
        if (!isOpen()) return;
        menu.classList.remove('visible');
        button.setAttribute('aria-expanded', 'false');
        if (returnFocus) button.focus({ preventScroll: true });
    }

    function onButtonKeydown(event) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            open(event.key === 'ArrowUp');
        }
    }

    function onMenuKeydown(event) {
        // Keys pressed in the open menu are for the menu, so the canvas shortcuts
        // (Delete, Escape, the tool letters) never see them.
        event.stopPropagation();

        const list = items();
        const index = list.indexOf(document.activeElement);
        let next;
        switch (event.key) {
            case 'ArrowDown':
                next = index === list.length - 1 ? 0 : index + 1;
                break;
            case 'ArrowUp':
                next = index <= 0 ? list.length - 1 : index - 1;
                break;
            case 'Home':
                next = 0;
                break;
            case 'End':
                next = list.length - 1;
                break;
            case 'Escape':
                event.preventDefault();
                close(true);
                return;
            case 'Tab':
                // Not prevented: focus is back on the button, so Tab moves on from there.
                close(true);
                return;
            default:
                return;
        }
        event.preventDefault();
        list[next].focus();
    }

    function onDocumentPointerdown(event) {
        if (isOpen() && !menu.contains(event.target) && !button.contains(event.target)) {
            close(false);
        }
    }

    function init() {
        button = document.getElementById('file-menu-btn');
        menu = document.getElementById('file-menu');

        button.addEventListener('click', () => (isOpen() ? close(true) : open()));
        button.addEventListener('keydown', onButtonKeydown);
        menu.addEventListener('keydown', onMenuKeydown);
        // Captured, so the menu is closed and focus is on the button before the item's
        // own handler runs, and a dialog that item opens returns focus to the button.
        menu.addEventListener('click', (event) => {
            if (event.target.closest('[role="menuitem"]')) close(true);
        }, true);
        // Captured, so a press on something that stops its events bubbling still closes the menu.
        document.addEventListener('pointerdown', onDocumentPointerdown, true);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
