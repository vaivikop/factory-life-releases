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
$('login').onsubmit = (e) => {
  e.preventDefault();
  void show();
};
$('csv').onclick = async () => {
  const a = make('a');
  a.href = URL.createObjectURL(await (await ask('/admin/players.csv')).blob());
  a.download = 'players.csv';
  a.click();
  URL.revokeObjectURL(a.href);
};
