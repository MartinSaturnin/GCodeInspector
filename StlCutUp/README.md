# StlCutUp

Online tool that splits an STL model into blocks for 3D printing: https://martinsaturnin.github.io/GCodeInspector/StlCutUp/

- Load an STL (binary or ASCII), everything runs locally in the browser.
- Scale it precisely in %, mm or cm (uniform or per axis).
- Cut grid: max block size X/Y/Z (or the block count per axis, or a printer bed preset); the model is split into equal blocks. The grid can be shifted against the model (offset per axis).
- Joint at the cut faces: Flat, or Cube pin: an exact cube standing on its corner (space diagonal across the cut); each face between two blocks gets exactly one pin near its centre (moved if the pocket would come within 2 mm of the model surface), each side gets half of the cube as a pocket, and separate cube pins (smaller by the clearance) are exported lying on a face, to glue in.
- Two views: Whole (model with the cut grid) and CutUp (blocks and pins moved apart, Spread slider).
- Every cut is closed with a flat cap, so each block is a closed solid. Download blocks one by one or all as a ZIP.

Files: `index.html` (UI), `cutter.js` (plane cut + capping, runs in a Web Worker), `three-bundle.min.js` (three.js r187 + OrbitControls, bundled with esbuild).

Planned: other cut shapes.
