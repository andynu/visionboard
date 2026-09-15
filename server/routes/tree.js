const express = require('express');
const path = require('path');
const router = express.Router();
const { validateCanvasId, validateTreeCanvasBody, validateTreeBody } = require('../middleware/validation');
const { notFound } = require('../middleware/error-handler');
const { createTreeStore } = require('../tree-store');

const STORAGE_DIR = path.join(__dirname, '../storage');
const CANVASES_DIR = path.join(STORAGE_DIR, 'canvases');
const TREE_FILE = path.join(STORAGE_DIR, 'tree.json');

const treeStore = createTreeStore(TREE_FILE);

function sendTreeError(res, error, message) {
    if (error.statusCode === 404) {
        return res.status(404).json({ error: error.message });
    }
    console.error(`${message}:`, error);
    res.status(500).json({ error: message });
}

// Get full canvas tree
router.get('/tree', async (req, res) => {
    try {
        res.json(await treeStore.read());
    } catch (error) {
        sendTreeError(res, error, 'Failed to load tree structure');
    }
});

// Update tree structure
router.put('/tree', validateTreeBody, async (req, res) => {
    try {
        res.json(await treeStore.replace(req.body));
    } catch (error) {
        sendTreeError(res, error, 'Failed to update tree structure');
    }
});

// Add canvas to tree
router.post('/tree/canvas', validateTreeCanvasBody, async (req, res) => {
    const { canvasId, parentId, name } = req.body;

    try {
        res.json(await treeStore.update((treeData) => {
            // Add canvas to tree structure
            treeData.canvases[canvasId] = {
                name: name || 'New Canvas',
                children: [],
                parent: parentId || null
            };

            // Add to parent's children or root canvases
            if (parentId && treeData.canvases[parentId]) {
                if (!treeData.canvases[parentId].children.includes(canvasId)) {
                    treeData.canvases[parentId].children.push(canvasId);
                }
            } else {
                if (!treeData.rootCanvases.includes(canvasId)) {
                    treeData.rootCanvases.push(canvasId);
                }
            }
        }));
    } catch (error) {
        sendTreeError(res, error, 'Failed to add canvas to tree');
    }
});

// Remove canvas from tree
router.delete('/tree/canvas/:id', validateCanvasId, async (req, res) => {
    const canvasId = req.params.id;

    try {
        res.json(await treeStore.update((treeData) => {
            if (!treeData.canvases[canvasId]) {
                throw notFound('Canvas not found in tree');
            }

            const canvas = treeData.canvases[canvasId];

            // Remove from parent's children or root canvases
            if (canvas.parent && treeData.canvases[canvas.parent]) {
                treeData.canvases[canvas.parent].children =
                    treeData.canvases[canvas.parent].children.filter(id => id !== canvasId);
            } else {
                treeData.rootCanvases = treeData.rootCanvases.filter(id => id !== canvasId);
            }

            // Move children to parent or root
            canvas.children.forEach(childId => {
                if (treeData.canvases[childId]) {
                    treeData.canvases[childId].parent = canvas.parent;

                    if (canvas.parent && treeData.canvases[canvas.parent]) {
                        treeData.canvases[canvas.parent].children.push(childId);
                    } else {
                        treeData.rootCanvases.push(childId);
                    }
                }
            });

            // Remove canvas from tree
            delete treeData.canvases[canvasId];
        }));
    } catch (error) {
        sendTreeError(res, error, 'Failed to remove canvas from tree');
    }
});

// Move canvas in tree (change parent)
router.put('/tree/canvas/:id/move', validateCanvasId, validateTreeCanvasBody, async (req, res) => {
    const canvasId = req.params.id;
    const { newParentId } = req.body;

    try {
        res.json(await treeStore.update((treeData) => {
            if (!treeData.canvases[canvasId]) {
                throw notFound('Canvas not found in tree');
            }

            const canvas = treeData.canvases[canvasId];
            const oldParentId = canvas.parent;

            // Remove from old parent
            if (oldParentId && treeData.canvases[oldParentId]) {
                treeData.canvases[oldParentId].children =
                    treeData.canvases[oldParentId].children.filter(id => id !== canvasId);
            } else {
                treeData.rootCanvases = treeData.rootCanvases.filter(id => id !== canvasId);
            }

            // Add to new parent
            canvas.parent = newParentId || null;
            if (newParentId && treeData.canvases[newParentId]) {
                if (!treeData.canvases[newParentId].children.includes(canvasId)) {
                    treeData.canvases[newParentId].children.push(canvasId);
                }
            } else {
                if (!treeData.rootCanvases.includes(canvasId)) {
                    treeData.rootCanvases.push(canvasId);
                }
            }
        }));
    } catch (error) {
        sendTreeError(res, error, 'Failed to move canvas in tree');
    }
});

module.exports = router;
