import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'child_process';

/**
 * comets-volumetry.mjs — QA de la capa volumétrica de colas (v1.7.0).
 *
 * Encke en perihelio (viaje temporal) + enfoque lateral; captura el MISMO
 * encuadre con la capa de puffs ON y OFF (window.__solarVolumetry). Para un
 * A/B determinista, el OFF se captura EXACTAMENTE un período del "breathe"
 * (2π/1.7 ≈ 3.70 s) después del ON: los haces/cintas vuelven a la misma fase
 * y la resta de píxeles mide SOLO la capa volumétrica.
 *
 * Veredicto por ANÁLISIS DE PÍXELES (python3 + pillow), no por visión.
 * El servidor preview corre DENTRO de este script (lección del README).
 */
const ROOT = '/Users/walle/.openclaw/workspace/solar-system-webgpu';
const MEDIA = '/Users/walle/.openclaw/workspace/media';
const BREATHE_PERIOD_MS = 3700;

const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], {
  cwd: ROOT,
  stdio: 'ignore',
  detached: false
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(3500);

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

let summary = {};
try {
  await page.goto('http://localhost:4174/solar-system-webgpu/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('loading'), { timeout: 30000 });
  await sleep(3000);

  // PAUSAR + viajar al perihelio de Encke (~8 feb 2027 → días J2000 ≈ 9899)
  await page.evaluate(() => {
    document.getElementById('btn-pause')?.click();
    window.__solarSetDate(9899);
  });
  await sleep(800);
  const dateShown = await page.evaluate(() => document.getElementById('hud-date')?.textContent);
  await page.evaluate(() => {
    const chip = [...document.querySelectorAll('.chip')].find((c) => c.textContent === '2P/Encke');
    chip?.click();
  });
  await sleep(7000); // vuelo de cámara al encuadre lateral de las colas

  // (A) capa volumétrica ON (por defecto)
  await page.screenshot({ path: MEDIA + '/comets-vol-on.png' });
  const fpsOn = await page.evaluate(() => document.getElementById('hud-fps')?.textContent);

  // (B) OFF exactamente un período de breathe después → haces en la misma fase
  await page.evaluate(() => window.__solarVolumetry?.(false));
  await sleep(BREATHE_PERIOD_MS - 120);
  await page.screenshot({ path: MEDIA + '/comets-vol-off.png' });

  const backend = await page.evaluate(() => document.getElementById('hud-backend')?.textContent);
  summary = { dateShown, backend, fpsOn, errors };
} finally {
  await browser.close();
  server.kill('SIGTERM');
}

console.log(JSON.stringify(summary, null, 2));
if (errors.length > 0) {
  console.log('QA_VOLUMETRIA: FAIL (errores JS)');
  process.exit(1);
}

// análisis de píxeles con pillow (no confiar en modelos de visión)
const res = spawnSync('python3', [ROOT + '/tools/qa/analyze_volumetry.py', MEDIA + '/comets-vol-on.png', MEDIA + '/comets-vol-off.png'], { encoding: 'utf8', timeout: 120000 });
if (res.stdout) console.log(res.stdout.trim());
if (res.stderr) console.error('analyzer stderr: ' + res.stderr.trim());
process.exitCode = res.status ?? 1;
