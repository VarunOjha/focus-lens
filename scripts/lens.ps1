# FOCUS Lens launcher for Windows PowerShell.
# The only requirement is Docker (or Podman).
param([Parameter(Position = 0)][string]$Command = "help")

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Image = "focus-lens"
$Container = "focus-lens"
$Volume = "focus-lens-pgdata"
$Port = if ($env:LENS_PORT) { $env:LENS_PORT } else { "8642" }
$DataDir = if ($env:LENS_DATA_DIR) { $env:LENS_DATA_DIR } else { Join-Path $Root "data" }
$DemoUrl = if ($env:LENS_DEMO_URL) { $env:LENS_DEMO_URL } else { "https://github.com/VarunOjha/focus-lens/releases/download/demo-data-v1" }
$DemoDataset = "focus-sample-1.0"
$DemoFiles = @("focus-sample-1.0.parquet")
$MinMemoryMb = 2500
$Commands = @("start", "stop", "restart", "rebuild", "status", "logs", "reset", "samples", "demo", "test")
$script:Runtime = $null

function Say([string]$Message) { Write-Host "focus-lens: $Message" }

function Fail([string]$Message, [string[]]$Hints = @()) {
    [Console]::Error.WriteLine("focus-lens: error: $Message")
    foreach ($hint in $Hints) { [Console]::Error.WriteLine("  $hint") }
    exit 1
}

function Show-Usage {
    @"
Usage: scripts\lens.ps1 <command>

  start     Build the image if needed and start FOCUS Lens
  stop      Stop FOCUS Lens (loaded data is kept)
  restart   Stop, then start
  rebuild   Rebuild the image from source, then start
  status    Show whether FOCUS Lens is running and each file's state
  logs      Follow the application log
  reset     Delete all loaded data so every file is loaded again on next start
  samples   Copy the bundled sample datasets into the data folder, then start
  demo      Like samples, and also download the large FOCUS sample (214 MB)
  test      Run the backend tests inside the image
  help      Show this message

Settings (environment variables):
  LENS_PORT      Port on localhost (default 8642)
  LENS_DATA_DIR  Folder holding your datasets (default .\data)
  LENS_RUNTIME   docker or podman (default: whichever is installed)
"@ | Write-Host
}

function Invoke-Quiet([string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { & $script:Runtime @Arguments *> $null } finally { $ErrorActionPreference = $previous }
    return $LASTEXITCODE -eq 0
}

function Read-Runtime([string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { $output = & $script:Runtime @Arguments 2> $null } finally { $ErrorActionPreference = $previous }
    if ($LASTEXITCODE -ne 0) { return "" }
    return ($output | Out-String).Trim()
}

function Find-Runtime {
    if ($env:LENS_RUNTIME) {
        if (-not (Get-Command $env:LENS_RUNTIME -ErrorAction SilentlyContinue)) {
            Fail "LENS_RUNTIME is set to '$($env:LENS_RUNTIME)' but that command was not found."
        }
        $script:Runtime = $env:LENS_RUNTIME
    } elseif (Get-Command docker -ErrorAction SilentlyContinue) {
        $script:Runtime = "docker"
    } elseif (Get-Command podman -ErrorAction SilentlyContinue) {
        $script:Runtime = "podman"
    } else {
        Fail "Docker was not found." @(
            "Install Docker Desktop: https://docs.docker.com/get-docker/",
            "Podman also works: https://podman.io/docs/installation")
    }
    if (-not (Invoke-Quiet @("info"))) {
        if ($script:Runtime -eq "podman") { Fail "Podman is installed but not running." @("Start it with: podman machine start") }
        Fail "Docker is installed but not running." @("Start Docker Desktop and try again.")
    }
}

function Test-Memory {
    $bytes = Read-Runtime @("info", "--format", "{{.MemTotal}}")
    if ($bytes -notmatch '^\d+$') { $bytes = Read-Runtime @("info", "--format", "{{.Host.MemTotal}}") }
    if ($bytes -notmatch '^\d+$') { return }
    $megabytes = [math]::Floor([double]$bytes / 1MB)
    if ($megabytes -lt $MinMemoryMb) {
        Say "warning: $($script:Runtime) has $megabytes MB of memory; large files load more reliably with $MinMemoryMb MB or more."
    }
}

function Test-DataDir {
    if (-not (Test-Path -LiteralPath $DataDir -PathType Container)) {
        Fail "Data folder not found: $DataDir" @("Create it and add FOCUS .parquet files, or set LENS_DATA_DIR.")
    }
    $count = @(Get-ChildItem -LiteralPath $DataDir -Filter *.parquet -File -Recurse).Count
    if ($count -eq 0) {
        Say "warning: no .parquet files in $DataDir. The app will start empty."
        Say "         Add a folder of Parquet files there, or run: scripts\lens.ps1 demo"
    } else {
        Say "found $count Parquet file(s) in $DataDir"
    }
}

function Test-Running { return (Read-Runtime @("inspect", "-f", "{{.State.Running}}", $Container)) -eq "true" }
function Test-Image { return Invoke-Quiet @("image", "inspect", $Image) }

function Test-Port {
    if ($Port -notmatch '^\d+$') { Fail "LENS_PORT must be a number, got '$Port'." }
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect("127.0.0.1", [int]$Port)
        $inUse = $true
    } catch {
        $inUse = $false
    } finally {
        $client.Close()
    }
    if ($inUse) {
        Fail "Port $Port is already in use." @("Stop the program using it, or pick another port: `$env:LENS_PORT = '8700'")
    }
}

function Build-Image {
    if (-not (Test-Path -LiteralPath (Join-Path $Root "Dockerfile"))) {
        Fail "Dockerfile not found in $Root. Run this script from a complete checkout."
    }
    Say "building the image (the first build downloads about 1 GB and takes a few minutes)"
    & $script:Runtime build -t $Image $Root
    if ($LASTEXITCODE -ne 0) { Fail "The image build failed." @("Check your internet connection and the output above.") }
}

function Wait-Healthy {
    $probe = "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/health', timeout=2)"
    foreach ($attempt in 1..90) {
        if (-not (Test-Running)) {
            & $script:Runtime logs --tail 30 $Container
            Fail "FOCUS Lens stopped during startup. The last log lines are shown above."
        }
        if (Invoke-Quiet @("exec", $Container, "/opt/venv/bin/python", "-c", $probe)) { return }
        Start-Sleep -Seconds 1
    }
    Fail "FOCUS Lens did not become ready within 90 seconds." @("See what happened with: scripts\lens.ps1 logs")
}

function Start-Lens {
    Test-Memory
    Test-DataDir
    if (Test-Running) {
        $rescan = "import urllib.request; urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/api/rescan', method='POST'), timeout=5)"
        Invoke-Quiet @("exec", $Container, "/opt/venv/bin/python", "-c", $rescan) | Out-Null
        Say "already running at http://localhost:$Port; rescanning the data folder for new files"
        return
    }
    Invoke-Quiet @("rm", "-f", $Container) | Out-Null
    Test-Port
    if (-not (Test-Image)) { Build-Image }
    $mount = (Resolve-Path -LiteralPath $DataDir).Path + ":/data:ro"
    $started = Invoke-Quiet @("run", "-d", "--name", $Container, "-p", "127.0.0.1:${Port}:8080",
        "-v", $mount, "-v", "${Volume}:/var/lib/postgresql/data", $Image)
    if (-not $started) { Fail "The container could not be started." }
    Say "starting"
    Wait-Healthy
    Say "ready at http://localhost:$Port"
    Say "files are validated and loaded in the background; the page shows progress"
}

function Stop-Lens {
    if (Invoke-Quiet @("rm", "-f", $Container)) { Say "stopped" } else { Say "not running" }
}

function Show-Status {
    if (-not (Test-Running)) {
        Say "not running"
        return
    }
    Say "running at http://localhost:$Port"
    & $script:Runtime exec $Container psql -U lens -d lens -c "SELECT dataset, name AS file, status, coalesce(step, error, '') AS detail, row_count AS rows, to_char(loaded_at, 'YYYY-MM-DD HH24:MI') AS loaded FROM lens.files ORDER BY dataset, name"
}

function Reset-Lens {
    $answer = Read-Host "focus-lens: this deletes all loaded data (your .parquet files are not touched). Continue? [y/N]"
    if ($answer -notin @("y", "Y", "yes", "YES")) {
        Say "cancelled"
        return
    }
    Invoke-Quiet @("rm", "-f", $Container) | Out-Null
    Invoke-Quiet @("volume", "rm", "-f", $Volume) | Out-Null
    Say "loaded data deleted; run 'scripts\lens.ps1 start' to load the files again"
}

function Copy-Samples {
    $samples = Join-Path $Root "samples"
    if (-not (Test-Path -LiteralPath $samples -PathType Container)) {
        Fail "The samples folder is missing from $Root. Run this script from a complete checkout."
    }
    if (-not (Test-Path -LiteralPath $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
    foreach ($source in Get-ChildItem -LiteralPath $samples -Directory) {
        $target = Join-Path $DataDir $source.Name
        if (Test-Path -LiteralPath $target) {
            Say "$($source.Name) already present"
            continue
        }
        New-Item -ItemType Directory -Path $target | Out-Null
        Copy-Item -Path (Join-Path $source.FullName "*.parquet") -Destination $target
        Say "added sample dataset $($source.Name)"
    }
}

function Get-Demo {
    Copy-Samples
    $folder = Join-Path $DataDir $DemoDataset
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    foreach ($file in $DemoFiles) {
        $target = Join-Path $folder $file
        if ((Test-Path -LiteralPath $target) -and (Get-Item -LiteralPath $target).Length -gt 0) {
            Say "$file already present"
            continue
        }
        Say "downloading $file"
        try {
            Invoke-WebRequest -Uri "$DemoUrl/$file" -OutFile "$target.part" -UseBasicParsing
        } catch {
            Remove-Item -LiteralPath "$target.part" -ErrorAction SilentlyContinue
            Fail "Could not download $file from $DemoUrl" @("Check your internet connection, or set LENS_DEMO_URL.")
        }
        Move-Item -LiteralPath "$target.part" -Destination $target -Force
    }
    Start-Lens
}

function Invoke-Tests {
    if (-not (Test-Image)) { Build-Image }
    & $script:Runtime run --rm --entrypoint /opt/venv/bin/python $Image -m pytest -q /app/tests
    exit $LASTEXITCODE
}

if ($Command -in @("help", "-h", "--help")) {
    Show-Usage
    exit 0
}
if ($Command -notin $Commands) {
    Show-Usage
    Fail "Unknown command: $Command"
}

Find-Runtime
switch ($Command) {
    "start"   { Start-Lens }
    "stop"    { Stop-Lens }
    "restart" { Stop-Lens; Start-Lens }
    "rebuild" { Stop-Lens; Build-Image; Start-Lens }
    "status"  { Show-Status }
    "logs"    { if (-not (Test-Running)) { Fail "FOCUS Lens is not running." }; & $script:Runtime logs -f $Container }
    "reset"   { Reset-Lens }
    "samples" { Copy-Samples; Start-Lens }
    "demo"    { Get-Demo }
    "test"    { Invoke-Tests }
}
