const express = require('express');
const crypto = require('crypto');

const app = express();
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3000;

const CONFIG = {
  CARD_API_URL: process.env.CARD_API_URL || '',
  PARTNER_ID: process.env.PARTNER_ID || '',
  PARTNER_KEY: process.env.PARTNER_KEY || '',
  MOMO_WEBHOOK_SECRET: process.env.MOMO_WEBHOOK_SECRET || 'change_me',
};

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'baconvn-api' });
});

app.post('/api/card/submit', async (req, res) => {
  try {
    const { telco, code, serial, amount, requestId } = req.body || {};
        if (process.env.CARD_MOCK === '1') {
      const reqId = String(requestId || Date.now());
      return res.json({
        ok: true,
        mock: true,
        requestId: reqId,
        data: { status: 99, message: 'MOCK_PENDING' }
      });
    }
    if (!CONFIG.CARD_API_URL || !CONFIG.PARTNER_ID || !CONFIG.PARTNER_KEY) {
      return res.status(500).json({ ok: false, message: 'Chưa cấu hình API gạch thẻ trên server' });
    }
    if (!telco || !code || !serial || !amount) {
      return res.status(400).json({ ok: false, message: 'Thiếu thông tin thẻ' });
    }

    const reqId = String(requestId || Date.now());
    const sign = crypto
      .createHash('md5')
      .update(CONFIG.PARTNER_KEY + code + serial)
      .digest('hex');

    const body = new URLSearchParams({
      telco,
      code,
      serial,
      amount: String(amount),
      request_id: reqId,
      partner_id: CONFIG.PARTNER_ID,
      sign,
      command: 'charging',
    });

      const response = await fetch(CONFIG.CARD_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { raw: rawText };
    }

    if (!response.ok) {
      console.error('CARD_API_HTTP_ERR:', response.status, rawText);
      return res.status(response.status).json({ ok: false, status: response.status, data });
    }

    return res.json({ ok: true, requestId: reqId, data });
  } catch (err) {
    console.error('CARD_SUBMIT_ERR:', err);
    return res.status(500).json({ ok: false, message: err.message });
  }
});
app.post('/api/card/callback', (req, res) => {
  const payload = Object.keys(req.body || {}).length ? req.body : req.query;
  const { status, request_id, value, declared_value, callback_sign } = payload || {};

  if (CONFIG.PARTNER_KEY && callback_sign) {
    const expected = crypto
      .createHash('md5')
      .update(CONFIG.PARTNER_KEY + (payload.code || '') + (payload.serial || ''))
      .digest('hex');
    if (callback_sign !== expected) {
      return res.status(403).json({ ok: false, message: 'Sai chữ ký' });
    }
  }

  console.log('CARD_CALLBACK', { request_id, status, value, declared_value });
  return res.json({ ok: true });
});

app.post('/api/momo/webhook', (req, res) => {
  const secret = req.headers['x-webhook-secret'];
  if (secret !== CONFIG.MOMO_WEBHOOK_SECRET) {
    return res.status(401).json({ ok: false, message: 'Unauthorized' });
  }
  console.log('MOMO_WEBHOOK', req.body);
  return res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Server running on ${PORT}`);
});
