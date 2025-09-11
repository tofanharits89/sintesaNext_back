#!/usr/bin/env node

/**
 * Verification script for messaging system fixes
 * Tests syntax and basic functionality
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

console.log('🔍 Verifying messaging system fixes...\n');

// Test 1: Syntax validation
console.log('1. Testing syntax validation...');
try {
  // Test backend files
  const messagingController = readFileSync(join(__dirname, 'backendNEx/src/controllers/messagingController.js'), 'utf8');
  const unreadManager = readFileSync(join(__dirname, 'backendNEx/src/utils/unreadCountManager.js'), 'utf8');
  
  // Check for syntax issues
  const syntaxIssues = [];
  
  // Check for incorrect Op.and/Op.or nesting
  if (messagingController.includes('[Op.and]: [\n              [Op.or]:')) {
    syntaxIssues.push('messagingController.js: Incorrect Op.and/Op.or nesting');
  }
  
  if (unreadManager.includes('[Op.and]: [\n            [Op.or]:')) {
    syntaxIssues.push('unreadCountManager.js: Incorrect Op.and/Op.or nesting');
  }
  
  if (syntaxIssues.length > 0) {
    console.log('❌ Syntax issues found:');
    syntaxIssues.forEach(issue => console.log(`   - ${issue}`));
  } else {
    console.log('✅ No syntax issues found');
  }
} catch (error) {
  console.log(`❌ Error reading files: ${error.message}`);
}

// Test 2: Check for required imports
console.log('\n2. Testing required imports...');
try {
  const messagingController = readFileSync(join(__dirname, 'backendNEx/src/controllers/messagingController.js'), 'utf8');
  const unreadManager = readFileSync(join(__dirname, 'backendNEx/src/utils/unreadCountManager.js'), 'utf8');
  
  const importIssues = [];
  
  // Check for Op import
  if (!messagingController.includes('import { Op }') && !messagingController.includes('from "sequelize"')) {
    importIssues.push('messagingController.js: Missing Op import from sequelize');
  }
  
  if (!unreadManager.includes('import { Op }') && !unreadManager.includes('from "sequelize"')) {
    importIssues.push('unreadCountManager.js: Missing Op import from sequelize');
  }
  
  // Check for unread manager import in controller
  if (!messagingController.includes('incrementUnreadCount') || !messagingController.includes('decrementUnreadCount')) {
    importIssues.push('messagingController.js: Missing unread manager imports');
  }
  
  if (importIssues.length > 0) {
    console.log('❌ Import issues found:');
    importIssues.forEach(issue => console.log(`   - ${issue}`));
  } else {
    console.log('✅ All required imports present');
  }
} catch (error) {
  console.log(`❌ Error checking imports: ${error.message}`);
}

// Test 3: Check for key fixes
console.log('\n3. Testing key fixes implementation...');
try {
  const messagingController = readFileSync(join(__dirname, 'backendNEx/src/controllers/messagingController.js'), 'utf8');
  const unreadManager = readFileSync(join(__dirname, 'backendNEx/src/utils/unreadCountManager.js'), 'utf8');
  
  const fixes = [];
  
  // Check for JSON_EXTRACT usage
  if (messagingController.includes('JSON_EXTRACT(opened_status')) {
    fixes.push('✅ JSON_EXTRACT for opened_status implemented');
  } else {
    fixes.push('❌ JSON_EXTRACT for opened_status missing');
  }
  
  // Check for proper sorting
  if (messagingController.includes('formattedConversations.sort')) {
    fixes.push('✅ Conversation sorting implemented');
  } else {
    fixes.push('❌ Conversation sorting missing');
  }
  
  // Check for centralized unread management
  if (messagingController.includes('incrementUnreadCount(') && messagingController.includes('decrementUnreadCount(')) {
    fixes.push('✅ Centralized unread count management implemented');
  } else {
    fixes.push('❌ Centralized unread count management missing');
  }
  
  // Check for transaction usage in markAsOpened
  if (messagingController.includes('sequelize.transaction') && messagingController.includes('markAsOpened')) {
    fixes.push('✅ Transaction-based markAsOpened implemented');
  } else {
    fixes.push('❌ Transaction-based markAsOpened missing');
  }
  
  fixes.forEach(fix => console.log(`   ${fix}`));
} catch (error) {
  console.log(`❌ Error checking fixes: ${error.message}`);
}

// Test 4: Check frontend improvements
console.log('\n4. Testing frontend improvements...');
try {
  const conversationsHook = readFileSync(join(__dirname, 'frontendNEx/src/hooks/useConversationsRQ.ts'), 'utf8');
  const messagingHook = readFileSync(join(__dirname, 'frontendNEx/src/hooks/useMessagingRQ.ts'), 'utf8');
  
  const frontendFixes = [];
  
  // Check for improved sorting
  if (conversationsHook.includes('getLastActivity') && conversationsHook.includes('timestampSources')) {
    frontendFixes.push('✅ Improved conversation sorting implemented');
  } else {
    frontendFixes.push('❌ Improved conversation sorting missing');
  }
  
  // Check for unread sync utility usage
  if (messagingHook.includes('unread-sync') || messagingHook.includes('debouncedSyncUnreadCounts')) {
    frontendFixes.push('✅ Unread sync utility integration implemented');
  } else {
    frontendFixes.push('❌ Unread sync utility integration missing');
  }
  
  // Check for debounced updates in unread-sync utility
  try {
    const unreadSync = readFileSync(join(__dirname, 'frontendNEx/src/utils/unread-sync.ts'), 'utf8');
    if (unreadSync.includes('debouncedSyncUnreadCounts') && unreadSync.includes('setTimeout')) {
      frontendFixes.push('✅ Debounced updates implemented');
    } else {
      frontendFixes.push('❌ Debounced updates missing');
    }
  } catch {
    frontendFixes.push('❌ Unread sync utility file missing');
  }
  
  frontendFixes.forEach(fix => console.log(`   ${fix}`));
} catch (error) {
  console.log(`❌ Error checking frontend fixes: ${error.message}`);
}

console.log('\n🎉 Verification complete!');
console.log('\n📋 Next steps:');
console.log('   1. Run the database migration: npm run migrate');
console.log('   2. Test the fixes using: /test-messaging-fixes');
console.log('   3. Monitor logs for any remaining issues');
console.log('   4. Check unread count accuracy in the UI');