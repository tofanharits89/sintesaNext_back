#!/usr/bin/env node

/**
 * Fix quote mismatches in import statements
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
    
    // Fix mismatched quotes in import statements
    // Pattern: from 'something.js" or from "something.js'
    content = content.replace(/from\s+(['"])([^'"]+\.js)["']/g, (match, openQuote, importPath) => {
      // Use single quotes consistently
      return `from '${importPath}'`;
    });
    
    // Fix closing parenthesis issues: .js");
    content = content.replace(/\.js['"]\)/g, `.js'`);
    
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
  console.log('🔧 Fixing quote mismatches in import statements...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  
  if (!fs.existsSync(modulesDir)) {
    console.error('❌ Modules directory not found!');
    process.exit(1);
  }
  
  const totalFixed = processDirectory(modulesDir);
  
  console.log(`\n✨ Complete! Fixed ${totalFixed} files.`);
}

main();
