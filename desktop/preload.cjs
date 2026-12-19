const { contextBridge, ipcRenderer } = require('electron');

// Narrow, read-only metadata API. No filesystem paths or arbitrary URLs are accepted from the page.
contextBridge.exposeInMainWorld('flyLauncherDesktop', Object.freeze({
  cacheLatestMinecraftMetadata: () => ipcRenderer.invoke('minecraft:cache-latest-metadata'),
  getMinecraftMetadataStatus: () => ipcRenderer.invoke('minecraft:metadata-status'),
  downloadLatestMinecraftClient: () => ipcRenderer.invoke('minecraft:download-latest-client'),
  downloadCoreDependencies: () => ipcRenderer.invoke('minecraft:download-core-dependencies'),
  installJavaRuntime: () => ipcRenderer.invoke('minecraft:install-java-runtime'),
  prepareNativeLibraries: () => ipcRenderer.invoke('minecraft:prepare-native-libraries'),
  buildLaunchConfig: () => ipcRenderer.invoke('minecraft:build-launch-config')
}));
