/**
 * Shared infrastructure for real-browser verification scripts.
 *
 * - Finds a Chromium/Chrome executable (CHROME_PATH override, Playwright
 *   browser cache, or common system locations).
 * - Starts `vite preview` against the production build on a free local port
 *   and reliably stops it (process group kill) when done.
 * - Launches headless Chromium through puppeteer-core.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

export const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function playwrightChromiumCandidates() {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
  ].filter(Boolean);
  const relativeBinaries = [
    "chrome-linux64/chrome",
    "chrome-linux/chrome",
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
    "chrome-win/chrome.exe",
  ];
  const candidates = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const dirs = readdirSync(root)
      .filter(name => /^chromium-\d+$/.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const relative of relativeBinaries) {
        candidates.push(path.join(root, dir, relative));
      }
    }
  }
  return candidates;
}

/** Returns the first usable Chromium/Chrome executable path. */
export function findChromium() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...playwrightChromiumCandidates(),
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/microsoft-edge",
    "/snap/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    "No Chromium/Chrome executable found. Set CHROME_PATH to a Chromium binary."
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port =
        address && typeof address === "object" ? address.port : undefined;
      server.close(() => {
        if (port) resolve(port);
        else reject(new Error("Could not allocate a free port."));
      });
    });
  });
}

/**
 * Serves `dist/` through Vite's preview server on a free local port.
 * `npm run build` must have produced `dist/` beforehand.
 */
export async function startPreviewServer({ port } = {}) {
  const distIndex = path.join(projectRoot, "dist", "index.html");
  if (!existsSync(distIndex)) {
    throw new Error("dist/index.html is missing — run `npm run build` first.");
  }
  const chosenPort = port ?? (await getFreePort());
  const host = "127.0.0.1";
  const viteBin = path.join(
    projectRoot,
    "node_modules",
    "vite",
    "bin",
    "vite.js"
  );
  const child = spawn(
    process.execPath,
    [
      viteBin,
      "preview",
      "--host",
      host,
      "--port",
      String(chosenPort),
      "--strictPort",
    ],
    {
      cwd: projectRoot,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      env: { ...process.env, NODE_ENV: "production", FORCE_COLOR: "0" },
    }
  );

  let serverOutput = "";
  let exited = false;
  let exitCode = null;
  child.stdout.on("data", chunk => {
    serverOutput += chunk.toString();
  });
  child.stderr.on("data", chunk => {
    serverOutput += chunk.toString();
  });
  child.once("exit", code => {
    exited = true;
    exitCode = code;
  });

  const stop = async () => {
    if (exited || child.exitCode !== null) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // Already gone.
      }
    }
    await Promise.race([
      new Promise(resolve => child.once("exit", resolve)),
      sleep(3000),
    ]);
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Already gone.
      }
      await sleep(200);
    }
  };

  const url = `http://${host}:${chosenPort}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (exited || exitCode !== null) {
      throw new Error(
        `Preview server exited before it was ready (code ${exitCode}).\n${serverOutput}`
      );
    }
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) break;
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`Preview server did not start in time.\n${serverOutput}`);
    }
    await sleep(100);
  }

  return { url, port: chosenPort, stop, output: () => serverOutput };
}

/** Launches headless Chromium with the flags needed in containers/CI. */
export async function launchBrowser() {
  return puppeteer.launch({
    executablePath: findChromium(),
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--hide-scrollbars",
      "--mute-audio",
      "--force-color-profile=srgb",
      "--disable-background-networking",
      "--disable-component-update",
    ],
    defaultViewport: { width: 1440, height: 1000, deviceScaleFactor: 1 },
  });
}
