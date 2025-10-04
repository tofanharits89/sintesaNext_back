#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const messagingDir = path.join(__dirname, '..', 'src', 'modules', 'messaging');

// Fix imports in messaging services
const serviceFiles = [
  'services/conversation.service.ts',
  'services/conversationService.ts',
  'services/message.service.ts',
  'services/messageService.ts',
];

const replacements = [
  { from: /from ['"]\.\.\/\.\.\/models\/index\.js['"]/g, to: `from '../../../models/index.js'` },
  { from: /from ['"]\.\.\/\.\.\/utils\/messagingShared\.js['"]/g, to: `from '../../../utils/messagingShared.js'` },
  { from: /from ['"]\.\.\/\.\.\/utils\/unreadCountManager\.js['"]/g, to: `from '../../../utils/unreadCountManager.js'` },
];

console.log('🔧 Fixing messaging module imports...\n');

for (const file of serviceFiles) {
  const filePath = path.join(messagingDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    const original = content;
    
    for (const { from, to } of replacements) {
      content = content.replace(from, to);
    }
    
    if (content !== original) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${file}`);
    }
  }
}

// Fix messaging controller
const controllerPath = path.join(messagingDir, 'controllers/messaging.controller.ts');
if (fs.existsSync(controllerPath)) {
  let content = fs.readFileSync(controllerPath, 'utf8');
  const original = content;
  
  content = content.replace(/from ['"]\.\.\/utils\/unreadCountManager\.js['"]/g, `from '../../../utils/unreadCountManager.js'`);
  
  if (content !== original) {
    fs.writeFileSync(controllerPath, content, 'utf8');
    console.log(`✅ Fixed: controllers/messaging.controller.ts`);
  }
}

// Fix messaging index
const indexPath = path.join(messagingDir, 'index.ts');
if (fs.existsSync(indexPath)) {
  let content = fs.readFileSync(indexPath, 'utf8');
  const original = content;
  
  content = content.replace(/from ['"]\.\/socket\.js['"]/g, `from './socket/index.js'`);
  
  if (content !== original) {
    fs.writeFileSync(indexPath, content, 'utf8');
    console.log(`✅ Fixed: index.ts`);
  }
}

console.log('\n✨ Done!');
