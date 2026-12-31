/**
 * Optional Firebase Hosting deploy helper.
 *
 * Requires VITE_FIREBASE_HOSTING_ENABLED=true in the environment / .env.local,
 * a real project in .firebaserc, and Firebase CLI authentication
 * (`npx firebase-tools login` or FIREBASE_TOKEN in CI).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

function readBool(value) {
  return ["1", "true", "yes", "on"].includes(
    String(value ?? "")
      .trim()
      .toLowerCase()
  );
}

const env = loadEnv("production", projectRoot, "VITE_");
if (!readBool(env.VITE_FIREBASE_HOSTING_ENABLED)) {
  console.error(
    "Firebase Hosting deploy skipped: set VITE_FIREBASE_HOSTING_ENABLED=true in .env.local or the environment."
  );
  process.exit(1);
}

const rcPath = path.join(projectRoot, ".firebaserc");
if (existsSync(rcPath)) {
  try {
    const rc = JSON.parse(readFileSync(rcPath, "utf8"));
    const projectId = rc?.projects?.default;
    if (!projectId || /YOUR_FIREBASE_PROJECT_ID/i.test(projectId)) {
      console.error(
        "Set a real project id in .firebaserc before deploying Firebase Hosting."
      );
      process.exit(1);
    }
    console.log(`Deploying Hosting for Firebase project: ${projectId}`);
  } catch {
    console.error(".firebaserc is not valid JSON.");
    process.exit(1);
  }
}

if (!existsSync(path.join(projectRoot, "dist", "index.html"))) {
  console.error("dist/index.html is missing — run `npm run build` first.");
  process.exit(1);
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(
  npx,
  ["firebase-tools", "deploy", "--only", "hosting"],
  { cwd: projectRoot, stdio: "inherit", env: process.env }
);
process.exit(result.status ?? 1);
