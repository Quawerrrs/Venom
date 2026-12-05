const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const operations = {
  next: ["TrySkipNextAsync", "Morceau suivant."],
  previous: ["TrySkipPreviousAsync", "Morceau précédent."],
  pause: ["TryPauseAsync", "Spotify est en pause."],
  play: ["TryPlayAsync", "Lecture Spotify reprise."]
};

async function controlSpotify(action, signal) {
  const [method, confirmation] = operations[action];
  if (process.platform !== "win32") return "La commande Spotify est disponible sur Windows.";
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1
} | Select-Object -First 1
function Await-Result($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}
$manager = Await-Result ($managerType::RequestAsync()) $managerType
$session = $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'spotify' } | Select-Object -First 1
if (!$session) { 'missing'; exit }
if (Await-Result ($session.${method}()) ([bool])) { 'ok' } else { 'unavailable' }
`;
  try {
    const { stdout } = await promisify(execFile)("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")
    ], { windowsHide: true, timeout: 5000, signal });
    if (stdout.trim() === "ok") return confirmation;
    if (stdout.trim() === "missing") return "Ouvre Spotify et démarre un morceau pour que Venom puisse contrôler la lecture.";
  } catch {
    signal?.throwIfAborted();
  }
  return "Spotify n’a pas pu appliquer cette commande de lecture.";
}

module.exports = { controlSpotify };
