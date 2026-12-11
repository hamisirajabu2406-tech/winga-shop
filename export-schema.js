require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('./db');

async function exportDatabaseSchema() {
  try {
    const clientType = db.client?.config?.client || '';
    const isSqlite = clientType.includes('sqlite');
    const isPg = clientType.includes('pg');

    let dbName = 'database';
    const tables = [];

    if (isSqlite) {
      dbName = 'sqlite';
      const rows = await db.raw(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      const tableNames = (rows || []).map(r => r.name);

      for (const tableName of tableNames) {
        const cols = await db.raw(`PRAGMA table_info("${tableName}")`);
        tables.push({
          table: tableName,
          columns: (cols || []).map(c => ({
            name: c.name,
            type: c.type,
            nullable: c.notnull === 0,
            defaultValue: c.dflt_value,
            primaryKey: c.pk > 0
          }))
        });
      }
    } else if (isPg) {
      const dbInfo = await db.raw('SELECT current_database() AS dbname');
      dbName = dbInfo?.rows?.[0]?.dbname || 'postgres';

      const tblRows = await db.raw(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name
      `);
      const tableNames = (tblRows?.rows || []).map(r => r.table_name);

      for (const tableName of tableNames) {
        const colRows = await db.raw(
          `
          SELECT column_name, data_type, is_nullable, column_default
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = ?
          ORDER BY ordinal_position
          `,
          [tableName]
        );
        tables.push({
          table: tableName,
          columns: (colRows?.rows || []).map(c => ({
            name: c.column_name,
            type: c.data_type,
            nullable: c.is_nullable === 'YES',
            defaultValue: c.column_default,
            key: ''
          }))
        });
      }
    } else {
      // MySQL / MariaDB (mfano Aiven)
      const [dbRows] = await db.raw('SELECT DATABASE() AS dbname');
      dbName = dbRows?.[0]?.dbname || process.env.DB_NAME || 'mysql_db';

      const [tblRows] = await db.raw('SHOW TABLES');
      const tableNames = (tblRows || []).map(row => Object.values(row)[0]);

      for (const tableName of tableNames) {
        const [colRows] = await db.raw(`SHOW COLUMNS FROM \`${tableName}\``);
        tables.push({
          table: tableName,
          columns: (colRows || []).map(c => ({
            name: c.Field,
            type: c.Type,
            nullable: c.Null === 'YES',
            defaultValue: c.Default,
            key: c.Key || '',
            extra: c.Extra || ''
          }))
        });
      }
    }

    const exportedAt = new Date().toISOString();
    const jsonOutput = {
      database: dbName,
      exportedAt,
      totalTables: tables.length,
      tables
    };

    const sqlLines = [
      `-- Database Schema Snapshot`,
      `-- Database: ${dbName}`,
      `-- Exported At: ${exportedAt}`,
      ''
    ];

    console.log(`\n========================================`);
    console.log(`DATABASE: ${dbName} | TABLES: ${tables.length}`);
    console.log(`========================================`);

    for (const t of tables) {
      console.log(`\n📁 Table: ${t.table}`);
      sqlLines.push(`-- Table: ${t.table}`);
      sqlLines.push(`CREATE TABLE IF NOT EXISTS \`${t.table}\` (`);

      const colDefs = t.columns.map(c => {
        const nullSql = c.nullable ? 'NULL' : 'NOT NULL';
        const defSql =
          c.defaultValue !== null && c.defaultValue !== undefined && c.defaultValue !== ''
            ? ` DEFAULT ${typeof c.defaultValue === 'string' && !/^(CURRENT_TIMESTAMP|NULL|\d+)/i.test(c.defaultValue) ? `'${c.defaultValue}'` : c.defaultValue}`
            : '';
        const extraSql = c.extra ? ` ${c.extra}` : '';
        console.log(`   - ${c.name} (${c.type}) ${nullSql}${defSql}${c.key ? ` [${c.key}]` : ''}`);
        return `  \`${c.name}\` ${c.type} ${nullSql}${defSql}${extraSql}`;
      });

      const pkCols = t.columns.filter(c => c.key === 'PRI' || c.primaryKey).map(c => `\`${c.name}\``);
      if (pkCols.length > 0) {
        colDefs.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
      }

      sqlLines.push(colDefs.join(',\n'));
      sqlLines.push(`);`);
      sqlLines.push('');
    }

    const jsonPath = path.join(__dirname, 'schema_snapshot.json');
    const sqlPath = path.join(__dirname, 'schema_snapshot.sql');

    fs.writeFileSync(jsonPath, JSON.stringify(jsonOutput, null, 2), 'utf8');
    fs.writeFileSync(sqlPath, sqlLines.join('\n'), 'utf8');

    console.log(`\n✅ Imehifadhiwa pembeni:`);
    console.log(`   - ${jsonPath}`);
    console.log(`   - ${sqlPath}\n`);
  } catch (err) {
    console.error('❌ Imeshindwa kusoma schema ya database:', err.message);
  } finally {
    await db.destroy();
  }
}

exportDatabaseSchema();