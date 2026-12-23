/* =====================================================================
   Carte 3D du lycée Blaise Pascal (Colmar), style cartoon façon Blastouf
   ---------------------------------------------------------------------
   Module autonome, pour Three.js r128 (le même que Blastouf).

     const map = LyceeMap.build(THREE, scene, data, { outlines: true, shadows: true });
     map.group        // THREE.Group qui contient toute la carte
     map.colliders    // { polys:[{p,bb}], circles:[{x,y,r}], segs:[[ax,ay,bx,by]] } en mètres
     map.camBlockers  // meshes que la caméra ne doit pas traverser
     map.spawn        // {x, y, face} point de départ dans la cour
     map.zoneAt(x,y)  // nom de l'endroit (cour, galerie, rue…)
     map.update(dt, t, camera, player) // animations (drapeaux, eau) + arbres masqués près de la caméra
     map.drawMinimap(ctx, size, x, y, heading, radius)

   Repère des données (lycee.json) : x = est, y = nord, en mètres, origine au centre du lycée.
   En 3D : X = est, Y = hauteur, Z = -nord.
   ===================================================================== */
(function (root) {
  'use strict';

  function build(THREE, scene, D, opts) {
    opts = Object.assign({ outlines: true, shadows: true, maxAniso: 4 }, opts || {});
    const group = new THREE.Group(); group.name = 'LyceeBlaisePascal';
    scene.add(group);
    const colliders = { polys: [], circles: [], segs: [] };
    const camBlockers = [], animated = [], hideable = [];

    // ------------------------------------------------------------------
    //  Style : matériaux toon 3 niveaux + contours encre (coque inversée)
    // ------------------------------------------------------------------
    const GRAD = (() => {
      const d = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
      const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
      t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
    })();
    const MATC = new Map();
    function toon(col, o) {
      const k = col + (o ? JSON.stringify(o) : '');
      if (MATC.has(k)) return MATC.get(k);
      const m = new THREE.MeshToonMaterial(Object.assign({ color: new THREE.Color(col), gradientMap: GRAD }, o || {}));
      MATC.set(k, m); return m;
    }
    function toonMap(tex, o) { return new THREE.MeshToonMaterial(Object.assign({ map: tex, gradientMap: GRAD }, o || {})); }
    const INK = new THREE.MeshBasicMaterial({ color: 0x2b1d4f, side: THREE.BackSide }); INK.name = 'encre';
    function cvTex(w, h, draw, rep) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = opts.maxAniso;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]);
      return t;
    }
    const GEO = {
      box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 10, 7),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 14), cone: new THREE.ConeGeometry(1, 1, 12),
      cyl28: new THREE.CylinderGeometry(1, 1, 1, 28),
      disc: (() => { const g = new THREE.CylinderGeometry(1, 1, 1, 20); g.rotateX(Math.PI / 2); return g; })(),   // axe Z (hublots, logos)
      pier: (() => {   // pilier trapézoïdal (photo « pilier soutenant l'étage ») : étroit en bas, large en haut, côté extérieur en biais
        const g = new THREE.BoxGeometry(1, 1, 1), q = g.attributes.position;
        for (let i = 0; i < q.count; i++) if (q.getY(i) < 0) q.setZ(i, q.getZ(i) < 0 ? -0.5 : -0.05);
        g.computeVertexNormals(); return g;
      })(),
    };
    function addM(parent, geo, mat, pos, rot, scl, o) {
      const m = new THREE.Mesh(geo, typeof mat === 'string' ? toon(mat) : mat);
      if (pos) m.position.set(pos[0], pos[1], pos[2]); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); if (scl) m.scale.set(scl[0], scl[1], scl[2]);
      m.castShadow = opts.shadows && !(o && o.noShadow); m.receiveShadow = opts.shadows; parent.add(m);
      if (opts.outlines && !(o && o.noLine)) { const l = new THREE.Mesh(geo, INK); l.scale.setScalar((o && o.line) || 1.08); m.add(l); }
      return m;
    }
    // instances (beaucoup d'objets identiques) avec contour optionnel
    function instances(geo, mat, list, line, parent, mul) {   // mul : contour proportionnel (×line) au lieu de +line
      if (!list.length) return null;
      const perCol = mat === null;   // couleur par instance : un seul maillage pour toutes les couleurs
      const im = new THREE.InstancedMesh(geo, perCol ? toon('#ffffff') : typeof mat === 'string' ? toon(mat) : mat, list.length);
      if (perCol) { const c = new THREE.Color(); list.forEach((it, i) => im.setColorAt(i, c.set(it.col))); }
      const il = opts.outlines && line ? new THREE.InstancedMesh(geo, INK, list.length) : null;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
      list.forEach((it, i) => {
        e.set(0, it.ry || 0, 0); q.setFromEuler(e);
        v.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sz); m4.compose(v, q, s); im.setMatrixAt(i, m4);
        if (il) { if (mul) s.set(it.sx * line, it.sy * line, it.sz * line); else s.set(it.sx + line, it.sy + line, it.sz + line); m4.compose(v, q, s); il.setMatrixAt(i, m4); }
      });
      im.castShadow = im.receiveShadow = opts.shadows; (parent || group).add(im); if (il) (parent || group).add(il);
      im.userData.ink = il; return im;
    }

    // ------------------------------------------------------------------
    //  Géométrie 2D
    // ------------------------------------------------------------------
    const V2 = (p) => new THREE.Vector2(p[0], p[1]);
    const shapeOf = (poly) => new THREE.Shape(poly.map(V2));
    function flat(poly, mat, y) {
      const g = new THREE.ShapeGeometry(shapeOf(poly)); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, mat); m.position.y = y; m.receiveShadow = opts.shadows; group.add(m); return m;
    }
    function pip(x, y, p) {
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
      }
      return c;
    }
    function closestOnSeg(px, py, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      return [ax + dx * t, ay + dy * t];
    }
    function distPoly(x, y, p) {
      let best = Infinity;
      for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const c = closestOnSeg(x, y, a[0], a[1], b[0], b[1]); best = Math.min(best, Math.hypot(c[0] - x, c[1] - y)); }
      return best;
    }
    function distLine(x, y, pts) {
      let best = Infinity;
      for (let i = 1; i < pts.length; i++) { const c = closestOnSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); best = Math.min(best, Math.hypot(c[0] - x, c[1] - y)); }
      return best;
    }
    function bboxOf(p) {
      const a = [Infinity, Infinity, -Infinity, -Infinity];
      for (const q of p) { a[0] = Math.min(a[0], q[0]); a[1] = Math.min(a[1], q[1]); a[2] = Math.max(a[2], q[0]); a[3] = Math.max(a[3], q[1]); }
      return a;
    }
    function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function rectPoly(x, y, w, d, ang) {
      const c = Math.cos(ang), s = Math.sin(ang);
      return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
    }
    function circlePoly(x, y, r, n) { const p = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; p.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } return p; }
    function solid(p, extra) { colliders.polys.push(Object.assign({ p, bb: bboxOf(p) }, extra || {})); }
    // ruban posé au sol le long d'une polyligne
    function ribbon(pts, w, mat, y, off) {
      const pos = [], uv = [], idx = []; let acc = 0; off = off || 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        const nx = -dy, ny = dx, l = off + w / 2, r = off - w / 2;
        pos.push(pts[i][0] + nx * l, y, -(pts[i][1] + ny * l), pts[i][0] + nx * r, y, -(pts[i][1] + ny * r));
        uv.push(acc / 4, 0, acc / 4, w / 4);
        if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = opts.shadows; group.add(m); return m;
    }
    function offsetLine(pts, off) {
      return pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1;
        return [p[0] - dy / L * off, p[1] + dx / L * off];
      });
    }
    // points régulièrement espacés le long d'une polyligne (avec direction)
    function along(pts, step, start) {
      const out = []; let acc = 0, next = start || step / 2;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (next <= acc + L) { const t = (next - acc) / L; out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L }); next += step; }
        acc += L;
      }
      return out;
    }

    // ------------------------------------------------------------------
    //  Textures dessinées par le code (comme Blastouf)
    // ------------------------------------------------------------------
    const BAY = 3.4, FLOOR = 3.25, RDC = 3.6;
    function bandTex(clad, rib, glass, frame, blind) {   // bardage nervuré horizontal + bandeau de fenêtres à stores (photos)
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = clad; g.fillRect(0, 0, w, h);
        g.fillStyle = rib; for (let y = 2; y < h; y += 6) g.fillRect(0, y, w, 2);
        g.fillStyle = frame; g.fillRect(0, 22, w, 52);
        g.fillStyle = glass; g.fillRect(0, 26, w, 44);
        if (blind !== false) {   // stores gris clair à moitié baissés, différents d'une fenêtre à l'autre
          for (const [x0, d] of [[5, 18], [47, 10], [90, 26]]) { g.fillStyle = blind || '#e3e2ea'; g.fillRect(x0, 26, 37, d); g.fillStyle = '#00000014'; for (let y = 29; y < 26 + d; y += 4) g.fillRect(x0, y, 37, 1); }
        }
        g.fillStyle = '#ffffff50'; for (const x0 of [14, 56, 98]) { g.beginPath(); g.moveTo(x0, 68); g.lineTo(x0 + 12, 46); g.lineTo(x0 + 19, 46); g.lineTo(x0 + 7, 68); g.fill(); }
        g.fillStyle = frame; for (const x of [0, 42, 85]) g.fillRect(x, 22, 5, 52);
        g.fillStyle = '#00000020'; g.fillRect(0, 70, w, 4);
      });
    }
    function cladTex(clad, rib) {                // pignon plein (bardage sans fenêtres)
      return cvTex(64, 64, (g, w, h) => { g.fillStyle = clad; g.fillRect(0, 0, w, h); g.fillStyle = rib; for (let y = 1; y < h; y += 3) g.fillRect(0, y, w, 1); });
    }
    function granitoTex(win) {                  // béton gravillonné beige (socle côté route, piliers), fenêtres à panneaux sombres
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#ddd1bb'; g.fillRect(0, 0, w, h); const r = rng(17);
        for (let i = 0; i < 700; i++) { g.fillStyle = ['#c4b79f', '#efe6d4', '#b3a68e', '#d2c4aa'][Math.floor(r() * 4)]; g.fillRect(r() * w, r() * h, 1.5 + r() * 2, 1.5 + r() * 2); }
        if (win) {
          g.fillStyle = '#7a7d8f'; g.fillRect(14, 34, 100, 70);
          g.fillStyle = '#4f5368'; g.fillRect(18, 38, 44, 62); g.fillStyle = '#9fc4e0'; g.fillRect(66, 38, 44, 62);
          g.fillStyle = '#ffffff55'; g.beginPath(); g.moveTo(72, 96); g.lineTo(88, 44); g.lineTo(96, 44); g.lineTo(80, 96); g.fill();
          g.fillStyle = '#00000022'; g.fillRect(0, 0, 3, h);
        }
      });
    }
    function woodTex() {                         // lames de mélèze horizontales + bandeau vitré haut (gymnase 2011)
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#dfae7f'; g.fillRect(0, 0, w, h); const r = rng(29);
        for (let y = 0; y < h; y += 4) { g.fillStyle = ['#d39c6b', '#e8bb8d', '#c98f5f', '#dca677'][Math.floor(r() * 4)]; g.fillRect(0, y, w, 3); }
        g.fillStyle = '#8d90a6'; g.fillRect(0, 6, w, 18); g.fillStyle = '#ffe6a8'; g.fillRect(0, 9, w, 12);   // bandeau vitré éclairé
        g.fillStyle = '#8d90a6'; for (let x = 0; x < w; x += 32) g.fillRect(x, 6, 3, 18);
      });
    }
    function woodTex2(h) {                       // lames de bois + deux rangées de fenêtres (rez-de-chaussée et 1er étage)
      return cvTex(128, 128, (g, w, hh) => {
        const Y = (m) => (h - m) / h * hh;
        g.fillStyle = '#dfae7f'; g.fillRect(0, 0, w, hh); const r = rng(29);
        for (let y = 0; y < hh; y += 4) { g.fillStyle = ['#d39c6b', '#e8bb8d', '#c98f5f', '#dca677'][Math.floor(r() * 4)]; g.fillRect(0, y, w, 3); }
        for (const [m0, m1] of [[1.0, 3.0], [4.6, 6.6]]) {
          g.fillStyle = '#8d90a6'; g.fillRect(0, Y(m1) - 3, w, Y(m0) - Y(m1) + 6); g.fillStyle = '#a9cdea'; g.fillRect(0, Y(m1), w, Y(m0) - Y(m1));
          g.fillStyle = '#ffffff60'; g.fillRect(10, Y(m1) + 3, 8, Y(m0) - Y(m1) - 6); g.fillStyle = '#8d90a6'; for (let x = 0; x < w; x += 32) g.fillRect(x, Y(m1), 3, Y(m0) - Y(m1));
        }
      });
    }
    function pavTex() {                          // pavillon vitré à cadres blancs (demi-pension)
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#f6f5f8'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#a9cdea'; g.fillRect(6, 30, 52, 84); g.fillRect(70, 30, 52, 84);
        g.fillStyle = '#ffffff70'; g.beginPath(); g.moveTo(12, 110); g.lineTo(34, 36); g.lineTo(44, 36); g.lineTo(22, 110); g.fill();
        g.fillStyle = '#d9d7e0'; g.fillRect(0, 22, w, 4); g.fillRect(0, 114, w, 14);
      });
    }
    function whiteTex() {                        // enduit blanc + fenêtres (tour arrondie)
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#9a9cb0'; g.fillRect(40, 30, 48, 64); g.fillStyle = '#a9cdea'; g.fillRect(44, 34, 40, 56);
        g.fillStyle = '#ffffff70'; g.fillRect(48, 38, 8, 40); g.fillStyle = '#9a9cb0'; g.fillRect(62, 34, 4, 56);
      });
    }
    function railTex() {                         // garde-corps de toiture (alpha)
      const t = cvTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#e9eaf1'; g.fillRect(0, 0, w, 6); g.fillRect(0, 34, w, 3); for (let x = 2; x < w; x += 8) g.fillRect(x, 0, 2, h); });
      return t;
    }
    function panelTex(wall, glass, frame) {      // bardage lisse + hautes fenêtres (gymnase, ateliers)
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = wall; g.fillRect(0, 0, w, h);
        g.fillStyle = '#00000012'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 2);
        g.fillStyle = frame; g.fillRect(8, 10, 112, 34); g.fillStyle = glass; g.fillRect(12, 14, 104, 26);
        g.fillStyle = '#ffffff60'; g.beginPath(); g.moveTo(20, 38); g.lineTo(32, 16); g.lineTo(40, 16); g.lineTo(28, 38); g.fill();
        g.fillStyle = frame; g.fillRect(62, 10, 4, 34);
      });
    }
    function rdcTex() {
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#9fc4e0'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff55'; g.beginPath(); g.moveTo(8, 118); g.lineTo(40, 20); g.lineTo(56, 20); g.lineTo(24, 118); g.fill();
        g.fillStyle = '#8d90a6'; g.fillRect(0, 0, w, 14); g.fillRect(0, 118, w, 10);
        for (const x of [0, 64]) g.fillRect(x, 0, 6, h);
        g.fillRect(0, 40, w, 4);
      });
    }
    function noiseTex(col, n, seed, a, b) {
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = col; g.fillRect(0, 0, w, h); const r = rng(seed || 3);
        for (let i = 0; i < n; i++) { g.fillStyle = r() < .5 ? (a || '#00000012') : (b || '#ffffff26'); g.fillRect(r() * w, r() * h, 2 + r() * 2, 2); }
      });
    }
    function towerTex() {
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = '#e8dcc2'; g.fillRect(0, 0, w, h); const r = rng(3);
        for (let i = 0; i < 160; i++) { g.fillStyle = r() < .5 ? '#00000010' : '#ffffff30'; g.fillRect(r() * w, r() * h, 3, 2); }
        g.fillStyle = '#00000026'; g.fillRect(0, 0, w, 3); g.fillRect(0, 64, w, 3);
      });
    }
    function greenRoofTex() {                     // toit végétalisé : sédums verts et rouges + feuille (vue aérienne)
      return cvTex(256, 256, (g, w, h) => {
        g.fillStyle = '#8fbf5a'; g.fillRect(0, 0, w, h); const r = rng(21);
        for (let i = 0; i < 900; i++) { g.fillStyle = ['#a8463e', '#c2564b', '#6fa848', '#9bcf64'][Math.floor(r() * 4)]; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 4, 0, 7); g.fill(); }
      });
    }
    function houseTex(wall) {
      return cvTex(128, 128, (g, w, h) => {
        g.fillStyle = wall; g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff'; g.fillRect(34, 34, 60, 62); g.fillStyle = '#8fc6ee'; g.fillRect(40, 40, 48, 50);
        g.fillStyle = '#ffffff80'; g.fillRect(44, 44, 10, 30); g.fillStyle = '#6b4b8a'; g.fillRect(28, 34, 6, 62); g.fillRect(94, 34, 6, 62); // volets
        g.fillStyle = '#00000018'; g.fillRect(0, 0, w, 6);
      });
    }
    function damier(c1, c2, cells, line) {
      return cvTex(128, 128, (g, w, h) => {
        const s = w / cells; g.fillStyle = c1; g.fillRect(0, 0, w, h); g.fillStyle = c2;
        for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) if ((x + y) % 2) g.fillRect(x * s, y * s, s, s);
        if (line) { g.strokeStyle = line; g.lineWidth = 2; for (let i = 0; i <= cells; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); } }
      });
    }
    function sign2(tex, w, h) {   // deux faces, pour que le texte ne soit jamais à l'envers
      const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ map: tex }), geo = new THREE.PlaneGeometry(w, h);
      const f = new THREE.Mesh(geo, mat), bk = new THREE.Mesh(geo, mat); bk.rotation.y = Math.PI; g.add(f, bk); return g;
    }
    function textTex(lines, w, h, bg, fg, border, font) {
      const t = cvTex(w, h, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        if (border) { g.strokeStyle = border; g.lineWidth = Math.max(4, h * 0.07); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth); }
        g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
        lines.forEach((l, i) => { g.font = (i ? 0.7 : 1) * (font || h * 0.55 / lines.length) + 'px "Lilita One", Nunito, sans-serif'; g.fillText(l, w / 2, h * (i + 0.55) / lines.length); });
      });
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    }

    // ------------------------------------------------------------------
    //  Sol : herbe, cour en enrobé, pelouses, allée, parkings, rues, eau
    // ------------------------------------------------------------------
    const grass = damier('#a6dc7a', '#9bd36c', 4); grass.repeat.set(1 / 8, 1 / 8);
    {
      const S = 1400, g = new THREE.PlaneGeometry(S, S); g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * S, uv.getY(i) * S);
      const m = new THREE.Mesh(g, toonMap(grass)); m.receiveShadow = opts.shadows; m.name = 'herbe'; group.add(m);
    }
    const asphalt = noiseTex('#bdbacb', 500, 11); asphalt.repeat.set(1 / 6, 1 / 6);
    flat(D.school, toonMap(asphalt), 0.03).name = 'cour';

    // pelouses de la cour (tracées sur la vue aérienne) avec bordure
    const lawnTex = damier('#9fd66f', '#95cd64', 4); lawnTex.repeat.set(1 / 4, 1 / 4);
    const matLawn = toonMap(lawnTex), matCurb = toon('#efeaf6');
    for (const l of D.lawns) {
      flat(l, matLawn, 0.11);
      const loop = l.concat([l[0]]);
      ribbon(loop, 0.3, matCurb, 0.13);
    }
    // allée pavée qui traverse la cour
    const paveTex = damier('#efe4cf', '#e4d6bb', 4, '#00000012'); paveTex.repeat.set(1, 1);
    for (const p of D.paths) ribbon(p, 3.2, toonMap(paveTex, { side: THREE.DoubleSide }), 0.06);

    // rues
    const ROADW = { primary: 10, secondary: 9, tertiary: 7.5, residential: 6, unclassified: 6, living_street: 5, service: 4, unknown: 4, footway: 2.2, cycleway: 2.6, path: 1.8, steps: 2, pedestrian: 4 };
    const matRoad = toon('#a39fbd', { side: THREE.DoubleSide }), matWalk = toon('#ddd5ea', { side: THREE.DoubleSide }), matCycle = toon('#f3a6a6', { side: THREE.DoubleSide }), matWhite = toon('#ffffff', { side: THREE.DoubleSide });
    const bigRoads = [];
    for (const r of D.roads) {
      const inside = r.p.every(([x, y]) => pip(x, y, D.school));
      if (inside && r.c !== 'footway') continue;
      const w = ROADW[r.c] || 4, big = w >= 6;
      if (big) { ribbon(r.p, w + 3.4, matWalk, 0.05); bigRoads.push(r); }
      ribbon(r.p, w, r.c === 'cycleway' ? matCycle : (r.c === 'footway' || r.c === 'path') ? matWalk : matRoad, big ? 0.08 : 0.065);
      if (big) {   // pointillés au milieu, bordures de trottoir
        for (const s of along(r.p, 6, 3)) ribbon([[s.x - s.dx * 1.5, s.y - s.dy * 1.5], [s.x + s.dx * 1.5, s.y + s.dy * 1.5]], 0.22, matWhite, 0.09);
      }
    }
    // passages piétons : bandes blanches perpendiculaires à la rue la plus proche
    for (const [cx, cy] of D.crossings) {
      let best = null;
      for (const r of bigRoads) for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], c = closestOnSeg(cx, cy, a[0], a[1], b[0], b[1]), d = Math.hypot(c[0] - cx, c[1] - cy);
        if (!best || d < best.d) best = { d, c, dx: b[0] - a[0], dy: b[1] - a[1], w: ROADW[r.c] };
      }
      if (!best || best.d > 6) continue;
      const L = Math.hypot(best.dx, best.dy), ux = best.dx / L, uy = best.dy / L;
      for (let k = -2; k <= 2; k++) {
        const x = best.c[0] + ux * k * 1.0, y = best.c[1] + uy * k * 1.0;
        ribbon([[x - uy * best.w / 2, y + ux * best.w / 2], [x + uy * best.w / 2, y - ux * best.w / 2]], 0.5, matWhite, 0.095);
      }
    }
    // voie ferrée
    for (const rl of D.rails) {
      ribbon(rl, 4, toon('#c7b9a6', { side: THREE.DoubleSide }), 0.05);
      for (const s of along(rl, 0.9, 0.3)) ribbon([[s.x - s.dy * 1.2, s.y + s.dx * 1.2], [s.x + s.dy * 1.2, s.y - s.dx * 1.2]], 0.25, toon('#8a6a50', { side: THREE.DoubleSide }), 0.1);
      for (const off of [-0.72, 0.72]) ribbon(offsetLine(rl, off), 0.14, toon('#6b5e8a', { side: THREE.DoubleSide }), 0.16);
    }
    // le Muhlbach : eau animée entre deux berges
    const waterTex = cvTex(128, 128, (g, w, h) => {
      g.fillStyle = '#5cc6ff'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffffff90'; g.lineWidth = 4;
      for (let i = 0; i < 6; i++) { g.beginPath(); const y = 10 + i * 21; g.moveTo(0, y); g.bezierCurveTo(30, y - 6, 60, y + 6, 128, y); g.stroke(); }
    });
    const matWater = toonMap(waterTex, { side: THREE.DoubleSide, emissive: new THREE.Color('#1a6ea0'), emissiveIntensity: 0.25 });
    animated.push((dt, t) => { waterTex.offset.x = -t * 0.12; });
    for (const w of D.water) {
      ribbon(w.p, 6.4, toon('#8fbf62', { side: THREE.DoubleSide }), 0.07);     // berges en herbe
      ribbon(w.p, 4.4, toon('#6b5e8a', { side: THREE.DoubleSide }), 0.085);    // bord en pierre
      ribbon(w.p, 3.6, matWater, 0.1).name = 'eau';
    }
    // ponts
    for (const b of D.bridges) {
      const a = b[0], c = b[b.length - 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]) + 4, ang = Math.atan2(c[1] - a[1], c[0] - a[0]);
      const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
      addM(group, GEO.box, '#e2d6c0', [mx, 0.25, -my], [0, ang, 0], [L, 0.3, 3]);
      for (const s of [-1.45, 1.45]) addM(group, GEO.box, '#5b4a8f', [mx - Math.sin(ang) * s, 0.75, -(my + Math.cos(ang) * s)], [0, ang, 0], [L, 0.1, 0.1], { noLine: true });
    }
    // parkings : enrobé foncé, places marquées, voitures cartoon
    const matPark = toonMap(noiseTex('#9e9ab3', 400, 5)); matPark.map.repeat.set(1 / 6, 1 / 6);
    const carCols = ['#ff5fa2', '#5cc6ff', '#ffd23f', '#9be564', '#ffffff', '#ff8a3d', '#c3a6ff'];
    const rc = rng(77), cars = [];
    for (const pk of D.parkings) {
      flat(pk.p, matPark, 0.055);
      const bb = bboxOf(pk.p);
      // places alignées sur l'arête la plus longue
      let best = null; for (let i = 0; i < pk.p.length; i++) { const a = pk.p[i], b = pk.p[(i + 1) % pk.p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!best || L > best.L) best = { L, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; }
      const ux = Math.cos(best.ang), uy = Math.sin(best.ang), cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
      const span = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]);
      for (let row = -span; row < span; row += 13) for (let k = -span; k < span; k += 2.6) {
        for (const side of [-2.6, 2.6]) {
          const x = cx + ux * k - uy * (row + side), y = cy + uy * k + ux * (row + side);
          if (!pip(x, y, pk.p) || distPoly(x, y, pk.p) < 2.6) continue;
          ribbon([[x - uy * 2.4 + ux * 1.3, y + ux * 2.4 + uy * 1.3], [x + uy * 2.4 + ux * 1.3, y - ux * 2.4 + uy * 1.3]], 0.14, matWhite, 0.065);
          if (rc() < 0.6) cars.push({ x, y, ang: best.ang + Math.PI / 2, col: carCols[Math.floor(rc() * carCols.length)] });
        }
      }
    }
    function car(c) {
      const g = new THREE.Group(); g.position.set(c.x, 0, -c.y); g.rotation.y = c.ang;
      addM(g, GEO.box, c.col, [0, 0.6, 0], null, [4, 0.8, 1.8], { line: 1.05 });
      addM(g, GEO.box, '#bfe6ff', [-0.2, 1.25, 0], null, [2.2, 0.6, 1.6], { line: 1.05 });
      for (const sx of [-1.3, 1.3]) for (const sz of [-0.85, 0.85]) addM(g, GEO.cyl, '#2b1d4f', [sx, 0.35, sz], [Math.PI / 2, 0, 0], [0.35, 0.25, 0.35], { noLine: true });
      group.add(g); solid(rectPoly(c.x, c.y, 4.1, 1.9, c.ang));
    }
    cars.forEach(car);

    // ------------------------------------------------------------------
    //  Bâtiments
    // ------------------------------------------------------------------
    function wallsGeo(poly, h, y0, fh, keep) {
      const pos = [], uv = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (keep && !keep(a, b, i)) continue;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), half = len / BAY / 2, u0 = 0.5 - half, u1 = 0.5 + half, v1 = (h - y0) / fh;
        pos.push(a[0], y0, -a[1], b[0], y0, -b[1], b[0], h, -b[1], a[0], y0, -a[1], b[0], h, -b[1], a[0], h, -a[1]);
        uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals(); return g;
    }
    function inkShell(poly, h, y0) {
      if (!opts.outlines) return;
      const g = new THREE.ExtrudeGeometry(shapeOf(poly), { depth: h + 0.1 - y0, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, INK); m.position.y = y0; group.add(m);
    }
    const matPost = toon('#9a9cb0'), matSoffit = toon('#d9d4e3', { side: THREE.DoubleSide });
    const roofCol = (c) => { const t = noiseTex(c, 260, 7); t.repeat.set(1 / 5, 1 / 5); return toonMap(t); };
    // couleurs relevées sur les photos (adoucies façon cartoon)
    const RED = '#d8613f', RIB = '#bc4e33';
    const greenRoof = (() => { const t = greenRoofTex(); t.repeat.set(1 / 12, 1 / 12); return toonMap(t); })();
    const LOOKS = {
      band:     { wall: toonMap(bandTex(RED, RIB, '#a9cdea', '#8d90a6')), roof: roofCol('#c9c4d6'), fh: FLOOR },
      ouest:    { wall: toonMap(bandTex(RED, RIB, '#a9cdea', '#8d90a6')), roof: roofCol('#c9c4d6'), fh: FLOOR },
      socle:    { wall: toonMap(granitoTex(true)), roof: roofCol('#a9a4b8'), fh: 4.2 },
      annexe:   { wall: toonMap(granitoTex(true)), roof: roofCol('#a9a4b8'), fh: 4.2 },
      informatique: { wall: toonMap(woodTex2(7.6)), roof: roofCol('#8a8698'), fh: 7.6 },
      ateliers: { wall: toonMap(panelTex('#e8e1d2', '#a9cdea', '#8d90a6')), roof: roofCol('#bdb8c8'), fh: 6.5 },
      pavillon: { wall: toonMap(pavTex()), roof: greenRoof, fh: 4.5 },
      vegetal:  { wall: toonMap(pavTex()), roof: greenRoof, fh: 4.5 },
      blanc:    { wall: toonMap(whiteTex()), roof: roofCol('#dcd8e4'), fh: FLOOR },
      gymvoute: { wall: toonMap(panelTex('#eef0f4', '#a9cdea', '#9a9cb0')), roof: roofCol('#d4d2dc'), fh: 4.6 },
      petit:    { wall: toonMap(bandTex('#e88a68', '#cf6e50', '#a9cdea', '#8d90a6', false)), roof: roofCol('#c9c4d6'), fh: FLOOR },
      logement: { wall: toonMap(houseTex('#f3e3c7')), roof: roofCol('#c9c4d6'), fh: 3.0 },
    };
    const matRdc = toonMap(rdcTex()), matClad = toonMap(cladTex(RED, RIB));
    const matBlue = toonMap(bandTex('#56628f', '#4a5580', '#a9cdea', '#8d90a6'));
    const matGranito = toonMap(granitoTex(true)), matGranitoPlain = toonMap(granitoTex(false));
    const matOrange = toon('#f28c3a'), matCoping = toon('#eceaf2'), matPostW = toon('#f1eff4');
    const railT = railTex(); const matRail = toonMap(railT, { transparent: false, alphaTest: 0.5, side: THREE.DoubleSide });
    const edgeN = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, L]; };
    // pignons pleins à hublots : extrémité ouest de la barre, deux bouts de l'internat (photos rue du Pont-Rouge)
    function isGable(b, a, c) {
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]), mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
      if (b.kind === 'band') return mx < -74;
      if (b.kind === 'ouest') return L < 12.5 && (my > 42 || my < -33);
      return false;
    }
    // façade nord de la barre : socle d'un niveau en béton gravillonné + bandeau orange (photo route d'Ingersheim)
    const isPlinth = (b, a, c) => b.kind === 'band' && edgeN(a, c)[1] > 0.85;
    const portholes = [], portholeHoles = [];
    function addPortholes(a, c, y0, y1) {
      const [nx, ny, L] = edgeN(a, c); if (L < 3.5) return;
      const cols = Math.max(1, Math.floor(L / 3.4)), ry = Math.atan2(nx, -ny);
      let row = 0;
      for (let y = y0 + 1.7; y < y1 - 1.2; y += FLOOR, row++) for (let k = 0; k < cols; k++) {
        if ((k + row) % 2) continue;   // hublots en quinconce
        const t = (k + 0.5) / cols, x = a[0] + (c[0] - a[0]) * t, yy = a[1] + (c[1] - a[1]) * t;
        portholes.push({ x: x + nx * 0.04, y, z: -(yy + ny * 0.04), sx: 0.62, sy: 0.62, sz: 0.1, ry });
        portholeHoles.push({ x: x + nx * 0.08, y, z: -(yy + ny * 0.08), sx: 0.46, sy: 0.46, sz: 0.1, ry });
      }
    }
    function preau(b) {   // auvent / passage couvert : toit plat à rive rouge sur poteaux blancs, on passe dessous
      const geo = new THREE.ExtrudeGeometry(shapeOf(b.p), { depth: 0.55, bevelEnabled: false }); geo.rotateX(-Math.PI / 2);
      const roof = new THREE.Mesh(geo, [roofCol('#b9b4c6'), matClad]); roof.position.y = b.h; roof.castShadow = roof.receiveShadow = opts.shadows; roof.name = b.name || 'preau'; group.add(roof);
      flat(b.p, matSoffit, b.h - 0.01); inkShell(b.o, b.h + 0.55, b.h - 0.12); camBlockers.push(roof);
      const others = D.buildings.filter(q => q !== b && q.kind !== 'preau'), pts = [];
      for (let i = 0; i < b.p.length; i++) {
        const a = b.p[i], c = b.p[(i + 1) % b.p.length], [nx, ny, L] = edgeN(a, c);
        const n = Math.max(1, Math.round(L / 6));
        for (let k = 0; k <= n; k++) {
          const x = a[0] + (c[0] - a[0]) * k / n - nx * 0.5, y = a[1] + (c[1] - a[1]) * k / n - ny * 0.5;
          if (others.some(q => pip(x, y, q.p) || distPoly(x, y, q.p) < 1.2) || pts.some(p => Math.hypot(p.x - x, p.z + y) < 2.5)) continue;
          pts.push({ x, y: b.h / 2, z: -y, sx: 0.2, sy: b.h, sz: 0.2 }); colliders.circles.push({ x, y, r: 0.24 });
        }
      }
      instances(GEO.cyl, matPostW, pts, 0.06);
    }
    function vault(b) {   // voûte en berceau métallique (gymnase rue du Pont-Rouge)
      const R0 = minRect(b.p), L = R0.u1 - R0.u0, W = R0.v1 - R0.v0;
      const long = L >= W, len = (long ? L : W) - 2, wid = (long ? W : L) - 1.5, rise = Math.min(3, wid * 0.16);
      const Rr = (wid * wid / 4 + rise * rise) / (2 * rise), sh = new THREE.Shape(), n = 20;
      const th = Math.asin((wid / 2) / Rr);
      sh.moveTo(-wid / 2, 0); for (let i = 0; i <= n; i++) { const t = -th + 2 * th * i / n; sh.lineTo(Math.sin(t) * Rr, Math.cos(t) * Rr - (Rr - rise)); } sh.lineTo(-wid / 2, 0);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 4 }); geo.translate(0, 0, -len / 2);
      const m = new THREE.Mesh(geo, toon('#dfe4ec')), cu = (R0.u0 + R0.u1) / 2, cv = (R0.v0 + R0.v1) / 2;
      const cx = cu * R0.c - cv * R0.s, cy = cu * R0.s + cv * R0.c;
      // l'extrusion suit Z local ; on l'aligne sur le grand côté
      const ang = long ? R0.ang : R0.ang + Math.PI / 2; m.rotation.y = Math.atan2(Math.cos(ang), -Math.sin(ang));
      m.position.set(cx, b.h, -cy); m.castShadow = opts.shadows; m.name = 'voute'; group.add(m); camBlockers.push(m);
      if (opts.outlines) { const l = new THREE.Mesh(geo, INK); l.scale.set(1.02, 1.05, 1.01); m.add(l); }
      // nervures
      const ribs = []; for (let z = -len / 2 + 1; z < len / 2; z += 2.2) ribs.push(z);
      const rg = new THREE.TorusGeometry(Rr, 0.06, 4, 24, 2 * th); rg.rotateZ(Math.PI / 2 - th); rg.translate(0, -(Rr - rise), 0);
      for (const z of ribs) { const r = new THREE.Mesh(rg, toon('#b9bfcb')); r.position.z = z; m.add(r); }
    }
    function building(b) {
      if (b.kind === 'preau') return preau(b);
      const look = LOOKS[b.kind] || LOOKS.petit, arcade = !!b.in, y0 = arcade ? RDC : 0;
      const intr = INT[b.kind] && INT[b.kind]._doors ? INT[b.kind] : null;   // bâtiment où l'on peut entrer
      const special = b.kind === 'band' || b.kind === 'ouest';
      const blueTop = b.kind === 'ouest' ? RDC + FLOOR : y0;
      const cutP = intr && !arcade ? cutPoly(b.p, intr._doors) : null;
      const bar = intr ? barOf(b) : null, realBand = !!(bar && bar.on);   // barre avec étages : vraies fenêtres
      const roof = flat(b.p, look.roof, b.h); roof.castShadow = opts.shadows; camBlockers.push(roof);
      if (cutP && b.kind === 'pavillon') pavFacade(b, cutP);
      else if (!realBand) {
        const walls = new THREE.Mesh(cutP ? segsGeo(cutP, b.h, 0, look.fh) : wallsGeo(b.p, b.h, blueTop, look.fh, special ? (a, c) => !isGable(b, a, c) : null), look.wall);
        walls.castShadow = walls.receiveShadow = opts.shadows; walls.name = b.name || b.kind; group.add(walls); camBlockers.push(walls);
      }
      if (special) {
        const gab = new THREE.Mesh(wallsGeo(b.p, b.h, y0, 1, (a, c) => isGable(b, a, c)), matClad); gab.castShadow = gab.receiveShadow = opts.shadows; group.add(gab); camBlockers.push(gab);
        for (let i = 0; i < b.p.length; i++) { const a = b.p[i], c = b.p[(i + 1) % b.p.length]; if (isGable(b, a, c)) addPortholes(a, c, y0, b.h); }
        if (b.kind === 'ouest' && !realBand) { const bl = new THREE.Mesh(wallsGeo(b.p, blueTop, y0, FLOOR, (a, c) => !isGable(b, a, c)), matBlue); bl.castShadow = bl.receiveShadow = opts.shadows; group.add(bl); camBlockers.push(bl); }
        // couvertine claire + garde-corps de toiture (photos)
        const cop = new THREE.Mesh(wallsGeo(b.o, b.h + 0.35, b.h - (b.kind === 'ouest' ? 0.7 : 0.35), 1), matCoping); group.add(cop);
        const rail = new THREE.Mesh(wallsGeo(b.p, b.h + 1.35, b.h + 0.35, 1.0), matRail); group.add(rail);
      }
      if (b.kind === 'socle' || b.kind === 'annexe') { const f = new THREE.Mesh(wallsGeo(b.o, b.h + 0.15, b.h - 0.55, 1), matOrange); group.add(f); }
      if (b.kind === 'pavillon' || b.kind === 'vegetal') { const f = new THREE.Mesh(wallsGeo(b.o, b.h + 0.25, b.h - 0.5, 1), toon('#ffffff')); group.add(f); }
      if (b.kind === 'gymvoute') vault(b);
      if (b.kind === 'informatique') { const f = new THREE.Mesh(wallsGeo(b.o, b.h + 0.2, b.h - 0.3, 1), toon('#c98f5f')); group.add(f); }
      if (arcade) {   // rez-de-chaussée vitré en retrait, étages sur poteaux
        const cutIn = intr ? cutPoly(b.in, intr._doors) : null;
        if (realBand) {
          bandFacade(b, cutIn, bar);
          for (const [p, q] of cutIn) colliders.segs.push([p[0], p[1], q[0], q[1], 0, RDC]);
        } else {
          const rdc = new THREE.Mesh(cutIn ? segsGeo(cutIn, RDC, 0, RDC) : wallsGeo(b.in, RDC, 0, RDC), matRdc); rdc.castShadow = rdc.receiveShadow = opts.shadows; group.add(rdc);
          if (cutIn) { rdc.receiveShadow = false; for (const [p, q] of cutIn) colliders.segs.push([p[0], p[1], q[0], q[1], 0, RDC]); }
          const soffit = flat(b.p, matSoffit, RDC); soffit.castShadow = opts.shadows;
          inkShell(b.o, b.h, RDC - 0.12); if (!cutIn) inkShell(b.io, RDC, 0);
          camBlockers.push(rdc, soffit);
        }
        const pts = [], piers = b.kind === 'ouest';
        for (let i = 0; i < b.p.length; i++) {
          const a = b.p[i], c = b.p[(i + 1) % b.p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (L < 2) continue;
          if (isPlinth(b, a, c)) {   // socle plein au nu de la façade (avec la porte côté route si le hall y débouche)
            let parts = [[a, c]];
            const nd = intr && intr._northDoor;
            if (nd) {
              const ux = (c[0] - a[0]) / L, uy = (c[1] - a[1]) / L, t = (nd[0] - a[0]) * ux + (nd[1] - a[1]) * uy, dn = Math.abs((nd[0] - a[0]) * uy - (nd[1] - a[1]) * ux);
              if (t > 2 && t < L - 2 && dn < 8) {
                const P = (tt) => [a[0] + ux * tt, a[1] + uy * tt];
                parts = [[a, P(t - 1.6)], [P(t + 1.6), c]];
                const lt = new THREE.Mesh(wallsGeo([P(t - 1.6), P(t + 1.6)], RDC, 2.6, 1, (q, r, k) => k === 0), matGranito); group.add(lt);
                // petit sas : deux murets entre la vitrine et la porte
                const [nx2, ny2] = edgeN(a, c);
                for (const tt of [t - 1.6, t + 1.6]) { const o = P(tt); const back = [o[0] - nx2 * (dn + 0.2), o[1] - ny2 * (dn + 0.2)]; colliders.segs.push([o[0], o[1], back[0], back[1]]); const w = new THREE.Mesh(wallsGeo([back, o], RDC, 0, RDC, (q, r, k) => true), matGranito); group.add(w); }
              }
            }
            for (const [pa, pc] of parts) {
              const pl = new THREE.Mesh(wallsGeo([pa, pc], RDC, 0, RDC, (q, r, k) => k === 0), matGranito); pl.castShadow = pl.receiveShadow = opts.shadows; group.add(pl); camBlockers.push(pl);
              colliders.segs.push([pa[0], pa[1], pc[0], pc[1]]);
            }
            const fa = new THREE.Mesh(wallsGeo([a, c].map(q => [q[0] + edgeN(a, c)[0] * 0.12, q[1] + edgeN(a, c)[1] * 0.12]), RDC + 0.05, RDC - 0.5, 1, (q, r, k) => k === 0), matOrange); group.add(fa);
            continue;
          }
          const nx = -(c[1] - a[1]) / L, ny = (c[0] - a[0]) / L, n = Math.max(1, Math.round(L / (piers ? 5.5 : 6.5)));
          for (let k = 0; k < n; k++) {
            const x = a[0] + (c[0] - a[0]) * k / n + nx * 0.45, y = a[1] + (c[1] - a[1]) * k / n + ny * 0.45;
            if (pip(x, y, b.in) || distPoly(x, y, b.in) < 0.5) continue; // poteau noyé dans le vitrage : inutile
            if (piers) pts.push({ x: x - nx * 0.2, y: RDC / 2, z: -(y - ny * 0.2), sx: 0.5, sy: RDC, sz: 1.5, ry: Math.atan2(-nx, ny) });
            else pts.push({ x, y: RDC / 2, z: -y, sx: 0.24, sy: RDC, sz: 0.24 });
            colliders.circles.push({ x, y, r: piers ? 0.45 : 0.26 });
          }
        }
        if (piers) instances(GEO.pier, matGranitoPlain, pts, 0.08); else instances(GEO.cyl, matPost, pts, 0);
        if (!cutIn) solid(b.in, { outer: b.p, kind: b.kind });
      } else if (cutP) {
        for (const [p, q] of cutP) colliders.segs.push([p[0], p[1], q[0], q[1], 0, b.h]);
      } else {
        inkShell(b.o, b.h, -0.1);
        solid(b.p, { kind: b.kind });
      }
    }
    // ------------------------------------------------------------------
    //  Intérieurs : rez-de-chaussée de la barre (hall, couloir, salles) et demi-pension
    //  Le plan est décrit dans D.interiors (lycee.json) : on peut renommer les salles,
    //  changer leur type ou déplacer le hall sans toucher au code.
    // ------------------------------------------------------------------
    const INT = D.interiors || {};
    function clipSeg(a, b, poly) {   // morceaux du segment [a,b] situés dans le polygone
      const dx = b[0] - a[0], dy = b[1] - a[1], ts = [0, 1];
      for (let i = 0; i < poly.length; i++) {
        const c = poly[i], d = poly[(i + 1) % poly.length], ex = d[0] - c[0], ey = d[1] - c[1], den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / den, u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      ts.sort((p, q) => p - q);
      const P = (t) => [a[0] + dx * t, a[1] + dy * t], out = [];
      for (let k = 0; k < ts.length - 1; k++) {
        if (ts[k + 1] - ts[k] < 1e-4) continue;
        const m = P((ts[k] + ts[k + 1]) / 2);
        if (!pip(m[0], m[1], poly)) continue;
        if (out.length && Math.abs(out[out.length - 1].t1 - ts[k]) < 1e-4) out[out.length - 1].t1 = ts[k + 1]; else out.push({ t0: ts[k], t1: ts[k + 1] });
      }
      return out.map(o => [P(o.t0), P(o.t1)]);
    }
    // contour découpé aux portes : [[a, b, u0], ...] (u0 = abscisse le long de l'arête d'origine, pour la texture)
    function cutPoly(poly, doors) {
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 1e-3) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, gaps = [];
        for (const [x, y, w] of doors || []) {
          const t = (x - a[0]) * ux + (y - a[1]) * uy, d = Math.abs((x - a[0]) * -uy + (y - a[1]) * ux);
          if (d < 1.2 && t > -w / 2 && t < L + w / 2) gaps.push([Math.max(0, t - w / 2), Math.min(L, t + w / 2)]);
        }
        gaps.sort((p, q) => p[0] - q[0]);
        let t = 0;
        for (const [g0, g1] of gaps) { if (g0 > t + 0.05) out.push([[a[0] + ux * t, a[1] + uy * t], [a[0] + ux * g0, a[1] + uy * g0], t]); t = Math.max(t, g1); }
        if (L > t + 0.05) out.push([[a[0] + ux * t, a[1] + uy * t], b, t]);
      }
      return out;
    }
    function segsGeo(list, h, y0, fh) {
      const pos = [], uv = [];
      for (const [a, b, us] of list) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), u0 = (us || 0) / BAY, u1 = u0 + len / BAY, v1 = (h - y0) / fh;
        pos.push(a[0], y0, -a[1], b[0], y0, -b[1], b[0], h, -b[1], a[0], y0, -a[1], b[0], h, -b[1], a[0], h, -a[1]);
        uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals(); return g;
    }
    function axisTools(axis, room) {
      const segs = []; let acc = 0;
      for (let i = 1; i < axis.length; i++) { const a = axis[i - 1], b = axis[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); segs.push({ a, b, L, s0: acc, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L }); acc += L; }
      const segOf = (s) => segs.find(g => s <= g.s0 + g.L + 1e-6) || segs[segs.length - 1];
      function at(s, t) {
        const g = segOf(s), k = s - g.s0; let nx = -g.uy, ny = g.ux;
        const j = segs.indexOf(g), nb = Math.abs(k - g.L) < 1e-3 ? segs[j + 1] : (k < 1e-3 ? segs[j - 1] : null);
        if (nb) { let mx = nx - nb.uy, my = ny + nb.ux; const ml = Math.hypot(mx, my); mx /= ml; my /= ml; const c = mx * nx + my * ny; nx = mx / c; ny = my / c; }   // onglet au coude
        return [g.a[0] + g.ux * k + nx * t, g.a[1] + g.uy * k + ny * t];
      }
      const st = [0]; for (const g of segs) { const n = Math.max(1, Math.round(g.L / room)); for (let k = 1; k <= n; k++) st.push(g.s0 + g.L * k / n); }
      return { segs, segOf, at, st, total: acc };
    }
    const matIntWall = toonMap(cvTex(32, 128, (g, w, h) => { g.fillStyle = '#f7f2e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#bcd8f1'; g.fillRect(0, h * 0.7, w, h * 0.3); g.fillStyle = '#93b4d6'; g.fillRect(0, h * 0.7, w, 3); g.fillStyle = '#d9d2c4'; g.fillRect(0, h - 4, w, 4); }));
    const matFloorTiles = toonMap((() => { const t = damier('#f1f2f6', '#e4e7ee', 4, '#d3d7e1'); t.repeat.set(1 / 2.4, 1 / 2.4); return t; })());
    const matCorr = toonMap((() => { const t = damier('#d7e6f4', '#cadcee', 4, '#b8cbe0'); t.repeat.set(1 / 2.4, 1 / 2.4); return t; })());
    const corrMats = {}, corrMat = (c) => corrMats[c] || (corrMats[c] = toonMap((() => { const k = new THREE.Color(c), d = (f) => '#' + k.clone().multiplyScalar(f).getHexString(); const t = damier(c, d(0.94), 4, d(0.85)); t.repeat.set(1 / 2.4, 1 / 2.4); return t; })()));
    const matCeil = toon('#f4f2f7', { side: THREE.DoubleSide });
    const matLight = toon('#fffbea', { emissive: new THREE.Color('#fff1bf') });
    const IW = { walls: new Map(), items: new Map(), signs: new Map() };   // par groupe d'intérieur : murs, mobilier (par matériau), plaques de porte
    let CUR = 'misc';   // groupe d'intérieur courant : 'band:2' (barre, 2e étage), 'ouest:s' (escaliers), 'informatique'…
    const INTG = new Map();   // groupe -> { grp, poly, bar, k } : affiché seulement quand la caméra est proche
    const intRooms = [];   // { poly, n } pour zoneAt
    function item(mat, geo, x, y, z, sx, sy, sz, ry, line) {
      const str = typeof mat === 'string', k = CUR + '|' + (str ? 'col' : mat.uuid) + '|' + geo.uuid + '|' + (line || 0);
      if (!IW.items.has(k)) IW.items.set(k, { mat: str ? null : mat, geo, line: line || 0, list: [], cur: CUR });
      IW.items.get(k).list.push({ x, y, z: -z, sx, sy, sz, ry, col: str ? mat : null });
    }
    function wallSeg(a, b, y0, h) {   // cloison de y0 à y0 + h ; la collision ne compte que pour ce niveau
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.15) return;
      y0 = y0 || 0; h = h || RDC - 0.04;
      if (!IW.walls.has(CUR)) IW.walls.set(CUR, []);
      IW.walls.get(CUR).push({ x: (a[0] + b[0]) / 2, y: y0 + h / 2, z: -(a[1] + b[1]) / 2, sx: L + 0.14, sy: h, sz: 0.14, ry: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      colliders.segs.push([a[0], a[1], b[0], b[1], y0, y0 + h + 0.04]);
    }
    function doorSign(text, x, y, ang, h) {   // petite plaque à côté d'une porte, lisible dans le couloir (regroupées dans un atlas)
      if (!IW.signs.has(CUR)) IW.signs.set(CUR, []);
      IW.signs.get(CUR).push({ text, x, y, ang, h: h || 2.35, w: Math.min(2.6, 0.75 + text.length * 0.085) });
    }
    function buildSigns() {   // toutes les plaques : 2 ou 3 textures 2048², un maillage par groupe d'intérieur
      const CW = 256, CH = 48, COLS = 8, ROWS = 42, PER = COLS * ROWS, cells = new Map(), atlases = [];
      for (const list of IW.signs.values()) for (const sg of list) if (!cells.has(sg.text)) cells.set(sg.text, cells.size);
      const nA = Math.ceil(cells.size / PER);
      for (let a = 0; a < nA; a++) {
        const c = document.createElement('canvas'); c.width = CW * COLS; c.height = CH * ROWS; const g = c.getContext('2d');
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
        for (const [text, i] of cells) {
          if (Math.floor(i / PER) !== a) continue;
          const j = i % PER, x0 = (j % COLS) * CW, y0 = Math.floor(j / COLS) * CH;
          g.strokeStyle = '#5b8bd9'; g.lineWidth = 4; g.strokeRect(x0 + 3, y0 + 3, CW - 6, CH - 6);
          g.fillStyle = '#2b1d4f'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.font = (text.length > 18 ? 20 : 25) + 'px "Lilita One", Nunito, sans-serif'; g.fillText(text, x0 + CW / 2, y0 + CH * 0.55, CW - 14);
        }
        const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = opts.maxAniso;
        atlases.push(new THREE.MeshBasicMaterial({ map: t }));
      }
      for (const [cur, list] of IW.signs) {
        const byA = atlases.map(() => ({ pos: [], uv: [] }));
        for (const sg of list) {
          const i = cells.get(sg.text), a = Math.floor(i / PER), j = i % PER, u0 = (j % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(j / COLS) / ROWS, v0 = v1 - 1 / ROWS;
          const hw = sg.w / 2, hh = sg.w * CH / CW / 2, X = [Math.cos(sg.ang), -Math.sin(sg.ang)], N = [Math.sin(sg.ang), Math.cos(sg.ang)], cx = sg.x, cz = -sg.y;
          for (const f of [1, -1]) {   // recto et verso, chacun lisible de son côté
            const ox = N[0] * 0.006 * f, oz = N[1] * 0.006 * f, P = (dx, dy) => [cx + X[0] * dx * f + ox, sg.h + dy, cz + X[1] * dx * f + oz];
            const A = P(-hw, -hh), B = P(hw, -hh), Cc = P(hw, hh), Dd = P(-hw, hh), o = byA[a];
            o.pos.push(...A, ...B, ...Cc, ...A, ...Cc, ...Dd); o.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
          }
        }
        byA.forEach((o, a) => {
          if (!o.pos.length) return;
          const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
          intGroup(cur).add(new THREE.Mesh(geo, atlases[a]));
        });
      }
    }
    const matExit = toonMap(cvTex(64, 24, (g, w, h) => { g.fillStyle = '#18a05a'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText('SORTIE ➜', w / 2, 17); }), { emissive: new THREE.Color('#18a05a'), emissiveIntensity: 0.6 });
    function intGroup(cur) {
      if (!INTG.has(cur)) { const grp = new THREE.Group(); grp.name = 'interieur ' + cur; group.add(grp); INTG.set(cur, { grp, cur }); }
      return INTG.get(cur).grp;
    }
    // --- meubles (coordonnées locales d'une pièce : a le long du couloir, b vers la façade) ---
    const C = { wood: '#e3bd8b', woodD: '#b98a5c', grey: '#9a9cb0', dark: '#3c3f57', white: '#f6f6f9', board: '#ffffff', green: '#3f8f5a', blue: '#5b8bd9', pink: '#ff8fb8', yellow: '#ffd23f', red: '#e8473b', screen: '#2a2e45' };
    const chairCols = ['#5b8bd9', '#ff8fb8', '#ffb347', '#7cc75a'];
    const booksTex = toonMap(cvTex(64, 64, (g, w, h) => { g.fillStyle = '#b98a5c'; g.fillRect(0, 0, w, h); const r = rng(41); for (let row = 0; row < 4; row++) { for (let x = 2; x < w - 2;) { const bw = 3 + r() * 4; g.fillStyle = ['#e8473b', '#5b8bd9', '#ffd23f', '#7cc75a', '#ff8fb8', '#8f6fd0', '#f6f6f9'][Math.floor(r() * 7)]; g.fillRect(x, row * 16 + 3, bw - 1, 12); x += bw; } } }));
    const vendTex = toonMap(cvTex(64, 128, (g, w, h) => { g.fillStyle = '#e8473b'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a2e45'; g.fillRect(6, 10, 38, 80); const r = rng(7); for (let y = 14; y < 86; y += 12) for (let x = 9; x < 42; x += 8) { g.fillStyle = ['#ffd23f', '#7cc75a', '#5b8bd9', '#ff8fb8'][Math.floor(r() * 4)]; g.fillRect(x, y, 6, 8); } g.fillStyle = '#f6f6f9'; g.fillRect(48, 30, 10, 20); g.fillRect(10, 100, 30, 10); }));
    const corkTex = toonMap(cvTex(128, 64, (g, w, h) => { g.fillStyle = '#c98f5f'; g.fillRect(0, 0, w, h); const r = rng(3); for (let i = 0; i < 9; i++) { g.fillStyle = ['#ffffff', '#fff3a8', '#bfe3ff', '#ffd1e3'][Math.floor(r() * 4)]; const x = 6 + r() * 100, y = 6 + r() * 36; g.fillRect(x, y, 18, 20); g.fillStyle = '#e8473b'; g.fillRect(x + 8, y + 1, 3, 3); } g.strokeStyle = '#8a6a4a'; g.lineWidth = 6; g.strokeRect(0, 0, w, h); }));
    const screenTex = toonMap(cvTex(128, 72, (g, w, h) => { g.fillStyle = '#2a2e45'; g.fillRect(0, 0, w, h); g.fillStyle = '#5b8bd9'; g.fillRect(6, 6, w - 12, h - 12); g.fillStyle = '#ffffff'; g.font = 'bold 20px Nunito, sans-serif'; g.textAlign = 'center'; g.fillText('INFOS', w / 2, 30); g.font = '12px Nunito, sans-serif'; g.fillText('Bienvenue au lycée !', w / 2, 52); }));
    const lockerTex = toonMap(cvTex(64, 128, (g, w, h) => { g.fillStyle = '#7fb6e6'; g.fillRect(0, 0, w, h); g.fillStyle = '#5b8bd9'; for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 2, h); g.fillRect(0, h / 2, w, 2); g.fillStyle = '#2b1d4f'; for (let x = 24; x < w; x += 32) { g.fillRect(x, 26, 3, 10); g.fillRect(x, 90, 3, 10); } }));

    function furnish(R) {
      const { put, A, B, t } = R, cyl = GEO.cyl;
      const board = () => { put(C.grey, -A / 2 + 0.05, B / 2, 1.55, 0.06, 1.3, Math.min(B - 1.2, 3.8) + 0.12); put(C.board, -A / 2 + 0.09, B / 2, 1.55, 0.04, 1.18, Math.min(B - 1.2, 3.8)); };
      const chair = (a, b, col, rot) => { const d = rot ? -1 : 1; put(col, a, b, 0.46, 0.42, 0.05, 0.42); put(col, a + 0.2 * d, b, 0.72, 0.05, 0.46, 0.42); put(C.grey, a, b, 0.22, 0.05, 0.44, 0.05, 0, 0); };
      const desk = (a, b, w, d) => { put(C.wood, a, b, 0.74, d || 0.55, 0.05, w || 1.25); put(C.grey, a, b, 0.37, 0.04, 0.72, (w || 1.25) - 0.1, 0, 0); };
      const pc = (a, b, face) => { put(C.screen, a + 0.12 * face, b, 1.0, 0.04, 0.34, 0.5); put(C.dark, a + 0.2 * face, b, 0.78, 0.12, 0.04, 0.16); };
      const plant = (a, b) => { put('#c9704f', a, b, 0.25, 0.2, 0.5, 0.2, 0, 0, cyl); put('#5fb04a', a, b, 0.85, 0.36, 0.42, 0.36, 0, 0, GEO.sph); };
      const shelf = (a, b, len, along) => put(booksTex, a, b, 0.95, along ? len : 0.4, 1.9, along ? 0.4 : len);
      if (t === 'classe' || t === 'info' || t === 'labo' || t === 'techno') {
        board(); desk(-A / 2 + 1.5, B / 2 + 0.9, 1.5, 0.75); chair(-A / 2 + 2.05, B / 2 + 0.9, C.dark, false);
        // vidéoprojecteur au plafond, écran déroulé au-dessus du tableau, horloge, poubelle, patères
        put(C.white, -A / 2 + 3.6, B / 2, 2.72, 0.32, 0.13, 0.38); put(C.grey, -A / 2 + 3.6, B / 2, 2.95, 0.04, 0.34, 0.04, 0, 0);
        put('#f2f2f6', -A / 2 + 0.13, B / 2, 2.55, 0.02, 0.5, Math.min(B - 1.6, 2.6), 0, 0); put(C.dark, -A / 2 + 0.15, B / 2, 2.82, 0.07, 0.07, Math.min(B - 1.4, 2.8), 0, 0);
        put(C.white, A / 2 - 0.08, B / 2, 2.3, 0.04, 0.34, 0.34, 0, 0.02); put(C.dark, A / 2 - 0.1, B / 2, 2.3, 0.02, 0.2, 0.03, 0, 0);
        put('#5b8bd9', -A / 2 + 0.45, 0.55, 0.2, 0.3, 0.4, 0.3, 0, 0.02, cyl);
        if (A > 4) for (let k = 0; k < 5; k++) put(C.dark, A / 2 - 2.6 + k * 0.4, 0.14, 1.65, 0.06, 0.06, 0.12, 0, 0);
        if (t === 'classe') {
          let k = 0; for (let a = -A / 2 + 3.1; a < A / 2 - 0.8; a += 1.4) for (let b = 0.95; b < B - 0.8; b += 1.65, k++) { desk(a, b); chair(a + 0.45, b - 0.32, chairCols[k % 4]); chair(a + 0.45, b + 0.32, chairCols[(k + 1) % 4]); }
        } else if (t === 'info') {
          for (let a = -A / 2 + 3.1; a < A / 2 - 0.8; a += 1.6) for (let b = 0.9; b < B - 0.8; b += 1.0) { desk(a, b, 0.95, 0.7); pc(a, b, -1); chair(a + 0.5, b, C.blue); }
        } else if (t === 'labo') {
          for (let a = -A / 2 + 3.3; a < A / 2 - 1.2; a += 2.6) for (let b = 1.2; b < B - 1.8; b += 3.4) {
            put(C.white, a, b + 1.2, 0.45, 0.85, 0.9, 2.6); put(C.dark, a, b + 1.2, 0.92, 0.9, 0.05, 2.7); put('#c8d2dc', a, b + 1.2, 0.97, 0.3, 0.06, 0.3);
            for (const db of [0.4, 1.2, 2.0]) put(C.yellow, a + 0.75, b + db, 0.35, 0.18, 0.7, 0.18, 0, 0, cyl);
          }
          put('#dfe4ec', A / 2 - 0.5, B - 0.9, 1.1, 0.8, 2.2, 1.5); put('#9fc4e0', A / 2 - 0.92, B - 0.9, 1.35, 0.04, 0.8, 1.3);   // sorbonne
        } else {   // technologie : établis, machines
          for (let a = -A / 2 + 3.3; a < A / 2 - 1.2; a += 2.4) for (let b = 1.2; b < B - 1.0; b += 2.8) { put(C.woodD, a, b + 0.8, 0.45, 1.1, 0.9, 2.0); put(C.grey, a - 0.3, b + 0.3, 1.0, 0.2, 0.18, 0.3); put(C.grey, a - 0.3, b + 1.3, 1.0, 0.2, 0.18, 0.3); }
          put('#7cc75a', A / 2 - 0.7, 0.9, 0.8, 1.0, 1.6, 1.0); put(C.dark, A / 2 - 0.7, 0.9, 1.7, 0.6, 0.2, 0.6);
        }
      } else if (t === 'cdi') {
        for (let a = -A / 2 + 1.2; a < A / 2 - 1; a += 2.2) shelf(a, B - 0.3, 2.0, true);
        shelf(-A / 2 + 0.3, B / 2, B - 2.5, false); shelf(A / 2 - 0.3, B / 2, B - 2.5, false);
        for (let a = -A / 2 + 3; a < A / 2 - 2.5; a += 3.6) for (let b = 1.8; b < B - 2.2; b += 3.0) {
          put(C.wood, a, b, 0.74, 0.65, 0.05, 0.65, 0, 0, cyl); put(C.grey, a, b, 0.37, 0.06, 0.72, 0.06, 0, 0, cyl);
          let k = 0; for (const [da, db] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) put(chairCols[k++ % 4], a + da, b + db, 0.46, 0.42, 0.05, 0.42);
        }
        desk(-A / 2 + 1.8, 1.0, 2.2, 0.8); pc(-A / 2 + 1.8, 1.0, 1); plant(A / 2 - 0.8, 0.8);
        put('#8f6fd0', 0, B - 1.6, 0.25, 2.2, 0.5, 0.9); put('#8f6fd0', 0, B - 1.15, 0.6, 2.2, 0.7, 0.2);   // banquette lecture
      } else if (t === 'foyer') {
        for (let a = -A / 2 + 2; a < A / 2 - 1.5; a += 4.2) { put('#ff8fb8', a, B - 0.8, 0.25, 2.0, 0.5, 0.9); put('#ff8fb8', a, B - 0.35, 0.6, 2.0, 0.7, 0.2); put(C.wood, a, B - 2.1, 0.4, 1.0, 0.06, 0.6); }
        put('#3f8f5a', 0, B / 2 - 0.4, 0.82, 1.3, 0.12, 0.75); put(C.woodD, 0, B / 2 - 0.4, 0.4, 1.2, 0.75, 0.6);   // baby-foot
        for (let k = -3; k <= 3; k++) put(C.grey, k * 0.17, B / 2 - 0.4, 0.95, 0.03, 0.03, 1.3);
        put(vendTex, -A / 2 + 0.6, 1.0, 0.95, 0.85, 1.9, 0.9); put(vendTex, -A / 2 + 0.6, 2.1, 0.95, 0.85, 1.9, 0.9);
        put('#2e7d6b', A / 2 - 2.2, 1.6, 0.76, 2.74, 0.06, 1.52); put(C.white, A / 2 - 2.2, 1.6, 0.88, 0.02, 0.15, 1.52); put(C.grey, A / 2 - 2.2, 1.6, 0.38, 2.4, 0.7, 0.1);   // ping-pong
        plant(A / 2 - 0.6, B - 0.6);
      } else if (t === 'vie') {
        put(C.wood, -A / 2 + 2.4, 0.9, 0.55, 3.2, 1.1, 0.6); put(C.white, -A / 2 + 2.4, 0.9, 1.12, 3.4, 0.05, 0.75);   // comptoir
        for (let a = -A / 2 + 1.6; a < A / 2 - 1; a += 2.4) { desk(a, B - 1.0, 1.4, 0.75); pc(a, B - 1.0, 1); chair(a - 0.6, B - 1.0, C.blue, true); }
        put('#c8ccd8', A / 2 - 0.3, B / 2, 1.0, 0.5, 2.0, 1.8); plant(-A / 2 + 0.6, B - 0.5);
      } else if (t === 'admin') {
        desk(0, B - 1.5, 1.8, 0.85); pc(0, B - 1.5, 1); chair(-0.6, B - 1.5, C.dark, true); chair(0.9, B - 1.9, C.blue); chair(0.9, B - 1.1, C.blue);
        put('#c8ccd8', A / 2 - 0.3, B / 2, 1.0, 0.5, 2.0, 2.4); plant(-A / 2 + 0.6, B - 0.5); plant(A / 2 - 0.6, 0.6);
        if (B > 5) { put(C.wood, 0, 2.0, 0.74, 2.6, 0.05, 1.2, 0, 0); for (const da of [-0.9, 0, 0.9]) { put(C.blue, da, 1.1, 0.46, 0.42, 0.05, 0.42); put(C.blue, da, 2.9, 0.46, 0.42, 0.05, 0.42); } }
      } else if (t === 'infirmerie') {
        for (let a = -A / 2 + 1.4; a < A / 2 - 1; a += 2.4) { put(C.white, a, B - 1.2, 0.35, 1.0, 0.5, 2.0); put('#9fd0f0', a, B - 1.3, 0.62, 0.95, 0.06, 1.6); put(C.white, a, B - 0.35, 0.68, 0.7, 0.16, 0.35); }
        desk(-A / 2 + 1.5, 1.2, 1.4, 0.75); pc(-A / 2 + 1.5, 1.2, 1); put(C.white, A / 2 - 0.3, 1.4, 1.0, 0.5, 2.0, 1.4); put(C.red, A / 2 - 0.56, 1.4, 1.5, 0.02, 0.35, 0.12); put(C.red, A / 2 - 0.56, 1.4, 1.5, 0.02, 0.12, 0.35);
      } else if (t === 'casiers') {   // salle des casiers : rangées le long des murs, bancs au milieu
        for (let a = -A / 2 + 0.6; a < A / 2 - 0.5; a += 0.9) { put(lockerTex, a, B - 0.3, 1.0, 0.86, 2.0, 0.5); }
        for (let b = 1.4; b < B - 1.4; b += 0.9) { put(lockerTex, -A / 2 + 0.3, b, 1.0, 0.5, 2.0, 0.86); put(lockerTex, A / 2 - 0.3, b, 1.0, 0.5, 2.0, 0.86); }
        if (B > 3.5) put(C.woodD, 0, B / 2, 0.45, Math.max(1, A - 3), 0.06, 0.45);
      } else if (t === 'wc') {
        for (let a = -A / 2 + 0.9; a < A / 2 - 0.8; a += 1.5) { put('#bcd8f1', a + 0.75, B - 0.9, 1.0, 0.05, 2.0, 1.6); put(C.white, a, B - 0.4, 0.4, 0.45, 0.45, 0.6); }
        for (let a = -A / 2 + 1; a < A / 2 - 1; a += 1.1) put(C.white, a, 0.35, 0.85, 0.5, 0.12, 0.4);
      } else if (t === 'chambre') {   // chambre d'internat : 2 lits, 2 bureaux sous la fenêtre, 2 armoires près de la porte
        const r = rng(Math.floor(A * 1000 + B * 7919 + R.seed * 31)), duvet = () => ['#5b8bd9', '#ff8fb8', '#ffb347', '#7cc75a', '#8f6fd0', '#4fc3c8'][Math.floor(r() * 6)];
        const side = A / 2 - 0.5, bed0 = 1.15, bedL = 2.0;
        for (const f of [-1, 1]) {
          const a = f * side, bc = bed0 + bedL / 2;
          put(C.woodD, a, bc, 0.18, 0.92, 0.36, bedL + 0.04);                          // sommier
          put(C.white, a, bc, 0.43, 0.86, 0.14, bedL - 0.04, 0, 0.02);                 // matelas
          put(duvet(), a, bc + 0.22, 0.52, 0.9, 0.08, bedL - 0.5, 0, 0.02);           // couette
          put(C.white, a, bed0 + 0.22, 0.56, 0.6, 0.12, 0.32, 0, 0.02);                // oreiller
          put(C.woodD, a, bed0 - 0.02, 0.45, 0.92, 0.9, 0.06);                         // tête de lit
          put('#c8d6e6', f * (A / 2 - 0.42), 0.36, 1.0, 0.72, 2.0, 0.6);              // armoire
          put(C.dark, f * (A / 2 - 0.42) - f * 0.37, 0.36, 1.0, 0.02, 0.25, 0.04, 0, 0); // poignée
          if (B > bed0 + bedL + 1.4) {
            const bb = B - 0.38, da = f * Math.min(0.85, A / 2 - 0.75);
            put(C.wood, da, bb, 0.74, 1.15, 0.05, 0.62); put(C.grey, da, bb, 0.37, 1.05, 0.72, 0.04, 0, 0);   // bureau
            put(booksTex, da, B - 0.14, 1.55, 0.95, 0.32, 0.24);                                           // étagère
            put(C.dark, da - f * 0.25, bb, 0.92, 0.32, 0.22, 0.04, 0, 0); put('#ffd23f', da + f * 0.3, bb, 0.86, 0.1, 0.18, 0.1, 0, 0);   // écran, lampe
            put(chairCols[Math.floor(r() * 4)], da, bb - 0.6, 0.46, 0.42, 0.05, 0.42); put(C.grey, da, bb - 0.83, 0.72, 0.42, 0.46, 0.05);   // chaise
          }
          if (r() < 0.6) put(['#ff5fa2', '#5b8bd9', '#7cc75a'][Math.floor(r() * 3)], f * (A / 2 - 0.08), bed0 + 1.0, 1.55, 0.02, 0.55, 0.42, 0, 0);   // poster
        }
        put(['#e8c27a', '#9fd0f0', '#f3b0c3'][Math.floor(r() * 3)], 0, bed0 + 1.0, 0.01, 0.9, 0.02, 1.4, 0, 0);   // tapis
      } else if (t === 'douches') {   // sanitaires de l'internat : cabines de douche et lavabos
        for (let b = 0.9; b < B - 0.9; b += 1.15) {
          put('#9fc4e0', A / 2 - 0.55, b, 1.0, 1.0, 2.0, 0.05); put(C.grey, A / 2 - 0.15, b + 0.57, 2.05, 0.12, 0.05, 0.12, 0, 0);
          put(['#ff8fb8', '#7fb6e6', '#ffd23f'][Math.floor(b) % 3], A / 2 - 1.06, b + 0.57, 1.15, 0.03, 1.8, 1.0, 0, 0);
          put(C.white, -A / 2 + 0.32, b + 0.57, 0.85, 0.5, 0.15, 0.62); put('#cfe8f5', -A / 2 + 0.05, b + 0.57, 1.55, 0.03, 0.62, 0.5, 0, 0);
        }
      } else if (t === 'laverie') {   // laverie : lave-linge, sèche-linge, table à plier
        for (let b = 0.8; b < B - 0.6; b += 0.7) for (const f of [-1, 1]) {
          put(C.white, f * (A / 2 - 0.36), b, 0.45, 0.62, 0.9, 0.62); put(C.dark, f * (A / 2 - 0.68), b, 0.5, 0.02, 0.36, 0.36, 0, 0, GEO.cyl);
        }
        put(C.wood, 0, B / 2, 0.85, 0.8, 0.05, Math.max(1, B - 2.5)); put('#9fd0f0', 0, B / 2, 0.92, 0.5, 0.1, 0.6, 0, 0);
      }
    }
    // --- vraies fenêtres : vitres transparentes, cadres, stores, appuis et murs intérieurs ---
    const matGlass = new THREE.MeshToonMaterial({ color: new THREE.Color('#bfe0f5'), gradientMap: GRAD, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    const GZ = { glass: [], clad: [], cladBlue: [], inner: [], frames: [], blinds: [], sills: [], ink: [] };
    function quad(list, a, b, y0, y1, off, inward, vScale, vBase) {   // quad vertical le long de [a,b], décalé de off vers l'intérieur
      const [nx, ny] = edgeN(a, b), A = [a[0] - nx * off, a[1] - ny * off], B = [b[0] - nx * off, b[1] - ny * off];
      list.push({ A: inward ? B : A, B: inward ? A : B, y0, y1, vs: vScale || 1, vb: vBase || 0 });
    }
    function quadsMesh(list, mat, shadows) {
      if (!list.length) return null;
      const pos = [], uv = [];
      for (const { A, B, y0, y1, vs, vb } of list) {
        const len = Math.hypot(B[0] - A[0], B[1] - A[1]), v0 = (y0 - vb) / vs, v1 = (y1 - vb) / vs;
        pos.push(A[0], y0, -A[1], B[0], y0, -B[1], B[0], y1, -B[1], A[0], y0, -A[1], B[0], y1, -B[1], A[0], y1, -A[1]);
        uv.push(0, v0, len, v0, len, v1, 0, v0, len, v1, 0, v1);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.castShadow = !!shadows && opts.shadows; m.receiveShadow = false; group.add(m); return m;
    }
    // bande vitrée le long d'un segment : vitre, montants tous les `step` m, traverses haute et basse
    function glazeStrip(a, b, y0, y1, step, frameCol, blinds) {
      const [nx, ny, L] = edgeN(a, b); if (L < 0.3) return;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, ry = Math.atan2(uy, ux), P = (t, off) => [a[0] + ux * t - nx * off, a[1] + uy * t - ny * off];
      quad(GZ.glass, a, b, y0, y1, 0.08);
      const n = Math.max(1, Math.round(L / step));
      for (let k = 0; k <= n; k++) { const p = P(L * k / n, 0.06); GZ.frames.push({ col: frameCol, x: p[0], y: (y0 + y1) / 2, z: -p[1], sx: 0.08, sy: y1 - y0, sz: 0.14, ry }); }
      for (const yy of [y0, y1]) { const p = P(L / 2, 0.06); GZ.frames.push({ col: frameCol, x: p[0], y: yy, z: -p[1], sx: L, sy: 0.1, sz: 0.16, ry }); }
      if (blinds) for (let k = 0; k < n; k++) {   // stores à moitié baissés, différents d'une fenêtre à l'autre
        const r = Math.abs(Math.sin((a[0] * 7.3 + a[1] * 3.1 + k * 12.9 + y0 * 5.7))) ;
        if (r < 0.25) continue;
        const d = (y1 - y0) * (0.15 + 0.6 * r), p = P(L * (k + 0.5) / n, 0.2);
        GZ.blinds.push({ x: p[0], y: y1 - d / 2, z: -p[1], sx: L / n - 0.1, sy: d, sz: 0.03, ry });
      }
    }
    function flatHoles(poly, holes, mat, y) {
      const sh = shapeOf(poly); for (const h of holes) sh.holes.push(new THREE.Path(h.map(V2)));
      const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, mat); m.position.y = y; m.receiveShadow = false; group.add(m); return m;
    }

    // --- barres à étages (barre principale, internat) : rez-de-chaussée + étages, cages d'escalier ---
    //  Une barre = un couloir central le long de cfg.axis (façade côté cour), des salles des deux côtés.
    const ordinal = (k) => k === 1 ? '1er' : k + 'e';
    const BARS = [];
    function buildBar(bandB, bandCfg, id) {
      const BL = { id, b: bandB, cfg: bandCfg, on: false, levels: [0], stairs: [], c1: 0 };
      const ax = axisTools(bandCfg.axis, bandCfg.room || 8), [c0, c1] = bandCfg.corridor, N = ax.st.length - 1;
      const DEF = bandCfg.def || { n: 'Salle', t: 'classe' };
      const nUp = Math.max(0, Math.round((bandB.h - RDC) / FLOOR));
      const levels = [0]; for (let k = 1; k <= nUp; k++) levels.push(RDC + (k - 1) * FLOOR);
      const topOf = (k) => k + 1 < levels.length ? levels[k + 1] : bandB.h;
      Object.assign(BL, { on: nUp > 0, levels, c1 });
      // grands halls du rez-de-chaussée (sans couloir ni cloisons) : 'halls' = [{ i: [travée début, fin], n, sign, t, doors, north }]
      const HALLS = (bandCfg.halls || (bandCfg.hall ? [{ i: bandCfg.hall, n: bandCfg.hallName, sign: bandCfg.hallSign, t: 'accueil', T: bandCfg.hallT, north: true }] : []))
        .map(h => { const s0 = ax.st[h.i[0]], s1 = ax.st[h.i[1] + 1]; return Object.assign({}, h, { s0, s1, sc: (s0 + s1) / 2 }); });
      const hallOf = (i, k) => HALLS.find(h => (h.k || 0) === (k || 0) && i >= h.i[0] && i <= h.i[1]) || null;   // h.k = niveau du hall (0 = rez-de-chaussée)
      const hall = HALLS.length ? HALLS[0].i : [-1, -1];
      const defOf = (k) => (bandCfg.defs && bandCfg.defs[k]) || DEF;
      const SD = 5.5;   // profondeur de la cage d'escalier (côté nord)
      // cages d'escalier : repère local (a le long du couloir depuis le début de la travée, t depuis la façade sud)
      for (const sc of bandCfg.stairs || []) {
        const nT = sc.n || 1, s0 = ax.st[sc.i], s1 = ax.st[sc.i + nT], g = ax.segOf((s0 + s1) / 2), len = s1 - s0;
        const o = [g.a[0] + g.ux * (s0 - g.s0), g.a[1] + g.uy * (s0 - g.s0)];
        const S = { i: sc.i, nT, bar: id, c1, len, o, ux: g.ux, uy: g.uy, nx: -g.uy, ny: g.ux, flights: [] };
        S.P = (a, t) => [o[0] + S.ux * a + S.nx * t, o[1] + S.uy * a + S.ny * t];
        S.rect = (a0, a1, t0, t1) => [S.P(a0, t0), S.P(a1, t0), S.P(a1, t1), S.P(a0, t1)];
        for (let k = 0; k < nUp; k++) S.flights.push({ L: levels[k], H: levels[k + 1], M: (levels[k] + levels[k + 1]) / 2 });
        BL.stairs.push(S);
      }
      const holes = BL.stairs.map(S => S.rect(1.5, S.len, c1, c1 + SD));
      const northExit = (s) => { const r = clipSeg(ax.at(s, c1), ax.at(s, 60), bandB.in)[0]; return r ? r[1] : ax.at(s, c1 + 6); };
      const doors = (bandCfg.doors || []).slice();
      for (const h of HALLS.filter(q => !q.k)) {   // portes côté cour (distances le long de l'axe) et sortie côté nord
        const dd = Math.min(3.5, (h.s1 - h.s0) / 4), ds = h.doors || [h.sc - dd, h.sc + dd];
        for (const sd of ds) { const p = ax.at(sd, h.T || 0); doors.push([p[0], p[1], 2.6]); }
        if (h.north !== undefined && h.north !== false) { const q = northExit(h.north === true ? h.sc : h.north); doors.push([q[0], q[1], 3]); bandCfg._northDoor = q; }
      }
      bandCfg._doors = doors;

      for (let k = 0; k < levels.length; k++) {
        CUR = id + ':' + k;
        const L = levels[k], HH = topOf(k) - L, WH = HH - 0.04, poly = k === 0 ? bandB.in : bandB.p, withHall = k === 0;
        const inHall = (i) => !!hallOf(i, k);
        const cfgRooms = (k === 0 ? bandCfg.rooms : (bandCfg.floors || [])[k - 1]) || [];
        const groupOf = { S: new Array(N).fill(null), N: new Array(N).fill(null) };
        for (const r of cfgRooms) for (let i = r.i[0]; i <= r.i[1]; i++) groupOf[r.side][i] = r;
        for (const S of BL.stairs) { const g = { i: [S.i, S.i + S.nT - 1], side: 'N', n: 'Escalier', t: 'escalier' }; for (let q = 0; q < S.nT; q++) groupOf.N[S.i + q] = g; }
        const stN = (j) => !!groupOf.N[j];   // travée fermée côté rue (escalier ou salle listée), même au milieu d'un hall
        const DK = defOf(k);
        const far = (s) => clipSeg(ax.at(s, c1), ax.at(s, 60), poly);
        const wall = (p, q) => wallSeg(p, q, L, WH);
        // cloisons entre salles
        for (let i = 1; i < N; i++) {
          const s = ax.st[i];
          const sameHall = inHall(i - 1) && inHall(i) && hallOf(i - 1, k) === hallOf(i, k);
          if (sameHall && !stN(i - 1) && !stN(i)) continue;   // dans un hall, seules les cages d'escalier et les salles listées gardent leurs murs
          for (const side of ['S', 'N']) {
            if (sameHall && side === 'S') continue;
            const ga = groupOf[side][i - 1], gb = groupOf[side][i];
            if (ga && ga === gb) continue;
            if (side === 'S') for (const [p, q] of clipSeg(ax.at(s, -12), ax.at(s, c0), poly)) wall(p, q);
            else for (const [p, q] of far(s)) wall(p, q);
          }
        }
        // murs du couloir, une porte par salle (ou par groupe)
        const placed = new Set(), rooms = [];
        for (let i = 0; i < N; i++) {
          if (inHall(i) && !stN(i)) continue;
          const s0 = ax.st[i], s1 = ax.st[i + 1];
          for (const [side, tt] of [['S', c0], ['N', c1]]) {
            if (inHall(i) && side === 'S') continue;
            const g = groupOf[side][i]; let sd = null;
            if (g && g.t === 'escalier') sd = i === g.i[0] ? s0 + 0.8 : null;
            else if (!g) sd = (i < hall[0] ? s1 - 1.6 : s0 + 1.6);
            else if (!placed.has(g)) { const mid = (ax.st[g.i[0]] + ax.st[g.i[1] + 1]) / 2; if (mid >= s0 && mid < s1) { sd = Math.min(s1 - 0.8, Math.max(s0 + 0.8, mid)); placed.add(g); } }
            const pieces = sd === null ? [[s0, s1]] : [[s0, sd - 0.6], [sd + 0.6, s1]];
            for (const [a, b] of pieces) if (b - a > 0.05) for (const [p, q] of clipSeg(ax.at(a, tt), ax.at(b, tt), poly)) wall(p, q);
            if (!g || sd !== null) {
              const gr = g || { i: [i, i], side, n: DK.n + ' ' + k + String(i + 1 + (side === 'N' ? 50 : 0)).padStart(2, '0'), t: DK.t };
              if (!rooms.includes(gr)) rooms.push(gr);
              if (sd !== null) { const gS = ax.segOf(sd), dir = (g && g.t === 'escalier') ? 1 : (i < hall[0] ? -1 : 1), p = ax.at(sd + 1.25 * dir, tt), nx = -gS.uy, ny = gS.ux, f = side === 'S' ? 1 : -1; doorSign(gr.n, p[0] + nx * 0.09 * f, p[1] + ny * 0.09 * f, Math.atan2(nx * f, -ny * f), L + 2.35); }
            }
          }
        }
        // mobilier
        for (const r of rooms) {
          const s0 = ax.st[r.i[0]], s1 = ax.st[r.i[1] + 1], sc = (s0 + s1) / 2, g = ax.segOf(sc), ux = g.ux, uy = g.uy, nx = -uy, ny = ux;
          const S = r.side === 'S', base = S ? c0 : c1, v = S ? -1 : 1;
          let B = Infinity;
          for (const s of [s0 + 0.4, sc, s1 - 0.4]) { const e = S ? clipSeg(ax.at(s, c0), ax.at(s, -60), poly)[0] : far(s)[0]; B = Math.min(B, e ? Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) - 0.3 : 4); }
          B = Math.max(2.5, Math.min(B, 12));
          const A = s1 - s0 - 0.25, o = [g.a[0] + ux * (sc - g.s0) + nx * base, g.a[1] + uy * (sc - g.s0) + ny * base], ry0 = Math.atan2(uy, ux);
          const W = (a, b) => [o[0] + ux * a + nx * v * b, o[1] + uy * a + ny * v * b];
          const q = [W(-A / 2, 0), W(A / 2, 0), W(A / 2, B), W(-A / 2, B)];
          intRooms.push({ poly: q, n: r.n, k, bar: id });
          if (r.t === 'escalier') continue;
          const put = (mat, a, b, y, sx, sy, sz, rot, line, geo) => {
            const p = W(a, b); if (!pip(p[0], p[1], poly) || distPoly(p[0], p[1], poly) < 0.4) return;
            item(mat, geo || GEO.box, p[0], L + y, p[1], sx, sy, sz, ry0 + (rot || 0), line === undefined ? 0.03 : line);
          };
          furnish({ put, A, B, t: r.t, seed: k * 100 + r.i[0] + (r.side === 'N' ? 50 : 0) });
          if (r.t !== 'wc' && r.t !== 'douches') for (let a = -A / 2 + 1.0; a < A / 2 - 0.9; a += 3.4) put('#f1eff6', a + 0.7, B - 0.17, 0.5, 1.2, 0.55, 0.09, 0, 0.02);
          for (let a = -A / 2 + 2; a < A / 2 - 1; a += 3.2) for (let b = 1.6; b < B - 0.8; b += 3) put(matLight, a, b, HH - 0.05, 1.2, 0.05, 0.3, 0, 0);
        }
        // grands halls du rez-de-chaussée
        for (const h of HALLS.filter(q => (q.k || 0) === k)) {
          const hs0 = h.s0, hs1 = h.s1, hsc = h.sc;
          const g = ax.segOf(hsc), ux = g.ux, uy = g.uy, nx = -uy, ny = ux, ry0 = Math.atan2(uy, ux), A = hs1 - hs0;
          const o = ax.at(hsc, 0), W = (a, b) => [o[0] + ux * a + nx * b, o[1] + uy * a + ny * b];
          const put = (mat, a, b, y, sx, sy, sz, rot, line, geo) => { const p = W(a, b); if (!pip(p[0], p[1], poly)) return; item(mat, geo || GEO.box, p[0], L + y, p[1], sx, sy, sz, ry0 + (rot || 0), line === undefined ? 0.03 : line); };
          const putAt = (mat, sA, t, y, sx, sy, sz, rot, line, geo) => { const gg = ax.segOf(sA), p = ax.at(sA, t); if (!pip(p[0], p[1], poly)) return; item(mat, geo || GEO.box, p[0], L + y, p[1], sx, sy, sz, Math.atan2(gg.uy, gg.ux) + (rot || 0), line === undefined ? 0.03 : line); };
          const depth = (sA) => { const e = clipSeg(ax.at(sA, 0.05), ax.at(sA, 60), poly)[0]; return e ? Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) : 10; };
          if (!h.t || h.t === 'accueil') {
            put(C.wood, -A / 2 + 2.6, c1 + 2.2, 0.55, 0.7, 1.1, 3.6); put(C.white, -A / 2 + 2.6, c1 + 2.2, 1.12, 0.85, 0.05, 3.8);
            put(C.dark, -A / 2 + 2.0, c1 + 2.2, 1.0, 0.1, 0.6, 0.2);
            for (const a of [-2.5, 2.5]) { put(C.woodD, a, 2.2, 0.25, 2.2, 0.08, 0.5); put(C.grey, a, 2.2, 0.12, 2.0, 0.24, 0.4); }
            for (const a of [-A / 2 + 0.6, A / 2 - 0.6]) put(lockerTex, a, c1 + 4, 1.0, 0.5, 2.0, 3.2);
            put(screenTex, A / 2 - 0.12, 2.6, 2.0, 0.08, 1.0, 1.8);
            for (const a of [-A / 2 + 0.7, A / 2 - 0.7]) { put('#c9704f', a, 0.7, 0.25, 0.2, 0.5, 0.2, 0, 0, GEO.cyl); put('#5fb04a', a, 0.7, 0.85, 0.36, 0.42, 0.36, 0, 0, GEO.sph); }
          } else if (h.t === 'casiers') {
            // îlots de casiers en demi-cercle (ouverts côté cour) autour d'une table ronde
            const n = h.lockers || 4, step = (hs1 - hs0) / n, R0 = h.r || 2.6, nU = Math.max(5, Math.round(Math.PI * R0 / 0.9));
            for (let j = 0; j < n; j++) {
              const cs = hs0 + (j + 0.5) * step, ct = h.t0 || Math.min(5.2, depth(cs) / 2);
              for (let u = 0; u < nU; u++) {
                const th = (u + 0.5) / nU * Math.PI, sA = cs + Math.cos(th) * R0, t = ct + Math.sin(th) * R0;
                putAt(lockerTex, sA, t, 1.0, 0.86, 2.0, 0.5, th + Math.PI / 2, 0.03);
                putAt(C.grey, sA, t, 2.03, 0.9, 0.06, 0.54, th + Math.PI / 2, 0);
                const p = ax.at(sA, t); colliders.circles.push({ x: p[0], y: p[1], r: 0.38 });
              }
              putAt(C.wood, cs, ct, 0.74, 0.8, 0.06, 0.8, 0, 0.03, GEO.cyl); putAt(C.grey, cs, ct, 0.37, 0.07, 0.72, 0.07, 0, 0, GEO.cyl);
              for (let q = 0; q < 5; q++) { const an = Math.PI + 0.35 + q * (Math.PI - 0.7) / 4 - Math.PI, sA = cs + Math.cos(an) * 1.25, t = ct + Math.sin(an) * 1.25; putAt(chairCols[(j + q) & 3], sA, t, 0.45, 0.2, 0.06, 0.2, 0, 0.02, GEO.cyl); putAt(C.grey, sA, t, 0.22, 0.03, 0.44, 0.03, 0, 0, GEO.cyl); }
              const pc = ax.at(cs, ct); colliders.circles.push({ x: pc[0], y: pc[1], r: 0.85 });
            }
            for (let sA = hs0 + 1.5; sA < hs1 - 1; sA += 6) putAt(C.woodD, sA, 0.9, 0.45, 2.0, 0.06, 0.45);   // bancs le long des vitres
          } else if (h.t === 'cdi') {
            // CDI : banque d'accueil, rayonnages, tables de travail, postes informatiques, coin lecture
            const D0 = (sA) => depth(sA), books = ['#e8473b', '#5b8bd9', '#ffd23f', '#7cc75a', '#ff8fb8', '#8f6fd0', '#ffffff'];
            const sE = hs1 - 2.2; putAt(C.wood, sE, c0 + 1.2, 0.55, 0.7, 1.1, 3.2); putAt(C.white, sE, c0 + 1.2, 1.12, 0.85, 0.05, 3.4); putAt(C.screen, sE - 0.1, c0 + 0.6, 1.35, 0.06, 0.34, 0.5, 0, 0);
            for (let sA = hs0 + 1.4; sA < hs1 - 4.5; sA += 2.4) {   // rayonnages côté rue, perpendiculaires à la façade
              const tEnd = D0(sA) - 0.8;
              for (let t = c1 + 0.8; t < tEnd - 0.3; t += 1.0) {
                putAt('#c98f5f', sA, t, 0.95, 0.4, 1.9, 1.0, 0, 0.02);
                const r = rng(Math.round(sA * 31 + t * 7)); for (const hy of [0.35, 0.8, 1.25, 1.7]) for (const side of [-1, 1]) putAt(books[Math.floor(r() * books.length)], sA + side * 0.12, t, hy, 0.18, 0.32, 0.9, 0, 0);
              }
            }
            for (let sA = hs0 + 2.5; sA < hs1 - 5; sA += 4.2) for (const t of [1.8, 4.2]) {   // tables de travail côté cour
              putAt(C.wood, sA, t, 0.74, 2.4, 0.05, 1.2); putAt(C.grey, sA, t, 0.37, 2.2, 0.72, 0.06, 0, 0);
              for (const da of [-0.7, 0.7]) for (const dt of [-0.85, 0.85]) putAt(chairCols[Math.round(sA + t + da * 3 + dt * 5) & 3], sA + da, t + dt, 0.46, 0.42, 0.05, 0.42);
            }
            for (let k2 = 0; k2 < 4; k2++) { const sA = hs1 - 4 - k2 * 1.2; putAt(C.wood, sA, c0 + 2.6 + 1.6, 0.74, 1.0, 0.05, 0.7); putAt(C.screen, sA, c0 + 4.5, 1.0, 0.5, 0.34, 0.04, 0, 0); putAt(C.blue, sA, c0 + 3.5, 0.46, 0.42, 0.05, 0.42); }   // postes informatiques
            { const sA = hs0 + 1.8, t = D0(hs0 + 1.8) - 2.2; putAt('#ff8fb8', sA, t, 0.3, 2.4, 0.6, 0.9); putAt('#ff8fb8', sA - 0.45, t, 0.7, 0.3, 0.6, 0.9); putAt('#8fd0ff', sA + 1.6, t - 1.4, 0.3, 0.9, 0.6, 2.2); putAt('#ffd23f', sA + 0.4, t - 1.2, 0.02, 2.6, 0.03, 2.4, 0, 0); }   // coin lecture
            for (let sA = hs0 + 1; sA < hs1 - 1; sA += 5) { putAt('#c9704f', sA, 0.6, 0.25, 0.2, 0.5, 0.2, 0, 0, GEO.cyl); putAt('#5fb04a', sA, 0.6, 0.85, 0.36, 0.42, 0.36, 0, 0, GEO.sph); }
          } else if (h.t === 'examen') {
            // salle d'examens : tables individuelles alignées, bureau des surveillants, horloge
            const s0e = hs0 + 1.6, s1e = hs1 - 2.6;
            for (let sA = s0e; sA < s1e; sA += 1.5) for (let t = 1.4; t < depth(sA) - 1.0; t += 1.7) {
              putAt(C.wood, sA, t, 0.74, 0.6, 0.05, 0.75); putAt(C.grey, sA, t, 0.37, 0.05, 0.72, 0.6, 0, 0);
              putAt(C.blue, sA - 0.48, t, 0.46, 0.4, 0.05, 0.4); putAt(C.blue, sA - 0.66, t, 0.72, 0.05, 0.46, 0.4);
            }
            const sm = hs1 - 1.2; putAt(C.wood, sm, depth(sm) / 2, 0.74, 0.8, 0.05, 2.4); putAt(C.grey, sm, depth(sm) / 2, 0.37, 0.05, 0.72, 2.2, 0, 0);
            putAt(C.white, hs1 - 0.2, depth(hs1 - 0.5) / 2, 2.6, 0.05, 0.6, 0.6, 0, 0.02, GEO.cyl);
          }
          const sgT = textTex([h.sign || 'HALL D\u2019ACCUEIL'], 1024, 160, '#ffd23f', '#2b1d4f', '#2b1d4f', 96);
          const sg = sign2(sgT, 4.2, 0.66), p = W(0, c1 + 0.1); sg.position.set(p[0], L + 2.75, -p[1]); sg.rotation.y = ry0; group.add(sg);
          intRooms.push({ poly: [W(-A / 2, -4), W(A / 2, -4), W(A / 2, 40), W(-A / 2, 40)], n: h.n || 'Hall d\u2019accueil', k, bar: id });
          for (let a = -A / 2 + 2; a < A / 2 - 1; a += 3.2) for (let b = 1.6; b < 15; b += 3) put(matLight, a, b, HH - 0.05, 1.2, 0.05, 0.3, 0, 0);
          for (const [a, f] of [[-A / 2 + 0.1, 1], [A / 2 - 0.1, -1]]) { const pp = W(a, c0 / 2); const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.4), new THREE.MeshBasicMaterial({ map: corkTex.map })); m.position.set(pp[0] + ux * f * 0.02, L + 1.6, -(pp[1] + uy * f * 0.02)); m.rotation.y = Math.atan2(ux * f, -uy * f); group.add(m); }
        }
        // sol, plafond, couloir
        if (k === 0) { const fl = flat(poly, matFloorTiles, 0.06); fl.receiveShadow = false; }
        else { flatHoles(poly, holes, matFloorTiles, L + 0.02); }
        const ceil = flatHoles(bandB.p, k + 1 < levels.length ? holes : [], k === 0 ? matSoffit : matCeil, topOf(k) - 0.03); camBlockers.push(ceil);
        const cc = bandCfg.corrCol && bandCfg.corrCol[k], cor = ribbon(offsetLine(bandCfg.axis, (c0 + c1) / 2), c1 - c0 - 0.1, cc ? corrMat(cc) : matCorr, L + 0.075); cor.receiveShadow = false;
        for (const s of along(offsetLine(bandCfg.axis, (c0 + c1) / 2), 4, 2)) if (pip(s.x, s.y, poly)) item(matLight, GEO.box, s.x, L + HH - 0.05, s.y, 0.35, 0.05, 1.3, Math.atan2(s.dy, s.dx), 0);
        // extincteur rouge sur le mur du couloir tous les ~22 m, panneau d'affichage entre deux
        for (const s of along(offsetLine(bandCfg.axis, c1 - 0.14), 22, 9)) if (pip(s.x, s.y, poly) && distPoly(s.x, s.y, poly) > 0.5) {
          const ry = Math.atan2(s.dy, s.dx);
          item(C.red, GEO.cyl, s.x, L + 0.75, s.y, 0.17, 0.55, 0.17, ry, 0.02); item(C.dark, GEO.box, s.x, L + 1.07, s.y, 0.08, 0.1, 0.08, ry, 0);
          item('#ffffff', GEO.box, s.x, L + 1.45, s.y, 0.22, 0.22, 0.02, ry, 0);
        }
        for (const s of along(offsetLine(bandCfg.axis, c0 + 0.06), 22, 18)) if (pip(s.x, s.y, poly) && distPoly(s.x, s.y, poly) > 0.8) item(corkTex, GEO.box, s.x, L + 1.6, s.y, 1.6, 0.9, 0.04, Math.atan2(s.dy, s.dx), 0.02);
        // panneaux « sortie de secours » verts lumineux, au plafond, à chaque cage d'escalier
        for (const S of BL.stairs) { const p = S.P(S.len / 2, (c0 + c1) / 2); item(matExit, GEO.box, p[0], L + HH - 0.3, p[1], 0.05, 0.16, 0.42, Math.atan2(S.uy, S.ux), 0.02); }
      }
      // escaliers : deux volées par étage (aller côté couloir, retour côté façade) + palier
      CUR = id + ':s';
      for (const S of BL.stairs) {
        const run = S.len - 3, tA = c1 + 0.1, tB = c1 + 2.8, wA = 2.5, wB = 2.6, ry = Math.atan2(S.uy, S.ux);
        for (const f of S.flights) {
          for (const [from, to, t0, w, dirA] of [[f.L, f.M, tA, wA, 1], [f.M, f.H, tB, wB, -1]]) {
            const n = Math.max(6, Math.ceil((to - from) / 0.17)), d = run / n;
            for (let j = 0; j < n; j++) {
              const top = from + (j + 1) * (to - from) / n, a = dirA > 0 ? 1.5 + (j + 0.5) * d : S.len - 1.5 - (j + 0.5) * d, p = S.P(a, t0 + w / 2);
              const hgt = Math.min(top - from + 0.05, 0.6), y = top - hgt / 2;
              item('#d8d3e2', GEO.box, p[0], y, p[1], d + 0.01, hgt, w, ry, 0.02);
            }
          }
          const pl = S.P(S.len - 0.75, c1 + SD / 2); item('#cfc9d9', GEO.box, pl[0], f.M - 0.1, pl[1], 1.5, 0.2, SD, ry, 0.02);
        }
        // mur central (garde-corps plein) et fond de cage, sur toute la hauteur
        wallSeg(S.P(1.5, c1 + 2.7), S.P(S.len - 1.5, c1 + 2.7), 0, bandB.h - 0.05);
        wallSeg(S.P(0, c1 + SD), S.P(S.len, c1 + SD), 0, bandB.h - 0.05);
        // main courante jaune sur le mur central
        for (const f of S.flights) for (const [from, to, side] of [[f.L, f.M, -1], [f.M, f.H, 1]]) {
          const a0 = side < 0 ? 1.5 : S.len - 1.5, a1 = side < 0 ? S.len - 1.5 : 1.5, p0 = S.P(a0, c1 + 2.7 + side * 0.12), p1 = S.P(a1, c1 + 2.7 + side * 0.12);
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, len = Math.hypot(run, to - from);
          const m = addM(group, GEO.box, C.yellow, [mx, (from + to) / 2 + 0.95, -my], null, [len, 0.07, 0.07], { noLine: true, noShadow: true });
          m.rotation.order = 'YZX'; m.rotation.y = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]); m.rotation.z = Math.atan2(to - from, run);
        }
      }
      BARS.push(BL); return BL;
    }
    for (const kind of ['band', 'ouest']) { const b = D.buildings.find(q => q.kind === kind); if (b && INT[kind] && INT[kind].axis && b.in) buildBar(b, INT[kind], kind); }
    const barOf = (b) => BARS.find(q => q.b === b);
    const BL = BARS[0] || { on: false, levels: [0], stairs: [] };
    // façade de la barre : bandeaux rouges, vraies fenêtres, murs intérieurs (appelé par building())
    function bandFacade(b, cutIn, bar) {
      const lv = bar.levels, blue = b.kind === 'ouest', top = (k) => k + 1 < lv.length ? lv[k + 1] : b.h;
      for (let i = 0; i < b.p.length; i++) {
        const a = b.p[i], c = b.p[(i + 1) % b.p.length], [nx, ny, Ln] = edgeN(a, c); if (Ln < 0.2) continue;
        const gable = isGable(b, a, c);
        for (let k = 1; k < lv.length; k++) {
          const L = lv[k], T = top(k), w0 = L + 1.37, w1 = Math.min(T - 0.5, L + 2.69);
          if (gable) { quad(GZ.inner, a, c, L, T, 0.3, true, FLOOR, L); continue; }
          const cl = blue && k === 1 ? GZ.cladBlue : GZ.clad;   // internat : 1er étage bleu ardoise (photos)
          quad(cl, a, c, L, w0, 0); quad(cl, a, c, w1, T, 0);
          glazeStrip(a, c, w0, w1, BAY / 3, '#8d90a6', true);
          quad(GZ.inner, a, c, L, w0, 0.3, true, FLOOR, L); quad(GZ.inner, a, c, w1, T, 0.3, true, FLOOR, L);
          const ux = (c[0] - a[0]) / Ln, uy = (c[1] - a[1]) / Ln, mid = [(a[0] + c[0]) / 2 - nx * 0.2, (a[1] + c[1]) / 2 - ny * 0.2], ry = Math.atan2(uy, ux);
          GZ.sills.push({ x: mid[0], y: w0 - 0.03, z: -mid[1], sx: Ln, sy: 0.06, sz: 0.34, ry }); GZ.sills.push({ x: mid[0], y: w1 + 0.03, z: -mid[1], sx: Ln, sy: 0.06, sz: 0.34, ry });
        }
        colliders.segs.push([a[0], a[1], c[0], c[1], RDC, b.h]);
      }
      // rez-de-chaussée : grandes vitres sur toute la hauteur
      for (const [p, q] of cutIn) { glazeStrip(p, q, 0.3, RDC - 0.4, 1.7, '#8d90a6', false); quad(GZ.clad, p, q, RDC - 0.4, RDC, 0.0); GZ.frames.push(...(() => { const [nx, ny, Ln] = edgeN(p, q); const m = [(p[0] + q[0]) / 2 - nx * 0.06, (p[1] + q[1]) / 2 - ny * 0.06]; return [{ col: '#8d90a6', x: m[0], y: 0.15, z: -m[1], sx: Ln, sy: 0.3, sz: 0.14, ry: Math.atan2(q[1] - p[1], q[0] - p[0]) }]; })()); }
      // traits d'encre : rive du toit, nez de dalle, angles
      const o = b.o;
      for (let i = 0; i < o.length; i++) {
        const a = o[i], c = o[(i + 1) % o.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 0.2) continue;
        const ry = Math.atan2(c[1] - a[1], c[0] - a[0]), m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        for (const y of [b.h, RDC]) GZ.ink.push({ x: m[0], y, z: -m[1], sx: L + 0.1, sy: 0.12, sz: 0.12, ry });
        const pr = o[(i - 1 + o.length) % o.length], d1 = Math.atan2(a[1] - pr[1], a[0] - pr[0]), turn = Math.abs(((ry - d1 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (turn > 0.3) GZ.ink.push({ x: a[0], y: (RDC + b.h) / 2, z: -a[1], sx: 0.12, sy: b.h - RDC, sz: 0.12, ry: 0 });
      }
    }
    function pavFacade(b, cutP) {
      for (const [p, q] of cutP) { glazeStrip(p, q, 0.35, b.h - 0.5, 1.6, '#f4f3f7', false); const [nx, ny, Ln] = edgeN(p, q), m = [(p[0] + q[0]) / 2 - nx * 0.06, (p[1] + q[1]) / 2 - ny * 0.06]; GZ.frames.push({ col: '#f4f3f7', x: m[0], y: 0.18, z: -m[1], sx: Ln, sy: 0.36, sz: 0.16, ry: Math.atan2(q[1] - p[1], q[0] - p[0]) }); }
    }
    const barAt = (x, y) => BARS.find(q => q.on && pip(x, y, q.b.p));
    const HFLOORS = [];   // bâtiments à un étage (bâtiment informatique) : dalle + escalier droit
    function floorAt(x, y, z) {
      const BL = barAt(x, y);
      if (!BL) {
        const F = HFLOORS.find(q => pip(x, y, q.poly)); if (!F) return 0;
        const lim = (z || 0) + 0.55, dx = x - F.o[0], dy = y - F.o[1], X = dx * F.ex[0] + dy * F.ex[1], Y = dx * F.ey[0] + dy * F.ey[1], st = F.st;
        const inS = (X - st.x0) * (X - st.x1) <= 0 && Y >= Math.min(st.y0, st.y1) && Y <= Math.max(st.y0, st.y1);
        if (inS) { const h = F.L * Math.max(0, Math.min(1, (X - st.x0) / (st.x1 - st.x0))); return h <= lim ? h : 0; }
        return F.L <= lim ? F.L : 0;
      }
      const lim = (z || 0) + 0.55; let best = 0, inShaft = false;
      for (const S of BL.stairs) {
        const c1 = S.c1;
        const dx = x - S.o[0], dy = y - S.o[1], a = dx * S.ux + dy * S.uy, t = dx * S.nx + dy * S.ny;
        if (a < 0 || a > S.len || t < c1 || t > c1 + 5.5) continue;
        if (a <= 1.5) continue;
        inShaft = true;
        const run = S.len - 3, q = Math.max(0, Math.min(1, (a - 1.5) / run));
        for (const f of S.flights) {
          let h;
          if (a > S.len - 1.5) h = f.M; else if (t <= c1 + 2.7) h = f.L + (f.M - f.L) * q; else h = f.H + (f.M - f.H) * q;
          if (h <= lim && h > best) best = h;
        }
      }
      if (!inShaft) for (let k = 1; k < BL.levels.length; k++) { const L = BL.levels[k]; if (L <= lim && L > best) best = L; }
      return best;
    }
    const levelOf = (BL, z) => { let k = 0; for (let i = 1; i < BL.levels.length; i++) if (BL.levels[i] <= (z || 0) + 0.6) k = i; return k; };
    // --- demi-pension : self ---
    CUR = 'pavillon';
    const pavB = D.buildings.find(q => q.kind === 'pavillon'), pavCfg = INT.pavillon;
    if (pavB && pavCfg) {
      pavCfg._doors = pavCfg.doors || [];
      const poly = pavB.p, R0 = minRect(poly), ang = R0.ang, ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
      const fl = flat(poly, matFloorTiles, 0.06); fl.receiveShadow = false;
      flat(poly, matCeil, pavB.h - 0.05);
      const ok = (x, y, m) => pip(x, y, poly) && distPoly(x, y, poly) > (m || 0.8);
      const U = (u, v) => [u * R0.c - v * R0.s, u * R0.s + v * R0.c];
      // Plan du self (repère du rectangle minimal : u vers le nord-nord-est, v vers l'ouest, côté bâtiment ouest).
      // Valeurs par défaut pour ce bâtiment ; surchargeables par interiors.pavillon.self.
      const SF = Object.assign({ kv: 58, ku0: -59.8, ku1: -40, lineU: [-53.5, -40.5], qu: -33.5, retU: [-56.4, -54.2], vMax: 70 }, pavCfg.self || {});
      const P2 = (u, v) => U(u, v), put = (col, u, v, y, sx, sy, sz, rot, line, geo) => { const [x, yy] = U(u, v); item(col, geo || GEO.box, x, y, yy, sx, sy, sz, ang + (rot || 0), line === undefined ? 0.03 : line); };
      const signAt = (txt, u, v, y, w, rot, bg, fg) => { const [x, yy] = U(u, v), t = textTex([txt], 768, 150, bg || '#ff5fa2', fg || '#ffffff', '#2b1d4f', txt.length > 12 ? 70 : 100), sg = sign2(t, w, w * 150 / 768); sg.position.set(x, y, -yy); sg.rotation.y = ang + (rot || 0); group.add(sg); };
      // cuisine : comptoir bas + vitre anti-postillons, mur haut ; mur nord plein ; on la voit au-dessus du comptoir
      const kA = P2(SF.ku0, SF.kv), kB = P2(SF.ku1, SF.kv), kC = P2(SF.ku1, SF.vMax + 2);
      wallSeg(kA, kB, 0, 1.0); wallSeg(kA, kB, 2.25, pavB.h - 2.3); wallSeg(kB, kC, 0, pavB.h - 0.1);
      for (let u = SF.ku0 + 0.6; u < SF.ku1; u += 1.6) put('#bfe4f7', u, SF.kv - 0.05, 1.3, 1.5, 0.55, 0.03, 0, 0);
      // ligne de self : vitrines (entrées, plats chauds, desserts) et rail à plateaux, côté salle
      const dishes = ['#7cc75a', '#ffb347', '#e8473b', '#ffd23f', '#ff8fb8', '#c98f5f'];
      for (let u = SF.lineU[1] - 0.8, j = 0; u > SF.lineU[0]; u -= 1.6, j++) {
        put('#c8ccd8', u, SF.kv - 0.45, 0.45, 1.6, 0.9, 0.8); put('#e9ecf2', u, SF.kv - 0.45, 0.92, 1.6, 0.04, 0.82, 0, 0);
        put(C.grey, u, SF.kv - 1.0, 0.88, 1.6, 0.04, 0.35, 0, 0);   // rail
        put('#9fc4e0', u, SF.kv - 0.3, 1.35, 1.5, 0.04, 0.5, 0, 0);   // vitrine
        for (let q = 0; q < 3; q++) put(dishes[(j * 3 + q) % dishes.length], u - 0.5 + q * 0.5, SF.kv - 0.45, 1.0, 0.28, 0.08, 0.2, 0, 0.01);
      }
      put('#c8ccd8', SF.lineU[1] + 0.6, SF.kv - 0.6, 0.55, 0.9, 1.1, 0.6); for (let q = 0; q < 8; q++) put('#5b8bd9', SF.lineU[1] + 0.6, SF.kv - 0.6, 1.12 + q * 0.035, 0.6, 0.03, 0.42, 0, 0);   // pile de plateaux
      put('#3c3f57', SF.lineU[0] - 0.2, SF.kv - 0.55, 0.55, 0.8, 1.1, 0.6); put(C.screen, SF.lineU[0] - 0.2, SF.kv - 0.85, 1.25, 0.3, 0.25, 0.04, 0, 0);   // borne de badge
      signAt('SELF', (SF.lineU[0] + SF.lineU[1]) / 2, SF.kv - 0.12, 2.75, 3.2);
      signAt('CUISINE', (SF.ku0 + SF.ku1) / 2 + 6, SF.kv - 0.12, 3.6, 2.6, 0, '#ffd23f', '#2b1d4f');
      // retour plateaux : tapis roulant qui passe sous une ouverture vers la plonge
      put('#c8ccd8', (SF.retU[0] + SF.retU[1]) / 2, SF.kv - 0.4, 0.45, SF.retU[1] - SF.retU[0], 0.9, 0.8); put(C.dark, (SF.retU[0] + SF.retU[1]) / 2, SF.kv - 0.4, 0.92, SF.retU[1] - SF.retU[0], 0.04, 0.7, 0, 0);
      for (let q = 0; q < 3; q++) put('#5b8bd9', SF.retU[0] + 0.4 + q * 0.75, SF.kv - 0.4, 0.97, 0.55, 0.03, 0.4, 0, 0);
      signAt('RETOUR PLATEAUX', (SF.retU[0] + SF.retU[1]) / 2, SF.kv - 0.12, 2.0, 2.2, 0, '#5b8bd9');
      for (const u of [SF.retU[0] + 0.3, SF.retU[1] + 0.6]) { put('#5fa35a', u, SF.kv - 1.3, 0.45, 0.5, 0.9, 0.5, 0, 0.02, GEO.cyl); }   // poubelles de tri
      // équipement de la cuisine (on ne peut pas y entrer)
      const kv0 = SF.kv + 0.8, kv1 = SF.vMax - 0.6;
      for (let u = SF.ku0 + 1.5; u < SF.ku1 - 1; u += 2.2) { put('#d7dbe5', u, kv1, 0.45, 2.0, 0.9, 0.7); put('#3c3f57', u, kv1 + 0.1, 1.6, 1.8, 0.9, 0.4); }   // fourneaux et hottes
      for (let u = SF.ku0 + 3; u < SF.ku1 - 3; u += 4.5) { put('#e9ecf2', u, (kv0 + kv1) / 2, 0.45, 3.2, 0.9, 1.2); put('#c8ccd8', u, (kv0 + kv1) / 2, 1.05, 0.7, 0.4, 0.7, 0, 0.02, GEO.cyl); }   // plans de travail, marmites
      put('#e9ecf2', SF.ku0 + 1.5, kv0 + 1.5, 1.1, 2.4, 2.2, 1.2); put(C.dark, SF.ku0 + 1.5, kv0 + 1.5, 1.5, 0.04, 0.3, 0.2, 0, 0);   // lave-vaisselle à tunnel
      put('#f4f6fa', SF.ku1 - 1.2, kv1 - 0.4, 1.1, 2.0, 2.2, 1.4); put(C.grey, SF.ku1 - 2.0, kv1 - 0.4, 1.1, 0.06, 0.7, 0.08, 0, 0);   // chambre froide
      // entrée et file d'attente : barrières, îlot à salades, fontaine
      for (let v = SF.kv + 1.6; v < SF.vMax - 1.5; v += 2.4) { put(C.grey, SF.qu - 2.6, v, 0.5, 3.2, 0.05, 0.05, Math.PI / 2, 0); for (const du of [-1.6, 1.6]) put(C.grey, SF.qu - 2.6, v + du, 0.5, 0.06, 1.0, 0.06, 0, 0, GEO.cyl); }
      put('#c8ccd8', SF.ku1 + 2.6, SF.kv - 3.4, 0.45, 2.6, 0.9, 1.1); put('#9fc4e0', SF.ku1 + 2.6, SF.kv - 3.4, 1.3, 2.4, 0.04, 0.6, 0, 0);
      for (let q = 0; q < 4; q++) put(['#7cc75a', '#e8473b', '#ffd23f', '#ff8fb8'][q], SF.ku1 + 1.6 + q * 0.65, SF.kv - 3.4, 0.96, 0.5, 0.1, 0.4, 0, 0.01);
      { const [x, yy] = U(SF.ku1 + 2.6, SF.kv - 3.4); colliders.circles.push({ x, y: yy, r: 1.2 }); }
      put('#9fd0f0', SF.qu + 0.6, SF.vMax - 1.0, 0.55, 0.5, 1.1, 0.5); put(C.white, SF.qu + 0.6, SF.vMax - 1.0, 1.15, 0.55, 0.1, 0.55, 0, 0);   // fontaine à eau
      signAt('ENTRÉE', SF.qu, SF.vMax - 0.2, 2.6, 1.8, Math.PI / 2, '#7cc75a');
      // zones (la plus précise d'abord)
      const rect = (u0, u1, v0, v1) => [P2(u0, v0), P2(u1, v0), P2(u1, v1), P2(u0, v1)];
      intRooms.push({ poly: rect(SF.ku0, SF.ku1, SF.kv, SF.vMax + 2), n: 'Cuisine' });
      intRooms.push({ poly: rect(SF.retU[0] - 0.5, SF.retU[1] + 0.8, SF.kv - 3, SF.kv), n: 'Retour plateaux' });
      intRooms.push({ poly: rect(SF.lineU[0] - 0.5, SF.lineU[1] + 1.5, SF.kv - 3, SF.kv), n: 'Ligne de self' });
      intRooms.push({ poly: rect(SF.ku1, SF.qu + 3, SF.kv - 1, SF.vMax + 2), n: 'Entrée du self (file d\u2019attente)' });
      // tables de 6, hors cuisine, ligne et file d'attente
      let k = 0;
      for (let u = R0.u0 + 2.5; u < R0.u1 - 1.5; u += 3.0) for (let v = R0.v0 + 2.6; v < SF.kv - 4.8; v += 2.6) {
        const [x, y] = U(u, v); if (!ok(x, y, 1.4)) continue;
        if (u > SF.ku1 - 1 && v > SF.kv - 6) continue;   // près de l'îlot à salades
        item(C.white, GEO.box, x, 0.74, y, 0.85, 0.05, 1.9, ang, 0.03); item(C.grey, GEO.box, x, 0.37, y, 0.1, 0.72, 1.6, ang, 0);
        for (const dv of [-0.6, 0, 0.6]) for (const du of [-0.62, 0.62]) { const p = [x + ux * du + nx * dv, y + uy * du + ny * dv]; item(chairCols[(k++) % 4], GEO.box, p[0], 0.46, p[1], 0.42, 0.05, 0.42, ang, 0.03); }
      }
      for (let u = R0.u0 + 2; u < R0.u1 - 1; u += 3.5) for (let v = R0.v0 + 2; v < R0.v1 - 1; v += 3.5) { const [x, y] = U(u, v); if (ok(x, y, 0.5)) item(matLight, GEO.box, x, pavB.h - 0.08, y, 1.2, 0.05, 0.3, ang, 0); }
      intRooms.push({ poly, n: pavCfg.name || 'Réfectoire' });
    }
    // --- construction des instances ---
    // --- grands volumes sur un niveau : gymnase et ateliers ---
    //  Plan dans D.interiors.<kind> : repère F (origine o, angle ang en degrés), salles/zones en rectangles [X0, Y0, X1, Y1]
    //  dans ce repère, cloisons [X0, Y0, X1, Y1, [centre, largeur], ...] avec leurs portes, portes extérieures [x, y, largeur].
    const INDOOR = [];   // { poly, h, name } : bâtiments à un niveau où l'on peut entrer
    const innerBy = new Map();   // matériau -> quads des murs intérieurs
    const innerQuad = (mat, a, b, y0, y1, off, vs, vb) => { if (!innerBy.has(mat)) innerBy.set(mat, []); quad(innerBy.get(mat), a, b, y0, y1, off, true, vs, vb); };
    GEO.torusH = (() => { const g = new THREE.TorusGeometry(1, 0.09, 6, 18); g.rotateX(Math.PI / 2); return g; })();
    const hallWallTex = (h, base, baseH, win0, win1) => toonMap(cvTex(64, 256, (g, w, hh) => {
      const Y = (m) => hh - m / h * hh;
      g.fillStyle = '#eef0f5'; g.fillRect(0, 0, w, hh);
      g.fillStyle = base; g.fillRect(0, Y(baseH), w, hh - Y(baseH)); g.fillStyle = 'rgba(0,0,0,0.12)'; for (let x = 0; x < w; x += 16) g.fillRect(x, Y(baseH), 1, hh - Y(baseH));
      g.fillStyle = '#c9cede'; g.fillRect(0, Y(baseH) - 2, w, 3);
      g.fillStyle = '#8d90a6'; g.fillRect(0, Y(win1) - 3, w, Y(win0) - Y(win1) + 6); g.fillStyle = '#fff1c4'; g.fillRect(3, Y(win1), w - 6, Y(win0) - Y(win1));
    }));
    const courtTex = cvTex(1024, 512, (g, w, h) => {   // terrain de basket + handball (lignes)
      g.clearRect(0, 0, w, h); g.lineWidth = 6;
      const box = (c, x, y, ww, hh) => { g.strokeStyle = c; g.strokeRect(x, y, ww, hh); };
      g.fillStyle = 'rgba(70,130,200,0.55)'; g.fillRect(40, 40, w - 80, h - 80);
      box('#ffffff', 40, 40, w - 80, h - 80);
      g.strokeStyle = '#ffffff'; g.beginPath(); g.moveTo(w / 2, 40); g.lineTo(w / 2, h - 40); g.stroke();
      g.beginPath(); g.arc(w / 2, h / 2, 60, 0, Math.PI * 2); g.stroke();
      for (const s of [1, -1]) {
        const x0 = s > 0 ? 40 : w - 40;
        g.fillStyle = 'rgba(232,71,59,0.65)'; g.fillRect(s > 0 ? x0 : x0 - 190, h / 2 - 70, 190, 140); box('#ffffff', s > 0 ? x0 : x0 - 190, h / 2 - 70, 190, 140);
        g.beginPath(); g.arc(x0 + s * 190, h / 2, 70, -Math.PI / 2, Math.PI / 2, s < 0); g.stroke();
        g.beginPath(); g.arc(x0 + s * 50, h / 2, 225, -Math.PI / 2 + 0.25, Math.PI / 2 - 0.25, s < 0); g.stroke();
        g.strokeStyle = '#ffd23f'; g.beginPath(); g.arc(x0, h / 2, 250, -Math.PI / 2 + 0.05, Math.PI / 2 - 0.05, s < 0); g.stroke(); g.strokeStyle = '#ffffff';
      }
    });
    const parquetTex = cvTex(128, 128, (g, w, h) => { const r = rng(17); g.fillStyle = '#e0b07a'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 8) for (let x = (y / 8 % 2) * 24; x < w; x += 48) { g.fillStyle = ['#d9a86f', '#e6b984', '#dcae78'][Math.floor(r() * 3)]; g.fillRect(x, y, 46, 7); } }, [1 / 4, 1 / 4]);
    const concreteTex = cvTex(128, 128, (g, w, h) => { const r = rng(5); g.fillStyle = '#c3c6cf'; g.fillRect(0, 0, w, h); for (let i = 0; i < 400; i++) { g.fillStyle = r() < 0.5 ? '#b8bbc5' : '#cfd2da'; g.fillRect(r() * w, r() * h, 2, 2); } g.fillStyle = '#aeb2bd'; g.fillRect(0, 0, w, 1); g.fillRect(0, 0, 1, h); }, [1 / 6, 1 / 6]);
    const pegTex = toonMap(cvTex(128, 64, (g, w, h) => { g.fillStyle = '#c98f5f'; g.fillRect(0, 0, w, h); g.fillStyle = '#9c6a40'; for (let x = 4; x < w; x += 8) for (let y = 4; y < h; y += 8) g.fillRect(x, y, 2, 2); const r = rng(11); for (let k = 0; k < 9; k++) { g.fillStyle = ['#e8473b', '#3c3f57', '#5b8bd9', '#ffd23f'][k % 4]; const x = 8 + k * 13, y = 10 + r() * 20; g.fillRect(x, y, 4, 22 + r() * 10); } }));
    const panelElecTex = toonMap(cvTex(64, 96, (g, w, h) => { g.fillStyle = '#e9ecf2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3c3f57'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4); const r = rng(23); for (let k = 0; k < 18; k++) { g.fillStyle = ['#e8473b', '#3c3f57', '#5b8bd9', '#ffd23f', '#7cc75a'][Math.floor(r() * 5)]; g.beginPath(); g.arc(10 + (k % 4) * 15, 14 + Math.floor(k / 4) * 16, 3.5, 0, 7); g.fill(); } g.fillStyle = '#2a2e45'; g.fillRect(12, 72, 40, 14); }));
    const scoreTex = toonMap(cvTex(128, 64, (g, w, h) => { g.fillStyle = '#2a2e45'; g.fillRect(0, 0, w, h); g.font = 'bold 28px monospace'; g.textAlign = 'center'; g.fillStyle = '#ff5f4a'; g.fillText('12', 32, 40); g.fillStyle = '#ffd23f'; g.fillText('10', 96, 40); g.fillStyle = '#7cc75a'; g.font = 'bold 14px monospace'; g.fillText('LOCAUX   VISITEURS', 64, 58); }));
    function hallInterior(b, cfg) {
      CUR = b.kind;
      const a = (cfg.frame.ang || 0) * Math.PI / 180, ex = [Math.cos(a), Math.sin(a)], ey = [-ex[1], ex[0]], o = cfg.frame.o;
      const P = (X, Y) => [o[0] + ex[0] * X + ey[0] * Y, o[1] + ex[1] * X + ey[1] * Y];
      const H = b.h, ok = (x, y, m) => pip(x, y, b.p) && distPoly(x, y, b.p) > (m === undefined ? 0.3 : m);
      const put = (mat, X, Y, y, sx, sy, sz, rot, line, geo) => { const p = P(X, Y); if (!ok(p[0], p[1], 0.15)) return; item(mat, geo || GEO.box, p[0], y, p[1], sx, sy, sz, a + (rot || 0), line === undefined ? 0.03 : line); };
      cfg._doors = cfg.doors || [];
      const UP = cfg.upper, LU = UP ? UP.L : 0;
      INDOOR.push({ poly: b.p, h: H, name: cfg.name || b.name, up: LU, kind: b.kind });
      // sol, plafond, faces intérieures des murs (avec les portes), poutres et éclairage
      const fl = flat(b.p, cfg.floor === 'carrelage' ? matFloorTiles : toonMap(cfg.floor === 'parquet' ? parquetTex : concreteTex), 0.035); fl.receiveShadow = false;
      const ce = flat(b.p, toon(cfg.ceil || '#e7e5ee', { side: THREE.DoubleSide }), H - 0.12); camBlockers.push(ce);
      const wmat = cfg.floor === 'parquet' ? hallWallTex(H, '#c98f5f', 2.0, H - 3.2, H - 1.1) : hallWallTex(H, '#8f97a8', 1.3, H - 2.0, H - 0.7);
      if (!UP) for (const [p, q] of cutPoly(b.p, cfg._doors)) innerQuad(wmat, p, q, 0, H - 0.1, 0.22, H, 0);
      else {   // deux niveaux : une bande de fenêtres par niveau, dalle de l'étage avec la trémie de l'escalier
        const w0 = hallWallTex(LU, '#8f97a8', 1.0, 1.0, 3.0), w1 = hallWallTex(H - LU, '#8f97a8', 0.9, 1.0, 3.0);
        for (const [p, q] of cutPoly(b.p, cfg._doors)) innerQuad(w0, p, q, 0, LU, 0.22, LU, 0);
        for (let i = 0; i < b.p.length; i++) innerQuad(w1, b.p[i], b.p[(i + 1) % b.p.length], LU, H - 0.1, 0.22, H - LU, LU);
        const st = UP.stair, hole = [P(st.x0, st.y0), P(st.x1, st.y0), P(st.x1, st.y1), P(st.x0, st.y1)];
        flatHoles(b.p, [hole], matFloorTiles, LU + 0.02);
        const und = flatHoles(b.p, [hole], toon('#eceaf2', { side: THREE.DoubleSide }), LU - 0.04); camBlockers.push(und);
        // escalier droit : marches pleines, du bas (x0) vers le haut (x1)
        const n = Math.ceil(LU / 0.17), run = st.x1 - st.x0, wY = st.y1 - st.y0;
        for (let j = 0; j < n; j++) { const top = (j + 1) * LU / n, X = st.x0 + (j + 0.5) * run / n, p = P(X, (st.y0 + st.y1) / 2); item('#d8d3e2', GEO.box, p[0], top / 2, p[1], Math.abs(run / n) + 0.01, top, wY, a, 0.02); }
        // mur sous l'escalier (côté hall), garde-corps autour de la trémie à l'étage, main courante jaune
        wallSeg(P(st.x0, st.y0), P(st.x1, st.y0), 0, LU - 0.1);
        wallSeg(P(st.x1, st.y0), P(st.x1, st.y1), 0, LU - 0.1);
        wallSeg(P(st.x1 - Math.sign(run) * 0.0, st.y0), P(st.x0, st.y0), LU, 1.0);
        wallSeg(P(st.x0, st.y0), P(st.x0, st.y1), LU, 1.0);
        { const p0 = P(st.x0, st.y0 + 0.12), p1 = P(st.x1, st.y0 + 0.12), m = addM(group, GEO.box, C.yellow, [(p0[0] + p1[0]) / 2, LU / 2 + 0.95, -(p0[1] + p1[1]) / 2], null, [Math.hypot(run, LU), 0.07, 0.07], { noLine: true, noShadow: true });
          m.rotation.order = 'YZX'; m.rotation.y = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]); m.rotation.z = Math.atan2(LU, Math.abs(run)); }
        HFLOORS.push({ poly: b.p, L: LU, o, ex, ey, st });
        // cloisons et salles de l'étage
        for (const w of UP.walls || []) {
          const [X0, Y0, X1, Y1] = w, gaps = w.slice(4), L = Math.hypot(X1 - X0, Y1 - Y0), ux = (X1 - X0) / L, uy = (Y1 - Y0) / L;
          const cuts = [0]; for (const [c, wd] of gaps.sort((p, q) => p[0] - q[0])) cuts.push(c - wd / 2, c + wd / 2); cuts.push(L);
          for (let k = 0; k < cuts.length; k += 2) if (cuts[k + 1] - cuts[k] > 0.1) for (const [p, q] of clipSeg(P(X0 + ux * cuts[k], Y0 + uy * cuts[k]), P(X0 + ux * cuts[k + 1], Y0 + uy * cuts[k + 1]), b.p)) wallSeg(p, q, LU, H - LU - 0.15);
        }
        const putU = (mat, X, Y, y, sx, sy, sz, rot, line, geo) => put(mat, X, Y, y + LU, sx, sy, sz, rot, line, geo);
        for (const r of UP.rooms || []) {
          const [X0, Y0, X1, Y1] = r.r, W = X1 - X0, Dd = Y1 - Y0, cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
          intRooms.push({ poly: [P(X0, Y0), P(X1, Y0), P(X1, Y1), P(X0, Y1)], n: r.n, k: 1, hall: b.kind });
          hallFurnish(r.t, { put: putU, place: () => {}, X0, Y0, X1, Y1, W, D: Dd, cx, cy, H: H - LU });
          if (r.sign) { const sp = P(r.sign[0], r.sign[1]); doorSign(r.n, sp[0], sp[1], a + (r.sign[2] ? Math.PI / 2 : 0), LU + 2.3); }
          for (let X = X0 + 2; X < X1 - 1; X += 3.2) for (let Y = Y0 + 2; Y < Y1 - 1; Y += 3) putU(matLight, X, Y, H - LU - 0.17, 1.2, 0.05, 0.3, 0, 0);
        }
        if (UP.corridor) intRooms.push({ poly: UP.corridor.map(q => P(q[0], q[1])), n: UP.corridorName || 'Couloir', k: 1, hall: b.kind });
      }
      const bb = (() => { let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity; for (const p of b.p) { const dx = p[0] - o[0], dy = p[1] - o[1], X = dx * ex[0] + dy * ex[1], Y = dx * ey[0] + dy * ey[1]; X0 = Math.min(X0, X); X1 = Math.max(X1, X); Y0 = Math.min(Y0, Y); Y1 = Math.max(Y1, Y); } return [X0, Y0, X1, Y1]; })();
      const bs = cfg.beams || 6;
      if (!UP) for (let Y = bb[1] + bs; Y < bb[3] - 1; Y += bs) for (const [p, q] of clipSeg(P(bb[0] - 1, Y), P(bb[2] + 1, Y), b.p)) {
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1) continue;
        item('#6f7388', GEO.box, (p[0] + q[0]) / 2, H - 0.55, (p[1] + q[1]) / 2, L, 0.7, 0.22, Math.atan2(q[1] - p[1], q[0] - p[0]), 0.02);
      }
      for (let X = bb[0] + 3; X < bb[2] - 1; X += 6) for (let Y = bb[1] + 3; Y < bb[3] - 1; Y += bs) { const p = P(X, Y); if (ok(p[0], p[1], 1)) item(matLight, GEO.box, p[0], (UP ? LU - 0.1 : H - 0.95), p[1], 1.6, 0.12, 0.6, a, 0); }
      // poteaux métalliques (ateliers)
      if (cfg.columns) for (let X = bb[0] + cfg.columns; X < bb[2] - 1; X += cfg.columns) for (let Y = bb[1] + cfg.columns; Y < bb[3] - 1; Y += cfg.columns) {
        const p = P(X, Y); if (!ok(p[0], p[1], 1.5)) continue;
        if ((cfg.rooms || []).some(r => r.t === 'magasin' && X > r.r[0] && X < r.r[2] && Y > r.r[1] && Y < r.r[3])) continue;
        item('#5b8bd9', GEO.box, p[0], H / 2, p[1], 0.32, H, 0.32, a, 0.03); item(C.yellow, GEO.box, p[0], 0.6, p[1], 0.4, 1.2, 0.4, a, 0.02);
        colliders.circles.push({ x: p[0], y: p[1], r: 0.25 });
      }
      // cloisons
      for (const w of cfg.walls || []) {
        const [X0, Y0, X1, Y1] = w, gaps = w.slice(4), L = Math.hypot(X1 - X0, Y1 - Y0), ux = (X1 - X0) / L, uy = (Y1 - Y0) / L;
        const cuts = [0]; for (const [c, wd] of gaps.sort((p, q) => p[0] - q[0])) cuts.push(c - wd / 2, c + wd / 2); cuts.push(L);
        for (let k = 0; k < cuts.length; k += 2) if (cuts[k + 1] - cuts[k] > 0.1) for (const [p, q] of clipSeg(P(X0 + ux * cuts[k], Y0 + uy * cuts[k]), P(X0 + ux * cuts[k + 1], Y0 + uy * cuts[k + 1]), b.p)) wallSeg(p, q, 0, (w.h || (UP ? LU : H)) - 0.15);
      }
      // salles / zones
      for (const r of cfg.rooms || []) {
        const [X0, Y0, X1, Y1] = r.r, W = X1 - X0, D = Y1 - Y0, cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
        intRooms.push({ poly: [P(X0, Y0), P(X1, Y0), P(X1, Y1), P(X0, Y1)], n: r.n, k: 0, hall: b.kind });
        if (cfg.zoneLines) {   // marquage jaune au sol autour de la zone
          const loop = [P(X0, Y0), P(X1, Y0), P(X1, Y1), P(X0, Y1), P(X0, Y0)], m = ribbon(loop, 0.12, toon(C.yellow), 0.06); m.receiveShadow = false;
          const sT = textTex([r.n], 768, 120, '#ffd23f', '#2b1d4f', '#2b1d4f', r.n.length > 22 ? 52 : 64), sg = sign2(sT, Math.min(W - 1, 6), Math.min(W - 1, 6) * 120 / 768), sp = P(cx, cy);
          sg.position.set(sp[0], H - 1.9, -sp[1]); sg.rotation.y = a; group.add(sg);
          for (const dx of [-1, 1]) { const q = P(cx + dx * Math.min(W - 1, 6) * 0.42, cy); addM(group, GEO.box, '#3c3f57', [q[0], H - 1.1, -q[1]], null, [0.03, 1.2, 0.03], { noLine: true, noShadow: true }); }
        }
        const place = (m, X, Y, y) => { const g = new THREE.Group(), p = P(X, Y); g.position.set(p[0], y, -p[1]); g.rotation.y = a; g.add(m); group.add(g); };
        hallFurnish(r.t, { put, place, X0, Y0, X1, Y1, W, D, cx, cy, H });
      }
    }
    function hallFurnish(t, R) {
      const { put, X0, Y0, X1, Y1, W, D, cx, cy, H } = R, cyl = GEO.cyl;
      const bench = (X, Y, len, alongY) => { put(C.woodD, X, Y, 0.45, alongY ? 0.35 : len, 0.06, alongY ? len : 0.35); put(C.grey, X, Y, 0.22, alongY ? 0.3 : len - 0.2, 0.44, alongY ? len - 0.2 : 0.3, 0, 0); };
      const table = (X, Y, w, d, col) => { put(col || C.wood, X, Y, 0.76, w, 0.06, d); put(C.grey, X, Y, 0.38, w - 0.1, 0.74, 0.05, 0, 0); };
      if (t === 'info') {   // salle informatique : rangées de postes face au tableau
        put(C.white, cx, Y1 - 0.1, 1.55, Math.min(W - 2, 4), 1.2, 0.05, 0, 0.02); put(C.grey, cx, Y1 - 0.15, 0.95, Math.min(W - 2, 4) + 0.1, 0.05, 0.25, 0, 0);
        put('#e9ecf2', cx, Y1 - 0.12, 2.5, 2.2, 1.3, 0.04, 0, 0); table(cx + Math.min(W / 2 - 2, 3), Y1 - 1.6, 1.6, 0.8); put(C.screen, cx + Math.min(W / 2 - 2, 3), Y1 - 1.4, 1.0, 0.5, 0.34, 0.04, 0, 0);
        for (let Y = Y0 + 1.6; Y < Y1 - 3.2; Y += 2.1) for (const half of [-1, 1]) {
          const len = Math.min(W / 2 - 1.6, 6.4), X = cx + half * (len / 2 + 0.7);
          table(X, Y, len, 0.75, '#f1e3c4');
          for (let k = 0; k < Math.floor(len / 1.1); k++) { const xx = X - len / 2 + 0.55 + k * 1.1; put(C.screen, xx, Y + 0.18, 1.02, 0.5, 0.34, 0.04, 0, 0); put(C.dark, xx, Y + 0.22, 0.86, 0.12, 0.06, 0.12, 0, 0); put(C.dark, xx + 0.32, Y - 0.12, 0.8, 0.12, 0.03, 0.3, 0, 0); put(chairCols[k & 3], xx, Y - 0.6, 0.46, 0.42, 0.05, 0.42); put(chairCols[k & 3], xx, Y - 0.82, 0.72, 0.42, 0.46, 0.05); }
        }
        put('#3c3f57', X0 + 0.5, Y0 + 0.6, 1.0, 0.7, 2.0, 0.7);   // baie réseau
      } else if (t === 'hallinfo') {   // grand hall presque vide
        for (const X of [X0 + 4, cx, X1 - 4]) { put(C.woodD, X, Y0 + 1.0, 0.45, 2.4, 0.06, 0.45); put(C.grey, X, Y0 + 1.0, 0.22, 2.2, 0.44, 0.3, 0, 0); }
        put(screenTex, X1 - 0.12, cy, 2.0, 0.08, 1.0, 1.8, 0, 0.02);
        put('#e8473b', X1 - 0.6, Y0 + 3, 0.95, 0.9, 1.9, 0.8); put('#9fd0f0', X1 - 1.06, Y0 + 3, 1.2, 0.02, 0.9, 0.6, 0, 0);   // distributeur
        for (const [X, Y] of [[X0 + 0.8, Y1 - 4], [X0 + 0.8, Y0 + 0.8], [X1 - 0.8, Y1 - 0.8]]) { put('#c9704f', X, Y, 0.25, 0.4, 0.5, 0.4, 0, 0, cyl); put('#5fb04a', X, Y, 0.95, 0.7, 0.9, 0.7, 0, 0, GEO.sph); }
        put(C.grey, X0 + 0.15, cy, 1.6, 0.05, 1.3, 3.2, 0, 0.02); put('#f1e3c4', X0 + 0.18, cy, 1.6, 0.04, 1.2, 3.0, 0, 0);   // panneau d'affichage
      } else if (t === 'wc') {
        for (let X = X0 + 0.9; X < X1 - 0.8; X += 1.5) { put('#bcd8f1', X + 0.75, Y1 - 0.9, 1.0, 0.05, 2.0, 1.6, Math.PI / 2, 0); put(C.white, X, Y1 - 0.4, 0.4, 0.45, 0.45, 0.6); }
        for (let X = X0 + 1; X < X1 - 1; X += 1.1) put(C.white, X, Y0 + 0.35, 0.85, 0.5, 0.12, 0.4);
      } else if (t === 'gymnase') {
        // terrain : lignes peintes sur un plan au-dessus du parquet
        const cw = Math.min(W - 2, 28), cd = Math.min(D - 7, 15);
        const pc = (() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd), new THREE.MeshBasicMaterial({ map: courtTex, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 1; return m; })();
        const mid = Y0 + 4 + cd / 2; R.place(pc, cx, mid, 0.05);
        for (const s of [-1, 1]) {   // paniers de basket
          const X = cx + s * (cw / 2 - 1.2);
          put('#f6f6f9', X + s * 0.05, mid, 3.3, 0.05, 1.05, 1.8, 0, 0.02); put('#e8473b', X - s * 0.02, mid, 3.15, 0.04, 0.45, 0.59, 0, 0);
          put('#ff7a2f', X - s * 0.3, mid, 3.05, 0.23, 0.23, 0.23, 0, 0, GEO.torusH);
          put(C.grey, X + s * 1.0, mid, 3.4, 2.0, 0.12, 0.12, 0, 0.02); put(C.grey, X + s * 1.95, mid, 1.9, 0.18, 3.8, 0.18, 0, 0.02);
          put('#3c64b5', X + s * 1.95, mid, 0.55, 0.9, 1.1, 1.4);   // protection
        }
        for (const s of [-1, 1]) {   // buts de hand : poteaux et barre rayés rouge et blanc, filet
          const X = cx + s * (cw / 2 - 0.1);
          for (const d of [-1.5, 1.5]) { put('#e8473b', X, mid + d, 1.0, 0.08, 2.0, 0.08, 0, 0.02); put('#ffffff', X, mid + d, 0.5, 0.09, 0.4, 0.09, 0, 0); put('#ffffff', X, mid + d, 1.3, 0.09, 0.4, 0.09, 0, 0); }
          put('#e8473b', X, mid, 2.0, 0.08, 0.08, 3.08, 0, 0.02); put('#ffffff', X, mid, 2.0, 0.09, 0.09, 0.6, 0, 0);
          put('#e9ecf2', X + s * 0.9, mid, 1.0, 0.03, 2.0, 3.0, 0, 0); put('#e9ecf2', X + s * 0.45, mid, 2.0, 0.9, 0.03, 3.0, 0, 0);
        }
        // gradins le long du mur sud
        for (let k = 0; k < 3; k++) put(k % 2 ? '#5b8bd9' : '#3c64b5', cx, Y0 + 0.6 + k * 0.75, 0.22 + k * 0.42, Math.min(W - 4, 18), 0.44 + k * 0.84, 0.75);
        put(scoreTex, cx, Y1 - 0.15, 4.8, 3.2, 1.6, 0.12);   // tableau d'affichage
        // mur d'escalade sur la cloison nord
        const r = rng(91); put('#d8cdbd', X0 + 4.6, Y1 - 0.12, H / 2 - 0.5, 8, H - 1.8, 0.12, 0, 0.02);
        for (let k = 0; k < 70; k++) put(['#e8473b', '#ffd23f', '#5b8bd9', '#7cc75a', '#ff8fb8', '#8f6fd0'][k % 6], X0 + 1.0 + r() * 7.2, Y1 - 0.22, 0.4 + r() * (H - 3), 0.18 + r() * 0.14, 0.14 + r() * 0.1, 0.12, r(), 0.01);
        put('#3c64b5', X0 + 4.6, Y1 - 1.2, 0.2, 8, 0.4, 2.0);   // tapis de réception
        for (const dx of [1, 6.5]) bench(cx + dx, Y1 - 0.5, 4, false);
      } else if (t === 'dojo') {
        const r = rng(13), tw = Math.min(W / 2 - 1, 10);
        for (let X = X0 + 1.2; X < X0 + 1.2 + tw; X += 2) for (let Y = Y0 + 1.5; Y < Y1 - 1.5; Y += 1) put(((X - X0) / 2 + (Y - Y0) | 0) % 2 ? '#3c64b5' : '#e8473b', X + 1, Y + 0.5, 0.03, 1.98, 0.06, 0.98, 0, 0);   // tatamis
        for (let Y = Y0 + 1; Y < Y1 - 1; Y += 1.0) { put(C.wood, X0 + 0.15, Y, 1.25, 0.12, 2.5, 0.9, 0, 0.02); for (let k = 0; k < 9; k++) put(C.woodD, X0 + 0.22, Y, 0.2 + k * 0.28, 0.06, 0.05, 0.86, 0, 0); }   // espaliers
        put('#cfe8f5', cx - 1, Y1 - 0.08, 1.4, 6, 2.0, 0.04, 0, 0.02);   // miroir
        const gx = X0 + tw + 2.5;
        put(C.woodD, gx + 3, cy, 1.2, 5, 0.12, 0.12, 0, 0.02); for (const d of [-2, 2]) put(C.grey, gx + 3 + d, cy, 0.6, 0.1, 1.2, 0.5, 0, 0);   // poutre
        for (let k = 0; k < 5; k++) put(k ? '#e8e1d2' : '#e8473b', gx + 1, cy + 3.5, 0.18 + k * 0.24, 1.6 - k * 0.06, 0.24, 0.9 - k * 0.04);   // plinth
        for (let k = 0; k < 6; k++) put('#5b8bd9', gx + 5, cy + 3.5, 0.06 + k * 0.1, 2.0, 0.1, 1.0, k * 0.05, 0.01);   // pile de tapis
        for (const d of [-1.5, 0, 1.5]) put('#d9c39a', gx + 2 + d, cy - 3.5, H / 2 + 0.6, 0.05, H - 1.6, 0.05, 0, 0, cyl);   // cordes
        put('#ffd23f', gx + 5.2, cy - 3, 0.3, 0.6, 0.6, 0.6, 0, 0.02, GEO.sph); put('#7cc75a', gx + 5.9, cy - 2.6, 0.25, 0.5, 0.5, 0.5, 0, 0.02, GEO.sph);   // ballons
      } else if (t === 'vestiaire') {
        bench(X0 + 0.5, cy, D - 1.4, true); bench(X1 - 0.5, cy, D - 1.4, true);
        for (const X of [X0 + 0.12, X1 - 0.12]) { put(C.grey, X, cy, 1.7, 0.06, 0.06, D - 1.4, 0, 0); for (let Y = Y0 + 1; Y < Y1 - 0.8; Y += 0.5) put(C.dark, X, Y, 1.62, 0.12, 0.12, 0.04, 0, 0); }
        for (let Y = Y0 + 0.9; Y < Y0 + 3; Y += 1.0) put('#9fc4e0', cx, Y, 1.0, 0.05, 2.0, 0.9, Math.PI / 2, 0);
      } else if (t === 'bureau') {
        table(cx, cy, 1.6, 0.8); put(C.screen, cx, cy + 0.2, 1.0, 0.5, 0.34, 0.04, 0, 0); put('#c8ccd8', X0 + 0.4, cy, 1.0, 0.5, 2.0, 1.4);
        for (let k = 0; k < 6; k++) put(['#ffd23f', '#e8473b', '#5b8bd9'][k % 3], X1 - 0.5, Y0 + 0.6 + k * 0.5, 0.25, 0.4, 0.4, 0.4, 0, 0.02, GEO.sph);   // ballons
      } else if (t === 'usinage') {   // tours et fraiseuses
        for (let X = X0 + 2; X < X1 - 1.5; X += 3.4) for (let Y = Y0 + 1.6; Y < Y1 - 1; Y += 3.6) {
          if (((X - X0) / 3.4 | 0) % 2) { put('#6f9a7c', X, Y, 0.45, 2.4, 0.9, 0.8); put('#5a7f66', X, Y, 1.05, 2.2, 0.3, 0.55); put(C.grey, X - 0.9, Y, 1.05, 0.3, 0.32, 0.32, Math.PI / 2, 0.02, cyl); put(C.dark, X + 0.9, Y, 1.2, 0.5, 0.6, 0.6); }
          else { put('#6f9a7c', X, Y, 0.55, 1.1, 1.1, 0.9); put('#6f9a7c', X, Y - 0.3, 1.6, 0.6, 1.1, 0.5); put(C.grey, X, Y + 0.05, 1.0, 1.4, 0.12, 0.5); put(C.dark, X, Y + 0.1, 1.45, 0.12, 0.5, 0.12, 0, 0, cyl); }
          put(C.yellow, X, Y + 1.15, 0.01, 2.6, 0.02, 0.08, 0, 0);
        }
      } else if (t === 'elec') {   // panneaux d'électrotechnique et établis
        for (let X = X0 + 2; X < X1 - 1.5; X += 3.0) for (let Y = Y0 + 1.6; Y < Y1 - 1.2; Y += 4.2) {
          table(X, Y, 2.4, 0.9, '#d6d9e2'); put(panelElecTex, X, Y + 0.35, 1.55, 2.2, 1.4, 0.06); put(C.screen, X - 0.7, Y - 0.1, 0.95, 0.4, 0.3, 0.3, 0, 0.02);
          put(C.blue, X, Y - 0.85, 0.46, 0.42, 0.05, 0.42); put(C.blue, X + 0.8, Y - 0.85, 0.46, 0.42, 0.05, 0.42);
        }
        put('#3c3f57', X1 - 0.4, cy, 1.1, 0.5, 2.2, Math.min(D - 2, 6));   // armoire électrique
      } else if (t === 'robot') {   // bras robotisés derrière une barrière, convoyeur
        for (let X = X0 + 3; X < X1 - 2.5; X += 6) {
          const Y = Y0 + 3.5;
          put(C.grey, X, Y, 0.3, 1.0, 0.6, 1.0, 0, 0.02, cyl); put('#ff8a2b', X, Y, 0.95, 0.5, 0.7, 0.5, 0, 0.02, cyl);
          put('#ff8a2b', X + 0.35, Y, 1.55, 1.2, 0.3, 0.3, 0.5, 0.02); put('#ff8a2b', X + 0.95, Y, 1.75, 0.9, 0.24, 0.24, -0.6, 0.02); put(C.dark, X + 1.35, Y, 1.5, 0.15, 0.3, 0.15, 0, 0.02);
          for (const [dx, dy, sx, sz] of [[0, -2.2, 4.4, 0.05], [0, 2.2, 4.4, 0.05], [-2.2, 0, 0.05, 4.4]]) { put('#ffd23f', X + dx, Y + dy, 1.0, sx, 0.06, sz, 0, 0.01); put('#d7dbe5', X + dx, Y + dy, 0.5, sx, 0.8, sz, 0, 0); }
        }
        put(C.dark, cx, Y1 - 2.5, 0.75, W - 4, 0.12, 0.8); put(C.grey, cx, Y1 - 2.5, 0.35, W - 4.2, 0.7, 0.7, 0, 0);   // convoyeur
        for (let X = X0 + 3; X < X1 - 2; X += 2.5) put(['#e8473b', '#5b8bd9', '#ffd23f'][Math.round(X) % 3], X, Y1 - 2.5, 0.95, 0.4, 0.3, 0.4, 0, 0.02);
        for (let X = X0 + 2; X < X1 - 2; X += 3) table(X, Y1 - 0.8, 2.2, 0.8, '#d6d9e2');
      } else if (t === 'maintenance') {
        for (let Y = Y0 + 1; Y < Y1 - 1; Y += 3.2) { put(C.woodD, X0 + 0.6, Y, 0.45, 1.0, 0.9, 2.4); put(pegTex, X0 + 0.12, Y, 1.7, 0.05, 1.1, 2.4, 0, 0); }
        put('#e8473b', cx, cy, 0.9, 1.2, 1.8, 1.0); put(C.grey, cx, cy, 1.9, 1.4, 0.2, 1.2);   // presse
        for (let k = 0; k < 3; k++) { put(C.woodD, cx + 4, cy - 3 + k * 1.4, 0.08, 1.2, 0.14, 0.8); put('#7fb6e6', cx + 4, cy - 3 + k * 1.4, 0.5, 1.0, 0.7, 0.7); }   // palettes
        put('#ffd23f', cx - 3.5, cy + 3, 1.0, 1.1, 2.0, 0.7); put(C.dark, cx - 3.5, cy + 3.6, 0.3, 0.9, 0.3, 0.1);   // armoire à outils
        put('#ff8a2b', X1 - 2, Y0 + 2, 0.55, 1.0, 1.1, 2.0); put('#ff8a2b', X1 - 2, Y0 + 3.3, 1.4, 0.9, 2.8, 0.1); put(C.dark, X1 - 2, Y0 + 3.9, 0.12, 0.08, 0.12, 1.2);   // chariot élévateur
      } else if (t === 'projet') {
        for (let X = X0 + 2.2; X < X1 - 2; X += 4.0) for (let Y = Y0 + 2; Y < Y1 - 1.5; Y += 3.4) {
          table(X, Y, 2.6, 1.4, '#f1e3c4'); for (const d of [-0.7, 0.7]) { put(C.screen, X + d, Y + 0.3, 1.0, 0.5, 0.32, 0.04, 0, 0); put(chairCols[(X + Y + d * 3 | 0) & 3], X + d, Y - 0.95, 0.46, 0.42, 0.05, 0.42); }
        }
        put(C.white, cx, Y1 - 0.3, 1.5, 4, 1.2, 0.06); put(C.grey, cx, Y1 - 0.3, 0.75, 4.1, 0.05, 0.4);   // tableau blanc
      } else if (t === 'fablab') {
        for (let X = X0 + 2; X < X1 - 1.5; X += 3.2) for (let Y = Y0 + 2; Y < Y1 - 1.5; Y += 3.0) {
          table(X, Y, 2.4, 0.9, '#f1e3c4'); for (const d of [-0.6, 0.6]) { put('#3c3f57', X + d, Y, 1.05, 0.5, 0.5, 0.5); put('#ff8fb8', X + d, Y, 0.9, 0.2, 0.1, 0.2, 0, 0, cyl); }
        }
        put('#3c3f57', X1 - 1.5, Y0 + 1.5, 0.55, 1.6, 1.1, 1.0); put('#e8473b', X1 - 1.5, Y0 + 1.5, 1.15, 1.6, 0.12, 1.0);   // découpe laser
      } else if (t === 'magasin') {   // rayonnages
        for (let Y = Y0 + 1.2; Y < Y1 - 0.8; Y += 2.6) {
          put('#5b8bd9', cx, Y, 1.6, W - 2, 0.05, 0.9, 0, 0); for (const X of [X0 + 1, X1 - 1]) put('#5b8bd9', X, Y, 1.6, 0.08, 3.2, 0.9, 0, 0.02);
          for (const h of [0.15, 1.1, 2.1, 3.1]) put('#ff8a2b', cx, Y, h, W - 2, 0.08, 0.95, 0, 0.01);
          const r = rng(Math.round(Y * 10)); for (let X = X0 + 1.4; X < X1 - 1.4; X += 0.8) for (const h of [0.45, 1.4, 2.4]) if (r() < 0.75) put(['#d9b483', '#7fb6e6', '#c8ccd8'][Math.floor(r() * 3)], X, Y, h, 0.6, 0.5, 0.7, 0, 0.01);
        }
      }
    }
    for (const kind of ['informatique', 'ateliers']) { const b = D.buildings.find(q => q.kind === kind); if (b && INT[kind] && INT[kind].frame) hallInterior(b, INT[kind]); }
    for (const [cur, list] of IW.walls) { const w = instances(GEO.box, matIntWall, list, 0.02, intGroup(cur)); w.receiveShadow = false; w.castShadow = false; camBlockers.push(w); }
    for (const it of IW.items.values()) {
      const m = instances(it.geo, it.mat, it.list, it.line, intGroup(it.cur)); if (!m) continue;
      m.receiveShadow = false; m.castShadow = false;
      if (m.userData.ink) { const e = INTG.get(it.cur); (e.inks = e.inks || []).push(m.userData.ink); }
    }
    buildSigns(); CUR = 'misc';
    // à quel bâtiment appartient chaque groupe d'intérieur (pour l'afficher ou le cacher selon la caméra)
    for (const e of INTG.values()) {
      const [id, lv] = e.cur.split(':'), bar = BARS.find(q => q.id === id);
      if (bar) { e.poly = bar.b.p; e.bar = bar; e.k = lv === 's' ? null : +lv; }
      else { const b = D.buildings.find(q => q.kind === id); if (b) e.poly = b.p; }
    }
    const isIndoor = (x, y, z) => INDOOR.some(q => (z || 0) < q.h && pip(x, y, q.poly)) || BARS.some(q => (q.on && (z || 0) > 1.2 && pip(x, y, q.b.p)) || pip(x, y, q.b.in)) || (pavB && pavCfg && pip(x, y, pavB.p));
    D.buildings.forEach(building);
    {   // fenêtres, bandeaux et murs intérieurs des façades vitrées
      for (const [mat, list] of innerBy) { const m = quadsMesh(list, mat, false); if (m) camBlockers.push(m); }
      const clb = quadsMesh(GZ.cladBlue, toonMap(cladTex("#56628f", "#4a5580")), true); if (clb) camBlockers.push(clb);
      const cl = quadsMesh(GZ.clad, matClad, true), inn = quadsMesh(GZ.inner, matIntWall, false), gl = quadsMesh(GZ.glass, matGlass, false);
      [cl, inn, gl].forEach(m => m && camBlockers.push(m));
      if (gl) gl.renderOrder = 2;
      { const m = instances(GEO.box, null, GZ.frames, 0); if (m) m.receiveShadow = false; }
      const bl = instances(GEO.box, '#e8e7ee', GZ.blinds, 0); if (bl) { bl.castShadow = false; bl.receiveShadow = false; }
      const si = instances(GEO.box, '#f7f6fa', GZ.sills, 0); if (si) si.receiveShadow = false;
      const ik = instances(GEO.box, '#2b1d4f', GZ.ink, 0); if (ik) { ik.castShadow = false; ik.receiveShadow = false; }
    }
    instances(GEO.disc, toon('#efe3da'), portholes, 0.06); instances(GEO.disc, toon('#3d3a57'), portholeHoles, 0);
    const byKind = (k) => D.buildings.filter(b => b.kind === k);

    // --- détails de toit ---
    // panneaux solaires le long des deux grandes rives de la barre (vue aérienne)
    {
      const list = [];
      for (const b of byKind('band')) for (let i = 0; i < b.p.length; i++) {
        const a = b.p[i], c = b.p[(i + 1) % b.p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (L < 25) continue;
        const ux = (c[0] - a[0]) / L, uy = (c[1] - a[1]) / L, nx = -uy, ny = ux; // vers l'intérieur
        for (const s of along([a, c], 1.25, 1.5)) {
          if (s === undefined) continue;
          const t = Math.hypot(s.x - a[0], s.y - a[1]); if (t > L - 1.5) continue;
          const x = s.x + nx * 1.6, y = s.y + ny * 1.6;
          list.push({ x, y: b.h + 0.35, z: -y, sx: 1.15, sy: 0.12, sz: 1.7, ry: Math.atan2(uy, ux) });
        }
      }
      instances(GEO.box, toonMap(cvTex(64, 64, (g, w, h) => { g.fillStyle = '#3b4f9a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8fa6e8'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.moveTo(0, i * 16); g.lineTo(w, i * 16); g.stroke(); } })), list, 0.1);
    }
    // gaines de ventilation sur la partie est de la barre (vue aérienne)
    for (const b of byKind('band')) {
      const g = new THREE.Group(); g.position.set(95, b.h, -22); g.rotation.y = Math.atan2(27.7 - 39.4, 122.4 - 50.7);
      const mat = '#e6e9f2';
      addM(g, GEO.box, mat, [0, 0.6, 0], null, [26, 0.9, 1.1]); addM(g, GEO.box, mat, [-8, 0.6, -3.5], null, [1.1, 0.9, 8]);
      addM(g, GEO.box, mat, [6, 0.6, -3], null, [1.1, 0.9, 7]); addM(g, GEO.box, mat, [-2, 0.6, -6.5], null, [16, 0.9, 1.1]);
      addM(g, GEO.box, '#cfd3e2', [10, 1.1, -4], null, [4, 2.2, 3]); addM(g, GEO.box, '#cfd3e2', [-12, 0.9, -1], null, [3, 1.8, 2.4]);
      group.add(g); break;
    }
    // édicules et petites cheminées sur les autres toits
    {
      const r = rng(5), list = [];
      for (const b of D.buildings) if (b.kind === 'ouest' || b.kind === 'annexe' || b.kind === 'socle' || b.kind === 'band') {
        const bb = bboxOf(b.p), n = Math.round(b.area / 260);
        for (let k = 0, tries = 0; k < n && tries < 200; tries++) {
          const x = bb[0] + r() * (bb[2] - bb[0]), y = bb[1] + r() * (bb[3] - bb[1]);
          if (!pip(x, y, b.p) || distPoly(x, y, b.p) < 2.5) continue;
          const s = 0.6 + r() * 1.2; list.push({ x, y: b.h + s / 2, z: -y, sx: s, sy: s, sz: s }); k++;
        }
      }
      instances(GEO.box, '#e3dfea', list, 0.12);
    }
    // édicule vitré blanc + bloc technique sombre sur la barre (photo rue du Pont-Rouge) et sur l'internat (photo sculpture)
    for (const b of byKind('band')) {
      const g = new THREE.Group(); g.position.set(-68, b.h, -73.5); g.rotation.y = Math.atan2(69.2 - 33, -82 - 11.2) + Math.PI;
      const w = addM(g, GEO.box, toonMap(pavTex()), [0, 1.4, 0], null, [8, 2.8, 5]); camBlockers.push(w);
      addM(g, GEO.box, '#f6f5f8', [0, 2.95, 0], null, [9, 0.3, 6]);
      addM(g, GEO.box, '#3c3f57', [5.6, 1.6, 0.5], null, [2.4, 3.2, 2.4]);
      group.add(g);
    }
    for (const b of byKind('ouest')) {
      addM(group, GEO.box, '#3c3f57', [-81.5, b.h + 1.5, -18], null, [2.4, 3, 2.6]);
      addM(group, GEO.box, '#f1eff4', [-79, b.h + 1, -21], null, [3.5, 2, 3]);
    }
    // lanterneaux : gymnase en rangées, ateliers en quadrillage (vue aérienne)
    {
      const list = [];
      for (const b of D.buildings) if (b.kind === 'informatique' || b.kind === 'ateliers') {
        const bb = bboxOf(b.p), st = b.kind === 'informatique' ? [5, 11] : [10, 8];
        for (let x = bb[0] + 4; x < bb[2] - 3; x += st[0]) for (let y = bb[1] + 4; y < bb[3] - 3; y += st[1]) {
          if (!pip(x, y, b.p)) continue;
          if ([[2.5, 2.5], [-2.5, 2.5], [2.5, -2.5], [-2.5, -2.5]].some(([dx, dy]) => !pip(x + dx, y + dy, b.p))) continue;
          if (b.kind === 'ateliers' && x > 78 && x < 111 && y > -13 && y < 12) continue; // jardin
          list.push({ x, y: b.h + 0.35, z: -y, sx: b.kind === 'informatique' ? 2.4 : 2.2, sy: 0.7, sz: b.kind === 'informatique' ? 7 : 3.6 });
        }
      }
      instances(GEO.box, '#eef4ff', list, 0.16);
    }
    // jardin sur le toit des ateliers (vue aérienne)
    for (const b of byKind('ateliers')) {
      if (!pip(94, 0, b.p)) continue;
      const gp = [[80, 10], [109, 10.5], [109, -11], [80, -11.5]];
      flat(gp, toonMap((() => { const t = damier('#7cc75a', '#8fd463', 4); t.repeat.set(1 / 3, 1 / 3); return t; })()), b.h + 0.08);
      const loop = gp.concat([gp[0]]); const e = ribbon(loop, 0.5, toon('#ffffff', { side: THREE.DoubleSide }), b.h + 0.2);
      for (const s of along([[84, 6], [92, -4], [100, 4], [106, -8]], 1.4, 0.5)) addM(group, GEO.cyl, '#ffffff', [s.x, b.h + 0.15, -s.y], null, [0.35, 0.1, 0.35], { noLine: true });
      const r = rng(9); for (let k = 0; k < 7; k++) addM(group, GEO.sph, '#5fb04a', [82 + r() * 25, b.h + 0.8, -(-9 + r() * 18)], null, [0.9, 0.8, 0.9], { line: 1.08 });
    }
    // lanterneaux ronds sur l'aile végétalisée (vue aérienne)
    for (const b of D.buildings.filter(q => q.kind === 'vegetal' || q.kind === 'pavillon')) {
      const list = [];
      for (let x = -82; x <= -66; x += 3.3) for (let y = -23; y <= -12; y += 3.3) if (pip(x, y, b.p) && distPoly(x, y, b.p) > 1.2) list.push({ x, y: b.h + 0.3, z: -y, sx: 0.9, sy: 0.6, sz: 0.9 });
      instances(GEO.cyl, '#f4f8ff', list, 0.14);
      // la grande feuille dessinée par les graviers du toit
      const leaf = new THREE.Shape(); leaf.moveTo(-9, -2); leaf.quadraticCurveTo(-1, 7, 9, 3); leaf.quadraticCurveTo(0, -6, -9, -2);
      const lg = new THREE.ShapeGeometry(leaf); lg.rotateX(-Math.PI / 2);
      const lm = new THREE.Mesh(lg, toon('#d8d3c8')); lm.position.set(-55, b.h + 0.05, -(-25)); lm.rotation.y = 0.35; group.add(lm);
    }

    // --- tours d'escalier (béton beige, joints horizontaux) ---
    const matTower = toonMap(towerTex());
    const logoTex = cvTex(128, 128, (g, w, h) => {   // logo du lycée : disque clair, anneau bleu, « V » bleu
      g.fillStyle = '#e9f1f7'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8fb3d1'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.stroke();
      g.strokeStyle = '#3f78b5'; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(30, 40); g.quadraticCurveTo(52, 70, 60, 98); g.quadraticCurveTo(76, 58, 104, 36); g.stroke();
    });
    for (const t of D.towers) {
      const host = D.buildings.reduce((best, b) => { const d = pip(t.x, t.y, b.p) ? 0 : distPoly(t.x, t.y, b.p); return (!best || d < best.d) ? { d, b } : best; }, null).b;
      const H = host.h + 2.2;
      const mt = matTower.clone(); mt.map = matTower.map.clone(); mt.map.needsUpdate = true; mt.map.repeat.set(3, H / 3.2);
      const m = addM(group, GEO.cyl28, mt, [t.x, H / 2, -t.y], null, [t.r, H, t.r], { line: 1.06 });
      addM(group, GEO.cyl28, '#d6c8ab', [t.x, H + 0.15, -t.y], null, [t.r * 0.96, 0.3, t.r * 0.96], { noLine: true });
      // porte côté cour : vers le centre de la cour
      const ang = Math.atan2(-t.y, -t.x), nx = Math.cos(ang), ny = Math.sin(ang);
      addM(group, GEO.box, '#e9e2d0', [t.x + nx * (t.r - 0.02), 1.1, -(t.y + ny * (t.r - 0.02))], [0, Math.atan2(nx, -ny), 0], [1.1, 2.2, 0.12], { line: 1.04 });
      const lg = new THREE.Mesh(GEO.disc, new THREE.MeshBasicMaterial({ map: logoTex }));
      lg.scale.set(0.95, 0.95, 0.06); lg.rotation.y = Math.atan2(nx, -ny); lg.position.set(t.x + nx * (t.r + 0.02), H - 1.6, -(t.y + ny * (t.r + 0.02))); group.add(lg);
      camBlockers.push(m); solid(circlePoly(t.x, t.y, t.r, 14), { kind: 'tour' });
    }

    // --- auvent courbe au toit rouge (photo + vue aérienne) ---
    let canopyPoly = null;
    if (D.canopy) {
      const { a, b, sag, h } = D.canopy;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, cx = b[0] - a[0], cy = b[1] - a[1], c = Math.hypot(cx, cy);
      let nx = cy / c, ny = -cx / c; if (pip(mx + nx * 3, my + ny * 3, D.buildings.find(q => q.kind === 'band')?.p || [])) { nx = -nx; ny = -ny; }
      const R = (c * c / 4 + sag * sag) / (2 * sag), ox = mx + nx * (sag - R), oy = my + ny * (sag - R); // centre du cercle
      const a0 = Math.atan2(a[1] - oy, a[0] - ox), a1 = Math.atan2(b[1] - oy, b[0] - ox);
      let da = a1 - a0; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      const arc = []; for (let i = 0; i <= 32; i++) { const t = a0 + da * i / 32; arc.push([ox + Math.cos(t) * R, oy + Math.sin(t) * R]); }
      // côté façade : on recule de 1,5 m dans le bâtiment pour bien raccorder
      const back = [[b[0] - nx * 1.5, b[1] - ny * 1.5], [a[0] - nx * 1.5, a[1] - ny * 1.5]];
      canopyPoly = arc.concat(back);
      const sh = shapeOf(canopyPoly), geo = new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: false }); geo.rotateX(-Math.PI / 2);
      const redTex = bandTex('#d9603f', '#c04e30', '#d9603f', '#d9603f'); redTex.repeat.set(1 / 4, 1 / 4);
      const roofM = new THREE.Mesh(geo, toonMap(redTex)); roofM.position.y = h; roofM.castShadow = roofM.receiveShadow = opts.shadows; roofM.name = 'auvent'; group.add(roofM);
      const under = flat(canopyPoly, matSoffit, h - 0.01);
      if (opts.outlines) { const eg = new THREE.ExtrudeGeometry(shapeOf(canopyPoly), { depth: 0.8, bevelEnabled: false }); eg.rotateX(-Math.PI / 2); const ink = new THREE.Mesh(eg, INK); ink.position.y = h - 0.15; ink.scale.set(1.0, 1, 1.0); group.add(ink); }
      camBlockers.push(roofM, under);
      // rive rouge le long de l'arc + poteaux gris
      ribbon(arc, 0.25, toon('#c04e30', { side: THREE.DoubleSide }), h + 0.52);
      const posts = along(arc, 5.5, 2).map(s => ({ x: s.x - nx * 0, y: h / 2, z: -s.y, sx: 0.18, sy: h, sz: 0.18, px: s.x, py: s.y }));
      posts.forEach(p => { const d = Math.hypot(p.px - ox, p.py - oy), k = (d - 0.6) / d; p.x = ox + (p.px - ox) * k; p.z = -(oy + (p.py - oy) * k); colliders.circles.push({ x: p.x, y: -p.z, r: 0.2 }); });
      instances(GEO.cyl, matPost, posts, 0);
    }

    // --- enseigne sur la façade de la barre côté route d'Ingersheim ---
    {
      const main = byKind('band')[0]; let best = null;
      if (main) for (let i = 0; i < main.p.length; i++) {
        const a = main.p[i], b = main.p[(i + 1) % main.p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), ny = -dx / L, my = (a[1] + b[1]) / 2;
        if (ny > 0.6 && L > 25 && (!best || my > best.my)) best = { a, b, L, my, nx: dy / L, ny };
      }
      if (best) {
        const tex = textTex(['LYCÉE BLAISE PASCAL'], 1024, 160, '#ffffff', '#2b1d4f', '#2b1d4f', 92);
        const w = Math.min(24, best.L * 0.6), hh = w * 160 / 1024;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial({ map: tex }));
        const cx = (best.a[0] + best.b[0]) / 2 + best.nx * 0.12, cy = (best.a[1] + best.b[1]) / 2 + best.ny * 0.12;
        m.position.set(cx, main.h - hh / 2 - 0.5, -cy); m.rotation.y = Math.atan2(best.nx, -best.ny); m.name = 'enseigne'; group.add(m);
      }
    }

    // ------------------------------------------------------------------
    //  Grille, portails, drapeaux
    // ------------------------------------------------------------------
    const GATES = D.gates || [[-21, 84, 9], [-38, -62, 6], [-166, -16, 6]];
    const matF = toon('#3f8f5a');
    const fenceSegs = [];   // tronçons de grille (utilisés aussi pour les haies)
    {
      const p = D.school, posts = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / 2.5));
        let run = null;
        const flush = () => { if (run && run.length > 1) { const sg = [run[0][0], run[0][1], run[run.length - 1][0], run[run.length - 1][1]]; colliders.segs.push(sg); fenceSegs.push(sg); } run = null; };
        for (let k = 0; k <= n; k++) {
          const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
          if (GATES.some(([gx, gy, gw]) => Math.hypot(x - gx, y - gy) < gw / 2 + 1)) { flush(); continue; }
          (run = run || []).push([x, y]); posts.push({ x, y: 0.9, z: -y, sx: 0.12, sy: 1.8, sz: 0.12 });
        }
        flush();
      }
      instances(GEO.box, matF, posts, 0);
      const bars = [], rails = [];
      for (const [ax, ay, bx, by] of fenceSegs) {
        const len = Math.hypot(bx - ax, by - ay), ang = Math.atan2(by - ay, bx - ax);
        for (const hgt of [0.35, 1.7]) rails.push({ x: (ax + bx) / 2, y: hgt, z: -(ay + by) / 2, sx: len, sy: 0.08, sz: 0.08, ry: ang });
        const nb = Math.floor(len / 0.35);
        for (let k = 0; k < nb; k++) { const t = (k + 0.5) / nb; bars.push({ x: ax + (bx - ax) * t, y: 1.02, z: -(ay + (by - ay) * t), sx: 0.04, sy: 1.35, sz: 0.04 }); }
      }
      instances(GEO.box, matF, rails, 0); instances(GEO.box, matF, bars, 0);
      for (const [gx, gy, gw] of GATES) {
        let best = null;
        for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const c = closestOnSeg(gx, gy, a[0], a[1], b[0], b[1]), d = Math.hypot(c[0] - gx, c[1] - gy); if (!best || d < best.d) best = { d, c, dx: b[0] - a[0], dy: b[1] - a[1] }; }
        const L = Math.hypot(best.dx, best.dy), ux = best.dx / L, uy = best.dy / L;
        for (const s of [-1, 1]) {
          const x = best.c[0] + ux * s * (gw / 2 + 0.6), y = best.c[1] + uy * s * (gw / 2 + 0.6);
          addM(group, GEO.box, '#2f7448', [x, 1.1, -y], null, [0.35, 2.2, 0.35]);
          colliders.circles.push({ x, y, r: 0.5 });
        }
      }
    }
    // entrée principale rue du Logelbach (photo) : loge, totem rouge « LYCÉE », portail coulissant gris
    let ENT = null;
    if (D.entrance) {
      const { x: ex, y: ey, w: ew } = D.entrance, p = D.school; let best = null;
      for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const c = closestOnSeg(ex, ey, a[0], a[1], b[0], b[1]), d = Math.hypot(c[0] - ex, c[1] - ey); if (!best || d < best.d) best = { d, c, dx: b[0] - a[0], dy: b[1] - a[1] }; }
      const L = Math.hypot(best.dx, best.dy), ux = best.dx / L, uy = best.dy / L, ix = -uy, iy = ux;   // u le long de la grille, i vers l'intérieur
      const at = (s, t) => [best.c[0] + ux * s + ix * t, best.c[1] + uy * s + iy * t];
      const face = Math.atan2(-ix, iy);   // vers la rue
      ENT = { at, ux, uy, ix, iy, face };
      // côté « gauche » vu de la rue = -u si la rue est du côté -i
      const side = -1;
      // loge
      const lg = new THREE.Group(), [lx, ly] = at(side * (ew / 2 + 5), 3.2); lg.position.set(lx, 0, -ly); lg.rotation.y = Math.atan2(uy, ux);   // +Z local = côté rue
      const body = addM(lg, GEO.box, matGranito, [0, 1.5, 0], null, [6.5, 3, 4.5]); camBlockers.push(body);
      addM(lg, GEO.box, toonMap(pavTex()), [0, 1.6, 2.27], null, [5.2, 1.9, 0.08], { noLine: true });
      addM(lg, GEO.box, '#f1eff4', [0, 3.15, 0], null, [7.6, 0.3, 5.6]);
      for (const k of [-1.6, 0, 1.6]) addM(lg, GEO.box, '#e8473b', [k, 0.75, 2.45], null, [0.9, 0.25, 0.3], { noLine: true });   // fleurs
      group.add(lg); solid(rectPoly(lx, ly, 6.5, 4.5, Math.atan2(uy, ux)), { kind: 'loge' });
      // totem
      const totT = cvTex(128, 320, (g, w, h) => {
        g.fillStyle = '#c9553a'; g.fillRect(0, 0, w, h);
        g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = '#ffffff'; g.font = '86px "Lilita One", Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LYCÉE', 0, 4); g.restore();
      }); totT.wrapS = totT.wrapT = THREE.ClampToEdgeWrapping;
      const [tx, ty] = at(side * (ew / 2 + 1.4), 0.4);
      const tot = new THREE.Group(); tot.position.set(tx, 0, -ty); tot.rotation.y = face;
      addM(tot, GEO.box, '#c9553a', [0, 1.75, 0], null, [1.5, 3.5, 0.35]);
      const sg = sign2(totT, 1.4, 3.4); sg.position.set(0, 1.75, 0.18); tot.add(sg);
      group.add(tot); colliders.circles.push({ x: tx, y: ty, r: 0.8 });
      // portail coulissant ouvert, rangé le long de la grille
      const gl = new THREE.Group(), [gx0, gy0] = at(ew / 2 + 0.6 + ew / 2, 0.4); gl.position.set(gx0, 0, -gy0); gl.rotation.y = Math.atan2(uy, ux);
      const gm = toon('#a7abba'); addM(gl, GEO.box, gm, [0, 2, 0], null, [ew, 0.12, 0.12]); addM(gl, GEO.box, gm, [0, 0.2, 0], null, [ew, 0.12, 0.12]);
      for (let k = 0; k <= ew / 0.25; k++) addM(gl, GEO.box, gm, [-ew / 2 + k * 0.25, 1.1, 0], null, [0.05, 1.8, 0.05], { noLine: true });
      group.add(gl);
    }
    // sculpture en pierre dans l'espace vert de la rue du Pont-Rouge (photo)
    for (const sc of D.sculptures || []) {
      const g = new THREE.Group(); g.position.set(sc.x, 0, -sc.y); g.rotation.y = 0.6;
      const tg = new THREE.TorusGeometry(1.25, 0.62, 10, 22, Math.PI * 1.75);
      addM(g, tg, toon('#bdb9af'), [0, 1.45, 0], [0, 0, -Math.PI * 0.62], [1.1, 1, 0.75]);
      addM(g, GEO.sph, '#a9a59b', [1.4, 0.45, 0.2], null, [1.0, 0.5, 0.7]);
      group.add(g); colliders.circles.push({ x: sc.x, y: sc.y, r: 1.9 });
    }
    // drapeaux (France et Europe) à l'entrée principale (photo)
    const flags = [];
    {
      let [x, y] = ENT ? ENT.at(D.entrance.w / 2 + 5, 3.5) : [GATES[0][0] + 7, GATES[0][1] - 4];
      [['#1f4fbf', '#ffffff', '#e8202e'], ['#1f4fbf']].forEach((cols, i) => {
        const px = x + i * 2.2;
        addM(group, GEO.cyl, '#ffffff', [px, 4, -y], null, [0.07, 8, 0.07]);
        const tex = cvTex(96, 64, (g, w, h) => {
          if (cols.length === 3) cols.forEach((c, k) => { g.fillStyle = c; g.fillRect(k * w / 3, 0, w / 3 + 1, h); });
          else { g.fillStyle = cols[0]; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd23f'; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; g.beginPath(); g.arc(w / 2 + Math.cos(a) * 18, h / 2 + Math.sin(a) * 18, 3, 0, 7); g.fill(); } }
        });
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        const f = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1, 8, 1), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
        f.position.set(px + 0.78, 7.3, -y); group.add(f); flags.push(f); f.userData.dynamic = true;
        colliders.circles.push({ x: px, y, r: 0.15 });
      });
      animated.push((dt, t) => { for (const f of flags) { const p = f.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const xx = p.getX(i) + 0.75; p.setZ(i, Math.sin(t * 5 + xx * 4) * 0.12 * xx); } p.needsUpdate = true; } });
    }

    // ------------------------------------------------------------------
    //  Végétation et mobilier
    // ------------------------------------------------------------------
    const trees = [];
    function nearestBuilding(x, y) {   // angle du mur de bâtiment le plus proche (pour orienter un objet)
      let best = null;
      for (const b of D.buildings) for (let i = 0; i < b.p.length; i++) {
        const A = b.p[i], Bq = b.p[(i + 1) % b.p.length], L = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]); if (L < 0.5) continue;
        const t = Math.max(0, Math.min(L, (x - A[0]) * (Bq[0] - A[0]) / L + (y - A[1]) * (Bq[1] - A[1]) / L)), d = Math.hypot(A[0] + (Bq[0] - A[0]) * t / L - x, A[1] + (Bq[1] - A[1]) * t / L - y);
        if (!best || d < best.d) best = { d, ang: Math.atan2(Bq[1] - A[1], Bq[0] - A[0]), b };
      }
      return best;
    }
    function distBuildings(x, y) {
      let best = Infinity;
      for (const s of colliders.polys) {
        const sp = s.outer || s.p;
        if (x < s.bb[0] - 15 || x > s.bb[2] + 15 || y < s.bb[1] - 15 || y > s.bb[3] + 15) continue;
        if (pip(x, y, sp)) return -1;
        best = Math.min(best, distPoly(x, y, sp));
      }
      return best;
    }
    // arbres : instanciés (une poignée d'appels de dessin pour tous les arbres) ; un arbre trop près de la caméra
    // est caché en mettant ses instances à l'échelle 0 (voir update)
    const TREEI = new Map();
    function tpart(t, geo, col, dx, h, dy, sx, sy, sz, line) {
      const k = geo.uuid + '|' + line;
      if (!TREEI.has(k)) TREEI.set(k, { geo, line, list: [], owners: [] });
      const e = TREEI.get(k); t.parts.push([e, e.list.length]); e.list.push({ x: t.x + dx, y: h, z: -(t.y + dy), sx, sy, sz, col }); e.owners.push(t);
    }
    function feuillu(x, y, r, rr) {
      const s = Math.max(0.7, r / 2.6), t = { x, y, r: 0.4 * s, top: 4 * s, fr: 2.4 * s, parts: [], hidden: false };
      tpart(t, GEO.cyl, '#9a6b46', 0, 1.5 * s, 0, 0.26 * s, 3 * s, 0.26 * s, 1.08);
      const leaf = ['#7cc75a', '#69b84c', '#8fd463', '#5fae4a'][Math.floor(rr() * 4)];
      tpart(t, GEO.sph, leaf, 0, 3.7 * s, 0, 2.1 * s, 1.8 * s, 2.1 * s, 1.06);
      tpart(t, GEO.sph, leaf, 0.8 * s, 4.6 * s, -0.3 * s, 1.3 * s, 1.2 * s, 1.3 * s, 1.07);
      tpart(t, GEO.sph, leaf, -0.9 * s, 4.3 * s, 0.4 * s, 1.2 * s, 1.1 * s, 1.2 * s, 1.07);
      trees.push(t);
    }
    function sapin(x, y, r, rr) {
      const s = Math.max(0.8, r / 2.2), t = { x, y, r: 0.4 * s, top: 6 * s, fr: 2.1 * s, parts: [], hidden: false };
      tpart(t, GEO.cyl, '#8a5a3c', 0, 0.9 * s, 0, 0.24 * s, 1.8 * s, 0.24 * s, 1.08);
      [[1.9, 2.8, 2.6, '#3f8f5a'], [1.5, 2.5, 4.4, '#4a9e63'], [1.05, 2.2, 6.0, '#57ad6d']].forEach(([rad, hh, yy, c]) => tpart(t, GEO.cone, c, 0, yy * s, 0, rad * s, hh * s, rad * s, 1.07));
      trees.push(t);
    }
    function buildTrees() {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      for (const e of TREEI.values()) {
        e.im = instances(e.geo, null, e.list, e.line, null, true); e.il = e.im.userData.ink;
        e.mats = e.list.map((it, i) => { const a = new THREE.Matrix4(), b = new THREE.Matrix4(); e.im.getMatrixAt(i, a); if (e.il) e.il.getMatrixAt(i, b); return [a, b]; });
      }
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const t of trees) t.setHidden = (h) => {
        if (t.hidden === h) return; t.hidden = h;
        for (const [e, i] of t.parts) { e.im.setMatrixAt(i, h ? zero : e.mats[i][0]); e.im.instanceMatrix.needsUpdate = true; if (e.il) { e.il.setMatrixAt(i, h ? zero : e.mats[i][1]); e.il.instanceMatrix.needsUpdate = true; } }
      };
    }
    const rt = rng(1984);
    for (const t of D.trees) {
      if (distBuildings(t.x, t.y) < 1) continue;
      (t.t === 'sapin' ? sapin : feuillu)(t.x, t.y, t.r, rt);
    }
    // arbres d'alignement là où la vue aérienne ne couvre pas (ouest et est)
    for (const rd of bigRoads) if (rd.c === 'secondary' || rd.c === 'tertiary') {
      let k = 0;
      for (const s of along(rd.p, 14, 7)) {
        const side = (k++ % 2 ? 1 : -1) * (ROADW[rd.c] / 2 + 2.7), x = s.x - s.dy * side, y = s.y + s.dx * side;
        if (Math.abs(x) > 280 || Math.abs(y) > 220) continue;
        if (trees.some(t => Math.hypot(t.x - x, t.y - y) < 9)) continue;
        if (distBuildings(x, y) < 2.5 || pip(x, y, D.school) || distPoly(x, y, D.school) < 1.5) continue;
        if (D.parkings.some(pk => pip(x, y, pk.p))) continue;
        feuillu(x, y, 2.4 + rt(), rt);
      }
    }
    // bancs autour des pelouses
    function bench(x, y, ang) {
      const g = new THREE.Group(); g.position.set(x, 0, -y); g.rotation.y = ang;
      addM(g, GEO.box, '#ff9a5c', [0, 0.48, 0], null, [1.8, 0.12, 0.5]);
      addM(g, GEO.box, '#ff9a5c', [0, 0.85, -0.22], null, [1.8, 0.4, 0.08]);
      for (const sx of [-0.75, 0.75]) addM(g, GEO.box, '#5b4a8f', [sx, 0.24, 0], null, [0.1, 0.48, 0.45], { noLine: true });
      group.add(g); solid(rectPoly(x, y, 1.9, 0.6, ang));
    }
    {
      const rb = rng(31);
      for (const l of D.lawns) {
        let cx = 0, cy = 0; l.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= l.length; cy /= l.length;
        if (!pip(cx, cy, D.school)) continue;
        for (let k = 0; k < 2; k++) {
          const i = Math.floor(rb() * l.length), a = l[i], b = l[(i + 1) % l.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 3) continue;
          let nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          if (pip(mx + nx * 0.5, my + ny * 0.5, l)) { nx = -nx; ny = -ny; }   // toujours à l'extérieur de la pelouse
          const x = mx + nx * 1.1, y = my + ny * 1.1;
          if (D.lawns.some(q => pip(x, y, q))) continue;
          if (distBuildings(x, y) < 2 || trees.some(t => Math.hypot(t.x - x, t.y - y) < 1.5)) continue;
          bench(x, y, Math.atan2(-nx, ny));   // dos à la cour, assis face à la pelouse
        }
      }
    }
    // lampadaires : dans la cour et le long des rues
    function lamp(x, y) {
      addM(group, GEO.cyl, '#7d7a96', [x, 2.5, -y], null, [0.08, 5, 0.08], { noLine: true });
      addM(group, GEO.box, '#5b4a8f', [x, 5.05, -y], null, [0.7, 0.18, 0.34]);
      addM(group, GEO.box, toon('#fff6c9', { emissive: new THREE.Color('#fff6c9'), emissiveIntensity: 0.6 }), [x, 4.92, -y], null, [0.5, 0.06, 0.24], { noLine: true });
      colliders.circles.push({ x, y, r: 0.15 });
    }
    {
      const rl = rng(8), bb = bboxOf(D.school), placed = [];
      for (let n = 0, k = 0; n < 16 && k < 4000; k++) {
        const x = bb[0] + rl() * (bb[2] - bb[0]), y = bb[1] + rl() * (bb[3] - bb[1]);
        if (!pip(x, y, D.school) || distBuildings(x, y) < 3 || distPoly(x, y, D.school) < 2) continue;
        if (placed.some(p => Math.hypot(p[0] - x, p[1] - y) < 20) || trees.some(t => Math.hypot(t.x - x, t.y - y) < 3)) continue;
        if (D.lawns.some(l => pip(x, y, l)) || (canopyPoly && pip(x, y, canopyPoly))) continue;
        if (D.water.some(w => distLine(x, y, w.p) < 4)) continue;
        lamp(x, y); placed.push([x, y]); n++;
      }
      for (const rd of bigRoads) { let k = 0; for (const s of along(rd.p, 28, 10)) { const side = (k++ % 2 ? -1 : 1) * (ROADW[rd.c] / 2 + 1.0), x = s.x - s.dy * side, y = s.y + s.dx * side; if (Math.abs(x) < 280 && Math.abs(y) < 220 && distBuildings(x, y) > 1.5 && !trees.some(t => Math.hypot(t.x - x, t.y - y) < 2)) lamp(x, y); } }
    }
    // abri à vélos près de l'entrée nord
    {
      const [gx, gy] = GATES[0], x = gx - 10, y = gy - 7, ang = -0.37;
      const g = new THREE.Group(); g.position.set(x, 0, -y); g.rotation.y = ang;
      addM(g, GEO.box, '#5cc6ff', [0, 2.4, 0], [0.08, 0, 0], [9, 0.15, 3]);
      for (const sx of [-4.2, 4.2]) for (const sz of [-1.3, 1.3]) addM(g, GEO.box, '#5b4a8f', [sx, 1.2, sz], null, [0.12, 2.4, 0.12], { noLine: true });
      for (let k = -3.5; k <= 3.5; k += 1) { addM(g, GEO.box, '#5b4a8f', [k, 0.45, 0], null, [0.06, 0.9, 1.4], { noLine: true }); }
      group.add(g); solid(rectPoly(x, y, 9, 3, ang), { kind: 'velos' });
    }
    // ------------------------------------------------------------------
    //  Abords : vélos et deux-roues, mobilier de cour, haies, potelets
    //  (instancié : quelques appels de dessin pour des centaines d'objets)
    // ------------------------------------------------------------------
    {
      const PR = new Map();
      const prop = (col, geo, x, y, h, sx, sy, sz, ry, line) => { const k = geo.uuid + '|' + (line || 0); if (!PR.has(k)) PR.set(k, { geo, line: line || 0, list: [] }); PR.get(k).list.push({ x, y: h, z: -y, sx, sy, sz, ry: ry || 0, col }); };
      const R2 = (ang) => (dx, dy) => [dx * Math.cos(ang) - dy * Math.sin(ang), dx * Math.sin(ang) + dy * Math.cos(ang)];
      // objet dans un repère local (x, y, angle) : boîte décalée de (dx, dy)
      const at = (x, y, ang) => { const r = R2(ang); return (col, dx, dy, h, sx, sy, sz, geo, line, dry) => { const [ox, oy] = r(dx, dy); prop(col, geo || GEO.box, x + ox, y + oy, h, sx, sy, sz, ang + (dry || 0), line === undefined ? 0.04 : line); }; };
      const ra = rng(2024), bikeCols = ['#e8473b', '#5cc6ff', '#ffd23f', '#7cc75a', '#ff8fb8', '#3c3f57', '#ffffff'];
      GEO.wheel = GEO.wheel || (() => { const g = new THREE.TorusGeometry(1, 0.12, 5, 14); return g; })();   // roue verticale (plan XY)
      function bike(x, y, ang) {
        const p = at(x, y, ang), c = bikeCols[Math.floor(ra() * bikeCols.length)];
        for (const dx of [-0.55, 0.55]) p('#2b1d4f', dx, 0, 0.35, 0.34, 0.34, 0.34, GEO.wheel, 0);
        p(c, 0, 0, 0.55, 1.05, 0.05, 0.05, GEO.box, 0); p(c, -0.12, 0, 0.62, 0.05, 0.5, 0.05, GEO.box, 0, -0.35); p(c, 0.38, 0, 0.62, 0.05, 0.55, 0.05, GEO.box, 0, 0.3);
        p('#2b1d4f', -0.2, 0, 0.92, 0.25, 0.05, 0.12, GEO.box, 0); p('#3c3f57', 0.5, 0, 0.95, 0.05, 0.05, 0.5, GEO.box, 0);
      }
      function scooter(x, y, ang) {
        const p = at(x, y, ang), c = ['#e8473b', '#ffffff', '#5cc6ff', '#3c3f57'][Math.floor(ra() * 4)];
        for (const dx of [-0.6, 0.6]) p('#2b1d4f', dx, 0, 0.25, 0.25, 0.25, 0.4, GEO.wheel, 0);
        p(c, -0.25, 0, 0.5, 0.9, 0.35, 0.4); p(c, 0.5, 0, 0.75, 0.2, 0.9, 0.35, GEO.box, 0.04, -0.2); p('#3c3f57', -0.3, 0, 0.78, 0.6, 0.1, 0.32); p('#3c3f57', 0.6, 0, 1.2, 0.06, 0.06, 0.6);
      }
      // vélos dans l'abri existant (près du portail nord)
      { const [gx, gy] = GATES[0], x0 = gx - 10, y0 = gy - 7, ang = -0.37, r = R2(ang); for (let k = -3.5; k <= 3.5; k += 1) if (ra() < 0.75) { const [ox, oy] = r(k, 0); bike(x0 + ox, y0 + oy, ang + Math.PI / 2); } }
      // second abri à vélos + parc à deux-roues près de l'entrée principale (rue du Logelbach)
      if (D.entrance) {
        const e = D.entrance, ang = -0.18, r = R2(ang), x0 = e.x + 13, y0 = e.y + 9;
        const p = at(x0, y0, ang);
        p('#5cc6ff', 0, 0, 2.4, 10, 0.15, 3.2, GEO.box, 0.04); for (const sx of [-4.6, 4.6]) for (const sz of [-1.4, 1.4]) p('#5b4a8f', sx, sz, 1.2, 0.12, 2.4, 0.12, GEO.box, 0);
        for (let k = -4; k <= 4; k += 1) { p('#5b4a8f', k, 0, 0.45, 0.06, 0.9, 1.4, GEO.box, 0); if (ra() < 0.7) { const [ox, oy] = r(k, 0); bike(x0 + ox, y0 + oy, ang + Math.PI / 2); } }
        solid(rectPoly(x0, y0, 10, 3.4, ang), { kind: 'velos' });
        for (let k = 0; k < 6; k++) { const [ox, oy] = r(-3.5 + k * 1.4, -4.2); if (ra() < 0.8) scooter(x0 + ox, y0 + oy, ang + Math.PI / 2); }
        { const [ox, oy] = r(-5.5, -4.2), [ox2, oy2] = r(5.5, -4.2); ribbon([[x0 + ox, y0 + oy], [x0 + ox2, y0 + oy2]], 3.2, toon('#b5b1c6'), 0.045); }
      }
      // emplacements libres de la cour
      const blocked = (x, y, m) => !pip(x, y, D.school) || distPoly(x, y, D.school) < 2 || distBuildings(x, y) < (m || 3)
        || D.lawns.some(l => pip(x, y, l)) || trees.some(t => Math.hypot(t.x - x, t.y - y) < (t.r || 3) + 0.8)
        || D.parkings.some(pk => pip(x, y, pk.p) || distPoly(x, y, pk.p) < 1.5) || (canopyPoly && pip(x, y, canopyPoly))
        || D.water.some(w => distLine(x, y, w.p) < 4) || colliders.circles.some(c => Math.hypot(c.x - x, c.y - y) < c.r + 1.2)
        || GATES.some(([gx, gy]) => Math.hypot(gx - x, gy - y) < 7);
      const used = [];
      const spot = (n, minSep, margin, filter) => {
        const out = [], bb = bboxOf(D.school);
        for (let k = 0; out.length < n && k < 6000; k++) {
          const x = bb[0] + ra() * (bb[2] - bb[0]), y = bb[1] + ra() * (bb[3] - bb[1]);
          if (blocked(x, y, margin) || used.some(([ux, uy, s]) => Math.hypot(ux - x, uy - y) < Math.max(s, minSep))) continue;
          if (filter && !filter(x, y)) continue;
          out.push([x, y]); used.push([x, y, minSep]);
        }
        return out;
      };
      // tables de pique-nique (bois) près des pelouses
      for (const [x, y] of spot(6, 12, 4, (x, y) => D.lawns.some(l => distPoly(x, y, l) < 4))) {
        const ang = ra() * Math.PI, p = at(x, y, ang);
        p('#c98f5f', 0, 0, 0.76, 2.0, 0.07, 0.8); for (const s of [-0.75, 0.75]) p('#c98f5f', 0, s, 0.45, 2.0, 0.06, 0.3);
        for (const dx of [-0.8, 0.8]) p('#9c6a40', dx, 0, 0.38, 0.08, 0.76, 1.6, GEO.box, 0);
        solid(rectPoly(x, y, 2.1, 1.9, ang));
      }
      // tables de ping-pong en béton
      for (const [x, y] of spot(2, 25, 5)) {
        const ang = ra() * Math.PI, p = at(x, y, ang);
        p('#2e7d6b', 0, 0, 0.76, 2.74, 0.08, 1.52); p('#ffffff', 0, 0, 0.805, 2.74, 0.01, 0.03, GEO.box, 0); p('#c3c6cf', 0, 0, 0.37, 2.0, 0.74, 0.3);
        p('#3c3f57', 0, 0, 0.9, 0.04, 0.16, 1.6, GEO.box, 0);
        solid(rectPoly(x, y, 2.8, 1.6, ang));
      }
      // poubelles (près des bancs et dans la cour)
      const bin = (x, y) => { prop('#3f8f5a', GEO.cyl, x, y, 0.45, 0.28, 0.9, 0.28, 0, 0.04); prop('#2f7448', GEO.cyl, x, y, 0.93, 0.31, 0.08, 0.31, 0, 0.02); prop('#9fd0f0', GEO.box, x, y, 0.75, 0.3, 0.12, 0.58, 0, 0); colliders.circles.push({ x, y, r: 0.32 }); };
      for (const [x, y] of spot(14, 12, 2.5)) bin(x, y);
      // jardinières fleuries
      for (const [x, y] of spot(8, 14, 3)) {
        prop('#c3c6cf', GEO.box, x, y, 0.3, 1.6, 0.6, 1.6, 0, 0.04); prop('#7a5a3a', GEO.box, x, y, 0.62, 1.45, 0.05, 1.45, 0, 0);
        for (let k = 0; k < 5; k++) prop(['#ff5fa2', '#ffd23f', '#ffffff', '#c3a6ff'][k % 4], GEO.sph, x + (ra() - 0.5) * 1.1, y + (ra() - 0.5) * 1.1, 0.75, 0.22, 0.2, 0.22, 0, 0.02);
        prop('#5fb04a', GEO.sph, x, y, 0.8, 0.6, 0.35, 0.6, 0, 0.03);
        solid(rectPoly(x, y, 1.7, 1.7, 0));
      }
      // fontaine à eau, point de rassemblement, panneaux d'affichage
      for (const [x, y] of spot(2, 30, 4)) { prop('#c3c6cf', GEO.cyl, x, y, 0.5, 0.22, 1.0, 0.22, 0, 0.04); prop('#5cc6ff', GEO.box, x, y, 1.02, 0.4, 0.06, 0.3, 0, 0.02); colliders.circles.push({ x, y, r: 0.3 }); }
      const rassT = textTex(['POINT DE', 'RASSEMBLEMENT'], 256, 200, '#2e9e5b', '#ffffff', '#ffffff', 34);
      for (const [x, y] of spot(2, 40, 6)) {
        prop('#9a9cb0', GEO.cyl, x, y, 1.2, 0.05, 2.4, 0.05, 0, 0); const s = sign2(rassT, 0.9, 0.7); s.position.set(x, 2.35, -y); s.rotation.y = ra() * Math.PI; group.add(s);
        colliders.circles.push({ x, y, r: 0.1 });
      }
      const affT = toonMap(cvTex(128, 96, (g, w, h) => { g.fillStyle = '#5b8bd9'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.fillRect(6, 6, w - 12, h - 12); const r = rng(4); for (let k = 0; k < 8; k++) { g.fillStyle = ['#fff3a8', '#bfe3ff', '#ffd1e3', '#d4f5c4'][k % 4]; g.fillRect(10 + (k % 4) * 28, 12 + Math.floor(k / 4) * 40, 24, 32); } g.fillStyle = '#2b1d4f'; g.font = 'bold 12px sans-serif'; g.fillText('INFOS', 48, 92); }));
      for (const [x, y] of spot(3, 20, 3.5, (x, y) => distBuildings(x, y) < 9)) {
        const ang = ra() * Math.PI, p = at(x, y, ang);
        for (const s of [-0.8, 0.8]) p('#5b4a8f', s, 0, 0.9, 0.08, 1.8, 0.08, GEO.box, 0);
        const m = new THREE.Mesh(GEO.box, affT); m.scale.set(1.8, 1.2, 0.08); m.position.set(x, 1.4, -y); m.rotation.y = ang; group.add(m);
        solid(rectPoly(x, y, 1.9, 0.3, ang));
      }
      // haies basses le long de la grille, côté intérieur (sauf devant les portails et les bâtiments)
      for (const sg of fenceSegs) {
        const L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]); if (L < 2) continue;
        const ux = (sg[2] - sg[0]) / L, uy = (sg[3] - sg[1]) / L;
        for (const side of [1, -1]) {
          const nx = -uy * side, ny = ux * side, mx = (sg[0] + sg[2]) / 2 + nx * 1.2, my = (sg[1] + sg[3]) / 2 + ny * 1.2;
          if (!pip(mx, my, D.school)) continue;
          for (let t = 0.8; t < L - 0.8; t += 1.6) {
            const x = sg[0] + ux * t + nx * 1.0, y = sg[1] + uy * t + ny * 1.0;
            if (distBuildings(x, y) < 2.5 || GATES.some(([gx, gy, w]) => Math.hypot(gx - x, gy - y) < w / 2 + 4) || D.parkings.some(pk => pip(x, y, pk.p))) continue;
            if (trees.some(tr => Math.hypot(tr.x - x, tr.y - y) < 1.5)) continue;
            prop('#4f9a3f', GEO.box, x, y, 0.5, 1.7, 1.0, 0.9, Math.atan2(uy, ux), 0.04);
          }
          break;
        }
      }
      // potelets le long du trottoir devant l'entrée principale, panneau « école »
      if (D.entrance) {
        const e = D.entrance;
        for (let k = -6; k <= 6; k++) { if (Math.abs(k) < 3) continue; const x = e.x + k * 1.5 * Math.cos(-0.18) , y = e.y - 3.2 + k * 1.5 * Math.sin(-0.18); prop('#5b4a8f', GEO.cyl, x, y, 0.45, 0.07, 0.9, 0.07, 0, 0.03); prop('#ffffff', GEO.cyl, x, y, 0.75, 0.075, 0.1, 0.075, 0, 0); }
        const tri = new THREE.Shape(); tri.moveTo(-0.45, -0.39); tri.lineTo(0.45, -0.39); tri.lineTo(0, 0.39); tri.lineTo(-0.45, -0.39);
        const triT = cvTex(128, 112, (g, w, h) => { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(8, h - 6); g.lineTo(w - 8, h - 6); g.lineTo(w / 2, 6); g.closePath(); g.fill(); g.strokeStyle = '#e8473b'; g.lineWidth = 12; g.stroke(); g.fillStyle = '#2b1d4f'; g.beginPath(); g.arc(52, 52, 7, 0, 7); g.arc(76, 58, 6, 0, 7); g.fill(); g.fillRect(46, 60, 12, 26); g.fillRect(71, 64, 10, 22); });
        for (const dx of [-14, 14]) {
          const x = e.x + dx, y = e.y - 4.5;
          prop('#9a9cb0', GEO.cyl, x, y, 1.2, 0.05, 2.4, 0.05, 0, 0);
          const m = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ map: triT, side: THREE.DoubleSide }));
          const uv = m.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.9 + 0.5, uv.getY(i) / 0.78 + 0.5);
          m.position.set(x, 2.6, -y); group.add(m); colliders.circles.push({ x, y, r: 0.1 });
        }
      }
      // conteneurs de tri près du parking du lycée
      { const pk = D.parkings.find(q => q.n === 'Parking Lycée Blaise Pascal'); if (pk) { const bb = bboxOf(pk.p); let x = bb[2] - 3, y = bb[3] - 1; for (let tries = 0; tries < 40 && (!pip(x, y, pk.p) || distPoly(x, y, pk.p) < 1); tries++) { x -= 1.5; y -= 0.6; }
        ['#3f8f5a', '#ffd23f', '#5b8bd9'].forEach((c, k) => { const xx = x - k * 1.7; prop(c, GEO.box, xx, y, 0.85, 1.4, 1.7, 1.4, 0, 0.04); prop('#2b1d4f', GEO.cyl, xx, y, 1.75, 0.18, 0.06, 0.18, 0, 0); colliders.circles.push({ x: xx, y, r: 0.8 }); }); } }
      // --- cour : bordures en relief, massifs d'arbustes et de fleurs, pieds d'arbres, regards, grilles ---
      const flowers = ['#ff5fa2', '#ffd23f', '#ffffff', '#c3a6ff', '#ff8a5b'];
      for (const l of D.lawns) {
        let cx = 0, cy = 0; l.forEach(q => { cx += q[0]; cy += q[1]; }); cx /= l.length; cy /= l.length;
        if (!pip(cx, cy, D.school)) continue;
        for (let i = 0; i < l.length; i++) {
          const A = l[i], Bq = l[(i + 1) % l.length], L = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]); if (L < 0.4) continue;
          prop('#e7e2ee', GEO.box, (A[0] + Bq[0]) / 2, (A[1] + Bq[1]) / 2, 0.08, L + 0.18, 0.16, 0.2, Math.atan2(Bq[1] - A[1], Bq[0] - A[0]), 0.02);   // bordure béton
          let nx = -(Bq[1] - A[1]) / L, ny = (Bq[0] - A[0]) / L; if (!pip((A[0] + Bq[0]) / 2 + nx * 0.6, (A[1] + Bq[1]) / 2 + ny * 0.6, l)) { nx = -nx; ny = -ny; }
          for (let t = 1.5; t < L - 1.2; t += 3.2) {   // massifs le long du bord, côté pelouse
            const x = A[0] + (Bq[0] - A[0]) * t / L + nx * 1.1, y = A[1] + (Bq[1] - A[1]) * t / L + ny * 1.1, r = ra();
            if (!pip(x, y, l) || distPoly(x, y, l) < 0.7 || trees.some(tr => Math.hypot(tr.x - x, tr.y - y) < (tr.fr || 2) * 0.6 + 0.8)) continue;
            if (r < 0.32) { for (let k = 0; k < 3; k++) { const s2 = 0.45 + ra() * 0.35; prop(['#4f9a3f', '#5fb04a', '#3f8a3a'][k], GEO.sph, x + (ra() - 0.5) * 1.2, y + (ra() - 0.5) * 1.2, s2 * 0.75, s2, s2 * 0.8, s2, ra() * 3, 0.03); } }
            else if (r < 0.5) { for (let k = 0; k < 9; k++) prop(flowers[Math.floor(ra() * flowers.length)], GEO.sph, x + (ra() - 0.5) * 1.6, y + (ra() - 0.5) * 1.0, 0.28, 0.13, 0.13, 0.13, 0, 0); prop('#5fb04a', GEO.sph, x, y, 0.15, 0.9, 0.18, 0.6, 0, 0); }
          }
        }
      }
      for (const tr of trees) {   // arbre sur l'enrobé de la cour : grille de pied d'arbre + cadre
        if (!pip(tr.x, tr.y, D.school) || D.lawns.some(l => pip(tr.x, tr.y, l)) || distBuildings(tr.x, tr.y) < 1.5) continue;
        prop('#5b5872', GEO.box, tr.x, tr.y, 0.045, 1.8, 0.03, 1.8, 0, 0); prop('#e7e2ee', GEO.box, tr.x, tr.y, 0.06, 2.0, 0.06, 2.0, 0, 0.02);
        for (let k = -2; k <= 2; k++) prop('#3c3f57', GEO.box, tr.x + k * 0.32, tr.y, 0.065, 0.05, 0.02, 1.7, 0, 0);
      }
      for (const [x, y] of spot(12, 14, 2)) prop('#6e6b86', GEO.cyl, x, y, 0.04, 0.34, 0.02, 0.34, 0, 0.01);   // regards ronds
      for (const [x, y] of spot(10, 10, 1.2, (x, y) => distBuildings(x, y) < 3)) { const b = nearestBuilding(x, y); const ang = b ? b.ang : 0; prop('#4a4760', GEO.box, x, y, 0.04, 1.0, 0.02, 0.35, ang, 0.01); for (let k = -4; k <= 4; k++) { const [ox, oy] = R2(ang)(k * 0.11, 0); prop('#2b1d4f', GEO.box, x + ox, y + oy, 0.05, 0.03, 0.01, 0.3, ang, 0); } }   // grilles d'évacuation
      // enseignes au-dessus des entrées
      {
        const LABEL = { band: 'BÂTIMENT A', ouest: 'BÂTIMENT OUEST', informatique: 'BÂTIMENT INFORMATIQUE', ateliers: 'ATELIERS', pavillon: 'RÉFECTOIRE' };
        const done = [];
        for (const kind of Object.keys(LABEL)) {
          const b = D.buildings.find(q => q.kind === kind), cfg = INT[kind]; if (!b || !cfg || !cfg._doors) continue;
          const shell = b.in || b.p, tex = textTex([LABEL[kind]], 1024, 150, '#2b1d4f', '#ffffff', '#ffd23f', LABEL[kind].length > 14 ? 72 : 92);
          for (const d of cfg._doors) {
            let best = null;
            for (let i = 0; i < shell.length; i++) { const A = shell[i], Bq = shell[(i + 1) % shell.length], L = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]); if (L < 0.5) continue; const t = Math.max(0, Math.min(L, (d[0] - A[0]) * (Bq[0] - A[0]) / L + (d[1] - A[1]) * (Bq[1] - A[1]) / L)), px = A[0] + (Bq[0] - A[0]) * t / L, py = A[1] + (Bq[1] - A[1]) * t / L, dd = Math.hypot(px - d[0], py - d[1]); if (!best || dd < best.dd) best = { dd, ux: (Bq[0] - A[0]) / L, uy: (Bq[1] - A[1]) / L, px, py }; }
            if (!best || best.dd > 1.5) continue;
            let nx = -best.uy, ny = best.ux; if (pip(best.px + nx * 0.6, best.py + ny * 0.6, shell)) { nx = -nx; ny = -ny; }
            const ox = best.px + nx * 0.6, oy = best.py + ny * 0.6;
            if (D.buildings.some(q => q !== b && q.kind !== 'preau' && pip(ox, oy, q.p))) continue;   // porte intérieure (vers un autre bâtiment)
            if (done.some(([x, y]) => Math.hypot(x - ox, y - oy) < 6)) continue; done.push([ox, oy]);
            const w = Math.min(4.2, 0.6 + LABEL[kind].length * 0.2), h = b.in ? RDC - 0.45 : Math.min(b.h - 0.5, 3.1);
            const sg = sign2(tex, w, w * 150 / 1024); sg.position.set(best.px + nx * 0.12, h, -(best.py + ny * 0.12)); sg.rotation.y = Math.atan2(best.uy, best.ux); group.add(sg);
          }
        }
      }
      for (const it of PR.values()) { const m = instances(it.geo, null, it.list, it.line); if (m) { m.castShadow = opts.shadows; m.receiveShadow = false; } }
    }
    // abribus avec le nom de l'arrêt
    for (const s of D.busStops) {
      let best = null;
      for (const r of bigRoads) for (let i = 1; i < r.p.length; i++) { const a = r.p[i - 1], b = r.p[i], c = closestOnSeg(s.x, s.y, a[0], a[1], b[0], b[1]), d = Math.hypot(c[0] - s.x, c[1] - s.y); if (!best || d < best.d) best = { d, c, a, b, w: ROADW[r.c] }; }
      if (!best || best.d > 15) continue;
      let ux = best.b[0] - best.a[0], uy = best.b[1] - best.a[1]; const L = Math.hypot(ux, uy); ux /= L; uy /= L;
      let nx = -uy, ny = ux; if ((s.x - best.c[0]) * nx + (s.y - best.c[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const x = best.c[0] + nx * (best.w / 2 + 1.4), y = best.c[1] + ny * (best.w / 2 + 1.4);
      if (distBuildings(x, y) < 2) continue;
      const g = new THREE.Group(); g.position.set(x, 0, -y); g.rotation.y = Math.atan2(uy, ux);
      addM(g, GEO.box, '#ff5fa2', [0, 2.5, 0], null, [3.6, 0.15, 1.6]);
      addM(g, GEO.box, toon('#bfe6ff', { transparent: true, opacity: 0.6 }), [0, 1.3, -0.75], null, [3.4, 2.2, 0.06], { noLine: true });
      for (const sx of [-1.7, 1.7]) addM(g, GEO.box, '#5b4a8f', [sx, 1.25, -0.7], null, [0.1, 2.5, 0.1], { noLine: true });
      addM(g, GEO.box, '#ff9a5c', [0, 0.5, -0.45], null, [2.4, 0.1, 0.4], { noLine: true });
      const sign = sign2(textTex([s.n || 'Arrêt'], 512, 108, '#2b1d4f', '#ffffff', null, 54), 2.4, 0.5);
      sign.position.set(0, 2.85, 0); g.add(sign);
      group.add(g); solid(rectPoly(x - nx * 0.7, y - ny * 0.7, 3.6, 0.3, Math.atan2(uy, ux)));
    }
    // plaques de rue (bleues, à la française) près du lycée
    {
      const done = new Set();
      for (const r of bigRoads) {
        if (!r.n || done.has(r.n)) continue;
        let best = null; for (const p of r.p) { const d = Math.hypot(p[0], p[1]); if (!best || d < best.d) best = { d, p }; }
        if (best.d > 230) continue; done.add(r.n);
        const s = along(r.p, 1e9, 0)[0] || { dx: 1, dy: 0 };
        const i = r.p.indexOf(best.p), a = r.p[Math.max(0, i - 1)], b = r.p[Math.min(r.p.length - 1, i + 1)];
        let ux = b[0] - a[0], uy = b[1] - a[1]; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
        let nx = -uy, ny = ux; if (nx * -best.p[0] + ny * -best.p[1] < 0) { nx = -nx; ny = -ny; }   // côté lycée
        const off = ROADW[r.c] / 2 + 2.4, x = best.p[0] + nx * off, y = best.p[1] + ny * off;
        if (distBuildings(x, y) < 1) continue;
        addM(group, GEO.cyl, '#7d7a96', [x, 1.4, -y], null, [0.06, 2.8, 0.06], { noLine: true });
        const tex = textTex([r.n], 512, 128, '#1f4fbf', '#ffffff', '#ffffff', 52);
        const m = sign2(tex, 2.2, 0.55);
        m.position.set(x, 2.8, -y); m.rotation.y = Math.atan2(uy, ux); group.add(m);
        colliders.circles.push({ x, y, r: 0.1 });
      }
    }

    // ------------------------------------------------------------------
    //  Maisons et immeubles voisins (toits en pente pour les petites maisons)
    // ------------------------------------------------------------------
    const HOUSE = ['#ffd9e6', '#d6efff', '#e7dcff', '#fff0bf', '#e2f8cf', '#ffe1cc'].map(c => toonMap(houseTex(c)));
    const matTiles = (() => { const t = cvTex(128, 128, (g, w, h) => { g.fillStyle = '#e9866a'; g.fillRect(0, 0, w, h); g.fillStyle = '#d06c52'; for (let y = 0; y < h; y += 16) { g.fillRect(0, y, w, 3); for (let x = (y / 16) % 2 * 8; x < w; x += 16) g.fillRect(x, y, 2, 16); } }); t.repeat.set(1 / 3, 1 / 3); return toonMap(t, { side: THREE.DoubleSide }); })();
    const matFlatRoof = roofCol('#d8d2e4');
    function minRect(p) { // rectangle orienté minimal (suffisant pour des maisons)
      let best = null;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s = Math.sin(ang);
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const q of p) { const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const area = (u1 - u0) * (v1 - v0);
        if (!best || area < best.area) best = { area, ang, u0, u1, v0, v1, c, s };
      }
      return best;
    }
    D.neighbors.forEach((n, i) => {
      const r = rng(i * 13 + 5)();
      const big = n.area > 700;
      const h = n.h > 0 ? n.h : big ? 9 + r * 6 : 5.5 + r * 1.5;
      const gable = !big && n.area < 400 && n.p.length <= 10;
      const wall = new THREE.Mesh(wallsGeo(n.p, h, 0, 3.0), HOUSE[i % HOUSE.length]);
      wall.castShadow = wall.receiveShadow = opts.shadows; group.add(wall); camBlockers.push(wall);
      inkShell(n.o, h, -0.1);
      solid(n.p, { kind: 'voisin' });
      if (gable) {   // toit à deux pans sur le rectangle orienté
        const R = minRect(n.p), long = (R.u1 - R.u0) >= (R.v1 - R.v0);
        const L = long ? R.u1 - R.u0 : R.v1 - R.v0, W = long ? R.v1 - R.v0 : R.u1 - R.u0, rh = Math.min(3.2, W * 0.45);
        const cu = (R.u0 + R.u1) / 2, cv = (R.v0 + R.v1) / 2, cx = cu * R.c - cv * R.s, cy = cu * R.s + cv * R.c;
        const sh = new THREE.Shape([new THREE.Vector2(-W / 2 - 0.4, 0), new THREE.Vector2(W / 2 + 0.4, 0), new THREE.Vector2(0, rh)]);
        const g = new THREE.ExtrudeGeometry(sh, { depth: L + 0.6, bevelEnabled: false }); g.translate(0, 0, -(L + 0.6) / 2);
        const m = new THREE.Mesh(g, matTiles); m.position.set(cx, h, -cy);
        m.rotation.y = R.ang + (long ? Math.PI / 2 : 0); m.castShadow = opts.shadows; group.add(m); camBlockers.push(m);
        if (opts.outlines) { const ink = new THREE.Mesh(g, INK); ink.scale.set(1.06, 1.08, 1.03); m.add(ink); }
        flat(n.p, matFlatRoof, h - 0.02);
      } else {
        flat(n.p, matFlatRoof, h);
      }
    });

    // ------------------------------------------------------------------
    //  Point de départ, zones, mini-carte, animations
    // ------------------------------------------------------------------
    const spawn = { x: -14, y: 12, face: 0.9 };
    {
      const free = (x, y) => distBuildings(x, y) > 2 && !trees.some(t => Math.hypot(t.x - x, t.y - y) < 2.5) && !D.lawns.some(l => pip(x, y, l));
      for (let k = 0; !free(spawn.x, spawn.y) && k < 80; k++) { spawn.x = -14 + Math.cos(k) * k * 0.6; spawn.y = 12 + Math.sin(k) * k * 0.6; }
    }
    function zoneAt(x, y, z) {
      if (isIndoor(x, y, z)) {
        const bar = BARS.find(q => pip(x, y, q.b.p)), hi0 = bar ? null : INDOOR.find(q => pip(x, y, q.poly));
        const k = bar && bar.on ? levelOf(bar, z) : (hi0 && hi0.up && (z || 0) > hi0.up - 0.6 ? 1 : 0), bid = bar ? bar.id : null;
        for (const r of intRooms) if ((r.k || 0) === k && (!r.bar || r.bar === bid) && pip(x, y, r.poly)) return k ? r.n + ' \u00b7 ' + ordinal(k) + ' \u00e9tage' : r.n;
        if (!bar && hi0) return k ? hi0.name + ' \u00b7 ' + ordinal(k) + ' \u00e9tage' : hi0.name;
        const cn = (bar && ((bar.cfg.corridorNames && bar.cfg.corridorNames[k]) || bar.cfg.corridorName)) || 'Couloir';
        return k ? cn + ' \u00b7 ' + ordinal(k) + ' \u00e9tage' : cn + ' \u00b7 rez-de-chauss\u00e9e';
      }
      if (canopyPoly && pip(x, y, canopyPoly)) return 'Sous l\u2019auvent';
      for (const b of D.buildings) if (b.in && pip(x, y, b.p) && !pip(x, y, b.in)) return b.kind === 'ouest' ? 'Sous le bâtiment ouest' : 'Galerie couverte';
      for (const b of D.buildings) if (b.kind === 'preau' && pip(x, y, b.p)) return b.name || 'Passage couvert';
      if (D.entrance && Math.hypot(x - D.entrance.x, y - D.entrance.y) < 10) return 'Entrée principale';
      for (const sc of D.sculptures || []) if (Math.hypot(x - sc.x, y - sc.y) < 7) return 'La sculpture';
      if (D.water.some(w => distLine(x, y, w.p) < 1.8)) return 'Dans le Muhlbach !';
      if (pip(x, y, D.school)) {
        if (GATES.some(([gx, gy]) => Math.hypot(x - gx, y - gy) < 8)) return 'Entrée du lycée';
        if (D.lawns.some(l => pip(x, y, l))) return 'Pelouse de la cour';
        for (const b of D.buildings) if (distPoly(x, y, b.p) < 4) {
          if (b.kind === 'informatique') return 'Devant le bâtiment informatique';
          if (b.kind === 'ateliers') return 'Devant les ateliers';
          if (b.kind === 'vegetal' || b.kind === 'pavillon') return 'Devant la demi-pension';
          if (b.kind === 'ouest' || b.kind === 'blanc') return 'Devant le bâtiment ouest';
          if (b.kind === 'socle') return 'Le long de la barre';
        }
        return 'Cour du lycée';
      }
      for (const b of D.buildings) if (b.kind === 'gymvoute' && distPoly(x, y, b.p) < 5) return 'Gymnase rue du Pont-Rouge';
      for (const pk of D.parkings) if (pip(x, y, pk.p)) return pk.n || 'Parking';
      let best = null;
      for (const r of bigRoads) if (r.n) { const d = distLine(x, y, r.p); if (d < 14 && (!best || d < best.d)) best = { d, n: r.n }; }
      return best ? best.n : 'Quartier';
    }
    function isWater(x, y) { return D.water.some(w => distLine(x, y, w.p) < 1.8) && !D.bridges.some(b => distLine(x, y, b) < 3); }

    // mini-carte pré-dessinée
    const MINI = (() => {
      const S = 1400, half = 320, k = S / (2 * half), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
      const T = (q) => [S / 2 + q[0] * k, S / 2 - q[1] * k];
      const path = (p, close) => { g.beginPath(); p.forEach((q, i) => { const [a, b] = T(q); i ? g.lineTo(a, b) : g.moveTo(a, b); }); if (close !== false) g.closePath(); };
      g.fillStyle = '#a6dc7a'; g.fillRect(0, 0, S, S); g.lineCap = 'round'; g.lineJoin = 'round';
      for (const w of D.water) { g.strokeStyle = '#5cc6ff'; g.lineWidth = 4 * k; path(w.p, false); g.stroke(); }
      for (const r of D.roads) { g.strokeStyle = (r.c === 'footway' || r.c === 'path') ? '#ddd5ea' : '#a39fbd'; g.lineWidth = (ROADW[r.c] || 4) * k; path(r.p, false); g.stroke(); }
      for (const pk of D.parkings) { path(pk.p); g.fillStyle = '#9e9ab3'; g.fill(); }
      path(D.school); g.fillStyle = '#d9d6e3'; g.fill(); g.strokeStyle = '#5b4a8f'; g.lineWidth = 3; g.stroke();
      for (const l of D.lawns) { path(l); g.fillStyle = '#9fd66f'; g.fill(); }
      for (const n of D.neighbors) { path(n.p); g.fillStyle = '#e8b4c8'; g.fill(); }
      for (const b of D.buildings) { path(b.p); g.fillStyle = b.kind === 'band' || b.kind === 'ouest' ? '#d8613f' : (b.kind === 'vegetal' || b.kind === 'pavillon') ? '#8fbf5a' : b.kind === 'informatique' ? '#dfae7f' : b.kind === 'preau' ? '#c9a2a0' : b.kind === 'gymvoute' ? '#cfd5df' : b.kind === 'blanc' ? '#f4f1ea' : '#ffb347'; g.fill(); g.strokeStyle = '#2b1d4f'; g.lineWidth = 3; g.stroke(); }
      for (const t of D.towers) { const [a, b] = T([t.x, t.y]); g.beginPath(); g.arc(a, b, t.r * k, 0, 7); g.fillStyle = '#e8dcc2'; g.fill(); g.stroke(); }
      if (canopyPoly) { path(canopyPoly); g.fillStyle = '#d9603f'; g.fill(); }
      return { c, k, S };
    })();
    function drawMinimap(ctx, size, x, y, heading, radius) {
      const sc = size / (2 * radius), K = MINI.k;
      ctx.save(); ctx.clearRect(0, 0, size, size);
      ctx.translate(size / 2, size / 2); ctx.scale(sc / K, sc / K);
      ctx.drawImage(MINI.c, -(MINI.S / 2 + x * K), -(MINI.S / 2 - y * K));
      ctx.restore();
      ctx.save(); ctx.translate(size / 2, size / 2); ctx.rotate(heading);
      ctx.fillStyle = '#ff5fa2'; ctx.strokeStyle = '#2b1d4f'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(11, 11); ctx.lineTo(0, 5); ctx.lineTo(-11, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#2b1d4f'; ctx.font = '22px "Lilita One", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', size / 2, 24);
    }
    buildTrees();
    function update(dt, t, camera, player) {
      for (const f of animated) f(dt, t);
      if (camera) {   // intérieurs : seulement près du bâtiment ; dedans, l'étage du joueur et ses voisins
        const cx = camera.position.x, cy = -camera.position.z;
        for (const e of INTG.values()) {
          if (!e.poly) continue;
          const inside = pip(cx, cy, e.poly), d = inside ? 0 : distPoly(cx, cy, e.poly);
          let vis = d < (opts.interiorRange || 32);
          if (vis && e.bar && e.k !== null && player && pip(player.x, player.y, e.poly)) vis = Math.abs(e.k - levelOf(e.bar, player.z || 0)) <= 1;
          e.grp.visible = vis;
          if (e.inks) { const iv = inside || d < 6; for (const il of e.inks) il.visible = iv; }
        }
      }
      if (camera && player) {   // un arbre autour de la caméra : on le cache
        const cx = camera.position.x, cy = -camera.position.z;
        for (const tr of trees) {
          const dc = Math.hypot(cx - tr.x, cy - tr.y);
          if (tr.setHidden) tr.setHidden(dc < tr.fr + 0.8 && camera.position.y < tr.top + tr.fr + 0.5);
        }
      }
    }
    colliders.circles.push(...trees.map(t => ({ x: t.x, y: t.y, r: t.r })));
    // grille de navigation (pour des bots, un pathfinding A*…) : 1 = bloqué, 0 = libre
    function navGrid(cell, bounds, margin) {
      cell = cell || 1; margin = margin == null ? 0.4 : margin;
      const b = bounds || bboxOf(D.school).map((v, i) => v + (i < 2 ? -20 : 20));
      const w = Math.ceil((b[2] - b[0]) / cell), h = Math.ceil((b[3] - b[1]) / cell), data = new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = b[0] + (i + 0.5) * cell, y = b[1] + (j + 0.5) * cell;
        let blocked = false;
        for (const s of colliders.polys) { if (x < s.bb[0] - margin || x > s.bb[2] + margin || y < s.bb[1] - margin || y > s.bb[3] + margin) continue; if (pip(x, y, s.p) || distPoly(x, y, s.p) < margin) { blocked = true; break; } }
        if (!blocked) for (const c of colliders.circles) if (Math.hypot(x - c.x, y - c.y) < c.r + margin) { blocked = true; break; }
        if (!blocked) for (const g of colliders.segs) { if (g.length > 5 && g[4] > 1) continue; const q = closestOnSeg(x, y, g[0], g[1], g[2], g[3]); if (Math.hypot(q[0] - x, q[1] - y) < margin + 0.1) { blocked = true; break; } }
        data[j * w + i] = blocked ? 1 : 0;
      }
      return { cell, x0: b[0], y0: b[1], w, h, data, toCell: (x, y) => [Math.floor((x - b[0]) / cell), Math.floor((y - b[1]) / cell)], toWorld: (i, j) => [b[0] + (i + 0.5) * cell, b[1] + (j + 0.5) * cell] };
    }
    // ------------------------------------------------------------------
    //  Fusion des objets fixes : les maillages qui partagent un matériau (contours encre compris) sont
    //  regroupés en un seul maillage par case de 50 m. Des milliers d'appels de dessin deviennent quelques centaines,
    //  sans changer l'image. Les objets animés (drapeaux) et les intérieurs (affichés à la demande) ne sont pas fusionnés.
    // ------------------------------------------------------------------
    if (opts.merge !== false) {
      group.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), skip = new Set(), buckets = new Map(), CELL = 50;
      for (const e of INTG.values()) e.grp.traverse(o => skip.add(o));
      group.traverse(o => { if (o.userData.dynamic) o.traverse(c => skip.add(c)); });
      const v = new THREE.Vector3(), box = new THREE.Box3();
      group.traverse(o => {
        if (!o.isMesh || o.isInstancedMesh || skip.has(o) || Array.isArray(o.material) || !o.visible) return;
        const g = o.geometry; if (!g.attributes.position) return;
        if (!g.boundingBox) g.computeBoundingBox(); box.copy(g.boundingBox).applyMatrix4(o.matrixWorld); box.getCenter(v);
        const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + Math.floor(v.x / CELL) + ',' + Math.floor(v.z / CELL) + '|' + o.renderOrder;
        if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(o);
      });
      const merged = new Set(), m4 = new THREE.Matrix4();
      for (const list of buckets.values()) {
        if (list.length < 2) continue;
        let n = 0; const parts = [];
        for (const o of list) {
          let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
          m4.multiplyMatrices(inv, o.matrixWorld); g.applyMatrix4(m4);
          if (!g.attributes.normal) g.computeVertexNormals();
          const cnt = g.attributes.position.count, flip = m4.determinant() < 0;
          parts.push({ g, cnt, flip }); n += cnt;
        }
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let off = 0;
        for (const { g, cnt, flip } of parts) {
          const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv ? g.attributes.uv.array : null;
          for (let t = 0; t < cnt; t += 3) for (let c = 0; c < 3; c++) {
            const src = t + (flip ? 2 - c : c), dst = off + t + c;   // miroir : on inverse l'ordre des sommets
            pos.set(P.subarray(src * 3, src * 3 + 3), dst * 3); nor.set(N.subarray(src * 3, src * 3 + 3), dst * 3);
            if (U) uv.set(U.subarray(src * 2, src * 2 + 2), dst * 2);
          }
          off += cnt; g.dispose();
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geo.computeBoundingSphere();
        const o0 = list[0], m = new THREE.Mesh(geo, o0.material); m.castShadow = o0.castShadow; m.receiveShadow = o0.receiveShadow; m.renderOrder = o0.renderOrder; m.name = 'fusion';
        group.add(m); list.forEach(o => merged.add(o));
        if (list.some(o => camBlockers.includes(o))) camBlockers.push(m);
      }
      // retirer les originaux ; un enfant non fusionné est rattaché au groupe à sa place
      for (const o of merged) { for (const c of [...o.children]) if (!merged.has(c)) group.attach(c); }
      for (const o of merged) if (o.parent) o.parent.remove(o);
      for (let i = camBlockers.length - 1; i >= 0; i--) if (merged.has(camBlockers[i])) camBlockers.splice(i, 1);
    }
    return { group, colliders, camBlockers, spawn, zoneAt, isWater, isIndoor, floorAt, levels: BL.levels, stairs: BARS.flatMap(q => q.stairs), bars: BARS.map(q => ({ id: q.id, levels: q.levels, stairs: q.stairs })), navGrid, update, drawMinimap, trees, data: D, materials: { toon, INK, GRAD } };
  }

  // collisions d'un cercle (joueur) contre les obstacles de la carte
  function collide(col, P, rad, z) {
    if ((z || 0) < 2.2) for (const s of col.polys) {
      if (P.x < s.bb[0] - 1 || P.x > s.bb[2] + 1 || P.y < s.bb[1] - 1 || P.y > s.bb[3] + 1) continue;
      let inside = false; const p = s.p;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1]; if ((yi > P.y) !== (yj > P.y) && P.x < (xj - xi) * (P.y - yi) / (yj - yi) + xi) inside = !inside; }
      let best = null;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
        let t = L ? ((P.x - a[0]) * dx + (P.y - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
        const cx = a[0] + dx * t, cy = a[1] + dy * t, d = Math.hypot(P.x - cx, P.y - cy);
        if (!best || d < best.d) best = { d, cx, cy };
      }
      if (inside) { const L = best.d || 1; P.x = best.cx + (best.cx - P.x) / L * rad; P.y = best.cy + (best.cy - P.y) / L * rad; }
      else if (best.d < rad) { const L = best.d || 1; P.x = best.cx + (P.x - best.cx) / L * rad; P.y = best.cy + (P.y - best.cy) / L * rad; }
    }
    z = z || 0;
    for (const g of col.segs) {
      const ax = g[0], ay = g[1], bx = g[2], by = g[3];
      if (g.length > 5) { if (z < g[4] - 0.3 || z >= g[5] - 0.3) continue; }   // mur d'un seul niveau
      else if (z >= 1.6) continue;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let t = L ? ((P.x - ax) * dx + (P.y - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      const cx = ax + dx * t, cy = ay + dy * t, d = Math.hypot(P.x - cx, P.y - cy), R = rad + 0.08;
      if (d < R) { const l = d || 1; P.x = cx + (P.x - cx) / l * R; P.y = cy + (P.y - cy) / l * R; }
    }
    if (z < 2.2) for (const c of col.circles) {
      const d = Math.hypot(P.x - c.x, P.y - c.y), R = rad + c.r;
      if (d < R) { const l = d || 1; P.x = c.x + (P.x - c.x) / l * R; P.y = c.y + (P.y - c.y) / l * R; }
    }
  }

  root.LyceeMap = { build, collide };
})(typeof window !== 'undefined' ? window : globalThis);
