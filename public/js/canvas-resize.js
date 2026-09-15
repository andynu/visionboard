// Canvas resize handles functionality
// Handles creation, positioning, and interaction of resize handles for canvas elements

let isResizing = false;

function getIsResizing() {
    return isResizing;
}

function setIsResizing(value) {
    isResizing = value;
}

function createResizeHandles(element, canvas) {
    const handleRadius = CONFIG.resizeHandle.radius;
    const corners = ['nw', 'ne', 'sw', 'se'];

    // Create circles directly on canvas (not in a group)
    const handles = {};
    corners.forEach(corner => {
        handles[corner] = canvas.circle(handleRadius * 2)
            .addClass(`resize-handle ${corner}-resize`)
            .fill('#ffffff')
            .stroke({ color: '#007AFF', width: 3 })
            .attr('vector-effect', 'non-scaling-stroke')
            .attr('style', `cursor: ${corner}-resize`);
    });

    // Store references in an array
    const handlesArray = corners.map(corner => handles[corner]);

    // Force visibility, move to front, and add resize functionality for each handle
    corners.forEach(corner => {
        const handle = handles[corner];
        handle.node.style.opacity = '1';
        handle.node.style.pointerEvents = 'all';
        handle.front();
        setupResizeHandle(handle, element, corner, canvas);
    });

    // Position handles initially
    updateResizeHandles(element, handlesArray);

    // Store handles reference - save array of IDs
    const handlesIds = handlesArray.map(h => h.attr('id')).join(',');
    element.attr('data-resize-handles-ids', handlesIds);

    // Hide handles by default (not visible until element is selected)
    handlesArray.forEach(handle => {
        handle.node.style.setProperty('opacity', '0', 'important');
        handle.node.style.setProperty('pointer-events', 'none', 'important');
    });

    return handlesArray;
}

// Look up an element's resize handles from the IDs stored on it
function getResizeHandles(element) {
    const handlesIds = element.attr('data-resize-handles-ids');
    return handlesIds ? handlesIds.split(',').map(id => {
        const node = document.getElementById(id);
        return node ? SVG.adopt(node) : null;
    }).filter(h => h) : [];
}

// Handles live in board units on the root SVG, so their radius and corner
// offset are scaled by this to keep a constant size on screen at any zoom.
function boardUnitsPerScreenPixel(svgNode) {
    const ctm = svgNode && svgNode.getScreenCTM();
    return ctm && ctm.a ? 1 / ctm.a : 1;
}

function updateResizeHandles(element, handles) {
    if (!handles || !Array.isArray(handles) || handles.length < 4) return;

    const elementData = element.data('elementData');
    if (!elementData) return;

    // Use SVG coordinates instead of browser coordinates
    // Use stored dimensions for folders, actual dimensions for images
    let box = {
        x: element.x(),
        y: element.y(),
        width: elementData.type === 'folder' ? elementData.width : element.width(),
        height: elementData.type === 'folder' ? elementData.height : element.height()
    };
    // Handles sit on the visible corners of a cropped image
    if (elementData.crop && window.cropGeometry) {
        box = window.cropGeometry.visibleBox(box, elementData.crop, elementData.flipH, elementData.flipV);
    }
    const { x, y, width, height } = box;
    const radius = CONFIG.resizeHandle.radius * boardUnitsPerScreenPixel(handles[0].node.ownerSVGElement);
    handles.forEach(handle => handle.attr('r', radius));

    // Each handle sits one radius outside its corner
    handles[0].center(x - radius, y - radius); // nw
    handles[1].center(x + width + radius, y - radius); // ne
    handles[2].center(x - radius, y + height + radius); // sw
    handles[3].center(x + width + radius, y + height + radius); // se
}

function setupResizeHandle(handle, element, corner, canvas) {
    let startData = {};

    handle.mousedown((event) => {
        event.preventDefault();
        event.stopPropagation();

        // Check if element is locked - prevent resizing locked elements
        const checkElementData = element.data('elementData');
        if (checkElementData && checkElementData.locked) {
            return;
        }

        // Record state before resize starts for undo
        if (window.undoRedoManager) {
            window.undoRedoManager.recordState();
        }

        isResizing = true;

        // Get individual handle elements by their IDs
        const handles = getResizeHandles(element);

        // Get SVG point for accurate coordinate conversion
        const svg = canvas.node;
        const pt = svg.createSVGPoint();
        pt.x = event.clientX;
        pt.y = event.clientY;
        const svgPt = pt.matrixTransform(svg.getScreenCTM().inverse());

        // Store initial state
        const elementData = element.data('elementData');
        const width = elementData && elementData.type === 'folder' ? elementData.width : element.width();
        const height = elementData && elementData.type === 'folder' ? elementData.height : element.height();

        startData = {
            mouseX: svgPt.x,
            mouseY: svgPt.y,
            elementX: element.x(),
            elementY: element.y(),
            elementWidth: width,
            elementHeight: height
        };

        const mousemove = (e) => {
            if (isResizing) {
                // Convert mouse position to SVG coordinates
                pt.x = e.clientX;
                pt.y = e.clientY;
                const currentSvgPt = pt.matrixTransform(svg.getScreenCTM().inverse());

                const deltaX = currentSvgPt.x - startData.mouseX;
                const deltaY = currentSvgPt.y - startData.mouseY;

                resizeElement(element, corner, deltaX, deltaY, startData);

                // Update resize handles and selection rect to track element
                if (handles.length === 4) {
                    updateResizeHandles(element, handles);
                }
                if (window.selectionAPI && window.selectionAPI.updateSelectionRect) {
                    window.selectionAPI.updateSelectionRect(element);
                }
            }
        };

        const mouseup = () => {
            isResizing = false;
            window.canvasCore.updateElementPosition(element);
            document.removeEventListener('mousemove', mousemove);
            document.removeEventListener('mouseup', mouseup);
        };

        document.addEventListener('mousemove', mousemove);
        document.addEventListener('mouseup', mouseup);
    });
}

// Corner coefficients for scale calculation and position anchoring
// Each corner has different signs for how deltaX and deltaY affect scaling
// Anchor coefficients determine position offset: [xCoeff, yCoeff]
//   - 1 means: newPos = startPos + (startDim - newDim) for that axis
//   - 0 means: newPos = startPos (no change)
const CORNER_COEFFICIENTS = {
    nw: { scale: [-1, -1], anchor: [1, 1] },  // Anchors SE: both X and Y shift
    ne: { scale: [1, -1], anchor: [0, 1] },   // Anchors SW: only Y shifts
    sw: { scale: [-1, 1], anchor: [1, 0] },   // Anchors NE: only X shifts
    se: { scale: [1, 1], anchor: [0, 0] }     // Anchors NW: no position change
};

function resizeElement(element, corner, deltaX, deltaY, startData) {
    let newX = startData.elementX;
    let newY = startData.elementY;
    let newWidth = startData.elementWidth;
    let newHeight = startData.elementHeight;

    const minSize = CONFIG.element.minSize;
    const elementData = element.data('elementData');
    const isImage = !elementData || elementData.type !== 'folder';

    // Calculate aspect ratio for images
    const aspectRatio = startData.elementWidth / startData.elementHeight;

    if (isImage) {
        // For images, maintain aspect ratio using diagonal movement as scale factor
        // Calculate scale based on the corner being dragged using coefficient table
        const { scale: [scaleX, scaleY], anchor: [anchorX, anchorY] } = CORNER_COEFFICIENTS[corner];

        // A cropped image is resized by its visible corners: the scale follows the
        // visible size, and the visible corner opposite the handle stays put
        const insets = window.cropGeometry && elementData
            ? window.cropGeometry.visualInsets(elementData.crop, elementData.flipH, elementData.flipV)
            : { top: 0, right: 0, bottom: 0, left: 0 };
        const visibleWidth = startData.elementWidth * (100 - insets.left - insets.right) / 100;
        const visibleHeight = startData.elementHeight * (100 - insets.top - insets.bottom) / 100;
        const scale = 1 + (scaleX * deltaX + scaleY * deltaY) / (visibleWidth + visibleHeight);

        // Apply scale to both dimensions
        newWidth = startData.elementWidth * scale;
        newHeight = startData.elementHeight * scale;

        // Enforce minimum size while maintaining aspect ratio
        if (newWidth < minSize || newHeight < minSize) {
            if (aspectRatio > 1) {
                // Wider than tall: constrain by height
                newHeight = minSize;
                newWidth = minSize * aspectRatio;
            } else {
                // Taller than wide: constrain by width
                newWidth = minSize;
                newHeight = minSize / aspectRatio;
            }
        }

        // Calculate position using anchor coefficients
        // The fixed point is the anchored visible edge, as a fraction of the full box
        const fixedX = anchorX ? 1 - insets.right / 100 : insets.left / 100;
        const fixedY = anchorY ? 1 - insets.bottom / 100 : insets.top / 100;
        newX = startData.elementX + fixedX * (startData.elementWidth - newWidth);
        newY = startData.elementY + fixedY * (startData.elementHeight - newHeight);

        // Apply changes for images
        element.move(newX, newY);
        element.size(newWidth, newHeight);
    } else {
        // For folders, allow free-form resizing (original behavior)
        switch (corner) {
            case 'nw':
                newX = startData.elementX + deltaX;
                newY = startData.elementY + deltaY;
                newWidth = startData.elementWidth - deltaX;
                newHeight = startData.elementHeight - deltaY;
                break;
            case 'ne':
                newY = startData.elementY + deltaY;
                newWidth = startData.elementWidth + deltaX;
                newHeight = startData.elementHeight - deltaY;
                break;
            case 'sw':
                newX = startData.elementX + deltaX;
                newWidth = startData.elementWidth - deltaX;
                newHeight = startData.elementHeight + deltaY;
                break;
            case 'se':
                newWidth = startData.elementWidth + deltaX;
                newHeight = startData.elementHeight + deltaY;
                break;
        }

        // Enforce minimum size for folders
        if (newWidth < minSize) {
            if (corner.includes('w')) newX = startData.elementX + startData.elementWidth - minSize;
            newWidth = minSize;
        }
        if (newHeight < minSize) {
            if (corner.includes('n')) newY = startData.elementY + startData.elementHeight - minSize;
            newHeight = minSize;
        }

        // Apply changes for folders
        element.move(newX, newY);

        // For folders, manually resize components and update stored dimensions
        elementData.width = newWidth;
        elementData.height = newHeight;

        // Update the folder rectangle size
        const rect = element.find('rect').first();
        if (rect) {
            rect.size(newWidth, newHeight);
        }

        // Reposition folder icon and label
        const iconSize = Math.min(newWidth, newHeight) * 0.3;
        const iconX = (newWidth - iconSize) / 2;
        const iconY = newHeight * 0.2;

        const folderIcon = element.find('path').first();
        if (folderIcon) {
            folderIcon.size(iconSize).move(iconX, iconY);
        }

        const label = element.find('text').first();
        if (label) {
            const labelY = iconY + iconSize + 10;
            label.move(newWidth / 2, labelY);
        }
    }
}

// A zoom or window resize changes how big a board unit is on screen. Only the
// selection can show handles; the rest are redrawn when they are shown.
function redrawSelectedHandles() {
    if (!window.selectionAPI) return;
    window.selectionAPI.getSelectedElements().forEach(element => {
        updateResizeHandles(element, getResizeHandles(element));
    });
}
window.addEventListener('viewBoxChanged', redrawSelectedHandles);
window.addEventListener('resize', redrawSelectedHandles);

// Export for use by other modules
window.resizeAPI = {
    createResizeHandles,
    getResizeHandles,
    updateResizeHandles,
    resizeElement,
    getIsResizing,
    setIsResizing
};
