const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'prommammorpg.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 1000,
  is_admin INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#4dabf7',
  last_daily TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'โรงเรียน',
  price INTEGER NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🎁',
  image TEXT,
  stock INTEGER NOT NULL DEFAULT -1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  equipped INTEGER NOT NULL DEFAULT 0,
  acquired_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_id INTEGER NOT NULL UNIQUE REFERENCES inventory(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_inv_user ON inventory(user_id);
`);

const SAMPLE_ITEMS = [
  ['ดินสอทองคำ', 'เขียนแล้วได้เกรด 4 (มั้ง)', 'เครื่องเขียน', 150, '✏️'],
  ['กระเป๋านักเรียน', 'กระเป๋าคู่ใจเด็กพรหมฯ', 'โรงเรียน', 300, '🎒'],
  ['หนังสือเรียนเล่มหนา', 'อ่านจบ = เทพ', 'โรงเรียน', 200, '📚'],
  ['ลูกฟุตบอล', 'ไว้เตะที่สนามหน้าโรงเรียน', 'กีฬา', 250, '⚽'],
  ['แว่นเท่', 'ใส่แล้วดูฉลาดขึ้น 200%', 'แฟชั่น', 400, '🕶️'],
  ['แมวประจำโรงเรียน', 'สัตว์เลี้ยงสุดน่ารัก', 'สัตว์เลี้ยง', 800, '🐱'],
  ['ถ้วยรางวัลกีฬาสี', 'แชมป์กีฬาสีประจำปี', 'รางวัล', 1500, '🏆'],
  ['มงกุฎดาวโรงเรียน', 'สำหรับคนที่เฉิดฉายที่สุด', 'พิเศษ', 5000, '👑'],
];

function seed() {
  const username = process.env.ADMIN_USERNAME || 'Adminpb01';
  const password = process.env.ADMIN_PASSWORD;
  const admin = db.prepare('SELECT id FROM users WHERE username = ?').get(username);

  if (password) {
    const hash = bcrypt.hashSync(password, 10);
    if (admin) {
      db.prepare('UPDATE users SET password_hash = ?, is_admin = 1 WHERE id = ?').run(hash, admin.id);
    } else {
      db.prepare(`INSERT INTO users (username, display_name, password_hash, is_admin, coins, color)
                  VALUES (?, 'แอดมินพรหม', ?, 1, 999999, '#ffd166')`).run(username, hash);
    }
  } else if (!admin) {
    console.warn('⚠️  ยังไม่ได้ตั้ง ADMIN_PASSWORD ในไฟล์ .env จึงยังไม่มีบัญชีแอดมิน');
  }

  const count = db.prepare('SELECT COUNT(*) AS c FROM items').get().c;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO items (name, description, category, price, emoji) VALUES (?,?,?,?,?)');
    db.transaction(() => SAMPLE_ITEMS.forEach(s => ins.run(...s)))();
  }
}

module.exports = { db, DATA_DIR, seed };
