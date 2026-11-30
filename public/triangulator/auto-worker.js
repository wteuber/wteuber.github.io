// Runs the automatic triangulation off the main thread so the page stays responsive.
//
// Receives one message: { pixels: ArrayBuffer (RGBA), width, height, options }.
// Posts { type: 'progress', fraction, vertices?, triangles? } while working, then
// either { type: 'done', vertices, triangles } or { type: 'error', message }.
// `vertices` is a Float64Array of x, y pairs; `triangles` a Uint32Array of index triples.
// To cancel, the page terminates the worker.

import init, { triangulate } from './wasm/pkg/triangulator_auto.js';

const ready = init();

self.onmessage = async (event) => {
    const { pixels, width, height, options } = event.data;
    try {
        await ready;
        const onProgress = (fraction, vertices, triangles) => {
            if (vertices && triangles) {
                self.postMessage({ type: 'progress', fraction, vertices, triangles }, [vertices.buffer, triangles.buffer]);
            } else {
                self.postMessage({ type: 'progress', fraction });
            }
        };
        const mesh = triangulate(new Uint8Array(pixels), width, height, options, onProgress);
        self.postMessage(
            { type: 'done', vertices: mesh.vertices, triangles: mesh.triangles },
            [mesh.vertices.buffer, mesh.triangles.buffer],
        );
    } catch (error) {
        self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
};
