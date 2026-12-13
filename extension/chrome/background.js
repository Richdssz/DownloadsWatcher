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

  // Se o download já está sendo salvo dentro de uma das pastas de categoria, mantém como está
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
