#!/usr/bin/env node

/**
 * Fix ALL quote mismatches including dynamic imports and template literals
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function fixQuotesInFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    const originalContent = content;
    
    // Fix 1: Regular import statements with mismatched quotes
    // from 'something.js" -> from 'something.js'
    content = content.replace(/from\s+(['"])([^'"]+\.js)["']/g, (match, openQuote, importPath) => {
      return `from '${importPath}'`;
    });
    
    // Fix 2: Dynamic imports with mismatched quotes
    // import("something.js' -> import("something.js")
    // import('something.js" -> import('something.js')
    content = content.replace(/import\s*\(\s*(['"])([^'"]+)["']/g, (match, openQuote, importPath) => {
      const quote = openQuote === '"' ? '"' : "'";
      return `import(${quote}${importPath}${quote}`;
    });
    
    // Fix 3: await import with mismatched quotes
    content = content.replace(/await\s+import\s*\(\s*(['"])([^'"]+)["']/g, (match, openQuote, importPath) => {
      const quote = openQuote === '"' ? '"' : "'";
      return `await import(${quote}${importPath}${quote}`;
    });
    
    // Fix 4: Template literals in logger statements that got broken
    // logger.error(`something${var}' -> logger.error(`something${var}`)
    content = content.replace(/logger\.(error|warn|info|debug)\s*\(\s*`([^`]+)['"](?!\))/g, (match, level, message) => {
      return `logger.${level}(\`${message}\``;
    });
    
    // Fix 5: Any remaining unterminated strings in function calls
    // someFunc("text' -> someFunc("text")
    content = content.replace(/\((['"])([^'"()]+)["'](?!\))/g, (match, openQuote, text) => {
      // Only fix if it looks like a string parameter
      if (text.includes('\\') || text.length > 100) {
        return match; // Skip complex cases
      }
      const quote = openQuote === '"' ? '"' : "'";
      return `(${quote}${text}${quote}`;
    });
    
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

function processDirectory(dir) {
  let fixedCount = 0;
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        fixedCount += processDirectory(fullPath);
      } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
        if (fixQuotesInFile(fullPath)) {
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
  console.log('🔧 Fixing ALL quote mismatches...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  
  if (!fs.existsSync(modulesDir)) {
    console.error('❌ Modules directory not found!');
    process.exit(1);
  }
  
  const totalFixed = processDirectory(modulesDir);
  
  console.log(`\n✨ Complete! Fixed ${totalFixed} files.`);
}

main();
