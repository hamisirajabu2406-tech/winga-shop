const baseUrl = 'http://localhost:3000/api/billing';

async function postJson(endpoint, payload) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function runTest() {
  const phone = '0712345678';
  const shopName = 'Duka la Majaribio';

  console.log('--- 1. Kuanzisha Subscription ya TZS 10,000 (base_10k) ---');
  const init10k = await postJson('/initiate', {
    shopName,
    phone,
    planCode: 'base_10k'
  });
  console.log(init10k);

  console.log('--- 2. Kuthibitisha Malipo ya TZS 10,000 (Auto-Activate) ---');
  const confirm10k = await postJson('/simulate-confirm', {
    reference: init10k.reference
  });
  console.log(confirm10k);

  console.log('--- 3. Kuanzisha SMS Add-on ya TZS 3,000 (sms_3k) ---');
  const init3k = await postJson('/initiate', {
    shopName,
    phone,
    planCode: 'sms_3k'
  });
  console.log(init3k);

  console.log('--- 4. Kuthibitisha Malipo ya TZS 3,000 (SMS Enabled) ---');
  const confirm3k = await postJson('/simulate-confirm', {
    reference: init3k.reference
  });
  console.log(confirm3k);
}

runTest().catch((err) => {
  console.error('❌ Test imeshindwa:', err.message);
  process.exit(1);
});