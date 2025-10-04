#!/usr/bin/env node

/**
 * Properly fix import paths without breaking quotes
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function fixImportsInFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    let modified = false;
    const originalContent = content;
    
    // Fix broken imports - restore the closing quotes/semicolons
    content = content.replace(/from ['"]\.\.\/controllers\/auth\.controller\.js['"]\)/g, `from '../controllers/auth.controller.js'`);
    content = content.replace(/from ['"]\.\.\/controllers\/auth\.controller\.improved\.js['"]\)/g, `from '../controllers/auth.controller.improved.js'`);
    
    // Fix all unterminated string literals by finding patterns like: from '../path
    // and ensuring they have proper closing quotes
    content = content.replace(/from (['"])([^'"]+)(?!\1)/g, (match, quote, path) => {
      return `from ${quote}${path}${quote}`;
    });
    
    // Fix specific patterns that got broken
    content = content.replace(/from ['"]\.\.\/\.\.\/\.\.\/middleware\/auth\.js['"];/g, `from '../../../middleware/auth.js';`);
    content = content.replace(/from ['"]\.\.\/\.\.\/\.\.\/middleware\/errorHandler\.js['"]\)/g, `from '../../../middleware/errorHandler.js'`);
    content = content.replace(/from ['"]\.\.\/\.\.\/\.\.\/middleware\/cacheMiddleware\.js['"]\)/g, `from '../../../middleware/cacheMiddleware.js'`);
    
    // Fix import statements that have mismatched quotes
    const lines = content.split('\n');
    const fixedLines = lines.map(line => {
      // Check if line contains 'from' and has mismatched quotes
      if (line.includes('from ') && line.includes('../')) {
        // Extract the import path
        const match = line.match(/from\s+(['"])([^'"]+)/);
        if (match) {
          const quote = match[1];
          const importPath = match[2];
          
          // Check if the line doesn't end with the matching quote
          if (!line.includes(`${importPath}${quote}`)) {
            // Fix it
            line = line.replace(/from\s+(['"])([^'"]+).*$/, `from $1$2$1;`);
          }
        }
      }
      return line;
    });
    
    content = fixedLines.join('\n');
    
    if (content !== originalContent) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${filePath}`);
      return true;
    }
    
    return false;
  } catch (error) {
    console.error(`❌ Error processing ${filePath}:`, error.message);
    return false;
  }
}

function processDirectory(dir) {
  let fixedCount = 0;
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        fixedCount += processDirectory(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        if (fixImportsInFile(fullPath)) {
          fixedCount++;
        }
      }
    }
  } catch (error) {
    console.error(`❌ Error reading directory ${dir}:`, error.message);
  }
  
  return fixedCount;
}

function main() {
  console.log('🔧 Fixing broken import statements...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  
  if (!fs.existsSync(modulesDir)) {
    console.error('❌ Modules directory not found!');
    process.exit(1);
  }
  
  const totalFixed = processDirectory(modulesDir);
  
  console.log(`\n✨ Complete! Fixed ${totalFixed} files.`);
}

main();
