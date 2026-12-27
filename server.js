const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', 1);

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECRET = process.env.SECRET_KEY || 'prommammorpg-change-this-secret';
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const DB_FILE = path.join(DATA_DIR, 'db.json');
const OLD_USERS_FILE = path.join(DATA_DIR, 'users.json');
const DAY = 24 * 60 * 60 * 1000;
const RESERVED = ['__proto__', 'constructor', 'prototype'];

const DEFAULT_ITEMS = {
    potion_s:      { name: 'ยาฟื้นพลัง (เล็ก)', type: 'potion', heal: 50,  price: 20,  level: 1 },
    potion_l:      { name: 'ยาฟื้นพลัง (ใหญ่)', type: 'potion', heal: 150, price: 60,  level: 1 },
    sword_wood:    { name: 'ดาบไม้',          type: 'weapon', atk: 3,    price: 50,  level: 1 },
    sword_iron:    { name: 'ดาบเหล็ก',        type: 'weapon', atk: 8,    price: 200, level: 5 },
    sword_mythril: { name: 'ดาบมิธริล',       type: 'weapon', atk: 18,   price: 800, level: 12 },
    armor_leather: { name: 'เสื้อหนัง',        type: 'armor',  def: 2,    price: 40,  level: 1 },
    armor_chain:   { name: 'เกราะโซ่',        type: 'armor',  def: 6,    price: 180, level: 5 },
    armor_plate:   { name: 'เกราะเหล็กกล้า',  type: 'armor',  def: 14,   price: 700, level: 12 }
};

// เปลี่ยนเป็นธีมผืนป่า
const AREAS = {
    forest_edge: { name: 'ป่าชายขอบ', minLevel: 1, monsters: [
        { name: 'สไลม์ป่า', hp: 30, atk: 8, def: 1, exp: 10, gold: [5, 10] },
        { name: 'หมาป่าเดียวดาย', hp: 45, atk: 11, def: 2, exp: 15, gold: [8, 14] }
    ]},
    deep_woods: { name: 'ป่าลึกทึบ', minLevel: 5, monsters: [
        { name: 'ก็อบลินนักรบ', hp: 85, atk: 20, def: 5, exp: 35, gold: [18, 30] },
        { name: 'ต้นไม้ปีศาจ', hp: 100, atk: 18, def: 8, exp: 40, gold: [20, 35] }
    ]},
    ancient_forest: { name: 'ป่าโบราณ', minLevel: 10, monsters: [
        { name: 'ออร์คล่าเนื้อ', hp: 180, atk: 35, def: 12, exp: 100, gold: [55, 90] },
        { name: 'ภูตพฤกษา', hp: 150, atk: 40, def: 10, exp: 110, gold: [60, 100] }
    ]},
    dragon_lair: { name: 'หุบเขามังกรพงไพร', minLevel: 18, monsters: [
        { name: 'ราชสีห์เพลิง', hp: 350, atk: 60, def: 20, exp: 250, gold: [140, 220] },
        { name: 'มังกรพงไพร (บอส)', hp: 800, atk: 80, def: 30, exp: 600, gold: [450, 750] }
    ]}
};

const DEFAULT_PLAYER = {
    role: 'player', level: 1, exp: 0, hp: 100, maxHp: 100, baseAtk: 10, baseDef: 5, gold: 100,
    inventory: { potion_s: 3 }, equipment: { weapon: null, armor: null },
    wins: 0, losses: 0, banned: false, lastDaily: 0, lastBattle: 0
};

fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { users: {}, items: {}, market: [], nextListingId: 1 };

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const clone = (v) => JSON.parse(JSON.stringify(v));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const expToNext = (level) => level * 50;
const fail = (res, code, message) => res.status(code).json({ success: false, message });
const getItem = (id) => (typeof id === 'string' && has(db.items, id) ? db.items[id] : null);
const getArea = (id) => (typeof id === 'string' && has(AREAS, id) ? AREAS[id] : null);
const findUser = (name) => {
    const key = String(name || '').trim().toLowerCase();
    return key && has(db.users, key) ? db.users[key] : null;
};

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function checkPassword(password, user) {
    if (!user.salt || !user.passwordHash) return false;
    const { hash } = hashPassword(password, user.salt);
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.passwordHash, 'hex'));
}

function signToken(key) {
    const payload = Buffer.from(JSON.stringify({ u: key, exp: Date.now() + 7 * DAY })).toString('base64url');
    const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
    return payload + '.' + sig;
}
function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        return data.exp > Date.now() ? data.u : null;
    } catch { return null; }
}

function saveDB() {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
}

function createUser(username, displayname, password) {
    const { salt, hash } = hashPassword(password);
    const user = { ...clone(DEFAULT_PLAYER), username, displayname, salt, passwordHash: hash, createdAt: new Date().toISOString() };
    if (username.toLowerCase() === ADMIN_USERNAME) user.role = 'admin';
    return user;
}

function normalizeUser(u) {
    for (const [k, v] of Object.entries(DEFAULT_PLAYER)) {
        if (u[k] === undefined || (u[k] === null && typeof v === 'object' && v !== null)) u[k] = clone(v);
    }
    if (u.username.toLowerCase() === ADMIN_USERNAME) u.role = 'admin';
}

function loadDB() {
    try {
        if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (err) { db = {}; }
    if (!db || typeof db !== 'object') db = {};
    if (!db.users || typeof db.users !== 'object') db.users = {};
    if (!db.items || typeof db.items !== 'object' || Object.keys(db.items).length === 0) db.items = clone(DEFAULT_ITEMS);
    Object.values(db.users).forEach(normalizeUser);
    saveDB();
}
loadDB();

function getStats(user) {
    const w = getItem(user.equipment.weapon);
    const a = getItem(user.equipment.armor);
    return { atk: user.baseAtk + (w ? w.atk || 0 : 0), def: user.baseDef + (a ? a.def || 0 : 0) };
}
function publicUser(user) {
    const { salt, passwordHash, ...rest } = user;
    return {
        ...rest, ...getStats(user),
        expToNext: expToNext(user.level),
        isAdmin: user.role === 'admin',
        restCost: user.level * 5,
        dailyReady: Date.now() - user.lastDaily >= DAY
    };
}
function addItem(user, id, n = 1) { user.inventory[id] = (user.inventory[id] || 0) + n; }
function removeItem(user, id, n = 1) {
    user.inventory[id] -= n;
    if (user.inventory[id] <= 0) delete user.inventory[id];
}

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const user = findUser(verifyToken(token));
    if (!user) return fail(res, 401, 'เซสชันหมดอายุ');
    if (user.banned) return res.status(403).json({ success: false, message: 'ถูกแบน' });
    req.user = user;
    next();
}

app.post('/api/register', (req, res) => {
    const username = String(req.body.username || '').trim();
    const displayname = String(req.body.displayname || '').trim() || username;
    const password = String(req.body.password || '');
    const key = username.toLowerCase();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return fail(res, 400, 'ชื่อผู้ใช้ไม่ถูกต้อง');
    if (has(db.users, key)) return fail(res, 400, 'ชื่อนี้ถูกใช้แล้ว');
    const user = createUser(username, displayname, password);
    db.users[key] = user;
    saveDB();
    res.json({ success: true, token: signToken(key), user: publicUser(user) });
});

app.post('/api/login', (req, res) => {
    const key = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = findUser(key);
    if (!user || !checkPassword(password, user)) return fail(res, 400, 'รหัสผ่านไม่ถูกต้อง');
    res.json({ success: true, token: signToken(key), user: publicUser(user) });
});

app.get('/api/me', auth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));
app.get('/api/game-data', (req, res) => res.json({ success: true, items: db.items, areas: AREAS }));

// ระบบต่อสู้กับมอนสเตอร์บนป่า
app.post('/api/battle', auth, (req, res) => {
    const user = req.user;
    const area = getArea(req.body.area);
    const skill = req.body.skill || 'normal';
    if (!area) return fail(res, 400, 'ไม่พบพื้นที่');
    if (user.level < area.minLevel) return fail(res, 400, `ต้องเลเวล ${area.minLevel} ขึ้นไป`);

    const base = area.monsters[rand(0, area.monsters.length - 1)];
    const mon = { name: base.name, hp: base.hp, atk: base.atk, def: base.def };
    const { atk, def } = getStats(user);
    const log = [`⚔️ เผชิญหน้ากับ ${mon.name} (HP ${mon.hp})!`];

    let mult = skill === 'fireball' ? 2.3 : (skill === 'heavy' ? 1.5 : 1);
    log.push(`คุณใช้ ${skill === 'fireball' ? '🔮 ลูกไฟเวทมนตร์' : (skill === 'heavy' ? '🗡️ ฟันหนัก' : '⚔️ โจมตีปกติ')}!`);

    for (let r = 1; r <= 25 && user.hp > 0 && mon.hp > 0; r++) {
        let dmg = Math.max(1, Math.floor((atk * mult) - mon.def + rand(-2, 3)));
        mon.hp = Math.max(0, mon.hp - dmg);
        log.push(`โจมตีสร้าง ${dmg} ดาเมจ → ${mon.name} เหลือ ${mon.hp} HP`);
        mult = 1; // รอบถัดไปปกติ
        if (mon.hp <= 0) break;

        let mdmg = Math.max(1, mon.atk - def + rand(-2, 3));
        user.hp = Math.max(0, user.hp - mdmg);
        log.push(`${mon.name} โต้กลับ ${mdmg} ดาเมจ → คุณเหลือ ${user.hp} HP`);
    }

    let result;
    if (mon.hp <= 0) {
        const gold = rand(base.gold[0], base.gold[1]);
        user.gold += gold;
        user.exp += base.exp;
        user.wins++;
        log.push(`🎉 ชนะ! ได้รับ ${base.exp} EXP และ ${gold} ทอง`);
        while (user.exp >= expToNext(user.level)) {
            user.exp -= expToNext(user.level);
            user.level++;
            user.maxHp += 20; user.baseAtk += 3; user.baseDef += 2;
            user.hp = user.maxHp;
            log.push(`⭐ เลเวลอัป! ตอนนี้เลเวล ${user.level}`);
        }
        result = 'win';
    } else {
        user.hp = 1;
        user.losses++;
        log.push(`💀 พ่ายแพ้หนีรอดมาได้...`);
        result = 'lose';
    }
    saveDB();
    res.json({ success: true, result, log, user: publicUser(user) });
});

app.post('/api/rest', auth, (req, res) => {
    const user = req.user;
    user.hp = user.maxHp;
    saveDB();
    res.json({ success: true, message: 'พักฟื้น HP เต็มแล้ว', user: publicUser(user) });
});

app.get('/game', (req, res) => res.sendFile(path.join(__dirname, 'public', 'game.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
