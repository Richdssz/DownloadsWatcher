$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$repo = "C:\Users\richd\dev\DownloadsWatcher"
$csSrc = "C:\Users\richd\.gemini\DownloadsWatcher.cs"
$rsExe = "$repo\rust\target\release\downloads-watcher.exe"
$work = Join-Path $env:TEMP "dwbench"
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $work | Out-Null

# C# copy apontando para pasta e porta de teste (nao mexe no watcher de producao)
$cs = Get-Content $csSrc -Raw
$cs = [regex]::Replace($cs, '(?s)private static readonly string DownloadsPath = Path\.Combine\(.*?\);', "private static readonly string DownloadsPath = @`"$work\cs_dir`";")
$cs = $cs.Replace('17843', '17901').Replace('DownloadsWatcher_SingleInstance_v2', 'DownloadsWatcher_Bench')
Set-Content "$work\bench.cs" $cs -Encoding UTF8
& "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /out:"$work\cs_bench.exe" "$work\bench.cs" | Out-Null
if (-not (Test-Path "$work\cs_bench.exe")) { throw "csc failed" }

$folders = 'Instaladores','Documentos','Compactados','Imagens','Videos','Audios','Web_Codigo','Outros'
function Seed($dir) {
  foreach ($f in $folders) { New-Item -ItemType Directory "$dir\$f" -Force | Out-Null; 1..40 | % { Set-Content "$dir\$f\seed_$_.txt" ("x" * 100) } }
}
function Pct($arr, $p) { $s = $arr | Sort-Object; $s[[Math]::Min($s.Count-1, [int][Math]::Floor($s.Count*$p))] }

function Bench($label, $exe, $dir, $port, $env) {
  Seed $dir
  foreach ($k in $env.Keys) { Set-Item "env:$k" $env[$k] }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process $exe -PassThru
  $client = New-Object System.Net.Http.HttpClient
  $client.Timeout = [TimeSpan]::FromSeconds(2)
  $base = "http://127.0.0.1:$port"
  $up = $false
  while ($sw.Elapsed.TotalSeconds -lt 15) { try { $r = $client.GetAsync("$base/health").Result; if ($r.IsSuccessStatusCode) { $up = $true; break } } catch {}; Start-Sleep -Milliseconds 5 }
  $startup = $sw.Elapsed.TotalMilliseconds
  if (-not $up) { throw "$label nao subiu" }

  Start-Sleep -Seconds 5
  $p.Refresh(); $idleWS = $p.WorkingSet64/1MB; $idlePriv = $p.PrivateMemorySize64/1MB
  $cpu0 = $p.TotalProcessorTime.TotalMilliseconds; Start-Sleep -Seconds 10; $p.Refresh()
  $idleCpuMs = $p.TotalProcessorTime.TotalMilliseconds - $cpu0

  $res = @{}
  foreach ($route in '/health','/recent') {
    $lat = New-Object System.Collections.Generic.List[double]
    1..300 | % { $t = [Diagnostics.Stopwatch]::StartNew(); $null = $client.GetStringAsync("$base$route").Result; $lat.Add($t.Elapsed.TotalMilliseconds) }
    $res[$route] = @{ p50 = Pct $lat 0.5; p95 = Pct $lat 0.95; max = ($lat | Measure-Object -Maximum).Maximum }
  }

  # organizacao: 300 arquivos soltos na raiz
  1..300 | % { Set-Content "$dir\drop_$_.pdf" ("y" * 1024) }
  $cpu1 = $p.TotalProcessorTime.TotalMilliseconds
  $t = [Diagnostics.Stopwatch]::StartNew()
  while ((Get-ChildItem $dir -File | Where-Object { $_.Name -like 'drop_*' }).Count -gt 0 -and $t.Elapsed.TotalSeconds -lt 60) { Start-Sleep -Milliseconds 100 }
  $orgSec = $t.Elapsed.TotalSeconds
  $p.Refresh(); $orgCpuMs = $p.TotalProcessorTime.TotalMilliseconds - $cpu1
  $moved = (Get-ChildItem "$dir\Documentos" -File | Where-Object { $_.Name -like 'drop_*' }).Count
  $peakWS = $p.PeakWorkingSet64/1MB; $afterWS = $p.WorkingSet64/1MB; $afterPriv = $p.PrivateMemorySize64/1MB
  $size = (Get-Item $exe).Length/1KB
  Stop-Process -Id $p.Id -Force
  [pscustomobject]@{
    Impl = $label; ExeKB = [Math]::Round($size); StartupMs = [Math]::Round($startup,1)
    IdleWS_MB = [Math]::Round($idleWS,1); IdlePrivate_MB = [Math]::Round($idlePriv,1); IdleCPU_ms_10s = [Math]::Round($idleCpuMs,1)
    Health_p50_ms = [Math]::Round($res['/health'].p50,2); Health_p95_ms = [Math]::Round($res['/health'].p95,2)
    Recent_p50_ms = [Math]::Round($res['/recent'].p50,2); Recent_p95_ms = [Math]::Round($res['/recent'].p95,2); Recent_max_ms = [Math]::Round($res['/recent'].max,2)
    Organize300_s = [Math]::Round($orgSec,2); Organize_CPU_ms = [Math]::Round($orgCpuMs); Moved = $moved
    PeakWS_MB = [Math]::Round($peakWS,1); AfterWS_MB = [Math]::Round($afterWS,1); AfterPriv_MB = [Math]::Round($afterPriv,1)
  }
}

$a = Bench 'C# (.NET Framework)' "$work\cs_bench.exe" "$work\cs_dir" 17901 @{}
$b = Bench 'Rust (tiny_http)' $rsExe "$work\rs_dir" 17902 @{ DW_DIR = "$work\rs_dir"; DW_PORT = '17902' }
$all = @($a, $b)
$all | ConvertTo-Json | Set-Content "$repo\rust\bench-result.json" -Encoding UTF8
$all | Format-List
