/* PACE gbXML Workbench - milestone 1 renderer. Reuses Ladybug GBX parser (MIT). */
/* globals THREE */
var PACE = { version: "0.1.0" };

PACE.colors = {
  InteriorWall:0x008000, ExteriorWall:0xFFB400, Roof:0x800000, InteriorFloor:0x80FFFF,
  ExposedFloor:0x40B4FF, Shade:0xFFCE9D, UndergroundWall:0xA55200, UndergroundSlab:0x804000,
  Ceiling:0xFF8080, Air:0xFFFF00, UndergroundCeiling:0x408080, RaisedFloor:0x4B417D,
  SlabOnGrade:0x804000, FreestandingColumn:0x808080, EmbeddedColumn:0x80806E, Undefined:0x888888
};

PACE.scene = null; PACE.camera = null; PACE.renderer = null; PACE.controls = null;
PACE.modelGroup = null; PACE.stats = {};

PACE.init = function(container){
  const w = container.clientWidth, h = container.clientHeight;
  PACE.scene = new THREE.Scene();
  PACE.scene.background = new THREE.Color(0x1b1f24);

  PACE.camera = new THREE.PerspectiveCamera(45, w/h, 0.1, 100000);
  PACE.camera.position.set(60, 50, 80);

  PACE.renderer = new THREE.WebGLRenderer({ antialias:true });
  PACE.renderer.setSize(w, h);
  PACE.renderer.setPixelRatio(window.devicePixelRatio || 1);
  container.appendChild(PACE.renderer.domElement);

  PACE.controls = new THREE.OrbitControls(PACE.camera, PACE.renderer.domElement);
  PACE.controls.enableDamping = true; PACE.controls.dampingFactor = 0.1;

  PACE.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dir = new THREE.DirectionalLight(0xffffff, 0.5); dir.position.set(1,2,1); PACE.scene.add(dir);
  PACE.scene.add(new THREE.AxesHelper(20));

  window.addEventListener('resize', function(){
    const nw = container.clientWidth, nh = container.clientHeight;
    PACE.camera.aspect = nw/nh; PACE.camera.updateProjectionMatrix();
    PACE.renderer.setSize(nw, nh);
  });

  (function animate(){ requestAnimationFrame(animate); PACE.controls.update(); PACE.renderer.render(PACE.scene, PACE.camera); })();
};

/* XML -> jsobj: reuse the proven recursive converter (same algorithm as Ladybug GBX) */
PACE.xml2obj = function(node){
  const data = {};
  function add(name, value){
    if (data[name]){ if (data[name].constructor !== Array){ data[name] = [data[name]]; } data[name][data[name].length] = value; }
    else { data[name] = value; }
  }
  let i, cn;
  for (i=0; cn=node.attributes[i]; i++){ add(cn.name, cn.value); }
  for (i=0; cn=node.childNodes[i]; i++){
    if (cn.nodeType === 1){
      if (cn.childNodes.length === 1 && cn.firstChild.nodeType === 3){ add(cn.nodeName, cn.firstChild.nodeValue); }
      else { add(cn.nodeName, PACE.xml2obj(cn)); }
    }
  }
  return data;
};

PACE.vertsFromPolyLoop = function(polyloop){
  const pts = polyloop.CartesianPoint.map(cp => new THREE.Vector3().fromArray(cp.Coordinate.map(Number)));
  return pts;
};

/* Build a filled polygon mesh for a surface (planar, arbitrary orientation) with optional holes.
   Robust r97 approach: explicit orthonormal basis (u,v,n) + dot-product projection to 2D,
   then place the mesh with a matrix built from that basis. */
PACE.surfaceMesh = function(vertices, color, holes){
  // Newell's method for a stable normal (handles non-triangle, slightly non-planar loops)
  const n = new THREE.Vector3(0,0,0);
  for (let i=0;i<vertices.length;i++){
    const c = vertices[i], nx = vertices[(i+1)%vertices.length];
    n.x += (c.y - nx.y) * (c.z + nx.z);
    n.y += (c.z - nx.z) * (c.x + nx.x);
    n.z += (c.x - nx.x) * (c.y + nx.y);
  }
  if (n.lengthSq() === 0) throw new Error('degenerate surface normal');
  n.normalize();

  // build an orthonormal basis (u,v,n)
  const up = Math.abs(n.z) < 0.9 ? new THREE.Vector3(0,0,1) : new THREE.Vector3(1,0,0);
  const u = new THREE.Vector3().crossVectors(up, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  const origin = vertices[0].clone();

  const to2D = p => {
    const d = new THREE.Vector3().subVectors(p, origin);
    return new THREE.Vector2(d.dot(u), d.dot(v));
  };

  const shape = new THREE.Shape(vertices.map(to2D));
  if (holes && holes.length){
    shape.holes = holes.map(hv => new THREE.Path(hv.map(to2D)));
  }
  const geom = new THREE.ShapeGeometry(shape);

  const mat = new THREE.MeshPhongMaterial({ color:color, side:THREE.DoubleSide, opacity:0.85, transparent:true });
  const mesh = new THREE.Mesh(geom, mat);

  // place the 2D geometry back into 3D: columns u, v, n; translation origin
  const m = new THREE.Matrix4().makeBasis(u, v, n);
  m.setPosition(origin);
  mesh.applyMatrix(m);   // r97 uses applyMatrix (not applyMatrix4)
  mesh.matrixAutoUpdate = true;
  mesh.updateMatrixWorld(true);
  return mesh;
};

PACE.loadGbxmlText = function(text){
  const t0 = performance.now();
  if (PACE.modelGroup){ PACE.scene.remove(PACE.modelGroup); }
  PACE.modelGroup = new THREE.Group(); PACE.modelGroup.name = 'PACE.model';

  const xml = new DOMParser().parseFromString(text, 'text/xml');
  const perr = xml.getElementsByTagName('parsererror');
  if (perr.length){ throw new Error('XML parse error: ' + perr[0].textContent.slice(0,200)); }

  const obj = PACE.xml2obj(xml.documentElement);
  const campus = obj.Campus; if (!campus || !campus.Surface){ throw new Error('No Campus/Surface found'); }
  let surfaces = campus.Surface; if (!Array.isArray(surfaces)){ surfaces = [surfaces]; }

  const typeTally = {}; let openingCount = 0; const edgesMat = new THREE.LineBasicMaterial({ color:0xbbbbbb });

  for (const surf of surfaces){
    const stype = surf.surfaceType || 'Undefined';
    typeTally[stype] = (typeTally[stype]||0) + 1;
    const col = PACE.colors[stype] != null ? PACE.colors[stype] : PACE.colors.Undefined;

    let holes = [];
    let openings = surf.Opening;
    if (openings){
      openings = Array.isArray(openings) ? openings : [openings];
      for (const op of openings){
        openingCount++;
        if (op.PlanarGeometry && op.PlanarGeometry.PolyLoop){ holes.push(PACE.vertsFromPolyLoop(op.PlanarGeometry.PolyLoop)); }
      }
    }

    if (!surf.PlanarGeometry || !surf.PlanarGeometry.PolyLoop){ continue; }
    const verts = PACE.vertsFromPolyLoop(surf.PlanarGeometry.PolyLoop);
    if (verts.length < 3){ continue; }

    let mesh;
    try { mesh = PACE.surfaceMesh(verts, col, holes); }
    catch(e){ console.warn('surface build failed', surf.id, e); continue; }
    mesh.userData.surface = surf;
    PACE.modelGroup.add(mesh);

    // edges (geometry already baked to world space via applyMatrix -> no transform copy)
    const eg = new THREE.EdgesGeometry(mesh.geometry);
    const el = new THREE.LineSegments(eg, edgesMat);
    el.applyMatrix(mesh.matrix);
    PACE.modelGroup.add(el);
  }

  PACE.scene.add(PACE.modelGroup);
  PACE.frameModel();

  PACE.stats = { surfaces: surfaces.length, openings: openingCount, types: typeTally,
                 ms: Math.round(performance.now()-t0) };
  return PACE.stats;
};

PACE.frameModel = function(){
  const box = new THREE.Box3().setFromObject(PACE.modelGroup);
  if (box.isEmpty()){ return; }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.9 + 1;
  PACE.controls.target.copy(center);
  PACE.camera.position.set(center.x + radius, center.y + radius*0.8, center.z + radius);
  PACE.camera.near = radius/100; PACE.camera.far = radius*100; PACE.camera.updateProjectionMatrix();
  PACE.controls.update();
};

PACE.toggle = function(kind){
  if (!PACE.modelGroup) return;
  PACE.modelGroup.traverse(o => {
    if (kind==='surfaces' && o.isMesh){ o.visible = !o.visible; }
    if (kind==='edges' && o.isLineSegments){ o.visible = !o.visible; }
  });
};