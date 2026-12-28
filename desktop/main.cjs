// CM AI Agent v4.0.0 — Keshav Raj — Creative Mind Studios
// Desktop shell: local-only gateway plus a hardened Chromium window.
const { app, BrowserWindow, dialog, shell, session } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const APP_URL = 'http://127.0.0.1:8000';
const SOURCE_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked')
  : app.getAppPath();
let gatewayProcess = null;
let mainWindow = null;
let isQuitting = false;

app.setAppUserModelId('com.cmstudio.cmaiagent');

function ensureUserConfig() {
  const userDir = app.getPath('userData');
  fs.mkdirSync(userDir, { recursive: true });
  const envPath = path.join(userDir, '.env');
  if (!fs.existsSync(envPath)) {
    fs.copyFileSync(path.join(SOURCE_DIR, '.env.example'), envPath);
  }
  return userDir;
}

function startGateway(userDir) {
  const serverPath = path.join(SOURCE_DIR, 'src', 'server.mjs');
  gatewayProcess = fork(serverPath, [], {
    execPath: process.execPath,
    env: {
      ...process.env,
      CM_AI_HOME: userDir,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  gatewayProcess.on('error', (err) => console.error('Gateway process error:', err.message));
  gatewayProcess.on('exit', (code) => {
    if (!isQuitting && code !== 0) {
      console.error(`Local gateway exited (${code ?? 'unknown'}).`);
    }
  });
}

async function waitForGateway(timeoutMs = 18000) {
  const endAt = Date.now() + timeoutMs;
  let lastError = 'Gateway did not respond.';
  while (Date.now() < endAt) {
    if (gatewayProcess?.exitCode !== null && gatewayProcess?.exitCode !== undefined) {
      throw new Error(`Gateway stopped during startup (exit ${gatewayProcess.exitCode}). Check port 8000 and the local settings file.`);
    }
    try {
      const response = await fetch(`${APP_URL}/health`, { signal: AbortSignal.timeout(1200) });
      if (response.ok) return;
      lastError = `Health check returned HTTP ${response.status}.`;
    } catch (err) {
      lastError = err.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`${lastError}\n\nClose another app using port 8000, then start CM AI Agent again.`);
}

function configurePermissions() {
  const localOrigin = new URL(APP_URL).origin;
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const origin = (() => {
      try { return new URL(webContents.getURL()).origin; } catch { return ''; }
    })();
    callback(origin === localOrigin && ['media', 'audioCapture'].includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, origin) => {
    return origin === localOrigin && ['media', 'audioCapture'].includes(permission);
  });
}

function openWindow() {
  configurePermissions();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    title: 'CM AI Agent',
    icon: path.join(SOURCE_DIR, 'assets', 'app.ico'),
    backgroundColor: '#070b14',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_URL}/`) && url !== APP_URL) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(APP_URL);
}

app.whenReady().then(async () => {
  try {
    const userDir = ensureUserConfig();
    startGateway(userDir);
    await waitForGateway();
    openWindow();
  } catch (err) {
    await dialog.showMessageBox({
      type: 'error',
      title: 'CM AI Agent could not start',
      message: 'The local gateway did not become ready.',
      detail: err.message,
      buttons: ['Close'],
    });
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (gatewayProcess && !gatewayProcess.killed) gatewayProcess.kill();
});
app.on('window-all-closed', () => app.quit());
