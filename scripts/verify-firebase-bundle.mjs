/**
 * Verifies that Firebase SDK modules are NOT part of the initial/static bundle
 * (entry script + modulepreload chunks from dist/index.html). Run after build.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const distDir = path.join(projectRoot, "dist");
const indexPath = path.join(distDir, "index.html");

if (!existsSync(indexPath)) {
  console.error("dist/index.html is missing — run `npm run build` first.");
  process.exit(1);
}

const html = readFileSync(indexPath, "utf8");
const initialAssets = new Set();
for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
  if (match[1].startsWith("/assets/")) initialAssets.add(match[1]);
}
for (const match of html.matchAll(
  /<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g
)) {
  if (match[1].startsWith("/assets/")) initialAssets.add(match[1]);
}
for (const match of html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)) {
  if (match[1].startsWith("/assets/")) initialAssets.add(match[1]);
}

const forbiddenMarkers = [
  "firebase/analytics",
  "firebase/performance",
  "firebase/firestore",
  "firebase/app-check",
  "firebase/app",
  "@firebase/",
];

let failed = false;
for (const asset of initialAssets) {
  const file = path.join(distDir, asset.replace(/^\//, ""));
  if (!existsSync(file)) {
    console.error(`Missing initial asset referenced by index.html: ${asset}`);
    failed = true;
    continue;
  }
  const content = readFileSync(file, "utf8");
  for (const marker of forbiddenMarkers) {
    if (content.includes(marker)) {
      console.error(
        `Initial bundle ${asset} contains Firebase SDK marker "${marker}".`
      );
      failed = true;
    }
  }
  const sizeKb = (Buffer.byteLength(content) / 1024).toFixed(1);
  console.log(`Initial asset OK: ${asset} (${sizeKb} kB)`);
}

const assetsDir = path.join(distDir, "assets");
const jsAssets = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter(name => name.endsWith(".js"))
  : [];
const firebaseChunks = [];
for (const name of jsAssets) {
  const content = readFileSync(path.join(assetsDir, name), "utf8");
  const looksLikeFirebase =
    content.includes("@firebase/") ||
    content.includes("firebase/analytics") ||
    content.includes("firebase/firestore") ||
    content.includes("firebase/performance") ||
    content.includes("firebase/app-check");
  if (looksLikeFirebase) {
    firebaseChunks.push({
      name,
      kb: (Buffer.byteLength(content) / 1024).toFixed(1),
    });
  }
}
if (firebaseChunks.length > 0) {
  console.log("Lazy Firebase dynamic chunks (not loaded on initial render):");
  for (const chunk of firebaseChunks) {
    console.log(`  ${chunk.name} (${chunk.kb} kB)`);
  }
} else {
  console.log(
    "No Firebase SDK chunks emitted (Firebase disabled build or unused)."
  );
}

if (failed) process.exit(1);
console.log("Firebase lazy-loading bundle check passed.");
