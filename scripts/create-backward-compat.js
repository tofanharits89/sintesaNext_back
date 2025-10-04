#!/usr/bin/env node

/**
 * Create backward compatibility re-export files
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const srcDir = path.join(__dirname, '..', 'src');

// Mapping of old paths to new module paths
const compatibilityMappings = {
  // Controllers
  'controllers/messaging.controller.ts': 'modules/messaging/controllers/messaging.controller.js',
  'controllers/notification.controller.ts': 'modules/messaging/controllers/notification.controller.js',
  'controllers/analytics.controller.ts': 'modules/analytics/controllers/analytics.controller.js',
  'controllers/supplierAnalytics.controller.ts': 'modules/analytics/controllers/supplier-analytics.controller.js',
  'controllers/transferDaerah.controller.ts': 'modules/transfer-daerah/controllers/transfer-daerah.controller.js',
  'controllers/dashboard.controller.ts': 'modules/dashboard/controllers/dashboard.controller.js',
  'controllers/user.controller.ts': 'modules/users/controllers/user.controller.js',
  'controllers/carisatker.controller.ts': 'modules/satker/controllers/carisatker.controller.js',
  'controllers/inquiryData.controller.ts': 'modules/inquiry-data/controllers/inquiry-data.controller.js',
  'controllers/savedQuery.controller.ts': 'modules/saved-queries/controllers/saved-query.controller.js',
  
  // Services
  'services/loginHistoryService.ts': 'modules/auth/services/login-history.service.js',
  'services/deviceTrustService.ts': 'modules/auth/services/device-trust.service.js',
  'services/tokenVersioning.ts': 'modules/auth/services/token-versioning.service.js',
  'services/sessionValidation.ts': 'modules/auth/services/session-validation.service.js',
  'services/savedQuery.service.ts': 'modules/saved-queries/services/saved-query.service.js',
  'services/savedQueryService.ts': 'modules/saved-queries/services/saved-query-legacy.service.js',
  
  // Routes
  'routes/messagingRoutes.ts': 'modules/messaging/routes/messaging.routes.js',
  'routes/notificationRoutes.ts': 'modules/messaging/routes/notification.routes.js',
  'routes/analytics.ts': 'modules/analytics/routes/analytics.routes.js',
  'routes/supplierAnalyticsRoutes.ts': 'modules/analytics/routes/supplier-analytics.routes.js',
  'routes/transferDaerahRoutes.ts': 'modules/transfer-daerah/routes/transfer-daerah.routes.js',
  'routes/dashboardRoutes.ts': 'modules/dashboard/routes/dashboard.routes.js',
  'routes/userRoutes.ts': 'modules/users/routes/user.routes.js',
  'routes/carisatkerRoutes.ts': 'modules/satker/routes/carisatker.routes.js',
  'routes/inquiryDataRoutes.ts': 'modules/inquiry-data/routes/inquiry-data.routes.js',
  'routes/savedQueryRoutes.ts': 'modules/saved-queries/routes/saved-query.routes.js',
  
  // Middleware
  'middleware/auth.ts': 'modules/auth/middleware/auth.middleware.js',
  'middleware/authorize.ts': 'modules/auth/middleware/authorize.middleware.js',
  'middleware/savedQueryAuth.ts': 'modules/auth/middleware/saved-query-auth.middleware.js',
};

function createCompatFile(oldPath, newPath) {
  const fullOldPath = path.join(srcDir, oldPath);
  const relativePath = path.relative(path.dirname(fullOldPath), path.join(srcDir, newPath));
  
  // Calculate correct relative path
  const relativeImport = relativePath.replace(/\\/g, '/');
  
  const content = `// Backward Compatibility: ${path.basename(oldPath, '.ts')}
// This file maintains the original import path while using the new module structure

// Re-export from the new location
export { default } from './${relativeImport}';
export * from './${relativeImport}';
`;

  try {
    // Ensure directory exists
    const dir = path.dirname(fullOldPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    
    fs.writeFileSync(fullOldPath, content, 'utf8');
    console.log(`✅ Created: ${oldPath}`);
    return true;
  } catch (error) {
    console.error(`❌ Error creating ${oldPath}:`, error.message);
    return false;
  }
}

function main() {
  console.log('🔧 Creating backward compatibility files...\n');
  
  let created = 0;
  
  for (const [oldPath, newPath] of Object.entries(compatibilityMappings)) {
    if (createCompatFile(oldPath, newPath)) {
      created++;
    }
  }
  
  console.log(`\n✨ Complete! Created ${created} compatibility files.`);
}

main();
