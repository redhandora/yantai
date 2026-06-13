export function renderLogin(root, onSuccess) {
  root.innerHTML = `
    <div class="login-wrap">
      <div class="login-brand">砚台</div>
      <form class="login-form" id="login-form">
        <input type="password" id="login-pw" placeholder="密码" autocomplete="current-password" autofocus />
        <button type="submit" class="primary">进入</button>
      </form>
      <div class="login-error" id="login-error"></div>
    </div>
  `
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const btn = e.target.querySelector('button[type=submit]')
    if (btn.disabled) return
    btn.disabled = true
    const err = document.getElementById('login-error')
    err.textContent = ''
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: document.getElementById('login-pw').value }),
    })
    if (res.ok) {
      onSuccess()
    } else {
      btn.disabled = false
      err.textContent = (await res.json().catch(() => ({}))).error || '登录失败'
    }
  })
}
