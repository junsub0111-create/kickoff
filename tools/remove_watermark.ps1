# Removes the "WWW.FOOTYHEADLINES.COM" watermark from kit photos in assets/kits (dev tool, Windows PowerShell 5.1).
# ASCII only on purpose: PowerShell 5.1 misreads UTF-8 files without BOM.
# How: the watermark is a thin grey text in the top-right corner on a plain light background.
#   1. region R = x from 58% to 100% of the width, y from 0 to 5.8% of the height
#   2. background colour = median of a small patch in the top-left corner
#   3. if R contains a few dark/different pixels (the text) and not many (not a shirt), paint R with the background colour
# Photos without the watermark (nothing found in R) are left untouched.
# WebP files are decoded with WPF when the Windows WebP codec is installed, and saved back as PNG.
# Run:  powershell -NoProfile -File tools/remove_watermark.ps1
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName PresentationCore
$root = Join-Path (Split-Path -Parent $PSScriptRoot) 'assets\kits'
$done = 0; $skipped = 0; $webpFail = New-Object System.Collections.Generic.List[string]

function Load-Bitmap([string]$path) {
  if ($path -match '\.webp$') {
    $dec = [System.Windows.Media.Imaging.BitmapDecoder]::Create([Uri]$path, 'PreservePixelFormat', 'OnLoad')
    $frame = $dec.Frames[0]
    $conv = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap($frame, [System.Windows.Media.PixelFormats]::Bgra32, $null, 0)
    $w = $conv.PixelWidth; $h = $conv.PixelHeight
    $stride = $w * 4
    $buf = New-Object 'byte[]' ($stride * $h)
    $conv.CopyPixels($buf, $stride, 0)
    $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
    $data = $bmp.LockBits($rect, 'WriteOnly', $bmp.PixelFormat)
    [System.Runtime.InteropServices.Marshal]::Copy($buf, 0, $data.Scan0, $buf.Length)
    $bmp.UnlockBits($data)
    return $bmp
  }
  $fs = [System.IO.File]::OpenRead($path)
  try { $img = [System.Drawing.Image]::FromStream($fs) ; $bmp = New-Object System.Drawing.Bitmap $img } finally { $fs.Dispose() }
  return $bmp
}

foreach ($f in Get-ChildItem $root -Recurse -File | Where-Object { $_.Name -like '2026-27-*' -and $_.Extension -match '^\.(jpg|jpeg|png|webp)$' }) {
  try {
    $bmp = Load-Bitmap $f.FullName
  } catch {
    $webpFail.Add($f.FullName.Substring($root.Length + 1)); continue
  }
  $w = $bmp.Width; $h = $bmp.Height
  # background colour: median of the top-left corner patch
  $rs = @(); $gs = @(); $bs = @()
  for ($y = 0; $y -lt [Math]::Min(10, $h); $y++) { for ($x = 0; $x -lt [Math]::Min(10, $w); $x++) {
    $c = $bmp.GetPixel($x, $y); $rs += $c.R; $gs += $c.G; $bs += $c.B } }
  $r0 = ($rs | Sort-Object)[[int]($rs.Count / 2)]; $g0 = ($gs | Sort-Object)[[int]($gs.Count / 2)]; $b0 = ($bs | Sort-Object)[[int]($bs.Count / 2)]
  # find grey-ish pixels that differ from the background in the top-right band (x >= 45%, y < 4.5%)
  # (the watermark sits in y 2-4% in these photos; the shirt itself starts lower, at about 5-6%)
  $sx = [int]($w * 0.45); $sy = [Math]::Max(8, [int]($h * 0.045))
  $minX = 999999; $minY = 999999; $maxX = -1; $maxY = -1; $cnt = 0
  for ($y = 0; $y -lt $sy; $y++) { for ($x = $sx; $x -lt $w; $x++) {
    $c = $bmp.GetPixel($x, $y)
    $d = [Math]::Abs($c.R - $r0) + [Math]::Abs($c.G - $g0) + [Math]::Abs($c.B - $b0)
    $mx = [Math]::Max($c.R, [Math]::Max($c.G, $c.B)); $mn = [Math]::Min($c.R, [Math]::Min($c.G, $c.B))
    if ($d -gt 60 -and ($mx - $mn) -lt 40) {
      $cnt++
      if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
    } } }
  # The watermark is one thin text line: wide (22-45% of the width), short (<= 5% of the height),
  # touching the top and ending near the right edge. A shirt corner or collar does not look like that.
  $bw = $maxX - $minX + 1; $bh = $maxY - $minY + 1
  $isMark = ($cnt -ge [int](0.0005 * $w * $h)) -and ($bw -ge $w * 0.22) -and ($bw -le $w * 0.45) -and ($bh -le $h * 0.05) -and ($minY -le $h * 0.02) -and ($maxX -ge $w * 0.93) -and (($r0 + $g0 + $b0) -ge 600)
  if (-not $isMark) { $bmp.Dispose(); $skipped++; continue }
  $col = [System.Drawing.Color]::FromArgb(255, $r0, $g0, $b0)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $brush = New-Object System.Drawing.SolidBrush $col
  $g.FillRectangle($brush, [Math]::Max(0, $minX - 4), 0, $w - [Math]::Max(0, $minX - 4), [Math]::Min($h, $maxY + 5))
  $g.Dispose(); $brush.Dispose()
  $out = $f.FullName
  if ($f.Extension -eq '.webp') { $out = [System.IO.Path]::ChangeExtension($f.FullName, '.png') }
  $tmp = $out + '.tmp'
  if ($out -match '\.(jpg|jpeg)$') {
    $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 95L
    $bmp.Save($tmp, $enc, $ep)
  } else { $bmp.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) }
  $bmp.Dispose()
  Move-Item $tmp $out -Force
  if ($f.Extension -eq '.webp') { Remove-Item $f.FullName }
  $done++
  Write-Host ("cleaned: " + $f.FullName.Substring($root.Length + 1))
}
Write-Host ("cleaned " + $done + ", untouched " + $skipped)
if ($webpFail.Count -gt 0) { Write-Host ("could not decode (webp codec missing?): " + ($webpFail -join ', ')) }
