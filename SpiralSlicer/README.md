# SpiralSlicer

Online slicer for mechanically loaded parts: https://martinsaturnin.github.io/GCodeInspector/SpiralSlicer/

Every layer is solid and printed from the middle outwards, so each line is laid against one that is already there. No separate perimeters and infill. Everything runs locally in the browser.

- Input: STL (binary or ASCII) or 3MF. Scale in %, turn in 90° steps.
- Patterns
  - **Archimedean spiral**: `r = w·θ/2π` around the centre of the section. Round sections (with or without a round hole) are one unbroken line; its width runs out in the first and last turn so that both edges are exact circles. Other shapes cut the spiral and get an outline wall last. Best for shafts and threads.
  - **Follow shape**: the same idea for any outline, contours from the middle line to the outline, two or more rings around holes first. Best for levers and long parts.
  - **Auto** picks one of them for every island of every layer (compact sections: spiral).
- **One continuous line**: a solid part where all lines are joined into one and the head prints without a stop. Every layer is filled with closed loops (offsets of the outline and holes); neighbouring loops are opened next to each other and linked, so a connected layer becomes one closed line. It starts and ends at the same spot inside the part and the next layer goes on right above it. Line width is adjusted locally so that the amount of plastic matches the section. No travel, no retraction and no waiting inside the part; short layers are only slowed down. The line breaks where a layer has separate pieces, the page says where. Own settings: layer height, line width, flow, smallest detail, speed.
- **Hollow vase**: solid bottom, then a hollow wall as one line that climbs without a break (z rises and the shape blends into the next layer over each turn; the first turn fades in, the last one is level and fades out). Settings: layer height, line width (= wall), flow, smallest detail (smaller bumps and slots of the outline are smoothed out), speed, bottom layers. Only outer outlines are used. Layers with several separate outlines get closed rings, there the line breaks; the page says where.
- Gaps between lines are filled by one line of matching width.
- Lines are ordered so that a line waits for its inner neighbours. Parts of a layer that start over nothing are reported (there are no supports).
- After slicing: 3D preview of the G-code (the G-code Inspector in an iframe, `../?embed`), line order layer by layer from above, G-code download, or straight to the G-code Inspector.
- Printer presets: Ender-3 Pro (direct), Chiron (BIQU H2).

Files: `index.html` (UI), `slicer.js` (slicing, Web Workers; also runs in node), `clipper.min.js` (clipper-lib 6.4.2, polygon offsets, Boost licence). three.js is shared with StlCutUp.
