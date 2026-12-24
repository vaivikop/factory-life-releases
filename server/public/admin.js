/* The admin panel. After signing in a cookie that scripts cannot read keeps it open for twelve hours. Everything players have written is put on the page as text, never as HTML. */
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
/** An element with its properties and children. Small letters with a dash and SVG names become attributes. */
function el(tag, props = {}, ...kids) {
  const svg = ['svg', 'g', 'rect', 'line', 'text', 'path'].includes(tag);
  const e = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (svg || k.includes('-') || k === 'role' || k === 'class') e.setAttribute(k, v === true ? '' : v);
    else e[k] = v;
  }
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

let data = null;
const view = { sort: 'agreed', up: false, who: 'all', find: '', kind: 'open', search: '' };

// ---------------------------------------------------------------- talking to the server
async function ask(path, method = 'GET') {
  const r = await fetch(`/admin/${path}`, { method, headers: method === 'GET' ? {} : { 'X-Admin': '1' } });
  if (r.status === 401) {
    door();
    throw new Error('Please sign in again');
  }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error ?? 'Something went wrong');
  return b;
}
let quiet = 0;
function say(text, bad = false) {
  clearTimeout(quiet);
  $('say').textContent = text;
  $('say').classList.toggle('bad', bad);
  $('say').classList.add('on');
  quiet = setTimeout(() => $('say').classList.remove('on'), 5000);
}
const doing =
  (f) =>
  async (...a) => {
    try {
      await f(...a);
    } catch (e) {
      say(e.message, true);
    }
  };
function sure(title, text, yes) {
  $('sure-title').textContent = title;
  $('sure-text').textContent = text;
  $('sure-yes').textContent = yes;
  $('sure').returnValue = '';
  $('sure').showModal();
  return new Promise((done) => {
    $('sure').addEventListener('close', () => done($('sure').returnValue === 'yes'), { once: true });
  });
}
function door() {
  data = null;
  $('panel').hidden = true;
  $('door').hidden = false;
  $('page').replaceChildren();
  $('key').focus();
}
async function load() {
  const [o, players, feedback] = await Promise.all([ask('overview'), ask('players'), ask('feedback')]);
  data = { ...o, players, feedback };
  $('door').hidden = true;
  $('panel').hidden = false;
  $('n-players').textContent = players.length || '';
  $('n-feedback').textContent = feedback.filter((f) => !f.done).length || '';
  const ill = troubles().length;
  $('n-server').textContent = ill ? '!' : '';
  $('n-server').title = ill ? 'Something needs you' : '';
  $('fresh').textContent = `Updated ${clock.format(new Date())}`;
}
const troubles = () => [
  ...(data.mail.ok === false ? [`The mail account does not work: ${data.mail.error}`] : []),
  ...(data.files.error ? [`The files of the game could not be fetched: ${data.files.error}`] : []),
  ...(!data.files.version && !data.files.error ? ['The files of the game are still on their way to this server'] : []),
];

// ---------------------------------------------------------------- words and numbers
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });
const since = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function ago(at) {
  const s = (new Date(at) - Date.now()) / 1000;
  for (const [unit, n] of [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ]) {
    if (Math.abs(s) >= n) return since.format(Math.round(s / n), unit);
  }
  return 'just now';
}
const when = (at) => (at ? el('time', { dateTime: at, title: full.format(new Date(at)) }, ago(at)) : '');
const size = (n) => (n > 1e6 ? `${(n / 1048576).toFixed(0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const middle = (l) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : null);
const share = (n, all) => (all ? `${Math.round((n / all) * 100)} %` : '0 %');
const money = (p) =>
  p.amount === null ? '' : `${p.currency === 'USD' ? '$' : '₹'}${p.amount.toLocaleString('en-IN')}`;
const PAY = { yes: 'Yes', maybe: 'Maybe', no: 'No' };
const KIND = { review: 'Review', bug: 'Bug', idea: 'Idea' };
const stars = (n) =>
  el('span', { class: 'stars', role: 'img', 'aria-label': `${n} of 5 stars` }, '★'.repeat(n) + '☆'.repeat(5 - n));

// ---------------------------------------------------------------- charts
/** Something for each of the last thirty days, as columns. The pointer or the arrow keys show the numbers. */
function days(title, list, color) {
  const today = new Date();
  const l = Array.from({ length: 30 }, (_, i) => ({
    day: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29 + i),
    n: 0,
  }));
  for (const at of list) {
    const d = new Date(at);
    const i = 29 - Math.round((l[29].day - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (l[i]) l[i].n++;
  }
  const all = l.reduce((a, d) => a + d.n, 0);
  const most = Math.max(4, ...l.map((d) => d.n));
  const [w, high] = [600, 120];
  const top = l.findIndex((d) => d.n && d.n === Math.max(...l.map((q) => q.n)));
  const step = w / 30;
  const note = el('output', {}, `${all} in 30 days`);
  const bars = l.map((d, i) => {
    const tall = (d.n / most) * (high - 22);
    return el(
      'g',
      { class: 'day' },
      el('rect', { x: i * step, y: 0, width: step, height: high, class: 'hit' }),
      d.n
        ? el('path', {
            class: color,
            d: `M${i * step + 2} ${high}v${-(tall - 3)}q0-3 3-3h${step - 10}q3 0 3 3v${tall - 3}z`,
          })
        : null,
      i === top ? el('text', { x: (i + 0.5) * step, y: high - tall - 6, 'text-anchor': 'middle' }, String(d.n)) : null,
    );
  });
  let on = -1;
  const show = (i) => {
    bars[on]?.classList.remove('on');
    on = i;
    bars[on]?.classList.add('on');
    note.textContent = l[i] ? `${short.format(l[i].day)}: ${l[i].n}` : `${all} in 30 days`;
  };
  const chart = el(
    'svg',
    {
      viewBox: `0 0 ${w} ${high + 26}`,
      role: 'img',
      tabindex: 0,
      'aria-label': `${title}, ${all} in the last 30 days. Arrow keys go through the days`,
      onpointermove: (e) => {
        const r = chart.getBoundingClientRect();
        show(Math.min(29, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * 30))));
      },
      onpointerleave: () => show(-1),
      onblur: () => show(-1),
      onkeydown: (e) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!by) return;
        e.preventDefault();
        show(Math.min(29, Math.max(0, (on < 0 ? 29 : on) + by)));
      },
    },
    el('line', { x1: 0, x2: w, y1: high, y2: high, class: 'base' }),
    bars,
    el('text', { x: 0, y: high + 21 }, short.format(l[0].day)),
    el('text', { x: w, y: high + 21, 'text-anchor': 'end' }, 'Today'),
  );
  return el(
    'section',
    { class: 'chart' },
    el('header', {}, el('h2', {}, title), note),
    chart,
    el(
      'details',
      {},
      el('summary', {}, 'As a table'),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Day'), el('th', { scope: 'col' }, title))),
        el(
          'tbody',
          {},
          l.filter((d) => d.n).map((d) => el('tr', {}, el('td', {}, date.format(d.day)), el('td', {}, String(d.n)))),
        ),
      ),
    ),
  );
}
/** Lines with a name, a bar and a number. */
function lines(title, l, note) {
  const most = Math.max(1, ...l.map(([, n]) => n));
  return el(
    'section',
    { class: 'chart' },
    el('header', {}, el('h2', {}, title), el('output', {}, note)),
    el(
      'dl',
      { class: 'lines' },
      l.map(([k, n, text]) => {
        const bar = el('span', { class: 'bar' });
        bar.style.width = `${(n / most) * 100}%`;
        return el(
          'div',
          {},
          el('dt', {}, k),
          el('dd', {}, el('span', { class: 'track' }, bar), el('b', {}, text ?? String(n))),
        );
      }),
    ),
  );
}

// ---------------------------------------------------------------- the pages
function overview() {
  const { players: l, feedback: f } = data;
  const got = l.filter((p) => p.downloads).length;
  const of = (k) => l.filter((p) => p.pay === k).length;
  const fair = (c) =>
    middle(l.filter((p) => p.currency === c && p.amount !== null && p.pay !== 'no').map((p) => p.amount));
  const rated = f.filter((x) => x.rating);
  const mean = rated.length ? (rated.reduce((a, x) => a + x.rating, 0) / rated.length).toFixed(1) : null;
  const inr = l.filter((p) => p.currency === 'INR' && p.amount !== null && p.pay !== 'no').map((p) => p.amount);
  const steps = [0, 100, 200, 300, 500, 1000, Infinity];
  const recent = [
    ...l.map((p) => [p.agreed, 'in', p.name, 'signed up']),
    ...data.latest.map((d) => [
      d.at,
      'down',
      d.name,
      `downloaded ${/Setup/.test(d.file) ? 'the installer' : 'the portable one'}${d.version ? `, ${d.version}` : ''}`,
    ]),
    ...f.map((x) => [x.at, 'word', KIND[x.kind], x.title || x.text.slice(0, 80)]),
  ]
    .sort((a, b) => new Date(b[0]) - new Date(a[0]))
    .slice(0, 12);
  return [
    el('h1', {}, 'Overview'),
    troubles().map((t) => el('p', { class: 'trouble' }, t, ' ', el('a', { href: '#server' }, 'Look'))),
    el(
      'dl',
      { class: 'figures' },
      [
        ['Players', String(l.length), 'have signed up'],
        ['Downloaded', String(got), `${share(got, l.length)} of them`],
        ['Would pay', share(of('yes'), l.length), `and ${share(of('maybe'), l.length)} maybe`],
        [
          'Fair price',
          fair('INR') === null ? '–' : `₹${fair('INR')}`,
          fair('USD') === null ? 'in the middle' : `or $${fair('USD')}, in the middle`,
        ],
        [
          'Rating',
          mean ?? '–',
          rated.length ? `from ${rated.length} ${rated.length === 1 ? 'review' : 'reviews'}` : 'no review yet',
        ],
      ].map(([k, v, more]) => el('div', {}, el('dt', {}, k), el('dd', {}, el('strong', {}, v), el('small', {}, more)))),
    ),
    el('div', { class: 'two' }, days('Sign-ups', data.signups, 'a'), days('Downloads', data.downloads, 'b')),
    el(
      'div',
      { class: 'two' },
      lines(
        'Would they pay for it?',
        Object.keys(PAY).map((k) => [PAY[k], of(k), `${of(k)}  (${share(of(k), l.length)})`]),
        '',
      ),
      lines(
        'What would be fair?',
        steps
          .slice(0, -1)
          .map((from, i) => [
            i === 0
              ? 'Up to ₹99'
              : steps[i + 1] === Infinity
                ? `₹${from} and more`
                : `₹${from} to ₹${steps[i + 1] - 1}`,
            inr.filter((n) => n >= from && n < steps[i + 1]).length,
          ]),
        inr.length ? `${inr.length} answers` : 'no answers yet',
      ),
    ),
    el('h2', {}, 'What happened last'),
    recent.length
      ? el(
          'ul',
          { class: 'recent' },
          recent.map(([at, k, name, text]) =>
            el('li', { class: k }, when(at), el('b', {}, name), el('span', {}, text)),
          ),
        )
      : el('p', {}, 'Nothing yet. The first sign-up will be here.'),
  ];
}

const WHO = {
  all: ['Everybody', () => true],
  yes: ['Would pay', (p) => p.pay === 'yes'],
  maybe: ['Maybe', (p) => p.pay === 'maybe'],
  no: ['Would not pay', (p) => p.pay === 'no'],
  news: ['Wants news', (p) => p.news],
  never: ['Never downloaded', (p) => !p.downloads],
};
const COLUMNS = {
  name: 'Player',
  phone: 'Phone',
  pay: 'Would pay',
  news: 'News',
  downloads: 'Downloads',
  agreed: 'Signed up',
  last: 'Last download',
};
const listed = () => {
  const q = view.find.trim().toLowerCase();
  const v = (p) =>
    view.sort === 'pay' ? { yes: 2, maybe: 1, no: 0 }[p.pay] * 1e7 + (p.amount ?? 0) : (p[view.sort] ?? '');
  return data.players
    .filter((p) => WHO[view.who][1](p) && (!q || `${p.name} ${p.email} ${p.phone}`.toLowerCase().includes(q)))
    .sort((a, b) => {
      const [x, y] = [v(a), v(b)];
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return view.up ? c : -c;
    });
};
function players() {
  const body = el('tbody');
  const count = el('output', {});
  const head = el('tr');
  const fill = () => {
    const l = listed();
    count.textContent =
      l.length === data.players.length ? `${l.length} players` : `${l.length} of ${data.players.length}`;
    head.replaceChildren(
      ...Object.entries(COLUMNS).map(([k, name]) =>
        el(
          'th',
          { scope: 'col', 'aria-sort': view.sort === k ? (view.up ? 'ascending' : 'descending') : undefined },
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                view.up = view.sort === k ? !view.up : k === 'name';
                view.sort = k;
                fill();
                head.querySelector('[aria-sort] button').focus();
              },
            },
            name,
          ),
        ),
      ),
      el('th', { scope: 'col' }, el('span', { class: 'unseen' }, 'Actions')),
    );
    body.replaceChildren(
      ...l.map((p) =>
        el(
          'tr',
          {},
          el(
            'th',
            { scope: 'row' },
            el('b', {}, p.name),
            el('a', { href: `mailto:${encodeURIComponent(p.email)}` }, p.email),
          ),
          el('td', {}, p.phone || ''),
          el('td', {}, el('b', { class: `pay ${p.pay}` }, PAY[p.pay]), ' ', money(p)),
          el('td', {}, p.news ? 'Yes' : ''),
          el('td', {}, String(p.downloads)),
          el('td', {}, when(p.agreed)),
          el('td', {}, when(p.last)),
          el(
            'td',
            { class: 'acts' },
            el('button', { type: 'button', onclick: doing(() => link(p)) }, 'Send link'),
            el('button', { type: 'button', class: 'bad', onclick: doing(() => forget(p)) }, 'Delete'),
          ),
        ),
      ),
    );
    if (!l.length)
      body.append(
        el('tr', {}, el('td', { colSpan: 8 }, data.players.length ? 'Nobody fits' : 'Nobody has signed up yet')),
      );
  };
  fill();
  return [
    el('h1', {}, 'Players'),
    el(
      'div',
      { class: 'tools' },
      el('input', {
        type: 'search',
        value: view.find,
        placeholder: 'Name, mail or phone',
        'aria-label': 'Search players',
        oninput: (e) => {
          view.find = e.target.value;
          fill();
        },
      }),
      el(
        'select',
        {
          'aria-label': 'Which players',
          onchange: (e) => {
            view.who = e.target.value;
            fill();
          },
        },
        Object.entries(WHO).map(([k, [name]]) => el('option', { value: k, selected: k === view.who }, name)),
      ),
      count,
      el('span', { class: 'gap' }),
      el(
        'button',
        { type: 'button', title: 'Only of players who want news', onclick: doing(addresses) },
        'Copy news addresses',
      ),
      el('a', { class: 'button', href: '/admin/players.csv', download: '' }, 'Save for Excel'),
    ),
    el(
      'div',
      { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Players' },
      el('table', { class: 'players' }, el('thead', {}, head), body),
    ),
  ];
}
async function link(p) {
  const ok = await sure(
    `Send a new link to ${p.name}?`,
    `${p.email} gets a mail with a new download link.`,
    'Send the mail',
  );
  if (!ok) return;
  await ask(`players/${p.id}/link`, 'POST');
  say(`The mail to ${p.name} is on its way`);
}
async function forget(p) {
  const ok = await sure(
    `Delete ${p.name}?`,
    'The entry, the links, the downloads and everything written with this address are removed for good.',
    'Delete',
  );
  if (!ok) return;
  await ask(`players/${p.id}`, 'DELETE');
  await again();
  say(`${p.name} is deleted`);
}
/** Only those who have agreed to get news. They belong into BCC, so that nobody sees the others. */
async function addresses() {
  const l = data.players.filter((p) => p.news).map((p) => p.email);
  if (!l.length) return say('Nobody has asked for news yet');
  await navigator.clipboard.writeText(l.join(', '));
  say(`${l.length} ${l.length === 1 ? 'address' : 'addresses'} copied. Put them into BCC`);
}

const WHICH = {
  open: ['Open', (f) => !f.done],
  review: ['Reviews', (f) => f.kind === 'review'],
  bug: ['Bugs', (f) => f.kind === 'bug'],
  idea: ['Ideas', (f) => f.kind === 'idea'],
  all: ['All', () => true],
};
function feedback() {
  const list = el('div', { class: 'words' });
  const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Which messages' });
  const fill = () => {
    tabs.replaceChildren(
      ...Object.entries(WHICH).map(([k, [name, fits]]) =>
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(view.kind === k),
            onclick: () => {
              view.kind = k;
              fill();
              tabs.querySelector('[aria-pressed=true]').focus();
            },
          },
          name,
          ' ',
          el('i', {}, String(data.feedback.filter(fits).length)),
        ),
      ),
    );
    const q = view.search.trim().toLowerCase();
    const l = data.feedback.filter(
      (f) => WHICH[view.kind][1](f) && (!q || `${f.title} ${f.text} ${f.email} ${f.version}`.toLowerCase().includes(q)),
    );
    list.replaceChildren(...l.map(word));
    if (!l.length) {
      list.append(
        el(
          'p',
          {},
          !data.feedback.length
            ? 'Nobody has written yet.'
            : view.kind === 'open' && !q
              ? 'All done. Nothing is open.'
              : 'Nothing fits.',
        ),
      );
    }
  };
  fill();
  return [
    el('h1', {}, 'Feedback'),
    el(
      'div',
      { class: 'tools' },
      tabs,
      el('span', { class: 'gap' }),
      el('input', {
        type: 'search',
        value: view.search,
        placeholder: 'Search',
        'aria-label': 'Search feedback',
        oninput: (e) => {
          view.search = e.target.value;
          fill();
        },
      }),
      el('a', { class: 'button', href: '/admin/feedback.csv', download: '' }, 'Save for Excel'),
    ),
    list,
  ];
}
function word(f) {
  const long = f.text.length > 700 || f.text.split('\n').length > 12;
  const text = el('pre', { class: long ? 'long' : '' }, f.text);
  return el(
    'article',
    { class: f.done ? 'done' : '' },
    el(
      'header',
      {},
      el('b', { class: `kind ${f.kind}` }, KIND[f.kind]),
      f.rating ? stars(f.rating) : null,
      f.version ? el('span', {}, f.version) : null,
      when(f.at),
    ),
    f.title ? el('h2', {}, f.title) : null,
    text,
    long
      ? el(
          'button',
          {
            type: 'button',
            class: 'more',
            'aria-expanded': 'false',
            onclick: (e) => {
              const open = text.classList.toggle('long');
              e.target.textContent = open ? 'Show all of it' : 'Show less';
              e.target.setAttribute('aria-expanded', String(!open));
            },
          },
          'Show all of it',
        )
      : null,
    el(
      'footer',
      {},
      f.email
        ? el(
            'a',
            {
              class: 'button',
              href: `mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent('FACTORY LIFE: your message')}`,
            },
            `Answer ${f.email}`,
          )
        : el('small', {}, 'Wants no answer'),
      el(
        'button',
        {
          type: 'button',
          onclick: doing(async () => {
            await ask(`feedback/${f.id}/${f.done ? 'open' : 'done'}`, 'POST');
            await again();
          }),
        },
        f.done ? 'Open again' : 'Done',
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'bad',
          onclick: doing(async () => {
            if (!(await sure('Delete this message?', 'It is removed for good.', 'Delete'))) return;
            await ask(`feedback/${f.id}`, 'DELETE');
            await again();
          }),
        },
        'Delete',
      ),
    ),
  );
}

function server() {
  const { mail, files: f } = data;
  const row = (name, ok, text, more) =>
    el(
      'div',
      { class: ok === false ? 'ill' : ok === null ? 'wait' : 'well' },
      el('dt', {}, name),
      el('dd', {}, el('b', {}, text), more ? el('small', {}, more) : null),
    );
  const names = Object.entries(f.files);
  return [
    el('h1', {}, 'Server'),
    el(
      'dl',
      { class: 'state' },
      row(
        'Database',
        true,
        'Works',
        `${size(data.bytes)}, ${data.players.length} players, ${data.feedback.length} messages`,
      ),
      row(
        'Mail account',
        mail.ok,
        mail.ok === null ? 'Not tried yet' : mail.ok ? 'Works' : 'Does not work',
        mail.ok === false ? mail.error : mail.at ? `Last used ${ago(mail.at)}` : '',
      ),
      row(
        'Game files',
        f.error ? false : f.version ? true : null,
        f.version ? `Version ${f.version} is ready` : f.error ? 'Not there' : 'On their way',
        f.error ??
          names.map(([n, x]) => `${n.replace('FACTORY-LIFE-', '').replace('.exe', '')} ${size(x.size)}`).join(', '),
      ),
      row('Running', true, `Since ${full.format(new Date(data.started))}`, ago(data.started)),
      row(
        'Download links',
        true,
        `${data.links} can be used now`,
        `Each works for ${data.rules.uses} downloads and ${data.rules.days} days`,
      ),
      row(
        'Playing together',
        true,
        `${data.rooms} ${data.rooms === 1 ? 'game is' : 'games are'} open to friends`,
        data.relay
          ? 'With a relay for networks that allow no direct way'
          : 'Without a relay: some friends may not get through. Set TURN_KEY_ID and TURN_KEY_TOKEN',
      ),
    ),
    el(
      'div',
      { class: 'tools' },
      el(
        'button',
        {
          type: 'button',
          disabled: f.busy,
          onclick: doing(async () => {
            await ask('files', 'POST');
            say('Looking for a newer version of the game');
            setTimeout(doing(again), 4000);
          }),
        },
        f.busy ? 'Fetching the game' : 'Look for a new version of the game',
      ),
      f.checked ? el('small', {}, `Last look ${ago(f.checked)}. It looks by itself every ten minutes`) : null,
    ),
  ];
}

// ---------------------------------------------------------------- going around
const PAGES = { overview, players, feedback, server };
function draw() {
  if (!data) return;
  const k = Object.hasOwn(PAGES, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === `#${k}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${k[0].toUpperCase()}${k.slice(1)}, FACTORY LIFE admin`;
  $('page').replaceChildren(...PAGES[k]().flat());
}
async function again() {
  await load();
  draw();
}
addEventListener('hashchange', () => {
  draw();
  $('page').focus();
  scrollTo(0, 0);
});
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('wrong').textContent = '';
  const r = await fetch('/admin/login', { method: 'POST', body: JSON.stringify({ key: $('key').value.trim() }) }).catch(
    () => null,
  );
  if (!r?.ok) {
    $('wrong').textContent = r
      ? ((await r.json().catch(() => ({}))).error ?? 'That did not work')
      : 'The server does not answer';
    $('key').select();
    return;
  }
  $('key').value = '';
  await doing(again)();
});
$('logout').addEventListener(
  'click',
  doing(async () => {
    await ask('logout', 'POST');
    door();
  }),
);
// new entries appear by themselves, but not under the hands of somebody who types
setInterval(() => {
  const typing = document.activeElement?.matches('input, select') || $('sure').open;
  if (data && !document.hidden && !typing) void doing(again)();
}, 60_000);
again().catch((e) => {
  if ($('door').hidden) {
    door();
    $('wrong').textContent = e.message;
  }
});
