import { contextBridge, ipcRenderer } from "electron";
import { CHANNELS, type WeekApi } from "./ipc";

const api: WeekApi = {
  getState: () => ipcRenderer.invoke(CHANNELS.getState),
  submit: (text) => ipcRenderer.invoke(CHANNELS.submit, text),
  saveSettings: (input) => ipcRenderer.invoke(CHANNELS.saveSettings, input),
  openSettings: () => ipcRenderer.invoke(CHANNELS.openSettings),
  close: () => ipcRenderer.invoke(CHANNELS.close),
  onShow: (callback) => {
    ipcRenderer.on(CHANNELS.show, (_event, state) => callback(state));
  },
};

contextBridge.exposeInMainWorld("week", api);
