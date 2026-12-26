param([string]$Config)
$ErrorActionPreference = 'Stop'
$c = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Config)) | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class RubixWindows {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);
  [StructLayout(LayoutKind.Sequential)] public struct Battery { public byte Type; public byte Level; }
  [DllImport("xinput1_4.dll")] public static extern uint XInputGetBatteryInformation(uint index, byte device, out Battery battery);
}
'@
if ($c.action -eq 'battery') {
  $items = @()
  for ($i=0; $i -lt 4; $i++) {
    $b = New-Object RubixWindows+Battery
    if ([RubixWindows]::XInputGetBatteryInformation($i, 0, [ref]$b) -eq 0) {
      $items += @{ index=$i; wired=($b.Type -eq 1); level=@('Empty','Low','Medium','Full')[[Math]::Min(3,$b.Level)] }
    }
  }
  @{ok=$true; controllers=$items} | ConvertTo-Json -Compress -Depth 4
  exit
}
$paths = @($c.paths)
$targets = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($item in $paths) { if ($item) { [void]$targets.Add($item.TrimEnd('\')) } }
$found = @()
Get-Process | ForEach-Object {
  try {
    $p = $_
    $candidate = $p.Path
    while ($candidate -and !$targets.Contains($candidate)) {
      if ($c.action -ne 'scan') { $candidate = $null; break }
      $candidate = [IO.Path]::GetDirectoryName($candidate)
    }
    if ($candidate) {
      $found += @{path=$p.Path; pid=$p.Id; memory=$p.WorkingSet64; cpuSeconds=$p.CPU; window=($p.MainWindowHandle -ne 0); responsive=($p.MainWindowHandle -ne 0 -and $p.Responding); processStartedAt=([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()}
      if ($c.action -eq 'resume' -and $p.MainWindowHandle -ne 0) {
        [void][RubixWindows]::ShowWindowAsync($p.MainWindowHandle, 9)
        [void][RubixWindows]::SetForegroundWindow($p.MainWindowHandle)
        @{ok=([RubixWindows]::GetForegroundWindow() -eq $p.MainWindowHandle); error='Windows may refuse foreground activation.'} | ConvertTo-Json -Compress
        exit
      }
      if ($c.action -eq 'close' -and $p.MainWindowHandle -ne 0) {
        @{ok=$p.CloseMainWindow(); error='The game may prompt to save or refuse closing.'} | ConvertTo-Json -Compress
        exit
      }
    }
  } catch { }
}
if ($c.action -eq 'scan') { @{ok=$true; processes=$found} | ConvertTo-Json -Compress -Depth 4 }
else { @{ok=$false; error='No accessible game window found. Use Alt+Tab or close it in-game.'} | ConvertTo-Json -Compress }
