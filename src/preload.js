const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("launchAI", {
  checkLocalVoice: () => ipcRenderer.invoke("local-voice:check"),
  transcribeLocalVoice: (audio) => ipcRenderer.invoke("local-voice:transcribe", audio),
  speakLocalVoice: (text) => ipcRenderer.invoke("local-voice:speak", text),
  stopLocalVoice: () => ipcRenderer.invoke("local-voice:stop"),
  setMode: (mode) => ipcRenderer.invoke("settings:mode", mode),
  getWorkBriefing: () => ipcRenderer.invoke("work:briefing"),
  playWorkMusic: () => ipcRenderer.invoke("work:music"),
  onModeChanged: (callback) => {
    ipcRenderer.on("settings:mode-changed", (_event, mode) => callback(mode));
  },
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (settings) => ipcRenderer.invoke("settings:set", settings),
  getGmailStatus: () => ipcRenderer.invoke("gmail:status"),
  connectGmail: (clientSecret) => ipcRenderer.invoke("gmail:connect", { clientSecret }),
  disconnectGmail: () => ipcRenderer.invoke("gmail:disconnect"),
  getPlanning: () => ipcRenderer.invoke("planning:list"),
  savePlanningEntry: (entry) => ipcRenderer.invoke("planning:save", entry),
  deletePlanningEntry: (id) => ipcRenderer.invoke("planning:delete", id),
  openMissionFolder: (id) => ipcRenderer.invoke("missions:open-folder", id),
  getMissionTimer: (id) => ipcRenderer.invoke("missions:timer", id),
  toggleMissionTimer: (id) => ipcRenderer.invoke("missions:toggle-timer", id),
  getMissionRecap: (id) => ipcRenderer.invoke("missions:recap", id),
  getMissions: () => ipcRenderer.invoke("missions:get"),
  saveMission: (mission) => ipcRenderer.invoke("missions:save", mission),
  deleteMission: (id) => ipcRenderer.invoke("missions:delete", id),
  runMission: (id) => ipcRenderer.invoke("missions:run", id),
  pickMissionFolder: () => ipcRenderer.invoke("missions:choose-folder"),
  getProfiles: () => ipcRenderer.invoke("profiles:get"),
  setProfiles: (profiles) => ipcRenderer.invoke("profiles:set", profiles),
  getCommands: () => ipcRenderer.invoke("commands:get"),
  setCommands: (commands) => ipcRenderer.invoke("commands:set", commands),
  getApplications: () => ipcRenderer.invoke("commands:applications"),
  getRecentApps: () => ipcRenderer.invoke("launcher:recent"),
  openRecentApp: (id) => ipcRenderer.invoke("launcher:open-recent", id),
  getDisplays: () => ipcRenderer.invoke("commands:displays"),
  runCommand: (command) => ipcRenderer.invoke("commands:run", command),
  runAction: (action) => ipcRenderer.invoke("shell:open", action),
  sendChat: (messages, requestId, missionId, voice) => ipcRenderer.invoke("chat:send", { messages, requestId, missionId, voice }),
  stopChat: (requestId) => ipcRenderer.invoke("chat:stop", requestId),
  onChatUpdate: (callback) => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on("chat:update", listener);
    return () => ipcRenderer.removeListener("chat:update", listener);
  }
});
