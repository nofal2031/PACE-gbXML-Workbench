# PACE gbXML Workbench

A local-first, browser-based workbench to **Heal -> View -> Edit -> Re-export** gbXML
building energy models, targeted at a clean import into **Carrier HAP** (and other load tools).

Forked from the MIT-licensed [Ladybug Spider gbXML Tools](https://github.com/ladybug-tools/spider-gbxml-tools);
the Three.js gbXML parsing approach is reused and re-packaged into a self-contained app.

## Status
- **Milestone 1 (DONE): View.** Self-contained 3D viewer. No external/CDN runtime deps
  (Three.js r97 + OrbitControls are vendored under `pace/vendor/`). Loads any gbXML by
  file-open or drag/drop, and ships the validated `FullDemo` golden model as a one-click sample.
- **Next: Heal.** Port the HAP healer rules (R-LEVEL storey refs, R-DOOR anchoring,
  8-wall overflow merge, curtain-wall consolidation, closed-volume checks) into a rules engine
  that runs before the view and reports a repair diff.
- **Then: Edit + Re-export.** Click a surface/opening to review and compensate for anything
  HAP would drop, then write a HAP-clean gbXML plus an audit report.

## Run it
Served over HTTP (the sample fetch needs http, not file://):
```
cd pace
python -m http.server 8080
# open http://localhost:8080/
```
Then click **Load FullDemo sample**, or drop your own `.xml` / `.gbxml`.

## Layout
```
pace/
  index.html        app shell (panel + viewport)
  pace-app.js       PACE renderer: XML->jsobj, surface/opening meshes, framing, toggles
  pace-style.css    dark UI
  vendor/           three.min.js (r97) + OrbitControls.js  (vendored, offline-safe)
  data/             FullDemo_multilevel_v3.xml (validated golden model)
  lib/              original Ladybug GBX parser (reference)
```

## Verified
FullDemo parses to 1 Campus, 17 surfaces, 6 openings (4 FixedWindow + 1 NonSlidingDoor +
1 FixedSkylight), 3 spaces across 2 building storeys; 92 CartesianPoints, 0 malformed;
bounding box [0,0,0]->[40,20,24].