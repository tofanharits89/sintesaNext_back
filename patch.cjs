const fs = require('fs');
const files = [
  'src/models/Dispensasi.ts',
  'src/modules/blokir/controller/blokir.controller.ts',
  'src/modules/blokir/index.ts',
  'src/modules/blokir/route/blokir.route.ts',
  'src/modules/dispensasi/controllers/dispensasi-controller.ts',
  'src/modules/dispensasi/index.ts',
  'src/modules/dispensasi/routes/dispensasi.routes.ts',
  'src/modules/track-nadine/index.ts'
];
for (const file of files) {
  let content = fs.readFileSync(file, 'utf8');
  content = content.replace(/from\s+['"](\.\.?\/[^'"]+?)(?<!\.js|\.ts)['"]/g, 'from \'$1.js\'');
  content = content.replace(/import\s+['"](\.\.?\/[^'"]+?)(?<!\.js|\.ts)['"]/g, 'import \'$1.js\'');
  fs.writeFileSync(file, content);
}
fs.renameSync('src/modules/mbg/routes/mbg.route.tsx', 'src/modules/mbg/routes/mbg.route.ts');
