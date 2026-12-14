const API = 'http://127.0.0.1:17843';
const SVG_NS = 'http://www.w3.org/2000/svg';
const statusEl = document.querySelector('#status');
const listEl = document.querySelector('#items');
const footerEl = document.querySelector('#footer');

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
    Instaladores: [
      'M12 3v12',
      'M7 10l5 5 5-5',
      'M5 20h14'
    ],
    Documentos: [
      'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
      'M14 2v6h6',
      'M8 13h8',
      'M8 17h6'
    ],
    Compactados: [
      'M21 8v13H3V8',
      'M1 3h22v5H1z',
      'M10 12h4'
    ],
    Imagens: [
      'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
      'M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
      'M21 15l-5-5L5 21'
    ],
    Videos: [
      'M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
      'M10 9l5 3-5 3z'
    ],
    Audios: [
      'M9 18V5l12-2v13',
      'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
      'M18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'
    ],
    Web_Codigo: [
      'M16 18l6-6-6-6',
      'M8 6l-6 6 6 6'
    ]
  };
  const paths = map[category] || [
    'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
    'M14 2v6h6'
  ];
  return makeSvg(paths, '0 0 24 24', 'file-icon');
}

function folderIcon() {
  return makeSvg([
    'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
  ]);
}

function copyIcon() {
  return makeSvg([
    'M9 9h10v10H9z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'
  ]);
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

function render(rows) {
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
  footerEl.textContent = 'Clique no arquivo para abrir Â· Pasta Ã  direita para localizar';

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
    const sizeText = formatSize(row.size);
    const folderName = row.category || 'Downloads';
    metaSpan.textContent = sizeText
      ? `ConcluÃ­do â€” ${sizeText} Â· ${folderName}`
      : `ConcluÃ­do Â· ${folderName}`;

    info.append(nameSpan, metaSpan);
    mainBtn.append(categoryIcon(row.category), info);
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

async function load() {
  try {
    const res = await fetch(`${API}/recent`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rows = await res.json();
    render(rows);
  } catch {
    statusEl.textContent = 'Offline';
    footerEl.textContent = 'Inicie o DownloadsWatcher.exe';
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'DownloadsWatcher.exe nÃ£o estÃ¡ rodando.';
    listEl.append(empty);
  }
}

load();
