// Small shared HTTP helpers
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(e => {
  console.error(req.method, req.path, e.message);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
});
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();
const limit = (key, max, ms) => (req, res, next) => {
  const k = key + req.ip, now = Date.now(), a = (hits.get(k) || []).filter(t => now - t < ms);
  if (a.length >= max) return res.status(429).json({ error: 'Too many requests. Try later.' });
  a.push(now); hits.set(k, a); next();
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const baseUrl = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
module.exports = { httpErr, h, limit, esc, baseUrl };
