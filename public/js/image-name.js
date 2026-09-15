// Display name for an uploaded image. Storage renames every upload to a UUID,
// so the name the file had on the user's disk is only available in the upload
// response and has to be kept on the element then.

(function (root) {
    /**
     * The original file name without its directory or last extension, or null
     * when nothing usable is left.
     */
    function nameFromUpload(originalName) {
        if (typeof originalName !== 'string') return null;

        const base = originalName.split(/[\\/]/).pop();
        const dot = base.lastIndexOf('.');
        const stem = dot > 0 ? base.slice(0, dot) : base;
        return stem.trim() || null;
    }

    const api = { nameFromUpload };

    root.imageName = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
