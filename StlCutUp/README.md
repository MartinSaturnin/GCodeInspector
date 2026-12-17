# StlCutUp

Online tool that splits an STL model into blocks for 3D printing: https://martinsaturnin.github.io/GCodeInspector/StlCutUp/

- Load an STL (binary or ASCII), everything runs locally in the browser.
- Scale it precisely in %, mm or cm (uniform or per axis).
- Set the max block size X/Y/Z (or the block count per axis, or a printer bed preset). The model is split into equal blocks.
- Two views: Whole (model with the cutting grid) and Cut (blocks moved apart).
- Every cut is closed with a flat cap, so each block is a closed solid. Download blocks one by one or all as a ZIP.

Files: `index.html` (UI), `cutter.js` (plane cut + capping, runs in a Web Worker), `three-bundle.min.js` (three.js r187 + OrbitControls, bundled with esbuild).

Planned: connectors between blocks (pins/dowels), other cut shapes.
