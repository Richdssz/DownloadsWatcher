# DownloadsWatcher

O DownloadsWatcher organiza a pasta `Downloads` do Windows por tipo de arquivo em segundo plano e conecta essa organizaÃ§Ã£o ao Chrome e ao Firefox. No Chrome, a extensÃ£o jÃ¡ direciona cada download para a subpasta certa antes de salvar. No Firefox, um popup no estilo do painel nativo de downloads consulta o serviÃ§o local em C# para listar, localizar e abrir os arquivos movidos direto no navegador.

## 1. Arquitetura e integraÃ§Ã£o (C#, JavaScript e navegadores)

No GitHub, vocÃª pode usar os controles no canto do diagrama para dar zoom e arrastar.

```mermaid
flowchart LR
    subgraph Browsers["Navegadores (JavaScript)"]
        direction TB
        CH["Chrome / Edge / Brave\nExtension MV3 (background.js + popup.js)"]
        FF["Firefox\nExtension MV2 (popup.js)"]
    end

    subgraph Watcher["DownloadsWatcher.exe (C# / .NET Framework)"]
        direction TB
        LOOP["Monitor de Pasta (2s)\nInstancia unica (Mutex)"]
        API["HttpListener Local\n127.0.0.1:17843 (CORS)"]
        SMART["OpenFileSmart()\nDetecta navegador de origem"]
    end

    subgraph Windows["Sistema Windows"]
        direction TB
        ROOT["Downloads/ (raiz)"]
        SUBS["Subpastas por Categoria\nInstaladores Â· Documentos Â· Imagens Â· ..."]
        EXP["Windows Explorer\n/select arquivo"]
    end

    CH -- "onDeterminingFilename\n(salva direto na subpasta)" --> SUBS
    FF -- "Download padrao" --> ROOT
    ROOT -- "Move apos concluir\no download" --> LOOP
    LOOP --> SUBS

    CH -. "GET /recent\nPOST /open Â· /reveal" .-> API
    FF -- "GET /recent\nPOST /open Â· /reveal" --> API
    API --> SMART
    SMART -- "PDF, imagem, video, audio, web" --> Browsers
    SMART -- "EXE, ZIP, DOCX, APK" --> EXP
    API -- "POST /reveal" --> EXP
```

## 2. Fluxo de organizaÃ§Ã£o e abertura

```mermaid
sequenceDiagram
    actor User as Usuario
    participant FF as Firefox
    participant FS as Pasta Downloads
    participant CS as DownloadsWatcher.exe (C#)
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

## 3. Custo de memÃ³ria

O `DownloadsWatcher.exe` Ã© compilado direto com o `csc.exe` do Windows, sem depender de Node.js ou Electron. MediÃ§Ã£o feita com o processo rodando no Windows:

| Componente | Linguagem | RAM Privada | Working Set | CPU (idle) |
| :--- | :--- | :---: | :---: | :---: |
| `DownloadsWatcher.exe` | C# (.NET Framework) | ~18,6 MB | ~23,5 MB | ~0,0% (0,08s) |
| ExtensÃ£o Firefox / Chrome | JavaScript (popup sob demanda) | 0 MB em idle* | ~5 a 15 MB ao abrir | 0% |

*O popup sÃ³ consome memÃ³ria enquanto estÃ¡ aberto. No Chrome, o service worker dorme quando nÃ£o hÃ¡ downloads em andamento.

```mermaid
xychart-beta
    title "Comparativo de Consumo de RAM (MB) - Menor e Melhor"
    x-axis ["DownloadsWatcher (C#)", "Watcher Node.js", "App Electron"]
    y-axis "Memoria RAM (MB)" 0 --> 180
    bar [24, 65, 160]
```

## 4. Categorias

| Pasta | ExtensÃµes |
| :--- | :--- |
| `Instaladores` | `.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.msix`, `.appx` |
| `Documentos` | `.pdf`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.csv`, `.ppt`, `.pptx`, `.txt`, `.md`, `.epub`, `.odt`, `.ods`, `.rtf` |
| `Compactados` | `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.iso` |
| `Imagens` | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.psd`, `.avif`, `.heic` |
| `Videos` | `.mp4`, `.mkv`, `.avi`, `.mov`, `.wmv`, `.webm`, `.m4v`, `.flv` |
| `Audios` | `.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`, `.aac`, `.opus`, `.wma` |
| `Web_Codigo` | `.html`, `.htm`, `.json`, `.xml`, `.js`, `.css`, `.ts`, `.tsx`, `.jsx`, `.py`, `.rs`, `.cs`, `.sql`, `.yaml`, `.yml` |
| `Outros` | Demais extensÃµes |

## 5. API local (`http://127.0.0.1:17843`)

O servidor local escuta apenas em `127.0.0.1` e rejeita qualquer caminho fora de `C:\Users\<usuario>\Downloads\`:

- `GET /health`: retorna status e versÃ£o do watcher.
- `GET /recent`: lista os 30 arquivos mais recentes encontrados nas subpastas de `Downloads`.
- `POST /open`: abre PDFs, imagens, mÃ­dias e arquivos de texto ou web no navegador de origem (Firefox ou Chrome), e os demais arquivos no aplicativo padrÃ£o do Windows.
- `POST /reveal`: abre o Windows Explorer com o arquivo selecionado (`/select`).
- `GET /file`: serve o arquivo para ser arrastado do popup até a barra de abas do navegador. Só atende tipos que o navegador abre (PDF, imagens, áudio, vídeo, texto). Exige um token aleatório gerado a cada execução, e HTML é entregue como texto para nunca rodar com origem local.

Só extensões do Firefox e do Chrome podem chamar a API. Requisições com `Origin` de qualquer site comum recebem `403`.

## 6. Arrastar para o navegador

Itens que o navegador abre (PDF, imagens, áudio, vídeo, texto e web) podem ser arrastados do popup até a barra de abas, para abrir o arquivo em uma nova aba. Instaladores, compactados e outros tipos que o navegador não abre não ficam arrastáveis. O serviço abre o arquivo no navegador que fez o pedido: Firefox (e derivados como Zen, LibreWolf e Waterfox) ou qualquer navegador baseado em Chromium. Soltar dentro de uma página (WhatsApp Web, Gmail e similares) não funciona, porque o navegador não permite que uma extensão crie um arrasto de arquivo real do disco.

## 7. Como testar e instalar

### Chrome, Edge, Brave, Opera ou Vivaldi
1. Execute `Testar_Chrome.bat` (ou `testar-chrome.ps1`).
2. O script verifica se o `DownloadsWatcher.exe` estÃ¡ rodando, copia o caminho de `extension/chrome` para o `Ctrl+V` e abre `chrome://extensions`.
3. Ative o Modo do desenvolvedor, clique em Carregar sem compactaÃ§Ã£o, cole o caminho com `Ctrl+V` e selecione a pasta.

### Firefox
1. Compacte o conteÃºdo de `extension/firefox/` em um arquivo `.zip` (com `manifest.json` na raiz e separadores `/`).
2. Envie o pacote em `https://addons.mozilla.org/developers/` na opÃ§Ã£o FaÃ§a vocÃª mesmo (Unlisted).
3. Baixe o `.xpi` assinado e arraste para uma aba do Firefox.

### Compilar o watcher manualmente
```powershell
& "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /out:"C:\Users\richd\.gemini\DownloadsWatcher.exe" "C:\Users\richd\.gemini\DownloadsWatcher.cs"
```
