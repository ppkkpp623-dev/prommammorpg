const form = $('#itemForm');
const F = n => form.elements[n];
let itemsCache = [];

(async () => {
  try {
    const { user } = await api('/api/me');
    if (!user.is_admin) { location.href = '/game'; return; }
  } catch { location.href = '/'; return; }
  loadItems(); loadUsers();
})();

$('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.href = '/'; };

F('image').onchange = () => {
  const f = F('image').files[0];
  $('#preview').innerHTML = f ? `<img class="item-icon" src="${URL.createObjectURL(f)}" alt="ตัวอย่าง">` : '';
};

function resetForm() {
  form.reset(); F('id').value = '';
  $('#preview').innerHTML = '';
  $('#formTitle').textContent = '➕ สร้างไอเทมใหม่';
  $('#cancelEdit').classList.add('hidden');
}
$('#cancelEdit').onclick = resetForm;

form.onsubmit = async e => {
  e.preventDefault();
  const fd = new FormData(form);
  const id = fd.get('id'); fd.delete('id');
  if (!F('image').files[0]) fd.delete('image');
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    await api(id ? `/api/admin/items/${id}` : '/api/admin/items', { method: id ? 'PUT' : 'POST', body: fd });
    toast(id ? 'แก้ไขไอเทมแล้ว' : 'สร้างไอเทมใหม่แล้ว 🎉', 'success');
    resetForm(); loadItems();
  } catch (err) { toast(err.message, 'error'); }
  finally { btn.disabled = false; }
};

async function loadItems() {
  const { items } = await api('/api/admin/items');
  itemsCache = items;
  $('#itemsTable').innerHTML = `<thead><tr><th>รูป</th><th>ชื่อ</th><th>หมวด</th><th>ราคา</th><th>คลัง</th>
    <th>มีเจ้าของ</th><th>สถานะ</th><th></th></tr></thead><tbody>${items.map(i => `
    <tr class="${i.active ? '' : 'muted'}">
      <td>${itemIcon(i, 'item-icon sm')}</td>
      <td><b>${esc(i.name)}</b><div class="desc">${esc(i.description)}</div></td>
      <td>${esc(i.category)}</td>
      <td>🪙 ${fmt(i.price)}</td>
      <td>${i.stock < 0 ? '∞' : fmt(i.stock)}</td>
      <td>${fmt(i.owners)}</td>
      <td>${i.active ? '<span class="badge gold">วางขาย</span>' : '<span class="badge">ซ่อนอยู่</span>'}</td>
      <td class="row-actions">
        <button class="btn small" data-act="edit" data-id="${i.id}">แก้ไข</button>
        <button class="btn small ghost" data-act="toggle" data-id="${i.id}">${i.active ? 'ซ่อน' : 'แสดง'}</button>
        <button class="btn small danger" data-act="del" data-id="${i.id}">ลบ</button>
      </td>
    </tr>`).join('')}</tbody>`;
}

async function loadUsers() {
  const { users } = await api('/api/admin/users');
  $('#usersTable').innerHTML = `<thead><tr><th>ชื่อผู้ใช้</th><th>ชื่อในเกม</th><th>เหรียญ</th><th>ไอเทม</th>
    <th>สมัครเมื่อ</th><th></th></tr></thead><tbody>${users.map(u => `
    <tr>
      <td>${u.is_admin ? '👑 ' : ''}${esc(u.username)}</td>
      <td>${esc(u.display_name)}</td>
      <td>🪙 ${fmt(u.coins)}</td>
      <td>${fmt(u.items)}</td>
      <td>${esc(u.created_at)}</td>
      <td class="row-actions">
        <button class="btn small" data-act="coins" data-id="${u.id}" data-name="${esc(u.display_name)}">ให้เหรียญ</button>
        ${u.is_admin ? '' : `<button class="btn small danger" data-act="deluser" data-id="${u.id}" data-name="${esc(u.display_name)}">ลบ</button>`}
      </td>
    </tr>`).join('')}</tbody>`;
}

document.addEventListener('click', async e => {
  const b = e.target.closest('table button[data-act]');
  if (!b) return;
  const { act, id, name } = b.dataset;
  try {
    if (act === 'edit') {
      const i = itemsCache.find(x => x.id === +id);
      F('id').value = i.id; F('name').value = i.name; F('category').value = i.category;
      F('price').value = i.price; F('stock').value = i.stock; F('emoji').value = i.emoji;
      F('description').value = i.description; F('image').value = '';
      $('#preview').innerHTML = itemIcon(i);
      $('#formTitle').textContent = '✏️ แก้ไขไอเทม: ' + i.name;
      $('#cancelEdit').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (act === 'toggle') { await api(`/api/admin/items/${id}/toggle`, { method: 'POST' }); loadItems(); }
    if (act === 'del') {
      if (!await modal({ title: 'ลบไอเทม', html: 'ถ้ามีผู้เล่นครอบครองอยู่ ระบบจะซ่อนไอเทมแทนการลบ', okText: 'ลบ' })) return;
      const r = await api(`/api/admin/items/${id}`, { method: 'DELETE' });
      toast(r.hidden ? 'มีผู้เล่นครอบครองอยู่ จึงซ่อนไอเทมแทน' : 'ลบไอเทมแล้ว', 'success');
      loadItems();
    }
    if (act === 'coins') {
      const v = await modal({ title: 'ให้เหรียญแก่ ' + name, okText: 'ยืนยัน',
        html: '<label class="form">จำนวนเหรียญ (ใส่ค่าติดลบเพื่อหักเหรียญ)<input type="number" step="1" value="100"></label>' });
      if (v === null) return;
      await api(`/api/admin/users/${id}/coins`, { method: 'POST', body: { amount: Number(v) } });
      toast('อัปเดตเหรียญแล้ว', 'success'); loadUsers();
    }
    if (act === 'deluser') {
      if (!await modal({ title: 'ลบผู้เล่น', html: `ลบบัญชี <b>${esc(name)}</b> และไอเทมทั้งหมดของผู้เล่นคนนี้ใช่ไหม?`, okText: 'ลบถาวร' })) return;
      await api(`/api/admin/users/${id}`, { method: 'DELETE' });
      toast('ลบผู้เล่นแล้ว', 'success'); loadUsers();
    }
  } catch (err) { toast(err.message, 'error'); }
});
