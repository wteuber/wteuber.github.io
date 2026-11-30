// Automatic triangulation: the toolbar button, its options dialog, and the
// progress panel. The work itself happens in auto-worker.js (Rust compiled to
// WebAssembly, see wasm/).
//
// This script builds on script.js and uses its globals: `triangles`,
// `partialTriangle`, `originalImageData`, `history`, `BulkUpdateCommand`,
// `calculateAverageColor`, `draw` and `showNotification`.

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

    /** The run in progress: { worker, previous } or null. */
    let run = null;

    const isDialogOpen = () => dialog.style.display === 'block';

    function openDialog() {
        if (run) return;
        if (!originalImageData) {
            showNotification('Open an image first.');
            return;
        }
        replaceNote.hidden = triangles.length === 0;
        dialog.style.display = 'block';
        countInput.focus();
        countInput.select();
    }

    function closeDialog() {
        dialog.style.display = 'none';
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

    /** Ends the current run and restores the mesh that was there before it. */
    function finish() {
        run.worker.terminate();
        triangles = run.previous;
        run = null;
        overlay.style.display = 'none';
        openBtn.focus();
    }

    function fail(message) {
        finish();
        draw();
        showNotification(message);
    }

    function cancel() {
        if (!run) return;
        finish();
        draw();
    }

    function handleMessage({ data: message }) {
        if (!run) return;
        if (message.type === 'progress') {
            setProgress(message.fraction);
            if (message.vertices) {
                triangles = buildTriangles(message.vertices, message.triangles, centreColor);
                draw();
            }
        } else if (message.type === 'done') {
            const mesh = buildTriangles(message.vertices, message.triangles, calculateAverageColor);
            finish();
            // one history entry, so a single undo brings back the previous mesh
            history.execute(new BulkUpdateCommand({ triangles: mesh }));
        } else if (message.type === 'error') {
            fail(`Auto-triangulation failed: ${message.message}.`);
        }
    }

    function start(options) {
        let worker;
        try {
            worker = new Worker('auto-worker.js', { type: 'module' });
        } catch (error) {
            showNotification('Auto-triangulation is not supported in this browser.');
            return;
        }
        run = { worker, previous: triangles };
        partialTriangle = [];
        worker.onmessage = handleMessage;
        // fires when the worker script or the WebAssembly module cannot be loaded,
        // for example when the page is opened from a file instead of a web server
        worker.onerror = (event) => {
            event.preventDefault();
            if (run) fail('Auto-triangulation could not start. The page must be opened from a web server.');
        };
        setProgress(0);
        overlay.style.display = 'flex';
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
