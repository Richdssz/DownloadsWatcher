# DownloadsWatcher

O DownloadsWatcher organiza a pasta `Downloads` do Windows por tipo de arquivo em segundo plano e conecta essa organização ao Chrome e ao Firefox. No Chrome, a extensão já direciona cada download para a subpasta certa antes de salvar. No Firefox, um popup no estilo do painel nativo de downloads consulta o serviço local em Rust para listar, localizar e abrir os arquivos movidos direto no navegador.

## 1. Arquitetura e integração (Rust, JavaScript e navegadores)

No GitHub, você pode usar os controles no canto do diagrama para dar zoom e arrastar.

```mermaid
flowchart LR
    subgraph Browsers["Navegadores (JavaScript)"]
        direction TB
        CH["Chrome / Edge / Brave\nExtension MV3 (background.js + popup.js)"]
        FF["Firefox\nExtension MV2 (popup.js)"]
    end

    subgraph Watcher["DownloadsWatcher.exe (Rust / tiny_http)"]
        direction TB
        LOOP["Monitor de Pasta (2s)\nInstancia unica (bind 127.0.0.1)"]
        API["Servidor HTTP Local\n127.0.0.1:17843 (apenas extensoes)"]
        SMART["open_smart()\nDetecta navegador de origem"]
    end

    subgraph Windows["Sistema Windows"]
        direction TB
        ROOT["Downloads/ (raiz)"]
        SUBS["Subpastas por Categoria\nInstaladores · Documentos · Imagens · ..."]
        EXP["Windows Explorer\n/select arquivo"]
    end

    CH -- "onDeterminingFilename\n(salva direto na subpasta)" --> SUBS
    FF -- "Download padrao" --> ROOT
    ROOT -- "Move apos concluir\no download" --> LOOP
    LOOP --> SUBS

    CH -. "GET /recent\nPOST /open · /reveal" .-> API
    FF -- "GET /recent\nPOST /open · /reveal" --> API
    API --> SMART
    SMART -- "PDF, imagem, video, audio, web" --> Browsers
    SMART -- "EXE, ZIP, DOCX, APK" --> EXP
    API -- "POST /reveal" --> EXP
```

## 2. Fluxo de organização e abertura

```mermaid
sequenceDiagram
    actor User as Usuario
    participant FF as Firefox
    participant FS as Pasta Downloads
    participant CS as DownloadsWatcher.exe (Rust)
    participant EXT as Popup Extensao (JS)

    User->>FF: Inicia download (ex: relatorio.pdf)
    FF->>FS: Baixa arquivo temporario (.part)
    CS->>FS: Verifica pasta a cada 2s
    Note over CS,FS: Aguarda o download terminar por completo
    FF->>FS: Conclui gravacao e libera o arquivo
    CS->>FS: Move para Downloads/Documentos/relatorio.pdf

    User->>EXT: Abre o icone de Downloads na barra
    EXT->>CS: GET http://127.0.0.1:17843/recent
    CS-->>EXT: JSON (30 arquivos recentes + categoria + tamanho)
    User->>EXT: Clica em relatorio.pdf
    EXT->>CS: POST /open (Origin: moz-extension://...)
    CS->>FF: Abre file:///.../Documentos/relatorio.pdf em nova aba
```

## 3. Custo de memória e benchmark (Rust vs C#)

O `DownloadsWatcher.exe` principal agora é compilado em **Rust** (`rust/src/main.rs`), gerando um binário nativo de ~486 KB sem runtime externo. A versão anterior em C# foi mantida em `csharp/DownloadsWatcher.cs` como referência.

Medição real lado a lado no Windows (`rust/bench.ps1`, 320 arquivos nas subpastas):

| Métrica | Rust (`tiny_http`) | C# (.NET Framework) |
| :--- | :---: | :---: |
| RAM privada parado | **1,1 MB** | 18,2 MB |
| Working set parado | **5,6 MB** | 22,7 MB |
| Pico de working set (300 arquivos) | **6,4 MB** | 30,0 MB |
| Latência `/recent` (mediana / p95) | **1,34 ms / 1,63 ms** | 11,09 ms / 13,57 ms |
| CPU parado (10s) | 0 ms | 0 ms |
| Extensão Firefox / Chrome | 0 MB em idle* | 0 MB em idle* |

*O popup só consome memória enquanto está aberto. No Chrome, o service worker dorme quando não há downloads em andamento.

```mermaid
xychart-beta
    title "Comparativo de Consumo de RAM - Working Set (MB) - Menor e Melhor"
    x-axis ["DownloadsWatcher (Rust)", "DownloadsWatcher (C#)", "Watcher Node.js (ref.)", "App Electron (ref.)"]
    y-axis "Memoria RAM (MB)" 0 --> 180
    bar [5.6, 22.7, 65, 160]
```

## 4. Categorias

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

## 5. API local (`http://127.0.0.1:17843`)

O servidor local escuta apenas em `127.0.0.1` e rejeita qualquer caminho fora de `C:\Users\<usuario>\Downloads\`:

- `GET /health`: retorna status e versão do watcher.
- `GET /recent`: lista os 30 arquivos mais recentes encontrados nas subpastas de `Downloads`.
- `POST /open`: abre PDFs, imagens, mídias e arquivos de texto ou web no navegador de origem (Firefox ou Chrome), e os demais arquivos no aplicativo padrão do Windows.
- `POST /reveal`: abre o Windows Explorer com o arquivo selecionado (`/select`).
- `GET /file`: serve o arquivo para ser arrastado do popup até a barra de abas do navegador. Só atende tipos que o navegador abre (PDF, imagens, áudio, vídeo, texto). Exige um token aleatório gerado a cada execução, e HTML é entregue como texto para nunca rodar com origem local.

Só extensões do Firefox e do Chrome podem chamar a API. Requisições com `Origin` de qualquer site comum recebem `403`.

## 6. Arrastar para o navegador

Itens que o navegador abre (PDF, imagens, áudio, vídeo, texto e web) podem ser arrastados do popup até a barra de abas, para abrir o arquivo em uma nova aba. Instaladores, compactados e outros tipos que o navegador não abre não ficam arrastáveis. O serviço abre o arquivo no navegador que fez o pedido: Firefox (e derivados como Zen, LibreWolf e Waterfox) ou qualquer navegador baseado em Chromium. Soltar dentro de uma página (WhatsApp Web, Gmail e similares) não funciona, porque o navegador não permite que uma extensão crie um arrasto de arquivo real do disco.

## 7. Como testar e instalar

### Somente o organizador (sem extensão)

**Opção 1 — Pelo GitHub Releases:**
1. Baixe o `DownloadsWatcher.exe` na [última Release](https://github.com/Richdssz/DownloadsWatcher/releases/latest).
2. Execute o `DownloadsWatcher.exe` (ele já roda em segundo plano organizando a pasta `Downloads`).

**Opção 2 — Via CMD (baixa da Release, inicia e configura para abrir com o Windows):**
```cmd
mkdir "%LOCALAPPDATA%\DownloadsWatcher" 2>nul & curl -L -o "%LOCALAPPDATA%\DownloadsWatcher\DownloadsWatcher.exe" "https://github.com/Richdssz/DownloadsWatcher/releases/latest/download/DownloadsWatcher.exe" && reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v DownloadsWatcher /t REG_SZ /d "\"%LOCALAPPDATA%\DownloadsWatcher\DownloadsWatcher.exe\"" /f && start "" "%LOCALAPPDATA%\DownloadsWatcher\DownloadsWatcher.exe"
```

Para parar e remover da inicialização do Windows via CMD:
```cmd
taskkill /F /IM DownloadsWatcher.exe & reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v DownloadsWatcher /f
```

### Chrome, Edge, Brave, Opera ou Vivaldi (extensão opcional)
1. Execute `Testar_Chrome.bat` (ou `testar-chrome.ps1`).
2. O script verifica se o `DownloadsWatcher.exe` está rodando, copia o caminho de `extension/chrome` para o `Ctrl+V` e abre `chrome://extensions`.
3. Ative o Modo do desenvolvedor, clique em Carregar sem compactação, cole o caminho com `Ctrl+V` e selecione a pasta.

### Firefox
1. Compacte o conteúdo de `extension/firefox/` em um arquivo `.zip` (com `manifest.json` na raiz e separadores `/`).
2. Envie o pacote em `https://addons.mozilla.org/developers/` na opção Faça você mesmo (Unlisted).
3. Baixe o `.xpi` assinado e arraste para uma aba do Firefox.

### Compilar o watcher manualmente (Rust)
```powershell
cd rust
cargo build --release
Copy-Item "target\release\downloads-watcher.exe" "C:\Users\richd\.gemini\DownloadsWatcher.exe" -Force
```

*(Versão legada em C# disponível em `csharp/DownloadsWatcher.cs`.)*
