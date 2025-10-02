#!/usr/bin/env node
/**
 * Cleanup redundant environment files
 * Removes .env.dev which is no longer needed
 * 
 * Usage: node scripts/cleanup-env-files.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import readline from 'readline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(query) {
  return new Promise(resolve => rl.question(query, resolve));
}

async function main() {
  console.log('\n🧹 Environment Files Cleanup\n');
  console.log('='.repeat(60));
  
  // Check for .env.dev
  const envDevPath = path.join(rootDir, '.env.dev');
  const envDevExists = fs.existsSync(envDevPath);
  
  if (!envDevExists) {
    console.log('✅ .env.dev not found - already cleaned up!');
    console.log('\n📋 Current environment files:');
    
    const envFiles = fs.readdirSync(rootDir)
      .filter(f => f.startsWith('.env'))
      .sort();
    
    envFiles.forEach(file => {
      const stats = fs.statSync(path.join(rootDir, file));
      const size = (stats.size / 1024).toFixed(2);
      console.log(`   ${file} (${size} KB)`);
    });
    
    console.log('\n✅ All good! No cleanup needed.\n');
    rl.close();
    return;
  }
  
  console.log('\n📁 Found redundant file: .env.dev');
  console.log('\nThis file is:');
  console.log('  ❌ No longer tracked in git (removed for security)');
  console.log('  ❌ Redundant with .env file');
  console.log('  ❌ Not used by the application');
  
  const stats = fs.statSync(envDevPath);
  const size = (stats.size / 1024).toFixed(2);
  console.log(`\nFile size: ${size} KB`);
  console.log(`Last modified: ${stats.mtime.toLocaleString()}`);
  
  console.log('\n⚠️  This file will be DELETED (moved to backup first)');
  
  const answer = await question('\nProceed with cleanup? (yes/no): ');
  
  if (answer.toLowerCase() !== 'yes' && answer.toLowerCase() !== 'y') {
    console.log('\n❌ Cleanup cancelled.');
    rl.close();
    return;
  }
  
  // Create backup
  const backupDir = path.join(rootDir, '.env-backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir);
  }
  
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const backupPath = path.join(backupDir, `.env.dev.backup-${timestamp}`);
  
  try {
    // Copy to backup
    fs.copyFileSync(envDevPath, backupPath);
    console.log(`\n✅ Backup created: ${path.relative(rootDir, backupPath)}`);
    
    // Delete original
    fs.unlinkSync(envDevPath);
    console.log('✅ .env.dev deleted');
    
    // Add .env-backups to .gitignore if not already there
    const gitignorePath = path.join(rootDir, '.gitignore');
    if (fs.existsSync(gitignorePath)) {
      const gitignoreContent = fs.readFileSync(gitignorePath, 'utf8');
      if (!gitignoreContent.includes('.env-backups')) {
        fs.appendFileSync(gitignorePath, '\n# Environment file backups\n.env-backups/\n');
        console.log('✅ Added .env-backups/ to .gitignore');
      }
    }
    
    console.log('\n📋 Remaining environment files:');
    const envFiles = fs.readdirSync(rootDir)
      .filter(f => f.startsWith('.env'))
      .sort();
    
    envFiles.forEach(file => {
      const fileStats = fs.statSync(path.join(rootDir, file));
      const fileSize = (fileStats.size / 1024).toFixed(2);
      console.log(`   ✅ ${file} (${fileSize} KB)`);
    });
    
    console.log('\n🎉 Cleanup completed successfully!');
    console.log('\n📚 For more information, see: docs/ENVIRONMENT_FILES_GUIDE.md');
    
  } catch (error) {
    console.error('\n❌ Error during cleanup:', error.message);
    console.error('\nYou can manually delete the file:');
    console.error(`   rm ${envDevPath}`);
  }
  
  console.log('\n');
  rl.close();
}

main().catch(error => {
  console.error('Error:', error);
  rl.close();
  process.exit(1);
});
