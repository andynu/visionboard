// Lock state on the canvas: the .locked class, a lock badge on the element's
// visible top-left corner, and no resize handles. SVG elements do not render
// ::after, so the badge is an HTML overlay in the canvas container.

window.elementLock = (function () {
    const BADGE_ID_PREFIX = 'lock-indicator-';
    const BADGE_INSET = 4;

    function isLocked(svgElement) {
        const elementData = svgElement.data('elementData');
        return !!(elementData && elementData.locked);
    }

    // Client coordinates of the corner, or null while the element is hidden
    function visibleCorner(svgElement) {
        const elementData = svgElement.data('elementData') || {};
        // A folder's label can overhang its card, so the card sets the corner
        const frame = elementData.type === 'folder'
            ? svgElement.node.querySelector('rect') || svgElement.node
            : svgElement.node;
        const rect = frame.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return null;

        // A crop is a clip-path, which the client rect does not shrink to
        if (elementData.type === 'image' && elementData.crop && window.cropGeometry) {
            const visible = window.cropGeometry.visibleBox(
                { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
                elementData.crop, elementData.flipH, elementData.flipV
            );
            return { left: visible.x, top: visible.y };
        }
        return { left: rect.left, top: rect.top };
    }

    function positionBadge(svgElement, badge) {
        const corner = visibleCorner(svgElement);
        badge.style.display = corner ? '' : 'none';
        if (!corner) return;

        const container = badge.parentNode.getBoundingClientRect();
        badge.style.left = `${corner.left - container.left + BADGE_INSET}px`;
        badge.style.top = `${corner.top - container.top + BADGE_INSET}px`;
    }

    /**
     * Bring an element's class, badge and resize handles in line with elementData.locked.
     * @param {Object} svgElement - SVG.js canvas element
     */
    function sync(svgElement) {
        if (!svgElement || !svgElement.node) return;

        const locked = isLocked(svgElement);
        svgElement.node.classList.toggle('locked', locked);

        const badgeId = BADGE_ID_PREFIX + svgElement.node.id;
        let badge = document.getElementById(badgeId);
        const container = document.querySelector('.canvas-container');
        if (locked && !badge && container) {
            badge = document.createElement('div');
            badge.id = badgeId;
            badge.className = 'lock-indicator';
            badge.innerHTML = '<i class="fas fa-lock"></i>';
            container.appendChild(badge);
        } else if (!locked && badge) {
            badge.remove();
            badge = null;
        }
        if (badge) {
            positionBadge(svgElement, badge);
        }

        if (window.selectionAPI) {
            window.selectionAPI.syncResizeHandles(svgElement);
        }
    }

    // Put every badge back on its element, and drop badges whose element is gone
    function repositionAll() {
        document.querySelectorAll('.lock-indicator').forEach(badge => {
            const node = document.getElementById(badge.id.slice(BADGE_ID_PREFIX.length));
            const svgElement = node && SVG.adopt(node);
            if (svgElement && isLocked(svgElement)) {
                positionBadge(svgElement, badge);
            } else {
                badge.remove();
            }
        });
    }

    // Multi-selection drags, alignment, flips, hiding, zoom and re-renders all
    // move or remove locked elements without going through sync, so badges
    // follow the canvas DOM instead of the code paths that change it.
    const canvasRoot = document.getElementById('canvas');
    if (canvasRoot) {
        new MutationObserver(() => {
            if (document.querySelector('.lock-indicator')) {
                repositionAll();
            }
        }).observe(canvasRoot, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['x', 'y', 'width', 'height', 'transform', 'style', 'viewBox']
        });
    }
    window.addEventListener('resize', repositionAll);

    return { sync, repositionAll };
})();
