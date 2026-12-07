"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("overlayLicense", {
  status: () => ipcRenderer.invoke("license:status"),
  pair: () => ipcRenderer.invoke("license:pair"),
  approval: () => ipcRenderer.invoke("license:approval"),
  verify: () => ipcRenderer.invoke("license:verify"),
  quit: () => ipcRenderer.send("license:quit"),
  signOut: () => ipcRenderer.invoke("license:signout"),
  watch: (fn) => { if (typeof fn === "function") ipcRenderer.on("license:state", (_event, state) => fn(state)); },
});
