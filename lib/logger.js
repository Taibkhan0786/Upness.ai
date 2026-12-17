// Fire-and-forget activity logging - powers the admin "Logs" view
// (user logs + client/business logs) and the AI usage monitor.
const { q } = require('./db');

function log({ userId = null, businessId = null, actor = '', action, details = {}, ip = '' }) {
  if (!action) return;
  q('insert into activity_logs(user_id,business_id,actor,action,details,ip) values($1,$2,$3,$4,$5,$6)',
    [userId, businessId, String(actor).slice(0, 200), action.slice(0, 60), JSON.stringify(details || {}), String(ip).slice(0, 60)])
    .catch(() => { });
}

function logAI({ userId = null, businessId = null, section, provider, model, ok = true, ms = 0, error = '' }) {
  q('insert into api_usage(user_id,business_id,section,provider,model,ok,ms,error) values($1,$2,$3,$4,$5,$6,$7,$8)',
    [userId, businessId, String(section).slice(0, 30), String(provider).slice(0, 30), String(model).slice(0, 120), ok, Math.round(ms), String(error || '').slice(0, 300)])
    .catch(() => { });
}

module.exports = { log, logAI };
