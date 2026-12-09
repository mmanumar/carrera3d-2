'use strict';
/* Visor 3D de la corredora. Lienzo propio, sin librerías.
   Datos: Carter et al. (2024), Univ. of Bath, doi:10.15125/BATH-01341, CC BY 4.0. */

const IX = {};
RUNNER.names.forEach((n, i) => { IX[n] = i; });
const SEGS = [
  ['pelvis', 'mid', 'C'], ['mid', 'neck', 'C'], ['neck', 'head', 'C'],
  ['hipR', 'hipL', 'C'], ['pelvis', 'hipR', 'C'], ['pelvis', 'hipL', 'C'], ['shR', 'neck', 'C'], ['shL', 'neck', 'C'],
  ['hipR', 'kneeR', 'R'], ['kneeR', 'ankR', 'R'], ['ankR', 'heelR', 'R'], ['ankR', 'toeR', 'R'], ['heelR', 'toeR', 'R'],
  ['hipL', 'kneeL', 'L'], ['kneeL', 'ankL', 'L'], ['ankL', 'heelL', 'L'], ['ankL', 'toeL', 'L'], ['heelL', 'toeL', 'L'],
  ['shR', 'elR', 'R'], ['elR', 'wrR', 'R'], ['wrR', 'haR', 'R'],
  ['shL', 'elL', 'L'], ['elL', 'wrL', 'L'], ['wrL', 'haL', 'L'],
];
const COL = { R: '#22c7e6', L: '#ff8a1f', C: '#e9edf2' };
const SPEEDS = [0.1, 0.25, 0.5, 1];
const VIEWS = { Lateral: [90, 4], Frontal: [0, 4], Trasera: [180, 4], Cenital: [90, 88], '3/4': [38, 14] };

function pose(t, out) {
  const n = RUNNER.f.length; const x = ((t * RUNNER.hz) % n + n) % n; const i = Math.floor(x); const j = (i + 1) % n; const w = x - i;
  const a = RUNNER.f[i]; const b = RUNNER.f[j]; const u = RUNNER.unit;
  for (let k = 0; k < a.length; k++) for (let c = 0; c < 3; c++) out[k][c] = (a[k][c] + (b[k][c] - a[k][c]) * w) * u;
}

const st = { yaw: 38, pitch: 14, speed: 0.25, paused: false, auto: false, t: 0, drag: false, lx: 0, ly: 0, zoom: 1, avatar: 0 };
let currentView = '3/4';
let savedView = null;

const wrap = document.getElementById('rv-wrap');
const canvas = document.getElementById('rv-canvas');
const ctx = canvas.getContext('2d');
const speedLabel = document.getElementById('rv-speed');

function fmtSpeed() {
  return st.paused ? 'pausa' : 'x' + Number(st.speed.toFixed(2)).toLocaleString('es-ES');
}
function updateHUD() {
  speedLabel.textContent = fmtSpeed();
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(currentView === b.dataset.view)));
  document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(Math.abs(st.speed - parseFloat(b.dataset.speed)) < 0.005)));
  document.getElementById('btn-pausa').setAttribute('aria-pressed', String(st.paused));
  document.getElementById('btn-pausa').textContent = st.paused ? 'Seguir' : 'Pausa';
  document.getElementById('btn-auto').setAttribute('aria-pressed', String(st.auto));
  document.getElementById('btn-av1').setAttribute('aria-pressed', String(st.avatar === 1));
  document.getElementById('btn-av2').setAttribute('aria-pressed', String(st.avatar === 2));
  document.getElementById('btn-skeleton').setAttribute('aria-pressed', String(st.avatar === 0));
  wrap.classList.toggle('avatar-on', st.avatar !== 0);
  canvas.setAttribute('aria-label', st.avatar ? 'Avatar decorativo de perfil' : 'Esqueleto 3D de la corredora en movimiento');
}

// Avatares decorativos 2D; 72 fotogramas offline por ciclo. No son datos de captura.
const AV = { 1: { dir: 'avatar1v2', frames: null }, 2: { dir: 'avatar2v2', frames: null } };
const statusLabel = document.getElementById('rv-status');
let avatarJob = null;

function releaseFrame(frame) {
  if (!frame) return;
  if (typeof frame.close === 'function') frame.close();
  else if (frame instanceof HTMLCanvasElement) { frame.width = 0; frame.height = 0; }
}
function releaseFrames(frames) {
  if (frames) frames.forEach(releaseFrame);
}
function stopAvatarLoad() {
  if (avatarJob) {
    const job = avatarJob;
    avatarJob = null;
    job.controller.abort();
    releaseFrames(job.frames);
    job.frames = [];
  }
  for (const A of Object.values(AV)) {
    releaseFrames(A.frames);
    A.frames = null;
  }
}
function checkJob(job) {
  if (avatarJob !== job || job.controller.signal.aborted) throw new DOMException('Cancelado', 'AbortError');
}
function validateManifest(m) {
  if (!m || m.frames !== 72 || m.ext !== 'webp' || m.w !== 760 || m.h !== 780 ||
      ![m.cycle, m.cx, m.g, m.stand].every(Number.isFinite) ||
      m.cycle <= 0 || m.cx <= 0 || m.cx >= 1 || m.g <= 0 || m.g > 1 ||
      m.stand <= 0 || m.stand > m.h) throw new Error('Manifiesto de avatar inválido');
}
// Red móvil: cada petición con tiempo de espera y reintentos.
// Sin esto, una petición colgada dejaba la carga del avatar parada para siempre.
async function fetchWithTimeout(url, signal, ms) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  if (signal.aborted) controller.abort(signal.reason);
  else signal.addEventListener('abort', onAbort);
  const timer = setTimeout(() => controller.abort(new Error('Tiempo de espera agotado (20 s): ' + url)), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
async function getResponse(url, signal) {
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetchWithTimeout(url, signal, 20000);
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + url);
      return response;
    } catch (error) {
      if (signal.aborted || attempt >= maxAttempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
  }
}
async function getBlob(url, signal) {
  return (await getResponse(url, signal)).blob();
}
async function decodeFrame(blob, m) {
  // Reducir solo la copia en memoria en móviles, nunca los WebP originales.
  // Reducir solo la copia en memoria en móviles, nunca los WebP originales.
  // En móviles de 4 GB o menos, mitad de resolución (~43 MB por avatar en vez de ~96 MB).
  const mobile = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
  const factor = navigator.deviceMemory && navigator.deviceMemory <= 4 ? 0.5 : mobile ? 0.75 : 1;
  const w = Math.round(m.w * factor), h = Math.round(m.h * factor);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    } catch (error) { /* Safari/otros: alternativa con canvas */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('WebP no decodificable'));
      image.src = url;
    });
    const buffer = document.createElement('canvas');
    buffer.width = w; buffer.height = h;
    buffer.getContext('2d').drawImage(image, 0, 0, w, h);
    image.removeAttribute('src');
    return buffer;
  } finally { URL.revokeObjectURL(url); }
}
async function loadAvatar(n, job) {
  const A = AV[n], signal = job.controller.signal;
  const r = await getResponse(A.dir + '/frames.json', signal);
  const m = await r.json();
  checkJob(job); validateManifest(m);
  let next = 0, loaded = 0;
  job.frames = new Array(m.frames);
  async function worker() {
    while (true) {
      checkJob(job);
      const i = next++;
      if (i >= m.frames) return;
      const url = A.dir + '/f' + String(i + 1).padStart(2, '0') + '.webp';
      const blob = await getBlob(url, signal);
      checkJob(job);
      const frame = await decodeFrame(blob, m);
      if (avatarJob !== job || signal.aborted) {
        releaseFrame(frame);
        throw new DOMException('Cancelado', 'AbortError');
      }
      job.frames[i] = frame;
      loaded++;
      // Actualizaciones limitadas del DOM/lector de pantalla.
      if (loaded % 6 === 0 && loaded < m.frames) statusLabel.textContent = 'Cargando Avatar ' + n + ': ' + loaded + '/' + m.frames;
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  checkJob(job);
  Object.assign(A, m, { n: m.frames, frames: job.frames });
  job.frames = [];
  avatarJob = null;
  statusLabel.textContent = '';
}
function setAvatar(n) {
  if (n === st.avatar) n = 0;
  stopAvatarLoad();
  statusLabel.textContent = '';
  resetPointers();
  if (!n) {
    st.avatar = 0;
    if (savedView) {
      st.yaw = savedView.yaw; st.pitch = savedView.pitch; st.auto = savedView.auto;
      currentView = savedView.view; savedView = null;
    }
    updateHUD(); resize(); return;
  }
  if (!savedView) savedView = { yaw: st.yaw, pitch: st.pitch, auto: st.auto, view: currentView };
  st.avatar = n;
  st.yaw = VIEWS.Lateral[0]; st.pitch = VIEWS.Lateral[1]; st.auto = false; currentView = 'Lateral';
  updateHUD(); resize();
  statusLabel.textContent = 'Cargando Avatar ' + n + '…';
  const job = { controller: new AbortController(), frames: [] };
  avatarJob = job;
  loadAvatar(n, job).catch((error) => {
    if (avatarJob !== job) return;
    console.warn('Avatar ' + n, error);
    setAvatar(0);
    statusLabel.textContent = 'No se pudo cargar Avatar ' + n + ' (red o memoria). Pulsa su botón para reintentar.';
  });
}

const cur = RUNNER.f[0].map(() => [0, 0, 0]);
let W = 0, H = 0, last = performance.now();
let bgGrad = null;
let drawCost = 8; let frameNo = 0;

function resize() {
  const r = wrap.getBoundingClientRect(); const dpr = Math.min(window.devicePixelRatio || 1, st.avatar ? 1.5 : 2);
  W = r.width; H = Math.max(320, Math.min(560, Math.round(r.width * 1.05)));
  const bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  canvas.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bgGrad = null;
}
window.addEventListener('resize', resize);
resize();

function draw(now) {
  const s = st; const dt = Math.max(0, Math.min(s.avatar ? 0.25 : 0.05, (now - last) / 1000)); last = now;
  if (!s.paused && !document.hidden) s.t += dt * s.speed;
  if (s.auto && !s.drag && !s.avatar) s.yaw += dt * 25;
  pose(s.t, cur);
  frameNo++;
  // En modo avatar, si el dibujado va lento (móvil modesto), saltar fotogramas
  // para que los gestos sigan respondiendo.
  if (s.avatar && drawCost > 26 && frameNo % 2 === 0) { requestAnimationFrame(draw); return; }
  const t0 = performance.now();
  const yr = s.yaw * Math.PI / 180, pr = s.pitch * Math.PI / 180;
  const cy = Math.cos(yr), sy = Math.sin(yr), cp = Math.cos(pr), sp = Math.sin(pr);
  const D = 5200; const sc = Math.min(W / 2300, H / 2150) * s.zoom;
  // world: x forward, y left, z up. yaw 0 = seen from the front; pitch = camera elevation
  const proj = (x, y, z) => {
    const a = z - 900;
    const right = -x * sy + y * cy;
    const away = -(x * cy + y * sy);
    const vert = a * cp + away * sp;
    const dz = away * cp - a * sp;
    const f = D / (D + dz);
    return [W / 2 + right * sc * f, H * 0.52 - vert * sc * f, dz, f];
  };
  ctx.clearRect(0, 0, W, H);
  if (!bgGrad) { bgGrad = ctx.createLinearGradient(0, 0, 0, H); bgGrad.addColorStop(0, '#171b22'); bgGrad.addColorStop(1, '#0d1015'); }
  ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, W, H);
  // floor grid
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  for (let gx = -1200; gx <= 1200; gx += 300) { const a = proj(gx, -700, 0), b = proj(gx, 700, 0); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  for (let gy = -600; gy <= 600; gy += 300) { const a = proj(-1200, gy, 0), b = proj(1200, gy, 0); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  // direction arrow on floor
  { const a = proj(-600, 0, 0), b = proj(1000, 0, 0), c = proj(850, 90, 0), d = proj(850, -90, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.moveTo(c[0], c[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '11px system-ui, sans-serif'; ctx.fillText('dirección de carrera', Math.min(Math.max(b[0] - 40, 6), W - 120), Math.min(Math.max(b[1] + 16, 14), H - 8)); }
  // shadow
  ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
  for (const [p, q] of SEGS) { const A = cur[IX[p]], B = cur[IX[q]]; const a = proj(A[0], A[1], 0), b = proj(B[0], B[1], 0); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  if (s.avatar && AV[s.avatar].frames) {
    // avatar: fotograma del bucle de carrera, anclado al suelo bajo la pelvis.
    const A1 = AV[s.avatar];
    const fr = A1.frames[Math.floor((s.t / A1.cycle) * A1.n) % A1.n];
    const px = cur[IX.pelvis][0], py = cur[IX.pelvis][1];
    const p0 = proj(px, py, 0);      // suelo
    const p1 = proj(px, py, 1700);   // coronilla de pie
    // Los fotogramas ya llevan el rebote y el apoyo del pie respecto al suelo (g = fila del suelo).
    const k = Math.abs(p1[1] - p0[1]) / A1.stand;
    const dw = A1.w * k, dh = A1.h * k;
    ctx.drawImage(fr, p0[0] - A1.cx * dw, p0[1] - A1.g * dh, dw, dh);
  } else {
    // Esqueleto también como vista provisional durante la carga del avatar.
    // segments sorted by depth (far first)
    const items = SEGS.map(([p, q, side]) => { const A = cur[IX[p]], B = cur[IX[q]]; const a = proj(A[0], A[1], A[2]), b = proj(B[0], B[1], B[2]); return { a, b, side, z: (a[2] + b[2]) / 2 }; });
    items.sort((m, n) => n.z - m.z);
    for (const it of items) {
      ctx.strokeStyle = COL[it.side]; ctx.lineWidth = 5.5 * (it.a[3] + it.b[3]) / 2 * Math.min(1.2, W / 420);
      ctx.beginPath(); ctx.moveTo(it.a[0], it.a[1]); ctx.lineTo(it.b[0], it.b[1]); ctx.stroke();
    }
    // joints
    const jn = ['hipR', 'hipL', 'kneeR', 'kneeL', 'ankR', 'ankL', 'shR', 'shL', 'elR', 'elL', 'wrR', 'wrL'];
    const js = jn.map((n) => { const A = cur[IX[n]]; const p = proj(A[0], A[1], A[2]); return { p, c: n.endsWith('R') ? COL.R : COL.L }; }).sort((m, n) => n.p[2] - m.p[2]);
    for (const j of js) { ctx.fillStyle = j.c; ctx.strokeStyle = '#0d1015'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(j.p[0], j.p[1], 4.2 * j.p[3], 0, 7); ctx.fill(); ctx.stroke(); }
    // head
    { const A = cur[IX.head]; const p = proj(A[0], A[1], A[2]); ctx.strokeStyle = COL.C; ctx.lineWidth = 3.5; ctx.fillStyle = 'rgba(233,237,242,0.10)'; ctx.beginPath(); ctx.arc(p[0], p[1], 95 * sc * p[3], 0, 7); ctx.fill(); ctx.stroke(); }
  }
  drawCost = drawCost * 0.85 + (performance.now() - t0) * 0.15;
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// Gestos: rotación solo en esqueleto, zoom en todos los modos.
const ptrs = new Map();
let pinch = 0;
function setZoom(value) { st.zoom = Math.max(0.5, Math.min(4, value)); }
function resetPointers() {
  const ids = [...ptrs.keys()];
  ptrs.clear(); pinch = 0; st.drag = false;
  for (const id of ids) {
    try { if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id); } catch (_) { /* ya liberado */ }
  }
}
const dist = () => { const v = Array.from(ptrs.values()); return Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y); };
function rebasePointers() {
  pinch = ptrs.size === 2 ? dist() : 0;
  st.drag = ptrs.size === 1 && !st.avatar;
  if (st.drag) { const p = ptrs.values().next().value; st.lx = p.x; st.ly = p.y; }
}
canvas.addEventListener('pointerdown', (e) => {
  if (ptrs.size >= 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* captura no disponible */ }
  rebasePointers();
});
canvas.addEventListener('pointermove', (e) => {
  const s = st; if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { const d = dist(); if (pinch > 0 && d > 0) setZoom(s.zoom * d / pinch); pinch = d; return; }
  if (!s.drag || s.avatar) return;
  const dx = e.clientX - s.lx, dy = e.clientY - s.ly;
  if (!dx && !dy) return;
  if (currentView) { currentView = ''; updateHUD(); }
  s.yaw += dx * 0.5; s.pitch = Math.max(-5, Math.min(89, s.pitch + dy * 0.4)); s.lx = e.clientX; s.ly = e.clientY;
});
const pointerUp = (e) => {
  if (!ptrs.delete(e.pointerId)) return;
  rebasePointers();
};
canvas.addEventListener('pointerup', pointerUp);
canvas.addEventListener('pointercancel', pointerUp);
canvas.addEventListener('lostpointercapture', pointerUp);
window.addEventListener('blur', resetPointers);
document.addEventListener('visibilitychange', () => { last = performance.now(); resetPointers(); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1);
  setZoom(st.zoom * Math.exp(-dy * 0.002));
}, { passive: false });

// Buttons
document.getElementById('btn-minus').addEventListener('click', () => { st.speed = Math.max(0.03, st.speed / 1.25); updateHUD(); });
document.getElementById('btn-plus').addEventListener('click', () => { st.speed = Math.min(3, st.speed * 1.25); updateHUD(); });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
  if (st.avatar) return; // en modo avatar la vista es fija (Lateral)
  const v = VIEWS[b.dataset.view]; st.yaw = v[0]; st.pitch = v[1]; currentView = b.dataset.view; st.auto = false; updateHUD();
}));
document.getElementById('btn-pausa').addEventListener('click', () => { st.paused = !st.paused; updateHUD(); });
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { st.speed = parseFloat(b.dataset.speed); updateHUD(); }));
document.getElementById('btn-auto').addEventListener('click', () => { if (st.avatar) return; st.auto = !st.auto; updateHUD(); });
document.getElementById('btn-av1').addEventListener('click', () => setAvatar(1));
document.getElementById('btn-av2').addEventListener('click', () => setAvatar(2));
document.getElementById('btn-skeleton').addEventListener('click', () => setAvatar(0));
document.getElementById('btn-zoom-out').addEventListener('click', () => setZoom(st.zoom / 1.25));
document.getElementById('btn-zoom-in').addEventListener('click', () => setZoom(st.zoom * 1.25));
document.getElementById('btn-zoom-reset').addEventListener('click', () => setZoom(1));
updateHUD();
