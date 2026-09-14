// Pure crop math, shared by the browser crop modules and the node unit tests.
//
// A crop is { top, right, bottom, left }: percentage insets measured on the
// image's own unflipped box, applied as CSS clip-path: inset(). null means the
// whole image is shown. Because the clip lives in the image's local space, a
// flip mirrors it along with the pixels; the "visual" helpers below convert
// between stored insets and what the user sees on the canvas.

(function (root) {
    const EDGES = ['top', 'right', 'bottom', 'left'];
    const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'move'];
    const MIN_VISIBLE_PERCENT = 1;
    const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

    function clamp(value, min, max) {
        return Math.min(Math.max(min, max), Math.max(min, value));
    }

    function round2(value) {
        return Math.round(value * 100) / 100;
    }

    /**
     * Clamp and round a crop. Returns null for "no crop": missing, all-zero,
     * non-numeric, or leaving nothing visible (hand-edited data falls back to
     * the full image rather than an invisible one).
     */
    function normalizeCrop(crop) {
        if (!crop || typeof crop !== 'object') return null;

        const out = {};
        for (const edge of EDGES) {
            const value = Number(crop[edge] ?? 0);
            if (!Number.isFinite(value)) return null;
            out[edge] = round2(clamp(value, 0, 100));
        }

        if (out.left + out.right >= 100 || out.top + out.bottom >= 100) return null;
        if (EDGES.every(edge => out[edge] === 0)) return null;
        return out;
    }

    function cropsEqual(a, b) {
        const na = normalizeCrop(a);
        const nb = normalizeCrop(b);
        if (!na || !nb) return na === nb;
        return EDGES.every(edge => na[edge] === nb[edge]);
    }

    /** CSS clip-path value for a crop; empty string clears the clip. */
    function insetString(crop) {
        const c = normalizeCrop(crop);
        return c ? `inset(${c.top}% ${c.right}% ${c.bottom}% ${c.left}%)` : '';
    }

    /** Swap opposite insets for each active flip. Its own inverse. */
    function mirrorInsets(insets, flipH, flipV) {
        return {
            top: flipV ? insets.bottom : insets.top,
            right: flipH ? insets.left : insets.right,
            bottom: flipV ? insets.top : insets.bottom,
            left: flipH ? insets.right : insets.left
        };
    }

    /** Insets as seen on the canvas, zeros when there is no crop. */
    function visualInsets(crop, flipH, flipV) {
        return mirrorInsets(normalizeCrop(crop) || NO_INSETS, flipH, flipV);
    }

    /** Shrink a box by percentage insets, taken as given (no normalizing). */
    function insetBox(box, insets) {
        return {
            x: box.x + box.width * insets.left / 100,
            y: box.y + box.height * insets.top / 100,
            width: box.width * (100 - insets.left - insets.right) / 100,
            height: box.height * (100 - insets.top - insets.bottom) / 100
        };
    }

    /** The on-canvas rectangle of the visible part of an image box. */
    function visibleBox(box, crop, flipH, flipV) {
        return insetBox(box, visualInsets(crop, flipH, flipV));
    }

    /**
     * New visual insets after dragging a crop handle.
     * @param {Object} start - Visual insets when the drag began
     * @param {string} handle - One of HANDLES
     * @param {number} dx - Pointer delta as a percentage of the image width
     * @param {number} dy - Pointer delta as a percentage of the image height
     * @param {number} minWidth - Smallest visible width, percent
     * @param {number} minHeight - Smallest visible height, percent
     */
    function dragInsets(start, handle, dx, dy, minWidth = MIN_VISIBLE_PERCENT, minHeight = MIN_VISIBLE_PERCENT) {
        const next = { ...start };
        if (!HANDLES.includes(handle)) return next;

        if (handle === 'move') {
            const width = 100 - start.left - start.right;
            const height = 100 - start.top - start.bottom;
            next.left = clamp(start.left + dx, 0, 100 - width);
            next.right = 100 - width - next.left;
            next.top = clamp(start.top + dy, 0, 100 - height);
            next.bottom = 100 - height - next.top;
            return next;
        }

        if (handle.includes('w')) next.left = clamp(start.left + dx, 0, 100 - start.right - minWidth);
        if (handle.includes('e')) next.right = clamp(start.right - dx, 0, 100 - start.left - minWidth);
        if (handle.includes('n')) next.top = clamp(start.top + dy, 0, 100 - start.bottom - minHeight);
        if (handle.includes('s')) next.bottom = clamp(start.bottom - dy, 0, 100 - start.top - minHeight);
        return next;
    }

    const api = {
        EDGES,
        HANDLES,
        MIN_VISIBLE_PERCENT,
        normalizeCrop,
        cropsEqual,
        insetString,
        mirrorInsets,
        visualInsets,
        insetBox,
        visibleBox,
        dragInsets
    };

    root.cropGeometry = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
