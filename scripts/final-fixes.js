#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.join(__dirname, "..", "src");

// Create missing type files
const typeFiles = [
  "modules/dashboard/types/index.ts",
  "modules/inquiry-data/types/index.ts",
  "modules/messaging/types/index.ts",
  "modules/satker/types/index.ts",
  "modules/saved-queries/types/index.ts",
  "modules/transfer-daerah/types/index.ts",
  "modules/users/types/index.ts",
];

console.log("🔧 Creating missing type files...\n");

for (const file of typeFiles) {
  const filePath = path.join(srcDir, file);
  if (!fs.existsSync(filePath)) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, "// Module types\nexport interface ModuleTypes {}\n", "utf8");
    console.log(`✅ Created: ${file}`);
  }
}

// Fix specific import issues
const fixes = [
  {
    file: "modules/dashboard/controllers/dashboard.controller.ts",
    from: /from ['"]\.\.\/utils\/cacheHelpers\.js['"]/g,
    to: `from '../../../utils/cacheHelpers.js'`,
  },
  {
    file: "modules/inquiry-data/controllers/inquiry-data.controller.ts",
    from: /from ['"]\.\.\/config\/sequelizeMonev2025\.js['"]/g,
    to: `from '../../../config/sequelizeMonev2025.js'`,
  },
  {
    file: "modules/inquiry-data/routes/inquiry-data.routes.ts",
    from: /from ['"]\.\.\/controllers\/inquiryData\.controller\.js['"]/g,
    to: `from '../controllers/inquiry-data.controller.js'`,
  },
  {
    file: "modules/messaging/controllers/messaging.controller.ts",
    from: /from ['"]\.\.\/utils\/inputSanitization\.js['"]/g,
    to: `from '../../../utils/inputSanitization.js'`,
  },
  {
    file: "modules/messaging/controllers/messaging.controller.ts",
    from: /from ['"]\.\.\/utils\/messagingShared\.js['"]/g,
    to: `from '../../../utils/messagingShared.js'`,
  },
  {
    file: "controllers/auth.controller.improved.ts",
    from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g,
    to: `from '../modules/auth/services/token-versioning.service.js'`,
  },
  {
    file: "middleware/auth.ts",
    from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g,
    to: `from '../modules/auth/services/token-versioning.service.js'`,
  },
];

console.log("\n🔧 Fixing imports...\n");

for (const { file, from, to } of fixes) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, "utf8");
    if (from.test(content)) {
      content = content.replace(from, to);
      fs.writeFileSync(filePath, content, "utf8");
      console.log(`✅ Fixed: ${file}`);
    }
  }
}

// Fix module index files that reference types.js instead of types/index.js
const moduleIndexes = [
  "modules/dashboard/index.ts",
  "modules/inquiry-data/index.ts",
  "modules/messaging/index.ts",
  "modules/satker/index.ts",
  "modules/saved-queries/index.ts",
  "modules/transfer-daerah/index.ts",
  "modules/users/index.ts",
];

console.log("\n🔧 Fixing module indexes...\n");

for (const file of moduleIndexes) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, "utf8");
    const original = content;
    content = content.replace(/from ['"]\.\/types\.js['"]/g, `from './types/index.js'`);
    if (content !== original) {
      fs.writeFileSync(filePath, content, "utf8");
      console.log(`✅ Fixed: ${file}`);
    }
  }
}

console.log("\n✨ Done!");
