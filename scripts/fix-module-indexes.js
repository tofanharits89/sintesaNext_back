#!/usr/bin/env node

/**
 * Fix module index files to add .js extensions
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function fixIndexFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    const originalContent = content;
    
    // Add .js to relative imports that don't have it
    content = content.replace(/from\s+['"](\.[^'"]+)(?<!\.js)['"]/g, (match, importPath) => {
      // Skip if already has .js
      if (importPath.endsWith('.js')) {
        return match;
      }
      // Add .js
      return `from '${importPath}.js'`;
    });
    
    // Fix export * from './types' to './types/index.js'
    content = content.replace(/export \* from ['"]\.\/types['"]/g, `export * from './types/index.js'`);
    
    if (content !== originalContent) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${path.relative(process.cwd(), filePath)}`);
      return true;
    }
    
    return false;
  } catch (error) {
    console.error(`❌ Error processing ${filePath}:`, error.message);
    return false;
  }
}

function main() {
  console.log('🔧 Fixing module index files...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  const modules = fs.readdirSync(modulesDir);
  
  let fixedCount = 0;
  
  for (const module of modules) {
    const modulePath = path.join(modulesDir, module);
    const stat = fs.statSync(modulePath);
    
    if (!stat.isDirectory() || module.startsWith('.')) continue;
    
    const indexPath = path.join(modulePath, 'index.ts');
    if (fs.existsSync(indexPath)) {
      if (fixIndexFile(indexPath)) {
        fixedCount++;
      }
    }
  }
  
  // Also fix the main modules index
  const mainIndexPath = path.join(modulesDir, 'index.ts');
  if (fs.existsSync(mainIndexPath)) {
    if (fixIndexFile(mainIndexPath)) {
      fixedCount++;
    }
  }
  
  console.log(`\n✨ Complete! Fixed ${fixedCount} index files.`);
}

main();
