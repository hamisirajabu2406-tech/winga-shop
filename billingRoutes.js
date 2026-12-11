const express = require('express');
const {
  BILLING_PLANS,
  normalizeTzPhone,
  createPendingBillingOrder,
  activateSellerFromOrder
} = require('./billingService');

function getPaymentMode() {
  return String(process.env.PAYMENT_MODE || 'simulator').trim().toLowerCase();
}

function createBillingRouter(db) {
  const router = express.Router();

  router.post('/initiate', async (req, res) => {
    try {
      const mode = getPaymentMode();
      const { shopName, phone, email, password, planCode } = req.body;
      const created = await createPendingBillingOrder(db, {
        shopName,
        phone,
        email,
        password,
        planCode
      });

      return res.json({
        ok: true,
        mode,
        reference: created.reference,
        phone: created.phone,
        planCode: created.plan.code,
        planLabel: created.plan.label,
        amountTzs: created.amountTzs,
        status: 'pending',
        pushPrompt:
          mode === 'simulator'
            ? `Ombi la malipo (pending) limeundwa kwa ${created.phone} (TZS ${created.amountTzs.toLocaleString()}). Ref: ${created.reference}`
            : `Ombi la malipo limetumwa kwenda ${created.phone} kwa kiasi cha TZS ${created.amountTzs.toLocaleString()}. Kamilisha malipo kwenye simu yako.`
      });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Webhook / callback ya malipo kutoka kwenye payment gateway
  router.post('/webhook', async (req, res) => {
    try {
      // Hiari: ukifunga webhook kwa siri (mfano x-webhook-secret)
      const expectedSecret = process.env.PAYMENT_WEBHOOK_SECRET;
      if (expectedSecret) {
        const providedSecret =
          req.headers['x-webhook-secret'] || req.body?.secret || req.query?.secret;
        if (providedSecret !== expectedSecret) {
          return res.status(401).json({ ok: false, error: 'Webhook secret si sahihi.' });
        }
      }

      const payload = req.body || {};
      const reference = payload.reference || payload.orderReference || payload.txRef;
      const rawStatus = String(payload.status || 'PAID').trim().toUpperCase();
      const paidAmountTzs =
        payload.amountTzs !== undefined
          ? Number(payload.amountTzs)
          : payload.amount !== undefined
          ? Number(payload.amount)
          : null;

      if (!reference) {
        return res.status(400).json({ ok: false, error: 'Reference ya malipo inahitajika.' });
      }

      // Kama gateway inaripoti malipo yameshindwa / kughairiwa, usiamsha akaunti
      if (['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(rawStatus)) {
        await db('billing_orders')
          .where({ reference: String(reference).trim() })
          .where({ status: 'pending' })
          .update({ status: rawStatus.toLowerCase(), updated_at: new Date() });

        return res.json({
          ok: true,
          status: rawStatus.toLowerCase(),
          message: 'Hali ya oda imesasishwa bila kuwasha akaunti.'
        });
      }

      if (!['PAID', 'SUCCESS', 'SUCCEEDED', 'COMPLETED'].includes(rawStatus)) {
        return res.status(400).json({
          ok: false,
          error: `Hali ya malipo (${rawStatus}) haithibitishi akaunti.`
        });
      }

      // Hakiki kiasi kama kimetumwa na gateway
      if (paidAmountTzs !== null && Number.isFinite(paidAmountTzs) && paidAmountTzs > 0) {
        const existingOrder = await db('billing_orders')
          .where({ reference: String(reference).trim() })
          .first();
        if (existingOrder && Number(existingOrder.amount_tzs) > paidAmountTzs) {
          return res.status(400).json({
            ok: false,
            error: `Kiasi kilicholipwa (TZS ${paidAmountTzs}) ni kidogo kuliko TZS ${existingOrder.amount_tzs}.`
          });
        }
      }

      const result = await activateSellerFromOrder(db, String(reference).trim());
      if (!result.ok) {
        return res.status(404).json({ ok: false, error: 'Order haikupatikana.', reason: result.reason });
      }

      return res.json({
        ok: true,
        alreadyProcessed: Boolean(result.alreadyProcessed),
        order: {
          reference: result.order.reference,
          plan_code: result.order.plan_code,
          amount_tzs: result.order.amount_tzs,
          status: result.order.status
        },
        seller: result.seller || null
      });
    } catch (err) {
      console.error('Billing webhook error:', err);
      return res.status(500).json({ ok: false, error: 'Hitilafu wakati wa kuchakata webhook.' });
    }
  });

  router.post('/simulate-confirm', async (req, res) => {
    try {
      const mode = getPaymentMode();
      if (mode !== 'simulator') {
        return res.status(403).json({
          ok: false,
          error: 'Simulator imefungwa kwa sababu PAYMENT_MODE si simulator.'
        });
      }

      const { reference } = req.body;
      if (!reference) {
        return res.status(400).json({ ok: false, error: 'Weka reference ya muamala.' });
      }

      const result = await activateSellerFromOrder(db, String(reference).trim());
      if (!result.ok) {
        return res.status(404).json({ ok: false, error: 'Order haikupatikana.', reason: result.reason });
      }

      return res.json({
        ok: true,
        alreadyProcessed: Boolean(result.alreadyProcessed),
        order: {
          reference: result.order.reference,
          plan_code: result.order.plan_code,
          amount_tzs: result.order.amount_tzs,
          status: result.order.status
        },
        seller: result.seller
          ? {
              id: result.seller.id,
              shop_name: result.seller.shop_name,
              phone: result.seller.phone,
              subscription_status: result.seller.subscription_status,
              subscription_expires_at: result.seller.subscription_expires_at,
              sms_enabled: result.seller.sms_enabled,
              sms_expires_at: result.seller.sms_expires_at
            }
          : null
      });
    } catch (err) {
      console.error('Simulate confirm error:', err);
      return res.status(500).json({ ok: false, error: 'Hitilafu wakati wa kuwasha akaunti.' });
    }
  });

  router.get('/seller-status/:phone', async (req, res) => {
    try {
      const cleanPhone = normalizeTzPhone(req.params.phone);
      const seller = await db('sellers').where({ phone: cleanPhone }).first();
      if (!seller) {
        return res.status(404).json({ ok: false, error: 'Akaunti ya seller haijapatikana.' });
      }

      return res.json({
        ok: true,
        seller: {
          id: seller.id,
          shop_name: seller.shop_name,
          phone: seller.phone,
          plan_code: seller.plan_code,
          subscription_status: seller.subscription_status,
          subscription_expires_at: seller.subscription_expires_at,
          sms_enabled: seller.sms_enabled,
          sms_expires_at: seller.sms_expires_at
        }
      });
    } catch (err) {
      console.error('Seller status error:', err);
      return res.status(500).json({ ok: false, error: 'Hitilafu ya kusoma hali ya seller.' });
    }
  });

  router.get('/plans', (_req, res) => {
    return res.json({ ok: true, mode: getPaymentMode(), plans: BILLING_PLANS });
  });

  return router;
}

module.exports = createBillingRouter;