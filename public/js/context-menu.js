// Context menu infrastructure for canvas elements
// Provides right-click context menus for images, folders, rectangles, and canvas background

let contextMenuElement = null;
let contextMenuTarget = null;  // SVG.js element that was right-clicked
let contextMenuTargetData = null;  // Element data from right-clicked element

/**
 * Initialize the context menu system
 */
function initializeContextMenu() {
    createContextMenuElement();
    attachContextMenuListeners();
}

/**
 * Create the context menu DOM element
 */
function createContextMenuElement() {
    contextMenuElement = document.createElement('div');
    contextMenuElement.id = 'context-menu';
    contextMenuElement.className = 'context-menu';
    contextMenuElement.innerHTML = `
        <div class="context-menu-items"></div>
    `;
    document.body.appendChild(contextMenuElement);
}

/**
 * Attach event listeners for context menu
 */
function attachContextMenuListeners() {
    const canvasContainer = document.getElementById('canvas');

    // Right-click handler on canvas container
    canvasContainer.addEventListener('contextmenu', handleContextMenu);

    // Close menu on click outside, escape, or scroll
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    canvasContainer.addEventListener('wheel', closeContextMenu);
}

/**
 * Handle right-click context menu event
 * @param {MouseEvent} event
 */
function handleContextMenu(event) {
    event.preventDefault();

    // Find what was clicked
    const target = event.target;
    const svgContainer = document.querySelector('#canvas svg');

    // Check if clicked on a canvas element
    let canvasElement = null;
    let currentTarget = target;

    while (currentTarget && currentTarget !== svgContainer) {
        if (currentTarget.classList && currentTarget.classList.contains('canvas-element')) {
            canvasElement = currentTarget;
            break;
        }
        currentTarget = currentTarget.parentElement;
    }

    if (canvasElement) {
        canvasElement = window.elementsAPI.elementAtPointer(canvasElement, event.clientX, event.clientY);

        // Find the SVG.js element
        const canvas = window.canvasCore.getCanvas();
        const svgJsElement = canvas.children().find(child => {
            return child.node && child.node.id === canvasElement.id;
        });

        if (svgJsElement) {
            const elementData = svgJsElement.data('elementData');
            contextMenuTarget = svgJsElement;
            contextMenuTargetData = elementData;

            // Select the element if not already selected
            if (!window.selectionAPI.isSelected(svgJsElement)) {
                window.selectionAPI.selectElement(svgJsElement, canvas);
            }

            showContextMenu(event.clientX, event.clientY, getMenuItemsForElement(elementData));
        }
    } else {
        // Clicked on empty canvas space
        contextMenuTarget = null;
        contextMenuTargetData = null;
        showContextMenu(event.clientX, event.clientY, getCanvasMenuItems());
    }
}

/**
 * Get menu items based on element type
 * @param {Object} elementData - The element data
 * @returns {Array} Array of menu item configurations
 */
function getMenuItemsForElement(elementData) {
    const selectedCount = window.selectionAPI.getSelectionCount();

    if (elementData.type === 'group') {
        return getGroupMenuItems(selectedCount);
    } else if (elementData.type === 'image') {
        return getImageMenuItems(selectedCount);
    } else if (elementData.type === 'folder') {
        return getFolderMenuItems(selectedCount);
    } else if (elementData.type === 'rectangle') {
        return getRectangleMenuItems(selectedCount);
    }

    return getGenericMenuItems(selectedCount);
}

/**
 * Get menu items for group elements
 * @param {number} selectedCount - Number of selected elements
 * @returns {Array} Menu items
 */
function getGroupMenuItems(selectedCount) {
    const canGroup = window.grouping && window.grouping.canGroup();

    return [
        { label: 'Ungroup', action: 'ungroup', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+Shift+G' },
        { type: 'separator' },
        { label: 'Cut', action: 'cut', icon: 'fa-regular fa-scissors', shortcut: 'Ctrl+X' },
        { label: 'Copy', action: 'copy', icon: 'fa-regular fa-copy', shortcut: 'Ctrl+C' },
        { label: 'Duplicate', action: 'duplicate', icon: 'fa-regular fa-clone', shortcut: 'Ctrl+D' },
        { type: 'separator' },
        { label: 'Group', action: 'group', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+G', disabled: !canGroup },
        { type: 'separator' },
        { label: 'Bring to Front', action: 'bring-to-front', icon: 'fa-solid fa-arrow-up', shortcut: 'Ctrl+Shift+]' },
        { label: 'Send to Back', action: 'send-to-back', icon: 'fa-solid fa-arrow-down', shortcut: 'Ctrl+Shift+[' },
        { type: 'separator' },
        { label: 'Delete', action: 'delete', icon: 'fa-regular fa-trash-can', shortcut: 'Del', danger: true }
    ];
}

/**
 * Get menu items for image elements
 * @param {number} selectedCount - Number of selected elements
 * @returns {Array} Menu items
 */
function getImageMenuItems(selectedCount) {
    const items = [];

    // Get current lock state
    const elementData = contextMenuTarget?.data('elementData');
    const isLocked = elementData?.locked === true;

    // Get current filter state
    const filters = window.imageFilters ? window.imageFilters.getFilters(contextMenuTarget) : {};
    const isGrayscale = filters.grayscale && filters.grayscale > 0;
    const isSepia = filters.sepia && filters.sepia > 0;
    const isInvert = filters.invert && filters.invert > 0;
    const hasAnyFilter = window.imageFilters && window.imageFilters.hasFilters(contextMenuTarget);

    // Build presets submenu items
    const presets = window.imageFilters?.getPresets() || [];
    const presetsSubmenu = presets.map(preset => ({
        label: preset.name,
        action: `filter-preset-${preset.id}`,
        icon: `fa-solid ${preset.icon}`
    }));
    presetsSubmenu.push({ type: 'separator' });
    presetsSubmenu.push({ label: 'Reset Filters', action: 'filter-reset', icon: 'fa-solid fa-rotate-left', disabled: !hasAnyFilter });

    // Filters submenu with checkmarks for active filters
    items.push({
        label: 'Filters',
        icon: 'fa-solid fa-sliders',
        submenu: [
            { label: 'Adjust Filters...', action: 'filter-adjust', icon: 'fa-solid fa-sliders' },
            { type: 'separator' },
            { label: 'Presets', icon: 'fa-solid fa-wand-magic-sparkles', submenu: presetsSubmenu },
            { type: 'separator' },
            { label: 'Grayscale', action: 'filter-grayscale', icon: 'fa-solid fa-droplet', checked: isGrayscale },
            { label: 'Sepia', action: 'filter-sepia', icon: 'fa-solid fa-sun', checked: isSepia },
            { label: 'Invert', action: 'filter-invert', icon: 'fa-solid fa-circle-half-stroke', checked: isInvert },
            { type: 'separator' },
            { label: 'Reset Filters', action: 'filter-reset', icon: 'fa-solid fa-rotate-left', disabled: !hasAnyFilter }
        ]
    });

    items.push({ type: 'separator' });

    // Grouping options
    const canGroup = window.grouping && window.grouping.canGroup();
    items.push({ label: 'Group', action: 'group', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+G', disabled: !canGroup });

    items.push({ type: 'separator' });

    // Arrange options
    items.push({ label: 'Bring to Front', action: 'bring-to-front', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+]' });
    items.push({ label: 'Send to Back', action: 'send-to-back', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+[' });

    items.push({ type: 'separator' });

    // Edit options
    items.push({ label: 'Duplicate', action: 'duplicate', icon: 'fa-regular fa-clone', shortcut: 'Ctrl+D' });
    items.push({ label: 'Copy', action: 'copy', icon: 'fa-regular fa-copy', shortcut: 'Ctrl+C' });

    items.push({ type: 'separator' });

    // Transform options
    items.push({ label: 'Flip Horizontal', action: 'flip-horizontal', icon: 'fa-solid fa-left-right' });
    items.push({ label: 'Flip Vertical', action: 'flip-vertical', icon: 'fa-solid fa-up-down' });

    // Crop options
    const hasCrop = window.imageCrop && window.imageCrop.hasCrop(contextMenuTarget);
    items.push({ label: 'Crop', action: 'crop', icon: 'fa-solid fa-crop-simple', shortcut: 'C', disabled: isLocked });
    items.push({ label: 'Remove Crop', action: 'crop-remove', icon: 'fa-solid fa-expand', disabled: !hasCrop });

    items.push({ type: 'separator' });

    // Notes
    const hasNote = window.elementNotes && window.elementNotes.hasNote(contextMenuTarget);
    items.push({
        label: hasNote ? 'Edit Note...' : 'Add Note...',
        action: 'edit-note',
        icon: 'fa-solid fa-sticky-note'
    });

    items.push({ type: 'separator' });

    // Lock/delete
    items.push({
        label: isLocked ? 'Unlock' : 'Lock',
        action: isLocked ? 'unlock' : 'lock',
        icon: isLocked ? 'fa-solid fa-lock-open' : 'fa-solid fa-lock',
        shortcut: 'Ctrl+L'
    });
    items.push({ label: 'Delete', action: 'delete', icon: 'fa-regular fa-trash-can', shortcut: 'Del', danger: true });

    return items;
}

/**
 * Get menu items for folder elements
 * @param {number} selectedCount - Number of selected elements
 * @returns {Array} Menu items
 */
function getFolderMenuItems(selectedCount) {
    const canGroup = window.grouping && window.grouping.canGroup();
    const hasNote = window.elementNotes && window.elementNotes.hasNote(contextMenuTarget);

    return [
        { label: 'Open', action: 'folder-open', icon: 'fa-regular fa-folder-open' },
        { label: 'Rename', action: 'folder-rename', icon: 'fa-solid fa-pen', shortcut: 'F2' },
        { type: 'separator' },
        { label: 'Change Color', action: 'folder-color', icon: 'fa-solid fa-palette' },
        { type: 'separator' },
        { label: hasNote ? 'Edit Note...' : 'Add Note...', action: 'edit-note', icon: 'fa-solid fa-sticky-note' },
        { type: 'separator' },
        { label: 'Group', action: 'group', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+G', disabled: !canGroup },
        { type: 'separator' },
        { label: 'Bring to Front', action: 'bring-to-front', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+]' },
        { label: 'Send to Back', action: 'send-to-back', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+[' },
        { type: 'separator' },
        { label: 'Duplicate', action: 'duplicate', icon: 'fa-regular fa-clone', shortcut: 'Ctrl+D' },
        { type: 'separator' },
        { label: 'Delete', action: 'delete', icon: 'fa-regular fa-trash-can', shortcut: 'Del', danger: true }
    ];
}

/**
 * Get menu items for rectangle elements
 * @param {number} selectedCount - Number of selected elements
 * @returns {Array} Menu items
 */
function getRectangleMenuItems(selectedCount) {
    const canGroup = window.grouping && window.grouping.canGroup();
    const hasNote = window.elementNotes && window.elementNotes.hasNote(contextMenuTarget);

    return [
        { label: 'Edit Style', action: 'rect-style', icon: 'fa-solid fa-pen' },
        { type: 'separator' },
        { label: hasNote ? 'Edit Note...' : 'Add Note...', action: 'edit-note', icon: 'fa-solid fa-sticky-note' },
        { type: 'separator' },
        { label: 'Group', action: 'group', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+G', disabled: !canGroup },
        { type: 'separator' },
        { label: 'Bring to Front', action: 'bring-to-front', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+]' },
        { label: 'Send to Back', action: 'send-to-back', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+[' },
        { type: 'separator' },
        { label: 'Duplicate', action: 'duplicate', icon: 'fa-regular fa-clone', shortcut: 'Ctrl+D' },
        { label: 'Copy', action: 'copy', icon: 'fa-regular fa-copy', shortcut: 'Ctrl+C' },
        { type: 'separator' },
        { label: 'Delete', action: 'delete', icon: 'fa-regular fa-trash-can', shortcut: 'Del', danger: true }
    ];
}

/**
 * Get menu items for generic elements (fallback)
 * @param {number} selectedCount - Number of selected elements
 * @returns {Array} Menu items
 */
function getGenericMenuItems(selectedCount) {
    return [
        { label: 'Bring to Front', action: 'bring-to-front', icon: 'fa-solid fa-layer-group' },
        { label: 'Send to Back', action: 'send-to-back', icon: 'fa-solid fa-layer-group' },
        { type: 'separator' },
        { label: 'Duplicate', action: 'duplicate', icon: 'fa-regular fa-clone', shortcut: 'Ctrl+D' },
        { type: 'separator' },
        { label: 'Delete', action: 'delete', icon: 'fa-regular fa-trash-can', shortcut: 'Del', danger: true }
    ];
}

/**
 * Get menu items for empty canvas space
 * @returns {Array} Menu items
 */
function getCanvasMenuItems() {
    const canGroup = window.grouping && window.grouping.canGroup();
    const alignState = window.alignment ? window.alignment.getAlignmentState() : { canAlign: false, canDistribute: false };

    const items = [
        { label: 'Paste', action: 'paste', icon: 'fa-regular fa-paste', shortcut: 'Ctrl+V', disabled: !window.clipboardManager || !window.clipboardManager.hasContent() },
        { type: 'separator' },
        { label: 'Add Rectangle', action: 'add-rectangle', icon: 'fa-regular fa-square' },
        { label: 'Add Folder', action: 'add-folder', icon: 'fa-regular fa-folder' },
        { type: 'separator' },
        { label: 'Select All', action: 'select-all', icon: 'fa-solid fa-object-group', shortcut: 'Ctrl+A' },
        { label: 'Group', action: 'group', icon: 'fa-solid fa-layer-group', shortcut: 'Ctrl+G', disabled: !canGroup }
    ];

    // Add alignment submenu when multiple elements are selected
    if (alignState.canAlign) {
        items.push({
            label: 'Align',
            icon: 'fa-solid fa-align-left',
            submenu: [
                { label: 'Align Left', action: 'align-left', icon: 'fa-solid fa-align-left' },
                { label: 'Align Center', action: 'align-center-h', icon: 'fa-solid fa-align-center' },
                { label: 'Align Right', action: 'align-right', icon: 'fa-solid fa-align-right' },
                { type: 'separator' },
                { label: 'Align Top', action: 'align-top', icon: 'fa-solid fa-align-left fa-rotate-90' },
                { label: 'Align Middle', action: 'align-middle', icon: 'fa-solid fa-align-center fa-rotate-90' },
                { label: 'Align Bottom', action: 'align-bottom', icon: 'fa-solid fa-align-right fa-rotate-90' },
                { type: 'separator' },
                { label: 'Distribute Horizontally', action: 'distribute-h', icon: 'fa-solid fa-arrows-left-right', disabled: !alignState.canDistribute },
                { label: 'Distribute Vertically', action: 'distribute-v', icon: 'fa-solid fa-arrows-up-down', disabled: !alignState.canDistribute }
            ]
        });
    }

    items.push({ type: 'separator' });
    items.push({ label: 'Zoom to Fit', action: 'reset-view', icon: 'fa-solid fa-arrows-to-dot', shortcut: 'Ctrl+0' });
    items.push({ type: 'separator' });
    items.push({ label: 'Set Background Color...', action: 'set-background-color', icon: 'fa-solid fa-fill-drip' });
    items.push({ type: 'separator' });
    items.push({ label: 'Export as Image...', action: 'export-image', icon: 'fa-regular fa-image', shortcut: 'Ctrl+Shift+E' });

    return items;
}

/**
 * Show the context menu at the specified position
 * @param {number} x - X position (client coordinates)
 * @param {number} y - Y position (client coordinates)
 * @param {Array} items - Menu items to display
 */
function showContextMenu(x, y, items) {
    const itemsContainer = contextMenuElement.querySelector('.context-menu-items');
    itemsContainer.innerHTML = '';

    // Build menu items
    items.forEach(item => {
        if (item.type === 'separator') {
            const separator = document.createElement('div');
            separator.className = 'context-menu-separator';
            itemsContainer.appendChild(separator);
        } else if (item.submenu) {
            const submenuItem = createSubmenuItem(item);
            itemsContainer.appendChild(submenuItem);
        } else {
            const menuItem = createMenuItem(item);
            itemsContainer.appendChild(menuItem);
        }
    });

    // Measured at the origin, where the menu's shrink-to-fit width has the whole
    // viewport; offsetWidth/offsetHeight leave out the opening scale transform.
    contextMenuElement.style.left = '0px';
    contextMenuElement.style.top = '0px';
    contextMenuElement.classList.add('visible');

    const margin = 8;
    const width = contextMenuElement.offsetWidth;
    const height = contextMenuElement.offsetHeight;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Open away from the pointer on the side with room, then clamp into the viewport.
    let left = x + width > viewportWidth - margin ? x - width : x;
    let top = y + height > viewportHeight - margin ? y - height : y;
    left = Math.max(margin, Math.min(left, viewportWidth - width - margin));
    top = Math.max(margin, Math.min(top, viewportHeight - height - margin));

    contextMenuElement.style.left = `${left}px`;
    contextMenuElement.style.top = `${top}px`;
}

/**
 * Create a menu item element
 * @param {Object} item - Menu item configuration
 * @returns {HTMLElement} Menu item element
 */
function createMenuItem(item) {
    const menuItem = document.createElement('div');
    menuItem.className = 'context-menu-item';
    if (item.disabled) {
        menuItem.classList.add('disabled');
    }
    if (item.danger) {
        menuItem.classList.add('danger');
    }
    if (item.checked) {
        menuItem.classList.add('checked');
    }

    // Use checkmark icon if checked, otherwise use provided icon
    const iconClass = item.checked ? 'fa-solid fa-check' : item.icon;

    menuItem.innerHTML = `
        <span class="context-menu-icon"><i class="${iconClass}"></i></span>
        <span class="context-menu-label">${item.label}</span>
        ${item.shortcut ? `<span class="context-menu-shortcut">${item.shortcut}</span>` : ''}
    `;

    if (!item.disabled) {
        menuItem.addEventListener('click', (e) => {
            e.stopPropagation();
            if (item.onSelect) {
                item.onSelect();
            } else {
                executeAction(item.action);
            }
            closeContextMenu();
        });
    }

    return menuItem;
}

/**
 * Create a submenu item element
 * @param {Object} item - Submenu item configuration
 * @returns {HTMLElement} Submenu item element
 */
function createSubmenuItem(item) {
    const submenuItem = document.createElement('div');
    submenuItem.className = 'context-menu-item has-submenu';

    submenuItem.innerHTML = `
        <span class="context-menu-icon"><i class="${item.icon}"></i></span>
        <span class="context-menu-label">${item.label}</span>
        <span class="context-menu-arrow"><i class="fa-solid fa-chevron-right"></i></span>
    `;

    // Create submenu
    const submenu = document.createElement('div');
    submenu.className = 'context-submenu';

    item.submenu.forEach(subItem => {
        if (subItem.type === 'separator') {
            const separator = document.createElement('div');
            separator.className = 'context-menu-separator';
            submenu.appendChild(separator);
        } else {
            const menuItem = createMenuItem(subItem);
            submenu.appendChild(menuItem);
        }
    });

    submenuItem.appendChild(submenu);

    // Show/hide submenu on hover
    submenuItem.addEventListener('mouseenter', () => {
        submenu.classList.add('visible');
        // Position submenu
        const rect = submenuItem.getBoundingClientRect();
        const submenuRect = submenu.getBoundingClientRect();

        if (rect.right + submenuRect.width > window.innerWidth) {
            submenu.style.left = 'auto';
            submenu.style.right = '100%';
        }
    });

    submenuItem.addEventListener('mouseleave', () => {
        submenu.classList.remove('visible');
    });

    return submenuItem;
}

/**
 * Action handler map for context menu actions.
 * Each handler is a function that executes the corresponding action.
 * Handlers can access contextMenuTarget and contextMenuTargetData globals.
 */
const ACTION_HANDLERS = {
    // Element actions
    'delete': () => {
        window.canvasCore.deleteSelectedElement();
    },

    'lock': () => {
        if (window.layersPanel) {
            window.layersPanel.toggleLockSelected();
        }
    },

    'unlock': () => {
        if (window.layersPanel) {
            window.layersPanel.toggleLockSelected();
        }
    },

    'duplicate': () => {
        if (window.clipboardManager) {
            window.clipboardManager.duplicateSelected();
        }
    },

    'copy': () => {
        if (window.clipboardManager) {
            window.clipboardManager.copy();
        }
    },

    'paste': () => {
        if (window.clipboardManager) {
            window.clipboardManager.paste();
        }
    },

    'cut': () => {
        if (window.clipboardManager) {
            window.clipboardManager.cut();
        }
    },

    // Layer actions
    'bring-to-front': () => {
        if (window.zOrder) {
            const selectedElements = window.selectionAPI.getSelectedElements();
            window.zOrder.bringToFront(selectedElements.length > 0 ? selectedElements : [contextMenuTarget]);
        }
    },

    'bring-front': () => {
        // Alias used in group menu
        ACTION_HANDLERS['bring-to-front']();
    },

    'send-to-back': () => {
        if (window.zOrder) {
            const selectedElements = window.selectionAPI.getSelectedElements();
            window.zOrder.sendToBack(selectedElements.length > 0 ? selectedElements : [contextMenuTarget]);
        }
    },

    'send-back': () => {
        // Alias used in group menu
        ACTION_HANDLERS['send-to-back']();
    },

    // Transform actions
    'flip-horizontal': () => {
        if (window.transform) {
            window.transform.flipSelectedHorizontal();
        }
    },

    'flip-vertical': () => {
        if (window.transform) {
            window.transform.flipSelectedVertical();
        }
    },

    // Crop actions
    'crop': () => {
        if (contextMenuTarget && window.cropEditor) {
            window.cropEditor.enter(contextMenuTarget);
        }
    },

    'crop-remove': () => {
        if (window.imageCrop) {
            const selectedElements = window.selectionAPI.getSelectedElements();
            window.imageCrop.removeCropFromElements(selectedElements.length > 0 ? selectedElements : [contextMenuTarget]);
        }
    },

    // Filter actions
    'filter-adjust': () => {
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.showFilterPanel(contextMenuTarget);
        }
    },

    'filter-grayscale': () => {
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.toggleFilter(contextMenuTarget, 'grayscale');
        }
    },

    'filter-sepia': () => {
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.toggleFilter(contextMenuTarget, 'sepia');
        }
    },

    'filter-invert': () => {
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.toggleFilter(contextMenuTarget, 'invert');
        }
    },

    'filter-reset': () => {
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.resetFilters(contextMenuTarget);
        }
    },

    // Folder actions
    'folder-open': () => {
        if (contextMenuTargetData && contextMenuTargetData.targetCanvasId) {
            window.switchToCanvas(contextMenuTargetData.targetCanvasId);
        }
    },

    'folder-rename': async () => {
        if (contextMenuTarget && contextMenuTargetData) {
            // The menu clears its target as it closes, before the dialog answers.
            const folderElement = contextMenuTarget;
            const folderData = contextMenuTargetData;
            const currentName = folderData.name || 'Folder';
            const newName = await window.appDialog.prompt({
                title: 'Rename folder',
                label: 'Name',
                value: currentName,
                confirmLabel: 'Rename'
            });
            if (newName && newName !== currentName) {
                renameFolderElement(folderElement, folderData, newName);
            }
        }
    },

    'folder-color': () => {
        if (contextMenuTarget && contextMenuTargetData) {
            showFolderColorPicker(contextMenuTarget, contextMenuTargetData);
        }
    },

    // Rectangle actions
    'rect-style': () => {
        if (contextMenuTarget && contextMenuTargetData) {
            showRectangleStyleEditor(contextMenuTarget, contextMenuTargetData);
        }
    },

    // Canvas actions
    'add-rectangle': () => {
        if (window.toolManager) {
            window.toolManager.selectTool('rectangle');
        }
    },

    'add-folder': () => {
        window.canvasCore.showNewFolderDialog();
    },

    'select-all': () => {
        if (window.keyboardShortcuts) {
            window.keyboardShortcuts.selectAll();
        } else {
            selectAllElements();
        }
    },

    'reset-view': () => {
        if (window.zoomControls) {
            window.zoomControls.zoomToFitAll();
        } else {
            resetCanvasView();
        }
    },

    'export-image': () => {
        if (window.showExportDialog) {
            window.showExportDialog();
        }
    },

    'set-background-color': () => {
        if (window.canvasCore && window.canvasCore.showBackgroundColorPicker) {
            window.canvasCore.showBackgroundColorPicker();
        }
    },

    // Notes
    'edit-note': () => {
        if (contextMenuTarget && window.elementNotes) {
            window.elementNotes.openEditor(contextMenuTarget);
        }
    },

    // Grouping actions
    'group': () => {
        if (window.grouping && window.grouping.canGroup()) {
            window.grouping.groupSelectedElements();
        }
    },

    'ungroup': () => {
        if (window.grouping) {
            window.grouping.ungroupElement(contextMenuTarget);
        }
    },

    // Alignment actions
    'align-left': () => {
        if (window.alignment) window.alignment.alignLeft();
    },

    'align-center-h': () => {
        if (window.alignment) window.alignment.alignCenterH();
    },

    'align-right': () => {
        if (window.alignment) window.alignment.alignRight();
    },

    'align-top': () => {
        if (window.alignment) window.alignment.alignTop();
    },

    'align-middle': () => {
        if (window.alignment) window.alignment.alignMiddle();
    },

    'align-bottom': () => {
        if (window.alignment) window.alignment.alignBottom();
    },

    'distribute-h': () => {
        if (window.alignment) window.alignment.distributeHorizontally();
    },

    'distribute-v': () => {
        if (window.alignment) window.alignment.distributeVertically();
    }
};

/**
 * Execute a context menu action
 * @param {string} action - Action identifier
 */
function executeAction(action) {
    // Check for direct handler match
    if (ACTION_HANDLERS[action]) {
        ACTION_HANDLERS[action]();
        return;
    }

    // Handle dynamic filter preset actions (filter-preset-bw, filter-preset-vintage, etc.)
    if (action.startsWith('filter-preset-')) {
        const presetId = action.replace('filter-preset-', '');
        if (contextMenuTarget && window.imageFilters) {
            window.imageFilters.applyPreset(contextMenuTarget, presetId);
        }
        return;
    }

    console.log(`Unknown action: ${action}`);
}

/**
 * Select all elements on the canvas
 */
function selectAllElements() {
    const canvas = window.canvasCore.getCanvas();
    const currentCanvas = window.canvasCore.getCurrentCanvas();

    if (!canvas || !currentCanvas) return;

    const allElements = canvas.children().filter(child => {
        return child.node && child.node.classList.contains('canvas-element');
    });

    if (allElements.length > 0) {
        window.selectionAPI.selectElements(allElements, canvas);
    }
}

/**
 * Reset canvas view to initial state
 */
function resetCanvasView() {
    const canvas = window.canvasCore.getCanvas();
    if (canvas && window.CONFIG) {
        const vb = window.CONFIG.canvas.initialViewBox;
        canvas.viewbox(vb.x, vb.y, vb.width, vb.height);
    }
}

/**
 * Store changed element data on the element and in the current canvas, then autosave.
 * data('elementData') returns a parsed copy, so changes to it reach the canvas only here.
 * @param {object} element - SVG.js element
 * @param {object} elementData - The changed element data
 */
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
 * Rename a folder element on the canvas
 * @param {object} folderElement - SVG.js group element
 * @param {object} elementData - Element data with name and targetCanvasId
 * @param {string} newName - New name for the folder
 */
async function renameFolderElement(folderElement, elementData, newName) {
    try {
        // Record state for undo
        if (window.undoRedoManager) {
            window.undoRedoManager.recordState();
        }

        elementData.name = newName;
        writeElementData(folderElement, elementData);

        // Update the visual text label in the folder group
        const textElement = folderElement.select('text').first();
        if (textElement) {
            textElement.text(newName);
        }

        // Update tree and canvas data if folder has a target canvas
        if (elementData.targetCanvasId && window.renameCanvas) {
            await window.renameCanvas(elementData.targetCanvasId, newName);
        }
    } catch (error) {
        console.error('Error renaming folder:', error);
        alert('Failed to rename folder');
    }
}

// Folder color presets (fill, stroke)
const FOLDER_COLOR_PRESETS = [
    { name: 'Orange', fill: '#FFF3E0', stroke: '#FF9800' },
    { name: 'Blue', fill: '#E3F2FD', stroke: '#2196F3' },
    { name: 'Green', fill: '#E8F5E9', stroke: '#4CAF50' },
    { name: 'Purple', fill: '#F3E5F5', stroke: '#9C27B0' },
    { name: 'Red', fill: '#FFEBEE', stroke: '#F44336' },
    { name: 'Yellow', fill: '#FFFDE7', stroke: '#FFC107' },
    { name: 'Teal', fill: '#E0F2F1', stroke: '#009688' },
    { name: 'Gray', fill: '#F5F5F5', stroke: '#9E9E9E' }
];

/**
 * Show folder color picker dialog
 * @param {object} folderElement - SVG.js group element
 * @param {object} elementData - Element data
 */
function showFolderColorPicker(folderElement, elementData) {
    const currentFill = elementData.fill || '#FFF3E0';
    const currentStroke = elementData.stroke || '#FF9800';

    // Build preset buttons
    const presetButtons = FOLDER_COLOR_PRESETS.map(preset => {
        const isSelected = preset.fill === currentFill && preset.stroke === currentStroke;
        return `
            <button class="folder-color-preset ${isSelected ? 'selected' : ''}"
                    data-fill="${preset.fill}"
                    data-stroke="${preset.stroke}"
                    title="${preset.name}">
                <span class="folder-color-swatch" style="background: ${preset.fill}; border-color: ${preset.stroke};"></span>
                <span>${preset.name}</span>
            </button>
        `;
    }).join('');

    const dialog = document.createElement('div');
    dialog.className = 'folder-color-picker-dialog';
    dialog.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content folder-color-modal">
            <div class="modal-header">
                <h3>Folder Color</h3>
                <button class="modal-close">&times;</button>
            </div>
            <div class="modal-body folder-color-body">
                <div class="folder-color-presets">
                    ${presetButtons}
                </div>
            </div>
            <div class="modal-footer">
                <button class="modal-button modal-cancel">Cancel</button>
                <button class="modal-button modal-ok">Apply</button>
            </div>
        </div>
    `;

    document.body.appendChild(dialog);

    let selectedFill = currentFill;
    let selectedStroke = currentStroke;

    // Handle preset clicks
    dialog.querySelectorAll('.folder-color-preset').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedFill = btn.dataset.fill;
            selectedStroke = btn.dataset.stroke;
            dialog.querySelectorAll('.folder-color-preset').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
        });
    });

    const closeDialog = () => {
        dialog.remove();
        document.removeEventListener('keydown', handleKeydown);
    };

    dialog.querySelector('.modal-close').addEventListener('click', closeDialog);
    dialog.querySelector('.modal-cancel').addEventListener('click', closeDialog);
    dialog.querySelector('.modal-overlay').addEventListener('click', closeDialog);

    dialog.querySelector('.modal-ok').addEventListener('click', () => {
        applyFolderColor(folderElement, elementData, selectedFill, selectedStroke);
        closeDialog();
    });

    const handleKeydown = (e) => {
        if (e.key === 'Escape') {
            closeDialog();
        }
    };
    document.addEventListener('keydown', handleKeydown);
}

/**
 * Apply color to folder element
 */
function applyFolderColor(folderElement, elementData, fill, stroke) {
    // Record state for undo
    if (window.undoRedoManager) {
        window.undoRedoManager.recordState();
    }

    // Update element data
    elementData.fill = fill;
    elementData.stroke = stroke;
    folderElement.data('elementData', elementData);

    // Update visual - find the rect inside the group
    const rect = folderElement.find('rect').first();
    if (rect) {
        rect.fill(fill);
        rect.stroke(stroke);
    }

    // Save current canvas
    window.canvasCore.saveCurrentCanvas();
}

/**
 * Show rectangle style editor dialog
 * @param {object} rectElement - SVG.js rect element
 * @param {object} elementData - Element data
 */
function showRectangleStyleEditor(rectElement, elementData) {
    const currentFill = elementData.fill || 'none';
    const currentStroke = elementData.stroke || '#000000';
    const currentStrokeWidth = elementData.strokeWidth || 2;
    const currentOpacity = elementData.opacity !== undefined ? elementData.opacity : 1;
    const currentCornerRadius = elementData.cornerRadius || 0;

    const dialog = document.createElement('div');
    dialog.className = 'rect-style-editor-dialog';
    dialog.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content rect-style-modal">
            <div class="modal-header">
                <h3>Rectangle Style</h3>
                <button class="modal-close">&times;</button>
            </div>
            <div class="modal-body rect-style-body">
                <div class="style-row">
                    <label>Fill Color</label>
                    <div class="color-input-wrapper">
                        <input type="color" id="rect-fill-color" value="${currentFill === 'none' ? '#ffffff' : currentFill}">
                        <label class="no-fill-option">
                            <input type="checkbox" id="rect-no-fill" ${currentFill === 'none' ? 'checked' : ''}>
                            No fill
                        </label>
                    </div>
                </div>
                <div class="style-row">
                    <label>Stroke Color</label>
                    <input type="color" id="rect-stroke-color" value="${currentStroke}">
                </div>
                <div class="style-row">
                    <label>Stroke Width</label>
                    <div class="range-wrapper">
                        <input type="range" id="rect-stroke-width" min="0" max="20" step="1" value="${currentStrokeWidth}">
                        <span class="range-value">${currentStrokeWidth}px</span>
                    </div>
                </div>
                <div class="style-row">
                    <label>Opacity</label>
                    <div class="range-wrapper">
                        <input type="range" id="rect-opacity" min="0" max="1" step="0.1" value="${currentOpacity}">
                        <span class="range-value">${Math.round(currentOpacity * 100)}%</span>
                    </div>
                </div>
                <div class="style-row">
                    <label>Corner Radius</label>
                    <div class="range-wrapper">
                        <input type="range" id="rect-corner-radius" min="0" max="50" step="1" value="${currentCornerRadius}">
                        <span class="range-value">${currentCornerRadius}px</span>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="modal-button modal-cancel">Cancel</button>
                <button class="modal-button modal-ok">Apply</button>
            </div>
        </div>
    `;

    document.body.appendChild(dialog);

    // Get input elements
    const fillColorInput = dialog.querySelector('#rect-fill-color');
    const noFillCheckbox = dialog.querySelector('#rect-no-fill');
    const strokeColorInput = dialog.querySelector('#rect-stroke-color');
    const strokeWidthInput = dialog.querySelector('#rect-stroke-width');
    const opacityInput = dialog.querySelector('#rect-opacity');
    const cornerRadiusInput = dialog.querySelector('#rect-corner-radius');

    // Update range display values
    strokeWidthInput.addEventListener('input', (e) => {
        e.target.nextElementSibling.textContent = `${e.target.value}px`;
    });
    opacityInput.addEventListener('input', (e) => {
        e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`;
    });
    cornerRadiusInput.addEventListener('input', (e) => {
        e.target.nextElementSibling.textContent = `${e.target.value}px`;
    });

    // Disable fill color when "no fill" is checked
    noFillCheckbox.addEventListener('change', () => {
        fillColorInput.disabled = noFillCheckbox.checked;
    });
    fillColorInput.disabled = noFillCheckbox.checked;

    const closeDialog = () => {
        dialog.remove();
        document.removeEventListener('keydown', handleKeydown);
    };

    dialog.querySelector('.modal-close').addEventListener('click', closeDialog);
    dialog.querySelector('.modal-cancel').addEventListener('click', closeDialog);
    dialog.querySelector('.modal-overlay').addEventListener('click', closeDialog);

    dialog.querySelector('.modal-ok').addEventListener('click', () => {
        const styles = {
            fill: noFillCheckbox.checked ? 'none' : fillColorInput.value,
            stroke: strokeColorInput.value,
            strokeWidth: parseInt(strokeWidthInput.value, 10),
            opacity: parseFloat(opacityInput.value),
            cornerRadius: parseInt(cornerRadiusInput.value, 10)
        };
        applyRectangleStyle(rectElement, elementData, styles);
        closeDialog();
    });

    const handleKeydown = (e) => {
        if (e.key === 'Escape') {
            closeDialog();
        }
    };
    document.addEventListener('keydown', handleKeydown);
}

/**
 * Apply styles to rectangle element
 */
function applyRectangleStyle(rectElement, elementData, styles) {
    // Record state for undo
    if (window.undoRedoManager) {
        window.undoRedoManager.recordState();
    }

    // Update element data
    elementData.fill = styles.fill;
    elementData.stroke = styles.stroke;
    elementData.strokeWidth = styles.strokeWidth;
    elementData.opacity = styles.opacity;
    elementData.cornerRadius = styles.cornerRadius;
    rectElement.data('elementData', elementData);

    // Update visual
    rectElement.fill(styles.fill);
    rectElement.stroke({ color: styles.stroke, width: styles.strokeWidth });
    rectElement.opacity(styles.opacity);
    rectElement.radius(styles.cornerRadius);

    // Save current canvas
    window.canvasCore.saveCurrentCanvas();
}

/**
 * Close the context menu
 */
function closeContextMenu() {
    if (contextMenuElement) {
        contextMenuElement.classList.remove('visible');
    }
    contextMenuTarget = null;
    contextMenuTargetData = null;
}

/**
 * Handle click outside context menu
 * @param {MouseEvent} event
 */
function handleClickOutside(event) {
    if (contextMenuElement && !contextMenuElement.contains(event.target)) {
        closeContextMenu();
    }
}

/**
 * Handle keyboard events for context menu
 * @param {KeyboardEvent} event
 */
function handleKeyDown(event) {
    if (event.key === 'Escape') {
        closeContextMenu();
    }
}

/**
 * Get the current context menu target element
 * @returns {Object|null} SVG.js element or null
 */
function getContextMenuTarget() {
    return contextMenuTarget;
}

/**
 * Get the current context menu target data
 * @returns {Object|null} Element data or null
 */
function getContextMenuTargetData() {
    return contextMenuTargetData;
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeContextMenu);
} else {
    initializeContextMenu();
}

// Export for use by other modules
window.contextMenu = {
    show: showContextMenu,
    close: closeContextMenu,
    getTarget: getContextMenuTarget,
    getTargetData: getContextMenuTargetData,
    executeAction
};
