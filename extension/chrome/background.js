const CATEGORIES = {
  Instaladores: ['.exe', '.msi', '.bat', '.cmd', '.ps1', '.msix', '.appx'],
  Documentos: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt', '.md', '.epub', '.odt', '.ods', '.rtf'],
  Compactados: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso'],
  Imagens: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.psd', '.avif', '.heic'],
  Videos: ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v', '.flv'],
  Audios: ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus', '.wma'],
  Web_Codigo: ['.html', '.htm', '.json', '.xml', '.js', '.css', '.ts', '.tsx', '.jsx', '.py', '.rs', '.cs', '.sql', '.yaml', '.yml']
};

const KNOWN_FOLDERS = new Set([...Object.keys(CATEGORIES), 'Outros']);

function getCategory(filename) {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return 'Outros';
  const ext = filename.slice(dot).toLowerCase();
  for (const [category, exts] of Object.entries(CATEGORIES)) {
    if (exts.includes(ext)) return category;
  }
  return 'Outros';
}

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const normalized = (item.filename || '').replace(/\\/g, '/');
  const firstSegment = normalized.split('/')[0];

  if (normalized.includes('/') && KNOWN_FOLDERS.has(firstSegment)) {
    suggest({ filename: normalized, conflictAction: 'uniquify' });
    return;
  }

  const baseName = normalized.split('/').pop() || 'download';
  const category = getCategory(baseName);
  suggest({
    filename: `${category}/${baseName}`,
    conflictAction: 'uniquify'
  });
});

// ---- Animacao do icone da extensao (inicio, progresso e conclusao) ----
let animTimer = null;
let completeUntil = 0;
let installAnimUntil = 0;
let tick = 0;

function drawFrame({ mode, progress = 0, step = 0 }) {
  const size = 32;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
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

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(5, 26);
  ctx.lineTo(27, 26);
  ctx.stroke();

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
  chrome.action.setIcon({
    path: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png'
    }
  });
  chrome.action.setBadgeText({ text: '' });
}

function searchActiveDownloads() {
  return new Promise(resolve => {
    chrome.downloads.search({ state: 'in_progress' }, items => resolve(items || []));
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
    chrome.action.setIcon({ imageData: { 32: drawFrame({ mode: 'downloading', progress, step: allPaused ? 0 : tick }) } });
    chrome.action.setBadgeBackgroundColor({ color: allPaused ? '#52525b' : '#0284c7' });
    chrome.action.setBadgeText({ text: pctText });
    if (allPaused) {
      clearInterval(animTimer);
      animTimer = null;
    }
    return;
  }

  if (now < completeUntil) {
    chrome.action.setIcon({ imageData: { 32: drawFrame({ mode: 'complete', step: tick }) } });
    chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
    chrome.action.setBadgeText({ text: 'OK' });
    return;
  }

  if (now < installAnimUntil) {
    chrome.action.setIcon({ imageData: { 32: drawFrame({ mode: 'install', step: tick }) } });
    chrome.action.setBadgeBackgroundColor({ color: '#0284c7' });
    chrome.action.setBadgeText({ text: 'ON' });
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

chrome.runtime.onInstalled.addListener(() => {
  installAnimUntil = Date.now() + 2200;
  ensureAnimating();
});

chrome.downloads.onCreated.addListener(() => {
  ensureAnimating();
});

chrome.downloads.onChanged.addListener(delta => {
  if (delta.state && delta.state.current === 'complete') {
    completeUntil = Date.now() + 2600;
    ensureAnimating();
  } else if ((delta.state && delta.state.current === 'in_progress') || delta.paused || (delta.state && delta.state.current === 'interrupted')) {
    ensureAnimating();
  }
});
