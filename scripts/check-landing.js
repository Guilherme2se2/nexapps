const fs = require('node:fs');
const path = require('node:path');
const out = path.join(__dirname, '..', 'landing', 'out', 'index.html');
if (!fs.existsSync(out)) {
  console.error('Exportação da landing ausente. Execute npm run build:landing antes de iniciar.');
  process.exit(1);
}
