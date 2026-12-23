// Sends the form without leaving the page. Without this file the form works as well, and the server answers with a page of its own.
const form = document.getElementById('join');
const answer = document.getElementById('answer');
const button = form.querySelector('button');
// While the server is not there, the page offers the download itself. `scripts/site-live.mjs` takes that way out for good
const either = document.querySelectorAll('[data-when]');
if (either.length)
  fetch(`${new URL(form.action).origin}/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    .then((r) => r.json())
    .then((v) => {
      if (v.ok === true) for (const e of either) e.hidden = e.dataset.when !== 'open';
    })
    .catch(() => {});
const wrong = (l = {}) => {
  for (const k of ['name', 'email', 'phone', 'pay', 'amount', 'agree']) {
    document.getElementById(`${k}-no`).textContent = l[k] ?? '';
    for (const e of form.querySelectorAll(`[name="${k}"]`)) e.toggleAttribute('aria-invalid', false);
    if (l[k]) form.querySelector(`[name="${k}"]`).setAttribute('aria-invalid', 'true');
  }
  const first = form.querySelector('[aria-invalid="true"]');
  first?.focus();
};
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  wrong();
  const d = new FormData(form);
  button.disabled = true;
  answer.textContent = 'One moment';
  try {
    const r = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...Object.fromEntries(d), agree: d.has('agree'), news: d.has('news') }),
      signal: AbortSignal.timeout(30_000),
    });
    const v = await r.json();
    answer.textContent = v.error ?? '';
    if (v.wrong) wrong(v.wrong);
    if (!r.ok) return;
    const box = document.createElement('div');
    box.className = 'done';
    box.tabIndex = -1;
    const h = document.createElement('h3');
    h.textContent = 'Look into your mail';
    const p = document.createElement('p');
    p.textContent = `Your link is on its way to ${d.get('email')}. It can take a minute. If nothing comes, look into the spam folder.`;
    box.append(h, p);
    form.replaceWith(box);
    box.focus();
  } catch {
    answer.textContent = 'The server does not answer. Please try again in a few minutes';
  } finally {
    button.disabled = false;
  }
});
