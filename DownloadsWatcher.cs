using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;

class DownloadsWatcher
{
    private const string MutexName = "Local\\DownloadsWatcher_SingleInstance_v2";
    private static readonly string DownloadsPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
        "Downloads"
    );
    private static readonly string LogPath = Path.Combine(DownloadsPath, "_Historico_Organizacao.log");

    private static readonly Dictionary<string, string[]> Categories = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
    {
        { "Instaladores", new[] { ".exe", ".msi", ".bat", ".cmd", ".ps1", ".msix", ".appx" } },
        { "Documentos", new[] { ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".txt", ".md", ".epub", ".odt", ".ods", ".rtf" } },
        { "Compactados", new[] { ".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso" } },
        { "Imagens", new[] { ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico", ".psd", ".avif", ".heic" } },
        { "Videos", new[] { ".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".m4v", ".flv" } },
        { "Audios", new[] { ".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".opus", ".wma" } },
        { "Web_Codigo", new[] { ".html", ".htm", ".json", ".xml", ".js", ".css", ".ts", ".tsx", ".jsx", ".py", ".rs", ".cs", ".sql", ".yaml", ".yml" } }
    };

    private static readonly string[] AllCategoryFolders = new[]
    {
        "Instaladores", "Documentos", "Compactados", "Imagens", "Videos", "Audios", "Web_Codigo", "Outros"
    };

    private static readonly HashSet<string> IgnoredExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ".crdownload", ".tmp", ".temp", ".part", ".partial", ".downloading",
        ".opdownload", ".filepart", ".!ut", ".aria2", ".fdmdownload", ".idm", ".bc!"
    };

    private static readonly string[] CompanionTempSuffixes = new[]
    {
        ".part", ".crdownload", ".tmp", ".temp", ".partial", ".downloading",
        ".opdownload", ".filepart", ".!ut", ".aria2", ".fdmdownload"
    };

    private static readonly HashSet<string> BrowserViewableExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".html", ".htm", ".xhtml", ".svg",
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico",
        ".mp4", ".webm", ".ogg", ".ogv", ".mp3", ".wav", ".flac", ".m4a", ".opus",
        ".txt", ".json", ".xml", ".csv", ".js", ".css", ".md", ".log"
    };

    private static readonly string[] FirefoxCandidatePaths = new[]
    {
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Mozilla Firefox", "firefox.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Mozilla Firefox", "firefox.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Mozilla Firefox", "firefox.exe")
    };

    private static readonly string[] ChromeCandidatePaths = new[]
    {
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe")
    };

    private static readonly HashSet<string> IgnoredFileNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "_Historico_Organizacao.log",
        "desktop.ini",
        "Thumbs.db",
        ".DS_Store"
    };

    private class FileState
    {
        public long Length;
        public DateTime LastWriteUtc;
        public DateTime FirstSeenUtc;
        public int StableTicks;
    }

    private class RecentItem
    {
        public string Name;
        public string Category;
        public string FullPath;
        public long Size;
        public DateTime TimeUtc;
    }

    private static readonly Dictionary<string, FileState> TrackedFiles =
        new Dictionary<string, FileState>(StringComparer.OrdinalIgnoreCase);

    private const int RequiredStableTicks = 2;
    private static readonly TimeSpan ZeroByteGracePeriod = TimeSpan.FromSeconds(30);

    static string Escape(string s)
    {
        return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n");
    }

    static void Log(string s)
    {
        try
        {
            File.AppendAllText(
                LogPath,
                "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + s + Environment.NewLine,
                Encoding.UTF8
            );
        }
        catch { }
    }

    static string Category(string ext)
    {
        foreach (var kv in Categories)
        {
            foreach (var e in kv.Value)
            {
                if (e.Equals(ext, StringComparison.OrdinalIgnoreCase))
                    return kv.Key;
            }
        }
        return "Outros";
    }

    static bool HasCompanionTempFile(string filePath)
    {
        foreach (string suffix in CompanionTempSuffixes)
        {
            if (File.Exists(filePath + suffix))
                return true;
        }
        return false;
    }

    static bool HasExclusiveAccess(string path)
    {
        try
        {
            using (var f = File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
            {
                return true;
            }
        }
        catch
        {
            return false;
        }
    }

    static bool IsIgnoredFile(string filePath, string name, string ext)
    {
        if (IgnoredFileNames.Contains(name)) return true;
        if (name.StartsWith("~$", StringComparison.Ordinal)) return true;
        if (name.StartsWith(".", StringComparison.Ordinal)) return true;
        if (IgnoredExts.Contains(ext)) return true;

        try
        {
            FileAttributes attrs = File.GetAttributes(filePath);
            if ((attrs & FileAttributes.Hidden) != 0 || (attrs & FileAttributes.System) != 0)
                return true;
        }
        catch
        {
            return true;
        }

        return false;
    }

    static void ProcessFiles()
    {
        try
        {
            if (!Directory.Exists(DownloadsPath)) return;

            string[] currentFiles = Directory.GetFiles(DownloadsPath);
            var seenNow = new HashSet<string>(currentFiles, StringComparer.OrdinalIgnoreCase);

            var toRemove = new List<string>();
            foreach (string key in TrackedFiles.Keys)
            {
                if (!seenNow.Contains(key)) toRemove.Add(key);
            }
            foreach (string key in toRemove) TrackedFiles.Remove(key);

            DateTime nowUtc = DateTime.UtcNow;

            foreach (string file in currentFiles)
            {
                string name = Path.GetFileName(file);
                string ext = Path.GetExtension(file);

                if (IsIgnoredFile(file, name, ext))
                    continue;

                if (HasCompanionTempFile(file))
                {
                    TrackedFiles.Remove(file);
                    continue;
                }

                FileInfo info;
                try
                {
                    info = new FileInfo(file);
                    if (!info.Exists) continue;
                }
                catch
                {
                    continue;
                }

                long length = info.Length;
                DateTime lastWriteUtc = info.LastWriteTimeUtc;

                FileState state;
                if (!TrackedFiles.TryGetValue(file, out state))
                {
                    TrackedFiles[file] = new FileState
                    {
                        Length = length,
                        LastWriteUtc = lastWriteUtc,
                        FirstSeenUtc = nowUtc,
                        StableTicks = 0
                    };
                    continue;
                }

                if (state.Length != length || state.LastWriteUtc != lastWriteUtc)
                {
                    state.Length = length;
                    state.LastWriteUtc = lastWriteUtc;
                    state.FirstSeenUtc = nowUtc;
                    state.StableTicks = 0;
                    continue;
                }

                state.StableTicks++;

                if (length == 0)
                {
                    if (nowUtc - state.FirstSeenUtc < ZeroByteGracePeriod)
                        continue;
                }
                else
                {
                    if (state.StableTicks < RequiredStableTicks)
                        continue;
                }

                if (!HasExclusiveAccess(file))
                {
                    state.StableTicks = 0;
                    continue;
                }

                if (HasCompanionTempFile(file))
                {
                    TrackedFiles.Remove(file);
                    continue;
                }

                string category = Category(ext);
                string dir = Path.Combine(DownloadsPath, category);
                Directory.CreateDirectory(dir);
                string dest = Path.Combine(dir, name);

                if (File.Exists(dest))
                {
                    bool replacedZeroByte = false;
                    if (length > 0)
                    {
                        try
                        {
                            var destInfo = new FileInfo(dest);
                            if (destInfo.Exists && destInfo.Length == 0)
                            {
                                File.Delete(dest);
                                replacedZeroByte = true;
                            }
                        }
                        catch { }
                    }

                    if (!replacedZeroByte && File.Exists(dest))
                    {
                        dest = Path.Combine(
                            dir,
                            Path.GetFileNameWithoutExtension(name) + "_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ext
                        );
                    }
                }

                File.Move(file, dest);
                TrackedFiles.Remove(file);
                Log("Movido: '" + name + "' -> " + dest);
            }
        }
        catch (Exception ex)
        {
            Log("Erro: " + ex.Message);
        }
    }

    // Token aleatorio por execucao: so quem leu /recent (extensao) consegue montar a URL de /file
    private static readonly string FileToken = Guid.NewGuid().ToString("N");

    static bool IsExtensionOrigin(string origin)
    {
        return origin.StartsWith("moz-extension://", StringComparison.OrdinalIgnoreCase) ||
               origin.StartsWith("chrome-extension://", StringComparison.OrdinalIgnoreCase);
    }

    static string MimeFor(string ext)
    {
        switch ((ext ?? "").ToLowerInvariant())
        {
            case ".pdf": return "application/pdf";
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".gif": return "image/gif";
            case ".webp": return "image/webp";
            case ".avif": return "image/avif";
            case ".svg": return "image/svg+xml";
            case ".bmp": return "image/bmp";
            case ".ico": return "image/x-icon";
            case ".mp4": case ".m4v": return "video/mp4";
            case ".webm": return "video/webm";
            case ".ogv": return "video/ogg";
            case ".mp3": return "audio/mpeg";
            case ".wav": return "audio/wav";
            case ".flac": return "audio/flac";
            case ".ogg": case ".opus": return "audio/ogg";
            case ".m4a": return "audio/mp4";
            case ".html": case ".htm": return "text/plain; charset=utf-8"; // nunca executa HTML local com origem 127.0.0.1
            case ".txt": case ".md": case ".csv": case ".log": case ".xml": case ".js": case ".css": return "text/plain; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            default: return null;
        }
    }

    static void ServeFile(HttpListenerContext c)
    {
        string token = c.Request.QueryString["token"];
        string validPath;
        if (token != FileToken || !TryValidateDownloadsFile(c.Request.QueryString["path"], out validPath))
        {
            c.Response.StatusCode = 404;
            c.Response.Close();
            return;
        }

        string mime = MimeFor(Path.GetExtension(validPath));
        if (mime == null)
        {
            // tipos que o navegador nao abre nao sao servidos
            c.Response.StatusCode = 404;
            c.Response.Close();
            return;
        }
        c.Response.ContentType = mime;
        c.Response.Headers.Add("X-Content-Type-Options", "nosniff");

        using (var fs = new FileStream(validPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        {
            c.Response.ContentLength64 = fs.Length;
            fs.CopyTo(c.Response.OutputStream);
        }
        c.Response.Close();
    }

    static string BuildRecentJson(int limit)
    {
        var items = new List<RecentItem>();
        foreach (string folder in AllCategoryFolders)
        {
            string dir = Path.Combine(DownloadsPath, folder);
            if (!Directory.Exists(dir)) continue;

            try
            {
                foreach (string file in Directory.GetFiles(dir))
                {
                    try
                    {
                        var info = new FileInfo(file);
                        if (!info.Exists) continue;
                        if (IgnoredFileNames.Contains(info.Name)) continue;
                        items.Add(new RecentItem
                        {
                            Name = info.Name,
                            Category = folder,
                            FullPath = info.FullName,
                            Size = info.Length,
                            TimeUtc = info.LastWriteTimeUtc
                        });
                    }
                    catch { }
                }
            }
            catch { }
        }

        items.Sort((a, b) => b.TimeUtc.CompareTo(a.TimeUtc));

        int count = Math.Min(items.Count, limit);
        var sb = new StringBuilder();
        sb.Append('[');
        for (int i = 0; i < count; i++)
        {
            if (i > 0) sb.Append(',');
            var it = items[i];
            sb.Append("{\"name\":\"").Append(Escape(it.Name))
              .Append("\",\"category\":\"").Append(Escape(it.Category))
              .Append("\",\"path\":\"").Append(Escape(it.FullPath))
              .Append("\",\"size\":").Append(it.Size)
              .Append(",\"url\":\"").Append(MimeFor(Path.GetExtension(it.FullPath)) == null ? "" : Escape("http://127.0.0.1:17843/file?token=" + FileToken + "&path=" + Uri.EscapeDataString(it.FullPath)))
              .Append("\",\"time\":\"").Append(it.TimeUtc.ToString("o")).Append("\"}");
        }
        sb.Append(']');
        return sb.ToString();
    }

    static bool TryValidateDownloadsFile(string requestedPath, out string fullPath)
    {
        fullPath = null;
        if (string.IsNullOrWhiteSpace(requestedPath)) return false;

        try
        {
            string downloadsRoot = Path.GetFullPath(DownloadsPath);
            if (!downloadsRoot.EndsWith(Path.DirectorySeparatorChar.ToString()))
                downloadsRoot += Path.DirectorySeparatorChar;

            string candidate = Path.GetFullPath(requestedPath);
            if (!candidate.StartsWith(downloadsRoot, StringComparison.OrdinalIgnoreCase))
                return false;

            if (!File.Exists(candidate))
                return false;

            fullPath = candidate;
            return true;
        }
        catch
        {
            return false;
        }
    }

    static string FindFirstExisting(string[] paths)
    {
        foreach (string p in paths)
        {
            if (!string.IsNullOrEmpty(p) && File.Exists(p))
                return p;
        }
        return null;
    }

    private static readonly Dictionary<string, string[]> BrowserRelPaths = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
    {
        { "firefox",   new[] { @"Mozilla Firefox\firefox.exe" } },
        { "zen",       new[] { @"Zen Browser\zen.exe" } },
        { "librewolf", new[] { @"LibreWolf\librewolf.exe" } },
        { "waterfox",  new[] { @"Waterfox\waterfox.exe" } },
        { "chrome",    new[] { @"Google\Chrome\Application\chrome.exe" } },
        { "edge",      new[] { @"Microsoft\Edge\Application\msedge.exe" } },
        { "brave",     new[] { @"BraveSoftware\Brave-Browser\Application\brave.exe" } },
        { "opera",     new[] { @"Programs\Opera\opera.exe", @"Opera\opera.exe", @"Programs\Opera GX\opera.exe" } },
        { "vivaldi",   new[] { @"Vivaldi\Application\vivaldi.exe" } }
    };

    private static readonly string[] GeckoFamily = new[] { "firefox", "zen", "librewolf", "waterfox" };
    private static readonly string[] ChromiumFamily = new[] { "chrome", "edge", "brave", "opera", "vivaldi" };

    static string FindBrowserExe(string key)
    {
        string[] rels;
        if (!BrowserRelPaths.TryGetValue(key, out rels)) return null;
        string[] roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        };
        foreach (string root in roots)
            foreach (string rel in rels)
            {
                string p = Path.Combine(root, rel);
                if (File.Exists(p)) return p;
            }
        return null;
    }

    // hint vem da extensao (?b=), origin define a familia (Gecko ou Chromium)
    static string ResolveBrowserExe(string hint, string origin)
    {
        bool gecko = origin.StartsWith("moz-extension://", StringComparison.OrdinalIgnoreCase);
        string[] family = gecko ? GeckoFamily : ChromiumFamily;

        if (!string.IsNullOrEmpty(hint) && Array.IndexOf(family, hint.ToLowerInvariant()) >= 0)
        {
            string exe = FindBrowserExe(hint);
            if (exe != null) return exe;
        }
        foreach (string key in family)
        {
            string exe = FindBrowserExe(key);
            if (exe != null) return exe;
        }
        return null;
    }

    static void OpenFileSmart(string validPath, HttpListenerRequest req)
    {
        string ext = Path.GetExtension(validPath);
        if (BrowserViewableExts.Contains(ext))
        {
            string origin = req.Headers["Origin"] ?? "";
            string browserExe = ResolveBrowserExe(req.QueryString["b"], origin);

            if (browserExe != null)
            {
                string fileUri = new Uri(validPath).AbsoluteUri;
                Process.Start(new ProcessStartInfo(browserExe, "\"" + fileUri + "\"") { UseShellExecute = false });
                return;
            }
        }

        Process.Start(new ProcessStartInfo(validPath) { UseShellExecute = true });
    }

    static string ReadPathFromRequest(HttpListenerRequest req)
    {
        // Prefer plain-text body (avoids CORS preflight) or query parameter "path"
        string queryPath = req.QueryString["path"];
        if (!string.IsNullOrWhiteSpace(queryPath))
            return queryPath.Trim();

        if (req.HasEntityBody)
        {
            using (var reader = new StreamReader(req.InputStream, Encoding.UTF8))
            {
                string body = reader.ReadToEnd().Trim();
                return body;
            }
        }
        return null;
    }

    static void Serve()
    {
        try
        {
            var http = new HttpListener();
            http.Prefixes.Add("http://127.0.0.1:17843/");
            http.Start();
            while (true)
            {
                var c = http.GetContext();
                try
                {
                    // Apenas extensoes (Firefox/Chrome) podem chamar a API; paginas web comuns sao bloqueadas
                    string origin = c.Request.Headers["Origin"] ?? "";
                    if (origin.Length > 0)
                    {
                        if (!IsExtensionOrigin(origin))
                        {
                            c.Response.StatusCode = 403;
                            c.Response.Close();
                            continue;
                        }
                        c.Response.Headers.Add("Access-Control-Allow-Origin", origin);
                        c.Response.Headers.Add("Vary", "Origin");
                        c.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                        c.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                    }
                    c.Response.Headers.Add("Cache-Control", "no-store");

                    if (c.Request.Url != null && c.Request.Url.AbsolutePath == "/file" && c.Request.HttpMethod == "GET")
                    {
                        ServeFile(c);
                        continue;
                    }

                    if (c.Request.HttpMethod == "OPTIONS")
                    {
                        c.Response.StatusCode = 204;
                        c.Response.Close();
                        continue;
                    }

                    c.Response.ContentType = "application/json; charset=utf-8";
                    string route = c.Request.Url != null ? c.Request.Url.AbsolutePath : "/";
                    string body = "[]";

                    if (route == "/recent")
                    {
                        body = BuildRecentJson(30);
                    }
                    else if (route == "/health")
                    {
                        body = "{\"ok\":true,\"version\":\"2.3\"}";
                    }
                    else if (route == "/open" && c.Request.HttpMethod == "POST")
                    {
                        string requested = ReadPathFromRequest(c.Request);
                        string validPath;
                        if (TryValidateDownloadsFile(requested, out validPath))
                        {
                            OpenFileSmart(validPath, c.Request);
                            body = "{\"ok\":true}";
                        }
                        else
                        {
                            c.Response.StatusCode = 404;
                            body = "{\"ok\":false,\"error\":\"Arquivo nao encontrado em Downloads\"}";
                        }
                    }
                    else if (route == "/reveal" && c.Request.HttpMethod == "POST")
                    {
                        string requested = ReadPathFromRequest(c.Request);
                        string validPath;
                        if (TryValidateDownloadsFile(requested, out validPath))
                        {
                            Process.Start("explorer.exe", "/select,\"" + validPath + "\"");
                            body = "{\"ok\":true}";
                        }
                        else
                        {
                            c.Response.StatusCode = 404;
                            body = "{\"ok\":false,\"error\":\"Arquivo nao encontrado em Downloads\"}";
                        }
                    }

                    byte[] bytes = Encoding.UTF8.GetBytes(body);
                    c.Response.OutputStream.Write(bytes, 0, bytes.Length);
                    c.Response.Close();
                }
                catch
                {
                    try { c.Response.StatusCode = 500; c.Response.Close(); } catch { }
                }
            }
        }
        catch (Exception ex)
        {
            Log("Feed local indisponivel: " + ex.Message);
        }
    }

    static void Main()
    {
        bool createdNew;
        using (var mutex = new Mutex(true, MutexName, out createdNew))
        {
            if (!createdNew)
                return;

            var server = new Thread(Serve);
            server.IsBackground = true;
            server.Start();

            while (true)
            {
                ProcessFiles();
                Thread.Sleep(2000);
            }
        }
    }
}
