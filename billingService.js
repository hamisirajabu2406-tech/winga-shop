const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const BILLING_PLANS = {
  base_10k: {
    code: 'base_10k',
    label: 'Akaunti ya Mwezi (Siku 30)',
    amountTzs: 10000,
    baseDays: 30,
    smsDays: 0
  },
  sms_3k: {
    code: 'sms_3k',
    label: 'SMS Add-on ya Oda Mpya (Siku 30)',
    amountTzs: 3000,
    baseDays: 0,
    smsDays: 30
  },
  combo_13k: {
    code: 'combo_13k',
    label: 'Akaunti + SMS Add-on (Siku 30)',
    amountTzs: 13000,
    baseDays: 30,
    smsDays: 30
  }
};

function normalizeTzPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('255') && digits.length >= 12) {
    return digits.slice(0, 12);
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return '255' + digits.slice(1);
  }
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    return '255' + digits;
  }
  return digits;
}

function addDaysFromNowOrCurrent(currentDate, daysToAdd) {
  if (!daysToAdd || daysToAdd <= 0) return currentDate || null;
  const now = new Date();
  const base = currentDate && new Date(currentDate) > now ? new Date(currentDate) : now;
  return new Date(base.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
}

async function createPendingBillingOrder(db, payload) {
  const { shopName, phone, email, password, planCode } = payload || {};
  const plan = BILLING_PLANS[planCode];

  if (!plan) {
    throw new Error('Tumia planCode: base_10k, sms_3k, au combo_13k.');
  }

  const cleanPhone = normalizeTzPhone(phone);
  if (!/^255[67]\d{8}$/.test(cleanPhone)) {
    throw new Error('Weka namba sahihi ya simu ya Tanzania (mfano 0712345678 au 255712345678).');
  }

  const cleanShopName = String(shopName || '').trim() || `Duka ${cleanPhone.slice(-4)}`;
  const reference = `AGZ-${Date.now()}-${crypto.randomInt(100, 999)}`;
  const rawPass = String(password || 'Agiza@123').trim();
  const passwordHash = await bcrypt.hash(rawPass, 10);

  await db('billing_orders').insert({
    reference,
    shop_name: cleanShopName.slice(0, 150),
    phone: cleanPhone,
    email: email ? String(email).trim().slice(0, 150) : null,
    password_hash: passwordHash,
    plan_code: plan.code,
    amount_tzs: plan.amountTzs,
    status: 'pending'
  });

  return {
    reference,
    plan,
    phone: cleanPhone,
    amountTzs: plan.amountTzs,
    status: 'pending'
  };
}

async function activateSellerFromOrder(db, reference) {
  return db.transaction(async (trx) => {
    const order = await trx('billing_orders')
      .where({ reference })
      .forUpdate()
      .first();

    if (!order) {
      return { ok: false, reason: 'ORDER_NOT_FOUND' };
    }

    if (order.status === 'paid') {
      const existingSeller = await trx('sellers')
        .where(function () {
          if (order.seller_id) this.where('id', order.seller_id).orWhere('phone', order.phone);
          else this.where('phone', order.phone);
        })
        .first();

      return {
        ok: true,
        alreadyProcessed: true,
        order,
        seller: existingSeller || null
      };
    }

    const plan = BILLING_PLANS[order.plan_code] || BILLING_PLANS.base_10k;
    let seller = await trx('sellers')
      .where({ phone: order.phone })
      .forUpdate()
      .first();

    if (!seller) {
      const nextSubExpiry = addDaysFromNowOrCurrent(null, plan.baseDays);
      const nextSmsExpiry = addDaysFromNowOrCurrent(null, plan.smsDays);

      const [insertId] = await trx('sellers').insert({
        shop_name: order.shop_name,
        phone: order.phone,
        email: order.email,
        password_hash: order.password_hash,
        plan_code: order.plan_code,
        subscription_status: nextSubExpiry ? 'active' : 'pending_payment',
        subscription_expires_at: nextSubExpiry,
        sms_enabled: nextSmsExpiry ? 1 : 0,
        sms_expires_at: nextSmsExpiry
      });

      const resolvedId = typeof insertId === 'object' && insertId.id ? insertId.id : insertId;
      seller = await trx('sellers').where({ id: resolvedId }).first();
      if (!seller) {
        seller = await trx('sellers').where({ phone: order.phone }).first();
      }
    } else {
      const nextSubExpiry =
        addDaysFromNowOrCurrent(seller.subscription_expires_at, plan.baseDays) ||
        seller.subscription_expires_at;
      const nextSmsExpiry =
        addDaysFromNowOrCurrent(seller.sms_expires_at, plan.smsDays) ||
        seller.sms_expires_at;

      const now = new Date();
      const subActive = Boolean(nextSubExpiry && new Date(nextSubExpiry) > now);
      const smsActive = Boolean(nextSmsExpiry && new Date(nextSmsExpiry) > now);

      await trx('sellers')
        .where({ id: seller.id })
        .update({
          shop_name: order.shop_name || seller.shop_name,
          plan_code: order.plan_code,
          subscription_status: subActive ? 'active' : seller.subscription_status,
          subscription_expires_at: nextSubExpiry,
          sms_enabled: smsActive ? 1 : 0,
          sms_expires_at: nextSmsExpiry
        });

      seller = await trx('sellers').where({ id: seller.id }).first();
    }

    await trx('billing_orders')
      .where({ id: order.id })
      .update({
        status: 'paid',
        seller_id: seller ? seller.id : null,
        paid_at: new Date()
      });

    const updatedOrder = await trx('billing_orders').where({ id: order.id }).first();

    return {
      ok: true,
      alreadyProcessed: false,
      order: updatedOrder,
      seller
    };
  });
}

async function sendSellerOrderSmsIfActive(db, sendSellerOrderSmsFn, order, winga) {
  if (!order || !winga || !winga.phone) {
    return { ok: false, reason: 'missing_order_or_winga' };
  }

  // Angalia rekodi ya seller kwenye meza ya sellers kwa namba ya simu ya winga
  const cleanPhone = normalizeTzPhone(winga.phone);
  const seller = await db('sellers').where({ phone: cleanPhone }).first();

  const now = new Date();
  const hasActiveAddon =
    seller &&
    Number(seller.sms_enabled) === 1 &&
    seller.sms_expires_at &&
    new Date(seller.sms_expires_at) > now;

  // Ikiwa rekodi ipo kwenye sellers, lazima add-on iwe active na haijaisha muda;
  // kama bado haijaingia sellers, angalia winga.sms_enabled kama fallback ya mpito
  const legacyEnabled =
    !seller &&
    (winga.sms_enabled === true ||
      winga.sms_enabled === 1 ||
      String(winga.sms_enabled) === '1');

  if (!hasActiveAddon && !legacyEnabled) {
    return { ok: false, reason: 'sms_addon_inactive_or_expired' };
  }

  if (typeof sendSellerOrderSmsFn !== 'function') {
    return { ok: false, reason: 'sms_service_missing' };
  }

  return sendSellerOrderSmsFn({
    phone: cleanPhone,
    sellerName: seller ? seller.shop_name : winga.name,
    orderId: order.orderId,
    totalAmount: order.sellingPrice
  });
}

module.exports = {
  BILLING_PLANS,
  normalizeTzPhone,
  createPendingBillingOrder,
  activateSellerFromOrder,
  sendSellerOrderSmsIfActive
};