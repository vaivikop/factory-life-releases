// How many people come, open the form and sign up: one number a day on our server, without cookies and without anything about the visitor. Nobody is counted whose browser asks for that.
const API = new URL(document.getElementById('join').action).origin;
const count = (what) => {
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || !/\.github\.io$/.test(location.hostname))
    return;
  let source = '';
  try {
    source = new URL(document.referrer).hostname;
  } catch {
    // came directly
  }
  if (source === location.hostname) source = '';
  fetch(`${API}/api/hit`, {
    method: 'POST',
    body: JSON.stringify({ what, source }),
    keepalive: true,
  }).catch(() => undefined);
};
if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') count('home');
document.getElementById('join').addEventListener('focusin', () => count('form'), { once: true });

// The trailer opens on top of the page. Without this file the link opens the film itself.
const cinema = document.getElementById('cinema');
const video = cinema.querySelector('video');
document.getElementById('film').addEventListener('click', (e) => {
  e.preventDefault();
  cinema.showModal();
  video.play().catch(() => undefined);
});
cinema.addEventListener('close', () => video.pause());
cinema.addEventListener('click', (e) => e.target === cinema && cinema.close());

// The career: the numbers and the buttons move the row, and follow when somebody pushes it.
const track = document.querySelector('.track');
const slides = [...track.querySelectorAll('li')];
const marks = [...document.querySelectorAll('.marks a')];
const turn = document.querySelector('.turn');
const [back, next] = turn.querySelectorAll('button');
let now = 0;
let goal = -1;
const nearest = () => {
  if (track.scrollLeft > track.scrollWidth - track.clientWidth - 4) return slides.length - 1;
  const from = track.getBoundingClientRect().left + parseFloat(getComputedStyle(track).scrollPaddingLeft);
  const far = slides.map((l) => Math.abs(l.getBoundingClientRect().left - from));
  return far.indexOf(Math.min(...far));
};
const mark = (i) => {
  now = i;
  marks.forEach((m, k) => (k === i ? m.setAttribute('aria-current', 'true') : m.removeAttribute('aria-current')));
  if (i === 0 && document.activeElement === back) next.focus();
  if (i === slides.length - 1 && document.activeElement === next) back.focus();
  back.disabled = i === 0;
  next.disabled = i === slides.length - 1;
};
const show = (i) => {
  goal = i;
  mark(i);
  const space = parseFloat(getComputedStyle(track).scrollPaddingLeft);
  track.scrollTo({ left: slides[i].offsetLeft - space });
  turn.querySelector('p').textContent =
    `${slides[i].getAttribute('aria-label')}: ${slides[i].querySelector('h3').textContent}`;
};
let due = 0;
let calm = 0;
track.addEventListener(
  'scroll',
  () => {
    clearTimeout(calm);
    calm = setTimeout(() => (goal = -1), 140);
    if (goal < 0 && !due)
      due = requestAnimationFrame(() => ((due = 0), goal < 0 && nearest() !== now && mark(nearest())));
  },
  { passive: true },
);
marks.forEach((m, i) =>
  m.addEventListener('click', (e) => {
    e.preventDefault();
    show(i);
  }),
);
turn.addEventListener('click', (e) => {
  const by = Number(e.target.dataset?.by);
  if (by) show(Math.min(slides.length - 1, Math.max(0, now + by)));
});
turn.hidden = false;
mark(0);

// Voices from the game. One speaks at a time.
const voice = new Audio();
const people = [...document.querySelectorAll('[data-voice]')];
const quiet = () => people.forEach((b) => b.setAttribute('aria-pressed', 'false'));
for (const b of people) {
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') === 'true';
    voice.pause();
    quiet();
    if (on) return;
    voice.src = `voices/${b.dataset.voice}.mp3`;
    voice.play().then(() => b.setAttribute('aria-pressed', 'true'), quiet);
  });
}
voice.addEventListener('ended', quiet);

// Sends the form without leaving the page. Without this file the form works as well, and the server answers with a page of its own.
const form = document.getElementById('join');
const answer = document.getElementById('answer');
const button = form.querySelector('button');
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
    count('sent');
    box.focus();
  } catch {
    answer.textContent = 'The server does not answer. Please try again in a few minutes';
  } finally {
    button.disabled = false;
  }
});
