const jwt = require('jsonwebtoken');
const { q } = require('./db');
const S = require('./settings');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(e => {
  console.error(req.method, req.originalUrl, e.message);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
});
const sign = u => jwt.sign({ id: u.id }, SECRET, { expiresIn: '30d' });

const ucache = new Map();
const invalidateUser = id => ucache.delete(id);
async function getUser(id) {
  const c = ucache.get(id);
  if (c && Date.now() - c.t < 10000) return c.u;
  const u = (await q('select id,email,name,role,status,avatar,google_sub is not null as google from users where id=$1', [id])).rows[0] || null;
  ucache.set(id, { u, t: Date.now() });
  return u;
}

const auth = h(async (req, res, next) => {
  let p;
  try { p = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET); } catch { throw httpErr(401, 'Please log in'); }
  const u = await getUser(p.id);
  if (!u) throw httpErr(401, 'Please log in');
  if (u.status !== 'active') throw httpErr(403, 'Your account is suspended. Please contact support.');
  if (u.role !== 'admin' && (await S.config()).features.maintenance) throw httpErr(503, 'Upness is under maintenance. Back soon.');
  req.user = u; next();
});
const requireAdmin = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access only' });

module.exports = { SECRET, httpErr, h, sign, auth, requireAdmin, invalidateUser };
