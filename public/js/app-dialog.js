// In-app replacement for window.prompt() and window.confirm(), drawn with the
// app's modal styles instead of the browser's own dialog chrome.

(function () {
    let openDialog = null;

    function show(options) {
        if (openDialog) openDialog.finish(false);

        const isPrompt = options.mode === 'prompt';
        const returnFocusTo = options.returnFocusTo || document.activeElement;

        const root = document.createElement('div');
        root.className = 'app-dialog';

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';

        const content = document.createElement('div');
        content.className = 'modal-content';
        content.setAttribute('role', isPrompt ? 'dialog' : 'alertdialog');
        content.setAttribute('aria-modal', 'true');
        content.setAttribute('aria-labelledby', 'app-dialog-title');
        // A click on the dialog's padding focuses the dialog rather than the page.
        content.tabIndex = -1;

        const header = document.createElement('div');
        header.className = 'modal-header';
        const title = document.createElement('h3');
        title.id = 'app-dialog-title';
        title.textContent = options.title;
        header.appendChild(title);

        const body = document.createElement('div');
        body.className = 'modal-body';

        if (options.message) {
            const message = document.createElement('p');
            message.id = 'app-dialog-message';
            message.className = 'app-dialog-message';
            message.textContent = options.message;
            body.appendChild(message);
            content.setAttribute('aria-describedby', message.id);
        }

        let input = null;
        if (isPrompt) {
            const label = document.createElement('label');
            label.className = 'app-dialog-label';
            label.htmlFor = 'app-dialog-input';
            label.textContent = options.label || 'Name';
            input = document.createElement('input');
            input.type = 'text';
            input.id = 'app-dialog-input';
            input.className = 'app-dialog-input';
            input.value = options.value || '';
            input.autocomplete = 'off';
            input.spellcheck = false;
            body.appendChild(label);
            body.appendChild(input);
        }

        const footer = document.createElement('div');
        footer.className = 'modal-footer';
        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'modal-button modal-cancel';
        cancelButton.textContent = 'Cancel';
        const confirmButton = document.createElement('button');
        confirmButton.type = 'button';
        confirmButton.className = `modal-button ${options.danger ? 'modal-danger' : 'modal-ok'}`;
        confirmButton.textContent = options.confirmLabel || 'OK';
        footer.appendChild(cancelButton);
        footer.appendChild(confirmButton);

        content.appendChild(header);
        content.appendChild(body);
        content.appendChild(footer);
        root.appendChild(overlay);
        root.appendChild(content);

        return new Promise((resolve) => {
            let finished = false;

            const hasValue = () => input.value.trim() !== '';

            function finish(confirmed) {
                if (finished) return;
                if (confirmed && isPrompt && !hasValue()) return;
                finished = true;
                openDialog = null;
                window.removeEventListener('keydown', onKeydown, true);

                const value = isPrompt && confirmed ? input.value.trim() : null;
                root.remove();
                if (returnFocusTo && returnFocusTo !== document.body && returnFocusTo.isConnected) {
                    returnFocusTo.focus({ preventScroll: true });
                }
                resolve(isPrompt ? value : confirmed);
            }

            // Captured on window so the app's shortcuts (Delete, Escape, undo) never
            // see keys meant for the dialog. Typing and button activation are default
            // actions, which stopping propagation leaves alone.
            function onKeydown(event) {
                event.stopPropagation();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    finish(false);
                } else if (event.key === 'Enter' && !event.isComposing) {
                    // A focused button answers Enter itself, so Cancel still cancels.
                    if (event.target.tagName === 'BUTTON' && content.contains(event.target)) return;
                    event.preventDefault();
                    finish(true);
                } else if (event.key === 'Tab') {
                    event.preventDefault();
                    const items = [input, cancelButton, confirmButton].filter((el) => el && !el.disabled);
                    const index = items.indexOf(document.activeElement);
                    const next = event.shiftKey
                        ? (index <= 0 ? items.length - 1 : index - 1)
                        : (index === items.length - 1 ? 0 : index + 1);
                    items[next].focus();
                }
            }

            if (isPrompt) {
                const syncConfirm = () => { confirmButton.disabled = !hasValue(); };
                input.addEventListener('input', syncConfirm);
                syncConfirm();
            }
            cancelButton.addEventListener('click', () => finish(false));
            confirmButton.addEventListener('click', () => finish(true));
            overlay.addEventListener('click', () => finish(false));
            // Clicks inside the dialog are not clicks on the page behind it, which
            // would otherwise close the sidebar or an open menu.
            ['pointerdown', 'mousedown', 'click'].forEach((type) => {
                root.addEventListener(type, (event) => event.stopPropagation());
            });

            openDialog = { finish };
            window.addEventListener('keydown', onKeydown, true);
            document.body.appendChild(root);

            if (input) {
                input.focus();
                input.select();
            } else {
                confirmButton.focus();
            }
        });
    }

    window.appDialog = {
        // Resolves to the trimmed text, or null when cancelled.
        prompt: (options) => show({ ...options, mode: 'prompt' }),
        // Resolves to true when confirmed, false when cancelled.
        confirm: (options) => show({ ...options, mode: 'confirm' })
    };
})();
