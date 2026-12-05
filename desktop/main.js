"use strict";

const { app, BrowserWindow, shell, dialog } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");
const fs = require("fs");

// Repo layout (dev):  stem-stage/{desktop,backend,frontend}
const ROOT = path.join(__dirname, "..");
const BACKEND_DIR = path.join(ROOT, "backend");
const FRONTEND_OUT = path.join(ROOT, "frontend", "out");
const PORT = 8000; // backend
const UI_PORT = 8123; // static frontend server
const ICON = path.join(__dirname, "icon.ico");

// Taskbar grouping + the icon Windows shows for the running app.
app.setAppUserModelId("com.stemstage.desktop");

// One window only: a second launch just focuses the running app (and avoids
// a second backend fighting over port 8000).
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".txt": "text/plain",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

// Serve the exported frontend over http so absolute /_next asset paths resolve
// and the page has a real http origin (not file://).
function startUiServer() {
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent((req.url || "/").split("?")[0]);
    if (rel.endsWith("/")) rel += "index.html";
    let file = path.join(FRONTEND_OUT, rel);
    if (!file.startsWith(FRONTEND_OUT)) {
      res.writeHead(403);
      return res.end("forbidden");
    }
    if (!fs.existsSync(file)) {
      // static-export fallbacks: try "<path>.html", else the SPA index.
      if (fs.existsSync(file + ".html")) file += ".html";
      else file = path.join(FRONTEND_OUT, "index.html");
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end("not found");
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  server.listen(UI_PORT, "127.0.0.1");
  return server;
}

// Windows venv python; fall back to POSIX layout.
function pythonPath() {
  const win = path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe");
  const nix = path.join(BACKEND_DIR, ".venv", "bin", "python");
  return fs.existsSync(win) ? win : nix;
}

let backendProc = null;
let mainWindow = null;

// Backend output goes to a log file: a shortcut-launched app has no console,
// and writing to a missing stdout can break the pipe and kill the backend.
const LOG_DIR = path.join(app.getPath("userData"), "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_FILE = path.join(LOG_DIR, "backend.log");
// Synchronous appends: nothing is lost if the app dies right after.
try {
  if (fs.statSync(LOG_FILE).size > 2e6) fs.renameSync(LOG_FILE, LOG_FILE + ".old");
} catch {}
function log(line) {
  try {
    const text = String(line);
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${text.endsWith("\n") ? text : text + "\n"}`);
  } catch {}
}
process.on("uncaughtException", (e) => log(`UNCAUGHT ${e && e.stack ? e.stack : e}`));
process.on("unhandledRejection", (e) => log(`UNHANDLED REJECTION ${e && e.stack ? e.stack : e}`));
log(`app starting (pid ${process.pid}, parent ${process.ppid}, cwd ${process.cwd()})`);

let quitting = false;
let launches = 0;

function startBackend() {
  const py = pythonPath();
  log(`launching backend: ${py}`);
  backendProc = spawn(
    py,
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(PORT),
     "--no-access-log"],
    {
      cwd: BACKEND_DIR,
      env: { ...process.env, STEMSTAGE_DESKTOP: "1", PYTHONUNBUFFERED: "1" },
      windowsHide: true, // no black console window
    }
  );
  // Always drain both pipes, or a full pipe blocks the backend.
  backendProc.stdout.on("data", (d) => log(String(d)));
  backendProc.stderr.on("data", (d) => log(String(d)));
  backendProc.on("error", (e) => log(`could not start backend: ${e && e.message}`));
  const proc = backendProc;
  launches++;
  ownStartedAt = Date.now();
  ownHealthy = false;
  proc.on("exit", (code, signal) => {
    log(`backend exited code=${code} signal=${signal}`);
    if (backendProc === proc) backendProc = null;
    if (!quitting) setTimeout(() => ensureBackend("backend exited"), 1000);
  });
}

// Watchdog: whoever started the backend (us, a dev server, the live-site
// script), if nothing answers we start one. If *our* backend is alive but
// hasn't answered for ~30 s, it's hung — replace it.
let failures = 0;
let checking = false;
let ownStartedAt = 0;   // when our current backend was launched
let ownHealthy = false; // has it answered at least once?
function ensureBackend(reason) {
  if (quitting || checking) return;
  checking = true;
  isBackendUp((up) => {
    checking = false;
    if (up) {
      failures = 0;
      if (backendProc) ownHealthy = true;
      return;
    }
    failures++;
    if (backendProc) {
      // Ours is booting or hung. A cold start (first run after a reboot,
      // antivirus scanning Python's libraries) can take a minute or more, so
      // only call it hung if it worked before, or it's been 3 minutes.
      const age = (Date.now() - ownStartedAt) / 1000;
      if ((ownHealthy && failures >= 6) || (!ownHealthy && age > 180)) {
        log(`backend not answering (${ownHealthy ? "stopped responding" : `no answer after ${Math.round(age)} s`}), restarting it`);
        failures = 0;
        try {
          backendProc.kill();
        } catch {}
      }
      return;
    }
    if (launches >= 25) {
      if (failures === 1) log("backend keeps dying, giving up (see errors above)");
      return;
    }
    log(`no backend answering (${reason}), starting one`);
    startBackend();
  });
}

function isBackendUp(cb) {
  let done = false;
  const finish = (v) => {
    if (!done) {
      done = true;
      cb(v);
    }
  };
  const req = http.get(`http://127.0.0.1:${PORT}/api/health`, (res) => {
    res.resume();
    finish(res.statusCode === 200);
  });
  req.on("error", () => finish(false));
  req.setTimeout(2500, () => {
    req.destroy();
    finish(false);
  });
}

function waitForBackend(cb, attempts = 0) {
  const req = http.get(`http://127.0.0.1:${PORT}/api/health`, (res) => {
    res.resume();
    if (res.statusCode === 200) cb();
    else retry();
  });
  req.on("error", retry);
  function retry() {
    if (attempts > 360) {
      cb();
      return;
    } // ~3 min max, then load anyway (the UI shows "reconnecting")
    setTimeout(() => waitForBackend(cb, attempts + 1), 500);
  }
}

// Shown instantly while the Python engine boots (a few seconds) — same look as the app.
const SPLASH = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;background:#000;color:#fff;font-family:"Segoe UI",system-ui,sans-serif;
    display:flex;align-items:center;justify-content:center;flex-direction:column;gap:26px;overflow:hidden;
    background:radial-gradient(900px 420px at 50% -10%,#1b2a20 0%,#000 65%)}
  h1{margin:0;font-size:30px;font-weight:800;letter-spacing:-.03em}
  .lanes{display:flex;flex-direction:column;gap:7px;width:280px}
  .lane{height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden}
  .lane i{display:block;height:100%;border-radius:3px;animation:fill 1.6s ease-in-out infinite}
  @keyframes fill{0%{width:0}60%{width:100%}100%{width:100%;opacity:0}}
  p{margin:0;font-size:12px;color:#7f7f7f}
</style></head><body>
  <svg width="84" height="84" viewBox="0 0 120 120" style="filter:drop-shadow(0 14px 30px rgba(0,0,0,.6))">
    <rect width="120" height="120" rx="28" fill="#0b0b0b"/>
    <rect x=".75" y=".75" width="118.5" height="118.5" rx="27.5" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1.5"/>
    <path d="M 35.3 84.7 A 35 35 0 1 1 84.7 84.7" stroke="#2a2a2a" stroke-width="8" fill="none" stroke-linecap="round"/>
    <path d="M 35.3 84.7 A 35 35 0 1 1 93.8 50.4" stroke="#1ed760" stroke-width="8" fill="none" stroke-linecap="round" style="filter:drop-shadow(0 0 4px rgba(30,215,96,.6))"/>
    <circle cx="60" cy="60" r="22" fill="#262626"/>
    <line x1="66" y1="54" x2="75" y2="45" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>
  <h1>StemStage</h1>
  <div class="lanes">
    <div class="lane"><i style="background:#8b5cf6;animation-delay:0s"></i></div>
    <div class="lane"><i style="background:#22d3ee;animation-delay:.12s"></i></div>
    <div class="lane"><i style="background:#ef4444;animation-delay:.24s"></i></div>
    <div class="lane"><i style="background:#f59e0b;animation-delay:.36s"></i></div>
  </div>
  <p id="msg">Warming up the engine…</p>
  <script>
    let secs = 0;
    setInterval(() => {
      secs++;
      if (secs >= 15) document.getElementById("msg").textContent =
        "Still warming up (" + secs + " s). The first start after a reboot can take a minute.";
    }, 1000);
  </script>
</body></html>`;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: "#000000",
    title: "StemStage",
    icon: ICON,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true },
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(SPLASH));

  // External links open in the system browser, not inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => (mainWindow = null));
}

function loadApp() {
  if (!mainWindow) return;
  if (!fs.existsSync(path.join(FRONTEND_OUT, "index.html"))) {
    dialog.showErrorBox(
      "StemStage",
      "The app's interface hasn't been built yet.\n\nRun:  cd frontend && npm run build:desktop"
    );
    app.quit();
    return;
  }
  mainWindow.loadURL(`http://127.0.0.1:${UI_PORT}/`);
}

app.whenReady().then(() => {
  log("ready; starting UI server");
  startUiServer();
  log("checking for an existing backend");
  // Reuse a backend that's already running (e.g. dev server), else start ours.
  isBackendUp((up) => {
    if (up) log("a backend is already running on :" + PORT + ", using it");
    else startBackend();
  });
  setInterval(() => ensureBackend("health check failed"), 5000);
  createWindow();
  waitForBackend(loadApp);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      loadApp();
    }
  });
});

function shutdown() {
  quitting = true;
  if (backendProc && !backendProc.killed) {
    try {
      backendProc.kill();
    } catch {}
  }
}

app.on("window-all-closed", () => {
  shutdown();
  app.quit();
});
app.on("before-quit", shutdown);
process.on("exit", shutdown);
