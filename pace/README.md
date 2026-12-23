# PACE gbXML Workbench

A local-first, browser-based workbench to **Heal -> View -> Edit -> Re-export** gbXML
building energy models, targeted at a clean import into **Carrier HAP** (and other load tools).

Forked from the MIT-licensed [Ladybug Spider gbXML Tools](https://github.com/ladybug-tools/spider-gbxml-tools);
the Three.js gbXML parsing approach is reused and re-packaged into a self-contained app.

## Status
- **Milestone 1 (DONE): View.** Self-contained 3D viewer, no CDN runtime deps
  (Three.js r97 + OrbitControls vendored in `pace/vendor/`). File-open / drag-drop /
  one-click FullDemo sample.
- **Milestone 2 (DONE): Heal.** In-browser port of the verified `Heal-HapGbxml.ps1` rules.
  Pick rules, click **Heal & re-view**, read the before/after audit + flags, and download a
  HAP-clean gbXML plus an audit `.txt`. Behavioural parity with the PowerShell healer is
  proven (see Verified).
- **Next: Edit + Re-export.** Click a surface/opening to review and compensate for anything
  HAP would drop, then write back.

## Heal rules (ported 1:1 from the PowerShell healer)
| Rule | Action | Default |
|---|---|---|
| **R1** StripShellGeometry | remove redundant `Space/ShellGeometry` (~18-33% of points) | on |
| **R2** StripShade | remove `Shade` surfaces (HAP handles shades poorly) | on |
| **R3** RemapUndergroundCeiling | `UndergroundCeiling` -> `InteriorFloor` (not a HAP type) | on |
| **R6** DecimatePolyloops | drop near-collinear verts on >4-pt loops | off |
| **R5** StripOpenings | remove all openings (LOSSY - last resort) | off |
| **R-LEVEL** | every `Space` must carry a valid `buildingStoreyIdRef`; fix/flag otherwise | on |
| **R-DOOR** | detect `NonSlidingDoor/SlidingDoor`; HAP auto-anchors windows & skylights but NOT doors -> flag for H-B anchor injection in the `.HAP` project (not fixable in gbXML alone) | on (detect) |
| **version** | set root `version` -> 0.37 | on |

## Run it
Served over HTTP (the sample fetch needs http, not file://):
```
cd pace
python -m http.server 8080
# open http://localhost:8080/
```
Load FullDemo (or your own file) -> optionally tick/untick Heal rules -> **Heal & re-view**
-> **Download healed gbXML** / **Download audit**.

## Layout
```
pace/
  index.html        app shell (panel + viewport + heal + audit)
  pace-app.js       renderer: XML->jsobj, surface/opening meshes, framing, toggles
  pace-heal.js      HAP healer (R1-R6, R-LEVEL, R-DOOR) + audit + serialize
  pace-style.css    dark UI
  vendor/           three.min.js (r97) + OrbitControls.js  (offline-safe)
  data/             FullDemo_multilevel_v3.xml (validated golden model)
  lib/              original Ladybug GBX parser (reference)
```

## Verified
- **View:** FullDemo -> 1 Campus, 17 surfaces, 6 openings (4 FixedWindow + 1 NonSlidingDoor +
  1 FixedSkylight), 3 spaces / 2 storeys; 92 surface CartesianPoints, 0 malformed; bbox [0,0,0]->[40,20,24].
- **Heal parity (Node + @xmldom/xmldom, real module):** identical to `Heal-HapGbxml.ps1` on FullDemo -
  points 159->130 (-18.2%), R1 removed 3 shells, R2 removed 1 shade, R3 0, surfaces 17->16,
  openings preserved (6), version 0.37.
- **Heal round-trip + idempotency:** healed output is well-formed gbXML (root `gbXML`, version 0.37,
  1 Campus, 16 surfaces) and re-healing is a no-op (130->130).
- **R-DOOR:** correctly detects the 1 NonSlidingDoor and flags it for post-import (.HAP) anchoring,
  matching FINDING-2 (the core HAP door bug).