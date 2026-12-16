'use strict';

const fs = require('fs');

// Check the actual persistence paths without modifying customer data.
function storageReady(store) {
  try {
    fs.accessSync(store.DATA_DIR, fs.constants.R_OK | fs.constants.W_OK);
    fs.accessSync(store.STORE_FILE, fs.constants.R_OK | fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function publicHealth(store, probe = storageReady) {
  let storage = false;
  try { storage = Boolean(probe(store)); } catch { /* report degraded */ }
  return {
    status: storage ? 'operational' : 'degraded',
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    components: [
      { name: 'Site', status: 'operational' },
      { name: 'API', status: 'operational' },
      { name: 'Armazenamento', status: storage ? 'operational' : 'degraded' }
    ]
  };
}

module.exports = { publicHealth, storageReady };
