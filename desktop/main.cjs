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
const LIBRARY_HOSTS = new Set(['libraries.minecraft.net', 'repo.maven.apache.org', 'repo1.maven.org']);
const ASSET_HOST = 'resources.download.minecraft.net';
const RUNTIME_INDEX_URL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const RUNTIME_HOSTS = new Set(['piston-data.mojang.com']);

async function fetchJson(url, expectedSha1) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || ![META_HOST, 'launchermeta.mojang.com'].includes(parsed.hostname)) {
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


async function downloadVerified(url, target, expectedSha1, expectedSize, allowedHosts) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) throw new Error('Источник файла не входит в список разрешённых HTTPS-серверов.');
  if (!/^[a-f0-9]{40}$/i.test(expectedSha1 || '') || !Number.isSafeInteger(expectedSize) || expectedSize < 0 || expectedSize > 512 * 1024 * 1024) {
    throw new Error('Некорректные контрольные данные файла.');
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    const stat = await fs.stat(target);
    if (stat.size === expectedSize) {
      const existing = crypto.createHash('sha1');
      for await (const chunk of fsSync.createReadStream(target)) existing.update(chunk);
      if (existing.digest('hex') === expectedSha1.toLowerCase()) return false;
    }
  } catch {}
  const temp = target + '.download';
  const response = await fetch(parsed, { signal: AbortSignal.timeout(180000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('HTTP ' + response.status + ' при загрузке файла.');
  const hash = crypto.createHash('sha1');
  let bytes = 0;
  const verifier = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > expectedSize) return callback(new Error('Размер файла превысил ожидаемый.'));
      hash.update(chunk);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(response.body, verifier, fsSync.createWriteStream(temp, { mode: 0o600 }));
    if (bytes !== expectedSize || hash.digest('hex') !== expectedSha1.toLowerCase()) throw new Error('Размер или SHA-1 файла не совпал.');
    await fs.rename(temp, target);
    return true;
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

function ruleAllows(rules, features = {}) {
  if (!Array.isArray(rules) || !rules.length) return true;
  const current = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const arch = process.arch === 'ia32' ? 'x86' : process.arch === 'arm64' ? 'arm64' : 'x86_64';
  const osVersion = require('node:os').release();
  let allowed = false;
  for (const rule of rules) {
    const os = rule.os || {};
    if (os.name && os.name !== current) continue;
    if (os.arch && os.arch !== arch) continue;
    if (os.version) { try { if (!new RegExp(os.version).test(osVersion)) continue; } catch { continue; } }
    if (rule.features && Object.entries(rule.features).some(([key, value]) => Boolean(features[key]) !== Boolean(value))) continue;
    allowed = rule.action === 'allow';
  }
  return allowed;
}

async function extractNativeArchive(zipPath, destination) {
  const yauzl = require('yauzl');
  await fs.rm(destination, { recursive: true, force: true });
  await fs.mkdir(destination, { recursive: true });
  await new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (openError, zip) => {
      if (openError) return reject(openError);
      let count = 0;
      const fail = error => { try { zip.close(); } catch {} reject(error); };
      zip.on('error', fail);
      zip.on('entry', entry => {
        if (++count > 20000) return fail(new Error('В native-архиве слишком много записей.'));
        const name = entry.fileName.replace(/\\/g, '/');
        if (!name || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').includes('..')) return fail(new Error('Небезопасный путь в native-архиве.'));
        const mode = (entry.externalFileAttributes >>> 16) & 0xffff;
        if ((mode & 0o170000) === 0o120000) return fail(new Error('Символические ссылки в native-архиве запрещены.'));
        if (name.startsWith('META-INF/') || name === 'META-INF') { zip.readEntry(); return; }
        const output = path.resolve(destination, ...name.split('/'));
        const rel = path.relative(destination, output);
        if (rel.startsWith('..') || path.isAbsolute(rel)) return fail(new Error('Путь распаковки вышел за пределы каталога.'));
        if (entry.fileName.endsWith('/')) {
          fs.mkdir(output, { recursive: true }).then(() => zip.readEntry(), fail);
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          fs.mkdir(path.dirname(output), { recursive: true })
            .then(() => pipeline(stream, fsSync.createWriteStream(output, { flags: 'wx', mode: 0o600 })))
            .then(() => zip.readEntry(), fail);
        });
      });
      zip.on('end', () => { zip.close(); resolve(); });
      zip.readEntry();
    });
  });
  return destination;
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


  ipcMain.handle('minecraft:download-core-dependencies', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry || !/^[A-Za-z0-9._-]{1,80}$/.test(id)) throw new Error('Не найдена последняя стабильная версия.');
    const versionData = await fetchJson(entry.url, entry.sha1);
    if (versionData.id !== id) throw new Error('ID версии не совпал.');
    const root = path.join(app.getPath('userData'), 'minecraft');
    const versionDir = path.join(root, 'versions', id);
    const assetIndex = versionData.assetIndex;
    if (!assetIndex?.url || !/^[A-Za-z0-9._-]{1,80}$/.test(assetIndex.id) || !/^[a-f0-9]{40}$/i.test(assetIndex.sha1 || '')) {
      throw new Error('В метаданных отсутствует корректный индекс ресурсов.');
    }
    const indexUrl = new URL(assetIndex.url);
    if (indexUrl.protocol !== 'https:' || ![META_HOST, 'launchermeta.mojang.com'].includes(indexUrl.hostname)) throw new Error('Недопустимый источник индекса ресурсов.');
    const indexResponse = await fetch(indexUrl, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!indexResponse.ok) throw new Error('Не удалось получить индекс ресурсов.');
    const indexBytes = Buffer.from(await indexResponse.arrayBuffer());
    if (indexBytes.length > 50 * 1024 * 1024 || crypto.createHash('sha1').update(indexBytes).digest('hex') !== assetIndex.sha1.toLowerCase()) throw new Error('Индекс ресурсов не прошёл проверку SHA-1.');
    const index = JSON.parse(indexBytes.toString('utf8'));
    const indexPath = path.join(root, 'assets', 'indexes', assetIndex.id + '.json');
    await fs.mkdir(path.dirname(indexPath), { recursive: true });
    await fs.writeFile(indexPath + '.tmp', indexBytes, { mode: 0o600 });
    await fs.rename(indexPath + '.tmp', indexPath);
    let assetsDownloaded = 0, assetsReused = 0, librariesDownloaded = 0, librariesReused = 0;
    const objects = Object.values(index.objects || {});
    if (objects.length > 30000) throw new Error('Слишком много объектов в индексе ресурсов.');
    for (const object of objects) {
      const hash = object.hash;
      if (!/^[a-f0-9]{40}$/i.test(hash || '') || !Number.isSafeInteger(object.size) || object.size < 0) throw new Error('Некорректная запись ресурса.');
      const target = path.join(root, 'assets', 'objects', hash.slice(0, 2), hash);
      const changed = await downloadVerified('https://' + ASSET_HOST + '/' + hash.slice(0, 2) + '/' + hash, target, hash, object.size, new Set([ASSET_HOST]));
      if (changed) assetsDownloaded++; else assetsReused++;
    }
    for (const library of (versionData.libraries || [])) {
      if (!ruleAllows(library.rules) || library.natives) continue;
      const artifact = library.downloads?.artifact;
      if (!artifact) continue;
      const relative = artifact.path;
      if (typeof relative !== 'string' || relative.startsWith('/') || relative.split(/[\\/]/).includes('..')) throw new Error('Небезопасный путь библиотеки.');
      const changed = await downloadVerified(artifact.url, path.join(root, 'libraries', relative), artifact.sha1, artifact.size, LIBRARY_HOSTS);
      if (changed) librariesDownloaded++; else librariesReused++;
    }
    return { id, assetCount: objects.length, assetsDownloaded, assetsReused, librariesDownloaded, librariesReused, nativeLibrariesSkipped: (versionData.libraries || []).filter(x => x.natives && ruleAllows(x.rules)).length };
  });


  ipcMain.handle('minecraft:install-java-runtime', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry) throw new Error('Не найдена стабильная версия Minecraft.');
    const versionData = await fetchJson(entry.url, entry.sha1);
    const component = versionData.javaVersion?.component;
    const major = versionData.javaVersion?.majorVersion;
    if (typeof component !== 'string' || !/^[a-z0-9-]{1,80}$/.test(component)) throw new Error('Версия игры не указала корректный Java Runtime component.');
    const osKey = process.platform === 'win32'
      ? (process.arch === 'arm64' ? 'windows-arm64' : 'windows-x64')
      : process.platform === 'darwin'
        ? (process.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os')
        : (process.arch === 'arm64' ? 'linux-arm64' : 'linux');
    const index = await fetchJson(RUNTIME_INDEX_URL);
    const builds = index?.[osKey]?.[component];
    if (!Array.isArray(builds) || !builds.length) throw new Error('Для этой ОС нет опубликованной сборки Java Runtime: ' + osKey + ' / ' + component);
    const build = builds[0];
    if (!build.manifest?.url || !/^[a-f0-9]{40}$/i.test(build.manifest.sha1 || '')) throw new Error('Некорректный манифест Java Runtime.');
    const runtimeManifest = await fetchJson(build.manifest.url, build.manifest.sha1);
    const root = path.join(app.getPath('userData'), 'minecraft', 'runtime', component, osKey);
    const files = Object.entries(runtimeManifest.files || {});
    if (!files.length || files.length > 5000) throw new Error('Неожиданное число файлов Java Runtime.');
    let downloaded = 0, reused = 0, skippedLinks = 0, linksCreated = 0, linksReused = 0;
    for (const [relative, item] of files) {
      if (typeof relative !== 'string' || relative.startsWith('/') || relative.split(/[\\/]/).includes('..')) throw new Error('Небезопасный путь в runtime manifest.');
      const target = path.join(root, relative);
      if (item.type === 'directory') {
        await fs.mkdir(target, { recursive: true });
        continue;
      }
      if (item.type === 'link') {
        if (process.platform === 'win32') { skippedLinks++; continue; }
        if (typeof item.target !== 'string' || !item.target || path.isAbsolute(item.target)) throw new Error('Некорректная цель ссылки Java Runtime.');
        const resolvedTarget = path.resolve(path.dirname(target), item.target);
        const relativeTarget = path.relative(root, resolvedTarget);
        if (relativeTarget.startsWith('..') || path.isAbsolute(relativeTarget)) throw new Error('Ссылка Java Runtime выходит за пределы каталога установки.');
        await fs.mkdir(path.dirname(target), { recursive: true });
        try {
          const current = await fs.readlink(target);
          if (current === item.target) { linksReused++; continue; }
          await fs.rm(target, { recursive: true, force: true });
        } catch {}
        await fs.symlink(item.target, target);
        linksCreated++;
        continue;
      }
      const raw = item.downloads?.raw;
      if (item.type !== 'file' || !raw?.url) continue;
      const changed = await downloadVerified(raw.url, target, raw.sha1, raw.size, RUNTIME_HOSTS);
      if (changed) downloaded++; else reused++;
      if (item.executable && process.platform !== 'win32') await fs.chmod(target, 0o755);
    }
    const javaPath = process.platform === 'win32'
      ? path.join(root, 'bin', 'java.exe')
      : process.platform === 'darwin'
        ? path.join(root, 'jre.bundle', 'Contents', 'Home', 'bin', 'java')
        : path.join(root, 'bin', 'java');
    let javaExists = false;
    try { javaExists = (await fs.stat(javaPath)).isFile(); } catch {}
    return { gameVersion: id, component, majorVersion: major || null, osKey, downloaded, reused, linksCreated, linksReused, skippedLinks, javaPath, javaExists, complete: javaExists && skippedLinks === 0 };
  });




  ipcMain.handle('minecraft:prepare-native-libraries', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry || !/^[A-Za-z0-9._-]{1,80}$/.test(id)) throw new Error('Не найдена стабильная версия Minecraft.');
    const versionData = await fetchJson(entry.url, entry.sha1);
    if (versionData.id !== id) throw new Error('ID версии не совпал.');
    const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
    const arch = process.arch === 'ia32' ? '32' : '64';
    const root = path.join(app.getPath('userData'), 'minecraft');
    const nativeRoot = path.join(root, 'versions', id, 'natives');
    const classpath = [];
    const nativeArchives = [];
    let downloaded = 0, reused = 0, extracted = 0;
    for (const library of (versionData.libraries || [])) {
      if (!ruleAllows(library.rules)) continue;
      const downloads = library.downloads || {};
      const artifact = downloads.artifact;
      if (artifact) {
        if (typeof artifact.path !== 'string' || artifact.path.startsWith('/') || artifact.path.split(/[\\/]/).includes('..')) throw new Error('Небезопасный путь библиотеки.');
        const target = path.join(root, 'libraries', artifact.path);
        const changed = await downloadVerified(artifact.url, target, artifact.sha1, artifact.size, LIBRARY_HOSTS);
        if (changed) downloaded++; else reused++;
        classpath.push(target);
      }
      const nativeKey = library.natives?.[osName];
      if (!nativeKey) continue;
      const classifier = nativeKey.replaceAll('${arch}', arch);
      const nativeArtifact = downloads.classifiers?.[classifier];
      if (!nativeArtifact) continue;
      if (typeof nativeArtifact.path !== 'string' || nativeArtifact.path.startsWith('/') || nativeArtifact.path.split(/[\\/]/).includes('..')) throw new Error('Небезопасный путь native-библиотеки.');
      const target = path.join(root, 'libraries', nativeArtifact.path);
      const changed = await downloadVerified(nativeArtifact.url, target, nativeArtifact.sha1, nativeArtifact.size, LIBRARY_HOSTS);
      if (changed) downloaded++; else reused++;
      nativeArchives.push({ target, name: path.basename(nativeArtifact.path, '.jar') });
    }
    for (const archive of nativeArchives) {
      const destination = path.join(nativeRoot, archive.name);
      await extractNativeArchive(archive.target, destination);
      extracted++;
    }
    const clientJar = path.join(root, 'versions', id, id + '.jar');
    const result = { id, downloaded, reused, nativeArchives: nativeArchives.length, extracted, classpathEntries: classpath.length, nativeDirectory: nativeRoot, classpathFile: path.join(root, 'versions', id, 'classpath.json') };
    await fs.mkdir(path.dirname(result.classpathFile), { recursive: true });
    await fs.writeFile(result.classpathFile + '.tmp', JSON.stringify({ version: id, clientJar, libraries: classpath, nativeDirectory: nativeRoot, preparedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
    await fs.rename(result.classpathFile + '.tmp', result.classpathFile);
    return result;
  });



  ipcMain.handle('minecraft:build-launch-config', async () => {
    const manifest = await fetchJson(MANIFEST_URL);
    const id = manifest?.latest?.release;
    const entry = manifest?.versions?.find(v => v.id === id && v.type === 'release');
    if (!entry) throw new Error('Не найдена последняя стабильная версия.');
    const data = await fetchJson(entry.url, entry.sha1);
    if (data.id !== id) throw new Error('ID версии не совпал.');
    const root = path.join(app.getPath('userData'), 'minecraft');
    const versionRoot = path.join(root, 'versions', id);
    const clientJar = path.join(versionRoot, id + '.jar');
    const classpathPath = path.join(versionRoot, 'classpath.json');
    const classpathData = JSON.parse(await fs.readFile(classpathPath, 'utf8'));
    if (classpathData.version !== id || !Array.isArray(classpathData.libraries)) throw new Error('Сначала подготовьте библиотеки для этой версии.');
    await fs.access(clientJar);
    const component = data.javaVersion?.component;
    const osKey = process.platform === 'win32' ? (process.arch === 'arm64' ? 'windows-arm64' : 'windows-x64') : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os') : (process.arch === 'arm64' ? 'linux-arm64' : 'linux');
    const runtimeRoot = path.join(root, 'runtime', component, osKey);
    const javaPath = process.platform === 'win32' ? path.join(runtimeRoot, 'bin', 'java.exe') : process.platform === 'darwin' ? path.join(runtimeRoot, 'jre.bundle', 'Contents', 'Home', 'bin', 'java') : path.join(runtimeRoot, 'bin', 'java');
    await fs.access(javaPath);
    const cp = [clientJar, ...classpathData.libraries].join(path.delimiter);
    const p = '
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
 + '{';
    const placeholders = {};
    for (const [key,value] of Object.entries({auth_player_name:'Player',version_name:id,game_directory:root,assets_root:path.join(root,'assets'),assets_index_name:data.assetIndex?.id||'',auth_uuid:'',auth_access_token:'',clientid:'',auth_xuid:'',user_type:'legacy',version_type:'release',natives_directory:classpathData.nativeDirectory,launcher_name:'FlyLauncher Community',launcher_version:'0.2.0',classpath:cp,classpath_separator:path.delimiter,library_directory:path.join(root,'libraries'),resolution_width:'1280',resolution_height:'720'})) placeholders[p+key+'}']=value;
    const substitute = value => String(value).replace(/\$\{[^}]+\}/g, key => placeholders[key] ?? '');
    const resolveArgs = (items=[]) => items.flatMap(item => {
      if (typeof item === 'string') return [substitute(item)];
      if (!item || !ruleAllows(item.rules, {})) return [];
      return Array.isArray(item.value) ? item.value.map(substitute) : [substitute(item.value)];
    });
    const jvm = resolveArgs(data.arguments?.jvm || []);
    const game = data.arguments?.game ? resolveArgs(data.arguments.game) : String(data.minecraftArguments || '').split(' ').filter(Boolean).map(substitute);
    const config = { version:id, javaPath, mainClass:data.mainClass, jvmArguments:[...jvm,'-cp',cp,data.mainClass], gameArguments:game, workingDirectory:root, nativeDirectory:classpathData.nativeDirectory, readyForAuthenticatedLaunch:false, limitations:['Microsoft OAuth и проверка лицензии не реализованы.','Данные игрока и токен авторизации не заполнены.','Подготовка конфигурации не подтверждает успешный запуск.'] };
    const output = path.join(versionRoot,'launch-config.json');
    await fs.writeFile(output+'.tmp', JSON.stringify(config,null,2), {mode:0o600});
    await fs.rename(output+'.tmp',output);
    return {version:id, mainClass:data.mainClass, jvmArgumentCount:config.jvmArguments.length, gameArgumentCount:game.length, path:output, ready:false};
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
