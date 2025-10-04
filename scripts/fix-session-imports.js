#!/usr/bin/env node

/**
 * Fix imports in session subdirectory (they're 4 levels deep)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const replacements = [
  // From session subdirectory (4 levels deep) to root
  { from: /from ['"]\.\.\/\.\.\/models\//g, to: `from '../../../../models/` },
  { from: /from ['"]\.\.\/\.\.\/utils\//g, to: `from '../../../../utils/` },
  { from: /from ['"]\.\.\/\.\.\/\.\.\/config\//g, to: `from '../../../../config/` },
  { from: /from ['"]\.\.\/\.\.\/config\//g, to: `from '../../../../config/` },
  
  // Fix specific imports
  { from: /from ['"]\.\.\/\.\.\/models\/index\.js['"]/g, to: `from '../../../../models/index.js'` },
  { from: /from ['"]\.\.\/\.\.\/utils\/tokenHash\.js['"]/g, to: `from '../../../../utils/tokenHash.js'` },
  { from: /from ['"]\.\.\/\.\.\/\.\.\/config\/logger\.js['"]/g, to: `from '../../../../config/logger.js'` },
  { from: /from ['"]\.\.\/\.\.\/config\/cacheConfig\.js['"]/g, to: `from '../../../../config/cacheConfig.js'` },
];

function fixFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    const original = content;
    
    for (const { from, to } of replacements) {
      content = content.replace(from, to);
    }
    
    if (content !== original) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${path.relative(process.cwd(), filePath)}`);
      return true;
    }
    return false;
  } catch (error) {
    console.error(`❌ Error: ${filePath}:`, error.message);
    return false;
  }
}

function main() {
  console.log('🔧 Fixing session subdirectory imports...\n');
  
  const sessionDir = path.join(__dirname, '..', 'src', 'modules', 'auth', 'services', 'session');
  const files = fs.readdirSync(sessionDir).filter(f => f.endsWith('.ts'));
  
  let fixed = 0;
  for (const file of files) {
    if (fixFile(path.join(sessionDir, file))) {
      fixed++;
    }
  }
  
  console.log(`\n✨ Fixed ${fixed} files.`);
}

main();
