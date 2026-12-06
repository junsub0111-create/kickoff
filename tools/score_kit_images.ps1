# Scores candidate kit images to guess whether they are "garment-only product shots" (dev tool, Windows PowerShell 5.1).
# ASCII only on purpose: PowerShell 5.1 misreads UTF-8 files without BOM.
#   ringStd : std-dev of luminance on the image border ring (small = uniform background)
#   ringMean: mean luminance of the border ring (large = light background)
#   symDiff : mean abs difference between the image and its left-right mirror (small = symmetric,
#             garment-only shots are symmetric; on-player and collage shots are not)
# Run:  powershell -NoProfile -File tools/score_kit_images.ps1   Output: tools/source/kit_candidates/_scores.json
Add-Type -AssemblyName System.Drawing
$root = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\source\kit_candidates'
$res = [ordered]@{}
foreach ($dir in Get-ChildItem $root -Directory) {
  foreach ($f in Get-ChildItem $dir.FullName -File | Where-Object { $_.Extension -match '^\.(jpg|jpeg|png)$' }) {
    try {
      $img = [System.Drawing.Image]::FromFile($f.FullName)
      $w = $img.Width; $h = $img.Height
      $bmp = New-Object System.Drawing.Bitmap 32, 32
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = 'HighQualityBilinear'
      $g.DrawImage($img, 0, 0, 32, 32)
      $g.Dispose(); $img.Dispose()
      $lum = New-Object 'double[]' 1024
      for ($y = 0; $y -lt 32; $y++) {
        for ($x = 0; $x -lt 32; $x++) {
          $c = $bmp.GetPixel($x, $y)
          $lum[$y * 32 + $x] = 0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B
        }
      }
      $bmp.Dispose()
      $ring = New-Object System.Collections.Generic.List[double]
      for ($i = 0; $i -lt 32; $i++) {
        foreach ($k in @(0, 1, 30, 31)) {
          $ring.Add($lum[$k * 32 + $i])
          $ring.Add($lum[$i * 32 + $k])
        }
      }
      $m = ($ring | Measure-Object -Average).Average
      $v = 0.0
      foreach ($r in $ring) { $v += ($r - $m) * ($r - $m) }
      $std = [Math]::Sqrt($v / $ring.Count)
      $d = 0.0; $n = 0
      for ($y = 0; $y -lt 32; $y++) {
        for ($x = 0; $x -lt 16; $x++) {
          $d += [Math]::Abs($lum[$y * 32 + $x] - $lum[$y * 32 + (31 - $x)])
          $n++
        }
      }
      $res["$($dir.Name)/$($f.Name)"] = [ordered]@{ w = $w; h = $h; ringStd = [Math]::Round($std, 1); ringMean = [Math]::Round($m, 1); symDiff = [Math]::Round($d / $n, 1) }
    } catch { Write-Host ("skipped: " + $f.FullName) }
  }
}
$res | ConvertTo-Json -Depth 4 | Out-File -Encoding utf8 (Join-Path $root '_scores.json')
Write-Host ("scored images: " + $res.Count)
