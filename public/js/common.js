window.$ = (s, el = document) => el.querySelector(s);
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.fmt = n => Number(n).toLocaleString('th-TH');

window.api = async (url, { method = 'GET', body } = {}) => {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'เกิดข้อผิดพลาด'); e.status = res.status; throw e; }
  return data;
};

window.toast = (msg, type = 'info') => {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('hide'), 3000);
  setTimeout(() => t.remove(), 3400);
};

window.itemIcon = (item, cls = 'item-icon') => item.image
  ? `<img class="${cls}" src="/uploads/${encodeURIComponent(item.image)}" alt="${esc(item.name)}" loading="lazy">`
  : `<div class="${cls} emoji">${esc(item.emoji || '🎁')}</div>`;

window.modal = ({ title, html = '', okText = 'ตกลง', cancelText = 'ยกเลิก' }) => new Promise(resolve => {
  const wrap = document.createElement('div');
  wrap.className = 'modal-bg';
  wrap.innerHTML = `<div class="modal glass"><h3>${esc(title)}</h3><div class="modal-body">${html}</div>
    <div class="modal-actions"><button class="btn ghost" data-m="no">${esc(cancelText)}</button>
    <button class="btn primary" data-m="ok">${esc(okText)}</button></div></div>`;
  document.body.appendChild(wrap);
  const input = wrap.querySelector('input');
  setTimeout(() => (input || wrap.querySelector('[data-m=ok]')).focus(), 50);
  const close = v => { wrap.remove(); resolve(v); };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close(null);
    const m = e.target.dataset.m;
    if (m === 'ok') close(input ? input.value : true);
    if (m === 'no') close(null);
  });
  wrap.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') close(input ? input.value : true);
    if (e.key === 'Escape') close(null);
  });
});
