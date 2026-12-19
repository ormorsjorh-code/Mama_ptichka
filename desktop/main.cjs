const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const fsSync = require('node:fs');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const META_HOST = 'piston-meta.mojang.com';
const CLIENT_HOSTS = new Set(['piston-data.mojang.com', 'launcher.mojang.com']);

async function fetchJson(url, expectedSha1) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== META_HOST) {
    throw new Error('Разрешён только официальный сервер метаданных Mojang.');
  }
  const response = await fetch(parsed, { signal: AbortSignal.timeout(20000), redirect: 'error' });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 15 * 1024 * 1024) throw new Error('Файл метаданных слишком большой.');
  if (expectedSha1) {
    const actual = crypto.createHash('sha1').update(bytes).digest('hex');
    if (actual !== expectedSha1.toLowerCase()) throw new Error('SHA-1 метаданных не совпал.');
  }
  return JSON.parse(bytes.toString('utf8'));
}

function registerMetadataIpc() {
  ipcMain.handle('minecraft:cache-latest-metadata', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry || !/^[A-Za-z0-9._-]{1,80}$/.test(id) || !/^[a-f0-9]{40}$/i.test(entry.sha1 || '')) {
      throw new Error('Официальный манифест имеет неожиданный формат.');
    }
    const versionData = await fetchJson(entry.url, entry.sha1);
    if (versionData.id !== id) throw new Error('ID версии в метаданных не совпал.');
    const dir = path.join(app.getPath('userData'), 'minecraft-metadata', id);
    await fs.mkdir(dir, { recursive: true });
    const target = path.join(dir, 'version.json');
    const temp = target + '.tmp';
    await fs.writeFile(temp, JSON.stringify(versionData, null, 2), { mode: 0o600 });
    await fs.rename(temp, target);
    await fs.writeFile(path.join(dir, 'manifest-entry.json'), JSON.stringify({
      id, type: entry.type, releaseTime: entry.releaseTime, sha1: entry.sha1,
      source: entry.url, cachedAt: new Date().toISOString()
    }, null, 2), { mode: 0o600 });
    return { id, path: target, cachedAt: new Date().toISOString() };
  });


  ipcMain.handle('minecraft:download-latest-client', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry || !/^[A-Za-z0-9._-]{1,80}$/.test(id)) throw new Error('Не найдена последняя стабильная версия.');
    const versionData = await fetchJson(entry.url, entry.sha1);
    if (versionData.id !== id) throw new Error('ID версии не совпал.');
    const client = versionData?.downloads?.client;
    if (!client || !/^[a-f0-9]{40}$/i.test(client.sha1 || '') ||
        !Number.isSafeInteger(client.size) || client.size <= 0 || client.size > 1024 * 1024 * 1024) {
      throw new Error('В манифесте отсутствуют корректные данные клиентского файла.');
    }
    const url = new URL(client.url);
    if (url.protocol !== 'https:' || !CLIENT_HOSTS.has(url.hostname)) throw new Error('Недопустимый CDN для клиентского файла.');
    const dir = path.join(app.getPath('userData'), 'minecraft', 'versions', id);
    await fs.mkdir(dir, { recursive: true });
    const target = path.join(dir, id + '.jar');
    const temp = target + '.download';
    const response = await fetch(url, { signal: AbortSignal.timeout(180000), redirect: 'error' });
    if (!response.ok || !response.body) throw new Error('HTTP ' + response.status);
    const hash = crypto.createHash('sha1');
    let bytes = 0;
    const verifier = new Transform({
      transform(chunk, encoding, callback) {
        bytes += chunk.length;
        if (bytes > client.size) return callback(new Error('Размер загрузки превысил ожидаемый.'));
        hash.update(chunk);
        callback(null, chunk);
      }
    });
    try {
      await pipeline(response.body, verifier, fsSync.createWriteStream(temp, { mode: 0o600 }));
      const actual = hash.digest('hex');
      if (bytes !== client.size) throw new Error('Размер JAR не совпал с манифестом Mojang.');
      if (actual !== client.sha1.toLowerCase()) throw new Error('SHA-1 JAR не совпал. Файл удалён.');
      await fs.rename(temp, target);
      return { id, bytes, sha1: actual };
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  });

  ipcMain.handle('minecraft:metadata-status', async () => {
    const root = path.join(app.getPath('userData'), 'minecraft-metadata');
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      const versions = [];
      for (const entry of entries) {
        if (!entry.isDirectory() || !/^[A-Za-z0-9._-]{1,80}$/.test(entry.name)) continue;
        try {
          const stat = await fs.stat(path.join(root, entry.name, 'version.json'));
          versions.push({ id: entry.name, bytes: stat.size, modifiedAt: stat.mtime.toISOString() });
        } catch {}
      }
      return { directory: root, versions };
    } catch (error) {
      if (error.code === 'ENOENT') return { directory: root, versions: [] };
      throw error;
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 620,
    backgroundColor: '#0c111b',
    title: 'FlyLauncher Community',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
}
app.whenReady().then(() => {
  registerMetadataIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
