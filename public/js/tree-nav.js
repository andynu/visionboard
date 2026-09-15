let treeData = null;
let currentCanvasId = 'main';
let expandedNodes = new Set(['main']); // Track expanded nodes
let navigation = Promise.resolve(); // The latest canvas switch, settled once the tree re-renders

function initializeTreeNav() {
    setupSidebarToggle();
    setupTreeEventListeners();
    setupBrowserHistory();
    loadTreeData();
}

function setupSidebarToggle() {
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const sidebar = document.getElementById('sidebar');
    const sidebarClose = document.getElementById('sidebar-close');
    
    sidebarToggle.addEventListener('click', () => {
        sidebar.classList.toggle('open');
    });
    
    sidebarClose.addEventListener('click', () => {
        sidebar.classList.remove('open');
    });
    
    // Close sidebar when clicking outside
    document.addEventListener('click', (event) => {
        if (!sidebar.contains(event.target) && 
            !sidebarToggle.contains(event.target) && 
            sidebar.classList.contains('open')) {
            sidebar.classList.remove('open');
        }
    });
}

function setupTreeEventListeners() {
    // New canvas (File menu). The menu has given focus back to its button by the time
    // this runs, so the dialog returns focus there rather than to the hidden item.
    document.getElementById('new-canvas-btn').addEventListener('click', () => {
        showNewCanvasDialog(null);
    });

    // New canvas button (sidebar)
    const sidebarNewBtn = document.getElementById('sidebar-new-canvas-btn');
    if (sidebarNewBtn) {
        sidebarNewBtn.addEventListener('click', (event) => {
            showNewCanvasDialog(null, event.currentTarget);
        });
    }

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'F2' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
        if (currentCanvasId === 'main') return;
        event.preventDefault();
        renameCanvasRow(currentCanvasId);
    });
}

function setupBrowserHistory() {
    // Listen for browser back/forward buttons
    window.addEventListener('popstate', (event) => {
        if (event.state && event.state.canvasId) {
            // Navigate to the canvas without pushing new history
            switchToCanvasInternal(event.state.canvasId, false);
        } else {
            // Default to main canvas if no state
            switchToCanvasInternal('main', false);
        }
    });
    
    // Set initial history state on page load
    const urlParams = new URLSearchParams(window.location.search);
    const initialCanvasId = urlParams.get('canvas') || 'main';
    
    // Replace current state to ensure we have a proper history entry
    history.replaceState(
        { canvasId: initialCanvasId }, 
        '', 
        `${window.location.pathname}?canvas=${initialCanvasId}`
    );
    
    currentCanvasId = initialCanvasId;
}

async function loadTreeData() {
    try {
        treeData = await window.treeAPI.get();
        if (treeData) {
            
            // Load the initial canvas (from URL or default to main)
            const urlParams = new URLSearchParams(window.location.search);
            const targetCanvasId = urlParams.get('canvas') || currentCanvasId || 'main';
            
            // Verify the canvas exists in the tree, fallback to main if not
            if (treeData.canvases[targetCanvasId]) {
                currentCanvasId = targetCanvasId;
            } else {
                currentCanvasId = 'main';
                // Update URL to reflect the fallback
                const url = `${window.location.pathname}?canvas=main`;
                history.replaceState({ canvasId: 'main' }, '', url);
            }
            
            // Load the canvas and update UI
            await window.canvasCore.loadCanvas(currentCanvasId);
            expandAncestors(currentCanvasId);
            renderTree();
            updateBreadcrumb();
        } else {
            console.error('Failed to load tree data');
        }
    } catch (error) {
        console.error('Error loading tree data:', error);
    }
}

function renderTree() {
    const treeContainer = document.getElementById('canvas-tree');
    treeContainer.innerHTML = '';
    
    if (!treeData) return;
    
    // Render root canvases
    treeData.rootCanvases.forEach(canvasId => {
        const node = renderTreeNode(canvasId, 0);
        treeContainer.appendChild(node);
    });
}

function renderTreeNode(canvasId, level) {
    const canvasInfo = treeData.canvases[canvasId];
    if (!canvasInfo) return null;
    
    const nodeDiv = document.createElement('div');
    nodeDiv.className = 'tree-node';
    nodeDiv.dataset.canvasId = canvasId;
    
    const itemDiv = document.createElement('div');
    itemDiv.className = `tree-item ${currentCanvasId === canvasId ? 'active' : ''}`;
    
    // Expand/collapse button
    const expandButton = document.createElement('button');
    expandButton.className = 'tree-expand';
    if (canvasInfo.children.length > 0) {
        expandButton.className += expandedNodes.has(canvasId) ? ' expanded' : ' collapsed';
        expandButton.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleNode(canvasId);
        });
    } else {
        expandButton.className += ' no-children';
    }
    
    // Every child canvas is a folder card on its parent's board, so it is a
    // folder here too; the chevron shows whether it has children.
    const icon = document.createElement('i');
    icon.className = `tree-icon fas ${canvasIconClass(canvasId)}`;
    
    // Label
    const label = document.createElement('span');
    label.className = 'tree-label';
    label.textContent = canvasInfo.name;

    if (canvasId !== 'main') {
        label.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            renameCanvasRow(canvasId);
        });
        label.title = 'Double-click to rename';
    }

    // Actions
    const actions = document.createElement('div');
    actions.className = 'tree-actions';
    
    const addButton = document.createElement('button');
    addButton.className = 'tree-action';
    addButton.innerHTML = '<i class="fas fa-plus"></i>';
    addButton.title = 'Add child canvas';
    addButton.addEventListener('click', (e) => {
        e.stopPropagation();
        showNewCanvasDialog(canvasId, e.currentTarget);
    });
    
    actions.appendChild(addButton);
    
    // Assemble item
    itemDiv.appendChild(expandButton);
    itemDiv.appendChild(icon);
    itemDiv.appendChild(label);
    itemDiv.appendChild(actions);
    
    // The first click of a double-click navigates, so a click on the row that is
    // already current must not reload it (which would also clear undo history).
    itemDiv.addEventListener('click', () => {
        if (canvasId !== currentCanvasId) {
            switchToCanvas(canvasId);
        }
    });

    itemDiv.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.tree-rename-input')) return;
        e.preventDefault();
        e.stopPropagation();
        showRowMenu(canvasId, e.clientX, e.clientY);
    });
    
    nodeDiv.appendChild(itemDiv);
    
    // Add children
    if (canvasInfo.children.length > 0) {
        const childrenDiv = document.createElement('div');
        childrenDiv.className = `tree-children ${expandedNodes.has(canvasId) ? '' : 'collapsed'}`;
        
        canvasInfo.children.forEach(childId => {
            const childNode = renderTreeNode(childId, level + 1);
            if (childNode) {
                childrenDiv.appendChild(childNode);
            }
        });
        
        nodeDiv.appendChild(childrenDiv);
    }
    
    return nodeDiv;
}

function showRowMenu(canvasId, x, y) {
    if (!window.contextMenu) return;

    const items = [];
    if (canvasId !== 'main') {
        items.push({
            label: 'Rename',
            icon: 'fa-solid fa-pen',
            // F2 renames only the current canvas.
            shortcut: canvasId === currentCanvasId ? 'F2' : null,
            onSelect: () => renameCanvasRow(canvasId)
        });
    }
    items.push({
        label: 'New child canvas',
        icon: 'fa-solid fa-plus',
        onSelect: () => showNewCanvasDialog(canvasId)
    });
    if (canvasId !== 'main') {
        items.push({ type: 'separator' });
        items.push({
            label: 'Delete',
            icon: 'fa-regular fa-trash-can',
            danger: true,
            onSelect: () => deleteCanvas(canvasId)
        });
    }

    // Closing first drops any canvas element the menu last targeted.
    window.contextMenu.close();
    window.contextMenu.show(x, y, items);
}

function toggleNode(canvasId) {
    if (expandedNodes.has(canvasId)) {
        expandedNodes.delete(canvasId);
    } else {
        expandedNodes.add(canvasId);
    }
    renderTree();
}

// Expanded on switch rather than in renderTree, so a chevron can still collapse
// an ancestor of the current canvas.
function expandAncestors(canvasId) {
    if (!treeData) return;
    getCanvasPath(canvasId).slice(0, -1).forEach(id => expandedNodes.add(id));
}

async function switchToCanvas(canvasId) {
    return switchToCanvasInternal(canvasId, true);
}

function switchToCanvasInternal(canvasId, pushHistory = true) {
    navigation = showCanvas(canvasId, pushHistory);
    return navigation;
}

// Waits out an in-flight switch first, since its re-render would replace the input.
async function renameCanvasRow(canvasId) {
    let pending;
    do {
        pending = navigation;
        await pending;
    } while (pending !== navigation);

    const canvasInfo = treeData && treeData.canvases[canvasId];
    if (!canvasInfo || canvasId === 'main') return;

    // F2 can target a row hidden by the closed sidebar or a collapsed ancestor.
    if (getCanvasPath(canvasId).slice(0, -1).some(id => !expandedNodes.has(id))) {
        expandAncestors(canvasId);
        renderTree();
    }
    document.getElementById('sidebar').classList.add('open');

    const label = document.querySelector(
        `#canvas-tree .tree-node[data-canvas-id="${CSS.escape(canvasId)}"] > .tree-item > .tree-label`
    );
    if (label) {
        startRename(label, canvasId, canvasInfo.name);
    }
}

async function showCanvas(canvasId, pushHistory) {
    try {
        currentCanvasId = canvasId;
        await window.canvasCore.loadCanvas(canvasId);

        // Clear undo/redo history when switching canvases
        if (window.undoRedoManager) {
            window.undoRedoManager.clearHistory();
        }

        expandAncestors(canvasId);
        renderTree(); // Re-render to update active state
        updateBreadcrumb();
        
        // Update browser history and URL
        if (pushHistory) {
            const url = `${window.location.pathname}?canvas=${canvasId}`;
            history.pushState(
                { canvasId: canvasId }, 
                '', 
                url
            );
        }
        
        // Close sidebar on mobile
        if (window.innerWidth < 768) {
            document.getElementById('sidebar').classList.remove('open');
        }
    } catch (error) {
        console.error('Error switching canvas:', error);
    }
}

function updateBreadcrumb() {
    const breadcrumb = document.getElementById('breadcrumb');
    breadcrumb.innerHTML = '';
    
    if (!treeData || !treeData.canvases[currentCanvasId]) {
        // Show default breadcrumb when no tree data
        const defaultItem = document.createElement('span');
        defaultItem.className = 'breadcrumb-item active';
        defaultItem.textContent = 'Main Canvas';
        breadcrumb.appendChild(defaultItem);
        return;
    }
    
    const path = getCanvasPath(currentCanvasId);
    
    path.forEach((canvasId, index) => {
        const canvasInfo = treeData.canvases[canvasId];
        if (!canvasInfo) return;
        
        // Add separator
        if (index > 0) {
            const separator = document.createElement('span');
            separator.className = 'breadcrumb-separator';
            breadcrumb.appendChild(separator);
        }
        
        // Create breadcrumb item
        const item = document.createElement('span');
        const isActive = index === path.length - 1;
        item.className = `breadcrumb-item ${isActive ? 'active' : ''}`;
        
        const icon = document.createElement('i');
        icon.style.marginRight = '0.25rem';
        icon.className = `fas ${canvasIconClass(canvasId)}`;
        
        const label = document.createElement('span');
        label.textContent = canvasInfo.name;
        
        item.appendChild(icon);
        item.appendChild(label);
        
        // Add click handler for non-active items
        if (!isActive) {
            item.addEventListener('click', () => {
                switchToCanvas(canvasId);
            });
            item.title = `Navigate to ${canvasInfo.name}`;
        } else {
            item.title = `Current canvas: ${canvasInfo.name}`;
        }
        
        breadcrumb.appendChild(item);
    });
    
    // Add quick actions for current canvas if it has children
    const currentCanvasInfo = treeData.canvases[currentCanvasId];
    if (currentCanvasInfo && currentCanvasInfo.children.length > 0) {
        const separator = document.createElement('span');
        separator.className = 'breadcrumb-separator';
        breadcrumb.appendChild(separator);
        
        const childrenIndicator = document.createElement('span');
        childrenIndicator.className = 'breadcrumb-item';
        childrenIndicator.style.opacity = '0.6';
        childrenIndicator.style.fontSize = '0.8em';
        childrenIndicator.textContent = `${currentCanvasInfo.children.length} child${currentCanvasInfo.children.length !== 1 ? 'ren' : ''}`;
        childrenIndicator.title = 'This canvas has child canvases';
        breadcrumb.appendChild(childrenIndicator);
    }
}

function canvasIconClass(canvasId) {
    return canvasId === 'main' ? 'fa-home' : 'fa-folder';
}

function getCanvasPath(canvasId) {
    const path = [];
    let current = canvasId;
    
    while (current && treeData.canvases[current]) {
        path.unshift(current);
        current = treeData.canvases[current].parent;
    }
    
    return path;
}

async function showNewCanvasDialog(parentId = null, opener = null) {
    const name = await window.appDialog.prompt({
        title: 'New canvas',
        label: 'Name',
        value: 'New Canvas',
        confirmLabel: 'Create',
        returnFocusTo: opener
    });
    if (name) {
        createNewCanvas(name, parentId);
    }
}

async function createNewCanvas(name, parentId = null) {
    try {
        // Create canvas and add to tree
        const canvas = await window.canvasAPI.create(name, parentId);
        await window.treeAPI.addCanvas(canvas.id, parentId, name);
        
        // Reload tree and switch to new canvas
        await loadTreeData();
        switchToCanvas(canvas.id);
        
    } catch (error) {
        console.error('Error creating canvas:', error);
        alert('Failed to create canvas');
    }
}

async function deleteCanvas(canvasId) {
    if (canvasId === 'main') {
        alert('Cannot delete main canvas');
        return;
    }
    
    const canvasInfo = treeData.canvases[canvasId];
    const consequences = ['This deletes the canvas and everything on it.'];
    if (canvasInfo && canvasInfo.children.length > 0) {
        consequences.push('Its child canvases move up a level.');
    }
    consequences.push('You can\'t undo this.');

    const confirmed = await window.appDialog.confirm({
        title: canvasInfo ? `Delete "${canvasInfo.name}"?` : 'Delete canvas?',
        message: consequences.join(' '),
        confirmLabel: 'Delete',
        danger: true
    });
    if (!confirmed) {
        return;
    }
    
    try {
        // Remove from tree first
        await window.treeAPI.removeCanvas(canvasId);

        // Delete canvas file
        await window.canvasAPI.delete(canvasId);
        
        // Reload tree and switch to main if we deleted current canvas
        await loadTreeData();
        if (currentCanvasId === canvasId) {
            switchToCanvas('main');
        }
        
    } catch (error) {
        console.error('Error deleting canvas:', error);
        alert('Failed to delete canvas');
    }
}

function startRename(labelElement, canvasId, currentName) {
    // Create input element
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tree-rename-input';
    input.value = currentName;

    // Replace label with input
    const parent = labelElement.parentNode;
    parent.replaceChild(input, labelElement);

    // Focus and select text
    input.focus();
    input.select();

    let saved = false;

    const saveRename = async () => {
        if (saved) return;
        saved = true;

        const newName = input.value.trim();
        if (newName && newName !== currentName) {
            await renameCanvas(canvasId, newName);
        } else {
            // Restore original label if no change or empty
            parent.replaceChild(labelElement, input);
        }
    };

    // Save on blur
    input.addEventListener('blur', saveRename);

    // Save on Enter, cancel on Escape
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            input.blur();
        } else if (e.key === 'Escape') {
            saved = true;
            parent.replaceChild(labelElement, input);
        }
    });

    // Prevent click from bubbling to tree item
    input.addEventListener('click', (e) => e.stopPropagation());
}

async function renameCanvas(canvasId, newName) {
    try {
        // Update tree data
        if (treeData.canvases[canvasId]) {
            treeData.canvases[canvasId].name = newName;
            await window.treeAPI.update(treeData);
        }

        // Update canvas data
        const canvas = await window.canvasAPI.get(canvasId);
        if (canvas) {
            canvas.name = newName;
            await window.canvasAPI.update(canvasId, canvas);
        }

        // Re-render tree and breadcrumb
        renderTree();
        updateBreadcrumb();

    } catch (error) {
        console.error('Error renaming canvas:', error);
        alert('Failed to rename canvas');
        renderTree(); // Restore original state
    }
}

// Export functions for use by other modules
window.switchToCanvas = switchToCanvas;
window.getCurrentCanvasId = () => currentCanvasId;
window.loadTreeData = loadTreeData;
window.renameCanvas = renameCanvas;