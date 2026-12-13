# DownloadsWatcher v2.2.0

Organizador automático da pasta `Downloads` no Windows feito em **C# (.NET Framework)** com integração local para **Chrome / Edge / Brave** e **Firefox** via extensões **JavaScript**, proteção contra arquivos de 0 bytes / downloads incompletos e abertura inteligente direto no navegador de origem.

---

## 1. Arquitetura & Integração (C# ↔ JavaScript ↔ Navegadores)

> No GitHub, use os controles no canto do diagrama para dar zoom e arrastar.

```mermaid
flowchart LR
    subgraph Browsers["Navegadores (JavaScript)"]
        direction TB
        CH["Chrome / Edge / Brave\nExtension MV3 (background.js + popup.js)"]
        FF["Firefox\nExtension MV2 (popup.js)"]
    end

    subgraph Watcher["DownloadsWatcher.exe (C# / .NET Framework)"]
        direction TB
        LOOP["Monitor de Pasta (2s)\nAnti-0-bytes + Mutex"]
        API["HttpListener Local\n127.0.0.1:17843 (CORS)"]
        SMART["OpenFileSmart()\nDetecta Origin / User-Agent"]
    end

    subgraph Windows["Sistema Windows"]
        direction TB
        ROOT["Downloads/ (raiz)"]
        SUBS["Subpastas por Categoria\nInstaladores · Documentos · Imagens · ..."]
        EXP["Windows Explorer\n/select arquivo"]
    end

    CH -- "onDeterminingFilename\n(salva direto na subpasta)" --> SUBS
    FF -- "Download padrao\n(.part + placeholder 0B)" --> ROOT
    ROOT -- "Move apos estabilizar\n(sem .part + 2 ciclos)" --> LOOP
    LOOP --> SUBS

    CH -. "GET /recent\nPOST /open · /reveal" .-> API
    FF -- "GET /recent\nPOST /open · /reveal" --> API
    API --> SMART
    SMART -- "PDF, imagem, video, audio, web" --> Browsers
    SMART -- "EXE, ZIP, DOCX, APK" --> EXP
    API -- "POST /reveal" --> EXP
```

---

## 2. Fluxo Anti-0-Bytes e Abertura Inteligente

```mermaid
sequenceDiagram
    actor User as Usuario
    participant FF as Firefox
    participant FS as Pasta Downloads
    participant CS as DownloadsWatcher.exe (C#)
    participant EXT as Popup Extensao (JS)

    User->>FF: Inicia download (ex: relatorio.pdf)
    FF->>FS: Cria relatorio.pdf (0 bytes) + relatorio.pdf.part
    CS->>FS: Scan (a cada 2s)
    Note over CS,FS: Detecta .part companheiro -> IGNORA placeholder 0B
    FF->>FS: Conclui gravacao e remove .part
    CS->>FS: Verifica 2 ciclos estaveis + acesso exclusivo
    CS->>FS: Move para Downloads/Documentos/relatorio.pdf

    User->>EXT: Abre icone de Downloads na barra
    EXT->>CS: GET http://127.0.0.1:17843/recent
    CS-->>EXT: JSON (30 arquivos reais + categoria + tamanho)
    User->>EXT: Clica em relatorio.pdf
    EXT->>CS: POST /open (Origin: moz-extension://...)
    CS->>FF: Abre file:///.../Documentos/relatorio.pdf em nova aba
```

---

## 3. Custo de Memória e Recursos (Medição Real)

O `DownloadsWatcher.exe` compila direto com o `csc.exe` nativo do Windows (sem runtime Electron, sem Node.js e sem dependências externas).

Medição real do processo em execução no Windows:

| Componente | Linguagem | RAM Privada | Working Set | CPU (idle) |
| :--- | :--- | :---: | :---: | :---: |
| **`DownloadsWatcher.exe`** | **C# (.NET Framework)** | **~18,6 MB** | **~23,5 MB** | **~0,0% (0,08s)** |
| **Extensão Firefox / Chrome** | **JavaScript (popup sob demanda)** | **0 MB em idle*** | **~5–15 MB ao abrir** | **0%** |

*\*O popup só consome memória enquanto está aberto; o service worker do Chrome dorme automaticamente quando não há downloads ativos.*

```mermaid
xychart-beta
    title "Comparativo de Consumo de RAM (MB) - Menor e Melhor"
    x-axis ["DownloadsWatcher (C#)", "Watcher Node.js", "App Electron"]
    y-axis "Memoria RAM (MB)" 0 --> 180
    bar [24, 65, 160]
```

---

## 4. Categorias Organizadas

| Pasta | Extensões |
| :--- | :--- |
| `Instaladores` | `.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.msix`, `.appx` |
| `Documentos` | `.pdf`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.csv`, `.ppt`, `.pptx`, `.txt`, `.md`, `.epub`, `.odt`, `.ods`, `.rtf` |
| `Compactados` | `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.iso` |
| `Imagens` | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.psd`, `.avif`, `.heic` |
| `Videos` | `.mp4`, `.mkv`, `.avi`, `.mov`, `.wmv`, `.webm`, `.m4v`, `.flv` |
| `Audios` | `.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`, `.aac`, `.opus`, `.wma` |
| `Web_Codigo` | `.html`, `.htm`, `.json`, `.xml`, `.js`, `.css`, `.ts`, `.tsx`, `.jsx`, `.py`, `.rs`, `.cs`, `.sql`, `.yaml`, `.yml` |
| `Outros` | Demais extensões |

---

## 5. API Local (`http://127.0.0.1:17843`)

Escuta **apenas em loopback (`127.0.0.1`)**, com validação estrita de caminho para impedir acesso fora de `C:\Users\<usuario>\Downloads\`:

- `GET /health` — status e versão do watcher.
- `GET /recent` — retorna os 30 arquivos reais mais recentes das subpastas de `Downloads`.
- `POST /open` — abre arquivos visualizáveis (PDF, imagens, mídia, texto/web) no próprio navegador de origem (Firefox ou Chrome) e demais arquivos no app padrão do Windows.
- `POST /reveal` — abre o Windows Explorer com o arquivo selecionado (`/select`).

---

## 6. Como Testar e Instalar

### Chrome / Edge / Brave
1. Execute `Testar_Chrome.bat` (ou `testar-chrome.ps1`).
2. Ele garante que o `DownloadsWatcher.exe` está rodando, copia o caminho de `extension/chrome` para o `Ctrl+V` e abre `chrome://extensions`.
3. Ative o **Modo do desenvolvedor** → **Carregar sem compactação** → `Ctrl+V` → **Selecionar pasta**.

### Firefox
1. Compacte o conteúdo de `extension/firefox/` em `.zip` (com `manifest.json` na raiz e barras `/`).
2. Envie em `https://addons.mozilla.org/developers/` escolhendo **Faça você mesmo (Unlisted)**.
3. Baixe o `.xpi` assinado e arraste para o Firefox.

### Compilar o watcher manualmente
```powershell
& "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /out:"C:\Users\richd\.gemini\DownloadsWatcher.exe" "C:\Users\richd\.gemini\DownloadsWatcher.cs"
```
