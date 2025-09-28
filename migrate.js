#!/usr/bin/env node

import fs from 'fs';
import path from 'path';

console.log('🚀 Starting Backend Migration to Domain-Driven Architecture...\n');

// Step 1: Backup current routes
const backupDir = './backup';
if (!fs.existsSync(backupDir)) {
  fs.mkdirSync(backupDir);
  console.log('✅ Created backup directory');
}

// Step 2: Copy current route file
const currentRoute = './src/routes/transferDaerahRoutes.ts';
const backupRoute = './backup/transferDaerahRoutes.original.ts';

if (fs.existsSync(currentRoute)) {
  fs.copyFileSync(currentRoute, backupRoute);
  console.log('✅ Backed up original transferDaerahRoutes.ts');
}

// Step 3: Replace with new route
const newRoute = './src/routes/transferDaerahRoutes.new.ts';
if (fs.existsSync(newRoute)) {
  fs.copyFileSync(newRoute, currentRoute);
  console.log('✅ Migrated transferDaerahRoutes.ts to new architecture');
}

// Step 4: Update app.ts to validate secrets
const appFile = './src/app.ts';
if (fs.existsSync(appFile)) {
  let content = fs.readFileSync(appFile, 'utf8');
  
  // Add secrets validation import
  if (!content.includes('validateSecrets')) {
    const importLine = `import { validateSecrets } from "./config/secrets.js";\n`;
    content = importLine + content;
    
    // Add validation call
    const validationCall = `\n// Validate environment variables\nvalidateSecrets();\n`;
    content = content.replace('const app = express();', validationCall + 'const app = express();');
    
    fs.writeFileSync(appFile, content);
    console.log('✅ Added secrets validation to app.ts');
  }
}

console.log('\n🎉 Migration completed successfully!');
console.log('\n📋 Next steps:');
console.log('1. Copy .env.example to .env and configure your secrets');
console.log('2. Run tests: npm test');
console.log('3. Start the server: npm start');
console.log('4. Monitor for any issues');
console.log('\n⚠️  Remember to remove hardcoded credentials from test files!');