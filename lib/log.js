const { q } = require('./db');
// Fire-and-forget activity log. Never throws into the request.
function log(action, { user, userId, businessId, actor, detail, ip } = {}) {
  q('insert into activity_logs(user_id,business_id,actor,action,detail,ip) values($1,$2,$3,$4,$5,$6)',
    [userId ?? user?.id ?? null, businessId ?? null, actor || 'user', action, JSON.stringify(detail || {}), ip || null])
    .catch(e => console.error('log failed', e.message));
}
module.exports = { log };
