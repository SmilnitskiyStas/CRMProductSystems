# Windows build resource matching icon.svg, drawn from repository-owned geometry.
Add-Type -AssemblyName System.Drawing
$w5Icon=New-Object Drawing.Bitmap 256,256
$w5Graphics=[Drawing.Graphics]::FromImage($w5Icon)
$w5Graphics.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
$w5Dark=New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#122b25'))
$w5Green=New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#5adaad'))
try {
  $w5Graphics.Clear([Drawing.Color]::Transparent)
  $w5Path=New-Object Drawing.Drawing2D.GraphicsPath
  $w5Path.AddArc(0,0,96,96,180,90);$w5Path.AddArc(160,0,96,96,270,90);$w5Path.AddArc(160,160,96,96,0,90);$w5Path.AddArc(0,160,96,96,90,90);$w5Path.CloseFigure()
  $w5Graphics.FillPath($w5Dark,$w5Path)
  $w5Graphics.FillPolygon($w5Green,[Drawing.Point[]]@([Drawing.Point]::new(55,196),[Drawing.Point]::new(111,55),[Drawing.Point]::new(146,55),[Drawing.Point]::new(202,196),[Drawing.Point]::new(164,196),[Drawing.Point]::new(155,169),[Drawing.Point]::new(99,169),[Drawing.Point]::new(90,196)))
  $w5Graphics.FillPolygon($w5Dark,[Drawing.Point[]]@([Drawing.Point]::new(110,137),[Drawing.Point]::new(144,137),[Drawing.Point]::new(127,89)))
  $w5Graphics.FillPolygon($w5Dark,[Drawing.Point[]]@([Drawing.Point]::new(92,170),[Drawing.Point]::new(157,130),[Drawing.Point]::new(170,155),[Drawing.Point]::new(101,194)))
  $w5Icon.Save((Join-Path $PSScriptRoot 'icon.png'),[Drawing.Imaging.ImageFormat]::Png)
} finally {$w5Graphics.Dispose();$w5Icon.Dispose();$w5Dark.Dispose();$w5Green.Dispose();if($w5Path){$w5Path.Dispose()}}
