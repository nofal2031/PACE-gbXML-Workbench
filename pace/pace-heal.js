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
  flagDoors: true,               // R-DOOR (detect/flag; H-A optional)  // --- v0.3 HAP-strip rules for real 7.03 Revit exports ---
  stripSpaceBoundary: true,      // R5  HAP ignores SpaceBoundary
  stripZones: true,              // R6  HAP owns zoning/HVAC
  stripSchedules: true,          // R7  HAP owns schedules
  stripConstructions: true,      // R8  HAP owns constructions/materials/types
  stripSpaceLoads: true,         // R9  HAP owns internal loads
  stripMetadata: true,           // R10 DocumentHistory/Program/Person info
  slimToRectangular: true,       // R11 HAP-essential: keep RectangularGeometry, drop heavy PlanarGeometry polyloops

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
  // ===== v0.3 HAP-strip rules (7.03 Revit export -> clean 0.37) =====
  // Generic helper: remove every element whose localName is in the list, anywhere in the doc.
  const _removeAll = (names, label) => {
    let n = 0;
    names.forEach(nm => {
      HEAL._els(doc, nm).slice().forEach(el => { if (el.parentNode){ el.parentNode.removeChild(el); n++; } });
    });
    return n;
  };

  // R5 strip SpaceBoundary (HAP builds enclosure from Surface + AdjacentSpaceId)
  if (o.stripSpaceBoundary){
    const n = _removeAll(["SpaceBoundary"]);
    log(`[R5] StripSpaceBoundary: removed ${n} SpaceBoundary blocks`);
  }
  // R6 strip Zone + ZoneHVACEquipment refs (HAP owns zoning)
  if (o.stripZones){
    // drop zoneIdRef attribute off spaces too
    let attrs=0; HEAL._els(doc,"Space").forEach(sp => { if (sp.hasAttribute("zoneIdRef")){ sp.removeAttribute("zoneIdRef"); attrs++; } });
    const n = _removeAll(["Zone","ZoneHVACEquipment","ZoneHVACEquipmentId"]);
    log(`[R6] StripZones: removed ${n} zone element(s); cleared ${attrs} space zoneIdRef attr(s)`);
  }
  // R7 strip Schedule trees (HAP owns schedules)
  if (o.stripSchedules){
    // clear space schedule refs first
    let attrs=0; HEAL._els(doc,"Space").forEach(sp => {
      ["lightScheduleIdRef","equipmentScheduleIdRef","peopleScheduleIdRef"].forEach(a=>{ if(sp.hasAttribute(a)){ sp.removeAttribute(a); attrs++; } });
    });
    const n = _removeAll(["Schedule","YearSchedule","WeekSchedule","DaySchedule","WeekScheduleId","ScheduleValue"]);
    log(`[R7] StripSchedules: removed ${n} schedule element(s); cleared ${attrs} space schedule ref(s)`);
  }
  // R8 strip Construction/Layer/Material/WindowType/DoorType detail (HAP owns constructions)
  if (o.stripConstructions){
    // clear constructionIdRef so stripped constructions don't dangle
    let attrs=0; ["Surface","Opening"].forEach(tag=>HEAL._els(doc,tag).forEach(e=>{ if(e.hasAttribute("constructionIdRef")){ e.removeAttribute("constructionIdRef"); attrs++; } }));
    const n = _removeAll(["Construction","Layer","Material","WindowType","DoorType","ConstructionId","LayerId","MaterialId"]);
    log(`[R8] StripConstructions: removed ${n} construction/material element(s); cleared ${attrs} constructionIdRef(s)`);
  }
  // R9 strip per-space internal load params (HAP owns loads)
  if (o.stripSpaceLoads){
    const n = _removeAll(["PeopleNumber","PeopleHeatGain","LightPowerPerArea","EquipPowerPerArea",
                          "AirChangesPerHour","OAFlowPerArea","OAFlowPerPerson","AnalysisParameter","ParameterValue"]);
    log(`[R9] StripSpaceLoads: removed ${n} internal-load element(s)`);
  }
  // R10 strip document metadata blocks
  if (o.stripMetadata){
    const n = _removeAll(["DocumentHistory","ProgramInfo","PersonInfo","CompanyName","ProductName","Version","CreatedBy"]);
    log(`[R10] StripMetadata: removed ${n} metadata element(s)`);
  }
  // R11 Slim surfaces/openings to RectangularGeometry (HAP-essential geometry).
  // HAP builds the space from Azimuth/Tilt/Height/Width + insertion point. The heavy
  // PlanarGeometry polyloops (up to 88 pts here) are what blow HAP's 32-bit memory.
  // We only drop PlanarGeometry when a valid RectangularGeometry exists (no data loss to HAP).
  if (o.slimToRectangular){
    let slimmedS=0, slimmedO=0, keptNoRect=0;
    const hasValidRect = (el) => {
      const rg = HEAL._child(el,"RectangularGeometry"); if (!rg) return false;
      // require at least a Height+Width OR a PolyLoop inside the rect geom + an Azimuth/Tilt
      const h = HEAL._child(rg,"Height"), w = HEAL._child(rg,"Width");
      const az = HEAL._child(rg,"Azimuth"), tl = HEAL._child(rg,"Tilt");
      return !!((h && w) || HEAL._child(rg,"PolyLoop")) && !!(az || tl || HEAL._child(rg,"CartesianPoint"));
    };
    ["Surface","Opening"].forEach(tag => {
      HEAL._els(doc, tag).forEach(el => {
        const pg = HEAL._child(el,"PlanarGeometry");
        if (!pg) return;
        if (hasValidRect(el)){
          el.removeChild(pg);
          if (tag==="Surface") slimmedS++; else slimmedO++;
        } else {
          keptNoRect++;   // leave planar; HAP needs some geometry
        }
      });
    });
    log(`[R11] SlimToRectangular: dropped PlanarGeometry on ${slimmedS} surfaces + ${slimmedO} openings (kept RectangularGeometry); ${keptNoRect} kept planar (no valid rect)`);
    if (keptNoRect>0) flags.push({rule:"R11", severity:"info", msg:`${keptNoRect} element(s) had no RectangularGeometry; left their PlanarGeometry intact.`});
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