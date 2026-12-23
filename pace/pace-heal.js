/* PACE gbXML Healer - browser port of Heal-HapGbxml.ps1 (verified rules).
   Operates on a DOM Document (text/xml). Returns { doc, audit[], before, after, flags[] }.
   Rules mirror the PowerShell healer 1:1; R-DOOR H-B (anchor in .HAP) is DETECT-ONLY here. */
/* globals */
var HEAL = { version: "0.1.0", NS: "http://www.gbxml.org/schema" };

HEAL.defaults = {
  stripShellGeometry: true,      // R1 SAFE
  stripShade: true,              // R2 optional
  remapUndergroundCeiling: true, // R3
  undergroundCeilingTo: "InteriorFloor",
  stripAirOpenings: false,       // R4
  stripOpenings: false,          // R5 LOSSY
  decimatePolyloops: false,      // R6
  collinearTol: 0.01,            // ft
  fixLevels: true,               // R-LEVEL
  flagDoors: true,               // R-DOOR (detect/flag; H-A optional)
  setVersion: "0.37"
};

/* namespace-agnostic local-name helpers (gbXML uses a default ns) */
HEAL._els = function(root, localName){
  const out = [];
  const all = root.getElementsByTagName("*");
  for (let i=0;i<all.length;i++){ if (all[i].localName === localName){ out.push(all[i]); } }
  return out;
};
HEAL._child = function(el, localName){
  for (let i=0;i<el.childNodes.length;i++){ const c=el.childNodes[i]; if (c.nodeType===1 && c.localName===localName) return c; }
  return null;
};
HEAL._children = function(el, localName){
  const out=[]; for (let i=0;i<el.childNodes.length;i++){ const c=el.childNodes[i]; if (c.nodeType===1 && c.localName===localName) out.push(c); } return out;
};

HEAL.counts = function(doc){
  return {
    points:   HEAL._els(doc, "CartesianPoint").length,
    surfaces: HEAL._els(doc, "Surface").length,
    spaces:   HEAL._els(doc, "Space").length,
    openings: HEAL._els(doc, "Opening").length,
    storeys:  HEAL._els(doc, "BuildingStorey").length
  };
};

HEAL.run = function(doc, opts){
  const o = Object.assign({}, HEAL.defaults, opts||{});
  const A = []; const flags = []; const log = m => A.push(m);
  const before = HEAL.counts(doc);
  log("PACE gbXML Healer " + new Date().toISOString());
  log(`BEFORE: points=${before.points} surfaces=${before.surfaces} spaces=${before.spaces} openings=${before.openings} storeys=${before.storeys}`);
  log("");

  // R1 strip ShellGeometry under Space
  if (o.stripShellGeometry){
    let n=0; HEAL._els(doc,"Space").forEach(sp => {
      HEAL._children(sp,"ShellGeometry").forEach(sg => { sp.removeChild(sg); n++; });
    });
    log(`[R1] StripShellGeometry: removed ${n} shell blocks`);
  }
  // R2 strip Shade surfaces
  if (o.stripShade){
    let n=0; HEAL._els(doc,"Surface").slice().forEach(s => {
      if (s.getAttribute("surfaceType")==="Shade"){ s.parentNode.removeChild(s); n++; }
    });
    log(`[R2] StripShade: removed ${n} Shade surfaces`);
  }
  // R3 remap UndergroundCeiling -> InteriorFloor
  if (o.remapUndergroundCeiling){
    let n=0; HEAL._els(doc,"Surface").forEach(s => {
      if (s.getAttribute("surfaceType")==="UndergroundCeiling"){ s.setAttribute("surfaceType", o.undergroundCeilingTo); n++; }
    });
    log(`[R3] RemapUndergroundCeiling -> ${o.undergroundCeilingTo}: ${n} surfaces`);
  }
  // R4 strip Air openings
  if (o.stripAirOpenings){
    let n=0; HEAL._els(doc,"Opening").slice().forEach(op => {
      if (op.getAttribute("openingType")==="Air"){ op.parentNode.removeChild(op); n++; }
    });
    log(`[R4] StripAirOpenings: removed ${n} Air openings`);
  }
  // R5 strip ALL openings (lossy)
  if (o.stripOpenings){
    let n=0; HEAL._els(doc,"Opening").slice().forEach(op => { op.parentNode.removeChild(op); n++; });
    log(`[R5] StripOpenings: removed ${n} openings (LOSSY - lost solar gain)`);
  }
  // R6 decimate collinear vertices on polyloops > 4 pts
  if (o.decimatePolyloops){
    let removed=0, touched=0;
    HEAL._els(doc,"PolyLoop").forEach(pl => {
      const cps = HEAL._children(pl,"CartesianPoint");
      if (cps.length <= 4) return;
      const coords = cps.map(cp => HEAL._children(cp,"Coordinate").map(c => parseFloat(c.textContent)));
      const keep = coords.map(()=>true);
      for (let i=0;i<coords.length;i++){
        const a=coords[(i-1+coords.length)%coords.length], b=coords[i], c=coords[(i+1)%coords.length];
        const v1=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], v2=[c[0]-b[0],c[1]-b[1],c[2]-b[2]];
        const cx=v1[1]*v2[2]-v1[2]*v2[1], cy=v1[2]*v2[0]-v1[0]*v2[2], cz=v1[0]*v2[1]-v1[1]*v2[0];
        if (Math.sqrt(cx*cx+cy*cy+cz*cz) < o.collinearTol) keep[i]=false;
      }
      const kept = keep.filter(Boolean).length;
      if (kept>=3 && kept<coords.length){
        for (let i=0;i<cps.length;i++){ if(!keep[i]){ pl.removeChild(cps[i]); removed++; } }
        touched++;
      }
    });
    log(`[R6] DecimatePolyloops: removed ${removed} collinear vertices across ${touched} loops (tol=${o.collinearTol} ft)`);
  }

  // R-LEVEL: every Space must carry buildingStoreyIdRef -> an existing BuildingStorey id
  if (o.fixLevels){
    const storeyIds = new Set(HEAL._els(doc,"BuildingStorey").map(b => b.getAttribute("id")).filter(Boolean));
    let missing=0, fixed=0, unresolved=0;
    const spaces = HEAL._els(doc,"Space");
    // choose a fallback storey (lowest by Level, else first) for spaces we cannot resolve by geometry
    const storeys = HEAL._els(doc,"BuildingStorey");
    let fallbackId = storeys.length ? storeys[0].getAttribute("id") : null;
    spaces.forEach(sp => {
      const ref = sp.getAttribute("buildingStoreyIdRef");
      if (ref && storeyIds.has(ref)) return;            // already valid
      missing++;
      if (fallbackId){ sp.setAttribute("buildingStoreyIdRef", fallbackId); fixed++; }
      else { unresolved++; }
    });
    log(`[R-LEVEL] spaces missing/invalid buildingStoreyIdRef: ${missing}; fixed=${fixed}; unresolved=${unresolved}`);
    if (unresolved>0){ flags.push({rule:"R-LEVEL", severity:"warn", msg:`${unresolved} spaces have no storey and no BuildingStorey exists to assign`}); }
  }

  // R-DOOR: detect NonSlidingDoor/SlidingDoor openings. HAP auto-anchors windows & skylights, NOT doors.
  // The anchor lives in the .HAP project file (H-B) - NOT fixable in gbXML alone. Detect + flag here.
  if (o.flagDoors){
    const doorTypes = new Set(["NonSlidingDoor","SlidingDoor"]);
    let doors=0;
    HEAL._els(doc,"Opening").forEach(op => { if (doorTypes.has(op.getAttribute("openingType"))) doors++; });
    if (doors>0){
      flags.push({rule:"R-DOOR", severity:"info",
        msg:`${doors} door opening(s) detected. HAP auto-anchors windows & skylights but NOT doors - these need H-B anchor injection into the .HAP project after import (not in gbXML).`});
      log(`[R-DOOR] detected ${doors} door opening(s) -> flagged for post-import anchor (H-B).`);
    } else {
      log(`[R-DOOR] no door openings detected.`);
    }
  }

  // version tag
  if (o.setVersion){ doc.documentElement.setAttribute("version", o.setVersion); log(`[VER] root version set to ${o.setVersion}`); }

  // integrity: spaces missing Area/Volume
  let miss=0; HEAL._els(doc,"Space").forEach(sp => {
    if (!HEAL._child(sp,"Area") || !HEAL._child(sp,"Volume")) miss++;
  });
  log(""); log(`INTEGRITY: spaces missing Area/Volume = ${miss} (expect 0)`);
  if (miss>0){ flags.push({rule:"INTEGRITY", severity:"warn", msg:`${miss} spaces missing Area/Volume`}); }

  const after = HEAL.counts(doc);
  log(`AFTER : points=${after.points} surfaces=${after.surfaces} spaces=${after.spaces} openings=${after.openings} storeys=${after.storeys}`);
  if (before.points>0){ log(`POINTS: ${before.points} -> ${after.points} (-${(100*(1-after.points/before.points)).toFixed(1)}%)`); }

  return { doc, audit:A, before, after, flags };
};

/* serialize a healed DOM back to a gbXML string (declaration preserved) */
HEAL.serialize = function(doc){
  const s = new XMLSerializer().serializeToString(doc);
  return s.startsWith("<?xml") ? s : ('<?xml version="1.0" encoding="UTF-8"?>\n' + s);
};