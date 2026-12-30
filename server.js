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
