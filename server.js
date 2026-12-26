require('dotenv').config();
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const session = require('express-session');
const SqliteStore = require('better-sqlite3-session-store')(session);
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { Server } = require('socket.io');
const { db, DATA_DIR, seed } = require('./db');
const MAP = require('./public/js/map-data');

seed();

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

if (IS_PROD) app.set('trust proxy', 1);
if (!process.env.SESSION_SECRET) console.warn('⚠️  ยังไม่ได้ตั้ง SESSION_SECRET');

// ---------- เซสชัน ----------
const sessionMiddleware = session({
  store: new SqliteStore({ client: db, expired: { clear: true, intervalMs: 15 * 60 * 1000 } }),
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: IS_PROD, maxAge: 7 * 24 * 3600 * 1000 },
});
app.use(express.json({ limit: '50kb' }));
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);

// ---------- อัปโหลดรูป ----------
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MIME_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) =>
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${MIME_EXT[file.mimetype]}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, Boolean(MIME_EXT[file.mimetype])),
});
const uploadImage = (req, res, next) =>
  upload.single('image')(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'รูปใหญ่เกิน 2MB' : 'อัปโหลดรูปไม่สำเร็จ' });
    next();
  });
const removeImage = name => { if (name) fs.unlink(path.join(UPLOAD_DIR, path.basename(name)), () => {}); };

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------- ตัวช่วย ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (s, m) => { throw new HttpError(s, m); };
const handle = fn => (req, res) => {
  try { fn(req, res); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง' });
  }
};
const toId = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) fail(400, 'ข้อมูลไม่ถูกต้อง'); return n; };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

const getUser = id => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const equippedStmt = db.prepare(`SELECT i.id AS item_id, i.name, i.emoji, i.image FROM inventory inv
  JOIN items i ON i.id = inv.item_id WHERE inv.user_id = ? AND inv.equipped = 1 LIMIT 1`);
const getEquipped = uid => equippedStmt.get(uid) || null;
const publicUser = u => ({
  id: u.id, username: u.username, display_name: u.display_name, coins: u.coins,
  is_admin: !!u.is_admin, color: u.color, canClaimDaily: u.last_daily !== today(),
});

function requireAuth(req, res, next) {
  const u = req.session.userId && getUser(req.session.userId);
  if (!u) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' });
  req.user = u; next();
}
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'สำหรับแอดมินเท่านั้น' });
    next();
  });
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'ลองหลายครั้งเกินไป กรุณารอสักครู่' },
});
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac'];

// ---------- สมัคร / ล็อกอิน ----------
app.post('/api/register', authLimiter, handle((req, res) => {
  const { username, password, displayName } = req.body || {};
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) fail(400, 'ชื่อผู้ใช้ต้องเป็น a-z, 0-9 หรือ _ ยาว 3-20 ตัว');
  if (typeof password !== 'string' || password.length < 6 || password.length > 100) fail(400, 'รหัสผ่านต้องยาว 6 ตัวขึ้นไป');
  const name = (typeof displayName === 'string' && displayName.trim()) ? displayName.trim().slice(0, 20) : username;
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'ชื่อผู้ใช้นี้ถูกใช้แล้ว');
  const info = db.prepare('INSERT INTO users (username, display_name, password_hash, color) VALUES (?,?,?,?)')
    .run(username, name, bcrypt.hashSync(password, 10), COLORS[Math.floor(Math.random() * COLORS.length)]);
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'สร้างเซสชันไม่สำเร็จ' });
    req.session.userId = Number(info.lastInsertRowid);
    res.json({ ok: true });
  });
}));

app.post('/api/login', authLimiter, handle((req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') fail(400, 'กรอกข้อมูลให้ครบ');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!u || !bcrypt.compareSync(password, u.password_hash)) fail(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'สร้างเซสชันไม่สำเร็จ' });
    req.session.userId = u.id;
    res.json({ ok: true, isAdmin: !!u.is_admin });
  });
}));

app.post('/api/logout', (req, res) => {
  const uid = req.session.userId;
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    if (uid) io.in('user:' + uid).disconnectSockets(true);
    res.json({ ok: true });
  });
});

app.get('/api/me', requireAuth, (req, res) =>
  res.json({ user: publicUser(req.user), equipped: getEquipped(req.user.id) }));

app.post('/api/daily', requireAuth, handle((req, res) => {
  if (req.user.last_daily === today()) fail(400, 'วันนี้รับไปแล้ว พรุ่งนี้มาใหม่นะ');
  db.prepare('UPDATE users SET coins = coins + 100, last_daily = ? WHERE id = ?').run(today(), req.user.id);
  res.json({ ok: true, reward: 100 });
}));

// ---------- ร้านค้า ----------
app.get('/api/items', requireAuth, (req, res) =>
  res.json({ items: db.prepare('SELECT * FROM items WHERE active = 1 ORDER BY id DESC').all() }));

const buyFromShop = db.transaction((uid, itemId) => {
  const item = db.prepare('SELECT * FROM items WHERE id = ? AND active = 1').get(itemId);
  if (!item) fail(404, 'ไม่พบไอเทมนี้');
  if (item.stock === 0) fail(400, 'ไอเทมหมดแล้ว');
  if (getUser(uid).coins < item.price) fail(400, 'เหรียญไม่พอ');
  db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(item.price, uid);
  if (item.stock > 0) db.prepare('UPDATE items SET stock = stock - 1 WHERE id = ?').run(itemId);
  db.prepare('INSERT INTO inventory (user_id, item_id) VALUES (?, ?)').run(uid, itemId);
});
app.post('/api/shop/buy', requireAuth, handle((req, res) => {
  buyFromShop(req.user.id, toId(req.body?.itemId));
  res.json({ ok: true });
}));

// ---------- กระเป๋า ----------
const getOwnInv = (invId, uid) => db.prepare(`SELECT inv.*, i.price, i.name, l.id AS listing_id FROM inventory inv
  JOIN items i ON i.id = inv.item_id LEFT JOIN listings l ON l.inventory_id = inv.id
  WHERE inv.id = ? AND inv.user_id = ?`).get(invId, uid);

app.get('/api/inventory', requireAuth, (req, res) => {
  const items = db.prepare(`SELECT inv.id, inv.equipped, inv.item_id, i.name, i.emoji, i.image, i.category,
    i.price, i.description, l.id AS listing_id, l.price AS listing_price
    FROM inventory inv JOIN items i ON i.id = inv.item_id LEFT JOIN listings l ON l.inventory_id = inv.id
    WHERE inv.user_id = ? ORDER BY inv.id DESC`).all(req.user.id);
  res.json({ items });
});

app.post('/api/inventory/:id/equip', requireAuth, handle((req, res) => {
  const uid = req.user.id;
  const inv = getOwnInv(toId(req.params.id), uid);
  if (!inv) fail(404, 'ไม่พบไอเทม');
  if (inv.listing_id) fail(400, 'ไอเทมนี้วางขายอยู่');
  db.transaction(() => {
    db.prepare('UPDATE inventory SET equipped = 0 WHERE user_id = ?').run(uid);
    if (!inv.equipped) db.prepare('UPDATE inventory SET equipped = 1 WHERE id = ?').run(inv.id);
  })();
  refreshPlayer(uid);
  res.json({ ok: true, equipped: !inv.equipped });
}));

app.post('/api/inventory/:id/sell', requireAuth, handle((req, res) => {
  const uid = req.user.id;
  const inv = getOwnInv(toId(req.params.id), uid);
  if (!inv) fail(404, 'ไม่พบไอเทม');
  if (inv.listing_id) fail(400, 'ยกเลิกการวางขายในตลาดก่อน');
  const refund = Math.floor(inv.price / 2);
  db.transaction(() => {
    db.prepare('DELETE FROM inventory WHERE id = ?').run(inv.id);
    db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(refund, uid);
  })();
  if (inv.equipped) refreshPlayer(uid);
  res.json({ ok: true, refund });
}));

// ---------- ตลาดนักเรียน ----------
app.get('/api/market', requireAuth, (req, res) => {
  const listings = db.prepare(`SELECT l.id, l.price, l.seller_id, u.display_name AS seller,
    i.name, i.emoji, i.image, i.category, i.description, i.price AS shop_price
    FROM listings l JOIN inventory inv ON inv.id = l.inventory_id JOIN items i ON i.id = inv.item_id
    JOIN users u ON u.id = l.seller_id ORDER BY l.id DESC LIMIT 200`).all();
  res.json({ listings });
});

app.post('/api/market', requireAuth, handle((req, res) => {
  const uid = req.user.id;
  const price = Number(req.body?.price);
  if (!Number.isInteger(price) || price < 1 || price > 10000000) fail(400, 'ราคาต้องเป็นจำนวนเต็ม 1 - 10,000,000');
  const inv = getOwnInv(toId(req.body?.inventoryId), uid);
  if (!inv) fail(404, 'ไม่พบไอเทม');
  if (inv.listing_id) fail(400, 'ไอเทมนี้วางขายอยู่แล้ว');
  db.transaction(() => {
    db.prepare('UPDATE inventory SET equipped = 0 WHERE id = ?').run(inv.id);
    db.prepare('INSERT INTO listings (inventory_id, seller_id, price) VALUES (?,?,?)').run(inv.id, uid, price);
  })();
  if (inv.equipped) refreshPlayer(uid);
  res.json({ ok: true });
}));

app.delete('/api/market/:id', requireAuth, handle((req, res) => {
  const info = db.prepare('DELETE FROM listings WHERE id = ? AND seller_id = ?').run(toId(req.params.id), req.user.id);
  if (!info.changes) fail(404, 'ไม่พบรายการขาย');
  res.json({ ok: true });
}));

const buyListing = db.transaction((buyerId, listingId) => {
  const l = db.prepare(`SELECT l.*, i.name FROM listings l JOIN inventory inv ON inv.id = l.inventory_id
    JOIN items i ON i.id = inv.item_id WHERE l.id = ?`).get(listingId);
  if (!l) fail(404, 'รายการนี้ถูกขายไปแล้ว');
  if (l.seller_id === buyerId) fail(400, 'ซื้อของตัวเองไม่ได้');
  if (getUser(buyerId).coins < l.price) fail(400, 'เหรียญไม่พอ');
  db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(l.price, buyerId);
  db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(l.price, l.seller_id);
  db.prepare('UPDATE inventory SET user_id = ?, equipped = 0 WHERE id = ?').run(buyerId, l.inventory_id);
  db.prepare('DELETE FROM listings WHERE id = ?').run(l.id);
  return l;
});
app.post('/api/market/:id/buy', requireAuth, handle((req, res) => {
  const l = buyListing(req.user.id, toId(req.params.id));
  notify(l.seller_id, `🎉 ${req.user.display_name} ซื้อ "${l.name}" ของคุณแล้ว +${l.price} เหรียญ`);
  res.json({ ok: true });
}));

// ---------- แอดมิน ----------
function parseItem(body) {
  const name = String(body.name || '').trim().slice(0, 40);
  if (!name) fail(400, 'กรุณาใส่ชื่อไอเทม');
  const price = parseInt(body.price, 10);
  if (!Number.isInteger(price) || price < 0 || price > 10000000) fail(400, 'ราคาไม่ถูกต้อง');
  const stock = body.stock === undefined || body.stock === '' ? -1 : parseInt(body.stock, 10);
  if (!Number.isInteger(stock) || stock < -1 || stock > 1000000) fail(400, 'จำนวนสต็อกไม่ถูกต้อง');
  return {
    name, price, stock,
    description: String(body.description || '').trim().slice(0, 200),
    category: String(body.category || '').trim().slice(0, 20) || 'ทั่วไป',
    emoji: Array.from(String(body.emoji || '').trim()).slice(0, 4).join('') || '🎁',
  };
}

app.get('/api/admin/items', requireAdmin, (req, res) => {
  const items = db.prepare(`SELECT i.*, (SELECT COUNT(*) FROM inventory WHERE item_id = i.id) AS owners
    FROM items i ORDER BY i.id DESC`).all();
  res.json({ items });
});

app.post('/api/admin/items', requireAdmin, uploadImage, handle((req, res) => {
  let data;
  try { data = parseItem(req.body); } catch (e) { removeImage(req.file?.filename); throw e; }
  const info = db.prepare(`INSERT INTO items (name, description, category, price, emoji, image, stock)
    VALUES (@name, @description, @category, @price, @emoji, @image, @stock)`)
    .run({ ...data, image: req.file ? req.file.filename : null });
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
}));

app.put('/api/admin/items/:id', requireAdmin, uploadImage, handle((req, res) => {
  let id, data;
  try { id = toId(req.params.id); data = parseItem(req.body); } catch (e) { removeImage(req.file?.filename); throw e; }
  const old = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!old) { removeImage(req.file?.filename); fail(404, 'ไม่พบไอเทม'); }
  const image = req.file ? req.file.filename : old.image;
  db.prepare(`UPDATE items SET name=@name, description=@description, category=@category, price=@price,
    emoji=@emoji, image=@image, stock=@stock WHERE id=@id`).run({ ...data, image, id });
  if (req.file) removeImage(old.image);
  refreshAllPlayers();
  res.json({ ok: true });
}));

app.post('/api/admin/items/:id/toggle', requireAdmin, handle((req, res) => {
  const info = db.prepare('UPDATE items SET active = 1 - active WHERE id = ?').run(toId(req.params.id));
  if (!info.changes) fail(404, 'ไม่พบไอเทม');
  res.json({ ok: true });
}));

app.delete('/api/admin/items/:id', requireAdmin, handle((req, res) => {
  const id = toId(req.params.id);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!item) fail(404, 'ไม่พบไอเทม');
  const owners = db.prepare('SELECT COUNT(*) AS c FROM inventory WHERE item_id = ?').get(id).c;
  if (owners > 0) {
    db.prepare('UPDATE items SET active = 0 WHERE id = ?').run(id);
    return res.json({ ok: true, hidden: true });
  }
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  removeImage(item.image);
  res.json({ ok: true });
}));

app.get('/api/admin/users', requireAdmin, (req, res) => {
  const users = db.prepare(`SELECT u.id, u.username, u.display_name, u.coins, u.is_admin, u.created_at,
    (SELECT COUNT(*) FROM inventory WHERE user_id = u.id) AS items FROM users u ORDER BY u.id DESC LIMIT 1000`).all();
  res.json({ users });
});

app.post('/api/admin/users/:id/coins', requireAdmin, handle((req, res) => {
  const id = toId(req.params.id);
  const amount = Number(req.body?.amount);
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 10000000) fail(400, 'จำนวนเหรียญไม่ถูกต้อง');
  const info = db.prepare('UPDATE users SET coins = MAX(0, coins + ?) WHERE id = ?').run(amount, id);
  if (!info.changes) fail(404, 'ไม่พบผู้เล่น');
  notify(id, amount > 0 ? `🪙 แอดมินมอบเหรียญให้คุณ ${amount} เหรียญ!` : `แอดมินปรับลดเหรียญของคุณ ${-amount} เหรียญ`);
  res.json({ ok: true });
}));

app.delete('/api/admin/users/:id', requireAdmin, handle((req, res) => {
  const id = toId(req.params.id);
  const u = getUser(id);
  if (!u) fail(404, 'ไม่พบผู้เล่น');
  if (u.is_admin) fail(400, 'ลบบัญชีแอดมินไม่ได้');
  io.in('user:' + id).disconnectSockets(true);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
}));

// ---------- เรียลไทม์: เดินอวด + แชท ----------
const players = new Map();   // socket.id -> ข้อมูลผู้เล่น
const lastPos = new Map();   // userId -> ตำแหน่งล่าสุด
const payload = p => ({ id: p.id, name: p.name, color: p.color, isAdmin: p.isAdmin, x: p.x, y: p.y, dir: p.dir, equipped: p.equipped });
const notify = (uid, text) => io.to('user:' + uid).emit('notify', { text });

function refreshPlayer(uid) {
  const u = getUser(uid);
  if (!u) return;
  for (const p of players.values()) {
    if (p.userId !== uid) continue;
    p.name = u.display_name; p.color = u.color; p.equipped = getEquipped(uid);
    io.emit('player:update', payload(p));
  }
}
function refreshAllPlayers() {
  new Set([...players.values()].map(p => p.userId)).forEach(refreshPlayer);
}

io.on('connection', socket => {
  const uid = socket.request.session?.userId;
  const user = uid && getUser(uid);
  if (!user) return socket.disconnect(true);

  io.in('user:' + uid).disconnectSockets(true); // เล่นได้ทีละหน้าต่าง
  socket.join('user:' + uid);

  const pos = lastPos.get(uid) || MAP.spawn;
  const player = {
    id: socket.id, userId: uid, name: user.display_name, color: user.color, isAdmin: !!user.is_admin,
    x: pos.x, y: pos.y, dir: 'down', equipped: getEquipped(uid), lastChat: 0,
  };
  players.set(socket.id, player);
  socket.emit('init', { selfId: socket.id, players: [...players.values()].map(payload) });
  socket.broadcast.emit('player:join', payload(player));

  socket.on('move', d => {
    if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return;
    const x = Math.max(0, Math.min(MAP.width, Math.round(d.x)));
    const y = Math.max(0, Math.min(MAP.height, Math.round(d.y)));
    if (Math.hypot(x - player.x, y - player.y) > 120) return socket.emit('move:correct', { x: player.x, y: player.y });
    player.x = x; player.y = y;
    player.dir = ['up', 'down', 'left', 'right'].includes(d.dir) ? d.dir : 'down';
    socket.broadcast.volatile.emit('player:move', { id: socket.id, x, y, dir: player.dir });
  });

  socket.on('chat', text => {
    if (typeof text !== 'string') return;
    const msg = text.trim().slice(0, 120);
    const now = Date.now();
    if (!msg || now - player.lastChat < 1000) return;
    player.lastChat = now;
    io.emit('chat', { id: socket.id, name: player.name, isAdmin: player.isAdmin, text: msg });
  });

  socket.on('disconnect', () => {
    lastPos.set(uid, { x: player.x, y: player.y });
    players.delete(socket.id);
    io.emit('player:leave', socket.id);
  });
});

server.listen(PORT, () => console.log(`🎮 PROMMAMMORPG พร้อมแล้วที่ http://localhost:${PORT}`));
