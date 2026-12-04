$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backendDir = Join-Path $projectRoot 'feynman-platform-backend'
$desktopExe = Join-Path $projectRoot 'feynman-platform-frontend\release\Feynman-Learning-1.0.0-x64.exe'
$runtimeDir = Join-Path $projectRoot '.runtime'
$ownedBackend = $null
try {
    if (-not (Test-Path -LiteralPath $desktopExe)) { throw '未找到桌面程序。请在前端目录执行 npm run electron:build。' }
    $nodePath = (Get-Command node -ErrorAction Stop).Source
    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
    $existing = $null
    try { $existing = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2 } catch {}
    if ($existing -and $existing.service -eq 'feynman-platform-15th' -and $existing.database -eq 'connected') {
        Write-Host '正在使用已启动的第十五课后端。'
    } else {
        $ownedBackend = Start-Process -FilePath $nodePath -ArgumentList 'index.js' -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeDir 'backend.stdout.log') -RedirectStandardError (Join-Path $runtimeDir 'backend.stderr.log')
        $ready = $false
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            if ($ownedBackend.HasExited) { throw '后端启动失败，请查看 .runtime\backend.stderr.log。若 3000 端口被前一课占用，请先关闭旧服务。' }
            try {
                $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 1
                if ($health.service -eq 'feynman-platform-15th' -and $health.database -eq 'connected') { $ready = $true; break }
            } catch {}
            Start-Sleep -Seconds 1
        }
        if (-not $ready) { throw '后端尚未就绪，请检查 .env、数据库白名单和 DNS，详见 README.md。' }
    }
    $desktop = Start-Process -FilePath $desktopExe -WorkingDirectory $projectRoot -PassThru
    $desktop.WaitForExit()
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    Read-Host '按 Enter 关闭'
    exit 1
} finally {
    if ($ownedBackend -and -not $ownedBackend.HasExited) { Stop-Process -Id $ownedBackend.Id }
}
