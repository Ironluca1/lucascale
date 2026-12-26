const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lucascaleShell", {
	minimize: () => ipcRenderer.send("shell-window", "minimize"),
	maximize: () => ipcRenderer.send("shell-window", "maximize"),
	close: () => ipcRenderer.send("shell-window", "close"),
});
