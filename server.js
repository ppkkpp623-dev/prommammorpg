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
const MARKET_FEE = 0.05;
const MAX_LISTINGS = 10;
const ITEM_TYPES = ['potion', 'weapon', 'armor'];
const STAT_OF = { potion: 'heal', weapon: 'atk', armor: 'def' };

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

const AREAS = {
    classroom: { name: 'ห้องเรียน', minLevel: 1, monsters: [
        { name: 'การบ้านกองโต', hp: 30, atk: 9, def: 1, exp: 10, gold: [5, 10] },
        { name: 'ยุงห้องเรียน', hp: 45, atk: 12, def: 2, exp: 16, gold: [8, 15] }
    ]},
    canteen: { name: 'โรงอาหาร', minLevel: 5, monsters: [
        { name: 'แถวซื้อข้าวยาวเหยียด', hp: 90, atk: 22, def: 6, exp: 40, gold: [20, 35] },
        { name: 'แมวขโมยลูกชิ้น', hp: 70, atk: 25, def: 4, exp: 45, gold: [22, 40] }
    ]},
    sciencelab: { name: 'ห้องแล็บวิทยาศาสตร์', minLevel: 10, monsters: [
        { name: 'สไลม์สารเคมี', hp: 200, atk: 38, def: 14, exp: 110, gold: [60, 100] },
        { name: 'โครงกระดูกจำลองคืนชีพ', hp: 160, atk: 44, def: 10, exp: 130, gold: [70, 120] }
    ]},
    examhall: { name: 'ห้องสอบ', minLevel: 18, monsters: [
        { name: 'ข้อสอบกลางภาค', hp: 400, atk: 62, def: 24, exp: 260, gold: [150, 250] },
        { name: 'ข้อสอบปลายภาค (บอส)', hp: 900, atk: 85, def: 34, exp: 700, gold: [500, 800] }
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
const userKey = (user) => user.username.toLowerCase();
const findUser = (name) => {
    const key = String(name || '').trim().toLowerCase();
    return key && has(db.users, key) ? db.users[key] : null;
};
function toInt(v, min, max) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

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
    } catch (err) {
        db = {};
    }
    if (!db || typeof db !== 'object') db = {};
    if (!db.users || typeof db.users !== 'object') db.users = {};
    if (!db.items || typeof db.items !== 'object' || Object.keys(db.items).length === 0) db.items = clone(DEFAULT_ITEMS);
    for (const it of Object.values(db.items)) {
        if (it.inShop === undefined) it.inShop = true;
        if (!it.level) it.level = 1;
    }
    if (!Array.isArray(db.market)) db.market = [];
    if (!Number.isInteger(db.nextListingId)) db.nextListingId = db.market.reduce((m, l) => Math.max(m, l.id), 0) + 1;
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
    if (!user) return fail(res, 401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    if (user.banned) return res.status(403).json({ success: false, banned: true, message: 'บัญชีนี้ถูกระงับการใช้งาน' });
    req.user = user;
    next();
}
function adminOnly(req, res, next) {
    if (req.user.role !== 'admin') return fail(res, 403, 'เฉพาะแอดมินเท่านั้น');
    next();
}

app.post('/api/register', (req, res) => {
    const username = String(req.body.username || '').trim();
    const displayname = String(req.body.displayname || '').trim() || username;
    const password = String(req.body.password || '');
    const key = username.toLowerCase();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username) || RESERVED.includes(key))
        return fail(res, 400, 'ชื่อผู้ใช้ไม่ถูกต้อง');
    if (has(db.users, key)) return fail(res, 400, 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว');
    const user = createUser(username, displayname, password);
    db.users[key] = user;
    saveDB();
    res.json({ success: true, message: 'สมัครสมาชิกสำเร็จ', token: signToken(key), user: publicUser(user) });
});

app.post('/api/login', (req, res) => {
    const key = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = findUser(key);
    if (!user || !checkPassword(password, user)) return fail(res, 400, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    if (user.banned) return fail(res, 403, 'บัญชีนี้ถูกระงับการใช้งาน');
    res.json({ success: true, message: 'เข้าสู่ระบบสำเร็จ', token: signToken(key), user: publicUser(user) });
});

app.get('/api/me', auth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));
app.get('/api/game-data', (req, res) => res.json({ success: true, items: db.items, areas: AREAS, marketFee: MARKET_FEE }));

// ระบบต่อสู้รองรับสกิล (normal, heavy, fireball)
app.post('/api/battle', auth, (req, res) => {
    const user = req.user;
    const area = getArea(req.body.area);
    const skill = req.body.skill || 'normal';
    if (!area) return fail(res, 400, 'ไม่พบพื้นที่นี้');
    if (user.level < area.minLevel) return fail(res, 400, `ต้องเลเวล ${area.minLevel} ขึ้นไป`);
    if (user.hp <= Math.floor(user.maxHp * 0.1)) return fail(res, 400, 'HP ต่ำเกินไป กรุณาพักฟื้นก่อน');

    const base = area.monsters[rand(0, area.monsters.length - 1)];
    const mon = { name: base.name, hp: base.hp, atk: base.atk, def: base.def };
    const { atk, def } = getStats(user);
    const log = [`พบ ${mon.name} (HP ${mon.hp})!`];

    let multiplier = 1;
    let skillName = 'โจมตีปกติ';
    if (skill === 'heavy') { multiplier = 1.6; skillName = 'ฟันหนัก (Heavy Slash)'; }
    if (skill === 'fireball') { multiplier = 2.4; skillName = 'ลูกไฟเวทมนตร์ (Fireball)'; }

    log.printf = undefined; // dummy
    log.push(`คุณใช้ ${skillName}!`);

    for (let round = 1; round <= 30 && user.hp > 0 && mon.hp > 0; round++) {
        let dmg = Math.max(1, Math.floor((atk * multiplier) - mon.def + rand(-2, 3)));
        const crit = Math.random() < 0.15;
        if (crit) dmg = Math.floor(dmg * 1.5);
        mon.hp = Math.max(0, mon.hp - dmg);
        log.push(`โจมตีสร้าง ${dmg} ดาเมจ${crit ? ' (คริติคอล!)' : ''} → ${mon.name} เหลือ ${mon.hp} HP`);
        
        // รอบถัดไปโจมตีปกติ
        multiplier = 1;

        if (mon.hp <= 0) break;

        const mdmg = Math.max(1, mon.atk - def + rand(-2, 3));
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
        const lost = Math.floor(user.gold * 0.05);
        user.gold -= lost;
        user.hp = 1;
        user.losses++;
        log.push(`💀 พ่ายแพ้... เสียทอง ${lost} ทอง`);
        result = 'lose';
    }
    saveDB();
    res.json({ success: true, result, log, user: publicUser(user) });
});

app.post('/api/rest', auth, (req, res) => {
    const user = req.user;
    const cost = user.level * 5;
    if (user.hp >= user.maxHp) return fail(res, 400, 'HP เต็มอยู่แล้ว');
    if (user.gold >= cost) {
        user.gold -= cost;
        user.hp = user.maxHp;
        res.json({ success: true, message: `พักฟื้น HP เต็ม (-${cost} ทอง)`, user: publicUser(user) });
    } else {
        user.hp = Math.floor(user.maxHp * 0.5);
        res.json({ success: true, message: 'ทองไม่พอ พักฟื้นฟรี 50%', user: publicUser(user) });
    }
    saveDB();
});

app.post('/api/daily', auth, (req, res) => {
    const user = req.user;
    if (Date.now() - user.lastDaily < DAY) return fail(res, 400, 'รับรางวัลไปแล้ว');
    user.gold += 200;
    addItem(user, 'potion_s', 3);
    user.lastDaily = Date.now();
    saveDB();
    res.json({ success: true, message: 'รับรางวัลรายวัน 200 ทอง + ยาเล็ก 3 ขวด', user: publicUser(user) });
});

app.post('/api/shop/buy', auth, (req, res) => {
    const user = req.user;
    const item = getItem(req.body.itemId);
    if (!item) return fail(res, 400, 'ไม่พบไอเทม');
    if (user.gold < item.price) return fail(res, 400, 'ทองไม่พอ');
    user.gold -= item.price;
    addItem(user, req.body.itemId, 1);
    saveDB();
    res.json({ success: true, message: `ซื้อ ${item.name} สำเร็จ`, user: publicUser(user) });
});

app.post('/api/item/use', auth, (req, res) => {
    const user = req.user;
    const item = getItem(req.body.itemId);
    if (!item || item.type !== 'potion' || !(user.inventory[req.body.itemId] > 0)) return fail(res, 400, 'ใช้ไอเทมไม่ได้');
    user.hp = Math.min(user.maxHp, user.hp + item.heal);
    removeItem(user, req.body.itemId);
    saveDB();
    res.json({ success: true, message: `ใช้ ${item.name} ฟื้นฟู HP`, user: publicUser(user) });
});

app.post('/api/item/equip', auth, (req, res) => {
    const user = req.user;
    const item = getItem(req.body.itemId);
    if (!item || (item.type !== 'weapon' && item.type !== 'armor')) return fail(res, 400, 'สวมใส่ไม่ได้');
    if (!(user.inventory[req.body.itemId] > 0)) return fail(res, 400, 'ไม่มีไอเทม');
    const slot = item.type;
    const old = user.equipment[slot];
    removeItem(user, req.body.itemId);
    if (old) addItem(user, old);
    user.equipment[slot] = req.body.itemId;
    saveDB();
    res.json({ success: true, message: `สวมใส่ ${item.name} แล้ว`, user: publicUser(user) });
});

app.post('/api/item/unequip', auth, (req, res) => {
    const user = req.user;
    const slot = req.body.slot;
    const id = user.equipment[slot];
    if (!id) return fail(res, 400, 'ไม่ได้สวมใส่อะไร');
    addItem(user, id);
    user.equipment[slot] = null;
    saveDB();
    res.json({ success: true, message: 'ถอดอุปกรณ์แล้ว', user: publicUser(user) });
});

app.post('/api/item/sell', auth, (req, res) => {
    const user = req.user;
    const item = getItem(req.body.itemId);
    if (!item || !(user.inventory[req.body.itemId] > 0)) return fail(res, 400, 'ขายไม่ได้');
    removeItem(user, req.body.itemId);
    user.gold += Math.floor(item.price / 2);
    saveDB();
    res.json({ success: true, message: 'ขายไอเทมสำเร็จ', user: publicUser(user) });
});

app.get('/api/leaderboard', auth, (req, res) => {
    const list = Object.values(db.users)
        .filter(u => !u.banned)
        .sort((a, b) => b.level - a.level)
        .slice(0, 10)
        .map(u => ({ displayname: u.displayname, level: u.level, wins: u.wins }));
    res.json({ success: true, list });
});

app.get('/api/admin/users', auth, adminOnly, (req, res) => {
    res.json({ success: true, users: Object.values(db.users) });
});

app.get('/game', (req, res) => res.sendFile(path.join(__dirname, 'public', 'game.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
