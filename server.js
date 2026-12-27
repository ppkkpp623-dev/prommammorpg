const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', 1);

// ===== ตั้งค่า =====
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECRET = process.env.SECRET_KEY || 'prommammorpg-change-this-secret';
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const DB_FILE = path.join(DATA_DIR, 'db.json');
const OLD_USERS_FILE = path.join(DATA_DIR, 'users.json');
const DAY = 24 * 60 * 60 * 1000;
const RESERVED = ['__proto__', 'constructor', 'prototype'];
const MARKET_FEE = 0.05;   // ค่าธรรมเนียมตลาด 5% หักจากคนขาย
const MAX_LISTINGS = 10;   // ลงขายพร้อมกันได้สูงสุดคนละ 10 รายการ
const ITEM_TYPES = ['potion', 'weapon', 'armor'];
const STAT_OF = { potion: 'heal', weapon: 'atk', armor: 'def' };

// ===== ไอเทมเริ่มต้น (ใช้ตอนเปิดครั้งแรก หลังจากนั้นแอดมินจัดการในหน้าแอดมิน) =====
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

// ===== แผนที่ =====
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

// ===== ฐานข้อมูล =====
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { users: {}, items: {}, market: [], nextListingId: 1 };

// ===== ตัวช่วย =====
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

// ===== รหัสผ่าน =====
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function checkPassword(password, user) {
    if (!user.salt || !user.passwordHash) return false;
    const { hash } = hashPassword(password, user.salt);
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.passwordHash, 'hex'));
}

// ===== Token =====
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
        console.error('อ่านฐานข้อมูลไม่สำเร็จ สำรองไฟล์เสียไว้แล้ว:', err.message);
        try { fs.copyFileSync(DB_FILE, DB_FILE + '.broken-' + Date.now()); } catch {}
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

    // ย้ายข้อมูลจาก users.json เวอร์ชันเก่า (ถ้ามี)
    if (Object.keys(db.users).length === 0 && fs.existsSync(OLD_USERS_FILE)) {
        try {
            const oldUsers = JSON.parse(fs.readFileSync(OLD_USERS_FILE, 'utf8'));
            for (const u of oldUsers) {
                if (!u.username || !u.password) continue;
                const key = String(u.username).toLowerCase();
                if (RESERVED.includes(key) || has(db.users, key)) continue;
                const nu = createUser(String(u.username), u.displayname || u.username, String(u.password));
                if (typeof u.coins === 'number') nu.gold = u.coins;
                db.users[key] = nu;
            }
            console.log('ย้ายผู้ใช้จาก users.json เรียบร้อย');
        } catch (err) { console.error('ย้ายข้อมูลเก่าไม่สำเร็จ:', err.message); }
    }
    Object.values(db.users).forEach(normalizeUser);
    saveDB();
}
loadDB();

// ===== ข้อมูลผู้เล่นที่ส่งให้หน้าเว็บ =====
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
function addItem(user, id, n = 1) {
    user.inventory[id] = (user.inventory[id] || 0) + n;
}
function removeItem(user, id, n = 1) {
    user.inventory[id] -= n;
    if (user.inventory[id] <= 0) delete user.inventory[id];
}

// ตรวจข้อมูลไอเทมที่แอดมินส่งมา
function buildItem(body) {
    const name = String(body.name || '').trim();
    const type = body.type;
    if (!name || name.length > 30) return { error: 'ชื่อไอเทมต้องยาว 1-30 ตัวอักษร' };
    if (!ITEM_TYPES.includes(type)) return { error: 'ประเภทไอเทมไม่ถูกต้อง' };
    const price = toInt(body.price, 1, 10000000);
    const level = toInt(body.level, 1, 999);
    const power = toInt(body.power, 1, 100000);
    if (price === null) return { error: 'ราคาต้องอยู่ระหว่าง 1 - 10,000,000' };
    if (level === null) return { error: 'เลเวลต้องอยู่ระหว่าง 1 - 999' };
    if (power === null) return { error: 'ค่าพลังต้องอยู่ระหว่าง 1 - 100,000' };
    return { item: { name, type, [STAT_OF[type]]: power, price, level, inShop: body.inShop !== false } };
}

// ===== Middleware =====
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

// ===== บัญชีผู้ใช้ =====
app.post('/api/register', (req, res) => {
    const username = String(req.body.username || '').trim();
    const displayname = String(req.body.displayname || '').trim() || username;
    const password = String(req.body.password || '');
    const key = username.toLowerCase();

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username) || RESERVED.includes(key))
        return fail(res, 400, 'ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ/ตัวเลข/_ ความยาว 3-20 ตัว');
    if (displayname.length > 20) return fail(res, 400, 'ชื่อในเกมยาวได้ไม่เกิน 20 ตัวอักษร');
    if (password.length < 6) return fail(res, 400, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัว');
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

// ===== ต่อสู้ =====
app.post('/api/battle', auth, (req, res) => {
    const user = req.user;
    const area = getArea(req.body.area);
    if (!area) return fail(res, 400, 'ไม่พบพื้นที่นี้');
    if (user.level < area.minLevel) return fail(res, 400, `ต้องเลเวล ${area.minLevel} ขึ้นไป`);
    if (Date.now() - user.lastBattle < 1500) return fail(res, 429, 'ใจเย็น ๆ พักหายใจก่อนนะ');
    if (user.hp <= Math.floor(user.maxHp * 0.1)) return fail(res, 400, 'HP ต่ำเกินไป กรุณาพักฟื้นหรือใช้ยาก่อน');

    user.lastBattle = Date.now();
    const base = area.monsters[rand(0, area.monsters.length - 1)];
    const mon = { name: base.name, hp: base.hp, atk: base.atk, def: base.def };
    const { atk, def } = getStats(user);
    const log = [`พบ ${mon.name} (HP ${mon.hp})!`];

    for (let round = 1; round <= 50 && user.hp > 0 && mon.hp > 0; round++) {
        let dmg = Math.max(1, atk - mon.def + rand(-2, 3));
        const crit = Math.random() < 0.1;
        if (crit) dmg = Math.floor(dmg * 1.5);
        mon.hp = Math.max(0, mon.hp - dmg);
        log.push(`คุณโจมตี${crit ? ' (คริติคอล!)' : ''} ${dmg} ดาเมจ → ${mon.name} เหลือ ${mon.hp} HP`);
        if (mon.hp <= 0) break;

        if (Math.random() < 0.05) { log.push('คุณหลบการโจมตีได้!'); continue; }
        const mdmg = Math.max(1, mon.atk - def + rand(-2, 3));
        user.hp = Math.max(0, user.hp - mdmg);
        log.push(`${mon.name} โจมตี ${mdmg} ดาเมจ → คุณเหลือ ${user.hp} HP`);
    }

    let result;
    if (mon.hp <= 0) {
        const gold = rand(base.gold[0], base.gold[1]);
        user.gold += gold;
        user.exp += base.exp;
        user.wins++;
        log.push(`ชนะ! ได้รับ ${base.exp} EXP และ ${gold} ทอง`);
        while (user.exp >= expToNext(user.level)) {
            user.exp -= expToNext(user.level);
            user.level++;
            user.maxHp += 20; user.baseAtk += 3; user.baseDef += 2;
            user.hp = user.maxHp;
            log.push(`เลเวลอัป! ตอนนี้เลเวล ${user.level} (HP เต็ม)`);
        }
        result = 'win';
    } else if (user.hp <= 0) {
        const lost = Math.floor(user.gold * 0.1);
        user.gold -= lost;
        user.hp = 1;
        user.losses++;
        log.push(`คุณพ่ายแพ้... เสียทอง ${lost} ทอง`);
        result = 'lose';
    } else {
        log.push('การต่อสู้ยืดเยื้อเกินไป ต่างฝ่ายต่างถอย');
        result = 'draw';
    }
    saveDB();
    res.json({ success: true, result, log, user: publicUser(user) });
});

// ===== พักฟื้น / รางวัลรายวัน =====
app.post('/api/rest', auth, (req, res) => {
    const user = req.user;
    const cost = user.level * 5;
    if (user.hp >= user.maxHp) return fail(res, 400, 'HP เต็มอยู่แล้ว');
    let message;
    if (user.gold >= cost) {
        user.gold -= cost;
        user.hp = user.maxHp;
        message = `พักฟื้น HP เต็ม (-${cost} ทอง)`;
    } else {
        const half = Math.floor(user.maxHp * 0.5);
        if (user.hp >= half) return fail(res, 400, `ทองไม่พอ (ต้องใช้ ${cost} ทอง)`);
        user.hp = half;
        message = 'ทองไม่พอ เลยพักฟรี ฟื้น HP ถึง 50%';
    }
    saveDB();
    res.json({ success: true, message, user: publicUser(user) });
});

app.post('/api/daily', auth, (req, res) => {
    const user = req.user;
    const left = DAY - (Date.now() - user.lastDaily);
    if (left > 0) return fail(res, 400, `รับได้อีกครั้งในอีก ${Math.ceil(left / 3600000)} ชั่วโมง`);
    const reward = 100 + user.level * 20;
    user.gold += reward;
    if (getItem('potion_s')) addItem(user, 'potion_s', 2);
    user.lastDaily = Date.now();
    saveDB();
    res.json({ success: true, message: `รับรางวัลรายวัน ${reward} ทอง + ยาเล็ก 2 ขวด`, user: publicUser(user) });
});

// ===== ร้านค้า NPC / กระเป๋า =====
app.post('/api/shop/buy', auth, (req, res) => {
    const user = req.user;
    const id = req.body.itemId;
    const item = getItem(id);
    const qty = toInt(req.body.qty || 1, 1, 99);
    if (!item || item.inShop === false) return fail(res, 400, 'ไอเทมนี้ไม่ได้วางขายในร้าน');
    if (qty === null) return fail(res, 400, 'จำนวนไม่ถูกต้อง');
    if (user.level < (item.level || 1)) return fail(res, 400, `ต้องเลเวล ${item.level} ขึ้นไป`);
    const cost = item.price * qty;
    if (user.gold < cost) return fail(res, 400, 'ทองไม่พอ');
    user.gold -= cost;
    addItem(user, id, qty);
    saveDB();
    res.json({ success: true, message: `ซื้อ ${item.name} x${qty} สำเร็จ`, user: publicUser(user) });
});

app.post('/api/item/use', auth, (req, res) => {
    const user = req.user;
    const id = req.body.itemId;
    const item = getItem(id);
    if (!item || item.type !== 'potion') return fail(res, 400, 'ไอเทมนี้ใช้ไม่ได้');
    if (!(user.inventory[id] > 0)) return fail(res, 400, 'ไม่มีไอเทมนี้ในกระเป๋า');
    if (user.hp >= user.maxHp) return fail(res, 400, 'HP เต็มอยู่แล้ว');
    const before = user.hp;
    user.hp = Math.min(user.maxHp, user.hp + (item.heal || 0));
    removeItem(user, id);
    saveDB();
    res.json({ success: true, message: `ใช้ ${item.name} ฟื้นฟู HP +${user.hp - before}`, user: publicUser(user) });
});

app.post('/api/item/equip', auth, (req, res) => {
    const user = req.user;
    const id = req.body.itemId;
    const item = getItem(id);
    if (!item || (item.type !== 'weapon' && item.type !== 'armor')) return fail(res, 400, 'ไอเทมนี้สวมใส่ไม่ได้');
    if (!(user.inventory[id] > 0)) return fail(res, 400, 'ไม่มีไอเทมนี้ในกระเป๋า');
    if (user.level < (item.level || 1)) return fail(res, 400, `ต้องเลเวล ${item.level} ขึ้นไปจึงจะสวมใส่ได้`);
    const slot = item.type;
    const old = user.equipment[slot];
    removeItem(user, id);
    if (old) addItem(user, old);
    user.equipment[slot] = id;
    saveDB();
    res.json({ success: true, message: `สวมใส่ ${item.name} แล้ว`, user: publicUser(user) });
});

app.post('/api/item/unequip', auth, (req, res) => {
    const user = req.user;
    const slot = req.body.slot;
    if (slot !== 'weapon' && slot !== 'armor') return fail(res, 400, 'ช่องอุปกรณ์ไม่ถูกต้อง');
    const id = user.equipment[slot];
    if (!id) return fail(res, 400, 'ไม่ได้สวมใส่อะไรอยู่');
    addItem(user, id);
    user.equipment[slot] = null;
    saveDB();
    res.json({ success: true, message: 'ถอดอุปกรณ์แล้ว', user: publicUser(user) });
});

app.post('/api/item/sell', auth, (req, res) => {
    const user = req.user;
    const id = req.body.itemId;
    const item = getItem(id);
    if (!item) return fail(res, 400, 'ไม่พบไอเทมนี้');
    if (!(user.inventory[id] > 0)) return fail(res, 400, 'ไม่มีไอเทมนี้ในกระเป๋า');
    const price = Math.floor(item.price / 2);
    removeItem(user, id);
    user.gold += price;
    saveDB();
    res.json({ success: true, message: `ขาย ${item.name} ให้ร้านได้ ${price} ทอง`, user: publicUser(user) });
});

// ===== ตลาดกลาง (ผู้เล่นซื้อขายกันเอง) =====
function activeListings() {
    return db.market.filter(l => {
        const seller = findUser(l.seller);
        return seller && !seller.banned && getItem(l.itemId);
    });
}

app.get('/api/market', auth, (req, res) => {
    const me = userKey(req.user);
    const listings = activeListings()
        .slice().sort((a, b) => b.createdAt - a.createdAt)
        .map(l => ({ ...l, itemName: getItem(l.itemId).name, mine: l.seller === me }));
    res.json({ success: true, fee: MARKET_FEE, maxListings: MAX_LISTINGS, listings });
});

app.post('/api/market/list', auth, (req, res) => {
    const user = req.user;
    const id = req.body.itemId;
    const item = getItem(id);
    const qty = toInt(req.body.qty || 1, 1, 999);
    const price = toInt(req.body.price, 1, 10000000);
    if (!item) return fail(res, 400, 'ไม่พบไอเทมนี้');
    if (qty === null) return fail(res, 400, 'จำนวนไม่ถูกต้อง');
    if (price === null) return fail(res, 400, 'ราคาต่อชิ้นต้องอยู่ระหว่าง 1 - 10,000,000 ทอง');
    if (!((user.inventory[id] || 0) >= qty)) return fail(res, 400, 'ไอเทมในกระเป๋าไม่พอ (ถ้าสวมใส่อยู่ต้องถอดก่อน)');
    const key = userKey(user);
    if (db.market.filter(l => l.seller === key).length >= MAX_LISTINGS)
        return fail(res, 400, `ลงขายพร้อมกันได้สูงสุด ${MAX_LISTINGS} รายการ`);

    removeItem(user, id, qty); // พักไอเทมไว้ในระบบ กันขายซ้ำ
    db.market.push({ id: db.nextListingId++, seller: key, sellerName: user.displayname, itemId: id, qty, price, createdAt: Date.now() });
    saveDB();
    res.json({ success: true, message: `ลงขาย ${item.name} x${qty} ชิ้นละ ${price} ทองแล้ว`, user: publicUser(user) });
});

app.post('/api/market/buy', auth, (req, res) => {
    const user = req.user;
    const listing = db.market.find(l => l.id === Number(req.body.listingId));
    if (!listing) return fail(res, 404, 'รายการนี้ถูกซื้อหรือยกเลิกไปแล้ว');
    const seller = findUser(listing.seller);
    const item = getItem(listing.itemId);
    if (!seller || seller.banned || !item) return fail(res, 400, 'รายการนี้ไม่พร้อมขาย');
    if (seller === user) return fail(res, 400, 'ซื้อของตัวเองไม่ได้');
    const qty = toInt(req.body.qty || 1, 1, listing.qty);
    if (qty === null) return fail(res, 400, `ซื้อได้ 1 - ${listing.qty} ชิ้น`);
    const total = listing.price * qty;
    if (user.gold < total) return fail(res, 400, `ทองไม่พอ (ต้องใช้ ${total} ทอง)`);

    user.gold -= total;
    addItem(user, listing.itemId, qty);
    seller.gold += total - Math.floor(total * MARKET_FEE);
    listing.qty -= qty;
    if (listing.qty <= 0) db.market = db.market.filter(l => l !== listing);
    saveDB();
    res.json({ success: true, message: `ซื้อ ${item.name} x${qty} สำเร็จ (-${total} ทอง)`, user: publicUser(user) });
});

app.post('/api/market/cancel', auth, (req, res) => {
    const listing = db.market.find(l => l.id === Number(req.body.listingId));
    if (!listing) return fail(res, 404, 'ไม่พบรายการนี้');
    const isOwner = listing.seller === userKey(req.user);
    if (!isOwner && req.user.role !== 'admin') return fail(res, 403, 'ยกเลิกได้เฉพาะรายการของตัวเอง');
    const seller = findUser(listing.seller);
    if (seller) addItem(seller, listing.itemId, listing.qty);
    db.market = db.market.filter(l => l !== listing);
    saveDB();
    res.json({
        success: true,
        message: isOwner ? 'ยกเลิกการขายแล้ว ไอเทมกลับเข้ากระเป๋า' : 'ถอดรายการออกจากตลาดแล้ว (คืนไอเทมให้คนขาย)',
        user: isOwner ? publicUser(req.user) : undefined
    });
});

// ===== อันดับ =====
app.get('/api/leaderboard', auth, (req, res) => {
    const list = Object.values(db.users)
        .filter(u => !u.banned)
        .sort((a, b) => b.level - a.level || b.exp - a.exp)
        .slice(0, 20)
        .map(u => ({ displayname: u.displayname, level: u.level, wins: u.wins }));
    res.json({ success: true, list });
});

// ===== แอดมิน: ผู้เล่น =====
app.get('/api/admin/users', auth, adminOnly, (req, res) => {
    const users = Object.values(db.users).map(u => ({
        username: u.username, displayname: u.displayname, level: u.level, gold: u.gold,
        wins: u.wins, losses: u.losses, banned: u.banned, role: u.role, createdAt: u.createdAt
    }));
    res.json({ success: true, users });
});

app.post('/api/admin/gold', auth, adminOnly, (req, res) => {
    const target = findUser(req.body.username);
    const amount = Math.floor(Number(req.body.amount));
    if (!target) return fail(res, 404, 'ไม่พบผู้ใช้');
    if (!Number.isFinite(amount)) return fail(res, 400, 'จำนวนไม่ถูกต้อง');
    target.gold = Math.max(0, target.gold + amount);
    saveDB();
    res.json({ success: true, message: `ปรับทองของ ${target.username} เป็น ${target.gold}` });
});

app.post('/api/admin/ban', auth, adminOnly, (req, res) => {
    const target = findUser(req.body.username);
    if (!target) return fail(res, 404, 'ไม่พบผู้ใช้');
    if (target === req.user) return fail(res, 400, 'แบนตัวเองไม่ได้');
    target.banned = !target.banned;
    saveDB();
    res.json({ success: true, message: `${target.banned ? 'แบน' : 'ปลดแบน'} ${target.username} แล้ว` });
});

app.post('/api/admin/reset-password', auth, adminOnly, (req, res) => {
    const target = findUser(req.body.username);
    const newPassword = String(req.body.newPassword || '');
    if (!target) return fail(res, 404, 'ไม่พบผู้ใช้');
    if (newPassword.length < 6) return fail(res, 400, 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัว');
    const { salt, hash } = hashPassword(newPassword);
    target.salt = salt;
    target.passwordHash = hash;
    saveDB();
    res.json({ success: true, message: `รีเซ็ตรหัสผ่านของ ${target.username} แล้ว` });
});

app.post('/api/admin/delete', auth, adminOnly, (req, res) => {
    const target = findUser(req.body.username);
    if (!target) return fail(res, 404, 'ไม่พบผู้ใช้');
    if (target === req.user) return fail(res, 400, 'ลบตัวเองไม่ได้');
    const key = userKey(target);
    db.market = db.market.filter(l => l.seller !== key);
    delete db.users[key];
    saveDB();
    res.json({ success: true, message: `ลบ ${target.username} แล้ว` });
});

// ===== แอดมิน: ไอเทม =====
app.post('/api/admin/item/save', auth, adminOnly, (req, res) => {
    const { item, error } = buildItem(req.body);
    if (error) return fail(res, 400, error);
    let id = req.body.id;
    if (id) {
        const old = getItem(id);
        if (!old) return fail(res, 404, 'ไม่พบไอเทมนี้');
        if (old.type !== item.type) return fail(res, 400, 'เปลี่ยนประเภทของไอเทมที่มีอยู่แล้วไม่ได้ ให้สร้างไอเทมใหม่แทน');
    } else {
        do { id = 'item_' + crypto.randomBytes(4).toString('hex'); } while (has(db.items, id));
    }
    db.items[id] = item;
    saveDB();
    res.json({ success: true, message: `${req.body.id ? 'แก้ไข' : 'สร้าง'} ${item.name} แล้ว`, id });
});

app.post('/api/admin/item/toggle-shop', auth, adminOnly, (req, res) => {
    const item = getItem(req.body.id);
    if (!item) return fail(res, 404, 'ไม่พบไอเทมนี้');
    item.inShop = item.inShop === false;
    saveDB();
    res.json({ success: true, message: `${item.name}: ${item.inShop ? 'วางขายในร้านแล้ว' : 'ซ่อนจากร้านแล้ว'}` });
});

app.post('/api/admin/item/give', auth, adminOnly, (req, res) => {
    const target = findUser(req.body.username);
    const item = getItem(req.body.itemId);
    const qty = toInt(req.body.qty || 1, 1, 999);
    if (!target) return fail(res, 404, 'ไม่พบผู้ใช้');
    if (!item) return fail(res, 404, 'ไม่พบไอเทมนี้');
    if (qty === null) return fail(res, 400, 'จำนวนต้องอยู่ระหว่าง 1 - 999');
    addItem(target, req.body.itemId, qty);
    saveDB();
    res.json({ success: true, message: `มอบ ${item.name} x${qty} ให้ ${target.username} แล้ว` });
});

// ===== หน้าเว็บ =====
app.get('/game', (req, res) => res.sendFile(path.join(__dirname, 'public', 'game.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

app.use('/api', (req, res) => fail(res, 404, 'ไม่พบ API นี้'));
app.use((req, res) => res.redirect('/'));

app.use((err, req, res, next) => {
    console.error(err);
    fail(res, 500, 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์');
});

app.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
