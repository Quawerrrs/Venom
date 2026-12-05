const { isMode } = require("./main/modes");
const { spokenNumber } = require("./main/spoken-number");
const { getRecentApps } = require("./main/recent-apps");
const { controlSpotify } = require("./main/spotify-control");
const { localGitSummary, missionTime, toggleMissionTimer, draftMissionUpdate } = require("./main/mission-work");
const { checkVoiceInstallation, transcribeVoice, speakVoice } = require("./main/local-voice");
const { nextMissionEntry, planningDayCard } = require("./main/planning");
const { getMissionRepository, readGitHubRepository } = require("./main/github-project");
const { validateMission, launchMission } = require("./main/missions");
const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } = require("electron");
const { registerChatHandler } = require("./main/chat-service");
const { postJson } = require("./main/ollama-client");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { TextDecoder } = require("util");
const { spawn } = require("child_process");
const https = require("https");
const http = require("http");

let mainWindow;
let settingsFile;
let profilesFile;
let commandsFile;
let missionsFile;
let missionTimeFile;
let planningFile;
let gmailTokenFile;
let gmailClientSecretFile;

function ensureFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), "utf8");
  }
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    fullscreen: true,
    backgroundColor: "#10131a",
    title: "Venom",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: "no-user-gesture-required"
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.whenReady().then(() => {
  const userDir = app.getPath("userData");
  fs.mkdirSync(userDir, { recursive: true });
  settingsFile = path.join(userDir, "settings.json");
  profilesFile = path.join(userDir, "profiles.json");
  commandsFile = path.join(userDir, "commands.json");
  missionsFile = path.join(userDir, "missions.json");
  missionTimeFile = path.join(userDir, "mission-time.json");
  planningFile = path.join(userDir, "planning.json");
  gmailTokenFile = path.join(userDir, "gmail-token.enc");
  gmailClientSecretFile = path.join(userDir, "gmail-client-secret.enc");

  ensureFile(settingsFile, {
    providerUrl: "http://localhost:11434/v1/chat/completions",
    apiKey: "",
    model: "qwen3:8b",
    systemPrompt: "Tu es Venom, l'assistant personnel de l'utilisateur. Réponds en français et aide-le à organiser ses applications et ses automatismes."
  });
  const startupSettings = readJson(settingsFile, {});
  if (startupSettings.mode !== "bureau") {
    writeJson(settingsFile, { ...startupSettings, mode: "bureau" });
  }
  ensureFile(profilesFile, [
    {
      id: "demo-work",
      name: "Session travail",
      actions: [
        { type: "openUrl", label: "Ouvrir VS Code", value: "https://vscode.dev" }
      ]
    }
  ]);
  ensureFile(commandsFile, []);
  ensureFile(missionsFile, []);
  ensureFile(missionTimeFile, { active: null, sessions: [] });
  ensureFile(planningFile, []);

  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle("settings:get", () => readJson(settingsFile, {}));
ipcMain.handle("settings:set", (_event, settings) => {
  const current = readJson(settingsFile, {});
  writeJson(settingsFile, { ...settings, mode: isMode(current.mode) ? current.mode : "travail" });
  return true;
});

ipcMain.handle("gmail:status", () => getGmailStatus());
ipcMain.handle("gmail:connect", async (_event, payload) => {
  const settings = readJson(settingsFile, {});
  return connectGmail(settings.gmailClientId, payload?.clientSecret);
});
ipcMain.handle("gmail:disconnect", () => disconnectGmail());

function setVenomMode(mode) {
  if (!isMode(mode)) throw new Error("Choisis le mode Travail ou Bureau.");
  writeJson(settingsFile, { ...readJson(settingsFile, {}), mode });
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) window.webContents.send("settings:mode-changed", mode);
  }
  return mode;
}

ipcMain.handle("settings:mode", (_event, mode) => setVenomMode(mode));

const getPlanning = () => readJson(planningFile, []);
async function getWorkBriefing() {
  if (readJson(settingsFile, {}).mode !== "travail") return null;
  const now = new Date();
  const { entries } = planningDayCard("planning aujourd'hui", getPlanning(), { now });
  let mailCount = null;
  if (getGmailStatus().connected) {
    try {
      const sevenHoursAgo = now.getTime() - 7 * 60 * 60 * 1000;
      mailCount = await countNewInboxMessages(sevenHoursAgo, AbortSignal.timeout(6000));
    } catch {
      // The planning is still available when Gmail cannot be reached.
    }
  }
  return { entries, mailCount, spokenMailCount: mailCount === null ? null : spokenNumber(mailCount) };
}
ipcMain.handle("work:briefing", () => getWorkBriefing());

ipcMain.handle("work:music", async () => {
  if (readJson(settingsFile, {}).mode !== "travail") return;
  const track = "2t78PJDrCzeUhTWEJQjyJQ";
  if (process.platform === "win32" && app.getApplicationNameForProtocol("spotify:")) {
    await shell.openExternal("spotify:track:" + track);
  } else {
    await shell.openExternal("https://open.spotify.com/track/" + track);
  }
});
ipcMain.handle("planning:list", getPlanning);
function savePlanning(input) {
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const { date, start, end, details } = input || {};
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!title || title.length > 120 || typeof details !== "string" || details.length > 5000) {
    throw new Error("Indique un titre et limite les détails à 5 000 caractères.");
  }
  const parsedDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : null;
  if (!parsedDate || !Number.isFinite(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error("Sélectionne une date valide.");
  }
  if (![start, end].every((time) => typeof time === "string" && (!time || timePattern.test(time))) ||
      (end && (!start || end <= start))) {
    throw new Error("L’heure de fin doit être après l’heure de début.");
  }
  const entries = getPlanning();
  const index = entries.findIndex(({ id }) => id === input.id);
  if (input.id && index === -1) throw new Error("Cette entrée n’existe plus.");
  const missionId = typeof input.missionId === "string" ? input.missionId : "";
  if (missionId && !getMissions().some(({ id }) => id === missionId) && entries[index]?.missionId !== missionId) {
    throw new Error("Cette mission n’existe plus.");
  }
  const entry = { id: entries[index]?.id || crypto.randomUUID(), date, title, start, end, details: details.trim(), missionId };
  if (index >= 0) entries[index] = entry;
  else entries.push(entry);
  writeJson(planningFile, entries);
  return entries;
}
ipcMain.handle("planning:save", (_event, input) => savePlanning(input));
ipcMain.handle("planning:delete", (_event, id) => {
  const entries = getPlanning().filter((entry) => entry.id !== id);
  writeJson(planningFile, entries);
  return entries;
});

const getMissions = () => readJson(missionsFile, []);
function withUpcomingMissionEntries(missions) {
  const planning = getPlanning();
  const now = new Date();
  return missions.map((mission) => ({ ...mission, nextEntry: nextMissionEntry(planning, mission.id, now) }));
}
ipcMain.handle("missions:get", () => withUpcomingMissionEntries(getMissions()));
ipcMain.handle("missions:save", (_event, input) => {
  const details = validateMission(input);
  const missions = getMissions();
  const index = typeof input.id === "string" ? missions.findIndex((mission) => mission.id === input.id) : -1;
  if (input.id && index === -1) throw new Error("Cette mission n’existe plus.");
  const mission = { ...details, id: missions[index]?.id || crypto.randomUUID() };
  if (index < 0) missions.push(mission);
  else missions[index] = mission;
  writeJson(missionsFile, missions);
  return withUpcomingMissionEntries(missions);
});
ipcMain.handle("missions:delete", (_event, id) => {
  const remaining = getMissions().filter((mission) => mission.id !== id);
  writeJson(missionsFile, remaining);
  const timer = getMissionTimeState();
  if (timer.active?.missionId === id) writeJson(missionTimeFile, toggleMissionTimer(timer, id));
  return withUpcomingMissionEntries(remaining);
});
ipcMain.handle("missions:choose-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  return result.canceled ? "" : result.filePaths[0];
});
ipcMain.handle("missions:run", (_event, id) => runMission(id));
const getMissionTimeState = () => readJson(missionTimeFile, { active: null, sessions: [] });

ipcMain.handle("missions:timer", (_event, id) => missionTime(getMissionTimeState(), id));
ipcMain.handle("missions:toggle-timer", (_event, id) => {
  if (!getMissions().some((mission) => mission.id === id)) throw new Error("Cette mission n’existe plus.");
  const state = toggleMissionTimer(getMissionTimeState(), id);
  writeJson(missionTimeFile, state);
  return missionTime(state, id);
});

async function getMissionRecap(id, includeGitHub = true) {
  const mission = getMissions().find((item) => item.id === id);
  if (!mission) throw new Error("Cette mission n’existe plus.");
  const next = nextMissionEntry(getPlanning(), id);
  const local = await localGitSummary(mission.folder);
  const recap = {
    note: mission.note || "",
    next,
    local,
    draft: draftMissionUpdate(mission, local, next),
    timer: missionTime(getMissionTimeState(), id),
    commits: [],
    githubError: ""
  };
  const repository = getMissionRepository(mission);
  if (!repository || !includeGitHub) return { ...recap, hasRepository: Boolean(repository) };
  try {
    const snapshot = await readGitHubRepository(repository);
    recap.commits = snapshot.commits;
  } catch (error) {
    recap.githubError = error.message;
  }
  return { ...recap, hasRepository: true };
}
ipcMain.handle("missions:recap", (_event, id) => getMissionRecap(id));


async function openMissionFolder(folder) {
  if (!(await fs.promises.stat(folder)).isDirectory()) throw new Error("Le chemin ne désigne plus un dossier.");
  const error = await shell.openPath(folder);
  if (error) throw new Error(error);
}

ipcMain.handle("missions:open-folder", async (_event, id) => {
  const mission = getMissions().find((item) => item.id === id);
  if (!mission?.folder) throw new Error("Ajoute le dossier local dans la fiche de mission.");
  await openMissionFolder(mission.folder);
});

function runMission(id, signal) {
  const mission = getMissions().find((item) => item.id === id);
  if (!mission) throw new Error("Cette mission n’existe plus.");
  return launchMission(validateMission(mission), {
    commands: readJson(commandsFile, []),
    runWorkspace,
    signal,
    openFolder: openMissionFolder,
    openUrl: (url) => shell.openExternal(url)
  });
}

const voiceOperations = new Map();

function requireLocalVoice() {
  if (!isLocalProvider(readJson(settingsFile, {}).providerUrl)) {
    throw new Error("Sélectionne Ollama local dans Réglages pour utiliser la voix.");
  }
  checkVoiceInstallation();
}

ipcMain.handle("local-voice:check", () => { requireLocalVoice(); });
ipcMain.handle("local-voice:stop", (event) => voiceOperations.get(event.sender.id)?.abort());
for (const [channel, processVoice] of [["transcribe", transcribeVoice], ["speak", speakVoice]]) {
  ipcMain.handle("local-voice:" + channel, async (event, input) => {
    requireLocalVoice();
    const sender = event.sender;
    voiceOperations.get(sender.id)?.abort();
    const controller = new AbortController();
    const abort = () => controller.abort();
    voiceOperations.set(sender.id, controller);
    sender.once("destroyed", abort);
    try {
      return await processVoice(input, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    } finally {
      sender.removeListener("destroyed", abort);
      if (voiceOperations.get(sender.id) === controller) voiceOperations.delete(sender.id);
    }
  });
}

ipcMain.handle("profiles:get", () => readJson(profilesFile, []));
ipcMain.handle("profiles:set", (_event, profiles) => {
  writeJson(profilesFile, profiles);
  return true;
});

ipcMain.handle("commands:get", () => readJson(commandsFile, []));
ipcMain.handle("commands:set", (_event, commands) => {
  writeJson(commandsFile, commands);
  return true;
});

const INSTALLED_APPLICATIONS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
$roots = @(
  [Environment]::GetFolderPath([Environment+SpecialFolder]::Programs),
  [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonPrograms)
)
$applications = New-Object System.Collections.ArrayList
$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

function Add-Application {
  param([string]$name, [string]$path, [string]$appArguments, [string]$workingDirectory)
  if ([string]::IsNullOrWhiteSpace($name) -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { return }
  $key = $path.ToLowerInvariant() + [char]10 + $appArguments
  if ($seen.Add($key)) {
    $id = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($key))
    [void]$applications.Add([PSCustomObject]@{
      id = $id
      name = $name
      path = $path
      arguments = $appArguments
      workingDirectory = $workingDirectory
    })
  }
}

function Add-StoreApplication {
  param([string]$name, [string]$appId, [object]$package)
  if ([string]::IsNullOrWhiteSpace($name) -or [string]::IsNullOrWhiteSpace($appId)) { return }

  $appIdParts = $appId -split '!', 2
  $manifestPath = $null
  if (-not [string]::IsNullOrWhiteSpace($package.InstallLocation)) {
    $manifestPath = Join-Path $package.InstallLocation 'AppxManifest.xml'
  }
  if ($appIdParts.Length -eq 2 -and $manifestPath -and (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    [xml]$manifest = Get-Content -LiteralPath $manifestPath -Raw
    $application = $manifest.Package.Applications.Application | Where-Object { $_.Id -eq $appIdParts[1] } | Select-Object -First 1
    if ($null -ne $application) {
      foreach ($alias in $application.SelectNodes(".//*[local-name()='Extension' and @Category='windows.appExecutionAlias']//*[local-name()='ExecutionAlias']")) {
        $aliasPath = Join-Path (Join-Path $env:LOCALAPPDATA 'Microsoft\\WindowsApps') $alias.GetAttribute('Alias')
        if (Test-Path -LiteralPath $aliasPath -PathType Leaf) {
          Add-Application $name $aliasPath '' ''
          return
        }
      }
    }
  }

  $key = 'appx:' + $appId
  if ($seen.Add($key)) {
    $id = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($key))
    [void]$applications.Add([PSCustomObject]@{
      id = $id
      name = $name
      path = (Join-Path $env:WINDIR 'explorer.exe')
      arguments = ''
      workingDirectory = ''
      launchType = 'appx'
      appId = $appId
    })
  }
}

$shell = New-Object -ComObject WScript.Shell
foreach ($root in $roots) {
  if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
  foreach ($shortcutFile in Get-ChildItem -LiteralPath $root -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue) {
    $shortcut = $shell.CreateShortcut($shortcutFile.FullName)
    $target = [Environment]::ExpandEnvironmentVariables($shortcut.TargetPath)
    if ([IO.Path]::GetExtension($target) -ne '.exe') { continue }
    $relativeName = $shortcutFile.FullName.Substring($root.Length).TrimStart([char]92)
    $nameWithoutExtension = [IO.Path]::ChangeExtension($relativeName, $null)
    $name = [string]::Join(' > ', $nameWithoutExtension.Split([char]92))
    if ([string]::IsNullOrWhiteSpace($name)) {
      $name = [IO.Path]::GetFileNameWithoutExtension($target)
    }
    Add-Application $name $target $shortcut.Arguments $shortcut.WorkingDirectory
  }
}

$packagesByFamily = @{}
foreach ($package in Get-AppxPackage -ErrorAction SilentlyContinue) {
  if (-not [string]::IsNullOrWhiteSpace($package.PackageFamilyName) -and -not [string]::IsNullOrWhiteSpace($package.InstallLocation)) {
    $packagesByFamily[$package.PackageFamilyName] = $package
  }
}
foreach ($startApp in Get-StartApps -ErrorAction SilentlyContinue) {
  $appIdParts = ([string]$startApp.AppID) -split '!', 2
  if ($appIdParts.Length -eq 2 -and $packagesByFamily.ContainsKey($appIdParts[0])) {
    Add-StoreApplication $startApp.Name $startApp.AppID $packagesByFamily[$appIdParts[0]]
  }
}

$uninstallRoots = @(
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
foreach ($root in $uninstallRoots) {
  foreach ($entry in Get-ItemProperty -Path $root -ErrorAction SilentlyContinue) {
    if ([string]::IsNullOrWhiteSpace($entry.DisplayName) -or [string]::IsNullOrWhiteSpace($entry.DisplayIcon)) { continue }
    $icon = [string]$entry.DisplayIcon
    $match = [regex]::Match($icon, '^\\s*"(?<path>[^"]+\\.exe)"')
    if (-not $match.Success) {
      $match = [regex]::Match($icon, '^\\s*(?<path>.*?\\.exe)(?:,\\s*-?\d+)?\\s*$')
    }
    if (-not $match.Success) { continue }
    $target = [Environment]::ExpandEnvironmentVariables($match.Groups['path'].Value)
    if (Test-Path -LiteralPath $target -PathType Leaf) {
      Add-Application $entry.DisplayName $target '' ([IO.Path]::GetDirectoryName($target))
    }
  }
}

$applications | Sort-Object name | ConvertTo-Json -Compress -Depth 3
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function listInstalledApplications() {
  const encodedScript = Buffer.from(INSTALLED_APPLICATIONS_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    const processHandle = spawn("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-EncodedCommand",
      encodedScript
    ], { windowsHide: true });
    let stdout = "";
    let stderr = "";

    processHandle.stdout.setEncoding("utf8");
    processHandle.stderr.setEncoding("utf8");
    processHandle.stdout.on("data", (chunk) => { stdout += chunk; });
    processHandle.stderr.on("data", (chunk) => { stderr += chunk; });
    processHandle.on("error", reject);
    processHandle.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `La liste des applications n'a pas pu être chargée (code ${code}).`));
        return;
      }
      try {
        const applications = JSON.parse(stdout.trim() || "[]");
        resolve(Array.isArray(applications) ? applications : [applications]);
      } catch {
        reject(new Error("La liste des applications Windows reçue est invalide."));
      }
    });
  });
}

ipcMain.handle("commands:applications", () => listInstalledApplications());

const recentAppPaths = new Map();
ipcMain.handle("launcher:recent", async () => {
  const recent = await getRecentApps();
  recentAppPaths.clear();
  return recent.map(({ name, path }) => {
    const id = crypto.randomUUID();
    recentAppPaths.set(id, path);
    return { id, name };
  });
});

ipcMain.handle("launcher:open-recent", async (_event, id) => {
  const target = recentAppPaths.get(id);
  if (!target) throw new Error("Cette application n’est plus dans la liste récente.");
  const error = await shell.openPath(target);
  if (error) throw new Error("Impossible d’ouvrir cette application.");
});

const DISPLAYS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  Add-Type -AssemblyName System.Windows.Forms
  $orderedDisplays = @([System.Windows.Forms.Screen]::PrimaryScreen) + @(
    [System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | Sort-Object DeviceName
  )
  $index = 0
  $displays = foreach ($display in $orderedDisplays) {
    $index++
    $label = if ($display.Primary) { 'Écran principal' } else { "Écran $index" }
    [PSCustomObject]@{
      id = $display.DeviceName
      name = "$label ($($display.Bounds.Width)x$($display.Bounds.Height))"
      primary = $display.Primary
      width = $display.WorkingArea.Width
      height = $display.WorkingArea.Height
    }
  }
  ConvertTo-Json -InputObject @($displays) -Compress -Depth 2
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function listDisplays() {
  const encodedScript = Buffer.from(DISPLAYS_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    const processHandle = spawn("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-EncodedCommand",
      encodedScript
    ], { windowsHide: true });
    let stdout = "";
    let stderr = "";

    processHandle.stdout.setEncoding("utf8");
    processHandle.stderr.setEncoding("utf8");
    processHandle.stdout.on("data", (chunk) => { stdout += chunk; });
    processHandle.stderr.on("data", (chunk) => { stderr += chunk; });
    processHandle.on("error", reject);
    processHandle.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Les écrans n'ont pas pu être détectés (code ${code}).`));
        return;
      }
      try {
        const displays = JSON.parse(stdout.trim() || "[]");
        resolve(Array.isArray(displays) ? displays : [displays]);
      } catch {
        reject(new Error("La liste des écrans Windows reçue est invalide."));
      }
    });
  });
}

ipcMain.handle("commands:displays", () => listDisplays());

const WINDOW_LAYOUT_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public struct LaunchAIWindowRectangle {
  public int Left;
  public int Top;
  public int Right;
  public int Bottom;
}
public static class LaunchAIWindow {
  public delegate bool EnumWindowsCallback(IntPtr handle, IntPtr parameter);

  [DllImport("user32.dll")]
  public static extern bool ShowWindowAsync(IntPtr handle, int command);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowPos(IntPtr handle, IntPtr insertAfter, int x, int y, int width, int height, uint flags);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsCallback callback, IntPtr parameter);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr handle);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetWindowText(IntPtr handle, System.Text.StringBuilder text, int maxCount);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool GetWindowRect(IntPtr handle, out LaunchAIWindowRectangle rectangle);

  [DllImport("dwmapi.dll")]
  public static extern int DwmGetWindowAttribute(IntPtr handle, int attribute, out LaunchAIWindowRectangle rectangle, int size);

  public static IntPtr[] GetVisibleWindows() {
    var handles = new System.Collections.Generic.List<IntPtr>();
    EnumWindows((handle, parameter) => {
      if (IsWindowVisible(handle)) handles.Add(handle);
      return true;
    }, IntPtr.Zero);
    return handles.ToArray();
  }

  public static string GetWindowTitle(IntPtr handle) {
    var title = new System.Text.StringBuilder(512);
    GetWindowText(handle, title, title.Capacity);
    return title.ToString();
  }
}
'@

$payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
$windows = ConvertFrom-Json $payload

[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$results = New-Object System.Collections.ArrayList
$usedHandles = New-Object 'System.Collections.Generic.HashSet[IntPtr]'
foreach ($window in $windows) {
  $started = $false
  try {
    if ([string]::IsNullOrWhiteSpace($window.path)) {
      throw "Le chemin de l'application est vide."
    }
    $isStoreApplication = $window.launchType -eq 'appx'
    if ($isStoreApplication -and [string]::IsNullOrWhiteSpace($window.appId)) {
      throw "L'identifiant de l'application Microsoft Store est vide."
    }

    $screen = if ([string]::IsNullOrWhiteSpace($window.displayId)) {
      [System.Windows.Forms.Screen]::PrimaryScreen
    } else {
      [System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.DeviceName -eq $window.displayId } | Select-Object -First 1
    }
    if ($null -eq $screen) {
      throw "L'écran choisi pour '$($window.path)' n'est plus connecté."
    }
    $area = $screen.WorkingArea

    if ($isStoreApplication) {
      $startParameters = @{
        FilePath = (Join-Path $env:WINDIR 'explorer.exe')
        ArgumentList = "shell:AppsFolder\$($window.appId)"
        PassThru = $true
      }
    } else {
      $startParameters = @{ FilePath = $window.path; PassThru = $true }
      if (-not [string]::IsNullOrWhiteSpace($window.arguments)) {
        $startParameters.ArgumentList = $window.arguments
      }
      if (-not [string]::IsNullOrWhiteSpace($window.workingDirectory)) {
        $startParameters.WorkingDirectory = $window.workingDirectory
      }
    }
    $process = Start-Process @startParameters
    $started = $true

    $applicationProcessName = [IO.Path]::GetFileNameWithoutExtension($window.path)
    $applicationProcessNames = @($applicationProcessName)
    $isBrowserProxy = $applicationProcessName.EndsWith('_proxy', [StringComparison]::OrdinalIgnoreCase)
    $usesTitleWindowMatching = $isBrowserProxy -or $isStoreApplication
    $applicationWindowName = ([string]$window.name -split '\s*>\s*')[-1].Trim().TrimEnd('.')
    if ($isBrowserProxy) {
      foreach ($browserExecutable in @('brave.exe', 'chrome.exe', 'msedge.exe')) {
        $browserPath = Join-Path ([IO.Path]::GetDirectoryName($window.path)) $browserExecutable
        if (Test-Path -LiteralPath $browserPath -PathType Leaf) {
          $applicationProcessNames += [IO.Path]::GetFileNameWithoutExtension($browserExecutable)
        }
      }
      $applicationProcessNames = @($applicationProcessNames | Select-Object -Unique)
    }

    $handle = [IntPtr]::Zero
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
      if ($usesTitleWindowMatching) {
        $applicationProcessIds = @{}
        if ($isBrowserProxy) {
          foreach ($candidateProcess in Get-Process -Name $applicationProcessNames -ErrorAction SilentlyContinue) {
            $applicationProcessIds[[string]$candidateProcess.Id] = $true
          }
        }

        if (-not [string]::IsNullOrWhiteSpace($applicationWindowName)) {
          $partialMatchHandle = [IntPtr]::Zero
          foreach ($candidateHandle in [LaunchAIWindow]::GetVisibleWindows()) {
            if ($usedHandles.Contains($candidateHandle)) { continue }
            $belongsToApplication = $true
            if ($isBrowserProxy) {
              [uint32]$candidateProcessId = 0
              [void][LaunchAIWindow]::GetWindowThreadProcessId($candidateHandle, [ref]$candidateProcessId)
              $belongsToApplication = $applicationProcessIds.ContainsKey([string]$candidateProcessId)
            }
            if ($belongsToApplication) {
              $candidateTitle = [LaunchAIWindow]::GetWindowTitle($candidateHandle)
              if ($candidateTitle.Equals($applicationWindowName, [StringComparison]::OrdinalIgnoreCase)) {
                $handle = $candidateHandle
                break
              }
              if ($partialMatchHandle -eq [IntPtr]::Zero -and $candidateTitle.IndexOf($applicationWindowName, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                $partialMatchHandle = $candidateHandle
              }
            }
          }
          if ($handle -eq [IntPtr]::Zero) {
            $handle = $partialMatchHandle
          }
        }
      } else {
        $process.Refresh()
        if (-not $process.HasExited) {
          $candidateHandle = $process.MainWindowHandle
          if ($candidateHandle -is [IntPtr] -and $candidateHandle -ne [IntPtr]::Zero -and -not $usedHandles.Contains($candidateHandle)) {
            $handle = $candidateHandle
          }
        }
        if ($handle -eq [IntPtr]::Zero) {
          foreach ($candidateProcess in Get-Process -Name $applicationProcessNames -ErrorAction SilentlyContinue) {
            $candidateProcess.Refresh()
            $candidateHandle = $candidateProcess.MainWindowHandle
            if ($candidateHandle -is [IntPtr] -and $candidateHandle -ne [IntPtr]::Zero -and -not $usedHandles.Contains($candidateHandle)) {
              $handle = $candidateHandle
              break
            }
          }
        }
      }
      if ($handle -ne [IntPtr]::Zero) { break }
      Start-Sleep -Milliseconds 250
    }

    if ($null -eq $handle -or $handle -isnot [IntPtr] -or $handle -eq [IntPtr]::Zero) {
      if ($usesTitleWindowMatching -and -not [string]::IsNullOrWhiteSpace($applicationWindowName)) {
        throw "La fenêtre '$applicationWindowName' n'a pas été détectée. Vérifie que le raccourci ouvre bien cette application."
      }
      throw "La fenêtre de '$($window.path)' n'a pas été détectée. Vérifie que l'application ouvre une fenêtre visible."
    }

    [void]$usedHandles.Add($handle)
    $x = $area.Left
    $y = $area.Top
    $width = $area.Width
    $height = $area.Height

    switch ($window.placement) {
      "left" {
        $width = [Math]::Floor($area.Width / 2)
      }
      "right" {
        $width = [Math]::Ceiling($area.Width / 2)
        $x = $area.Left + [Math]::Floor($area.Width / 2)
      }
      "top" {
        $height = [Math]::Floor($area.Height / 2)
      }
      "bottom" {
        $height = [Math]::Ceiling($area.Height / 2)
        $y = $area.Top + [Math]::Floor($area.Height / 2)
      }
      "maximize" {
        $width = $area.Width
        $height = $area.Height
      }
      default {
        throw "Placement de fenêtre non reconnu : '$($window.placement)'."
      }
    }

    [void][LaunchAIWindow]::ShowWindowAsync($handle, 9)
    if ($window.placement -eq 'maximize') {
      $currentRectangle = New-Object LaunchAIWindowRectangle
      if (-not [LaunchAIWindow]::GetWindowRect($handle, [ref]$currentRectangle)) {
        throw "Windows n'a pas pu lire les dimensions de la fenêtre '$($window.name)'."
      }
      $currentWidth = [Math]::Max(1, $currentRectangle.Right - $currentRectangle.Left)
      $currentHeight = [Math]::Max(1, $currentRectangle.Bottom - $currentRectangle.Top)
      $moved = [LaunchAIWindow]::SetWindowPos($handle, [IntPtr]::Zero, $x, $y, $currentWidth, $currentHeight, 0x0044)
      if (-not $moved) {
        throw "Windows n'a pas pu déplacer la fenêtre '$($window.name)' vers l'écran choisi."
      }
      [void][LaunchAIWindow]::ShowWindowAsync($handle, 3)
    } else {

      $outerRectangle = New-Object LaunchAIWindowRectangle
      $visibleRectangle = New-Object LaunchAIWindowRectangle
      if (-not [LaunchAIWindow]::GetWindowRect($handle, [ref]$outerRectangle)) {
        throw "Windows n'a pas pu lire le cadre de la fenêtre '$($window.name)'."
      }
      $frameResult = [LaunchAIWindow]::DwmGetWindowAttribute(
        $handle,
        9,
        [ref]$visibleRectangle,
        [Runtime.InteropServices.Marshal]::SizeOf([type][LaunchAIWindowRectangle])
      )
      if ($frameResult -ne 0) {
        $frameError = '0x{0:X8}' -f [uint32]$frameResult
        throw "Windows n'a pas pu mesurer le cadre visible de '$($window.name)' (code $frameError)."
      }
      $leftInset = $visibleRectangle.Left - $outerRectangle.Left
      $topInset = $visibleRectangle.Top - $outerRectangle.Top
      $rightInset = $outerRectangle.Right - $visibleRectangle.Right
      $bottomInset = $outerRectangle.Bottom - $visibleRectangle.Bottom
      $x -= $leftInset
      $y -= $topInset
      $width += $leftInset + $rightInset
      $height += $topInset + $bottomInset

      $moved = [LaunchAIWindow]::SetWindowPos($handle, [IntPtr]::Zero, $x, $y, $width, $height, 0x0044)
      if (-not $moved) {
        throw "Windows n'a pas pu positionner la fenêtre de '$($window.path)'."
      }
    }
    [void]$results.Add(@{ success = $true; started = $started })
  } catch {
    [void]$results.Add(@{ success = $false; started = $started; error = $_.Exception.Message })
  }
}
ConvertTo-Json -InputObject @($results.ToArray()) -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function runWorkspace(windows, signal) {
  if (process.platform !== "win32") {
    throw new Error("Le positionnement des fenêtres est disponible uniquement sous Windows.");
  }
  if (!Array.isArray(windows) || windows.length === 0 || windows.length > 12) {
    throw new Error("Une commande doit contenir entre 1 et 12 fenêtres.");
  }

  const allowedPlacements = new Set(["left", "right", "top", "bottom", "maximize"]);
  const normalizedWindows = windows.map((window) => {
    if (!window || typeof window.path !== "string" || !window.path.trim()) {
      throw new Error("Choisis une application pour chaque fenêtre.");
    }
    if (!allowedPlacements.has(window.placement)) {
      throw new Error("Choisis un placement valide pour chaque fenêtre.");
    }
    const launchType = typeof window.launchType === "string" ? window.launchType : "";
    if (launchType && launchType !== "appx") {
      throw new Error("Type de lancement non reconnu.");
    }
    const appId = typeof window.appId === "string" ? window.appId.trim() : "";
    if (launchType === "appx" && !appId) {
      throw new Error("L'identifiant de l'application Microsoft Store est manquant.");
    }
    return {
      path: window.path.trim(),
      name: typeof window.name === "string" ? window.name : "",
      launchType,
      appId,
      arguments: typeof window.arguments === "string" ? window.arguments : "",
      workingDirectory: typeof window.workingDirectory === "string" ? window.workingDirectory : "",
      displayId: typeof window.displayId === "string" ? window.displayId : "",
      placement: window.placement
    };
  });

  const payload = Buffer.from(JSON.stringify(normalizedWindows), "utf8").toString("base64");
  const encodedScript = Buffer.from(WINDOW_LAYOUT_SCRIPT, "utf16le").toString("base64");

  return new Promise((resolve, reject) => {
    const processHandle = spawn("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-EncodedCommand",
      encodedScript
    ], { windowsHide: true, signal });
    processHandle.stdin.on("error", reject);
    processHandle.stdin.end(payload + "\n");
    let stderr = "";
    let stdout = "";

    processHandle.stdout.setEncoding("utf8");
    processHandle.stderr.setEncoding("utf8");
    processHandle.stdout.on("data", (chunk) => { stdout += chunk; });
    processHandle.stderr.on("data", (chunk) => { stderr += chunk; });
    processHandle.on("error", reject);
    processHandle.on("close", (code) => {
      if (code === 0) {
        try {
          const results = JSON.parse(stdout);
          if (!Array.isArray(results) || results.length !== normalizedWindows.length) {
            throw new Error();
          }
          resolve(results.map((result, index) => ({
            ...result,
            index,
            name: normalizedWindows[index].name || normalizedWindows[index].path
          })));
        } catch {
          reject(new Error("Le résultat du placement des fenêtres est illisible."));
        }
      } else {
        reject(new Error(stderr.trim() || `Le lancement des fenêtres a échoué (code ${code}).`));
      }
    });
  });
}

ipcMain.handle("commands:run", async (_event, command) => {
  if (!command || typeof command.name !== "string") {
    throw new Error("Commande invalide.");
  }
  return runWorkspace(command.windows);
});

ipcMain.handle("shell:open", async (_event, action) => {
  if (action.type === "openUrl") {
    await shell.openExternal(action.value);
  } else if (action.type === "openPath") {
    await shell.openPath(action.value);
  } else if (action.type === "runCommand") {
    const child = spawn(action.value, action.args || [], {
      cwd: action.cwd || os.homedir(),
      detached: true,
      stdio: "ignore",
      shell: process.platform === "win32"
    });
    child.unref();
  }
  return { success: true };
});

const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

function isLocalProvider(providerUrl) {
  try {
    const hostname = new URL(providerUrl).hostname.toLowerCase();
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
  } catch {
    return false;
  }
}

function getGmailStatus() {
  const settings = readJson(settingsFile, {});
  const status = {
    configured: typeof settings.gmailClientId === "string" && Boolean(settings.gmailClientId.trim()),
    clientSecretConfigured: false,
    connected: false,
    localProvider: isLocalProvider(settings.providerUrl),
    error: ""
  };
  if (status.configured && gmailClientSecretFile && fs.existsSync(gmailClientSecretFile)) {
    try {
      status.clientSecretConfigured = Boolean(readGmailClientSecret(settings.gmailClientId));
    } catch (error) {
      status.error = error.message;
    }
  }
  if (!gmailTokenFile || !fs.existsSync(gmailTokenFile)) return status;

  try {
    const token = readGmailToken();
    if (token.clientId !== settings.gmailClientId) {
      status.error = "Le client OAuth Gmail a changé. Reconnecte le compte Gmail.";
    } else if (!token.refreshToken) {
      status.error = "Le jeton Gmail est incomplet. Reconnecte le compte Gmail.";
    } else if (!status.clientSecretConfigured && !status.error) {
      status.error = "Le secret client OAuth Gmail est manquant. Ajoute-le dans les réglages.";
    } else if (!status.error) {
      status.connected = true;
    }
  } catch (error) {
    status.error = error.message;
  }
  return status;
}

function readGmailClientSecret(clientId) {
  if (!gmailClientSecretFile || !fs.existsSync(gmailClientSecretFile)) return "";
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le stockage sécurisé de Windows n'est pas disponible.");
  }
  let credentialsData;
  try {
    credentialsData = safeStorage.decryptString(fs.readFileSync(gmailClientSecretFile));
  } catch (error) {
    throw new Error(`Impossible de lire le secret client Gmail chiffré : ${error.message}`);
  }
  let credentials;
  try {
    credentials = JSON.parse(credentialsData);
  } catch {
    throw new Error("Le secret client Gmail enregistré est invalide.");
  }
  if (!credentials || typeof credentials.clientId !== "string" || typeof credentials.clientSecret !== "string") {
    throw new Error("Le secret client Gmail enregistré est invalide.");
  }
  if (credentials.clientId !== clientId) return "";
  return credentials.clientSecret;
}

function writeGmailClientSecret(clientId, clientSecret) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le stockage sécurisé de Windows n'est pas disponible.");
  }
  fs.writeFileSync(gmailClientSecretFile, safeStorage.encryptString(JSON.stringify({
    clientId,
    clientSecret
  })));
}

function readGmailToken() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le stockage sécurisé de Windows n'est pas disponible.");
  }
  let tokenData;
  try {
    tokenData = safeStorage.decryptString(fs.readFileSync(gmailTokenFile));
  } catch (error) {
    throw new Error(`Impossible de lire le jeton Gmail chiffré : ${error.message}`);
  }
  try {
    const token = JSON.parse(tokenData);
    if (!token || typeof token.clientId !== "string" || typeof token.refreshToken !== "string") {
      throw new Error("Le jeton Gmail ne contient pas les champs requis.");
    }
    return token;
  } catch (error) {
    throw new Error(`Le jeton Gmail est invalide : ${error.message}`);
  }
}

function writeGmailToken(token) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le stockage sécurisé de Windows n'est pas disponible.");
  }
  fs.writeFileSync(gmailTokenFile, safeStorage.encryptString(JSON.stringify(token)));
}

async function disconnectGmail() {
  let revokeError;
  if (gmailTokenFile && fs.existsSync(gmailTokenFile)) {
    try {
      const token = readGmailToken();
      await requestGoogleJson("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: token.refreshToken }).toString()
      });
    } catch (error) {
      revokeError = error;
    }
    fs.unlinkSync(gmailTokenFile);
  }
  const status = getGmailStatus();
  if (revokeError) {
    throw new Error(`Le jeton local a été supprimé, mais Google n'a pas pu révoquer l'accès : ${revokeError.message}`);
  }
  return status;
}

function waitForGmailAuthorization(clientId) {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(32).toString("hex");

  return new Promise((resolve, reject) => {
    let redirectUri = "";
    let timeout;
    let settled = false;
    const server = http.createServer((request, response) => {
      const remoteAddress = request.socket.remoteAddress;
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress)) {
        response.writeHead(403).end();
        return;
      }
      if (request.method !== "GET") {
        response.writeHead(405).end();
        return;
      }

      let callbackUrl;
      try {
        callbackUrl = new URL(request.url, redirectUri);
      } catch {
        response.writeHead(400).end();
        return;
      }
      if (callbackUrl.pathname !== "/") {
        response.writeHead(404).end();
        return;
      }
      if (callbackUrl.searchParams.get("state") !== state) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
          .end("État OAuth invalide. Tu peux fermer cette page et réessayer.");
        return;
      }
      const oauthError = callbackUrl.searchParams.get("error");
      if (oauthError) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
          .end("La connexion Gmail a été refusée. Tu peux fermer cette page.");
        finish(new Error(`Google a refusé la connexion Gmail (${oauthError}).`));
        return;
      }
      const code = callbackUrl.searchParams.get("code");
      if (!code) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
          .end("Code d'autorisation manquant. Ferme cette page et réessaie.");
        finish(new Error("Google n'a pas renvoyé de code d'autorisation Gmail."));
        return;
      }
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8"
      }).end("Gmail est connecté. Tu peux revenir dans Venom.");
      finish(null, { code, redirectUri, verifier });
    });

    function finish(error, result) {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (server.listening) server.close();
      if (error) reject(error);
      else resolve(result);
    }

    server.on("error", (error) => {
      finish(new Error(`Impossible de démarrer la connexion locale Gmail : ${error.message}`));
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        finish(new Error("Impossible de trouver le port de connexion Gmail."));
        return;
      }
      redirectUri = `http://127.0.0.1:${address.port}`;
      const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorizationUrl.searchParams.set("client_id", clientId);
      authorizationUrl.searchParams.set("redirect_uri", redirectUri);
      authorizationUrl.searchParams.set("response_type", "code");
      authorizationUrl.searchParams.set("scope", GMAIL_READONLY_SCOPE);
      authorizationUrl.searchParams.set("access_type", "offline");
      authorizationUrl.searchParams.set("prompt", "consent");
      authorizationUrl.searchParams.set("state", state);
      authorizationUrl.searchParams.set("code_challenge", challenge);
      authorizationUrl.searchParams.set("code_challenge_method", "S256");
      timeout = setTimeout(() => {
        finish(new Error("La connexion Gmail a expiré. Réessaie depuis les réglages."));
      }, 180000);
      shell.openExternal(authorizationUrl.toString()).catch((error) => {
        finish(new Error(`Impossible d'ouvrir la page de connexion Google : ${error.message}`));
      });
    });
  });
}

async function connectGmail(clientId, clientSecret) {
  if (typeof clientId !== "string" || !clientId.trim()) {
    throw new Error("Ajoute d'abord l'identifiant OAuth Gmail dans les réglages.");
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le stockage sécurisé de Windows n'est pas disponible; le jeton Gmail ne sera pas enregistré.");
  }

  const normalizedClientId = clientId.trim();
  const providedClientSecret = typeof clientSecret === "string" ? clientSecret.trim() : "";
  if (providedClientSecret) {
    writeGmailClientSecret(normalizedClientId, providedClientSecret);
  }
  const normalizedClientSecret = providedClientSecret || readGmailClientSecret(normalizedClientId);
  if (!normalizedClientSecret) {
    throw new Error("Ajoute aussi le secret client OAuth Gmail dans les réglages.");
  }
  const authorization = await waitForGmailAuthorization(normalizedClientId);
  const tokenResponse = await requestGoogleJson("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: normalizedClientId,
      client_secret: normalizedClientSecret,
      code: authorization.code,
      code_verifier: authorization.verifier,
      grant_type: "authorization_code",
      redirect_uri: authorization.redirectUri
    }).toString()
  });
  if (!tokenResponse.access_token || !tokenResponse.refresh_token) {
    throw new Error("Google n'a pas fourni les jetons Gmail requis. Vérifie le type « Application de bureau » et réessaie.");
  }
  writeGmailToken({
    clientId: normalizedClientId,
    accessToken: tokenResponse.access_token,
    refreshToken: tokenResponse.refresh_token,
    expiresAt: Date.now() + Number(tokenResponse.expires_in || 3600) * 1000
  });
  return getGmailStatus();
}

function requestGoogleJson(urlString, options = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(new URL(urlString), {
      method: options.method || "GET",
      signal: options.signal,
      headers: options.headers || {}
    }, (response) => {
      let data = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        data += chunk;
        if (data.length > 2_000_000) {
          request.destroy(new Error("La réponse de Google est trop volumineuse."));
        }
      });
      response.on("end", () => {
        let result;
        try {
          result = data ? JSON.parse(data) : {};
        } catch {
          reject(new Error("Google a renvoyé une réponse JSON invalide."));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const detail = result.error_description || result.error?.message || result.error || "Erreur inconnue";
          reject(new Error(`Google a refusé la requête (${response.statusCode}) : ${String(detail).slice(0, 300)}`));
          return;
        }
        resolve(result);
      });
    });
    request.setTimeout(15000, () => {
      request.destroy(new Error("La requête vers Google a dépassé le délai d'attente."));
    });
    request.on("error", (error) => {
      reject(new Error(`Connexion à Google impossible : ${error.message}`));
    });
    if (options.body) request.write(options.body);
    request.end();
  });
}

async function getGmailAccessToken(signal) {
  const settings = readJson(settingsFile, {});
  const token = readGmailToken();
  if (token.clientId !== settings.gmailClientId) {
    throw new Error("Le client OAuth Gmail a changé. Reconnecte le compte Gmail.");
  }
  if (token.accessToken && token.expiresAt > Date.now() + 60000) {
    return token.accessToken;
  }

  const clientSecret = readGmailClientSecret(token.clientId);
  if (!clientSecret) {
    throw new Error("Le secret client OAuth Gmail est manquant. Ajoute-le dans les réglages puis reconnecte Gmail.");
  }
  let refreshed;
  try {
    refreshed = await requestGoogleJson("https://oauth2.googleapis.com/token", {
      signal,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: token.clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: token.refreshToken
      }).toString()
    });
  } catch (error) {
    if (error.message.includes("invalid_grant")) {
      throw new Error("L'autorisation Gmail a expiré. Déconnecte puis reconnecte ton compte dans les réglages.");
    }
    throw error;
  }
  if (!refreshed.access_token) {
    throw new Error("Google n'a pas renvoyé de jeton d'accès Gmail valide.");
  }
  token.accessToken = refreshed.access_token;
  token.expiresAt = Date.now() + Number(refreshed.expires_in || 3600) * 1000;
  writeGmailToken(token);
  return token.accessToken;
}

function collectGmailText(part, textParts) {
  if (!part) return;
  const disposition = part.headers?.find((header) => header.name?.toLowerCase() === "content-disposition")?.value || "";
  if (part.filename || disposition.toLowerCase().includes("attachment")) return;
  if (part.body?.data) {
    const bytes = Buffer.from(part.body.data, "base64url");
    const contentType = part.headers?.find((header) => header.name?.toLowerCase() === "content-type")?.value || "";
    const charset = /charset="?([^;"\s]+)"?/i.exec(contentType)?.[1] || "utf-8";
    let decoded;
    try {
      decoded = new TextDecoder(charset).decode(bytes);
    } catch {
      decoded = bytes.toString("utf8");
    }
    if (part.mimeType === "text/plain") textParts.plain.push(decoded);
    if (part.mimeType === "text/html") textParts.html.push(decoded);
  }
  (part.parts || []).forEach((child) => collectGmailText(child, textParts));
}

function decodeMimeHeader(value) {
  return value
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_match, charset, encoding, encoded) => {
      let bytes;
      if (encoding.toLowerCase() === "b") {
        bytes = Buffer.from(encoded, "base64");
      } else {
        const decoded = encoded.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_code, hex) => (
          String.fromCharCode(Number.parseInt(hex, 16))
        ));
        bytes = Buffer.from(decoded, "binary");
      }
      try {
        return new TextDecoder(charset).decode(bytes);
      } catch {
        return bytes.toString("utf8");
      }
    });
}

function getGmailMessageExcerpt(payload) {
  const textParts = { plain: [], html: [] };
  collectGmailText(payload, textParts);
  if (textParts.plain.length) {
    return textParts.plain.join("\n").replace(/\u0000/g, "").trim().slice(0, 2000);
  }
  return textParts.html
    .join("\n")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/\u0000/g, "")
    .split("\n")
    .map(stripHtml)
    .filter(Boolean)
    .join("\n")
    .slice(0, 2000);
}

async function countNewInboxMessages(since, signal) {
  const accessToken = await getGmailAccessToken(signal);
  const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  url.searchParams.set("q", "in:inbox after:" + Math.floor(since / 1000));
  url.searchParams.set("maxResults", "500");
  let count = 0;
  let pageToken;
  do {
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = await requestGoogleJson(url.toString(), {
      signal,
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    count += page.messages?.length || 0;
    pageToken = page.nextPageToken;
  } while (pageToken);
  return count;
}

async function searchGmail(query, signal) {
  signal?.throwIfAborted();
  if (typeof query !== "string") {
    throw new Error("La recherche Gmail doit être du texte.");
  }
  let normalizedQuery = query.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (/^after:\d+h$/i.test(normalizedQuery)) normalizedQuery = "";
  if (normalizedQuery.length > 200) {
    throw new Error("La recherche Gmail est limitée à 200 caractères.");
  }
  const accessToken = await getGmailAccessToken(signal);
  const listUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  listUrl.searchParams.set("maxResults", "5");
  listUrl.searchParams.set("q", normalizedQuery || "in:inbox");
  const list = await requestGoogleJson(listUrl.toString(), {
    signal,
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const ids = Array.isArray(list.messages)
    ? list.messages.filter((item) => item && typeof item.id === "string").slice(0, 5)
    : [];
  const messages = [];
  for (const item of ids) {
    const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`;
    const message = await requestGoogleJson(url, {
      signal,
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const headers = message.payload?.headers || [];
    const headerValue = (name) => decodeMimeHeader(
      headers.find((header) => header.name?.toLowerCase() === name)?.value || ""
    );
    const dateHeader = headerValue("date");
    const internalDate = Number(message.internalDate);
    const hasInternalDate = Number.isFinite(internalDate) && internalDate > 0;
    const parsedHeaderDate = Date.parse(dateHeader);
    messages.push({
      from: headerValue("from").slice(0, 300),
      date: hasInternalDate
        ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(internalDate))
        : dateHeader.slice(0, 100),
      subject: headerValue("subject").slice(0, 300),
      snippet: stripHtml(message.snippet || "").slice(0, 500),
      excerpt: getGmailMessageExcerpt(message.payload),
      sortTimestamp: hasInternalDate ? internalDate : (Number.isFinite(parsedHeaderDate) ? parsedHeaderDate : 0)
    });
  }
  messages.sort((left, right) => right.sortTimestamp - left.sortTimestamp);
  return {
    query: normalizedQuery,
    messages: messages.map(({ sortTimestamp, ...message }) => message)
  };
}

function decodeHtmlEntities(value) {
  const namedEntities = {
    amp: "&",
    apos: "'",
    gt: ">",
    hellip: "…",
    ldquo: "“",
    lsquo: "‘",
    lt: "<",
    mdash: "—",
    ndash: "–",
    nbsp: " ",
    quot: "\"",
    rdquo: "”",
    rsquo: "’"
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
    if (code[0] === "#") {
      const number = code[1].toLowerCase() === "x"
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10);
      return Number.isInteger(number) && number >= 0 && number <= 0x10ffff
        ? String.fromCodePoint(number)
        : entity;
    }
    return namedEntities[code.toLowerCase()] || entity;
  });
}

function stripHtml(value) {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function getSearchResultUrl(href) {
  let url;
  try {
    url = new URL(decodeHtmlEntities(href), "https://html.duckduckgo.com");
    if (url.hostname.toLowerCase() === "duckduckgo.com" && url.pathname === "/l/") {
      const destination = url.searchParams.get("uddg");
      if (!destination) return "";
      url = new URL(destination);
    }
  } catch {
    return "";
  }
  return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
}

function searchWeb(query, signal) {
  if (typeof query !== "string") {
    throw new Error("La requête de recherche doit être du texte.");
  }
  const normalizedQuery = query.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!normalizedQuery || normalizedQuery.length > 200) {
    throw new Error("La requête de recherche doit contenir entre 1 et 200 caractères.");
  }

  const searchUrl = new URL("https://html.duckduckgo.com/html/");
  searchUrl.searchParams.set("q", normalizedQuery);

  return new Promise((resolve, reject) => {
    const request = https.get(searchUrl, {
      signal,
      headers: {
        Accept: "text/html",
        "User-Agent": "LaunchAI/1.0"
      }
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Le moteur de recherche a répondu avec le code ${response.statusCode || "inconnu"}.`));
        return;
      }

      response.setEncoding("utf8");
      let html = "";
      response.on("data", (chunk) => {
        html += chunk;
        if (html.length > 2_000_000) {
          request.destroy(new Error("La réponse du moteur de recherche est trop volumineuse."));
        }
      });
      response.on("end", () => {
        const anchors = [...html.matchAll(/<a\b[^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)];
        const seenUrls = new Set();
        const results = [];

        anchors.forEach((anchor, index) => {
          if (results.length >= 5) return;
          const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(anchor[0])?.[2];
          const url = href ? getSearchResultUrl(href) : "";
          const title = stripHtml(anchor[1]);
          if (!url || !title || seenUrls.has(url)) return;

          const blockEnd = anchors[index + 1]?.index ?? html.length;
          const resultBlock = html.slice(anchor.index, blockEnd);
          const snippetMatch = /<(?:a|div|span)\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(resultBlock);
          seenUrls.add(url);
          results.push({
            title: title.slice(0, 200),
            url,
            snippet: snippetMatch ? stripHtml(snippetMatch[1]).slice(0, 500) : ""
          });
        });

        if (!results.length) {
          reject(new Error("La recherche web n'a renvoyé aucun résultat exploitable."));
          return;
        }
        resolve({ query: normalizedQuery, results });
      });
    });

    request.setTimeout(15000, () => {
      request.destroy(new Error("La recherche web a dépassé le délai d'attente."));
    });
    request.on("error", reject);
  });
}

registerChatHandler({
  ipcMain,
  setMode: setVenomMode,
  getSettings: () => readJson(settingsFile, {}),
  getCommands: () => readJson(commandsFile, []),
  isLocalProvider,
  getGmailStatus,
  searchGmail,
  searchWeb,
  runWorkspace,
  getMissions,
  getPlanning,
  savePlanning,
  getMissionRecap,
  getWorkBriefing,
  getMissionTime: (id) => missionTime(getMissionTimeState(), id),
  controlMedia: controlSpotify,
  openLatestApp: async () => {
    const [recent] = await getRecentApps();
    if (!recent) return "Windows n’a remonté aucune application récente.";
    const error = await shell.openPath(recent.path);
    return error ? `Impossible d’ouvrir ${recent.name}.` : `${recent.name} ouvert.`;
  },
  runMission,
  postJson
});
