#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.join(__dirname, "..", "src");

console.log("🔧 Fixing final batch of errors...\n");

const fixes = [
  // Fix saved-queries imports
  {
    file: "modules/saved-queries/controllers/saved-query.controller.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/services\/savedQuery\.service\.js['"]/g,
        to: `from '../services/saved-query.service.js'`,
      },
    ],
  },
  {
    file: "modules/saved-queries/routes/saved-query.routes.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/controllers\/savedQuery\.controller\.js['"]/g,
        to: `from '../controllers/saved-query.controller.js'`,
      },
      {
        from: /from ['"]\.\.\/validators\/savedQueryValidator\.js['"]/g,
        to: `from '../../../validators/savedQueryValidator.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/\.\.\/middleware\/savedQueryAuth\.js['"]/g,
        to: `from '../../../middleware/savedQueryAuth.js'`,
      },
    ],
  },
  {
    file: "modules/saved-queries/index.ts",
    replacements: [
      { from: /export \{ default as SavedQueryService \} from/g, to: `export * from` },
    ],
  },
  // Fix transfer-daerah imports
  {
    file: "modules/transfer-daerah/controllers/transfer-daerah.controller.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/config\/sequelizeTKD25\.js['"]/g,
        to: `from '../../../config/sequelizeTKD25.js'`,
      },
    ],
  },
  {
    file: "modules/transfer-daerah/routes/transfer-daerah.routes.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/domains\/transfer-daerah\/controllers\/DauTransaksiController\.js['"]/g,
        to: `from '../../../domains/transfer-daerah/controllers/DauTransaksiController.js'`,
      },
      {
        from: /from ['"]\.\.\/controllers\/transferDaerah\.controller\.js['"]/g,
        to: `from '../controllers/transfer-daerah.controller.js'`,
      },
    ],
  },
  // Fix users routes
  {
    file: "modules/users/routes/user.routes.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/controllers\/auth\.controller\.js['"]/g,
        to: `from '../../auth/controllers/auth.controller.js'`,
      },
    ],
  },
  // Fix satker routes
  {
    file: "modules/satker/routes/carisatker.routes.ts",
    replacements: [
      {
        from: /from ['"]\.\.\/validators\/carisatkerValidator\.js['"]/g,
        to: `from '../../../validators/carisatkerValidator.js'`,
      },
    ],
  },
  // Fix shared middleware
  {
    file: "shared/middleware/index.ts",
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/middleware\/auth['"]/g, to: `from '../../middleware/auth.js'` },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/authorize['"]/g,
        to: `from '../../middleware/authorize.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/cacheMiddleware['"]/g,
        to: `from '../../middleware/cacheMiddleware.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/errorHandler['"]/g,
        to: `from '../../middleware/errorHandler.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/rateLimitMiddleware['"]/g,
        to: `from '../../middleware/rateLimitMiddleware.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/securityHeaders['"]/g,
        to: `from '../../middleware/securityHeaders.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/sessionMiddleware['"]/g,
        to: `from '../../middleware/sessionMiddleware.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/validationErrorHandler['"]/g,
        to: `from '../../middleware/validationErrorHandler.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/inputSanitizationMiddleware['"]/g,
        to: `from '../../middleware/inputSanitizationMiddleware.js'`,
      },
      {
        from: /from ['"]\.\.\/\.\.\/middleware\/ipBlocker['"]/g,
        to: `from '../../middleware/ipBlocker.js'`,
      },
    ],
  },
  // Fix shared cache
  {
    file: "shared/cache/index.ts",
    replacements: [
      { from: /export \{ default as cacheCleanupService \} from/g, to: `export * from` },
      { from: /export \{ default as cacheInitService \} from/g, to: `export * from` },
    ],
  },
  // Fix services/initServices
  {
    file: "services/initServices.ts",
    replacements: [
      {
        from: /from ['"]\.\/tokenVersioning\.js['"]/g,
        to: `from '../modules/auth/services/token-versioning.service.js'`,
      },
    ],
  },
];

for (const { file, replacements } of fixes) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, "utf8");
    const original = content;

    for (const { from, to } of replacements) {
      content = content.replace(from, to);
    }

    if (content !== original) {
      fs.writeFileSync(filePath, content, "utf8");
      console.log(`✅ Fixed: ${file}`);
    }
  }
}

// Fix messaging index duplicate exports
const messagingIndexPath = path.join(srcDir, "modules/messaging/index.ts");
if (fs.existsSync(messagingIndexPath)) {
  let content = fs.readFileSync(messagingIndexPath, "utf8");
  // Remove duplicate controller exports
  const lines = content.split("\n");
  const seen = new Set();
  const filtered = lines.filter((line) => {
    if (line.includes("export * from") && line.includes("controllers")) {
      if (seen.has(line)) return false;
      seen.add(line);
    }
    return true;
  });
  content = filtered.join("\n");
  fs.writeFileSync(messagingIndexPath, content, "utf8");
  console.log("✅ Fixed: modules/messaging/index.ts (removed duplicates)");
}

// Fix shared index duplicate exports
const sharedIndexPath = path.join(srcDir, "shared/index.ts");
if (fs.existsSync(sharedIndexPath)) {
  let content = fs.readFileSync(sharedIndexPath, "utf8");
  // Comment out duplicate exports
  if (content.includes("export * from")) {
    // Just keep the essential exports
    content = `// Shared utilities and services
// These are used across multiple modules

// Database
export * from './database/index.js';

// Cache
export * from './cache/index.js';

// Utils
export * from './utils/index.js';

// Middleware
export * from './middleware/index.js';

// Services
export * from './services/index.js';
`;
    fs.writeFileSync(sharedIndexPath, content, "utf8");
    console.log("✅ Fixed: shared/index.ts");
  }
}

console.log("\n✨ Final batch complete!");
