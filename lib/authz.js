// JWT auth, role + status checks (checked against the DB so suspending a user takes effect within seconds)
const jwt = require('jsonwebtoken');
const { q } = require('./db');
const S = require('./settings');
const { httpErr, h } = require('./web');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) console.warn('Set JWT_SECRET in production!');
const sign = u => jwt.sign({ id: u.id, email: u.email }, SECRET, { expiresIn: '30d' });

const cache = new Map(); // id -> {u, at}
const forget = id => cache.delete(Number(id));
async function loadUser(id) {
  const c = cache.get(id);
  if (c && Date.now() - c.at < 10000) return c.u;
  const u = (await q('select id,email,name,role,status,avatar from users where id=$1', [id])).rows[0] || null;
  cache.set(id, { u, at: Date.now() });
  return u;
}
const auth = h(async (req, res, next) => {
  let t; try { t = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET); } catch { throw httpErr(401, 'Please log in'); }
  const u = await loadUser(t.id);
  if (!u) throw httpErr(401, 'Please log in');
  if (u.status !== 'active') throw httpErr(403, 'Your account is suspended. Contact support.');
  if (u.role !== 'admin' && (await S.site('general')).maintenance) throw httpErr(503, 'We are doing maintenance. Back shortly.');
  req.user = u; next();
});
const adminOnly = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin only' });
module.exports = { sign, auth, adminOnly, forget, SECRET };
