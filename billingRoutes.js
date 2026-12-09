const express = require('express');
const {
  BILLING_PLANS,
  normalizeTzPhone,
  createPendingBillingOrder,
  activateSellerFromOrder
} = require('./billingService');

function createBillingRouter(db) {
  const router = express.Router();
  const paymentMode = (process.env.PAYMENT_MODE || 'simulator').toLowerCase();

  router.post('/initiate', async (req, res) => {
    try {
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
        mode: paymentMode,
        reference: created.reference,
        phone: created.phone,
        planCode: created.plan.code,
        planLabel: created.plan.label,
        amountTzs: created.amountTzs,
        pushPrompt: `USSD Push ya majaribio imetumwa kwenda ${created.phone} kwa kiasi cha TZS ${created.amountTzs.toLocaleString()}. Thibitisha kupitia /api/billing/simulate-confirm.`
      });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.post('/simulate-confirm', async (req, res) => {
    try {
      if (paymentMode !== 'simulator') {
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
        alreadyProcessed: result.alreadyProcessed,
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
    return res.json({ ok: true, mode: paymentMode, plans: BILLING_PLANS });
  });

  return router;
}

module.exports = createBillingRouter;