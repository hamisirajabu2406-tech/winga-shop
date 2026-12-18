require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('../db');

function escapeSqlValue(val) {
  if (val === null || val === undefined) return 'NULL';
  if (Buffer.isBuffer(val)) {
    return `X'${val.toString('hex')}'`;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') {
    return val ? '1' : '0';
  }
  if (val instanceof Date) {
    const iso = val.toISOString().slice(0, 19).replace('T', ' ');
    return `'${iso}'`;
  }
  if (typeof val === 'object') {
    return escapeSqlValue(JSON.stringify(val));
  }
  const str = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\x00/g, '\\0');
  return `'${str}'`;
}

async function runBackup() {
  const outPath = path.join(
    process.cwd(),
    `aiven_defaultdb_backup_${new Date().toISOString().slice(0, 10)}.sql`
  );
  const stream = fs.createWriteStream(outPath, { encoding: 'utf8' });

  stream.write('-- Winga-Shop Aiven MySQL Logical Backup\n');
  stream.write(`-- Generated at: ${new Date().toISOString()}\n`);
  stream.write('SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n\n');

 const [tablesRows] = await db.raw("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
  const tableNames = tablesRows.map((row) => Object.values(row)[0]);

  console.log(`Found ${tableNames.length} tables in defaultdb.`);

  for (const table of tableNames) {
    console.log(`Backing up schema & data: ${table}`);
    const [createRows] = await db.raw(`SHOW CREATE TABLE \`${table}\``);
    const createSql = createRows[0]['Create Table'] || createRows[0]['Create View'];

    stream.write(`DROP TABLE IF EXISTS \`${table}\`;\n`);
    stream.write(`${createSql};\n\n`);

    const batchSize = 500;
    let offset = 0;

    while (true) {
      const rows = await db(table).select('*').limit(batchSize).offset(offset);
      if (!rows.length) break;

      const columns = Object.keys(rows[0]).map((c) => `\`${c}\``).join(', ');
      const valueTuples = rows.map((row) => {
        const vals = Object.values(row).map(escapeSqlValue).join(', ');
        return `(${vals})`;
      });

      stream.write(
        `INSERT INTO \`${table}\` (${columns}) VALUES\n${valueTuples.join(',\n')};\n`
      );
      offset += rows.length;
      if (rows.length < batchSize) break;
    }
    stream.write('\n');
  }

  stream.write('SET FOREIGN_KEY_CHECKS=1;\n');
  await new Promise((resolve, reject) => {
    stream.end((err) => (err ? reject(err) : resolve()));
  });

  await db.destroy();
  const stats = fs.statSync(outPath);
  console.log(`✅ Backup completed: ${outPath} (${stats.size} bytes)`);
}

runBackup().catch(async (err) => {
  console.error('❌ Backup failed:', err);
  try { await db.destroy(); } catch (_) {}
  process.exit(1);
});