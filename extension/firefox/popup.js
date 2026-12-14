const API = 'http://127.0.0.1:17843';
const SVG_NS = 'http://www.w3.org/2000/svg';
const extApi = typeof browser !== 'undefined' ? browser : chrome;

const statusEl = document.querySelector('#status');
const refreshBtn = document.querySelector('#refresh-btn');
const activeSection = document.querySelector('#active-section');
const activeListEl = document.querySelector('#active-items');
const listEl = document.querySelector('#items');
const footerEl = document.querySelector('#footer');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico']);
const CATEGORIES = {
  Instaladores: ['.exe', '.msi', '.bat', '.cmd', '.ps1', '.msix', '.appx'],
  Documentos: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt', '.md', '.epub', '.odt', '.ods', '.rtf'],
  Compactados: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso'],
  Imagens: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.psd', '.avif', '.heic'],
  Videos: ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v', '.flv'],
  Audios: ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus', '.wma'],
  Web_Codigo: ['.html', '.htm', '.json', '.xml', '.js', '.css', '.ts', '.tsx', '.jsx', '.py', '.rs', '.cs', '.sql', '.yaml', '.yml']
};

function extOf(name) {
  const dot = (name || '').lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

function categoryOf(name) {
  const ext = extOf(name);
  for (const [cat, exts] of Object.entries(CATEGORIES)) {
    if (exts.includes(ext)) return cat;
  }
  return 'Outros';
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 10 ? 0 : 1).replace('.', ',')} ${units[i]}`;
}

function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.ceil(seconds);
  if (s < 60) return `${s}s restantes`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s restantes` : `${m}m restantes`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m restantes`;
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'agora';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `há ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'ontem' : `há ${days}d`;
}

function makeSvg(paths, viewBox = '0 0 24 24', className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  if (className) svg.setAttribute('class', className);
  paths.forEach(d => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  });
  return svg;
}

function categoryIcon(category) {
  const map = {
    Instaladores: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 20h14'],
    Documentos: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h6'],
    Compactados: ['M21 8v13H3V8', 'M1 3h22v5H1z', 'M10 12h4'],
    Imagens: ['M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M21 15l-5-5L5 21'],
    Videos: ['M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z', 'M10 9l5 3-5 3z'],
    Audios: ['M9 18V5l12-2v13', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
    Web_Codigo: ['M16 18l6-6-6-6', 'M8 6l-6 6 6 6']
  };
  const paths = map[category] || ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'];
  return makeSvg(paths, '0 0 24 24', 'file-icon');
}

function makeVisualIcon(row) {
  if (row.url && IMAGE_EXTS.has(extOf(row.name))) {
    const img = document.createElement('img');
    img.className = 'file-thumb';
    img.src = row.url;
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(categoryIcon(row.category)), { once: true });
    return img;
  }
  return categoryIcon(row.category);
}

function pauseIcon() {
  return makeSvg(['M9 6v12', 'M15 6v12']);
}

function playIcon() {
  return makeSvg(['M8 5l11 7-11 7z']);
}

function retryIcon() {
  return makeSvg(['M21 12a9 9 0 1 1-2.64-6.36', 'M21 3v6h-6']);
}

function cancelIcon() {
  return makeSvg(['M18 6L6 18', 'M6 6l12 12']);
}

function folderIcon() {
  return makeSvg(['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z']);
}

function copyIcon() {
  return makeSvg(['M9 9h10v10H9z', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1']);
}

function checkIcon() {
  return makeSvg(['M20 6L9 17l-5-5']);
}

function detectBrowser() {
  const ua = navigator.userAgent;
  if (navigator.brave) return 'brave';
  if (/Edg\//.test(ua)) return 'edge';
  if (/OPR\//.test(ua)) return 'opera';
  if (/Vivaldi/.test(ua)) return 'vivaldi';
  if (/Firefox\//.test(ua)) return 'firefox';
  return 'chrome';
}

async function postPath(endpoint, filePath) {
  const res = await fetch(`${API}${endpoint}?b=${detectBrowser()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: filePath
  });
  return res.ok;
}

const activeRowsById = new Map();

function createActiveRow(item) {
  const li = document.createElement('li');
  li.className = 'active-row';

  const top = document.createElement('div');
  top.className = 'active-top';

  const nameEl = document.createElement('span');
  nameEl.className = 'active-name';

  const controls = document.createElement('div');
  controls.className = 'active-controls';

  const badgeEl = document.createElement('span');
  badgeEl.className = 'active-badge';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'action-btn';

  const secondaryBtn = document.createElement('button');
  secondaryBtn.type = 'button';
  secondaryBtn.className = 'action-btn';

  controls.append(badgeEl, primaryBtn, secondaryBtn);
  top.append(nameEl, controls);

  const track = document.createElement('div');
  track.className = 'progress-track';
  const fill = document.createElement('div');
  fill.className = 'progress-fill';
  track.append(fill);

  const meta = document.createElement('div');
  meta.className = 'active-meta';
  const leftMeta = document.createElement('span');
  const rightMeta = document.createElement('span');
  meta.append(leftMeta, rightMeta);

  li.append(top, track, meta);

  const refs = {
    li, nameEl, badgeEl, primaryBtn, secondaryBtn, fill, leftMeta, rightMeta,
    item, modeKey: ''
  };

  primaryBtn.addEventListener('click', () => {
    const cur = refs.item;
    if (cur.state === 'interrupted') {
      if (cur.url && /^https?:/i.test(cur.url)) {
        extApi.downloads.download({ url: cur.url }, () => {
          extApi.downloads.erase({ id: cur.id }, () => refreshActive());
        });
      }
      return;
    }
    const fn = cur.paused ? extApi.downloads.resume : extApi.downloads.pause;
    fn(cur.id, () => refreshActive());
  });

  secondaryBtn.addEventListener('click', () => {
    const cur = refs.item;
    if (cur.state === 'interrupted') {
      extApi.downloads.erase({ id: cur.id }, () => refreshActive());
    } else {
      extApi.downloads.cancel(cur.id, () => refreshActive());
    }
  });

  return refs;
}

function updateActiveRow(refs, item) {
  refs.item = item;
  const name = (item.filename || item.url || 'download').replace(/\\/g, '/').split('/').pop() || 'download';
  const total = item.totalBytes > 0 ? item.totalBytes : 0;
  const recv = Math.max(0, item.bytesReceived || 0);
  const pct = total > 0 ? Math.min(100, Math.round((recv / total) * 100)) : null;
  const interrupted = item.state === 'interrupted';
  const paused = !interrupted && Boolean(item.paused);

  refs.nameEl.textContent = name;
  refs.badgeEl.textContent = categoryOf(name);
  refs.fill.style.width = interrupted ? `${Math.max(4, pct || 100)}%` : (pct !== null ? `${Math.max(4, pct)}%` : '40%');
  refs.fill.classList.toggle('paused', paused);
  refs.fill.classList.toggle('interrupted', interrupted);

  const modeKey = interrupted ? 'interrupted' : (paused ? 'paused' : 'active');
  if (refs.modeKey !== modeKey) {
    refs.modeKey = modeKey;
    refs.primaryBtn.textContent = '';
    refs.secondaryBtn.textContent = '';
    if (interrupted) {
      const canRetry = Boolean(item.url && /^https?:/i.test(item.url));
      refs.primaryBtn.hidden = !canRetry;
      if (canRetry) {
        refs.primaryBtn.append(retryIcon());
        refs.primaryBtn.title = 'Baixar novamente';
      }
      refs.secondaryBtn.append(cancelIcon());
      refs.secondaryBtn.title = 'Remover da lista';
    } else {
      refs.primaryBtn.hidden = paused && item.canResume === false;
      refs.primaryBtn.append(paused ? playIcon() : pauseIcon());
      refs.primaryBtn.title = paused ? 'Retomar download' : 'Pausar download';
      refs.secondaryBtn.append(cancelIcon());
      refs.secondaryBtn.title = 'Cancelar download';
    }
  }

  if (interrupted) {
    refs.leftMeta.textContent = total > 0 ? `${formatSize(recv)} / ${formatSize(total)}` : formatSize(recv);
    refs.rightMeta.textContent = item.error === 'USER_CANCELED' ? 'Cancelado' : 'Interrompido';
    return;
  }

  const elapsedSec = item.startTime ? Math.max(0.5, (Date.now() - new Date(item.startTime).getTime()) / 1000) : 0;
  const speedBps = !paused && elapsedSec > 0 && recv > 0 ? recv / elapsedSec : 0;

  let etaText = paused ? 'Pausado' : 'Calculando tempo…';
  if (!paused) {
    if (item.estimatedEndTime) {
      const secLeft = (new Date(item.estimatedEndTime).getTime() - Date.now()) / 1000;
      if (secLeft >= 0) etaText = formatEta(secLeft);
    } else if (total > 0 && speedBps > 0) {
      etaText = formatEta((total - recv) / speedBps);
    }
  }

  const speedText = speedBps > 0 ? ` · ${formatSize(speedBps)}/s` : '';
  refs.leftMeta.textContent = total > 0
    ? `${pct}% · ${formatSize(recv)} / ${formatSize(total)}${speedText}`
    : `${formatSize(recv)} baixados${speedText}`;
  refs.rightMeta.textContent = etaText;
}

function renderActiveDownloads(items) {
  const list = items || [];
  if (!list.length) {
    activeSection.hidden = true;
    activeRowsById.clear();
    activeListEl.textContent = '';
    return 0;
  }

  activeSection.hidden = false;
  const currentIds = new Set(list.map(i => i.id));
  for (const [id, refs] of activeRowsById.entries()) {
    if (!currentIds.has(id)) {
      refs.li.remove();
      activeRowsById.delete(id);
    }
  }

  list.forEach(item => {
    let refs = activeRowsById.get(item.id);
    if (!refs) {
      refs = createActiveRow(item);
      activeRowsById.set(item.id, refs);
      activeListEl.append(refs.li);
    }
    updateActiveRow(refs, item);
  });

  return list.length;
}

let lastRecentSignature = '';

function render(rows) {
  const sig = rows.map(r => `${r.path}|${r.size}|${r.time}`).join('\n');
  if (sig === lastRecentSignature) return;
  lastRecentSignature = sig;

  listEl.textContent = '';
  if (!rows.length) {
    statusEl.textContent = '0 arquivos';
    footerEl.textContent = 'Nenhum arquivo nas subpastas de Downloads';
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Nenhum download organizado recente.';
    listEl.append(empty);
    return;
  }

  statusEl.textContent = `${rows.length} recentes`;
  footerEl.textContent = 'Clique no arquivo para abrir · Pasta à direita para localizar';

  rows.forEach(row => {
    const li = document.createElement('li');
    li.className = 'download-row';
    if (row.url) {
      li.draggable = true;
      li.addEventListener('dragstart', ev => {
        ev.dataTransfer.effectAllowed = 'copyLink';
        ev.dataTransfer.setData('text/uri-list', row.url);
        ev.dataTransfer.setData('text/plain', row.url);
      });
    }

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'download-main';
    mainBtn.title = row.path;

    const info = document.createElement('span');
    info.className = 'file-info';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'file-name';
    nameSpan.textContent = row.name;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'file-meta';
    const parts = [];
    const sizeText = formatSize(row.size);
    if (sizeText) parts.push(sizeText);
    parts.push(row.category || 'Downloads');
    const rel = formatRelativeTime(row.time);
    if (rel) parts.push(rel);
    metaSpan.textContent = `Concluído — ${parts.join(' · ')}`;

    info.append(nameSpan, metaSpan);
    mainBtn.append(makeVisualIcon(row), info);
    mainBtn.addEventListener('click', async () => {
      const ok = await postPath('/open', row.path).catch(() => false);
      if (ok) window.close();
      else statusEl.textContent = 'Erro ao abrir';
    });

    const sep = document.createElement('span');
    sep.className = 'row-sep';

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'action-btn copy-btn';
    copyBtn.title = 'Copiar caminho';
    copyBtn.append(copyIcon());
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(row.path);
      copyBtn.textContent = '';
      copyBtn.classList.add('copied');
      copyBtn.append(checkIcon());
      setTimeout(() => {
        copyBtn.textContent = '';
        copyBtn.classList.remove('copied');
        copyBtn.append(copyIcon());
      }, 1200);
    });

    const folderBtn = document.createElement('button');
    folderBtn.type = 'button';
    folderBtn.className = 'action-btn';
    folderBtn.title = 'Mostrar na pasta';
    folderBtn.append(folderIcon());
    folderBtn.addEventListener('click', async () => {
      const ok = await postPath('/reveal', row.path).catch(() => false);
      if (ok) window.close();
      else statusEl.textContent = 'Erro ao abrir pasta';
    });

    actions.append(copyBtn, folderBtn);
    li.append(mainBtn, sep, actions);
    listEl.append(li);
  });
}

let lastInProgressCount = 0;

function searchDownloads(query) {
  return new Promise(resolve => extApi.downloads.search(query, items => resolve(items || [])));
}

async function refreshActive() {
  if (!extApi.downloads) return;
  const [inProgress, interrupted] = await Promise.all([
    searchDownloads({ state: 'in_progress' }),
    searchDownloads({ state: 'interrupted', limit: 3, orderBy: ['-startTime'] })
  ]);
  const cutoff = Date.now() - 15 * 60 * 1000;
  const recentInterrupted = interrupted.filter(i => i.startTime && new Date(i.startTime).getTime() >= cutoff);
  renderActiveDownloads([...inProgress, ...recentInterrupted]);

  if (lastInProgressCount > 0 && inProgress.length === 0) {
    setTimeout(loadRecent, 700);
    setTimeout(loadRecent, 1600);
  }
  lastInProgressCount = inProgress.length;
}

async function loadRecent(force = false) {
  if (force) lastRecentSignature = '';
  try {
    const res = await fetch(`${API}/recent`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rows = await res.json();
    render(rows);
  } catch {
    lastRecentSignature = '';
    statusEl.textContent = 'Offline';
    footerEl.textContent = 'Inicie o DownloadsWatcher.exe';
    listEl.textContent = '';
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'DownloadsWatcher.exe não está rodando.';
    listEl.append(empty);
  }
}

refreshBtn.addEventListener('click', () => {
  refreshBtn.classList.remove('spinning');
  void refreshBtn.offsetWidth;
  refreshBtn.classList.add('spinning');
  refreshActive();
  loadRecent(true);
});

refreshActive();
loadRecent();
setInterval(refreshActive, 500);
setInterval(() => loadRecent(false), 1200);
