require('dotenv').config();
const db = require('./db');

(async () => {
  try {
    await db.raw("ALTER TABLE billing_orders ADD COLUMN provider VARCHAR(50) NULL DEFAULT 'simulator' AFTER status");
    console.log('OK: provider column added');
  } catch (e) {
    console.log('INFO provider:', e.sqlMessage || e.message);
  }

  try {
    await db.raw("ALTER TABLE billing_orders ADD COLUMN paid_at DATETIME NULL DEFAULT NULL");
    console.log('OK: paid_at column added');
  } catch (e) {
    console.log('INFO paid_at:', e.sqlMessage || e.message);
  } finally {
    await db.destroy();
  }
})();
