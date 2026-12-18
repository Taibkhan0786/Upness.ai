// One-time, idempotent import of API keys saved by the earlier admin panel (credentials table, same encryption format).
const { q } = require('./db');
const S = require('./settings');
const MAP = { gemini_key: 'gemini_api_key', openrouter_key: 'openrouter_api_key', anthropic_key: 'anthropic_api_key', elevenlabs_key: 'elevenlabs_api_key', fal_key: 'fal_api_key', serper_key: 'serper_api_key', razorpay_key_id: 'razorpay_key_id', razorpay_key_secret: 'razorpay_key_secret', google_client_id: 'google_client_id', google_client_secret: 'google_client_secret' };
async function importLegacy() {
  const has = (await q("select to_regclass('public.credentials') t")).rows[0].t;
  if (!has) return 0;
  const { dec } = require('./crypto');
  let n = 0;
  for (const r of (await q('select key,value from credentials')).rows) {
    const to = MAP[r.key]; if (!to) continue;
    const exists = (await q('select 1 from settings where key=$1', ['secret.' + to])).rowCount;
    if (exists || !dec(r.value)) continue;
    await S.put('secret.' + to, r.value); n++;
  }
  if (n) console.log(`Imported ${n} saved API credential(s) from the earlier admin panel`);
  return n;
}
module.exports = { importLegacy };
