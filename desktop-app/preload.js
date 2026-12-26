const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lucascaleDesktop", {
	platform: process.platform,
	notifySession: (payload) => ipcRenderer.send("session-from-page", payload),
});
