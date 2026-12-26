const M = window.MAP_DATA;
const canvas = $('#game'), ctx = canvas.getContext('2d');
const mini = $('#minimap'), mctx = mini.getContext('2d');
const mapCanvas = document.createElement('canvas');
const players = new Map();
const keys = {};
const cam = { x: 0, y: 0 };
const SPEED = 180;
let me = null, selfId = null, socket = null, target = null, zoom = 1, dpr = 1;

// ---------- ตัวช่วยวาด ----------
function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else { g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
}
function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const imgCache = {};
function getImg(src) { if (!imgCache[src]) { const im = new Image(); im.src = src; imgCache[src] = im; } return imgCache[src]; }
const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);

// ---------- วาดแผนที่ (ทำครั้งเดียว) ----------
function renderMap() {
  mapCanvas.width = M.width; mapCanvas.height = M.height;
  const g = mapCanvas.getContext('2d');
  g.fillStyle = '#8cc46a'; g.fillRect(0, 0, M.width, M.height);

  for (const z of M.zones) {
    g.fillStyle = z.color; g.fillRect(z.x, z.y, z.w, z.h);
    if (z.type === 'forest') {
      const r = rng(7);
      for (let i = 0; i < (z.w * z.h) / 1800; i++) {
        const x = z.x + r() * z.w, y = z.y + r() * z.h, s = 14 + r() * 18;
        g.fillStyle = `hsl(${115 + r() * 30},${35 + r() * 20}%,${16 + r() * 16}%)`;
        circle(g, x, y, s);
      }
    }
    if (z.type === 'orchard') {
      for (let y = z.y + 25; y < z.y + z.h; y += 45) for (let x = z.x + 25; x < z.x + z.w; x += 45) {
        g.fillStyle = '#3f7d3a'; circle(g, x, y, 15);
        g.fillStyle = '#5aa04e'; circle(g, x - 4, y - 4, 8);
      }
    }
    if (z.type === 'field') {
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 3;
      const i = 20, fx = z.x + i, fy = z.y + i, fw = z.w - i * 2, fh = z.h - i * 2;
      g.strokeRect(fx, fy, fw, fh);
      g.beginPath(); g.moveTo(fx + fw / 2, fy); g.lineTo(fx + fw / 2, fy + fh); g.stroke();
      g.beginPath(); g.arc(fx + fw / 2, fy + fh / 2, 45, 0, Math.PI * 2); g.stroke();
      g.strokeRect(fx, fy + fh / 2 - 70, 70, 140);
      g.strokeRect(fx + fw - 70, fy + fh / 2 - 70, 70, 140);
      for (let s = 0; s < fw; s += 60) { g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(fx + s, fy, 30, fh); }
    }
    if (z.type === 'road' && (z.h > 300 || z.w > 300)) {
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3; g.setLineDash([24, 20]);
      g.beginPath();
      if (z.h > z.w) { g.moveTo(z.x + z.w / 2, z.y); g.lineTo(z.x + z.w / 2, z.y + z.h); }
      else { g.moveTo(z.x, z.y + z.h / 2); g.lineTo(z.x + z.w, z.y + z.h / 2); }
      g.stroke(); g.setLineDash([]);
    }
  }

  for (const b of M.buildings) {
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(b.x + 8, b.y + 10, b.w, b.h);
    g.fillStyle = b.roof; g.fillRect(b.x, b.y, b.w, b.h);
    g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; g.beginPath();
    if (b.w >= b.h) for (let x = b.x + 12; x < b.x + b.w; x += 14) { g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); }
    else for (let y = b.y + 12; y < b.y + b.h; y += 14) { g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); }
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 4; g.beginPath();
    if (b.w >= b.h) { g.moveTo(b.x, b.y + b.h / 2); g.lineTo(b.x + b.w, b.y + b.h / 2); }
    else { g.moveTo(b.x + b.w / 2, b.y); g.lineTo(b.x + b.w / 2, b.y + b.h); }
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3; g.strokeRect(b.x, b.y, b.w, b.h);
    if (b.name) drawLabel(g, b.name, b.x + b.w / 2, b.y + b.h / 2, 15);
  }
  for (const z of M.zones) if (['field', 'orchard'].includes(z.type)) drawLabel(g, z.name, z.x + z.w / 2, z.y + 40, 15);

  // ชื่อโรงเรียน + เสาธง
  g.font = '800 30px Kanit, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(M.schoolName, 760, 525);
  g.fillStyle = '#fff'; g.fillText(M.schoolName, 760, 525);
  const fx = M.spawn.x - 30, fy = M.spawn.y - 70;
  g.fillStyle = '#ddd'; g.fillRect(fx, fy, 3, 60);
  g.fillStyle = '#e63946'; g.fillRect(fx + 3, fy, 26, 6);
  g.fillStyle = '#fff'; g.fillRect(fx + 3, fy + 6, 26, 4);
  g.fillStyle = '#1d3557'; g.fillRect(fx + 3, fy + 10, 26, 8);
  g.fillStyle = '#fff'; g.fillRect(fx + 3, fy + 18, 26, 4);
  g.fillStyle = '#e63946'; g.fillRect(fx + 3, fy + 22, 26, 6);
}
function drawLabel(g, text, x, y, size) {
  g.font = `600 ${size}px Kanit, sans-serif`;
  const w = g.measureText(text).width + 18;
  g.fillStyle = 'rgba(15,18,40,.72)'; rr(g, x - w / 2, y - 13, w, 26, 13); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 1);
}

// ---------- ขนาดจอ ----------
function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
  zoom = innerWidth < 700 ? 0.8 : 1;
}
addEventListener('resize', resize);

// ---------- ควบคุม ----------
addEventListener('keydown', e => {
  if (typing()) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  if (e.key === 'Enter') { e.preventDefault(); $('#chatInput').focus(); return; }
  keys[e.code] = true;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
canvas.addEventListener('pointerdown', e => {
  if (!players.get(selfId)) return;
  target = { x: e.clientX / zoom + cam.x, y: e.clientY / zoom + cam.y, t: performance.now() };
  document.activeElement?.blur();
  $('#panel').classList.remove('open');
});

// ---------- ลูปเกม ----------
let last = performance.now(), sendAcc = 0, lastSent = {};
function update(dt) {
  const self = players.get(selfId);
  if (self) {
    let dx = 0, dy = 0;
    if (!typing()) {
      if (keys.ArrowLeft || keys.KeyA) dx -= 1;
      if (keys.ArrowRight || keys.KeyD) dx += 1;
      if (keys.ArrowUp || keys.KeyW) dy -= 1;
      if (keys.ArrowDown || keys.KeyS) dy += 1;
    }
    if (dx || dy) target = null;
    else if (target) {
      const tx = target.x - self.x, ty = target.y - self.y, d = Math.hypot(tx, ty);
      if (d < 4) target = null; else { dx = tx / d; dy = ty / d; }
    }
    const len = Math.hypot(dx, dy);
    self.moving = len > 0;
    if (len) {
      dx /= len; dy /= len;
      const ox = self.x, oy = self.y, step = SPEED * dt;
      if (!M.blocked(self.x + dx * step, self.y)) self.x += dx * step;
      if (!M.blocked(self.x, self.y + dy * step)) self.y += dy * step;
      self.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      if (target && Math.hypot(self.x - ox, self.y - oy) < 0.01) target = null; // ติดกำแพง
    }
    self.rx = self.x; self.ry = self.y;

    sendAcc += dt;
    if (sendAcc > 0.066) {
      sendAcc = 0;
      if (self.x !== lastSent.x || self.y !== lastSent.y || self.dir !== lastSent.dir) {
        socket.emit('move', { x: Math.round(self.x), y: Math.round(self.y), dir: self.dir });
        lastSent = { x: self.x, y: self.y, dir: self.dir };
      }
    }
  }
  for (const p of players.values()) {
    if (p.id === selfId) continue;
    const k = Math.min(1, dt * 12);
    p.moving = Math.hypot(p.x - p.rx, p.y - p.ry) > 0.8;
    p.rx += (p.x - p.rx) * k; p.ry += (p.y - p.ry) * k;
  }
}

function draw(now) {
  const W = innerWidth, H = innerHeight, vw = W / zoom, vh = H / zoom;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#14301c'; ctx.fillRect(0, 0, W, H);
  const self = players.get(selfId);
  if (self) {
    cam.x = M.width < vw ? (M.width - vw) / 2 : Math.max(0, Math.min(M.width - vw, self.rx - vw / 2));
    cam.y = M.height < vh ? (M.height - vh) / 2 : Math.max(0, Math.min(M.height - vh, self.ry - vh / 2));
  }
  ctx.save();
  ctx.scale(zoom, zoom);
  ctx.translate(-cam.x, -cam.y);
  ctx.drawImage(mapCanvas, 0, 0);
  if (target) {
    const a = (now - target.t) / 400;
    ctx.strokeStyle = 'rgba(255,209,102,.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(target.x, target.y, 8 + (a % 1) * 8, 0, Math.PI * 2); ctx.stroke();
  }
  [...players.values()].sort((a, b) => a.ry - b.ry).forEach(p => drawPlayer(p, now));
  ctx.restore();
  drawMinimap(vw, vh);
}

function drawPlayer(p, now) {
  const isSelf = p.id === selfId;
  const bob = p.moving ? Math.sin(now / 90) * 2 : 0;
  const x = p.rx, y = p.ry + bob;

  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(p.rx, p.ry + 15, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
  if (isSelf) {
    ctx.strokeStyle = 'rgba(155,231,255,.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.rx, p.ry + 15, 18, 7, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // ตัว (เสื้อนักเรียนสีขาว + สีประจำตัว)
  rr(ctx, x - 12, y - 14, 24, 28, 10); ctx.fillStyle = p.color; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.9)'; rr(ctx, x - 9, y + 3, 18, 9, 4); ctx.fill();
  if (p.dir !== 'up') {
    const ox = p.dir === 'left' ? -4 : p.dir === 'right' ? 4 : 0;
    ctx.fillStyle = '#fff'; circle(ctx, x - 5 + ox, y - 5, 4); circle(ctx, x + 5 + ox, y - 5, 4);
    ctx.fillStyle = '#1b1b2f'; circle(ctx, x - 5 + ox * 1.3, y - 4.5, 2); circle(ctx, x + 5 + ox * 1.3, y - 4.5, 2);
  }
  // ชื่อ
  const name = (p.isAdmin ? '👑 ' : '') + p.name;
  ctx.font = '600 13px Kanit, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,12,30,.85)'; ctx.strokeText(name, p.rx, y - 22);
  ctx.fillStyle = p.isAdmin ? '#ffd166' : isSelf ? '#9be7ff' : '#fff'; ctx.fillText(name, p.rx, y - 22);
  // ไอเทมที่โชว์
  if (p.equipped) {
    const iy = y - 52 + Math.sin(now / 300) * 3;
    const glow = ctx.createRadialGradient(p.rx, iy, 2, p.rx, iy, 24);
    glow.addColorStop(0, 'rgba(255,209,102,.7)'); glow.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.fillStyle = glow; circle(ctx, p.rx, iy, 24);
    let drawn = false;
    if (p.equipped.image) {
      const im = getImg('/uploads/' + encodeURIComponent(p.equipped.image));
      if (im.complete && im.naturalWidth) { ctx.drawImage(im, p.rx - 15, iy - 15, 30, 30); drawn = true; }
    }
    if (!drawn) {
      ctx.font = '24px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
      ctx.fillText(p.equipped.emoji || '🎁', p.rx, iy + 1); ctx.textBaseline = 'alphabetic';
    }
  }
  // ข้อความแชท
  if (p.bubble && now < p.bubbleUntil) {
    const by = y - (p.equipped ? 82 : 46);
    ctx.font = '400 13px Kanit, sans-serif';
    const text = p.bubble.length > 40 ? p.bubble.slice(0, 40) + '…' : p.bubble;
    const w = ctx.measureText(text).width + 20;
    ctx.fillStyle = 'rgba(255,255,255,.96)'; rr(ctx, p.rx - w / 2, by - 22, w, 26, 12); ctx.fill();
    ctx.beginPath(); ctx.moveTo(p.rx - 6, by + 3); ctx.lineTo(p.rx + 6, by + 3); ctx.lineTo(p.rx, by + 10); ctx.fill();
    ctx.fillStyle = '#1b1b2f'; ctx.textBaseline = 'middle'; ctx.fillText(text, p.rx, by - 8); ctx.textBaseline = 'alphabetic';
  }
}

function drawMinimap(vw, vh) {
  const mw = mini.width, mh = mini.height, sx = mw / M.width, sy = mh / M.height;
  mctx.drawImage(mapCanvas, 0, 0, mw, mh);
  mctx.strokeStyle = 'rgba(255,255,255,.9)'; mctx.lineWidth = 1;
  mctx.strokeRect(cam.x * sx, cam.y * sy, vw * sx, vh * sy);
  for (const p of players.values()) {
    mctx.fillStyle = p.id === selfId ? '#ffd166' : p.color;
    mctx.beginPath(); mctx.arc(p.rx * sx, p.ry * sy, p.id === selfId ? 3.5 : 2.5, 0, Math.PI * 2); mctx.fill();
  }
}

function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); draw(now);
  requestAnimationFrame(loop);
}

// ---------- เชื่อมต่อเรียลไทม์ ----------
function addPlayer(p) { p.rx = p.x; p.ry = p.y; players.set(p.id, p); }
function updateOnline() { $('#onlineChip').textContent = `🟢 ${players.size} ออนไลน์`; }

function connect() {
  socket = io();
  socket.on('init', d => { selfId = d.selfId; players.clear(); d.players.forEach(addPlayer); updateOnline(); });
  socket.on('player:join', p => { addPlayer(p); updateOnline(); });
  socket.on('player:leave', id => { players.delete(id); updateOnline(); });
  socket.on('player:move', d => { const p = players.get(d.id); if (p) { p.x = d.x; p.y = d.y; p.dir = d.dir; } });
  socket.on('player:update', d => { const p = players.get(d.id); if (p) Object.assign(p, { name: d.name, color: d.color, equipped: d.equipped }); });
  socket.on('move:correct', d => { const p = players.get(selfId); if (p) { p.x = d.x; p.y = d.y; target = null; } });
  socket.on('chat', m => {
    addChat(m);
    const p = players.get(m.id);
    if (p) { p.bubble = m.text; p.bubbleUntil = performance.now() + 5000; }
  });
  socket.on('notify', m => { toast(m.text, 'success'); refreshMe(); reloadTab(); });
  socket.on('disconnect', reason => {
    if (reason === 'io server disconnect') toast('หลุดการเชื่อมต่อ (อาจเปิดเกมในหน้าต่างอื่น) รีเฟรชเพื่อเล่นต่อ', 'error');
  });
}

// ---------- แชท ----------
function addChat(m) {
  const log = $('#chatLog');
  const div = document.createElement('div');
  div.className = 'chat-line';
  div.innerHTML = `<b class="${m.isAdmin ? 'admin' : ''}">${m.isAdmin ? '👑 ' : ''}${esc(m.name)}:</b> ${esc(m.text)}`;
  log.appendChild(div);
  while (log.children.length > 50) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
$('#chatForm').onsubmit = e => {
  e.preventDefault();
  const v = $('#chatInput').value.trim();
  if (v && socket) socket.emit('chat', v);
  $('#chatInput').value = ''; $('#chatInput').blur();
};

// ---------- ข้อมูลผู้เล่น ----------
async function refreshMe() {
  const d = await api('/api/me');
  me = d.user;
  $('#coinChip').textContent = '🪙 ' + fmt(me.coins);
  $('#nameChip').textContent = (me.is_admin ? '👑 ' : '') + me.display_name;
  $('#adminLink').classList.toggle('hidden', !me.is_admin);
  $('#dailyBtn').disabled = !me.canClaimDaily;
  $('#dailyBtn').textContent = me.canClaimDaily ? '🎁 รับรางวัลรายวัน' : '✅ รับแล้ววันนี้';
}
$('#dailyBtn').onclick = async () => {
  try { const r = await api('/api/daily', { method: 'POST' }); toast(`ได้รับ ${r.reward} เหรียญ! 🎉`, 'success'); refreshMe(); }
  catch (err) { toast(err.message, 'error'); }
};
$('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.href = '/'; };
$('#panelToggle').onclick = () => $('#panel').classList.toggle('open');

// ---------- แผงเมนู ----------
let currentTab = 'shop';
const empty = t => `<div class="empty">${esc(t)}</div>`;
document.querySelectorAll('#panel .tab').forEach(t => t.onclick = () => switchTab(t.dataset.tab));
function switchTab(name) {
  currentTab = name;
  document.querySelectorAll('#panel .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + name));
  reloadTab();
}
function reloadTab() { ({ shop: loadShop, bag: loadBag, market: loadMarket })[currentTab]().catch(e => toast(e.message, 'error')); }

async function loadShop() {
  const { items } = await api('/api/items');
  $('#tab-shop').innerHTML = items.length ? `<div class="grid">${items.map(i => `
    <div class="card item-card">
      ${itemIcon(i)}
      <div class="item-name">${esc(i.name)}</div>
      <span class="badge">${esc(i.category)}</span>
      <p class="desc">${esc(i.description)}</p>
      <div class="price">🪙 ${fmt(i.price)}</div>
      ${i.stock >= 0 ? `<div class="stock">เหลือ ${fmt(i.stock)} ชิ้น</div>` : ''}
      <button class="btn primary small" data-act="buy" data-id="${i.id}" data-name="${esc(i.name)}" data-price="${i.price}"
        ${i.stock === 0 ? 'disabled' : ''}>${i.stock === 0 ? 'หมดแล้ว' : 'ซื้อเลย'}</button>
    </div>`).join('')}</div>` : empty('ร้านยังไม่มีไอเทม รอแอดมินเติมของนะ');
}

async function loadBag() {
  const { items } = await api('/api/inventory');
  $('#tab-bag').innerHTML = items.length ? `<div class="grid">${items.map(i => {
    const half = Math.floor(i.price / 2);
    return `<div class="card item-card ${i.equipped ? 'equipped' : ''}">
      ${itemIcon(i)}
      <div class="item-name">${esc(i.name)}</div>
      ${i.equipped ? '<span class="badge gold">✨ กำลังโชว์</span>' : ''}
      ${i.listing_id ? `<span class="badge pink">วางขาย 🪙 ${fmt(i.listing_price)}</span>` : ''}
      <div class="btn-col">
      ${i.listing_id
        ? `<button class="btn small ghost" data-act="unlist" data-id="${i.listing_id}">ยกเลิกการขาย</button>`
        : `<button class="btn small ${i.equipped ? 'ghost' : 'primary'}" data-act="equip" data-id="${i.id}">${i.equipped ? 'เลิกโชว์' : '✨ โชว์ไอเทมนี้'}</button>
           <button class="btn small" data-act="list" data-id="${i.id}" data-name="${esc(i.name)}" data-price="${i.price}">วางขายในตลาด</button>
           <button class="btn small ghost" data-act="sell" data-id="${i.id}" data-name="${esc(i.name)}" data-price="${half}">ขายคืนร้าน 🪙${fmt(half)}</button>`}
      </div></div>`;
  }).join('')}</div>` : empty('กระเป๋ายังว่างอยู่ ไปช้อปที่ร้านค้ากันเลย!');
}

async function loadMarket() {
  const { listings } = await api('/api/market');
  $('#tab-market').innerHTML = listings.length ? `<div class="grid">${listings.map(l => `
    <div class="card item-card">
      ${itemIcon(l)}
      <div class="item-name">${esc(l.name)}</div>
      <span class="badge">ผู้ขาย: ${esc(l.seller)}</span>
      <div class="price">🪙 ${fmt(l.price)}</div>
      <div class="stock">ราคาร้าน ${fmt(l.shop_price)}</div>
      ${me && l.seller_id === me.id
        ? `<button class="btn small ghost" data-act="unlist" data-id="${l.id}">ยกเลิกการขาย</button>`
        : `<button class="btn primary small" data-act="mbuy" data-id="${l.id}" data-name="${esc(l.name)}" data-price="${l.price}">ซื้อจากเพื่อน</button>`}
    </div>`).join('')}</div>` : empty('ยังไม่มีใครวางขาย ลองวางขายของในกระเป๋าดูสิ!');
}

$('#panel').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, id, name, price } = b.dataset;
  b.disabled = true;
  try {
    if (act === 'buy' || act === 'mbuy') {
      const ok = await modal({ title: 'ยืนยันการซื้อ', html: `ซื้อ <b>${esc(name)}</b> ราคา 🪙 ${fmt(price)} ใช่ไหม?`, okText: 'ซื้อเลย' });
      if (!ok) return;
      await api(act === 'buy' ? '/api/shop/buy' : `/api/market/${id}/buy`, { method: 'POST', body: act === 'buy' ? { itemId: +id } : {} });
      toast('ซื้อสำเร็จ! ไปดูที่กระเป๋าได้เลย 🎒', 'success');
    } else if (act === 'equip') {
      const r = await api(`/api/inventory/${id}/equip`, { method: 'POST' });
      toast(r.equipped ? 'ไอเทมลอยเหนือหัวแล้ว ออกไปเดินอวดได้เลย ✨' : 'เก็บไอเทมแล้ว', 'success');
    } else if (act === 'sell') {
      const ok = await modal({ title: 'ขายคืนร้าน', html: `ขาย <b>${esc(name)}</b> คืนร้านได้ 🪙 ${fmt(price)} ใช่ไหม?`, okText: 'ขายเลย' });
      if (!ok) return;
      await api(`/api/inventory/${id}/sell`, { method: 'POST' });
      toast('ขายคืนร้านเรียบร้อย', 'success');
    } else if (act === 'list') {
      const v = await modal({ title: 'วางขาย ' + name, okText: 'วางขาย',
        html: `<label class="form">ตั้งราคา (เหรียญ)<input type="number" min="1" step="1" value="${+price}"></label>` });
      if (v === null) return;
      await api('/api/market', { method: 'POST', body: { inventoryId: +id, price: Number(v) } });
      toast('วางขายในตลาดแล้ว 🤝', 'success');
    } else if (act === 'unlist') {
      await api(`/api/market/${id}`, { method: 'DELETE' });
      toast('ยกเลิกการขายแล้ว', 'success');
    }
    await refreshMe();
    reloadTab();
  } catch (err) { toast(err.message, 'error'); }
  finally { b.disabled = false; }
});

// ---------- แสดงตำแหน่ง ----------
setInterval(() => {
  const p = players.get(selfId);
  if (p) $('#locationTag').textContent = '📍 ' + M.areaAt(p.x, p.y);
}, 300);

// ---------- เริ่มเกม ----------
(async function init() {
  try { await refreshMe(); } catch { location.href = '/'; return; }
  try { await document.fonts.load('600 16px Kanit'); await document.fonts.load('800 30px Kanit'); } catch {}
  renderMap(); resize(); connect(); reloadTab();
  requestAnimationFrame(loop);
})();
