// RedGiraffes Recipes — private recipe app for Paul and Sara.
// Plain modules, no build step. DOM is built with h() (no innerHTML), so it works under Trusted Types.

import { buildList } from './shop.js?v=202612172258';

const SUPABASE_URL = 'https://xhyxptbfbuoovwnotiik.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vFxOgKP0Cwh9xhz1PoSwdA_1Yco9ttF';

await new Promise((r) => (window.supabase ? r() : addEventListener('load', r, { once: true })));
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const signoutBtn = document.getElementById('signout');
const fmtDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// ---------- tiny helpers ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function render(...nodes) {
  view.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false && n !== ''));
  view.focus({ preventScroll: true });
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2600);
}
function safeUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
  } catch { return null; }
}
const iso = (d) => d.toISOString().slice(0, 10);
function mondayOf(d) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const wd = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - wd);
  return x;
}
function addDays(d, n) { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; }
function mins(n) {
  if (!n) return null;
  return n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ' ' + (n % 60) + ' min' : ''}` : `${n} min`;
}
function fail(e) { console.error(e); toast(e?.message || 'Something went wrong'); }

// ---------- data ----------
let recipes = null; // cached list
let stats = new Map();
async function loadRecipes(force = false) {
  if (recipes && !force) return recipes;
  const [{ data, error }, s] = await Promise.all([
    db.from('recipes').select('id,title,section,image_url,ingredients,total_min').order('title'),
    db.from('recipe_stats').select('*'),
  ]);
  if (error) throw error;
  if (s.error) throw s.error;
  recipes = data;
  stats = new Map(s.data.map((x) => [x.id, x]));
  return recipes;
}
const sections = () => [...new Set(recipes.map((r) => r.section).filter((s) => s && s !== '(no section)'))].sort();

// ---------- views ----------
async function signInView() {
  tabs.hidden = true;
  signoutBtn.hidden = true;
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'email', required: true, placeholder: 'you@gmail.com', 'aria-label': 'Email address' });
  const msg = h('p', { class: 'muted', role: 'status' });
  render(
    h('section', { class: 'card signin' },
      h('h1', {}, 'Sign in'),
      h('p', {}, 'For Paul and Sara only.'),
      h('button', { class: 'primary', onclick: () => db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }).catch(fail) }, 'Sign in with Google'),
      h('p', { class: 'muted center' }, 'or get a sign-in link by email'),
      h('form', {
        class: 'row', onsubmit: async (e) => {
          e.preventDefault();
          const { error } = await db.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } });
          msg.textContent = error ? 'That email can’t sign in here.' : 'Check your email for the sign-in link.';
        },
      }, email, h('button', {}, 'Send link')),
      msg,
    ),
  );
}

async function libraryView(params) {
  await loadRecipes();
  const q = params.get('q') || '';
  const sec = params.get('s') || '';
  const sort = params.get('sort') || 'az';
  const search = h('input', { type: 'search', value: q, placeholder: 'Search name or ingredient', 'aria-label': 'Search recipes', autocomplete: 'off' });
  const list = h('ul', { class: 'grid' });
  const count = h('p', { class: 'muted small' });
  const state = { q, sec, sort };

  const sortSel = h('select', { 'aria-label': 'Sort', onchange: () => { state.sort = sortSel.value; draw(); sync(); } },
    h('option', { value: 'az' }, 'A–Z'),
    h('option', { value: 'most' }, 'Most made'),
    h('option', { value: 'recent' }, 'Recently made'),
    h('option', { value: 'never' }, 'Never made'),
    h('option', { value: 'quick' }, 'Quickest'),
  );
  sortSel.value = sort;

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Sections' },
    ['', ...sections()].map((s) => h('button', {
      class: 'chip', 'aria-pressed': String(s === sec), onclick: (e) => {
        state.sec = s;
        chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
        draw(); sync();
      },
    }, s || 'All')),
  );

  function sync() {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.sec) p.set('s', state.sec);
    if (state.sort !== 'az') p.set('sort', state.sort);
    history.replaceState(null, '', '#/' + (p.size ? '?' + p : ''));
  }
  function draw() {
    const needle = state.q.toLowerCase();
    let rows = recipes.filter((r) =>
      (!state.sec || r.section === state.sec) &&
      (!needle || r.title.toLowerCase().includes(needle) || r.ingredients.some((i) => i.toLowerCase().includes(needle))));
    const st = (r) => stats.get(r.id) || { times_cooked: 0, last_cooked: null };
    if (state.sort === 'most') rows = rows.toSorted((a, b) => st(b).times_cooked - st(a).times_cooked);
    if (state.sort === 'recent') rows = rows.filter((r) => st(r).last_cooked).toSorted((a, b) => st(b).last_cooked.localeCompare(st(a).last_cooked));
    if (state.sort === 'never') rows = rows.filter((r) => !st(r).times_cooked);
    if (state.sort === 'quick') rows = rows.filter((r) => r.total_min).toSorted((a, b) => a.total_min - b.total_min);
    count.textContent = `${rows.length} recipe${rows.length === 1 ? '' : 's'}`;
    list.replaceChildren(...rows.map((r) => {
      const s = st(r);
      const img = safeUrl(r.image_url);
      return h('li', {},
        h('a', { class: 'tile', href: `#/r/${r.id}` },
          img ? h('img', { src: img, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: 'noimg' }),
          h('span', { class: 'title' }, r.title),
          h('span', { class: 'meta' }, [r.section, s.times_cooked ? `made ${s.times_cooked}×` : null, r.ingredients.length ? null : 'no ingredients yet'].filter(Boolean).join(' · ')),
        ));
    }));
  }
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = search.value.trim(); draw(); sync(); }, 150); });
  draw();
  render(h('div', { class: 'toolbar' }, search, sortSel), chips, count, list);
}

async function recipeView(id) {
  const [{ data: r, error }, { data: cooked }] = await Promise.all([
    db.from('recipes').select('*').eq('id', id).single(),
    db.from('cooked').select('id,cooked_on,cooked_by').eq('recipe_id', id).order('cooked_on', { ascending: false }),
  ]);
  if (error) throw error;
  const img = safeUrl(r.image_url);
  const src = safeUrl(r.source_url);
  const cookedP = h('p', { class: 'muted' });
  const showCooked = (list) => {
    cookedP.textContent = list.length ? `Made ${list.length} time${list.length === 1 ? '' : 's'} · last ${fmtDate.format(new Date(list[0].cooked_on))}` : 'Not made yet';
  };
  showCooked(cooked || []);
  const planDate = h('input', { type: 'date', value: iso(new Date()), 'aria-label': 'Day to plan' });

  render(
    h('article', { class: 'recipe' },
      img && h('img', { class: 'hero', src: img, alt: '', referrerpolicy: 'no-referrer', fetchpriority: 'high' }),
      h('h1', {}, r.title),
      h('p', { class: 'muted' }, [r.section, r.servings && `Serves ${r.servings}`, mins(r.prep_min) && `Prep ${mins(r.prep_min)}`, mins(r.cook_min) && `Cook ${mins(r.cook_min)}`, mins(r.total_min) && `Total ${mins(r.total_min)}`].filter(Boolean).join(' · ')),
      cookedP,
      h('div', { class: 'actions' },
        h('button', {
          class: 'primary', onclick: async (e) => {
            e.currentTarget.disabled = true;
            const { error } = await db.from('cooked').insert({ recipe_id: id });
            e.currentTarget.disabled = false;
            if (error) return fail(error);
            const { data } = await db.from('cooked').select('cooked_on').eq('recipe_id', id).order('cooked_on', { ascending: false });
            showCooked(data); recipes = null; toast('Logged — enjoy!');
          },
        }, 'We made this'),
        h('a', { class: 'button secondary', href: `#/edit/${id}` }, 'Edit'),
      ),
      h('form', {
        class: 'row', onsubmit: async (e) => {
          e.preventDefault();
          const { error } = await db.from('plan').insert({ recipe_id: id, day: planDate.value });
          if (error) return fail(error);
          toast(`Added to ${fmtDay.format(new Date(planDate.value))}`);
        },
      }, h('label', { class: 'grow' }, 'Plan for ', planDate), h('button', { class: 'secondary' }, 'Add to plan')),
      r.ingredients.length
        ? [h('h2', {}, 'Ingredients'), h('ul', { class: 'ingredients' }, r.ingredients.map((i) => h('li', {}, i)))]
        : h('p', { class: 'note' }, 'No ingredients saved yet. Tap Edit to add them, or open the original recipe.'),
      r.steps.length ? [h('h2', {}, 'Method'), h('ol', { class: 'steps' }, r.steps.filter((s) => !s.startsWith('## ')).map((s) => h('li', {}, s)))] : null,
      r.notes && [h('h2', {}, 'Notes'), h('p', { class: 'pre' }, r.notes)],
      src && h('p', {}, h('a', { href: src, target: '_blank', rel: 'noopener noreferrer' }, 'Open the original recipe ↗')),
    ),
  );
  document.title = r.title + ' · RedGiraffes Recipes';
}

async function editView(id) {
  let r = { title: '', section: '', source_url: '', image_url: '', servings: '', prep_min: null, cook_min: null, total_min: null, ingredients: [], steps: [], notes: '' };
  if (id) {
    const { data, error } = await db.from('recipes').select('*').eq('id', id).single();
    if (error) throw error;
    r = data;
  }
  await loadRecipes();
  const f = {};
  const field = (name, label, el) => { f[name] = el; return h('label', { class: 'field' }, h('span', {}, label), el); };
  const secList = h('datalist', { id: 'sections' }, sections().map((s) => h('option', { value: s })));
  const num = (v) => h('input', { type: 'number', inputmode: 'numeric', min: '0', value: v ?? '' });
  const msg = h('p', { class: 'muted', role: 'status' });

  const importRow = h('div', { class: 'row' },
    h('button', {
      type: 'button', class: 'secondary', onclick: async () => {
        const url = safeUrl(f.source_url.value.trim());
        if (!url) { msg.textContent = 'Paste the recipe’s web address first.'; return; }
        msg.textContent = 'Fetching the recipe…';
        const { data, error } = await db.functions.invoke('import-recipe', { body: { url } });
        if (error || !data?.recipe) { msg.textContent = 'Couldn’t read a recipe from that page. You can type it in instead.'; return; }
        const x = data.recipe;
        if (x.title && !f.title.value) f.title.value = x.title;
        if (x.image) f.image_url.value = x.image;
        if (x.yield) f.servings.value = x.yield;
        if (x.prep) f.prep_min.value = x.prep;
        if (x.cook) f.cook_min.value = x.cook;
        if (x.total) f.total_min.value = x.total;
        if (x.ingredients?.length) f.ingredients.value = x.ingredients.join('\n');
        if (x.steps?.length) f.steps.value = x.steps.join('\n');
        msg.textContent = 'Filled in from the page — check it, then save.';
      },
    }, 'Fill in from link'));

  render(
    h('form', {
      class: 'card edit', onsubmit: async (e) => {
        e.preventDefault();
        const lines = (s) => s.split('\n').map((x) => x.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean);
        const n = (el) => (el.value === '' ? null : Math.max(0, parseInt(el.value, 10)));
        const row = {
          title: f.title.value.trim(), section: f.section.value.trim() || null, source_url: safeUrl(f.source_url.value.trim()),
          image_url: safeUrl(f.image_url.value.trim()), servings: f.servings.value.trim() || null,
          prep_min: n(f.prep_min), cook_min: n(f.cook_min), total_min: n(f.total_min),
          ingredients: lines(f.ingredients.value), steps: lines(f.steps.value), notes: f.notes.value.trim() || null,
        };
        const q = id ? db.from('recipes').update(row).eq('id', id).select('id').single() : db.from('recipes').insert(row).select('id').single();
        const { data, error } = await q;
        if (error) return fail(error);
        recipes = null; toast('Saved');
        location.hash = `#/r/${data.id}`;
      },
    },
      h('h1', {}, id ? 'Edit recipe' : 'Add a recipe'),
      field('source_url', 'Recipe web address', h('input', { type: 'url', value: r.source_url || '', placeholder: 'https://…', inputmode: 'url' })),
      importRow, msg,
      field('title', 'Name', h('input', { required: true, value: r.title })),
      field('section', 'Section', h('input', { value: r.section === '(no section)' ? '' : r.section || '', list: 'sections' })), secList,
      field('servings', 'Serves', h('input', { value: r.servings || '' })),
      h('div', { class: 'three' }, field('prep_min', 'Prep (min)', num(r.prep_min)), field('cook_min', 'Cook (min)', num(r.cook_min)), field('total_min', 'Total (min)', num(r.total_min))),
      field('ingredients', 'Ingredients — one per line', h('textarea', { rows: 8, value: r.ingredients.join('\n') })),
      field('steps', 'Method — one step per line', h('textarea', { rows: 10, value: r.steps.filter((s) => !s.startsWith('## ')).join('\n') })),
      field('image_url', 'Photo web address', h('input', { type: 'url', value: r.image_url || '' })),
      field('notes', 'Notes', h('textarea', { rows: 3, value: r.notes || '' })),
      h('div', { class: 'actions' },
        h('button', { class: 'primary' }, 'Save'),
        h('a', { class: 'button secondary', href: id ? `#/r/${id}` : '#/' }, 'Cancel'),
        id && h('button', {
          type: 'button', class: 'danger', onclick: async () => {
            if (!confirm(`Delete “${r.title}”? This can’t be undone.`)) return;
            const { error } = await db.from('recipes').delete().eq('id', id);
            if (error) return fail(error);
            recipes = null; toast('Deleted'); location.hash = '#/';
          },
        }, 'Delete'),
      ),
    ),
  );
}

async function pickRecipe() {
  await loadRecipes();
  const dlg = document.getElementById('picker');
  const q = document.getElementById('picker-q');
  const list = document.getElementById('picker-list');
  return new Promise((resolve) => {
    const draw = () => {
      const n = q.value.toLowerCase();
      list.replaceChildren(...recipes.filter((r) => !n || r.title.toLowerCase().includes(n)).slice(0, 60)
        .map((r) => h('li', {}, h('button', { type: 'button', class: 'pick', onclick: () => { dlg.close(); resolve(r); } }, r.title, h('small', {}, r.section || '')))));
    };
    q.value = ''; q.oninput = draw; draw();
    dlg.onclose = () => resolve(null);
    dlg.showModal(); q.focus();
  });
}

function weekFromParams(params) {
  const w = params.get('w');
  return w ? new Date(w + 'T00:00:00Z') : mondayOf(new Date());
}

async function planView(params) {
  const start = weekFromParams(params);
  const end = addDays(start, 6);
  const { data, error } = await db.from('plan').select('id,day,recipe_id,recipes(title,section)').gte('day', iso(start)).lte('day', iso(end)).order('created_at');
  if (error) throw error;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const nav = (n) => `#/plan?w=${iso(addDays(start, 7 * n))}`;
  render(
    h('div', { class: 'weeknav' },
      h('a', { class: 'button secondary', href: nav(-1), 'aria-label': 'Previous week' }, '‹'),
      h('h1', {}, `Week of ${fmtDay.format(start)}`),
      h('a', { class: 'button secondary', href: nav(1), 'aria-label': 'Next week' }, '›')),
    h('ul', { class: 'days' }, days.map((d) => {
      const items = data.filter((p) => p.day === iso(d));
      return h('li', { class: 'day' },
        h('div', { class: 'dayhead' }, h('h2', {}, fmtDay.format(d)),
          h('button', {
            class: 'secondary small', onclick: async () => {
              const r = await pickRecipe();
              if (!r) return;
              const { error } = await db.from('plan').insert({ recipe_id: r.id, day: iso(d) });
              if (error) return fail(error);
              route();
            },
          }, '+ Add')),
        items.length ? h('ul', { class: 'planned' }, items.map((p) => h('li', {},
          h('a', { href: `#/r/${p.recipe_id}` }, p.recipes?.title || 'Recipe'),
          h('button', {
            class: 'link', 'aria-label': `Remove ${p.recipes?.title}`, onclick: async () => {
              const { error } = await db.from('plan').delete().eq('id', p.id);
              if (error) return fail(error);
              route();
            },
          }, 'Remove')))) : h('p', { class: 'muted small' }, 'Nothing planned'));
    })),
    h('p', {}, h('a', { class: 'button primary', href: `#/shop?w=${iso(start)}` }, 'Shopping list for this week')),
  );
}

async function shopView(params) {
  const start = weekFromParams(params);
  const end = addDays(start, 6);
  const wk = iso(start);
  const [{ data: plan, error }, { data: marks, error: e2 }] = await Promise.all([
    db.from('plan').select('day,recipe_id,recipes(title,ingredients)').gte('day', wk).lte('day', iso(end)).order('day'),
    db.from('shopping').select('*').eq('week_start', wk).order('created_at'),
  ]);
  if (error) throw error;
  if (e2) throw e2;
  const lines = plan.flatMap((p) => (p.recipes?.ingredients || []).map((text) => ({ text, recipe: p.recipes.title })));
  const { buy, check } = buildList(lines);
  const marked = new Map(marks.map((m) => [m.item.toLowerCase(), m]));
  const extras = marks.filter((m) => m.is_extra);

  async function toggle(key, isExtra, box) {
    const m = marked.get(key.toLowerCase());
    if (m) {
      const { error } = await db.from('shopping').update({ checked: box.checked }).eq('id', m.id);
      if (error) return fail(error);
      m.checked = box.checked;
    } else {
      const { data, error } = await db.from('shopping').insert({ week_start: wk, item: key, is_extra: isExtra, checked: box.checked }).select().single();
      if (error) return fail(error);
      marked.set(key.toLowerCase(), data);
    }
  }
  const row = (it, isExtra = false) => {
    const key = isExtra ? it.item : it.key;
    const box = h('input', { type: 'checkbox', checked: !!marked.get(key.toLowerCase())?.checked, onchange: () => toggle(key, isExtra, box) });
    return h('li', {}, h('label', { class: 'check' }, box,
      h('span', {},
        isExtra ? it.item : [h('b', {}, it.name), it.amount ? h('span', { class: 'amt' }, ' · ' + it.amount) : null],
        !isExtra && h('small', {}, it.recipes.join(', ')))));
  };
  const extraIn = h('input', { placeholder: 'Add something else', 'aria-label': 'Add an item' });
  const isTicked = (k) => !!marked.get(k.toLowerCase())?.checked;
  const copyText = () => [
    ...buy.flatMap((g) => [`${g.aisle}:`, ...g.items.filter((i) => !isTicked(i.key)).map((i) => `- ${i.name}${i.amount ? ' (' + i.amount + ')' : ''}`)]),
    ...extras.filter((e) => !e.checked).map((e) => `- ${e.item}`),
  ].join('\n');

  render(
    h('div', { class: 'weeknav' },
      h('a', { class: 'button secondary', href: `#/shop?w=${iso(addDays(start, -7))}`, 'aria-label': 'Previous week' }, '‹'),
      h('h1', {}, `Shopping · ${fmtDay.format(start)}`),
      h('a', { class: 'button secondary', href: `#/shop?w=${iso(addDays(start, 7))}`, 'aria-label': 'Next week' }, '›')),
    plan.length
      ? h('p', { class: 'muted small' }, 'For: ', plan.map((p) => `${fmtDay.format(new Date(p.day))} ${p.recipes?.title}`).join(' · '), ' — ', h('a', { href: `#/plan?w=${wk}` }, 'change plan'))
      : h('p', { class: 'note' }, 'Nothing planned this week yet. ', h('a', { href: `#/plan?w=${wk}` }, 'Plan some meals')),
    buy.map((g) => [h('h2', { class: 'aisle' }, g.aisle), h('ul', { class: 'shop' }, g.items.map((i) => row(i)))]),
    extras.length ? [h('h2', { class: 'aisle' }, 'Extras'), h('ul', { class: 'shop' }, extras.map((e) => row(e, true)))] : null,
    h('form', {
      class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        const v = extraIn.value.trim();
        if (!v) return;
        const { error } = await db.from('shopping').upsert({ week_start: wk, item: v, is_extra: true }, { onConflict: 'week_start,item' });
        if (error) return fail(error);
        route();
      },
    }, extraIn, h('button', { class: 'secondary' }, 'Add')),
    check.length ? h('details', { class: 'cupboard' },
      h('summary', {}, `Check you have (${check.length}) — small amounts and cupboard staples`),
      h('ul', { class: 'shop' }, check.map((i) => row(i)))) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'secondary', onclick: async () => { await navigator.clipboard.writeText(copyText()); toast('Copied what’s left'); } }, 'Copy list'),
      navigator.share && h('button', { class: 'secondary', onclick: () => navigator.share({ title: 'Shopping list', text: copyText() }).catch(() => {}) }, 'Share'),
    ),
  );
}

// ---------- router ----------
async function route() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return signInView();
  tabs.hidden = false;
  signoutBtn.hidden = false;
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  const tab = parts[0] === 'plan' ? 'plan' : parts[0] === 'shop' ? 'shop' : parts[0] === 'new' ? 'new' : 'library';
  tabs.querySelectorAll('a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = 'RedGiraffes Recipes';
  try {
    if (parts[0] === 'r' && parts[1]) await recipeView(parts[1]);
    else if (parts[0] === 'edit' && parts[1]) await editView(parts[1]);
    else if (parts[0] === 'new') await editView(null);
    else if (parts[0] === 'plan') await planView(params);
    else if (parts[0] === 'shop') await shopView(params);
    else await libraryView(params);
  } catch (e) {
    if (e?.code === 'PGRST301' || e?.status === 401) return signInView();
    render(h('p', { class: 'note' }, 'Couldn’t load that. ', e?.message || ''));
    console.error(e);
  }
}

signoutBtn.addEventListener('click', async () => { await db.auth.signOut(); recipes = null; location.hash = '#/'; route(); });
// Reload fresh data when coming back to the app (e.g. after Sara changes the plan).
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { recipes = null; route(); } });
addEventListener('pageshow', (e) => { if (e.persisted) route(); });
addEventListener('hashchange', () => { scrollTo(0, 0); route(); });
db.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT') route(); });
route();
