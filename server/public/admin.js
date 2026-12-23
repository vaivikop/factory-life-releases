// The list of players. The key stays in this tab and is forgotten when it is closed.
const $ = (id) => document.getElementById(id);
const COLUMNS = ['name', 'email', 'phone', 'pay', 'amount', 'currency', 'news', 'downloads', 'agreed', 'last'];
const ask = (path, o = {}) => fetch(path, { ...o, headers: { Authorization: `Bearer ${$('key').value}` } });
const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text ?? '' });
const middle = (l) => (l.length ? l.sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : 0);
async function show() {
  const r = await ask('/admin/players');
  if (!r.ok) {
    $('note').textContent = (await r.json()).error;
    return;
  }
  const l = await r.json();
  const share = (k) => (l.length ? `${Math.round((l.filter((p) => p.pay === k).length / l.length) * 100)} %` : '0 %');
  const fair = (c) =>
    middle(l.filter((p) => p.currency === c && p.amount !== null && p.pay !== 'no').map((p) => p.amount));
  $('note').textContent = '';
  $('login').hidden = true;
  $('all').hidden = false;
  $('tiles').replaceChildren(
    ...[
      ['Players', l.length],
      ['Would pay', share('yes')],
      ['Maybe', share('maybe')],
      ['Would not', share('no')],
      ['Fair price, middle', `₹${fair('INR')}`],
      ['The same in dollars', `$${fair('USD')}`],
      ['Downloads', l.reduce((a, p) => a + p.downloads, 0)],
    ].map(([k, v]) => {
      const d = make('div');
      d.append(make('small', k), make('strong', String(v)));
      return d;
    }),
  );
  $('head').replaceChildren(...COLUMNS.map((c) => make('th', c)), make('th'));
  $('rows').replaceChildren(
    ...l.map((p) => {
      const tr = make('tr');
      tr.append(...COLUMNS.map((c) => make('td', p[c] === null ? '' : String(p[c]))));
      const b = make('button', 'Delete');
      b.onclick = async () => {
        if (!confirm(`Delete everything about ${p.name}?`)) return;
        await ask(`/admin/players/${p.id}`, { method: 'DELETE' });
        await show();
      };
      const td = make('td');
      td.append(b);
      tr.append(td);
      return tr;
    }),
  );
}
const NAMES = { review: 'Review', bug: 'Bug', idea: 'Idea' };
/** What players have written in the game, the newest first. */
async function words() {
  const l = await (await ask('/admin/feedback')).json();
  const stars = l.filter((f) => f.rating);
  $('see-feedback').textContent = `Feedback (${l.length})`;
  const mean = stars.length ? (stars.reduce((a, f) => a + f.rating, 0) / stars.length).toFixed(1) : null;
  $('feedback').replaceChildren(
    make(
      'p',
      !l.length
        ? 'Nobody has written yet.'
        : mean
          ? `${mean} of 5 stars, from ${stars.length} ${stars.length === 1 ? 'review' : 'reviews'}`
          : '',
    ),
    ...l.map((f) => {
      const a = make('article');
      const about = [NAMES[f.kind], f.rating && '★'.repeat(f.rating), f.version, f.at.slice(0, 16).replace('T', ' ')];
      a.append(make('small', about.filter(Boolean).join('  ·  ')));
      if (f.title) a.append(make('h2', f.title));
      a.append(make('pre', f.text));
      if (f.email) {
        const m = make('a', `Answer ${f.email}`);
        m.href = `mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent('FACTORY LIFE: your message')}`;
        a.append(m);
      }
      const b = make('button', 'Delete');
      b.onclick = async () => {
        if (!confirm('Delete this message?')) return;
        await ask(`/admin/feedback/${f.id}`, { method: 'DELETE' });
        await words();
      };
      a.append(b);
      return a;
    }),
  );
}
for (const k of ['players', 'feedback']) {
  $(`see-${k}`).onclick = () => {
    for (const q of ['players', 'feedback']) {
      $(q).hidden = q !== k;
      $(`see-${q}`).setAttribute('aria-pressed', String(q === k));
    }
  };
}
$('login').onsubmit = (e) => {
  e.preventDefault();
  void show().then(() => $('all').hidden || words());
};
$('csv').onclick = async () => {
  const a = make('a');
  a.href = URL.createObjectURL(await (await ask('/admin/players.csv')).blob());
  a.download = 'players.csv';
  a.click();
  URL.revokeObjectURL(a.href);
};
