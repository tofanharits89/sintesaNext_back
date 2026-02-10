#!/usr/bin/env node
/**
 * fix-esm-imports.js
 * 
 * Post-build script that adds .js extensions to relative imports/exports
 * in compiled ESM output. Required because tsc with "module": "ES2022"
 * does not append file extensions, but Node.js ESM requires them.
 */
import { promises as fs } from 'fs';
import path from 'path';

const DIST_DIR = path.resolve('dist');

// Regex matches:
//   from "./something"  or  from "../something"  (no .js/.json/.mjs extension)
//   export * from "./something"
//   import("./something")
const STATIC_IMPORT_RE = /(from\s+["'])(\.\.?\/[^"']+)(["'])/g;
const DYNAMIC_IMPORT_RE = /(import\s*\(\s*["'])(\.\.?\/[^"']+)(["']\s*\))/g;

const KNOWN_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.json', '.node']);

function needsExtension(specifier) {
    const ext = path.extname(specifier);
    return !KNOWN_EXTENSIONS.has(ext);
}

async function isDirectory(filePath) {
    try {
        const stat = await fs.stat(filePath);
        return stat.isDirectory();
    } catch {
        return false;
    }
}

async function resolveSpecifier(specifier, fileDir) {
    // If the specifier already has .js etc., leave it alone
    if (!needsExtension(specifier)) return specifier;

    // Check if specifier points to a directory with an index.js
    const asDir = path.resolve(fileDir, specifier, 'index.js');
    if (await fileExists(asDir)) {
        return specifier + '/index.js';
    }

    // Otherwise just append .js
    return specifier + '.js';
}

async function fileExists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

async function fixFile(filePath) {
    const content = await fs.readFile(filePath, 'utf-8');
    const fileDir = path.dirname(filePath);

    let modified = content;
    const replacements = [];

    // Collect all specifiers that need fixing
    for (const re of [STATIC_IMPORT_RE, DYNAMIC_IMPORT_RE]) {
        re.lastIndex = 0;
        let match;
        while ((match = re.exec(content)) !== null) {
            const specifier = match[2];
            if (needsExtension(specifier)) {
                replacements.push({ specifier, prefix: match[1], suffix: match[3] });
            }
        }
    }

    if (replacements.length === 0) return false;

    // Apply replacements
    for (const { specifier, prefix, suffix } of replacements) {
        const resolved = await resolveSpecifier(specifier, fileDir);
        const original = prefix + specifier + suffix;
        const replacement = prefix + resolved + suffix;
        modified = modified.replace(original, replacement);
    }

    if (modified !== content) {
        await fs.writeFile(filePath, modified, 'utf-8');
        return true;
    }
    return false;
}

async function walk(dir) {
    let fixedCount = 0;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            fixedCount += await walk(fullPath);
        } else if (entry.isFile() && fullPath.endsWith('.js')) {
            const fixed = await fixFile(fullPath);
            if (fixed) fixedCount++;
        }
    }
    return fixedCount;
}

async function main() {
    console.log('[fix-esm-imports] Adding .js extensions to relative imports in dist/...');
    const count = await walk(DIST_DIR);
    console.log(`[fix-esm-imports] Fixed ${count} file(s).`);
}

main().catch((err) => {
    console.error('[fix-esm-imports] Failed:', err);
    process.exit(1);
});
