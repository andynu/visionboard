# Non-Destructive Image Cropping

A simple CSS-based approach for artboard-style cropping where the original image is never modified.

## Concept

Store crop bounds in element data, apply via CSS `clip-path`. The original image remains intact—cropping is purely a display property that can be adjusted or removed at any time.

## Data Model

```javascript
const elementData = {
  id: 'img-123',
  type: 'image',
  src: '/api/images/photo.jpg',

  // Original image dimensions (immutable after import)
  naturalWidth: 1920,
  naturalHeight: 1080,

  // Display position and size on canvas
  x: 100,
  y: 200,
  width: 800,
  height: 450,

  // Non-destructive crop (null = no crop, show full image)
  crop: {
    top: 10,     // percentage from top edge
    right: 5,    // percentage from right edge
    bottom: 15,  // percentage from bottom edge
    left: 5      // percentage from left edge
  }
};
```

### Alternative: Pixel-Based Crop

If you prefer absolute coordinates into the original image:

```javascript
crop: {
  x: 96,       // pixels from left of original
  y: 108,      // pixels from top of original
  width: 1728, // visible width in original pixels
  height: 810  // visible height in original pixels
}
```

Convert to percentages for CSS:
```javascript
function cropToInset(crop, naturalWidth, naturalHeight) {
  return {
    top: (crop.y / naturalHeight) * 100,
    right: ((naturalWidth - crop.x - crop.width) / naturalWidth) * 100,
    bottom: ((naturalHeight - crop.y - crop.height) / naturalHeight) * 100,
    left: (crop.x / naturalWidth) * 100
  };
}
```

## Implementation

### Apply Crop

```javascript
function applyCrop(element, elementData) {
  const { crop } = elementData;

  if (!crop) {
    // No crop - clear any existing clip
    element.node.style.clipPath = '';
    return;
  }

  // CSS clip-path with inset - GPU accelerated
  element.node.style.clipPath =
    `inset(${crop.top}% ${crop.right}% ${crop.bottom}% ${crop.left}%)`;
}
```

### Remove Crop

```javascript
function removeCrop(element, elementData) {
  elementData.crop = null;
  element.node.style.clipPath = '';

  // Update canvas data and save
  updateElementData(elementData);
}
```

### Crop During Canvas Load

```javascript
function applyLoadedCrop(element, elementData) {
  if (elementData.crop) {
    applyCrop(element, elementData);
  }
}
```

## Crop Editing UI

When user enters crop mode:

1. Show full image with crop overlay
2. Dim or hatch areas outside crop region
3. Provide draggable handles on crop edges/corners
4. Live preview as user adjusts

```javascript
function enterCropMode(element, elementData) {
  // Temporarily remove clip to show full image
  element.node.style.clipPath = '';

  // Create crop overlay UI
  const overlay = createCropOverlay(element, elementData);

  // Handle drag on crop handles
  overlay.onCropChange = (newCrop) => {
    // Live preview
    previewCrop(element, newCrop);
  };

  overlay.onConfirm = (finalCrop) => {
    elementData.crop = finalCrop;
    applyCrop(element, elementData);
    overlay.remove();
    saveCanvas();
  };

  overlay.onCancel = () => {
    // Restore original crop
    applyCrop(element, elementData);
    overlay.remove();
  };
}
```

## Why CSS `clip-path`?

| Approach | Pros | Cons |
|----------|------|------|
| CSS `clip-path: inset()` | GPU accelerated, simple, no pixel manipulation | Rectangular only |
| SVG `<clipPath>` | Arbitrary shapes | More complex, less performant |
| Canvas pixel manipulation | Full control | Destructive, slow, complex |
| `object-fit` + overflow | Works | Requires wrapper element |

For rectangular artboard-style cropping, `clip-path: inset()` is optimal.

## Browser Support

`clip-path: inset()` has excellent support:
- Chrome 55+
- Firefox 54+
- Safari 13.1+
- Edge 79+

No polyfill needed for modern browsers.

## Integration with Existing Transform System

Crop works independently of other transforms:

```javascript
function applyAllTransforms(element, elementData) {
  // Position and size
  element.move(elementData.x, elementData.y);
  element.size(elementData.width, elementData.height);

  // Flip transforms
  if (window.transform) {
    window.transform.applyTransforms(element, elementData);
  }

  // Filters
  if (window.imageFilters && elementData.filters) {
    window.imageFilters.applyLoadedFilters(element, elementData);
  }

  // Crop (applied last, clips the result)
  if (elementData.crop) {
    applyCrop(element, elementData);
  }
}
```

## Undo/Redo Integration

Works with existing snapshot-based undo since crop is just data:

```javascript
function setCrop(element, newCrop) {
  // Record state before change
  if (window.undoRedoManager) {
    window.undoRedoManager.recordState();
  }

  const elementData = element.data('elementData');
  elementData.crop = newCrop;
  element.data('elementData', elementData);

  applyCrop(element, elementData);

  // Update canvas data and save
  updateCanvasElement(elementData);
  window.canvasCore.scheduleAutoSave();
}
```

## Export Considerations

When exporting to formats that don't support clip-path:

```javascript
function getVisibleBounds(elementData) {
  if (!elementData.crop) {
    return {
      x: elementData.x,
      y: elementData.y,
      width: elementData.width,
      height: elementData.height
    };
  }

  const c = elementData.crop;
  const cropWidth = elementData.width * (100 - c.left - c.right) / 100;
  const cropHeight = elementData.height * (100 - c.top - c.bottom) / 100;
  const cropX = elementData.x + (elementData.width * c.left / 100);
  const cropY = elementData.y + (elementData.height * c.top / 100);

  return {
    x: cropX,
    y: cropY,
    width: cropWidth,
    height: cropHeight
  };
}
```
