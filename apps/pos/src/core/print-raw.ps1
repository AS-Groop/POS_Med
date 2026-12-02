# Chek printeriga xom (RAW, ESC/POS) bayt yuboruvchi yordamchi. Kassa yadrosi (printer.ts) uni
# bitta doimiy jarayon sifatida ishga tushiradi va stdin orqali buyruq beradi — C# kodi faqat bir marta
# kompilyatsiya qilinadi, keyingi cheklar darhol chiqadi.
#
# Protokol (har biri bitta qator, UTF-8):
#   LIST                         -> JSON: { usb: [{ path, name }], queues: [{ name, driver, port }] }
#   USB <qurilma yo'li> <base64> -> OK | ERR <xabar>
#   QUEUE <navbat nomi> <base64> -> OK | ERR <xabar>      (navbat nomi base64 da: bo'sh joy bo'lishi mumkin)
#   RENDER <kenglik, nuqta> <ustunlar> <base64 UTF-8 matn> -> OK <qator baytlari> <balandlik> <base64 bitlar> | ERR <xabar>
#     Matnni bir bitli rasmga chizadi (kirill va boshqa yozuvlar uchun); printerga kassa yadrosi GS v 0 bilan yuboradi.
#
# USB rejimi Windows "USB Printing Support" (usbprint.sys) qurilmasiga to'g'ridan-to'g'ri yozadi:
# printer drayveri ham, administrator huquqi ham kerak emas. QUEUE rejimi o'rnatilgan Windows
# printeriga (masalan "Generic / Text Only") RAW turida yuboradi.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class PosMedRaw {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(SafeFileHandle h, byte[] buf, uint len, out uint written, IntPtr ov);

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr h, IntPtr def);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr h, int level, DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr h, byte[] buf, int len, out int written);

  public static string Usb(string path, byte[] data) {
    using (var h = CreateFile(path, 0x40000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "ochib bo'lmadi (Windows xatosi " + Marshal.GetLastWin32Error() + ")";
      uint written;
      if (!WriteFile(h, data, (uint)data.Length, out written, IntPtr.Zero)) return "yozib bo'lmadi (Windows xatosi " + Marshal.GetLastWin32Error() + ")";
      if (written != data.Length) return "to'liq yozilmadi: " + written + "/" + data.Length;
      return null;
    }
  }

  public static string Queue(string name, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(name, out h, IntPtr.Zero)) return "printer topilmadi (Windows xatosi " + Marshal.GetLastWin32Error() + ")";
    try {
      var di = new DOCINFO { pDocName = "POS Med chek", pDataType = "RAW" };
      if (StartDocPrinter(h, 1, di) == 0) return "hujjat ochilmadi (Windows xatosi " + Marshal.GetLastWin32Error() + ")";
      StartPagePrinter(h);
      int written;
      bool ok = WritePrinter(h, data, data.Length, out written);
      EndPagePrinter(h);
      EndDocPrinter(h);
      if (!ok || written != data.Length) return "yozib bo'lmadi (Windows xatosi " + Marshal.GetLastWin32Error() + ")";
      return null;
    } finally { ClosePrinter(h); }
  }
}

public static class PosMedRender {
  /** Katta harfning eng kichik balandligi, nuqta (203 dpi: 17 nuqta = 2,1 mm). */
  const float MinCapDots = 17f;

  // "H" harfini chizib, qora piksel bor qatorlar sonini sanaydi — shriftdan qat'i nazar haqiqiy harf balandligi.
  static float CapHeight(System.Drawing.Font font, System.Drawing.StringFormat fmt, int size) {
    using (var bmp = new System.Drawing.Bitmap(size, size * 2))
    using (var g = System.Drawing.Graphics.FromImage(bmp)) {
      g.Clear(System.Drawing.Color.White);
      g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit;
      g.DrawString("H", font, System.Drawing.Brushes.Black, 0, 0, fmt);
      int top = -1, bottom = -1;
      for (int y = 0; y < bmp.Height; y++) {
        for (int x = 0; x < bmp.Width; x++) {
          var c = bmp.GetPixel(x, y);
          if (c.R + c.G + c.B < 384) { if (top < 0) top = y; bottom = y; break; }
        }
      }
      return top < 0 ? 0f : bottom - top + 1;
    }
  }

  // Matnni bir bitli rasmga chizadi (har qanday yozuv: kirill, lotin...). Natija: qatorlab zichlangan bitlar
  // (1 = qora), kengligi widthDots (8 ga karrali). Har bir belgi o'z katagiga chiziladi — ustunlar aniq turadi.
  public static string Render(string text, int widthDots, int cols, string fontName, string pngPath) {
    string[] lines = text.Replace("\r", "").Split('\n');
    float cell = (float)widthDots / cols;
    using (var probe = new System.Drawing.Bitmap(8, 8))
    using (var pg = System.Drawing.Graphics.FromImage(probe))
    using (var fmt = (System.Drawing.StringFormat)System.Drawing.StringFormat.GenericTypographic.Clone()) {
      fmt.FormatFlags |= System.Drawing.StringFormatFlags.MeasureTrailingSpaces | System.Drawing.StringFormatFlags.NoClip;
      float px = cell * 2.2f;
      System.Drawing.Font font = null;
      while (true) {
        font = new System.Drawing.Font(fontName, px, System.Drawing.FontStyle.Regular, System.Drawing.GraphicsUnit.Pixel);
        float adv = pg.MeasureString("0000000000", font, 10000, fmt).Width / 10f;
        if (adv <= cell || px <= 6f) break;
        font.Dispose();
        px -= 0.25f;
      }
      using (font) {
        // 943-son qaror, 1-ilova 7-band: harf balandligi kamida 2 mm. 203 dpi da 17 nuqta = 2,1 mm. Katta "H" harfining
        // haqiqiy chizilgan balandligi o'lchanadi; past bo'lsa harflar faqat bo'yiga cho'ziladi (ustunlar kengligi o'zgarmaydi).
        float capPx = CapHeight(font, fmt, (int)Math.Ceiling(cell * 4));
        float sy = capPx > 0 && capPx < MinCapDots ? MinCapDots / capPx : 1f;
        int lineH = (int)Math.Ceiling(font.GetHeight(pg) * sy) + 1;
        int height = Math.Max(lineH, lines.Length * lineH);
        using (var bmp = new System.Drawing.Bitmap(widthDots, height, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
        using (var g = System.Drawing.Graphics.FromImage(bmp)) {
          g.Clear(System.Drawing.Color.White);
          g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit;
          g.ScaleTransform(1f, sy);
          for (int i = 0; i < lines.Length; i++) {
            var info = new System.Globalization.StringInfo(lines[i]);
            for (int c = 0; c < info.LengthInTextElements && c < cols; c++) {
              string ch = info.SubstringByTextElements(c, 1);
              if (ch == " ") continue;
              g.DrawString(ch, font, System.Drawing.Brushes.Black, (float)Math.Round(c * cell), i * lineH / sy, fmt);
            }
          }
          if (!string.IsNullOrEmpty(pngPath)) bmp.Save(pngPath, System.Drawing.Imaging.ImageFormat.Png);
          int wb = widthDots / 8;
          byte[] bits = new byte[wb * height];
          var rect = new System.Drawing.Rectangle(0, 0, widthDots, height);
          var data = bmp.LockBits(rect, System.Drawing.Imaging.ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
          try {
            byte[] row = new byte[data.Stride];
            for (int y = 0; y < height; y++) {
              Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), row, 0, data.Stride);
              for (int x = 0; x < widthDots; x++) {
                int o = x * 4;
                if (row[o] + row[o + 1] + row[o + 2] < 384) bits[y * wb + (x >> 3)] |= (byte)(0x80 >> (x & 7));
              }
            }
          } finally { bmp.UnlockBits(data); }
          return wb + " " + height + " " + Convert.ToBase64String(bits);
        }
      }
    }
  }
}
'@ -ReferencedAssemblies System.Drawing

function Get-UsbPrinters {
  # usbprint.sys xizmatidagi (USB Printing Support) hozir ulangan qurilmalar.
  $guid = '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}'
  @(Get-CimInstance Win32_PnPEntity -Filter "Service='usbprint'" | Where-Object { $_.Present -ne $false } | ForEach-Object {
    $name = $_.Name
    try {
      $reported = (Get-PnpDeviceProperty -InstanceId $_.DeviceID -KeyName DEVPKEY_Device_BusReportedDeviceDesc).Data
      if ($reported) { $name = $reported }
    } catch {}
    [pscustomobject]@{ path = '\\?\' + ($_.DeviceID -replace '\\', '#') + '#' + $guid; name = $name }
  })
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  try {
    $parts = $line.Split(' ')
    switch ($parts[0]) {
      'LIST' {
        $queues = @(Get-Printer | ForEach-Object { [pscustomobject]@{ name = $_.Name; driver = $_.DriverName; port = $_.PortName } })
        $result = [pscustomobject]@{ usb = @(Get-UsbPrinters); queues = $queues }
        [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress -Depth 4))
      }
      'USB' {
        $err = [PosMedRaw]::Usb($parts[1], [Convert]::FromBase64String($parts[2]))
        if ($err) { [Console]::Out.WriteLine("ERR $err") } else { [Console]::Out.WriteLine('OK') }
      }
      'QUEUE' {
        $name = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[1]))
        $err = [PosMedRaw]::Queue($name, [Convert]::FromBase64String($parts[2]))
        if ($err) { [Console]::Out.WriteLine("ERR $err") } else { [Console]::Out.WriteLine('OK') }
      }
      'RENDER' {
        $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[3]))
        $font = if ($env:POS_PRINTER_IMAGE_FONT) { $env:POS_PRINTER_IMAGE_FONT } else { 'Consolas' }
        [Console]::Out.WriteLine('OK ' + [PosMedRender]::Render($text, [int]$parts[1], [int]$parts[2], $font, $env:POS_PRINTER_DEBUG_PNG))
      }
      default { [Console]::Out.WriteLine("ERR noma'lum buyruq") }
    }
  } catch {
    [Console]::Out.WriteLine('ERR ' + ($_.Exception.Message -replace '[\r\n]+', ' '))
  }
  [Console]::Out.Flush()
}
