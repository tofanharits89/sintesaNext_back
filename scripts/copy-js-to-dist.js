#!/usr/bin/env node
import { promises as fs } from 'fs';
import path from 'path';

const SRC_DIR = path.resolve('src');
const DIST_DIR = path.resolve('dist');

const EXCLUDES = new Set([
  // Mirror tsconfig excludes for socket core/handlers JS if needed
  path.join('src', 'socket', 'core', 'socket.core.js'),
  path.join('src', 'socket', 'handlers', 'MessagingHandler.js'),
]);

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
}

async function copyFilePreserve(srcPath) {
  const rel = path.relative(SRC_DIR, srcPath);
  const destPath = path.join(DIST_DIR, rel);
  await ensureDir(path.dirname(destPath));
  await fs.copyFile(srcPath, destPath);
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const rel = path.relative('.', fullPath);
    if (EXCLUDES.has(rel)) continue;

    if (entry.isDirectory()) {
      await walk(fullPath);
    } else if (entry.isFile()) {
      if (fullPath.endsWith('.js')) {
        // Skip copying if a TypeScript source exists for this file (to avoid overwriting compiled output)
        const relFromSrc = path.relative(SRC_DIR, fullPath);
        const tsCandidate = path.join(SRC_DIR, relFromSrc.replace(/\.js$/i, '.ts'));
        try {
          await fs.access(tsCandidate);
          // TS source exists; do not copy the JS twin
        } catch {
          await copyFilePreserve(fullPath);
        }
      }
      if (fullPath.endsWith('.json')) {
        // copy json configs used at runtime (if any)
        await copyFilePreserve(fullPath);
      }
    }
  }
}

async function main() {
  await ensureDir(DIST_DIR);
  await walk(SRC_DIR);
  console.log('[copy-js-to-dist] Copied JS files to dist');
}

main().catch((err) => {
  console.error('[copy-js-to-dist] Failed:', err);
  process.exit(1);
});
