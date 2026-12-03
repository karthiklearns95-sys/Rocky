const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

// Fix GPU process crash — use SwiftShader software WebGL so Three.js still renders
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('enable-unsafe-swiftshader'); // Enables software WebGL for Three.js

let mainWindow;

function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;

  // Create a transparent, frameless, floating window
  mainWindow = new BrowserWindow({
    width: width,
    height: height,
    x: x,
    y: y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Start with mouse events enabled so user can interact
  // The renderer will toggle this dynamically based on mouse position
  mainWindow.setIgnoreMouseEvents(false);

  // In development, load the Vite dev server. Otherwise, load built index.html.
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true); // Approve microphone access
    } else {
      callback(false);
    }
  });

  const isDev = process.env.NODE_ENV !== 'production';
  if (isDev) {
    // Use VITE_PORT env var so Electron follows Vite if port 5173 is in use
    const vitePort = process.env.VITE_PORT || 5173;
    mainWindow.loadURL(`http://localhost:${vitePort}`);
    // DevTools only on request (ROCKY_DEVTOOLS=1): UI errors are printed in the terminal anyway.
    if (process.env.ROCKY_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Problems in Rocky's window (the 3D avatar, the UI) go to this terminal too, not only to DevTools.
  mainWindow.webContents.on('console-message', (...args) => {
    // Newer Electron passes one details object; older ones (event, level, message).
    const details = args[0] || {};
    const level = details.level ?? args[1];
    const message = details.message ?? args[2];
    if (level === 'error' || level === 3) console.error(`[UI error] ${message}`);
  });
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[UI] Rocky's window crashed (${details.reason}); reloading it.`);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
  });
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error(`[UI] Could not load ${url}: ${desc} (${code}). Is Vite running (npm run dev)?`);
  });

  // Handle window drag globally if needed, though usually handled via CSS app-region
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Initialize Controller
  import('#services/index.js').then(({ initController }) => {
    initController(mainWindow);
  }).catch(err => console.error("Failed to load controller", err));

  // Aura HUD Telemetry relay
  process.on('aura_telemetry', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('aura-telemetry', payload);
    }
  });
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC for dynamic mouse event toggling from renderer
ipcMain.on('set-ignore-mouse', (event, ignore) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
  }
});

// IPC for dragging Rocky to a new position
ipcMain.on('drag-window', (event, { x, y }) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const bounds = mainWindow.getBounds();
    mainWindow.setBounds({ x: bounds.x + x, y: bounds.y + y, width: bounds.width, height: bounds.height });
  }
});

// IPC for streaming audio chunks from frontend VAD
ipcMain.on('audio-buffer', (event, buffer) => {
  if (buffer) {
    console.log(`[IPC] Received audio buffer: ${buffer.byteLength} bytes`);
    const float32Array = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
    import('#services/eventBus.js').then(({ default: eventBus }) => {
      eventBus.emit('AUDIO_BUFFER', float32Array);
    }).catch(err => console.error("EventBus import error", err));
  }
});

ipcMain.on('log', (event, msg) => {
  console.log('[UI Log]', msg);
});
