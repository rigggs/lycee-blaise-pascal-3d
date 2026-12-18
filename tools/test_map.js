// Vérifie la carte après une modification : chargement sans erreur, trajets à pied (portes, halls, salles)
// et montée/descente de tous les escaliers, avec les collisions et les sols de la carte.
//
//   python3 -m http.server 8765            (à la racine du projet, dans un autre terminal)
//   node tools/test_map.js [http://localhost:8765/index.html]
//
// Il faut Playwright et Chromium (npm i -g playwright ; npx playwright install chromium).
// Chaque ligne affiche OK ou BLOQUÉ, puis la zone d'arrivée. Les trajets marqués « doit bloquer » doivent être BLOQUÉ.
// Les points sont en mètres : [x, y] dans le repère de la carte, B(s, t) / O(s, t) le long de l'axe du bâtiment A / ouest
// (s = distance depuis le début de l'axe, t = distance depuis la façade côté cour), F(X, Y) dans le repère des ateliers
// et du bâtiment informatique, S(u, v) dans le repère du réfectoire.
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8765/index.html';

const B = (s, t) => ['band', s, t], O = (s, t) => ['ouest', s, t], F = (X, Y) => ['F', X, Y], S = (u, v) => ['S', u, v];
const WALKS = [
  // bâtiment A
  ['cour -> grand hall ouest (porte)', [B(76.7, -3), B(76.7, 2), B(70, 3)], 'Grand hall ouest'],
  ['cour -> grand hall ouest (porte sous l\'auvent)', [B(88.3, -4), B(88.3, 2)], 'Grand hall ouest'],
  ['grand hall ouest -> sortie nord', [B(88.3, 2), B(88.3, 14)]],
  ['grand hall ouest -> grand hall est', [B(90, 9.5), B(98.5, 9.5), B(101, 6.7), B(103, 10)], 'Grand hall est'],
  ['cour -> grand hall est (porte)', [B(111.7, -3), B(111.7, 2)], 'Grand hall est'],
  ['grand hall est -> escalier', [B(124.1, 6.5), B(124.1, 9.5)], 'Escalier'],
  ['grand hall ouest -> vie scolaire', [B(66, 3.5), B(67.4, 6.5), B(67.4, 10)], 'Vie scolaire'],
  ['grand hall ouest -> escalier', [B(52, 4), B(50.8, 6.5), B(50.8, 9.5)], 'Escalier'],
  ['1er étage : couloir -> CDI (bout ouest)', [B(52, 6.7), B(30, 6.7), B(20, 3)], 'CDI', false, 3.6],
  // bâtiment ouest
  ['cour -> hall du bâtiment ouest', [O(53.7, -4), O(53.7, 2)], 'Hall du bâtiment ouest'],
  ['hall ouest -> sortie côté rue du Pont-Rouge', [O(56.2, 3), O(56.2, 16)]],
  ['hall ouest -> salle d\'examens', [O(58, 6), O(76, 6)], 'Salle d\'examens'],
  // bâtiment informatique
  ['cour -> bâtiment informatique', [[30.64, -4.41], [29.58, -10.31]], 'Hall du bâtiment informatique'],
  ['hall info -> côté de l\'escalier (doit bloquer)', [F(-28, 37.5), F(-28, 40.5)], null, true],
  ['hall info -> escalier -> étage -> salle info 2', [F(-23.5, 38), F(-24.0, 40.2), F(-33.6, 40.2), F(-34.5, 37.8), F(-24, 37.8), F(-24, 27.4), F(-31, 27.4)], 'Salle informatique 2'],
  ['étage -> salle info 3', [F(-24, 37.8), F(-24, 9.4), F(-18, 9.4)], 'Salle informatique 3', false, 3.6],
  ['étage -> redescendre au hall', [F(-24, 37.8), F(-34.5, 37.8), F(-33.6, 40.2), F(-24.0, 40.2), F(-23.5, 37), F(-23, 30)], 'Hall du bâtiment informatique', false, 3.6],
  // ateliers
  ['cour -> ateliers (porte cour)', [[50.99, 7.07], [59.85, 5.47]]],
  ['ateliers -> robotique', [[59.85, 5.47], [83.51, -9.86], [96.85, -20.39], [95.08, -30.23]], 'Atelier de robotique'],
  ['ateliers -> bâtiment A (porte est)', [[126, 17], [124, 16], [119, 16.5]]],
  ['rue -> ateliers (porte sud)', [[56.3, -57], [56.1, -50]]],
  // réfectoire
  ['cour -> entrée du self -> ligne -> salle', [S(-30, 62), S(-35, 62), S(-38, 57), S(-47, 56), S(-50, 50)], 'Réfectoire'],
  ['salle -> cuisine par-dessus le comptoir (doit bloquer)', [S(-47, 56), S(-47, 60)], null, true],
  ['salle -> sortie est', [S(-44, 40), S(-43.8, 33), S(-43.8, 28)]],
];

(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.route(/cdnjs|fonts\.g/, r => r.abort());
  await p.goto(URL);
  await p.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 90000 });
  const out = await p.evaluate((WALKS) => {
    const M = __game.MAP, I = M.data.interiors, out = [];
    const pav = M.data.buildings.find(q => q.kind === 'pavillon');
    const minRect = (pp) => { let best = null; for (let i = 0; i < pp.length; i++) { const a = pp[i], c2 = pp[(i + 1) % pp.length], an = Math.atan2(c2[1] - a[1], c2[0] - a[0]), c = Math.cos(an), s = Math.sin(an); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const q of pp) { const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const area = (u1 - u0) * (v1 - v0); if (!best || area < best.area) best = { area, c, s }; } return best; };
    const R0 = pav ? minRect(pav.p) : null;
    const conv = (q) => {
      if (typeof q[0] !== 'string') return q;
      if (q[0] === 'F') { const fr = I.ateliers.frame, a = fr.ang * Math.PI / 180, ex = [Math.cos(a), Math.sin(a)], ey = [-ex[1], ex[0]]; return [fr.o[0] + ex[0] * q[1] + ey[0] * q[2], fr.o[1] + ex[1] * q[1] + ey[1] * q[2]]; }
      if (q[0] === 'S') return [q[1] * R0.c - q[2] * R0.s, q[1] * R0.s + q[2] * R0.c];
      const ax = I[q[0]].axis; let s = q[1];
      for (let i = 1; i < ax.length; i++) { const A = ax[i - 1], Bp = ax[i], L = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]); if (s <= L || i === ax.length - 1) { const ux = (Bp[0] - A[0]) / L, uy = (Bp[1] - A[1]) / L; return [A[0] + ux * s - uy * q[2], A[1] + uy * s + ux * q[2]]; } s -= L; }
    };
    // marche pas à pas (3,4 m/s, 60 images/s) avec gravité, marches et collisions, comme le jeu de démo
    function sim(P, pts) {
      let vz = 0, onG = true;
      for (const [tx, ty] of pts) for (let it = 0; it < 3000; it++) {
        const dx = tx - P.x, dy = ty - P.y, d = Math.hypot(dx, dy); if (d < 0.12) break;
        const px = P.x, py = P.y, dt = 1 / 60; P.x += dx / d * 3.4 * dt; P.y += dy / d * 3.4 * dt;
        vz -= 18 * dt; const z0 = P.z; P.z += vz * dt; const f = M.floorAt(P.x, P.y, z0);
        if (P.z <= f) { P.z = f; vz = 0; onG = true; } else if (onG && vz <= 0 && P.z - f < 0.45) { P.z = f; vz = 0; } else onG = false;
        LyceeMap.collide(M.colliders, P, 0.3, P.z);
        if (Math.hypot(P.x - px, P.y - py) < 0.005) return [+P.x.toFixed(1), +P.y.toFixed(1), +P.z.toFixed(2)];
      }
      return null;
    }
    let fails = 0;
    for (const [name, raw, expect, mustBlock, z0] of WALKS) {
      const pts = raw.map(conv), P = { x: pts[0][0], y: pts[0][1], z: z0 || 0 }; P.z = M.floorAt(P.x, P.y, P.z);
      const stuck = sim(P, pts.slice(1)), zone = M.zoneAt(P.x, P.y, P.z);
      const good = mustBlock ? !!stuck : (!stuck && (!expect || zone.startsWith(expect)));
      if (!good) fails++;
      out.push((good ? '  ok  ' : 'ÉCHEC ') + name + ' : ' + (stuck ? 'BLOQUÉ en ' + JSON.stringify(stuck) : 'arrivé') + ' -> ' + zone);
    }
    for (const St of M.stairs) {   // chaque cage : monter au dernier étage, marcher dans le couloir, redescendre
      const c1 = St.c1, W = (a, t) => St.P(a, t), nF = St.flights.length, P = { x: W(0.8, c1 - 1)[0], y: W(0.8, c1 - 1)[1], z: 0 };
      const up = [W(0.8, c1 + 1.3)]; for (let k = 0; k < nF; k++) up.push(W(1.0, c1 + 1.3), W(St.len - 0.7, c1 + 1.3), W(St.len - 0.7, c1 + 4.1), W(0.9, c1 + 4.1), W(0.8, c1 + 1.3));
      let r = sim(P, up), top = St.flights[nF - 1].H, good = !r && Math.abs(P.z - top) < 0.05;
      r = r || sim(P, [W(0.8, c1 - 1), W(St.len + 6, c1 - 1)]); good = good && !r;
      const P2 = { x: W(0.8, c1 + 1.3)[0], y: W(0.8, c1 + 1.3)[1], z: top }, down = [];
      for (let k = 0; k < nF; k++) down.push(W(1.0, c1 + 4.1), W(St.len - 0.7, c1 + 4.1), W(St.len - 0.7, c1 + 1.3), W(0.9, c1 + 1.3));
      const r2 = sim(P2, down); good = good && !r2 && P2.z < 0.05;
      if (!good) fails++;
      out.push((good ? '  ok  ' : 'ÉCHEC ') + 'escalier ' + St.bar + ' travée ' + St.i + ' : RDC <-> ' + nF + 'e étage' + (r || r2 ? ' BLOQUÉ en ' + JSON.stringify(r || r2) : ''));
    }
    out.push(fails ? fails + ' échec(s)' : 'tout est OK');
    return out;
  }, WALKS);
  console.log(out.join('\n')); console.log(errs.length ? 'ERREURS DE PAGE :\n' + errs.join('\n') : 'aucune erreur de page');
  await b.close(); process.exit(errs.length || /échec/.test(out[out.length - 1]) ? 1 : 0);
})();
