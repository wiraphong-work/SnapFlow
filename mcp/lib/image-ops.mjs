import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function runPowerShellScript(scriptText, args = []) {
  const tmpFile = path.join(os.tmpdir(), `snapflow_mcp_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`);
  // UTF-8 with BOM ensures Windows PowerShell 5.1 parses Thai string literals cleanly
  fs.writeFileSync(tmpFile, '\uFEFF' + scriptText, 'utf8');
  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpFile, ...args],
      { maxBuffer: 20 * 1024 * 1024, windowsHide: true }
    );
    return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { }
  }
}

/**
 * Redact sensitive regions in a PNG image using Windows .NET System.Drawing.
 * Supports:
 *  - mode: 'solid' (irreversible opaque mask), 'pixelate' (mosaic blocks), 'blur' (heavy box blur)
 *  - coordinates in pixels OR normalized 0..1 when normalized=true
 */
export async function redactImageFile(inputPath, outputPath, regions = []) {
  if (!Array.isArray(regions) || regions.length === 0) {
    throw new Error('At least one redaction region is required.');
  }

  const payloadFile = path.join(os.tmpdir(), `snapflow_redact_${Date.now()}.json`);
  fs.writeFileSync(payloadFile, JSON.stringify({ inputPath, outputPath, regions }), 'utf8');

  const psScript = `
param([string]$PayloadPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$cfg = Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json
$srcImg = [System.Drawing.Image]::FromFile($cfg.inputPath)
$bmp = New-Object System.Drawing.Bitmap($srcImg.Width, $srcImg.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($srcImg, 0, 0, $srcImg.Width, $srcImg.Height)
$srcImg.Dispose()

$W = $bmp.Width
$H = $bmp.Height

foreach ($r in $cfg.regions) {
  $isNorm = [bool]$r.normalized
  if (-not $isNorm -and $r.width -le 1 -and $r.height -le 1 -and $r.x -le 1 -and $r.y -le 1) {
    $isNorm = $true
  }
  $rx = [int][Math]::Round($(if ($isNorm) { $r.x * $W } else { $r.x }))
  $ry = [int][Math]::Round($(if ($isNorm) { $r.y * $H } else { $r.y }))
  $rw = [int][Math]::Round($(if ($isNorm) { $r.width * $W } else { $r.width }))
  $rh = [int][Math]::Round($(if ($isNorm) { $r.height * $H } else { $r.height }))

  $rx = [Math]::Max(0, [Math]::Min($W - 1, $rx))
  $ry = [Math]::Max(0, [Math]::Min($H - 1, $ry))
  $rw = [Math]::Max(1, [Math]::Min($W - $rx, $rw))
  $rh = [Math]::Max(1, [Math]::Min($H - $ry, $rh))

  $mode = if ($r.mode) { "$($r.mode)".ToLower() } else { 'solid' }

  if ($mode -eq 'pixelate' -or $mode -eq 'blur') {
    $blockSize = if ($mode -eq 'blur') { 18 } else { 14 }
    if ($r.strength -and [int]$r.strength -gt 2) { $blockSize = [int]$r.strength }
    for ($by = $ry; $by -lt ($ry + $rh); $by += $blockSize) {
      $bh = [Math]::Min($blockSize, ($ry + $rh) - $by)
      for ($bx = $rx; $bx -lt ($rx + $rw); $bx += $blockSize) {
        $bw = [Math]::Min($blockSize, ($rx + $rw) - $bx)
        $rSum = 0; $gSum = 0; $bSum = 0; $cnt = 0
        $stepY = [Math]::Max(1, [int]($bh / 4))
        $stepX = [Math]::Max(1, [int]($bw / 4))
        for ($py = $by; $py -lt ($by + $bh); $py += $stepY) {
          for ($px = $bx; $px -lt ($bx + $bw); $px += $stepX) {
            $c = $bmp.GetPixel($px, $py)
            $rSum += $c.R; $gSum += $c.G; $bSum += $c.B; $cnt++
          }
        }
        if ($cnt -gt 0) {
          $avg = [System.Drawing.Color]::FromArgb(255, [int]($rSum / $cnt), [int]($gSum / $cnt), [int]($bSum / $cnt))
          $brush = New-Object System.Drawing.SolidBrush($avg)
          $g.FillRectangle($brush, $bx, $by, $bw, $bh)
          $brush.Dispose()
        }
      }
    }
  } else {
    $hex = if ($r.color) { "$($r.color)" } else { '#0F172A' }
    try {
      $col = [System.Drawing.ColorTranslator]::FromHtml($hex)
    } catch {
      $col = [System.Drawing.Color]::FromArgb(255, 15, 23, 42)
    }
    $brush = New-Object System.Drawing.SolidBrush($col)
    $g.FillRectangle($brush, $rx, $ry, $rw, $rh)
    $brush.Dispose()
    if ($r.label) {
      $font = New-Object System.Drawing.Font('Segoe UI', [Math]::Max(9, [Math]::Min(16, [int]($rh * 0.42))), [System.Drawing.FontStyle]::Bold)
      $txtBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 248, 250, 252))
      $sf = New-Object System.Drawing.StringFormat
      $sf.Alignment = [System.Drawing.StringAlignment]::Center
      $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
      $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
      $g.DrawString("$($r.label)", $font, $txtBrush, (New-Object System.Drawing.RectangleF($rx, $ry, $rw, $rh)), $sf)
      $font.Dispose(); $txtBrush.Dispose(); $sf.Dispose()
    }
  }
}

$g.Dispose()
$bmp.Save($cfg.outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$outW = $bmp.Width; $outH = $bmp.Height
$bmp.Dispose()
Write-Output "$outW,$outH"
`;

  try {
    const { stdout } = await runPowerShellScript(psScript, [payloadFile]);
    const [w, h] = stdout.split(',').map((n) => parseInt(n, 10) || 0);
    return { outputPath, width: w, height: h };
  } finally {
    try { fs.unlinkSync(payloadFile); } catch { }
  }
}

/**
 * Render a clean, crisp Thai+English Floating Sticky Note / Cheat Sheet card to PNG Data URL.
 */
export async function renderNoteCardPng({ title = 'SnapFlow Note', items = [], footer = '', theme = 'blue', width = 420 }) {
  const payloadFile = path.join(os.tmpdir(), `snapflow_note_${Date.now()}.json`);
  const outPng = path.join(os.tmpdir(), `snapflow_note_${Date.now()}.png`);
  fs.writeFileSync(payloadFile, JSON.stringify({ title, items, footer, theme, width, outPng }), 'utf8');

  const psScript = `
param([string]$PayloadPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$cfg = Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json
$W = [Math]::Max(300, [Math]::Min(720, [int]$cfg.width))
$pad = 20
$innerW = $W - ($pad * 2)

$themes = @{
  blue  = @{ accent = '#0066FF'; bg = '#FFFFFF'; headerBg = '#EFF6FF'; border = '#BFDBFE'; title = '#1E3A8A' }
  amber = @{ accent = '#D97706'; bg = '#FFFBEB'; headerBg = '#FEF3C7'; border = '#FCD34D'; title = '#92400E' }
  green = @{ accent = '#059669'; bg = '#FFFFFF'; headerBg = '#ECFDF5'; border = '#A7F3D0'; title = '#065F46' }
  rose  = @{ accent = '#E11D48'; bg = '#FFFFFF'; headerBg = '#FFF1F2'; border = '#FECDD3'; title = '#881337' }
  slate = @{ accent = '#334155'; bg = '#FFFFFF'; headerBg = '#F1F5F9'; border = '#CBD5E1'; title = '#0F172A' }
}
$tKey = if ($cfg.theme -and $themes.ContainsKey("$($cfg.theme)")) { "$($cfg.theme)" } else { 'blue' }
$th = $themes[$tKey]

$fontTitle = New-Object System.Drawing.Font('Leelawadee UI', 13, [System.Drawing.FontStyle]::Bold)
$fontBody  = New-Object System.Drawing.Font('Leelawadee UI', 10.5, [System.Drawing.FontStyle]::Regular)
$fontFoot  = New-Object System.Drawing.Font('Leelawadee UI', 8.5, [System.Drawing.FontStyle]::Regular)

# Measure total height first
$tmpBmp = New-Object System.Drawing.Bitmap(10, 10)
$mg = [System.Drawing.Graphics]::FromImage($tmpBmp)
$mg.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias

$headerH = 54
$bodyH = 14
$measuredItems = @()
foreach ($rawLine in @($cfg.items)) {
  $line = "$rawLine"
  $sz = $mg.MeasureString($line, $fontBody, ($innerW - 18))
  $lh = [Math]::Max(22, [int][Math]::Ceiling($sz.Height) + 6)
  $measuredItems += [pscustomobject]@{ text = $line; height = $lh }
  $bodyH += $lh + 4
}
if ($measuredItems.Count -eq 0) { $bodyH += 24 }
$footerH = if ($cfg.footer) { 30 } else { 10 }
$H = [Math]::Max(140, $headerH + $bodyH + $footerH + 14)
$mg.Dispose(); $tmpBmp.Dispose()

$bmp = New-Object System.Drawing.Bitmap($W, $H, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.bg))
$headBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.headerBg))
$accentBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.accent))
$titleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.title))
$textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#1E293B'))
$mutedBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#64748B'))
$borderPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml($th.border), 2)

$g.FillRectangle($bgBrush, 0, 0, $W, $H)
$g.FillRectangle($headBrush, 0, 0, $W, $headerH)
$g.FillRectangle($accentBrush, 0, 0, $W, 5)
$g.DrawRectangle($borderPen, 1, 1, $W - 2, $H - 2)

$sfTitle = New-Object System.Drawing.StringFormat
$sfTitle.LineAlignment = [System.Drawing.StringAlignment]::Center
$g.DrawString("$($cfg.title)", $fontTitle, $titleBrush, (New-Object System.Drawing.RectangleF($pad, 6, $innerW, ($headerH - 8))), $sfTitle)

$curY = $headerH + 12
foreach ($it in $measuredItems) {
  $g.FillEllipse($accentBrush, $pad + 2, $curY + 7, 6, 6)
  $rect = New-Object System.Drawing.RectangleF(($pad + 16), $curY, ($innerW - 16), ($it.height + 4))
  $g.DrawString($it.text, $fontBody, $textBrush, $rect)
  $curY += $it.height + 4
}

if ($cfg.footer) {
  $divPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml('#E2E8F0'), 1)
  $g.DrawLine($divPen, $pad, $H - 30, $W - $pad, $H - 30)
  $divPen.Dispose()
  $g.DrawString("$($cfg.footer)", $fontFoot, $mutedBrush, (New-Object System.Drawing.RectangleF($pad, ($H - 24), $innerW, 20)))
}

$bmp.Save($cfg.outPng, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
$fontTitle.Dispose(); $fontBody.Dispose(); $fontFoot.Dispose()
$bgBrush.Dispose(); $headBrush.Dispose(); $accentBrush.Dispose()
$titleBrush.Dispose(); $textBrush.Dispose(); $mutedBrush.Dispose(); $borderPen.Dispose(); $sfTitle.Dispose()

Write-Output "$W,$H"
`;

  try {
    const { stdout } = await runPowerShellScript(psScript, [payloadFile]);
    const [w, h] = stdout.split(',').map((n) => parseInt(n, 10) || 0);
    const buf = fs.readFileSync(outPng);
    return {
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      width: w || width,
      height: h || 240
    };
  } finally {
    try { fs.unlinkSync(payloadFile); } catch { }
    try { fs.unlinkSync(outPng); } catch { }
  }
}

/**
 * Crop a PNG image file to a pixel or normalized (0..1) rectangle.
 */
export async function cropImageFile(inputPath, outputPath, crop) {
  const payloadFile = path.join(os.tmpdir(), `snapflow_crop_${Date.now()}.json`);
  fs.writeFileSync(payloadFile, JSON.stringify({ inputPath, outputPath, crop }), 'utf8');

  const psScript = `
param([string]$PayloadPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$cfg = Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json
$src = [System.Drawing.Image]::FromFile($cfg.inputPath)
$W = $src.Width; $H = $src.Height
$r = $cfg.crop
$isNorm = [bool]$r.normalized
if (-not $isNorm -and $r.width -le 1 -and $r.height -le 1 -and $r.x -le 1 -and $r.y -le 1) { $isNorm = $true }
$rx = [Math]::Max(0, [Math]::Min($W - 1, [int][Math]::Round($(if ($isNorm) { $r.x * $W } else { $r.x }))))
$ry = [Math]::Max(0, [Math]::Min($H - 1, [int][Math]::Round($(if ($isNorm) { $r.y * $H } else { $r.y }))))
$rw = [Math]::Max(1, [Math]::Min($W - $rx, [int][Math]::Round($(if ($isNorm) { $r.width * $W } else { $r.width }))))
$rh = [Math]::Max(1, [Math]::Min($H - $ry, [int][Math]::Round($(if ($isNorm) { $r.height * $H } else { $r.height }))))
$bmp = New-Object System.Drawing.Bitmap($rw, $rh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $rw, $rh)), (New-Object System.Drawing.Rectangle($rx, $ry, $rw, $rh)), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose(); $src.Dispose()
$bmp.Save($cfg.outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output "$rw,$rh"
`;
  try {
    const { stdout } = await runPowerShellScript(psScript, [payloadFile]);
    const [w, h] = stdout.split(',').map((n) => parseInt(n, 10) || 0);
    return { outputPath, width: w, height: h };
  } finally {
    try { fs.unlinkSync(payloadFile); } catch { }
  }
}

/**
 * Draw SnapFlow-style annotations (rect, ellipse, highlight, arrow, step, callout, text, blur/redact)
 * onto a PNG image using Windows .NET System.Drawing (zero dependencies, Thai + English supported!).
 */
export async function annotateImageFile(inputPath, outputPath, annotations = []) {
  if (!Array.isArray(annotations) || annotations.length === 0) {
    throw new Error('At least one annotation is required.');
  }

  const payloadFile = path.join(os.tmpdir(), `snapflow_ann_${Date.now()}.json`);
  fs.writeFileSync(payloadFile, JSON.stringify({ inputPath, outputPath, annotations }), 'utf8');

  const psScript = `
param([string]$PayloadPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$cfg = Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json
$srcImg = [System.Drawing.Image]::FromFile($cfg.inputPath)
$bmp = New-Object System.Drawing.Bitmap($srcImg.Width, $srcImg.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.DrawImage($srcImg, 0, 0, $srcImg.Width, $srcImg.Height)
$srcImg.Dispose()

$W = [double]$bmp.Width
$H = [double]$bmp.Height

function Parse-HexColor([string]$hex, [int]$alpha = 255, [string]$fallback = '#EF4444') {
  $h = if ($hex) { $hex } else { $fallback }
  try {
    $c = [System.Drawing.ColorTranslator]::FromHtml($h)
    return [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
  } catch {
    $c = [System.Drawing.ColorTranslator]::FromHtml($fallback)
    return [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
  }
}

function Scale-X($val, [bool]$norm) { return [float]$(if ($norm) { ([double]$val) * $W } else { [double]$val }) }
function Scale-Y($val, [bool]$norm) { return [float]$(if ($norm) { ([double]$val) * $H } else { [double]$val }) }

foreach ($a in $cfg.annotations) {
  $type = if ($a.type) { "$($a.type)".ToLower() } else { 'rect' }
  $isNorm = [bool]$a.normalized
  if (-not $isNorm) {
    $probeVals = @()
    if ($null -ne $a.x) { $probeVals += [double]$a.x }
    if ($null -ne $a.y) { $probeVals += [double]$a.y }
    if ($null -ne $a.width) { $probeVals += [double]$a.width }
    if ($null -ne $a.height) { $probeVals += [double]$a.height }
    if ($null -ne $a.x1) { $probeVals += [double]$a.x1 }
    if ($null -ne $a.y1) { $probeVals += [double]$a.y1 }
    if ($null -ne $a.x2) { $probeVals += [double]$a.x2 }
    if ($null -ne $a.y2) { $probeVals += [double]$a.y2 }
    if ($probeVals.Count -gt 0 -and ($probeVals | Where-Object { $_ -gt 1.0 }).Count -eq 0) {
      $isNorm = $true
    }
  }

  $strokeW = if ($a.strokeWidth) { [float]$a.strokeWidth } else { 4.0 }
  $col = Parse-HexColor $a.color 255 '#EF4444'

  if ($type -eq 'rect' -or $type -eq 'box') {
    $rx = Scale-X $a.x $isNorm; $ry = Scale-Y $a.y $isNorm
    $rw = Scale-X $a.width $isNorm; $rh = Scale-Y $a.height $isNorm
    if ($a.fillColor) {
      $fillCol = Parse-HexColor $a.fillColor 60 '#EF4444'
      $fb = New-Object System.Drawing.SolidBrush($fillCol)
      $g.FillRectangle($fb, $rx, $ry, $rw, $rh)
      $fb.Dispose()
    }
    $pen = New-Object System.Drawing.Pen($col, $strokeW)
    $g.DrawRectangle($pen, $rx, $ry, $rw, $rh)
    $pen.Dispose()
    if ($a.label) {
      $lf = New-Object System.Drawing.Font('Leelawadee UI', 11, [System.Drawing.FontStyle]::Bold)
      $lsz = $g.MeasureString("$($a.label)", $lf)
      $lbw = [float]($lsz.Width + 14); $lbh = [float]($lsz.Height + 6)
      $lby = [float][Math]::Max(2, ($ry - $lbh - 2))
      $lbg = New-Object System.Drawing.SolidBrush($col)
      $ltxt = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
      $g.FillRectangle($lbg, $rx, $lby, $lbw, $lbh)
      $g.DrawString("$($a.label)", $lf, $ltxt, [float]($rx + 7), [float]($lby + 3))
      $lf.Dispose(); $lbg.Dispose(); $ltxt.Dispose()
    }
  }
  elseif ($type -eq 'ellipse' -or $type -eq 'circle') {
    $rx = Scale-X $a.x $isNorm; $ry = Scale-Y $a.y $isNorm
    $rw = Scale-X $a.width $isNorm; $rh = Scale-Y $a.height $isNorm
    if ($a.fillColor) {
      $fillCol = Parse-HexColor $a.fillColor 60 '#EF4444'
      $fb = New-Object System.Drawing.SolidBrush($fillCol)
      $g.FillEllipse($fb, $rx, $ry, $rw, $rh)
      $fb.Dispose()
    }
    $pen = New-Object System.Drawing.Pen($col, $strokeW)
    $g.DrawEllipse($pen, $rx, $ry, $rw, $rh)
    $pen.Dispose()
  }
  elseif ($type -eq 'highlight') {
    $rx = Scale-X $a.x $isNorm; $ry = Scale-Y $a.y $isNorm
    $rw = Scale-X $a.width $isNorm; $rh = Scale-Y $a.height $isNorm
    $alpha = if ($a.opacity) { [Math]::Max(20, [Math]::Min(220, [int]([double]$a.opacity * 255))) } else { 96 }
    $hcol = Parse-HexColor $a.color $alpha '#FACC15'
    $hb = New-Object System.Drawing.SolidBrush($hcol)
    $g.FillRectangle($hb, $rx, $ry, $rw, $rh)
    $hb.Dispose()
  }
  elseif ($type -eq 'arrow') {
    $x1 = Scale-X $a.x1 $isNorm; $y1 = Scale-Y $a.y1 $isNorm
    $x2 = Scale-X $a.x2 $isNorm; $y2 = Scale-Y $a.y2 $isNorm
    $angle = [Math]::Atan2(($y2 - $y1), ($x2 - $x1))
    $headLen = [float][Math]::Max(14, ($strokeW * 3.8))
    $headAng = [Math]::PI / 6.5
    $shaftEndX = [float]($x2 - ($headLen * 0.65) * [Math]::Cos($angle))
    $shaftEndY = [float]($y2 - ($headLen * 0.65) * [Math]::Sin($angle))
    $pen = New-Object System.Drawing.Pen($col, $strokeW)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Flat
    $g.DrawLine($pen, $x1, $y1, $shaftEndX, $shaftEndY)
    $pen.Dispose()
    $p1 = New-Object System.Drawing.PointF($x2, $y2)
    $p2 = New-Object System.Drawing.PointF([float]($x2 - $headLen * [Math]::Cos($angle - $headAng)), [float]($y2 - $headLen * [Math]::Sin($angle - $headAng)))
    $p3 = New-Object System.Drawing.PointF([float]($x2 - $headLen * [Math]::Cos($angle + $headAng)), [float]($y2 - $headLen * [Math]::Sin($angle + $headAng)))
    $ab = New-Object System.Drawing.SolidBrush($col)
    $g.FillPolygon($ab, [System.Drawing.PointF[]]@($p1, $p2, $p3))
    $ab.Dispose()
  }
  elseif ($type -eq 'step') {
    $cx = Scale-X $a.x $isNorm; $cy = Scale-Y $a.y $isNorm
    $rad = if ($a.radius) { [float]$a.radius } else { 18.0 }
    $num = if ($null -ne $a.number) { "$($a.number)" } else { '1' }
    $wb = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $cb = New-Object System.Drawing.SolidBrush($col)
    $g.FillEllipse($wb, ($cx - $rad - 2.5), ($cy - $rad - 2.5), (($rad + 2.5) * 2), (($rad + 2.5) * 2))
    $g.FillEllipse($cb, ($cx - $rad), ($cy - $rad), ($rad * 2), ($rad * 2))
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $fnt = New-Object System.Drawing.Font('Segoe UI', [float][Math]::Max(10, ($rad * 0.72)), [System.Drawing.FontStyle]::Bold)
    $g.DrawString($num, $fnt, $wb, (New-Object System.Drawing.RectangleF(($cx - $rad), ($cy - $rad), ($rad * 2), ($rad * 2))), $sf)
    $wb.Dispose(); $cb.Dispose(); $sf.Dispose(); $fnt.Dispose()
  }
  elseif ($type -eq 'callout') {
    $bx = Scale-X $a.x $isNorm; $by = Scale-Y $a.y $isNorm
    $bw = if ($a.width) { Scale-X $a.width $isNorm } else { 190.0 }
    $bh = if ($a.height) { Scale-Y $a.height $isNorm } else { 46.0 }
    $txt = if ($a.text) { "$($a.text)" } else { 'Note' }
    $fs = if ($a.fontSize) { [float]$a.fontSize } else { 13.0 }
    $cb = New-Object System.Drawing.SolidBrush($col)
    if ($null -ne $a.tailX -and $null -ne $a.tailY) {
      $tx = Scale-X $a.tailX $isNorm; $ty = Scale-Y $a.tailY $isNorm
      $bcx = [float]($bx + $bw / 2); $bcy = [float]($by + $bh / 2)
      $ang = [Math]::Atan2(($ty - $bcy), ($tx - $bcx))
      $px1 = [float]($bcx + 9 * [Math]::Cos($ang + [Math]::PI / 2))
      $py1 = [float]($bcy + 9 * [Math]::Sin($ang + [Math]::PI / 2))
      $px2 = [float]($bcx + 9 * [Math]::Cos($ang - [Math]::PI / 2))
      $py2 = [float]($bcy + 9 * [Math]::Sin($ang - [Math]::PI / 2))
      $g.FillPolygon($cb, [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF($tx, $ty)),
        (New-Object System.Drawing.PointF($px1, $py1)),
        (New-Object System.Drawing.PointF($px2, $py2))
      ))
    }
    $g.FillRectangle($cb, $bx, $by, $bw, $bh)
    $wpen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2)
    $g.DrawRectangle($wpen, $bx, $by, $bw, $bh)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $fnt = New-Object System.Drawing.Font('Leelawadee UI', $fs, [System.Drawing.FontStyle]::Bold)
    $wb = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $g.DrawString($txt, $fnt, $wb, (New-Object System.Drawing.RectangleF(($bx + 6), ($by + 4), ($bw - 12), ($bh - 8))), $sf)
    $cb.Dispose(); $wpen.Dispose(); $sf.Dispose(); $fnt.Dispose(); $wb.Dispose()
  }
  elseif ($type -eq 'text') {
    $tx = Scale-X $a.x $isNorm; $ty = Scale-Y $a.y $isNorm
    $txt = if ($a.text) { "$($a.text)" } else { '' }
    $fs = if ($a.fontSize) { [float]$a.fontSize } else { 16.0 }
    $fnt = New-Object System.Drawing.Font('Leelawadee UI', $fs, [System.Drawing.FontStyle]::Bold)
    if ($a.bgColor) {
      $sz = $g.MeasureString($txt, $fnt)
      $bgc = Parse-HexColor $a.bgColor 235 '#FFFFFF'
      $bgb = New-Object System.Drawing.SolidBrush($bgc)
      $g.FillRectangle($bgb, ($tx - 6), ($ty - 4), ($sz.Width + 12), ($sz.Height + 8))
      $bgb.Dispose()
    }
    $tb = New-Object System.Drawing.SolidBrush($col)
    $g.DrawString($txt, $fnt, $tb, $tx, $ty)
    $fnt.Dispose(); $tb.Dispose()
  }
  elseif ($type -eq 'redact' -or $type -eq 'blur') {
    $rx = [Math]::Max(0, [Math]::Min([int]$W - 1, [int][Math]::Round((Scale-X $a.x $isNorm))))
    $ry = [Math]::Max(0, [Math]::Min([int]$H - 1, [int][Math]::Round((Scale-Y $a.y $isNorm))))
    $rw = [Math]::Max(1, [Math]::Min([int]$W - $rx, [int][Math]::Round((Scale-X $a.width $isNorm))))
    $rh = [Math]::Max(1, [Math]::Min([int]$H - $ry, [int][Math]::Round((Scale-Y $a.height $isNorm))))
    $rmode = if ($a.mode) { "$($a.mode)".ToLower() } else { 'solid' }
    if ($rmode -eq 'pixelate' -or $rmode -eq 'blur') {
      $bs = 14
      for ($by = $ry; $by -lt ($ry + $rh); $by += $bs) {
        $bh = [Math]::Min($bs, ($ry + $rh) - $by)
        for ($bx = $rx; $bx -lt ($rx + $rw); $bx += $bs) {
          $bw = [Math]::Min($bs, ($rx + $rw) - $bx)
          $c = $bmp.GetPixel([Math]::Min([int]$W - 1, $bx + [int]($bw / 2)), [Math]::Min([int]$H - 1, $by + [int]($bh / 2)))
          $pb = New-Object System.Drawing.SolidBrush($c)
          $g.FillRectangle($pb, $bx, $by, $bw, $bh)
          $pb.Dispose()
        }
      }
    } else {
      $sc = Parse-HexColor $a.color 255 '#0F172A'
      $sb = New-Object System.Drawing.SolidBrush($sc)
      $g.FillRectangle($sb, $rx, $ry, $rw, $rh)
      $sb.Dispose()
    }
  }
}

$g.Dispose()
$bmp.Save($cfg.outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$outW = $bmp.Width; $outH = $bmp.Height
$bmp.Dispose()
Write-Output "$outW,$outH"
`;

  try {
    const { stdout } = await runPowerShellScript(psScript, [payloadFile]);
    const [w, h] = stdout.split(',').map((n) => parseInt(n, 10) || 0);
    return { outputPath, width: w, height: h };
  } finally {
    try { fs.unlinkSync(payloadFile); } catch { }
  }
}

/**
 * Extract text offline from an image file using built-in Windows.Media.Ocr.OcrEngine.
 */
export async function runWindowsOcr(imagePath) {
  const psScript = `
param([string]$ImgPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRT($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null

$file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImgPath)) ([Windows.Storage.StorageFile])
$stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
  $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  if ($langs.Count -gt 0) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0]) }
}
if (-not $engine) {
  Write-Output ""
  exit 0
}
$result = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$lines = @($result.Lines | ForEach-Object { $_.Text })
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output ($lines -join [Environment]::NewLine)
`;

  try {
    const { stdout } = await runPowerShellScript(psScript, [imagePath]);
    return stdout || '';
  } catch (err) {
    return `[Windows OCR unavailable: ${err.message}]`;
  }
}
