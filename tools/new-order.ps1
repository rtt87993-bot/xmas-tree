<#
.SYNOPSIS
    一键生成一单客户页面：建目录、压图、写配置、输出链接。

.EXAMPLE
    .\tools\new-order.ps1 -To "小雨" -Subtitle "在一起的第 3 年" -Photos "D:\订单\小雨\*.jpg"

.EXAMPLE
    .\tools\new-order.ps1 -To "阿哲" -Title "生日快乐" -Photos "D:\订单\阿哲\"
#>
param(
    [Parameter(Mandatory = $true)][string]$To,
    [string]$Subtitle = '',
    [string]$Title = '',
    [string]$Photos = '',
    [int]$MaxSide = 900
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$clientRoot = Join-Path $root 'clients'

# 订单编号：月日 + 4 位随机
$rand = -join (1..4 | ForEach-Object { 'abcdefghijkmnpqrstuvwxyz23456789'[(Get-Random -Maximum 32)] })
$code = (Get-Date -Format 'MMdd') + '-' + $rand
$dir = Join-Path $clientRoot $code
New-Item -ItemType Directory -Force -Path $dir | Out-Null

if (-not $Title) { $Title = "给 $To 的圣诞树" }

# ---- 照片：等比缩到长边 $MaxSide，转 JPEG，避免手机原图把仓库撑爆
$names = @()
if ($Photos) {
    $files = Get-ChildItem -Path $Photos -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -match '^\.(jpe?g|png|webp|bmp)$' }

    if (-not $files) {
        Write-Warning "没找到可用图片（支持 jpg/png/webp/bmp，HEIC 请先转格式）：$Photos"
    }

    Add-Type -AssemblyName System.Drawing
    $i = 0
    foreach ($f in $files) {
        $i++
        $out = Join-Path $dir "p$i.jpg"
        try {
            $img = [System.Drawing.Image]::FromFile($f.FullName)
            $scale = [Math]::Min(1.0, $MaxSide / [Math]::Max($img.Width, $img.Height))
            $w = [int][Math]::Round($img.Width * $scale)
            $h = [int][Math]::Round($img.Height * $scale)
            $bmp = New-Object System.Drawing.Bitmap $w, $h
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.DrawImage($img, 0, 0, $w, $h)
            $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Jpeg)
            $g.Dispose(); $bmp.Dispose(); $img.Dispose()
            $names += "p$i.jpg"
        }
        catch {
            Write-Warning "跳过无法读取的图片：$($f.Name)"
        }
    }
    Write-Host "照片：$($names.Count) 张，已压到长边 $MaxSide px" -ForegroundColor Green
}

# ---- 写配置（UTF-8 无 BOM，JSON 必须是这个编码）
$obj = [ordered]@{
    title    = $Title
    subtitle = $Subtitle
    photos   = $names
}
$json = $obj | ConvertTo-Json -Depth 4
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $dir 'data.json'), $json, $utf8)

# ---- 汇报
$size = [Math]::Round(((Get-ChildItem $dir -File | Measure-Object Length -Sum).Sum / 1MB), 2)
Write-Host ''
Write-Host "订单目录：$dir" -ForegroundColor Cyan
Write-Host "占用体积：$size MB"
Write-Host ''
Write-Host '交付链接（传完 GitHub 后生效）：' -ForegroundColor Yellow
Write-Host "  https://rtt87993-bot.github.io/xmas-tree/?c=$code" -ForegroundColor White
Write-Host ''
Write-Host "下一步：把 clients\$code\ 整个文件夹拖进 GitHub 的 Upload files" -ForegroundColor Yellow
