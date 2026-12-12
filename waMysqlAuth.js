const { initAuthCreds, BufferJSON } = require('@whiskeysockets/baileys');

async function ensureAuthTable(db) {
  const exists = await db.schema.hasTable('wa_auth_state');
  if (!exists) {
    await db.schema.createTable('wa_auth_state', table => {
      table.string('session_key', 191).primary();
      table.text('session_value', 'longtext').notNullable();
      table.timestamp('updated_at').defaultTo(db.fn.now());
    });
  }
}

async function readKey(db, key) {
  const row = await db('wa_auth_state').where({ session_key: key }).first();
  if (!row || !row.session_value) return null;
  return JSON.parse(row.session_value, BufferJSON.reviver);
}

async function writeKey(db, key, value) {
  const serialized = JSON.stringify(value, BufferJSON.replacer);
  const existing = await db('wa_auth_state').where({ session_key: key }).first();
  if (existing) {
    await db('wa_auth_state')
      .where({ session_key: key })
      .update({ session_value: serialized, updated_at: new Date() });
  } else {
    await db('wa_auth_state').insert({
      session_key: key,
      session_value: serialized,
      updated_at: new Date()
    });
  }
}

async function removeKey(db, key) {
  await db('wa_auth_state').where({ session_key: key }).del();
}

async function useMySqlAuthState(db, sessionPrefix = 'default') {
  await ensureAuthTable(db);

  const credsKey = `${sessionPrefix}:creds`;
  const creds = (await readKey(db, credsKey)) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            const fullKey = `${sessionPrefix}:${type}:${id}`;
            const val = await readKey(db, fullKey);
            if (val !== null && val !== undefined) {
              if (type === 'app-state-sync-key') {
                // Baileys hutegemea instance ya proto ikihitajika
              }
              data[id] = val;
            }
          }
          return data;
        },
        set: async data => {
          for (const category of Object.keys(data || {})) {
            const categoryMap = data[category] || {};
            for (const id of Object.keys(categoryMap)) {
              const fullKey = `${sessionPrefix}:${category}:${id}`;
              const value = categoryMap[id];
              if (value) {
                await writeKey(db, fullKey, value);
              } else {
                await removeKey(db, fullKey);
              }
            }
          }
        }
      }
    },
    saveCreds: async () => {
      await writeKey(db, credsKey, creds);
    },
    clearSession: async () => {
      await db('wa_auth_state')
        .where('session_key', 'like', `${sessionPrefix}:%`)
        .del();
    }
  };
}

module.exports = {
  ensureAuthTable,
  useMySqlAuthState
};