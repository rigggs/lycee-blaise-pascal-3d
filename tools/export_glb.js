// Exporte la carte en lycee-blaise-pascal.glb sans navigateur visible.
// Usage (à la racine du projet) :
//   python3 -m http.server 8765 &
//   node tools/export_glb.js http://localhost:8765/tools/export-glb.html lycee-blaise-pascal.glb
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [url, out] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('page:', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__glb || window.__glbError, null, { timeout: 180000 });
  const err = await page.evaluate(() => window.__glbError);
  if (err) { console.error(err); process.exit(1); }
  const b64 = await page.evaluate(() => window.__glb);
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(out, (fs.statSync(out).size / 1048576).toFixed(2), 'Mo');
  await browser.close();
})();
