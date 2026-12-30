const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const BASE = process.env.RENDER_EXTERNAL_URL || process.env.BASE_URL || `http://localhost:${PORT}`;
const LIMIT = 20 * 60 * 1000;
const INVITES = Number(process.env.INVITES || 0);
const ROOT = __dirname;

const accountsCsv = process.env.ACCOUNTS_CSV || fs.readFileSync(path.join(ROOT, 'accounts.csv'), 'utf8');
const accounts = accountsCsv.trim().split(/\r?\n/).slice(1)
  .map(line => {
    const i = line.indexOf(',');
    return { name: line.slice(0, i).trim(), password: line.slice(i + 1).trim() };
  })
  .filter(account => account.name && account.password);

const dataDir = process.env.DATA_DIR || ROOT;
fs.mkdirSync(dataDir, { recursive: true });
const dataPath = path.join(dataDir, 'data.json');
const db = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : {};
const save = () => fs.writeFileSync(dataPath, JSON.stringify(db, null, 2));
const wanted = INVITES || accounts.length;
while (Object.keys(db).length < wanted) db[crypto.randomBytes(12).toString('hex')] = {};
save();

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/assets', express.static(path.join(ROOT, 'public')));

app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

function adminAuth(req, res, next) {
  const expectedUser = process.env.ADMIN_USER || 'admin';
  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedPassword) return res.status(503).send('Admin access is not configured. Set ADMIN_PASSWORD in the service environment.');

  const header = req.get('authorization') || '';
  const match = header.match(/^Basic\s+(.+)$/i);
  let suppliedUser = '', suppliedPassword = '';
  if (match) {
    try {
      const decoded = Buffer.from(match[1], 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      if (separator !== -1) {
        suppliedUser = decoded.slice(0, separator);
        suppliedPassword = decoded.slice(separator + 1);
      }
    } catch {}
  }

  const same = (left, right) => {
    const a = Buffer.from(left), b = Buffer.from(right);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  if (same(suppliedUser, expectedUser) && same(suppliedPassword, expectedPassword)) return next();
  res.set('WWW-Authenticate', 'Basic realm="Timed Access admin", charset="UTF-8"');
  return res.status(401).send('Sign in to view invite status.');
}

app.get('/admin', adminAuth, (req, res) => {
  const rows = Object.entries(db).map(([token, inv], index) => {
    const expired = inv.start && Date.now() - inv.start >= LIMIT;
    const status = expired ? 'Expired' : inv.account ? 'Account selected' : inv.start ? 'Started' : 'Unused';
    const link = `${BASE}/t/${token}`;
    const started = inv.start ? new Date(inv.start).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '-';
    return `<tr><td>${index + 1}</td><td><a href="${escapeHtml(link)}">${escapeHtml(token)}</a></td><td>${status}</td><td>${inv.account ? escapeHtml(inv.account) : '-'}</td><td>${started}</td></tr>`;
  }).join('');
  const startedCount = Object.values(db).filter(inv => inv.start).length;
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invite status · Timed Access</title><style>
    body{font:15px/1.5 system-ui,sans-serif;margin:36px auto;padding:0 18px;max-width:1000px;color:#203128;background:#f4f6f2}h1{font-size:28px;margin-bottom:6px}.sub{color:#64736a;margin:0 0 24px}.box{background:#fff;border:1px solid #e1e8df;border-radius:16px;padding:22px;overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:12px 10px;border-bottom:1px solid #edf0ec;white-space:nowrap}th{font-size:12px;color:#708075}a{color:#276c4b}small{color:#64736a}
  </style></head><body><h1>Invite status</h1><p class="sub">${startedCount} of ${Object.keys(db).length} links started. Passwords are not shown here.</p><section class="box"><table><thead><tr><th>#</th><th>Invite token</th><th>Status</th><th>Account</th><th>Started (UTC)</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No invite links are available.</td></tr>'}</tbody></table></section><p><small>Refresh this page to see the latest status.</small></p></body></html>`);
});

app.use(['/t/:token', '/api/t/:token'], (req, res, next) => {
  const inv = Object.hasOwn(db, req.params.token) && db[req.params.token];
  if (!inv) return res.status(404).sendFile(path.join(ROOT, 'public', 'unavailable.html'));
  if (inv.start && Date.now() - inv.start >= LIMIT)
    return res.status(403).sendFile(path.join(ROOT, 'public', 'expired.html'));
  req.inv = inv;
  next();
});

app.get('/t/:token', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

app.get('/api/t/:token', (req, res) => {
  const { inv } = req;
  const taken = new Set(Object.values(db).map(value => value.account).filter(Boolean));
  const mine = accounts.find(account => account.name === inv.account);
  const left = inv.start ? Math.max(0, inv.start + LIMIT - Date.now()) : LIMIT;
  res.json({
    started: Boolean(inv.start),
    remainingMs: left,
    assigned: mine || null,
    accounts: inv.start && !mine ? accounts.filter(account => !taken.has(account.name)).map(account => account.name) : []
  });
});

app.post('/t/:token/start', (req, res) => {
  if (!req.inv.start) { req.inv.start = Date.now(); save(); }
  res.redirect(`/t/${req.params.token}`);
});

app.post('/t/:token/pick', (req, res) => {
  const { name } = req.body;
  const free = accounts.some(account => account.name === name) && !Object.values(db).some(value => value.account === name);
  if (req.inv.start && !req.inv.account && free) { req.inv.account = name; save(); }
  res.redirect(`/t/${req.params.token}`);
});

app.listen(PORT, () => {
  console.log('Send one link to each person:');
  Object.keys(db).forEach((token, i) => console.log(`${i + 1}. ${BASE}/t/${token}`));
});
