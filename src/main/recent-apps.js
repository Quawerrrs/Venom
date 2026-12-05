const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const readWindowsApps = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$knownFolders = @{
  '905e63b6-c1bf-494e-b29c-65b732d3d21a' = $env:ProgramFiles
  '7c5a40ef-a0fb-4bfc-874a-c0f2e0b9fa8e' = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  'f1b32785-6fba-4fcf-9d55-7b8e7f157091' = $env:LOCALAPPDATA
  '3eb685db-65f9-4cf6-a03a-e3ef65729f3d' = $env:APPDATA
  'f38bf404-1d43-42f2-9305-67de0b28fc23' = $env:WINDIR
  '1ac14e77-02e7-4e5d-b744-2eb1ae5198b7' = [Environment]::SystemDirectory
  '5e6c858f-0e22-4760-9afe-ea3317b67173' = $env:USERPROFILE
}
$key = Get-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}\Count' -ErrorAction SilentlyContinue
$apps = @(
  if ($key) {
    foreach ($encoded in $key.GetValueNames()) {
      $bytes = $key.GetValue($encoded)
      if ($bytes -isnot [byte[]] -or $bytes.Length -lt 68) { continue }
      $stamp = [BitConverter]::ToInt64($bytes, 60)
      if ($stamp -le 0) { continue }
      $target = [regex]::Replace($encoded, '[a-zA-Z]', {
        param($match)
        $code = [int][char]$match.Value[0]
        $base = if ($code -lt 97) { 65 } else { 97 }
        return [string][char]($base + (($code - $base + 13) % 26))
      })
      if ($target -match '^\{([0-9a-f-]{36})\}(\\.*)$') {
        $folder = $knownFolders[$Matches[1]]
        if (!$folder) { continue }
        $target = $folder + $Matches[2]
      }
      $target = [Environment]::ExpandEnvironmentVariables($target)
      if ($target -match '^[a-z]:\\.*\.exe$') { @{ path = $target; timestamp = $stamp } }
    }
  }
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
    try {
      if ($_.Path -match '^[a-z]:\\.*\.exe$') {
        @{ path = $_.Path; timestamp = $_.StartTime.ToFileTimeUtc() }
      }
    } catch {}
  }
)
$seen = @{}
$result = @(
  foreach ($app in ($apps | Sort-Object { $_.timestamp } -Descending)) {
    $appPath = $app.path
    if ($seen.ContainsKey($appPath) -or $appPath -match '\\(?:electron|ApplicationFrameHost|SystemSettings|OpenWith)\.exe$') { continue }
    $seen[$appPath] = $true
    if (!(Test-Path -LiteralPath $appPath -PathType Leaf)) { continue }
    $name = [Diagnostics.FileVersionInfo]::GetVersionInfo($appPath).FileDescription
    if ([string]::IsNullOrWhiteSpace($name)) { $name = [IO.Path]::GetFileNameWithoutExtension($appPath) }
    @{ name = $name; path = $appPath }
  }
)
ConvertTo-Json -InputObject @($result | Select-Object -First 8) -Compress
`;

async function getRecentApps() {
  if (process.platform !== "win32") return [];
  const command = Buffer.from(readWindowsApps, "utf16le").toString("base64");
  const { stdout } = await promisify(execFile)("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-EncodedCommand", command
  ], { windowsHide: true, timeout: 8000, encoding: "utf8" });
  return JSON.parse(stdout);
}

module.exports = { getRecentApps };
