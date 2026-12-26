(async () => { try { await api('/api/me'); location.href = '/game'; } catch {} })();

document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
  $('#loginForm').classList.toggle('hidden', t.dataset.tab !== 'login');
  $('#registerForm').classList.toggle('hidden', t.dataset.tab !== 'register');
});

async function submit(form, url, check) {
  const data = Object.fromEntries(new FormData(form));
  if (check && !check(data)) return;
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try { await api(url, { method: 'POST', body: data }); location.href = '/game'; }
  catch (err) { toast(err.message, 'error'); }
  finally { btn.disabled = false; }
}

$('#loginForm').onsubmit = e => { e.preventDefault(); submit(e.target, '/api/login'); };
$('#registerForm').onsubmit = e => {
  e.preventDefault();
  submit(e.target, '/api/register', d => {
    if (d.password !== d.confirm) { toast('รหัสผ่านไม่ตรงกัน', 'error'); return false; }
    delete d.confirm; return true;
  });
};
