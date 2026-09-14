// Non-destructive image cropping. The crop lives in elementData.crop and is
// drawn with CSS clip-path, so the source image file is never modified.
// Crop math is in crop-geometry.js; the interactive crop mode is crop-editor.js.

/**
 * Render an element's stored crop (or clear the clip when it has none).
 * @param {Object} element - SVG.js image element
 * @param {Object} elementData - Element data with optional crop
 */
function applyCrop(element, elementData) {
    if (!element || !element.node) return;
    element.node.style.clipPath = window.cropGeometry.insetString(elementData && elementData.crop);
}

/**
 * @param {Object} element - SVG.js element
 * @returns {boolean} True if the element is an image with a crop
 */
function hasCrop(element) {
    if (!element || typeof element.data !== 'function') return false;
    const elementData = element.data('elementData');
    return !!(elementData && elementData.type === 'image' &&
        window.cropGeometry.normalizeCrop(elementData.crop));
}

/**
 * Re-trace the selection outline and resize handles, which follow the visible
 * area and so move whenever the crop or a flip changes.
 * @param {Object} element - SVG.js element
 */
function refreshSelectionChrome(element) {
    if (window.selectionAPI) {
        window.selectionAPI.updateSelectionRect(element);
    }
    if (window.resizeAPI) {
        window.resizeAPI.updateResizeHandles(element, window.resizeAPI.getResizeHandles(element));
    }
}

function writeElementData(element, elementData) {
    element.data('elementData', elementData);

    const currentCanvas = window.canvasCore.getCurrentCanvas();
    if (currentCanvas) {
        const index = currentCanvas.elements.findIndex(el => el.id === elementData.id);
        if (index !== -1) {
            currentCanvas.elements[index] = elementData;
        }
        window.canvasCore.scheduleAutoSave();
    }
}

/**
 * Store a crop on an image and render it.
 * @param {Object} element - SVG.js image element
 * @param {Object|null} crop - Insets in the image's unflipped space, or null to remove
 * @param {boolean} recordUndo - Record an undo snapshot first (default true)
 * @returns {boolean} True if the stored crop changed
 */
function setCrop(element, crop, recordUndo = true) {
    if (!element || typeof element.data !== 'function') return false;

    const elementData = element.data('elementData');
    if (!elementData || elementData.type !== 'image') return false;

    const nextCrop = window.cropGeometry.normalizeCrop(crop);
    if (window.cropGeometry.cropsEqual(elementData.crop, nextCrop)) {
        applyCrop(element, elementData);
        return false;
    }

    if (recordUndo && window.undoRedoManager) {
        window.undoRedoManager.recordState();
    }

    if (nextCrop) {
        elementData.crop = nextCrop;
    } else {
        delete elementData.crop;
    }

    writeElementData(element, elementData);
    applyCrop(element, elementData);
    refreshSelectionChrome(element);
    return true;
}

/**
 * Remove the crop from every cropped image in a list, as one undo step.
 * @param {Array} elements - SVG.js elements (non-images are ignored)
 * @returns {number} How many crops were removed
 */
function removeCropFromElements(elements) {
    const cropped = (elements || []).filter(hasCrop);
    if (cropped.length === 0) return 0;

    if (window.undoRedoManager) {
        window.undoRedoManager.recordState();
    }
    cropped.forEach(element => setCrop(element, null, false));

    showNotification(cropped.length === 1
        ? 'Crop removed'
        : `Crop removed from ${cropped.length} images`);
    return cropped.length;
}

// Note: showNotification is provided by notification.js

// Export for use by other modules
window.imageCrop = {
    applyCrop,
    hasCrop,
    setCrop,
    removeCropFromElements,
    refreshSelectionChrome
};
