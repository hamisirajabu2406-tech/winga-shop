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

const PLANS = BILLING_PLANS;

function normalizeTzPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('255') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return '255' + digits.slice(1);
  if ((digits.startsWith('6') || digits.startsWith('7')) && digits.length === 9) {
    return '255' + digits;
  }
  return digits;
}

const normalizePhone = normalizeTzPhone;

function phoneLookupVariants(raw) {
  const clean = String(raw || '').trim();
  const digits = clean.replace(/\D/g, '');
  const intl = normalizeTzPhone(digits);
  const localZero = intl.startsWith('255') ? '0' + intl.slice(3) : digits;
  return [...new Set([clean, digits, intl, localZero].filter(Boolean))];
}

function getPaymentMode() {
  return String(process.env.PAYMENT_MODE || 'simulator').trim().toLowerCase();
}

function addDays(baseDate, days) {
  const now = new Date();
  const parsed = baseDate ? new Date(baseDate) : null;
  const validBase = parsed && !Number.isNaN(parsed.getTime()) && parsed > now ? parsed : now;
  const next = new Date(validBase.getTime());
  next.setDate(next.getDate() + Number(days || 0));
  return next;
}

function generateReference() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `AGZ-${Date.now()}-${rand}`;
}

async function findWingaByPhone(trxOrDb, phone) {
  const variants = phoneLookupVariants(phone);
  if (!variants.length) return null;
  const allWingas = await trxOrDb('wingas').select('*');
  return (
    allWingas.find(w => {
      const wVars = phoneLookupVariants(w.phone);
      return wVars.some(v => variants.includes(v));
    }) || null
  );
}

async function findOrCreateSellerByPhone(db, phone, shopName = '') {
  const cleanPhone = normalizeTzPhone(phone);
  if (!cleanPhone) {
    throw new Error('Namba ya simu si sahihi.');
  }

  const variants = phoneLookupVariants(cleanPhone);
  let seller = await db('sellers').whereIn('phone', variants).first();
  const matchedWinga = await findWingaByPhone(db, cleanPhone);

  if (!seller) {
    const fallbackName =
      (shopName && String(shopName).trim()) ||
      (matchedWinga && matchedWinga.name) ||
      `Duka ${cleanPhone.slice(-4)}`;

    const wingaExpiry = matchedWinga && matchedWinga.expiryDate ? new Date(matchedWinga.expiryDate) : null;
    const validWingaExpiry = wingaExpiry && !Number.isNaN(wingaExpiry.getTime()) ? wingaExpiry : null;
    const isActiveFromWinga =
      matchedWinga &&
      matchedWinga.status === 'active' &&
      (!validWingaExpiry || validWingaExpiry > new Date());

    const defaultPasswordHash = await bcrypt.hash(
      crypto.randomBytes(12).toString('hex'),
      10
    );

    const [id] = await db('sellers').insert({
      phone: cleanPhone,
      shop_name: fallbackName,
      password_hash: matchedWinga?.password || defaultPasswordHash,
      subscription_status: isActiveFromWinga ? 'active' : 'expired',
      subscription_expires_at: validWingaExpiry,
      sms_enabled: matchedWinga?.sms_enabled ? 1 : 0,
      sms_expires_at: null
    });
    seller = await db('sellers').where({ id }).first();
  } else if (matchedWinga) {
    const wingaExpiry = matchedWinga.expiryDate ? new Date(matchedWinga.expiryDate) : null;
    const sellerExpiry = seller.subscription_expires_at ? new Date(seller.subscription_expires_at) : null;
    if (
      wingaExpiry &&
      !Number.isNaN(wingaExpiry.getTime()) &&
      (!sellerExpiry || Number.isNaN(sellerExpiry.getTime()) || wingaExpiry > sellerExpiry)
    ) {
      await db('sellers')
        .where({ id: seller.id })
        .update({
          subscription_expires_at: wingaExpiry,
          subscription_status: wingaExpiry > new Date() ? 'active' : 'expired',
          updated_at: new Date()
        });
      seller = await db('sellers').where({ id: seller.id }).first();
    }
  }

  return seller;
}

async function createPendingBillingOrder(db, { phone, shopName, planCode }) {
  const plan = BILLING_PLANS[planCode];
  if (!plan) {
    throw new Error('Kifurushi kilichochaguliwa hakitambuliki.');
  }

  const seller = await findOrCreateSellerByPhone(db, phone, shopName);
  if (plan.code === 'sms_3k' && !isSubscriptionActive(seller)) {
    throw new Error(
      'Kifurushi cha SMS Add-on (TZS 3,000) kinapatikana tu kwa akaunti iliyolipia / iliyo hai ya TZS 10,000 (base_10k).'
    );
  }
  const reference = generateReference();
  const mode = getPaymentMode();
  const fallbackHash =
    seller.password_hash ||
    (await bcrypt.hash(crypto.randomBytes(12).toString('hex'), 10));

  const orderPayload = {
    reference,
    seller_id: seller.id,
    shop_name:
      (shopName && String(shopName).trim()) ||
      seller.shop_name ||
      `Duka ${seller.phone.slice(-4)}`,
    phone: seller.phone,
    password_hash: fallbackHash,
    plan_code: plan.code,
    amount_tzs: plan.amountTzs,
    status: 'pending',
    provider: mode || 'simulator',
    created_at: new Date()
  };

  const [orderId] = await db('billing_orders').insert(orderPayload);
  const order = await db('billing_orders').where({ id: orderId }).first();

  return {
    ok: true,
    mode,
    reference,
    phone: seller.phone,
    plan,
    amountTzs: plan.amountTzs,
    order,
    seller
  };
}

async function initiatePayment(db, payload) {
  const created = await createPendingBillingOrder(db, payload);
  return {
    ...created,
    pushPrompt:
      created.mode === 'simulator'
        ? `Ombi la malipo (TZS ${created.amountTzs.toLocaleString()}) limetengenezwa kwa ref ${created.reference}. Hali: pending (halijathibitishwa bado).`
        : `Ombi la malipo (TZS ${created.amountTzs.toLocaleString()}) limetumwa kwenye namba ${created.phone}. Kamilisha malipo kwenye simu yako.`
  };
}

async function activateSellerFromOrder(db, reference, options = {}) {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) {
    throw new Error('Reference ya malipo inahitajika.');
  }

  const { source = 'webhook', paidAmountTzs = null } = options;

  return await db.transaction(async trx => {
    const order = await trx('billing_orders').where({ reference: cleanRef }).first();
    if (!order) {
      return { ok: false, reason: 'order_not_found' };
    }

    const seller = await trx('sellers').where({ id: order.seller_id }).first();
    if (!seller) {
      return { ok: false, reason: 'seller_not_found' };
    }

    if (order.status === 'paid') {
      return {
        ok: true,
        alreadyProcessed: true,
        alreadyPaid: true,
        order,
        seller
      };
    }

    if (order.status !== 'pending') {
      throw new Error(`Hali ya oda (${order.status}) hairuhusu uthibitisho.`);
    }

    if (source === 'webhook' && paidAmountTzs !== null && paidAmountTzs !== undefined) {
      const paid = Number(paidAmountTzs);
      const expected = Number(order.amount_tzs);
      if (Number.isFinite(paid) && paid > 0 && paid < expected) {
        throw new Error(`Kiasi kilicholipwa (TZS ${paid}) ni kidogo kuliko TZS ${expected}.`);
      }
    }

    const plan = BILLING_PLANS[order.plan_code];
    if (!plan) {
      throw new Error('Kifurushi cha oda hakitambuliki.');
    }

    const sellerUpdates = {
      plan_code: plan.code,
      updated_at: new Date()
    };

    let nextSubscriptionExpiry = seller.subscription_expires_at || null;

    if (plan.baseDays > 0) {
      nextSubscriptionExpiry = addDays(seller.subscription_expires_at, plan.baseDays);
      sellerUpdates.subscription_status = 'active';
      sellerUpdates.subscription_expires_at = nextSubscriptionExpiry;
    }

    if (plan.smsDays > 0) {
      sellerUpdates.sms_enabled = 1;
      sellerUpdates.sms_expires_at = addDays(seller.sms_expires_at, plan.smsDays);
    }

    await trx('billing_orders')
      .where({ id: order.id })
      .update({
        status: 'paid',
        paid_at: new Date()
      });

    await trx('sellers')
      .where({ id: seller.id })
      .update(sellerUpdates);

    const matchedWinga = await findWingaByPhone(trx, seller.phone || order.phone);
    if (matchedWinga) {
      const wingaUpdates = {};
      if (plan.baseDays > 0) {
        wingaUpdates.status = 'active';
        wingaUpdates.expiryDate = nextSubscriptionExpiry.toISOString();
      }
      if (plan.smsDays > 0) {
        wingaUpdates.sms_enabled = 1;
      }
      if (Object.keys(wingaUpdates).length > 0) {
        await trx('wingas').where({ id: matchedWinga.id }).update(wingaUpdates);
      }
    }

    const updatedOrder = await trx('billing_orders').where({ id: order.id }).first();
    const updatedSeller = await trx('sellers').where({ id: seller.id }).first();

    return {
      ok: true,
      alreadyProcessed: false,
      alreadyPaid: false,
      order: updatedOrder,
      seller: updatedSeller
    };
  });
}

async function confirmPayment(db, { reference, source = 'webhook', paidAmountTzs = null }) {
  const res = await activateSellerFromOrder(db, reference, { source, paidAmountTzs });
  if (!res.ok) {
    throw new Error(
      res.reason === 'seller_not_found'
        ? 'Akaunti ya muuzaji haikupatikana.'
        : 'Oda ya malipo haikupatikana.'
    );
  }
  return res;
}

function isSubscriptionActive(seller) {
  if (!seller) return false;
  if (seller.subscription_status !== 'active') return false;
  if (!seller.subscription_expires_at) return false;
  return new Date(seller.subscription_expires_at) > new Date();
}

function isSmsAddonActive(seller) {
  if (!seller) return false;
  const enabled =
    seller.sms_enabled === true ||
    seller.sms_enabled === 1 ||
    String(seller.sms_enabled) === '1' ||
    String(seller.sms_enabled).toLowerCase() === 'true';
  if (!enabled) return false;
  if (!seller.sms_expires_at) return false;
  return new Date(seller.sms_expires_at) > new Date();
}

async function sendSellerOrderSmsIfActive(db, sendSmsFn, order, winga) {
  if (!winga || !winga.phone) {
    return { sent: false, reason: 'missing_winga_phone' };
  }

  const variants = phoneLookupVariants(winga.phone);
  const seller = await db('sellers').whereIn('phone', variants).first();

  if (!isSubscriptionActive(seller) || !isSmsAddonActive(seller)) {
    return { sent: false, reason: 'subscription_or_sms_inactive' };
  }

  if (typeof sendSmsFn !== 'function') {
    return { sent: false, reason: 'sms_service_unavailable' };
  }

  await sendSmsFn(order, winga);
  return { sent: true };
}

module.exports = {
  BILLING_PLANS,
  PLANS,
  normalizeTzPhone,
  normalizePhone,
  getPaymentMode,
  createPendingBillingOrder,
  initiatePayment,
  activateSellerFromOrder,
  confirmPayment,
  isSubscriptionActive,
  isSmsAddonActive,
  sendSellerOrderSmsIfActive
};