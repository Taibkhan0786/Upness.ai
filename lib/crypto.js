const c = require('crypto');
const key = () => c.createHash('sha256')
  .update(process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'dev-secret-change-me').digest();
exports.enc = t => {
  const iv = c.randomBytes(12);
  const ci = c.createCipheriv('aes-256-gcm', key(), iv);
  const e = Buffer.concat([ci.update(String(t), 'utf8'), ci.final()]);
  return 'v1:' + [iv, ci.getAuthTag(), e].map(b => b.toString('base64')).join(':');
};
exports.dec = s => {
  if (!s || !String(s).startsWith('v1:')) return s || '';
  try {
    const [iv, tag, e] = s.slice(3).split(':').map(x => Buffer.from(x, 'base64'));
    const d = c.createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(e), d.final()]).toString('utf8');
  } catch { return ''; }
};
