const express = require('express');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const path = require('path');
const fs = require('fs');

const app = express();
app.set('trust proxy', 1); // บรรทัดนี้คือตัวแก้ปัญหาเด้งหลุดบน Railway!

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

const USERS_FILE = path.join(DATA_DIR, 'users.json');
if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, JSON.stringify([]));
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    store: new FileStore({ path: path.join(DATA_DIR, 'sessions'), retries: 0 }),
    secret: process.env.SESSION_SECRET || 'prommammo-secret-key',
    resave: true,
    saveUninitialized: true,
    cookie: { 
        secure: false, 
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000 
    }
}));

// API สมัครสมาชิก
app.post('/api/register', (req, res) => {
    try {
        const { username, displayname, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
        }
        const users = JSON.parse(fs.readFileSync(USERS_FILE));
        if (users.find(u => u.username === username)) {
            return res.status(400).json({ success: false, message: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว' });
        }
        const newUser = { username, displayname: displayname || username, password, coins: 1000, createdAt: new Date() };
        users.push(newUser);
        fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
        
        req.session.user = newUser;
        req.session.save((err) => {
            if (err) return res.status(500).json({ success: false, message: 'เซสชันผิดพลาด' });
            res.json({ success: true, message: 'สมัครสมาชิกสำเร็จ' });
        });
    } catch (err) {
        res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์' });
    }
});

// API เข้าสู่ระบบ
app.post('/api/login', (req, res) => {
    try {
        const { username, password } = req.body;
        const users = JSON.parse(fs.readFileSync(USERS_FILE));
        const user = users.find(u => u.username === username && u.password === password);
        if (!user) {
            return res.status(400).json({ success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
        }
        
        req.session.user = user;
        req.session.save((err) => {
            if (err) return res.status(500).json({ success: false, message: 'เซสชันผิดพลาด' });
            res.json({ success: true, message: 'เข้าสู่ระบบสำเร็จ' });
        });
    } catch (err) {
        res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์' });
    }
});

// API เช็กข้อมูลผู้ใช้ปัจจุบัน
app.get('/api/user', (req, res) => {
    if (req.session && req.session.user) {
        res.json({ success: true, user: req.session.user });
    } else {
        res.status(401).json({ success: false, message: 'ยังไม่ได้เข้าสู่ระบบ' });
    }
});

// เส้นทางเปิดหน้าเว็บ
app.get('/game', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'game.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
