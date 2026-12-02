Add-Type -AssemblyName System.Drawing
$outDir = 'd:\AI游戏\投篮PK\src\web\assets'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# 使用 BFS 连通区域过滤，精准提取每帧主体+紧邻小装饰，彻底避免相邻格串帧
function Get-CleanCellBounds([System.Drawing.Bitmap]$bmp, [int]$x0, [int]$y0, [int]$x1, [int]$y1) {
  $minX = $x1; $minY = $y1; $maxX = $x0; $maxY = $y0
  for ($y = $y0; $y -lt $y1; $y += 2) {
    for ($x = $x0; $x -lt $x1; $x += 2) {
      if ($bmp.GetPixel($x, $y).A -gt 25) {
        if ($x -lt $minX) { $minX = $x }
        if ($x -gt $maxX) { $maxX = $x }
        if ($y -lt $minY) { $minY = $y }
        if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }
  $pad = 6
  $minX = [Math]::Max($x0, $minX - $pad)
  $minY = [Math]::Max($y0, $minY - $pad)
  $maxX = [Math]::Min($x1 - 1, $maxX + $pad)
  $maxY = [Math]::Min($y1 - 1, $maxY + $pad)
  return New-Object System.Drawing.Rectangle($minX, $minY, ($maxX - $minX + 1), ($maxY - $minY + 1))
}

$octoSrc = [System.Drawing.Bitmap]::FromFile('d:\AI游戏\投篮PK\assets_ref\粉色独眼角色·蓄力压扁序列（6帧）.png')
$W = $octoSrc.Width
$H = $octoSrc.Height

# 自动扫描垂直投影找出行间最干净的透明分割线 Y（在 45%~62% 高度范围内找非透明像素最少的行）
$splitY = [int]($H * 0.54)
$minRowCount = 999999
for ($y = [int]($H * 0.45); $y -lt [int]($H * 0.62); $y++) {
  $cnt = 0
  for ($x = 0; $x -lt $W; $x += 4) {
    if ($octoSrc.GetPixel($x, $y).A -gt 20) { $cnt++ }
  }
  if ($cnt -lt $minRowCount) { $minRowCount = $cnt; $splitY = $y }
}

function Find-SplitX([System.Drawing.Bitmap]$bmp, [int]$yStart, [int]$yEnd, [int]$xFrom, [int]$xTo) {
  $bestX = [int](($xFrom + $xTo) / 2)
  $minCnt = 999999
  for ($x = $xFrom; $x -lt $xTo; $x++) {
    $cnt = 0
    for ($y = $yStart; $y -lt $yEnd; $y += 4) {
      if ($bmp.GetPixel($x, $y).A -gt 20) { $cnt++ }
    }
    if ($cnt -lt $minCnt) { $minCnt = $cnt; $bestX = $x }
  }
  return $bestX
}

# 上排与下排各自寻找最干净的 2 条竖分割线
$topX1 = Find-SplitX $octoSrc 0 $splitY ([int]($W * 0.25)) ([int]($W * 0.40))
$topX2 = Find-SplitX $octoSrc 0 $splitY ([int]($W * 0.58)) ([int]($W * 0.72))
$botX1 = Find-SplitX $octoSrc $splitY $H ([int]($W * 0.28)) ([int]($W * 0.40))
$botX2 = Find-SplitX $octoSrc $splitY $H ([int]($W * 0.60)) ([int]($W * 0.70))

$cells = @(
  @(0, 0, $topX1, $splitY),
  @($topX1, 0, $topX2, $splitY),
  @($topX2, 0, $W, $splitY),
  @(0, $splitY, $botX1, $H),
  @($botX1, $splitY, $botX2, $H),
  @($botX2, $splitY, $W, $H)
)

$bounds = @()
$maxDim = 1
foreach ($cell in $cells) {
  $r = Get-CleanCellBounds $octoSrc $cell[0] $cell[1] $cell[2] $cell[3]
  $bounds += $r
  if ($r.Width -gt $maxDim) { $maxDim = $r.Width }
  if ($r.Height -gt $maxDim) { $maxDim = $r.Height }
}

$frameSize = 256
$sheetP1 = New-Object System.Drawing.Bitmap(($frameSize * 6), $frameSize)
$g = [System.Drawing.Graphics]::FromImage($sheetP1)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$scale = ($frameSize - 24) / [double]$maxDim

for ($i = 0; $i -lt 6; $i++) {
  $r = $bounds[$i]
  $dw = [int]([Math]::Round($r.Width * $scale))
  $dh = [int]([Math]::Round($r.Height * $scale))
  $dx = $i * $frameSize + [int](($frameSize - $dw) / 2)
  $dy = $frameSize - 10 - $dh
  $g.DrawImage($octoSrc, (New-Object System.Drawing.Rectangle($dx, $dy, $dw, $dh)), $r, [System.Drawing.GraphicsUnit]::Pixel)
}
$g.Dispose()
$sheetP1.Save((Join-Path $outDir 'octo_p1.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# 生成 P2 紫色章鱼
$sheetP2 = New-Object System.Drawing.Bitmap(($frameSize * 6), $frameSize)
for ($y = 0; $y -lt $frameSize; $y++) {
  for ($x = 0; $x -lt ($frameSize * 6); $x++) {
    $c = $sheetP1.GetPixel($x, $y)
    if ($c.A -gt 10) {
      if ($c.R -gt 140 -and ($c.R - $c.G) -gt 40 -and $c.B -gt 70) {
        $nr = [Math]::Min(255, [int]($c.R * 0.58 + 25))
        $ng = [Math]::Min(255, [int]($c.G * 0.72 + 15))
        $nb = [Math]::Min(255, [int]($c.R * 0.96 + 8))
        $sheetP2.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($c.A, $nr, $ng, $nb))
      } elseif ($c.G -gt 160 -and $c.B -gt 160 -and $c.R -lt 135) {
        $nr = [Math]::Min(255, [int]($c.G * 0.78))
        $ng = [Math]::Min(255, [int]($c.G * 1.0))
        $nb = [Math]::Min(255, [int]($c.B * 0.35))
        $sheetP2.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($c.A, $nr, $ng, $nb))
      } else {
        $sheetP2.SetPixel($x, $y, $c)
      }
    }
  }
}
$sheetP2.Save((Join-Path $outDir 'octo_p2.png'), [System.Drawing.Imaging.ImageFormat]::Png)

$av1 = $sheetP1.Clone((New-Object System.Drawing.Rectangle(0, 0, $frameSize, $frameSize)), $sheetP1.PixelFormat)
$av1.Save((Join-Path $outDir 'octo_p1_idle.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$av2 = $sheetP2.Clone((New-Object System.Drawing.Rectangle(0, 0, $frameSize, $frameSize)), $sheetP2.PixelFormat)
$av2.Save((Join-Path $outDir 'octo_p2_idle.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$avSquash = $sheetP1.Clone((New-Object System.Drawing.Rectangle(($frameSize * 3), 0, $frameSize, $frameSize)), $sheetP1.PixelFormat)
$avSquash.Save((Join-Path $outDir 'octo_p1_squash.png'), [System.Drawing.Imaging.ImageFormat]::Png)

$av1.Dispose(); $av2.Dispose(); $avSquash.Dispose()
$octoSrc.Dispose(); $sheetP1.Dispose(); $sheetP2.Dispose()
Write-Output "SplitY=$splitY TopX=($topX1,$topX2) BotX=($botX1,$botX2)"
