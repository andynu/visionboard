// Crop mode for a single image: the whole image is shown with the cropped-away
// area dimmed, plus handles to adjust the crop. Edits are previewed on the
// overlay only and written to the element on apply, so cancelling leaves no
// undo entry behind.

const cropEditor = (function() {
    const HANDLE_PX = 12;
    const HANDLE_CURSORS = {
        n: 'ns-resize',
        s: 'ns-resize',
        e: 'ew-resize',
        w: 'ew-resize',
        nw: 'nwse-resize',
        se: 'nwse-resize',
        ne: 'nesw-resize',
        sw: 'nesw-resize'
    };

    let session = null;
    let drag = null;

    function isActive() {
        return session !== null;
    }

    function toCanvasPoint(canvas, event) {
        const svg = canvas.node;
        const pt = svg.createSVGPoint();
        pt.x = event.clientX;
        pt.y = event.clientY;
        return pt.matrixTransform(svg.getScreenCTM().inverse());
    }

    function unitsPerScreenPixel(canvas) {
        const ctm = canvas.node.getScreenCTM();
        return ctm && ctm.a ? 1 / ctm.a : 1;
    }

    // Smallest crop the handles allow, as a percentage of the image side.
    function minPercent(length) {
        const fromConfig = window.CONFIG ? (window.CONFIG.element.minSize / length) * 100 : 0;
        return Math.min(100, Math.max(window.cropGeometry.MIN_VISIBLE_PERCENT, fromConfig));
    }

    function setRect(rect, x, y, width, height) {
        rect.attr({ x, y, width: Math.max(0, width), height: Math.max(0, height) });
    }

    function buildOverlay(canvas) {
        const group = canvas.group().addClass('crop-overlay');
        group.node.style.touchAction = 'none';

        // Created first so the frame and handles paint (and take pointer events) above them
        const shade = () => group.rect(0, 0)
            .fill('#000000')
            .attr({ 'fill-opacity': 0.55, 'pointer-events': 'all' });
        const shades = [shade(), shade(), shade(), shade()];

        const frame = group.rect(0, 0)
            .fill('#ffffff')
            .stroke({ color: '#007AFF', width: 2 })
            .attr({
                'fill-opacity': 0,
                'pointer-events': 'all',
                'vector-effect': 'non-scaling-stroke',
                'data-crop-handle': 'move'
            });
        frame.node.style.cursor = 'move';

        const handles = {};
        Object.keys(HANDLE_CURSORS).forEach(name => {
            const handle = group.rect(0, 0)
                .fill('#ffffff')
                .stroke({ color: '#007AFF', width: 2 })
                .attr({
                    'pointer-events': 'all',
                    'vector-effect': 'non-scaling-stroke',
                    'data-crop-handle': name
                });
            handle.node.style.cursor = HANDLE_CURSORS[name];
            handles[name] = handle;
        });

        return { group, shades, frame, handles };
    }

    function buildToolbar() {
        const toolbar = document.createElement('div');
        toolbar.className = 'crop-toolbar';
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', 'Crop');
        toolbar.innerHTML = `
            <span class="crop-toolbar-hint">Drag the handles to crop</span>
            <button type="button" class="modal-button modal-cancel" data-crop-action="reset">Reset</button>
            <button type="button" class="modal-button modal-cancel" data-crop-action="cancel" title="Esc">Cancel</button>
            <button type="button" class="modal-button modal-ok" data-crop-action="apply" title="Enter">Apply</button>
        `;

        toolbar.addEventListener('click', (event) => {
            const button = event.target.closest('[data-crop-action]');
            if (!button) return;
            event.stopPropagation();
            TOOLBAR_ACTIONS[button.dataset.cropAction]();
        });

        const canvasRect = document.getElementById('canvas').getBoundingClientRect();
        toolbar.style.top = `${canvasRect.top + 12}px`;
        toolbar.style.left = `${canvasRect.left + canvasRect.width / 2}px`;
        document.body.appendChild(toolbar);
        return toolbar;
    }

    function render() {
        if (!session) return;

        const { box, parts } = session;
        const visible = window.cropGeometry.insetBox(box, session.insets);
        const right = visible.x + visible.width;
        const bottom = visible.y + visible.height;

        setRect(parts.shades[0], box.x, box.y, box.width, visible.y - box.y);
        setRect(parts.shades[1], box.x, bottom, box.width, box.y + box.height - bottom);
        setRect(parts.shades[2], box.x, visible.y, visible.x - box.x, visible.height);
        setRect(parts.shades[3], right, visible.y, box.x + box.width - right, visible.height);
        setRect(parts.frame, visible.x, visible.y, visible.width, visible.height);

        const size = HANDLE_PX * unitsPerScreenPixel(session.canvas);
        Object.entries(parts.handles).forEach(([name, handle]) => {
            const cx = name.includes('w') ? visible.x : name.includes('e') ? right : visible.x + visible.width / 2;
            const cy = name.includes('n') ? visible.y : name.includes('s') ? bottom : visible.y + visible.height / 2;
            setRect(handle, cx - size / 2, cy - size / 2, size, size);
        });
    }

    function onOverlayPointerDown(event) {
        // Middle-button panning still works over the overlay.
        if (event.button === 1) return;

        event.preventDefault();
        event.stopPropagation();

        const handle = event.target.getAttribute('data-crop-handle');
        if (!handle || event.button !== 0 || drag) return;

        drag = {
            pointerId: event.pointerId,
            handle,
            origin: toCanvasPoint(session.canvas, event),
            insets: { ...session.insets }
        };
        document.addEventListener('pointermove', onPointerMove);
        document.addEventListener('pointerup', endDrag);
        document.addEventListener('pointercancel', endDrag);
    }

    function onPointerMove(event) {
        if (!drag || !session || event.pointerId !== drag.pointerId) return;

        const point = toCanvasPoint(session.canvas, event);
        const dx = ((point.x - drag.origin.x) / session.box.width) * 100;
        const dy = ((point.y - drag.origin.y) / session.box.height) * 100;
        session.insets = window.cropGeometry.dragInsets(
            drag.insets, drag.handle, dx, dy, session.minWidth, session.minHeight
        );
        render();
    }

    function endDrag(event) {
        if (!drag || (event && event.pointerId !== drag.pointerId)) return;
        drag = null;
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', endDrag);
        document.removeEventListener('pointercancel', endDrag);
    }

    // A press outside the overlay and toolbar commits the crop before that
    // press is handled, so selecting something else never loses the edit.
    function onDocumentPointerDown(event) {
        if (!session || event.button === 1) return;
        const target = event.target;
        if (session.parts.group.node.contains(target) || session.toolbar.contains(target)) return;
        apply();
    }

    // Crop mode owns the keyboard: Delete, undo and similar shortcuts must not
    // act on an image whose clip is temporarily lifted.
    function onKeyDown(event) {
        if (!session) return;
        event.stopImmediatePropagation();

        if (event.key === 'Enter') {
            event.preventDefault();
            apply();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
        }
    }

    function onWheel() {
        requestAnimationFrame(render);
    }

    function stopEvent(event) {
        event.stopPropagation();
    }

    function preventAndStop(event) {
        event.preventDefault();
        event.stopPropagation();
    }

    /**
     * Enter crop mode for an image.
     * @param {Object} element - SVG.js image element
     * @returns {boolean} True if crop mode started
     */
    function enter(element) {
        if (!element || typeof element.data !== 'function') return false;

        const elementData = element.data('elementData');
        if (!elementData || elementData.type !== 'image') {
            showNotification('Only images can be cropped');
            return false;
        }
        if (elementData.locked) {
            showNotification('Unlock the image to crop it');
            return false;
        }
        if (session) {
            apply();
        }

        const canvas = window.canvasCore.getCanvas();
        window.selectionAPI.selectElement(element, canvas);
        window.selectionAPI.toggleResizeHandles(element, false);
        if (element._selectionRect) {
            element._selectionRect.hide();
        }

        element.node.style.clipPath = '';

        const box = { x: element.x(), y: element.y(), width: element.width(), height: element.height() };
        session = {
            element,
            canvas,
            box,
            flipH: !!elementData.flipH,
            flipV: !!elementData.flipV,
            insets: window.cropGeometry.visualInsets(elementData.crop, elementData.flipH, elementData.flipV),
            minWidth: minPercent(box.width),
            minHeight: minPercent(box.height),
            parts: buildOverlay(canvas),
            toolbar: buildToolbar()
        };

        const overlayNode = session.parts.group.node;
        overlayNode.addEventListener('pointerdown', onOverlayPointerDown);
        overlayNode.addEventListener('click', stopEvent);
        overlayNode.addEventListener('contextmenu', preventAndStop);
        document.addEventListener('pointerdown', onDocumentPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        document.getElementById('canvas').addEventListener('wheel', onWheel, { passive: true });

        render();
        return true;
    }

    // Remove the overlay and listeners; returns the element that was being cropped.
    function teardown() {
        if (!session) return null;

        const { element, parts, toolbar } = session;
        endDrag();
        parts.group.remove();
        toolbar.remove();
        document.removeEventListener('pointerdown', onDocumentPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        const container = document.getElementById('canvas');
        if (container) {
            container.removeEventListener('wheel', onWheel);
        }

        session = null;
        return element;
    }

    function restoreElement(element) {
        window.imageCrop.applyCrop(element, element.data('elementData'));
        if (element._selectionRect) {
            element._selectionRect.show();
        }
        window.imageCrop.refreshSelectionChrome(element);
        if (window.selectionAPI.isSelected(element) && window.selectionAPI.getSelectionCount() === 1) {
            window.selectionAPI.toggleResizeHandles(element, true);
        }
    }

    /**
     * Write the edited crop to the image and leave crop mode.
     * @returns {boolean} True if the stored crop changed
     */
    function apply() {
        if (!session) return false;

        const { flipH, flipV, insets } = session;
        const element = teardown();
        const crop = window.cropGeometry.mirrorInsets(insets, flipH, flipV);
        const changed = window.imageCrop.setCrop(element, crop);
        restoreElement(element);

        if (changed) {
            showNotification(window.imageCrop.hasCrop(element) ? 'Image cropped' : 'Crop removed');
        }
        return changed;
    }

    /** Leave crop mode without changing the image. */
    function cancel() {
        const element = teardown();
        if (element) {
            restoreElement(element);
        }
    }

    /** Show the whole image again; takes effect on apply. */
    function reset() {
        if (!session) return;
        session.insets = { top: 0, right: 0, bottom: 0, left: 0 };
        render();
    }

    const TOOLBAR_ACTIONS = { apply, cancel, reset };

    // C enters crop mode on a single selected image.
    function onShortcut(event) {
        if (session || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.key.toLowerCase() !== 'c') return;

        const target = event.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
            return;
        }

        const selected = window.selectionAPI.getSelectedElements();
        if (selected.length !== 1) return;
        const elementData = selected[0].data('elementData');
        if (!elementData || elementData.type !== 'image') return;

        event.preventDefault();
        enter(selected[0]);
    }

    onReady(() => document.addEventListener('keydown', onShortcut));

    return {
        enter,
        apply,
        cancel,
        reset,
        isActive
    };
})();

// Note: showNotification is provided by notification.js

// Export globally
window.cropEditor = cropEditor;
