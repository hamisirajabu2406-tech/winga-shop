require('dotenv').config();
const db = require('../db');

async function main() {
  if (!(await db.schema.hasTable('subscription_plans'))) {
    await db.schema.createTable('subscription_plans', (t) => {
      t.increments('id').primary();
      t.string('code', 40).notNullable().unique();
      t.string('name', 100).notNullable();
      t.integer('amount_tzs').unsigned().notNullable();
      t.integer('duration_days').unsigned().notNullable().defaultTo(30);
      t.tinyint('is_active').notNullable().defaultTo(1);
      t.timestamp('created_at').defaultTo(db.fn.now());
    });
  }

  if (!(await db.schema.hasTable('seller_subscriptions'))) {
    await db.schema.createTable('seller_subscriptions', (t) => {
      t.increments('id').primary();
      t.integer('winga_id').unsigned().notNullable().unique();
      t.string('plan_code', 40).notNullable();
      t.enum('status', ['pending', 'active', 'expired', 'cancelled']).notNullable().defaultTo('pending');
      t.datetime('starts_at').nullable();
      t.datetime('expires_at').nullable();
      t.datetime('updated_at').notNullable().defaultTo(db.fn.now());
    });
  }

  if (!(await db.schema.hasTable('subscription_payments'))) {
    await db.schema.createTable('subscription_payments', (t) => {
      t.increments('id').primary();
      t.string('reference', 100).notNullable().unique();
      t.string('pigapay_payment_id', 100).nullable();
      t.integer('winga_id').unsigned().notNullable();
      t.string('plan_code', 40).notNullable();
      t.integer('amount_tzs').unsigned().notNullable();
      t.string('phone', 20).notNullable();
      t.string('provider', 40).notNullable().defaultTo('mobile_money');
      t.enum('status', ['pending', 'forwarded', 'completed', 'failed', 'cancelled']).notNullable().defaultTo('pending');
      t.tinyint('livemode').notNullable().defaultTo(0);
      t.text('failure_reason').nullable();
      t.text('metadata').nullable();
      t.datetime('created_at').notNullable().defaultTo(db.fn.now());
      t.datetime('updated_at').notNullable().defaultTo(db.fn.now());
      t.index(['winga_id', 'status']);
    });
  }

  if (!(await db.schema.hasTable('webhook_events'))) {
    await db.schema.createTable('webhook_events', (t) => {
      t.increments('id').primary();
      t.string('event_id', 120).notNullable().unique();
      t.string('provider', 40).notNullable().defaultTo('pigapay');
      t.string('event_type', 80).notNullable();
      t.tinyint('livemode').notNullable().defaultTo(0);
      t.string('payload_hash', 64).notNullable();
      t.datetime('processed_at').notNullable().defaultTo(db.fn.now());
    });
  }

  const plans = [
    { code: 'base_10k', name: 'Akaunti ya Mwezi', amount_tzs: 10000, duration_days: 30, is_active: 1 },
    { code: 'sms_3k', name: 'SMS Add-on', amount_tzs: 3000, duration_days: 30, is_active: 1 },
    { code: 'combo_13k', name: 'Akaunti + SMS Add-on', amount_tzs: 13000, duration_days: 30, is_active: 1 },
    { code: 'enterprise', name: 'Enterprise', amount_tzs: 75000, duration_days: 30, is_active: 1 },
  ];

  for (const plan of plans) {
    const exists = await db('subscription_plans').where({ code: plan.code }).first();
    if (!exists) {
      await db('subscription_plans').insert(plan);
    }
  }

  console.log('Subscription tables and plans are ready.');
  await db.destroy();
}

main().catch(async (err) => {
  console.error('Failed to initialize subscription tables:', err);
  try { await db.destroy(); } catch (_) {}
  process.exit(1);
});
