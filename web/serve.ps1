# 链板报价 · 网页版 —— 本地起服务（手机同 Wi-Fi 可访问）
# 由「启动.bat」调用

$ErrorActionPreference = "Continue"
$port = 8765
$dir = $PSScriptRoot
Set-Location $dir

Write-Host "=============================================="
Write-Host "  链板报价 · 网页版"
Write-Host "=============================================="
Write-Host ""

# 只认真实内网地址（本机还有 169.254 的虚拟网卡，手机连不上）
$lan = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue).IPAddress |
    Where-Object { $_ -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } |
    Select-Object -First 1

$busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($busy) {
    Write-Host ("端口 {0} 已被占用（PID {1}），可能已经开着一个了。" -f $port, $busy.OwningProcess)
    Write-Host ("直接打开: http://127.0.0.1:{0}/" -f $port)
    Read-Host "按回车关闭"
    exit 1
}

Write-Host ("  本机浏览器:       http://127.0.0.1:{0}/" -f $port)
if ($lan) {
    Write-Host ("  手机(同一 Wi-Fi):  http://{0}:{1}/" -f $lan, $port)
} else {
    Write-Host "  手机访问: 没找到局域网地址，请确认已连 Wi-Fi"
}
Write-Host ""
Write-Host "  按任意键停止服务"
Write-Host ""

$py = Start-Process -FilePath "python" `
    -ArgumentList @("-m", "http.server", "$port", "--bind", "0.0.0.0", "--directory", $dir) `
    -PassThru -NoNewWindow

Start-Sleep -Milliseconds 900
Start-Process ("http://127.0.0.1:{0}/" -f $port)

try {
    $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
} catch {
    Wait-Process -Id $py.Id -ErrorAction SilentlyContinue
}
Stop-Process -Id $py.Id -Force -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "服务已停止。"