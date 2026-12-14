const api = typeof browser !== 'undefined' ? browser : chrome;
const actionApi = api.browserAction || api.action;

let animTimer = null;
let completeUntil = 0;
let installAnimUntil = 0;
let tick = 0;

function createCtx(size) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(size, size);
    return { canvas: c, ctx: c.getContext('2d') };
  }
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return { canvas: c, ctx: c.getContext('2d') };
}

function drawFrame({ mode, progress = 0, step = 0 }) {
  const size = 32;
  const { ctx } = createCtx(size);
  ctx.clearRect(0, 0, size, size);

  const pulse = (Math.sin(step * 0.45) + 1) / 2;

  if (mode === 'install') {
    const glow = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
    glow.addColorStop(0, `rgba(56, 189, 248, ${0.35 + pulse * 0.35})`);
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(16, 16, 15, 0, Math.PI * 2);
    ctx.fill();

    const offset = Math.sin(step * 0.5) * 2.2;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(16, 6 + offset);
    ctx.lineTo(16, 20 + offset);
    ctx.moveTo(9, 14 + offset);
    ctx.lineTo(16, 20 + offset);
    ctx.lineTo(23, 14 + offset);
    ctx.moveTo(7, 26);
    ctx.lineTo(25, 26);
    ctx.stroke();
    return ctx.getImageData(0, 0, size, size);
  }

  if (mode === 'complete') {
    ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(8.5, 16.5);
    ctx.lineTo(13.8, 22);
    ctx.lineTo(23.5, 10.5);
    ctx.stroke();
    return ctx.getImageData(0, 0, size, size);
  }

  // mode === 'downloading'
  const offset = Math.sin(step * 0.55) * 2.4;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(16, 5 + offset);
  ctx.lineTo(16, 18 + offset);
  ctx.moveTo(10, 12.5 + offset);
  ctx.lineTo(16, 18 + offset);
  ctx.lineTo(22, 12.5 + offset);
  ctx.stroke();

  // Tray track
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(5, 26);
  ctx.lineTo(27, 26);
  ctx.stroke();

  // Progress fill on tray
  const clamped = Math.max(0.08, Math.min(1, progress));
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(5, 26);
  ctx.lineTo(5 + 22 * clamped, 26);
  ctx.stroke();

  return ctx.getImageData(0, 0, size, size);
}

function resetIcon() {
  actionApi.setIcon({
    path: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png'
    }
  });
  actionApi.setBadgeText({ text: '' });
}

function searchActiveDownloads() {
  return new Promise(resolve => {
    api.downloads.search({ state: 'in_progress' }, items => resolve(items || []));
  });
}

async function stepAnimation() {
  tick++;
  const now = Date.now();
  const active = await searchActiveDownloads();

  if (active.length > 0) {
    let total = 0;
    let received = 0;
    let allPaused = true;
    for (const item of active) {
      if (!item.paused) allPaused = false;
      if (item.totalBytes > 0) {
        total += item.totalBytes;
        received += Math.max(0, item.bytesReceived || 0);
      }
    }
    const progress = total > 0 ? received / total : ((tick % 10) / 10);
    const pctText = allPaused ? 'II' : (total > 0 ? `${Math.round(progress * 100)}%` : '...');
    actionApi.setIcon({ imageData: { 32: drawFrame({ mode: 'downloading', progress, step: allPaused ? 0 : tick }) } });
    actionApi.setBadgeBackgroundColor({ color: allPaused ? '#52525b' : '#0284c7' });
    actionApi.setBadgeText({ text: pctText });
    if (allPaused) {
      clearInterval(animTimer);
      animTimer = null;
    }
    return;
  }

  if (now < completeUntil) {
    actionApi.setIcon({ imageData: { 32: drawFrame({ mode: 'complete', step: tick }) } });
    actionApi.setBadgeBackgroundColor({ color: '#16a34a' });
    actionApi.setBadgeText({ text: 'OK' });
    return;
  }

  if (now < installAnimUntil) {
    actionApi.setIcon({ imageData: { 32: drawFrame({ mode: 'install', step: tick }) } });
    actionApi.setBadgeBackgroundColor({ color: '#0284c7' });
    actionApi.setBadgeText({ text: 'ON' });
    return;
  }

  clearInterval(animTimer);
  animTimer = null;
  resetIcon();
}

function ensureAnimating() {
  if (!animTimer) {
    animTimer = setInterval(stepAnimation, 220);
    stepAnimation();
  }
}

api.runtime.onInstalled.addListener(() => {
  installAnimUntil = Date.now() + 2200;
  ensureAnimating();
});

api.downloads.onCreated.addListener(() => {
  ensureAnimating();
});

api.downloads.onChanged.addListener(delta => {
  if (delta.state && delta.state.current === 'complete') {
    completeUntil = Date.now() + 2600;
    ensureAnimating();
  } else if ((delta.state && delta.state.current === 'in_progress') || delta.paused || (delta.state && delta.state.current === 'interrupted')) {
    ensureAnimating();
  }
});
