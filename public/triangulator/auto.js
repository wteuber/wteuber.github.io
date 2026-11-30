// Automatic triangulation: the toolbar button, its options dialog, and the
// progress panel. The work itself happens in auto-worker.js (Rust compiled to
// WebAssembly, see wasm/).
//
// This script builds on script.js and uses its globals: `triangles`,
// `partialTriangle`, the `hovered*` variables, `originalImageData`, `history`,
// `BulkUpdateCommand`, `calculateAverageColor`, `draw` and `showNotification`.

(() => {
    'use strict';

    const MIN_TRIANGLES = 8;
    const MAX_TRIANGLES = 50000;

    const openBtn = document.getElementById('autoTriangulateBtn');
    const dialog = document.getElementById('autoModal');
    const form = document.getElementById('autoForm');
    const countInput = document.getElementById('autoTriangleCount');
    const backgroundInput = document.getElementById('autoRemoveBackground');
    const replaceNote = document.getElementById('autoReplaceNote');
    const cancelDialogBtn = document.getElementById('autoCancelBtn');
    const closeDialogBtn = dialog.querySelector('.close-btn');
    const overlay = document.getElementById('autoOverlay');
    const progressBar = document.getElementById('autoProgressBar');
    const stopBtn = document.getElementById('autoStopBtn');

    /** The run in progress: { worker, image, previous, partial } or null. */
    let run = null;

    const isDialogOpen = () => dialog.style.display === 'block';

    /** Makes everything on the page except `active` unreachable by keyboard,
     *  pointer and screen readers, so focus stays in the dialog or the progress
     *  panel. Call with no argument to undo. */
    function setOnlyActive(active) {
        for (const element of document.body.children) {
            if (element.id === 'notification' || element.tagName === 'SCRIPT') continue;
            element.inert = Boolean(active) && element !== active;
        }
    }

    function openDialog() {
        if (run) return;
        if (!originalImageData) {
            showNotification('Open an image first.');
            return;
        }
        replaceNote.hidden = triangles.length === 0;
        dialog.style.display = 'block';
        setOnlyActive(dialog);
        countInput.focus();
        countInput.select();
    }

    function closeDialog() {
        dialog.style.display = 'none';
        setOnlyActive(null);
        openBtn.focus();
    }

    /** Turns the worker's flat arrays into the triangle objects script.js uses.
     *  Triangles share their vertex objects, so dragging a vertex moves every
     *  triangle that uses it. */
    function buildTriangles(vertexData, indexData, colorOf) {
        const vertices = [];
        for (let i = 0; i < vertexData.length; i += 2) {
            vertices.push({ x: vertexData[i], y: vertexData[i + 1] });
        }
        const result = [];
        for (let i = 0; i < indexData.length; i += 3) {
            const corners = [vertices[indexData[i]], vertices[indexData[i + 1]], vertices[indexData[i + 2]]];
            result.push({ vertices: corners, color: colorOf(corners) });
        }
        return result;
    }

    /** A quick stand-in colour for previews: the pixel under the triangle's centre. */
    function centreColor([a, b, c]) {
        const { width, height, data } = originalImageData;
        const x = Math.min(width - 1, Math.max(0, Math.floor((a.x + b.x + c.x) / 3)));
        const y = Math.min(height - 1, Math.max(0, Math.floor((a.y + b.y + c.y) / 3)));
        const i = (y * width + x) * 4;
        return `rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})`;
    }

    function setProgress(fraction) {
        progressBar.value = Math.round(fraction * 100);
    }

    /** Ends the current run. With `restore`, brings back the mesh and the
     *  half-built triangle that were there before it. */
    function finish({ restore }) {
        run.worker.terminate();
        if (restore) {
            triangles = run.previous;
            partialTriangle = run.partial;
        }
        run = null;
        overlay.style.display = 'none';
        setOnlyActive(null);
        openBtn.focus();
    }

    function fail(message) {
        finish({ restore: true });
        draw();
        showNotification(message);
    }

    function cancel() {
        if (!run) return;
        finish({ restore: true });
        draw();
    }

    function handleMessage({ data: message }) {
        if (!run) return;
        // A new image was opened meanwhile: script.js already reset the mesh and
        // the history for it, so this result and the old mesh no longer apply.
        if (originalImageData !== run.image) {
            finish({ restore: false });
            draw();
            return;
        }
        if (message.type === 'progress') {
            setProgress(message.fraction);
            if (message.vertices) {
                triangles = buildTriangles(message.vertices, message.triangles, centreColor);
                draw();
            }
        } else if (message.type === 'done') {
            const mesh = buildTriangles(message.vertices, message.triangles, calculateAverageColor);
            // restore first: BulkUpdateCommand records the current mesh as its undo state
            finish({ restore: true });
            // the half-built triangle may use vertices of the replaced mesh
            partialTriangle = [];
            // one history entry, so a single undo brings back the previous mesh
            history.execute(new BulkUpdateCommand({ triangles: mesh }));
        } else if (message.type === 'error') {
            fail(`Auto-triangulation failed: ${String(message.message).replace(/\.+$/, '')}.`);
        }
    }

    function startFailedMessage() {
        return location.protocol === 'file:'
            ? 'Auto-triangulation could not start. The page must be opened from a web server, not from a file.'
            : 'Auto-triangulation could not start. This browser may not support it, or a file failed to load.';
    }

    function start(options) {
        let worker;
        try {
            worker = new Worker('auto-worker.js', { type: 'module' });
        } catch (error) {
            showNotification(startFailedMessage());
            return;
        }
        run = { worker, image: originalImageData, previous: triangles, partial: partialTriangle };
        // the previews replace the mesh, so nothing of the old one may stay selected
        partialTriangle = [];
        hoveredEdge = null;
        hoveredTriangle = null;
        hoveredVertex = null;
        worker.onmessage = handleMessage;
        // fires when the worker script or the WebAssembly module cannot be loaded:
        // the page was opened from a file, the browser does not support module
        // workers, or a file failed to download
        worker.onerror = (event) => {
            event.preventDefault();
            if (!run) return;
            fail(startFailedMessage());
        };
        setProgress(0);
        overlay.style.display = 'flex';
        setOnlyActive(overlay);
        stopBtn.focus();

        const { width, height, data } = originalImageData;
        const pixels = new Uint8Array(data).buffer; // a copy; the original stays usable here
        worker.postMessage({ pixels, width, height, options }, [pixels]);
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const count = Number(countInput.value);
        if (!Number.isInteger(count) || count < MIN_TRIANGLES || count > MAX_TRIANGLES) {
            countInput.reportValidity();
            return;
        }
        closeDialog();
        start({ triangles: count, removeBackground: backgroundInput.checked });
    });

    openBtn.addEventListener('click', openDialog);
    cancelDialogBtn.addEventListener('click', closeDialog);
    closeDialogBtn.addEventListener('click', closeDialog);
    stopBtn.addEventListener('click', cancel);
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog();
    });

    // Runs before the shortcuts in script.js. While the dialog is open or a run is
    // in progress, Escape closes or cancels and no editing shortcut gets through.
    window.addEventListener('keydown', (event) => {
        if (!run && !isDialogOpen()) return;
        event.stopImmediatePropagation();
        if (event.key === 'Escape') {
            event.preventDefault();
            if (run) cancel(); else closeDialog();
        } else if (run && event.key !== 'Tab' && event.key !== 'Enter' && event.key !== ' ') {
            event.preventDefault();
        }
    }, true);
})();
