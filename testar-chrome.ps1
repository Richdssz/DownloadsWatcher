$extPath = "C:\Users\richd\.gemini\DownloadsWatcherIntegration\extension\chrome"
$watcherExe = "C:\Users\richd\.gemini\DownloadsWatcher.exe"

# 1. Garante que o DownloadsWatcher.exe esteja rodando
if (-not (Get-Process -Name "DownloadsWatcher" -ErrorAction SilentlyContinue)) {
    if (Test-Path $watcherExe) {
        Start-Process $watcherExe
        Start-Sleep -Milliseconds 800
        Write-Host "[OK] DownloadsWatcher.exe iniciado." -ForegroundColor Green
    } else {
        Write-Host "[AVISO] DownloadsWatcher.exe nao encontrado em $watcherExe" -ForegroundColor Yellow
    }
} else {
    Write-Host "[OK] DownloadsWatcher.exe ja esta rodando." -ForegroundColor Green
}

# 2. Testa o endpoint local
try {
    $health = Invoke-RestMethod "http://127.0.0.1:17843/health" -TimeoutSec 2
    Write-Host "[OK] API local ativa (v$($health.version))." -ForegroundColor Green
} catch {
    Write-Host "[AVISO] API local em 127.0.0.1:17843 nao respondeu." -ForegroundColor Yellow
}

# 3. Copia o caminho da extensao do Chrome para a area de transferencia
Set-Clipboard -Value $extPath
Write-Host ""
Write-Host "Caminho copiado para a area de transferencia:" -ForegroundColor Cyan
Write-Host "  $extPath" -ForegroundColor White
Write-Host ""
Write-Host "No Chrome que vai abrir:" -ForegroundColor Cyan
Write-Host "  1. Ative o 'Modo do desenvolvedor' (canto superior direito)"
Write-Host "  2. Clique em 'Carregar sem compactacao'"
Write-Host "  3. Cole o caminho (Ctrl+V) na barra de endereco e clique em 'Selecionar pasta'"
Write-Host ""

# 4. Abre o Chrome direto em chrome://extensions
$chromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)
$chrome = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($chrome) {
    Start-Process $chrome "chrome://extensions"
} else {
    Write-Host "Chrome nao encontrado nos caminhos padrao. Abra chrome://extensions manualmente." -ForegroundColor Yellow
}
