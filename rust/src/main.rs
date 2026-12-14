#![windows_subsystem = "windows"]

use std::collections::{HashMap, HashSet};
use std::env;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tiny_http::{Header, Method, Request, Response, Server};

const CATEGORIES: &[(&str, &[&str])] = &[
    ("Instaladores", &[".exe", ".msi", ".bat", ".cmd", ".ps1", ".msix", ".appx"]),
    ("Documentos", &[".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".txt", ".md", ".epub", ".odt", ".ods", ".rtf"]),
    ("Compactados", &[".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso"]),
    ("Imagens", &[".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico", ".psd", ".avif", ".heic"]),
    ("Videos", &[".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".m4v", ".flv"]),
    ("Audios", &[".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".opus", ".wma"]),
    ("Web_Codigo", &[".html", ".htm", ".json", ".xml", ".js", ".css", ".ts", ".tsx", ".jsx", ".py", ".rs", ".cs", ".sql", ".yaml", ".yml"]),
];
const ALL_FOLDERS: &[&str] = &["Instaladores", "Documentos", "Compactados", "Imagens", "Videos", "Audios", "Web_Codigo", "Outros"];
const IGNORED_EXTS: &[&str] = &[".crdownload", ".tmp", ".temp", ".part", ".partial", ".downloading", ".opdownload", ".filepart", ".!ut", ".aria2", ".fdmdownload", ".idm", ".bc!"];
const COMPANION_SUFFIXES: &[&str] = &[".part", ".crdownload", ".tmp", ".temp", ".partial", ".downloading", ".opdownload", ".filepart", ".!ut", ".aria2", ".fdmdownload"];
const IGNORED_NAMES: &[&str] = &["_historico_organizacao.log", "desktop.ini", "thumbs.db", ".ds_store"];
const VIEWABLE: &[&str] = &[
    ".pdf", ".html", ".htm", ".xhtml", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico", ".mp4", ".webm", ".ogg", ".ogv",
    ".mp3", ".wav", ".flac", ".m4a", ".opus", ".txt", ".json", ".xml", ".csv", ".js", ".css", ".md", ".log",
];
const BROWSERS: &[(&str, &[&str])] = &[
    ("firefox", &["Mozilla Firefox\\firefox.exe"]),
    ("zen", &["Zen Browser\\zen.exe"]),
    ("librewolf", &["LibreWolf\\librewolf.exe"]),
    ("waterfox", &["Waterfox\\waterfox.exe"]),
    ("chrome", &["Google\\Chrome\\Application\\chrome.exe"]),
    ("edge", &["Microsoft\\Edge\\Application\\msedge.exe"]),
    ("brave", &["BraveSoftware\\Brave-Browser\\Application\\brave.exe"]),
    ("opera", &["Programs\\Opera\\opera.exe", "Opera\\opera.exe", "Programs\\Opera GX\\opera.exe"]),
    ("vivaldi", &["Vivaldi\\Application\\vivaldi.exe"]),
];
const GECKO: &[&str] = &["firefox", "zen", "librewolf", "waterfox"];
const CHROMIUM: &[&str] = &["chrome", "edge", "brave", "opera", "vivaldi"];
const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
const FILE_ATTRIBUTE_SYSTEM: u32 = 0x4;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Cfg {
    dir: PathBuf,
    port: u16,
    token: String,
}

struct Tracked {
    len: u64,
    mtime: SystemTime,
    first_seen: Instant,
    stable: u32,
}

fn ext_of(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 => name[i..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

fn category(ext: &str) -> &'static str {
    CATEGORIES.iter().find(|(_, e)| e.contains(&ext)).map(|(c, _)| *c).unwrap_or("Outros")
}

fn mime_for(ext: &str) -> Option<&'static str> {
    Some(match ext {
        ".pdf" => "application/pdf",
        ".png" => "image/png",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".avif" => "image/avif",
        ".svg" => "image/svg+xml",
        ".bmp" => "image/bmp",
        ".ico" => "image/x-icon",
        ".mp4" | ".m4v" => "video/mp4",
        ".webm" => "video/webm",
        ".ogv" => "video/ogg",
        ".mp3" => "audio/mpeg",
        ".wav" => "audio/wav",
        ".flac" => "audio/flac",
        ".ogg" | ".opus" => "audio/ogg",
        ".m4a" => "audio/mp4",
        ".html" | ".htm" | ".txt" | ".md" | ".csv" | ".log" | ".xml" | ".js" | ".css" => "text/plain; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        _ => return None,
    })
}

fn log(cfg: &Cfg, msg: &str) {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(cfg.dir.join("_Historico_Organizacao.log")) {
        let _ = writeln!(f, "[{}] {}", secs, msg);
    }
}

fn has_companion(path: &Path) -> bool {
    COMPANION_SUFFIXES.iter().any(|s| {
        let mut p = path.as_os_str().to_owned();
        p.push(s);
        Path::new(&p).exists()
    })
}

fn exclusive(path: &Path) -> bool {
    OpenOptions::new().read(true).write(true).share_mode(0).open(path).is_ok()
}

fn process(cfg: &Cfg, tracked: &mut HashMap<PathBuf, Tracked>) {
    let rd = match fs::read_dir(&cfg.dir) {
        Ok(r) => r,
        Err(_) => return,
    };
    let mut seen: HashSet<PathBuf> = HashSet::new();
    for e in rd.flatten() {
        let md = match e.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if !md.is_file() {
            continue;
        }
        let path = e.path();
        seen.insert(path.clone());
        let name = e.file_name().to_string_lossy().to_string();
        let ext = ext_of(&name);
        let attrs = md.file_attributes();
        let lname = name.to_ascii_lowercase();
        if IGNORED_NAMES.contains(&lname.as_str())
            || name.starts_with("~$")
            || name.starts_with('.')
            || IGNORED_EXTS.contains(&ext.as_str())
            || attrs & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM) != 0
        {
            continue;
        }
        if has_companion(&path) {
            tracked.remove(&path);
            continue;
        }
        let len = md.len();
        let mtime = md.modified().unwrap_or(UNIX_EPOCH);
        let now = Instant::now();
        if !tracked.contains_key(&path) {
            tracked.insert(path.clone(), Tracked { len, mtime, first_seen: now, stable: 0 });
            continue;
        }
        let st = tracked.get_mut(&path).unwrap();
        if st.len != len || st.mtime != mtime {
            *st = Tracked { len, mtime, first_seen: now, stable: 0 };
            continue;
        }
        st.stable += 1;
        if len == 0 {
            if now.duration_since(st.first_seen) < Duration::from_secs(30) {
                continue;
            }
        } else if st.stable < 1 {
            continue;
        }
        if !exclusive(&path) {
            st.stable = 0;
            continue;
        }
        if has_companion(&path) {
            tracked.remove(&path);
            continue;
        }
        let cat = category(&ext);
        let dir = cfg.dir.join(cat);
        let _ = fs::create_dir_all(&dir);
        let mut dest = dir.join(&name);
        if dest.exists() {
            let mut replaced = false;
            if len > 0 {
                if let Ok(m) = fs::metadata(&dest) {
                    if m.len() == 0 && fs::remove_file(&dest).is_ok() {
                        replaced = true;
                    }
                }
            }
            if !replaced && dest.exists() {
                let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
                let stem = name.strip_suffix(ext.as_str()).unwrap_or(&name);
                let orig_ext = &name[name.len() - ext.len()..];
                dest = dir.join(format!("{}_{}{}", stem, secs, orig_ext));
            }
        }
        if fs::rename(&path, &dest).is_ok() {
            tracked.remove(&path);
            log(cfg, &format!("Movido: '{}' -> {}", name, dest.display()));
        }
    }
    tracked.retain(|k, _| seen.contains(k));
}

// ---------- util ----------

fn json_escape(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    for c in s.chars() {
        match c {
            '\\' => o.push_str("\\\\"),
            '"' => o.push_str("\\\""),
            '\n' => o.push_str("\\n"),
            '\r' => o.push_str("\\r"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o
}

fn pct_encode(s: &str, keep: &str) -> String {
    let mut o = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) || keep.as_bytes().contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{:02X}", b));
        }
    }
    o
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
                out.push(b'%');
                i += 1;
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let q = url.split_once('?')?.1;
    for pair in q.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(pct_decode(v));
            }
        }
    }
    None
}

fn iso(t: SystemTime) -> String {
    let d = t.duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = d.as_secs() as i64;
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z", y, m, day, rem / 3600, (rem % 3600) / 60, rem % 60, d.subsec_millis())
}

fn validate(cfg: &Cfg, requested: &str) -> Option<PathBuf> {
    if requested.trim().is_empty() {
        return None;
    }
    let root = fs::canonicalize(&cfg.dir).ok()?;
    let cand = fs::canonicalize(requested.trim()).ok()?;
    let mut r = root.to_string_lossy().to_ascii_lowercase();
    if !r.ends_with('\\') {
        r.push('\\');
    }
    if cand.to_string_lossy().to_ascii_lowercase().starts_with(&r) && cand.is_file() {
        Some(cand)
    } else {
        None
    }
}

fn recent_json(cfg: &Cfg, limit: usize) -> String {
    struct Item {
        name: String,
        cat: &'static str,
        path: String,
        size: u64,
        mtime: SystemTime,
    }
    let mut items: Vec<Item> = Vec::new();
    for cat in ALL_FOLDERS {
        if let Ok(rd) = fs::read_dir(cfg.dir.join(cat)) {
            for e in rd.flatten() {
                if let Ok(m) = e.metadata() {
                    if !m.is_file() {
                        continue;
                    }
                    let name = e.file_name().to_string_lossy().to_string();
                    if IGNORED_NAMES.contains(&name.to_ascii_lowercase().as_str()) {
                        continue;
                    }
                    items.push(Item { name, cat, path: e.path().to_string_lossy().to_string(), size: m.len(), mtime: m.modified().unwrap_or(UNIX_EPOCH) });
                }
            }
        }
    }
    items.sort_by(|a, b| b.mtime.cmp(&a.mtime));
    let mut s = String::from("[");
    for (i, it) in items.iter().take(limit).enumerate() {
        if i > 0 {
            s.push(',');
        }
        let url = if mime_for(&ext_of(&it.name)).is_some() {
            format!("http://127.0.0.1:{}/file?token={}&path={}", cfg.port, cfg.token, pct_encode(&it.path, ""))
        } else {
            String::new()
        };
        s.push_str(&format!(
            "{{\"name\":\"{}\",\"category\":\"{}\",\"path\":\"{}\",\"size\":{},\"url\":\"{}\",\"time\":\"{}\"}}",
            json_escape(&it.name),
            it.cat,
            json_escape(&it.path),
            it.size,
            json_escape(&url),
            iso(it.mtime)
        ));
    }
    s.push(']');
    s
}

fn find_browser(key: &str) -> Option<PathBuf> {
    let rels = BROWSERS.iter().find(|(k, _)| *k == key)?.1;
    let roots: Vec<String> = ["ProgramFiles", "ProgramFiles(x86)", "LocalAppData"].iter().filter_map(|v| env::var(v).ok()).collect();
    for root in &roots {
        for rel in rels {
            let p = Path::new(root).join(rel);
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

fn resolve_browser(hint: Option<&str>, origin: &str) -> Option<PathBuf> {
    let family = if origin.starts_with("moz-extension://") { GECKO } else { CHROMIUM };
    if let Some(h) = hint {
        let h = h.to_ascii_lowercase();
        if family.contains(&h.as_str()) {
            if let Some(p) = find_browser(&h) {
                return Some(p);
            }
        }
    }
    family.iter().find_map(|k| find_browser(k))
}

fn open_smart(path: &Path, hint: Option<&str>, origin: &str) {
    let ext = ext_of(&path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
    if VIEWABLE.contains(&ext.as_str()) {
        if let Some(exe) = resolve_browser(hint, origin) {
            let p = path.to_string_lossy().replace("\\\\?\\", "").replace('\\', "/");
            let uri = format!("file:///{}", pct_encode(&p, ":/"));
            let _ = Command::new(exe).arg(uri).creation_flags(CREATE_NO_WINDOW).spawn();
            return;
        }
    }
    let _ = Command::new("explorer.exe").arg(path).creation_flags(CREATE_NO_WINDOW).spawn();
}

fn hdr(k: &str, v: &str) -> Header {
    Header::from_bytes(k.as_bytes(), v.as_bytes()).unwrap()
}

fn handle(cfg: Arc<Cfg>, mut req: Request) {
    let url = req.url().to_string();
    let route = url.split('?').next().unwrap_or("/").to_string();
    let origin = req.headers().iter().find(|h| h.field.equiv("Origin")).map(|h| h.value.as_str().to_string()).unwrap_or_default();
    let mut extra: Vec<Header> = vec![hdr("Cache-Control", "no-store")];
    if !origin.is_empty() {
        if !(origin.starts_with("moz-extension://") || origin.starts_with("chrome-extension://")) {
            let _ = req.respond(Response::empty(403));
            return;
        }
        extra.push(hdr("Access-Control-Allow-Origin", &origin));
        extra.push(hdr("Vary", "Origin"));
        extra.push(hdr("Access-Control-Allow-Methods", "GET, POST, OPTIONS"));
        extra.push(hdr("Access-Control-Allow-Headers", "Content-Type"));
    }
    let method = req.method().clone();
    if method == Method::Options {
        let mut r = Response::empty(204);
        for h in extra {
            r.add_header(h);
        }
        let _ = req.respond(r);
        return;
    }
    if route == "/file" && method == Method::Get {
        let tok_ok = query_param(&url, "token").as_deref() == Some(cfg.token.as_str());
        let valid = if tok_ok { validate(&cfg, &query_param(&url, "path").unwrap_or_default()) } else { None };
        let mime = valid.as_ref().and_then(|p| mime_for(&ext_of(&p.to_string_lossy())));
        match (valid, mime) {
            (Some(p), Some(m)) => match fs::File::open(&p) {
                Ok(f) => {
                    let len = f.metadata().map(|m| m.len() as usize).ok();
                    let mut r = Response::new(tiny_http::StatusCode(200), vec![hdr("Content-Type", m), hdr("X-Content-Type-Options", "nosniff")], f, len, None);
                    for h in extra {
                        r.add_header(h);
                    }
                    let _ = req.respond(r);
                }
                Err(_) => {
                    let _ = req.respond(Response::empty(404));
                }
            },
            _ => {
                let _ = req.respond(Response::empty(404));
            }
        }
        return;
    }
    let mut status = 200;
    let body = match (route.as_str(), &method) {
        ("/recent", _) => recent_json(&cfg, 30),
        ("/health", _) => "{\"ok\":true,\"version\":\"3.0-rust\"}".to_string(),
        ("/open", Method::Post) | ("/reveal", Method::Post) => {
            let mut requested = query_param(&url, "path").unwrap_or_default();
            if requested.is_empty() {
                let mut b = String::new();
                let _ = req.as_reader().read_to_string(&mut b);
                requested = b.trim().to_string();
            }
            match validate(&cfg, &requested) {
                Some(p) => {
                    if route == "/open" {
                        open_smart(&p, query_param(&url, "b").as_deref(), &origin);
                    } else {
                        let clean = p.to_string_lossy().replace("\\\\?\\", "");
                        let _ = Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", clean)).creation_flags(CREATE_NO_WINDOW).spawn();
                    }
                    "{\"ok\":true}".to_string()
                }
                None => {
                    status = 404;
                    "{\"ok\":false,\"error\":\"Arquivo nao encontrado em Downloads\"}".to_string()
                }
            }
        }
        _ => "[]".to_string(),
    };
    let mut r = Response::from_string(body).with_status_code(status).with_header(hdr("Content-Type", "application/json; charset=utf-8"));
    for h in extra {
        r.add_header(h);
    }
    let _ = req.respond(r);
}

fn main() {
    let dir = env::var("DW_DIR").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(env::var("USERPROFILE").unwrap_or_default()).join("Downloads"));
    let port: u16 = env::var("DW_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(17843);
    // Bind funciona como trava de instancia unica
    let server = match Server::http(format!("127.0.0.1:{}", port)) {
        Ok(s) => s,
        Err(_) => return,
    };
    let token = {
        use std::collections::hash_map::RandomState;
        use std::hash::{BuildHasher, Hasher};
        let mut h = RandomState::new().build_hasher();
        h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        let a = h.finish();
        let b = RandomState::new().build_hasher().finish();
        format!("{:016x}{:016x}", a, b)
    };
    let cfg = Arc::new(Cfg { dir, port, token });

    let c2 = cfg.clone();
    thread::spawn(move || {
        let mut tracked: HashMap<PathBuf, Tracked> = HashMap::new();
        loop {
            process(&c2, &mut tracked);
            thread::sleep(Duration::from_millis(500));
        }
    });

    for req in server.incoming_requests() {
        let c = cfg.clone();
        thread::spawn(move || handle(c, req));
    }
}
