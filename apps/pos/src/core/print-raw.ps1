# Chek printeriga xom (RAW, ESC/POS) bayt yuboruvchi yordamchi. Kassa yadrosi (printer.ts) uni
# bitta doimiy jarayon sifatida ishga tushiradi va stdin orqali buyruq beradi — C# kodi faqat bir marta
# kompilyatsiya qilinadi, keyingi cheklar darhol chiqadi.
#
# Protokol (har biri bitta qator, UTF-8):
#   LIST                         -> JSON: { usb: [{ path, name }], queues: [{ name, driver, port }] }
#   USB <qurilma yo'li> <base64> -> OK | ERR <xabar>
#   QUEUE <navbat nomi> <base64> -> OK | ERR <xabar>      (navbat nomi base64 da: bo'sh joy bo'lishi mumkin)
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
'@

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
      default { [Console]::Out.WriteLine("ERR noma'lum buyruq") }
    }
  } catch {
    [Console]::Out.WriteLine('ERR ' + ($_.Exception.Message -replace '[\r\n]+', ' '))
  }
  [Console]::Out.Flush()
}
