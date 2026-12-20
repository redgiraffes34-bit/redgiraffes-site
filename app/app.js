// RedGiraffes Recipes v2 — private dinner planner for Paul and Sara.
// Plain modules, no build step. DOM is built with h() (no innerHTML), so it runs under Trusted Types.
import { buildList, scaleLine, recipeFactor, exactFactor, isFixedBatch, batchLabel } from './shop.js?v=202612201625s';
import { suggest, whyText, isDinner, freshKeys } from './suggest.js?v=202612201625s';
import { parseRecipeText } from './parse-text.js?v=202612201625s';

const SUPABASE_URL = 'https://xhyxptbfbuoovwnotiik.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vFxOgKP0Cwh9xhz1PoSwdA_1Yco9ttF';
const DEFAULT_SERVES = 2; // dinners default to two; big-batch bakes and pies stay as written

await new Promise((r) => (window.supabase ? r() : addEventListener('load', r, { once: true })));
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const titleEl = document.getElementById('page-title');
const fmtDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const fmtShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------- helpers ----------
function h(tag, props = {}, ...kids) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'value' || k === 'checked') el[k] = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function fill(el, ...nodes) { el.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false && n !== '')); }
function render(title, ...nodes) {
  queueMicrotask(() => { highlightId = null; });
  titleEl.textContent = title;
  document.title = title === 'RedGiraffes' ? 'RedGiraffes Recipes' : `${title} · RedGiraffes`;
  view.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false && n !== ''));
}
function toast(msg, action) {
  const t = document.getElementById('toast');
  t.replaceChildren(...[h('span', {}, msg), action ? h('button.link', { onclick: () => { t.hidden = true; action.run(); } }, action.label) : null].filter(Boolean));
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), action ? 6000 : 2600);
}
function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}
const iso = (d) => d.toISOString().slice(0, 10);
const utcDay = (s) => new Date(s + 'T00:00:00Z');
const todayUTC = () => { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())); };
function mondayOf(d) { const x = new Date(d); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; }
function addDays(d, n) { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; }
function mins(n) { if (!n) return null; return n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ' ' + (n % 60) + ' min' : ''}` : `${n} min`; }
function fail(e) { console.error(e); toast(e?.message || 'Something went wrong'); }
const img = (url, cls = '') => { const u = safeUrl(url); return u ? h('img', { class: cls, src: u, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: `noimg ${cls}` }); };
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* no haptics */ } };
let highlightId = null; // plan row to animate after the next render
const factorFor = (r, serves) => recipeFactor(r, serves);

// ---------- data ----------
const cache = { recipes: null, stats: new Map() };
async function loadRecipes(force = false) {
  if (cache.recipes && !force) return cache.recipes;
  const [{ data, error }, s] = await Promise.all([
    db.from('recipes').select('id,title,section,image_url,ingredients,total_min,base_servings,servings,source_url,created_at').order('title'),
    db.from('recipe_stats').select('*'),
  ]);
  if (error) throw error;
  if (s.error) throw s.error;
  cache.recipes = data.map(tidyRecipe);
  cache.stats = new Map(s.data.map((x) => [x.id, x]));
  return data;
}
// Post-it dishes may be saved with no ingredients or method at all.
function tidyRecipe(r) { if (r) { r.ingredients ||= []; r.steps = (r.steps || []).map(cleanStep).filter(Boolean); } return r; }
// Some imported methods arrive as HTML ("<p><span>Peel the garlic&#39;s…"): show plain text, a line per paragraph.
const ENTITIES = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', deg: '°', frac12: '½', frac14: '¼', frac34: '¾' };
function cleanStep(s) {
  s = String(s ?? '');
  if (!/[<&\u00a0]/.test(s)) return s.trim();
  return s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ')
    .split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
}
const isPostIt = (r) => !r.ingredients?.length;
const byId = (id) => cache.recipes?.find((r) => r.id === id);
const statOf = (id) => cache.stats.get(id) || { times_cooked: 0, last_cooked: null };
const invalidate = () => { cache.recipes = null; };

async function recentIds() {
  const since = iso(addDays(todayUTC(), -21));
  const [{ data: c }, { data: p }] = await Promise.all([
    db.from('cooked').select('recipe_id').gte('cooked_on', since),
    db.from('plan').select('recipe_id').gte('day', since).lt('day', iso(mondayOf(todayUTC()))),
  ]);
  return new Set([...(c || []), ...(p || [])].map((x) => x.recipe_id).filter(Boolean));
}

// ---------- live updates (Supabase Realtime) ----------
let live = [];
let lastRouteAt = 0;
function stopLive() { for (const ch of live) { try { db.removeChannel(ch); } catch { /* already gone */ } } live = []; }
// Each subscription gets a unique name: supabase-js reuses a channel with the same name, and adding
// listeners to one that is already subscribed throws.
const chName = (base) => `${base}-${Math.random().toString(36).slice(2, 10)}`;
function addLive(make) { try { live.push(make()); } catch (e) { console.warn('Live updates unavailable', e); } }
function watchPlan(from, to) {
  let t;
  addLive(() => db.channel(chName(`plan-${from}`)).on('postgres_changes', { event: '*', schema: 'public', table: 'plan' }, (p) => {
    const day = (p.new && p.new.day) || (p.old && p.old.day);
    if (day && (day < from || day > to)) return;
    if (Date.now() - lastRouteAt < 2500 || document.querySelector('dialog[open]')) return; // our own change, or busy
    clearTimeout(t); t = setTimeout(() => route(), 400);
  }).subscribe());
}
// Ticks made without signal are queued on the phone and sent when it's back online.
const PENDING = 'rg-pending';
const pending = () => { try { return JSON.parse(localStorage.getItem(PENDING)) || []; } catch { return []; } };
function queueTick(row) {
  const list = pending().filter((x) => !(x.week_start === row.week_start && x.item.toLowerCase() === row.item.toLowerCase()));
  list.push(row);
  localStorage.setItem(PENDING, JSON.stringify(list));
}
async function flushPending() {
  const list = pending();
  if (!list.length || !navigator.onLine) return;
  const { error } = await db.from('shopping').upsert(list, { onConflict: 'week_start,item' });
  if (!error) { localStorage.removeItem(PENDING); toast(`Synced ${list.length} tick${list.length === 1 ? '' : 's'} made offline`); }
}
addEventListener('online', () => { flushPending().then(() => { if (location.hash.startsWith('#/shop')) route(); }); });

// ---------- shared UI ----------
const sheet = document.getElementById('sheet');
function openSheet(title, body) {
  return new Promise((resolve) => {
    const close = (v) => { sheet.close(); resolve(v); };
    sheet.replaceChildren(h('div.sheet',
      h('div.sheet-head', h('h2', {}, title), h('button.icon', { 'aria-label': 'Close', onclick: () => close(null) }, '✕')),
      body(close)));
    sheet.onclose = () => resolve(null);
    sheet.onclick = (e) => { if (e.target === sheet) close(null); };
    sheet.showModal();
  });
}
async function pickRecipe(title = 'Choose a dinner') {
  await loadRecipes();
  return openSheet(title, (close) => {
    const q = h('input', { type: 'search', placeholder: 'Search recipes or ingredients', 'aria-label': 'Search', autocomplete: 'off' });
    const list = h('ul.pick-list');
    const draw = () => {
      const n = q.value.trim().toLowerCase();
      const rows = cache.recipes.filter((r) => !n || r.title.toLowerCase().includes(n) || r.ingredients.some((i) => i.toLowerCase().includes(n))).toSorted((a, b) => isDinner(b) - isDinner(a)).slice(0, 80);
      list.replaceChildren(...rows.map((r) => h('li', {}, h('button.pick', { type: 'button', onclick: () => close(r) },
        img(r.image_url, 'thumb'), h('span', {}, h('b', {}, r.title), h('small', {}, [r.section, mins(r.total_min)].filter(Boolean).join(' · ')))))));
    };
    q.addEventListener('input', draw);
    draw();
    return [q, list];
  });
}
function stepper(value, onChange, label = 'Serves') {
  let v = value;
  const out = h('output', {}, String(v));
  const set = (n) => { v = Math.max(1, Math.min(12, n)); out.textContent = String(v); onChange(v); };
  return h('div.stepper', { role: 'group', 'aria-label': label },
    h('span.muted', {}, label),
    h('button.icon', { type: 'button', 'aria-label': 'Fewer', onclick: () => set(v - 1) }, '−'), out,
    h('button.icon', { type: 'button', 'aria-label': 'More', onclick: () => set(v + 1) }, '+'));
}

// ---------- sign in ----------
async function signInView() {
  tabs.hidden = true;
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'email', required: true, placeholder: 'you@gmail.com', 'aria-label': 'Email address' });
  const msg = h('p.muted', { role: 'status' });
  render('RedGiraffes',
    h('section.card.signin',
      h('div.logo', { 'aria-hidden': 'true' }, '🦒'),
      h('h1', {}, 'Dinner, sorted.'),
      h('p.muted', {}, 'For Paul and Sara.'),
      h('button.primary.big', { onclick: () => db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }).catch(fail) }, 'Sign in with Google'),
      h('details.alt',
        h('summary', {}, 'Use an email link instead'),
        h('form.row', {
          onsubmit: async (e) => {
            e.preventDefault();
            const { error } = await db.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: location.origin + location.pathname } });
            msg.textContent = error ? 'That email can’t sign in here.' : 'Check your email for the sign-in link.';
          },
        }, email, h('button', {}, 'Send')), msg)));
}

// ---------- this week ----------
async function weekView(params) {
  const today = todayUTC();
  const start = params.get('w') ? mondayOf(utcDay(params.get('w'))) : mondayOf(today);
  const end = addDays(start, 6);
  await loadRecipes();
  const { data: plan, error } = await db.from('plan').select('id,day,recipe_id,servings,kind').gte('day', iso(start)).lte('day', iso(end)).order('created_at');
  if (error) throw error;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const isThisWeek = iso(start) === iso(mondayOf(today));
  const emptyDays = days.filter((d) => !plan.some((p) => p.day === iso(d)) && (!isThisWeek || d >= today));
  const cookCount = plan.filter((p) => p.kind === 'cook').length;
  let recent = null;
  const ctxFor = async (day, exclude = new Set()) => {
    recent ??= await recentIds();
    const planned = plan.filter((p) => p.kind === 'cook').map((p) => byId(p.recipe_id)).filter(Boolean);
    return { day, plannedIds: new Set(planned.map((r) => r.id)), plannedRecipes: planned, recentIds: recent, exclude };
  };

  async function suggestFor(day) {
    const s = suggest(cache.recipes, await ctxFor(day));
    if (!s) return toast('No more ideas — add some recipes!');
    const { data, error } = await db.from('plan').insert({ day: iso(day), recipe_id: s.recipe.id, servings: DEFAULT_SERVES, kind: 'cook' }).select().single();
    if (error) return fail(error);
    plan.push(data);
    highlightId = data.id; buzz();
    return s;
  }
  async function fillWeek(btn) {
    btn.disabled = true; btn.textContent = 'Planning…';
    for (const d of emptyDays) await suggestFor(d);
    toast(`Planned ${emptyDays.length} dinner${emptyDays.length === 1 ? '' : 's'} — swap any you don’t fancy`);
    route();
  }
  async function swap(p) {
    const s = suggest(cache.recipes, await ctxFor(utcDay(p.day), new Set([p.recipe_id])));
    if (!s) return;
    const prev = p.recipe_id;
    const { error } = await db.from('plan').update({ recipe_id: s.recipe.id }).eq('id', p.id);
    if (error) return fail(error);
    highlightId = p.id; buzz();
    route();
    toast(`Swapped for ${s.recipe.title}`, { label: 'Undo', run: async () => { await db.from('plan').update({ recipe_id: prev }).eq('id', p.id); route(); } });
  }
  async function more(p, r) {
    const choice = await openSheet(r.title, (close) => h('div.menu',
      h('button.menu-item', { onclick: () => close('swap') }, '↻  Swap for another idea'),
      h('button.menu-item', { onclick: () => close('move') }, '📅  Move to another night'),
      h('div.menu-item.static', h('span', {}, '👥  Cooking for'), stepper(p.servings, async (v) => { await db.from('plan').update({ servings: v }).eq('id', p.id); p.servings = v; })),
      h('a.menu-item', { href: `#/r/${r.id}?s=${p.servings}`, onclick: () => close(null) }, '📖  Open recipe'),
      h('button.menu-item.danger', { onclick: () => close('remove') }, '✕  Remove from plan')));
    if (choice === 'swap') return swap(p);
    if (choice === 'remove') return remove(p);
    if (choice === 'move') {
      const day = await openSheet('Move to…', (close) => h('ul.pick-list', days.filter((d) => iso(d) !== p.day && (!isThisWeek || d >= today)).map((d) => {
        const taken = plan.filter((x) => x.day === iso(d)).map((x) => (x.kind === 'cook' ? byId(x.recipe_id)?.title : x.kind === 'out' ? 'Eating out' : 'Leftovers')).join(', ');
        return h('li', {}, h('button.pick', { onclick: () => close(d) }, h('span', {}, h('b', {}, fmtWeekday.format(d)), h('small', {}, taken ? `${taken} — swaps places` : 'free'))));
      })));
      if (!day) return;
      const other = plan.find((x) => x.day === iso(day));
      await db.from('plan').update({ day: iso(day) }).eq('id', p.id);
      if (other) await db.from('plan').update({ day: p.day }).eq('id', other.id);
      highlightId = p.id; buzz();
      return route();
    }
    if (choice === null) route(); // servings may have changed
  }
  async function remove(p) {
    const { error } = await db.from('plan').delete().eq('id', p.id);
    if (error) return fail(error);
    route();
    const { id, ...row } = p;
    toast('Removed', { label: 'Undo', run: async () => { await db.from('plan').insert(row); route(); } });
  }
  async function setKind(day, kind) {
    const { error } = await db.from('plan').insert({ day: iso(day), kind, servings: 0 });
    if (error) return fail(error);
    route();
  }
  async function choose(day) {
    const r = await pickRecipe(`Dinner on ${fmtWeekday.format(day)}`);
    if (!r) return;
    const { error } = await db.from('plan').insert({ day: iso(day), recipe_id: r.id, servings: DEFAULT_SERVES, kind: 'cook' });
    if (error) return fail(error);
    route();
  }

  const dayCard = (d) => {
    const entries = plan.filter((p) => p.day === iso(d));
    const past = isThisWeek && d < today;
    if (past && !entries.length) return null;
    const isToday = iso(d) === iso(today);
    return h('li.day', { class: [isToday && 'today', past && 'past'].filter(Boolean).join(' ') },
      h('div.dayhead', h('h2', {}, fmtWeekday.format(d), h('span.date', {}, fmtShort.format(d))), isToday ? h('span.badge', {}, 'Tonight') : null),
      entries.map((p) => {
        if (p.kind === 'leftovers' || p.kind === 'out') {
          return h('div.meal.note-meal', h('span', {}, p.kind === 'out' ? '🍽️  Eating out' : '🥡  Leftovers'),
            h('button.icon', { 'aria-label': 'Remove', onclick: () => remove(p) }, '✕'));
        }
        const r = byId(p.recipe_id);
        if (!r) return null;
        return h('div.meal', { class: highlightId === p.id ? 'pop' : '' },
          h('a.meal-main', { href: `#/r/${r.id}?s=${p.servings}` }, img(r.image_url, 'thumb'),
            h('span', {}, h('b', {}, r.title), h('small', {}, [mins(r.total_min), isFixedBatch(r) ? (r.servings && /make|pie|loaf/i.test(r.servings) ? r.servings.split(',')[0] : 'as written') : (factorFor(r, p.servings) === 1 ? `for ${p.servings}` : `for ${p.servings} · ${batchLabel(factorFor(r, p.servings)).replace(' the recipe', '')}`)].filter(Boolean).join(' · ')))),
          h('div.meal-actions',
            isToday ? h('a.button.primary.small', { href: isPostIt(r) ? `#/r/${r.id}` : `#/cook/${r.id}?s=${p.servings}` }, isPostIt(r) ? 'Open' : 'Cook') : null,
            h('button.icon', { 'aria-label': `Swap ${r.title} for another idea`, title: 'Swap', onclick: () => swap(p) }, '↻'),
            h('button.icon', { 'aria-label': `More options for ${r.title}`, title: 'More', onclick: () => more(p, r) }, '⋯')));
      }),
      entries.length || past ? null : h('div.empty-actions',
        h('button.small.primary-soft', { onclick: async (e) => { e.currentTarget.disabled = true; const s = await suggestFor(d); if (s) { route(); const why = whyText(s.recipe, s.shared, d); toast(why ? `Suggested — ${why}` : 'Suggested — tap ↻ for another'); } } }, '✨ Suggest'),
        h('button.small', { onclick: () => choose(d) }, 'Choose'),
        h('button.small', { onclick: () => setKind(d, 'leftovers'), 'aria-label': 'Leftovers', title: 'Leftovers' }, '🥡'),
        h('button.small', { onclick: () => setKind(d, 'out'), 'aria-label': 'Eating out', title: 'Eating out' }, '🍽️')));
  };

  watchPlan(iso(start), iso(end));
  const nav = (n) => `#/?w=${iso(addDays(start, 7 * n))}`;
  render(isThisWeek ? 'This week' : `Week of ${fmtShort.format(start)}`,
    h('div.weeknav',
      h('a.button.icon', { href: nav(-1), 'aria-label': 'Previous week' }, '‹'),
      h('p', {}, `${fmtShort.format(start)} – ${fmtShort.format(end)}`, isThisWeek ? null : h('a.small', { href: '#/' }, ' · this week')),
      h('a.button.icon', { href: nav(1), 'aria-label': 'Next week' }, '›')),
    emptyDays.length >= 2 ? h('div.fill',
      h('button.primary.big', { onclick: (e) => fillWeek(e.currentTarget) }, `✨ Plan ${emptyDays.length} empty night${emptyDays.length === 1 ? '' : 's'} for me`),
      h('p.muted.small', {}, 'Quick on weeknights · nothing from the last 3 weeks · shares fresh ingredients')) : null,
    h('ul.days', days.map(dayCard)),
    h('p.center', {}, h('a.button.small', { href: '#/fridge' }, '🧊 Cook from what’s in the fridge')),
    cookCount ? h('a.button.primary.big.sticky-cta', { href: `#/shop?w=${iso(start)}` }, `🛒  Shopping list for ${cookCount} dinner${cookCount === 1 ? '' : 's'}`) : null);
}

// ---------- recipes library ----------
async function recipesView(params) {
  await loadRecipes();
  const anyCooked = [...cache.stats.values()].some((x) => x.times_cooked > 0);
  const defSort = anyCooked ? 'fav' : 'az';
  const state = { q: params.get('q') || '', f: params.get('f') || 'all', s: params.get('s') || '', sort: params.get('sort') || defSort };
  const sections = [...new Set(cache.recipes.map((r) => r.section).filter((s) => s && s !== '(no section)'))].sort();
  const search = h('input', { type: 'search', value: state.q, placeholder: `Search ${cache.recipes.length} recipes or an ingredient`, 'aria-label': 'Search recipes', autocomplete: 'off' });
  const list = h('ul.grid');
  const count = h('p.muted.small');
  const secSel = h('select', { 'aria-label': 'Section', onchange: () => { state.s = secSel.value; draw(); } },
    h('option', { value: '' }, 'All sections'), sections.map((s) => h('option', { value: s }, s)));
  secSel.value = state.s;
  const sortSel = h('select', { 'aria-label': 'Sort by', onchange: () => { state.sort = sortSel.value; draw(); } },
    h('option', { value: 'fav' }, 'Favourites'), h('option', { value: 'az' }, 'A–Z'), h('option', { value: 'recent' }, 'Recently made'),
    h('option', { value: 'forgot' }, 'Longest since made'), h('option', { value: 'quick' }, 'Quickest'), h('option', { value: 'new' }, 'Newest added'));
  sortSel.value = state.sort;
  const FILTERS = [['all', 'All'], ['quick', 'Under 30 min'], ['fresh', 'Not made lately'], ['never', 'Never made']];
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Filter' }, FILTERS.map(([k, label]) =>
    h('button.chip', { 'aria-pressed': String(state.f === k), onclick: (e) => { state.f = k; chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget))); draw(); } }, label)));
  const cutoff = iso(addDays(todayUTC(), -28));

  function draw() {
    const p = new URLSearchParams(Object.entries(state).filter(([k, v]) => v && !(k === 'f' && v === 'all') && !(k === 'sort' && v === defSort)));
    history.replaceState(null, '', '#/recipes' + (p.size ? '?' + p : ''));
    const n = state.q.toLowerCase();
    let rows = cache.recipes.filter((r) => (!state.s || r.section === state.s) &&
      (!n || r.title.toLowerCase().includes(n) || r.ingredients.some((i) => i.toLowerCase().includes(n))));
    if (state.f === 'quick') rows = rows.filter((r) => r.total_min && r.total_min <= 30);
    if (state.f === 'fresh') rows = rows.filter((r) => !statOf(r.id).last_cooked || statOf(r.id).last_cooked < cutoff);
    if (state.f === 'never') rows = rows.filter((r) => !statOf(r.id).times_cooked);
    if (state.sort === 'fav') rows = rows.toSorted((a, b) => statOf(b.id).times_cooked - statOf(a.id).times_cooked || (statOf(b.id).last_cooked || '').localeCompare(statOf(a.id).last_cooked || ''));
    if (state.sort === 'forgot') rows = rows.filter((r) => statOf(r.id).last_cooked).toSorted((a, b) => statOf(a.id).last_cooked.localeCompare(statOf(b.id).last_cooked));
    if (state.sort === 'new') rows = rows.toSorted((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    if (state.sort === 'recent') rows = rows.toSorted((a, b) => (statOf(b.id).last_cooked || '').localeCompare(statOf(a.id).last_cooked || ''));
    if (state.sort === 'quick') rows = rows.toSorted((a, b) => (a.total_min || 999) - (b.total_min || 999));
    count.textContent = `${rows.length} recipe${rows.length === 1 ? '' : 's'}`;
    favStrip.hidden = !!(state.q || state.s || state.f !== 'all');
    list.replaceChildren(...rows.map((r) => {
      const st = statOf(r.id);
      return h('li', {}, h('a.tile', { href: `#/r/${r.id}` }, st.times_cooked >= 3 ? h('span.fav', { 'aria-label': 'Favourite' }, '♥') : null, isPostIt(r) ? h('span.postit-tag', { 'aria-label': 'Post-it, no recipe yet' }, '📝') : null, img(r.image_url),
        h('span.title', {}, r.title),
        h('span.meta', {}, [mins(r.total_min), st.times_cooked ? `made ${st.times_cooked}×` : null].filter(Boolean).join(' · ') || r.section || '')));
    }));
  }
  const favs = cache.recipes.filter((r) => statOf(r.id).times_cooked > 0)
    .toSorted((a, b) => statOf(b.id).times_cooked - statOf(a.id).times_cooked).slice(0, 10);
  const favStrip = favs.length >= 3 ? h('section.strip', h('h2', {}, 'Your favourites'),
    h('ul.strip-list', favs.map((r) => h('li', {}, h('a.strip-card', { href: `#/r/${r.id}` }, img(r.image_url),
      h('b', {}, r.title), h('small', {}, `made ${statOf(r.id).times_cooked}×`)))))) : h('span', { hidden: true });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = search.value.trim(); draw(); }, 120); });
  draw();
  render('Recipes', h('div.search-row', search, h('a.button.fridge-btn', { href: '#/fridge', 'aria-label': 'What’s in the fridge?' }, '🧊 Fridge')), favStrip, chips, h('div.toolbar', secSel, sortSel), count, list,
    h('p.center', {}, h('button.link', { onclick: async () => { await db.auth.signOut(); invalidate(); location.hash = '#/'; route(); } }, 'Sign out')));
}

// ---------- what's in the fridge ----------
const norm = (t) => t.trim().toLowerCase().replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1');
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function planSheet(recipe, serves = DEFAULT_SERVES) {
  const start = todayUTC();
  const days = Array.from({ length: 10 }, (_, i) => addDays(start, i));
  const { data: plan } = await db.from('plan').select('day,kind,recipe_id').gte('day', iso(start)).lte('day', iso(days.at(-1)));
  const d = await openSheet('Which night?', (close) => h('ul.pick-list', days.map((day) => {
    const e = (plan || []).filter((p) => p.day === iso(day));
    const what = e.map((p) => (p.kind === 'cook' ? byId(p.recipe_id)?.title : p.kind === 'out' ? 'Eating out' : 'Leftovers')).filter(Boolean).join(', ');
    return h('li', {}, h('button.pick', { onclick: () => close(day) },
      h('span', {}, h('b', {}, iso(day) === iso(start) ? 'Tonight' : fmtWeekday.format(day)), h('small', {}, `${fmtShort.format(day)}${what ? ' · ' + what : ' · free'}`))));
  })));
  if (!d) return null;
  const { error } = await db.from('plan').insert({ day: iso(d), recipe_id: recipe.id, servings: serves, kind: 'cook' });
  if (error) { fail(error); return null; }
  buzz();
  toast(`Planned for ${fmtWeekday.format(d)}`, { label: 'See week', run: () => { location.hash = `#/?w=${iso(mondayOf(d))}`; } });
  return d;
}

async function fridgeView() {
  await loadRecipes();
  let have = [];
  try { have = JSON.parse(localStorage.getItem('rg-fridge')) || []; } catch { /* none */ }
  const save = () => localStorage.setItem('rg-fridge', JSON.stringify(have));
  const dinners = cache.recipes.filter((r) => isDinner(r) && r.ingredients.length);
  // the most common fresh ingredients across your recipes, for one-tap adding
  const freq = new Map();
  for (const r of dinners) for (const k0 of freshKeys(r)) { const k = k0.replace(/oe$/, 'o'); freq.set(k, (freq.get(k) || 0) + 1); }
  const common = [...freq].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 24);

  const input = h('input', { placeholder: 'Add what you’ve got, e.g. chicken', 'aria-label': 'Ingredient you have', enterkeyhint: 'done', autocomplete: 'off' });
  const haveEl = h('div.chips.have');
  const quick = h('div.chips.quick');
  const results = h('ul.fridge-list');
  const head = h('p.muted.small');

  function add(t) {
    const v = t.trim().toLowerCase();
    if (!v || have.some((x) => norm(x) === norm(v))) return;
    have.push(v); save(); buzz(); draw();
  }
  function draw() {
    haveEl.replaceChildren(...have.map((t) => h('button.chip.on', { 'aria-label': `Remove ${t}`, onclick: () => { have = have.filter((x) => x !== t); save(); draw(); } }, t, ' ✕')));
    quick.replaceChildren(...common.filter((k) => !have.some((t) => norm(t) === norm(k))).slice(0, 12).map((k) => h('button.chip', { onclick: () => add(k) }, '+ ' + k)));
    if (!have.length) { head.textContent = 'Add a few things from your fridge or cupboard and I’ll find dinners that use them.'; results.replaceChildren(); return; }
    const terms = have.map(norm);
    const scored = [];
    for (const r of dinners) {
      const lines = r.ingredients.map((l) => l.toLowerCase());
      const uses = have.filter((t, i) => lines.some((l) => new RegExp('\\b' + esc(terms[i])).test(l)));
      if (!uses.length) continue;
      const keys = [...freshKeys(r)].map((k) => k.replace(/oe$/, 'o'));
      const missing = keys.filter((k) => !terms.some((t) => norm(k).includes(t) || t.includes(norm(k))));
      const score = uses.length * 3 - missing.length * 0.8 + (r.total_min && r.total_min <= 30 ? 0.5 : 0) - (/side dish|\bsides?\b/i.test(r.title + ' ' + (r.section || '')) ? 3 : 0) - (statOf(r.id).last_cooked >= iso(addDays(todayUTC(), -14)) ? 2 : 0);
      scored.push({ r, uses, missing, score });
    }
    scored.sort((a, b) => b.score - a.score);
    head.textContent = scored.length ? `${scored.length} dinner${scored.length === 1 ? '' : 's'} use what you’ve got — best matches first` : 'No dinners use those — try fewer or different things.';
    results.replaceChildren(...scored.slice(0, 30).map(({ r, uses, missing }) => h('li.fridge-card',
      h('a.meal-main', { href: `#/r/${r.id}` }, img(r.image_url, 'thumb'),
        h('span', {}, h('b', {}, r.title),
          h('small', {}, [mins(r.total_min), `uses ${uses.join(', ')}`].filter(Boolean).join(' · ')),
          missing.length ? h('small.missing', {}, `Need: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` +${missing.length - 5}` : ''}`) : h('small.allset', {}, '✓ Nothing fresh to buy'))),
      h('div.fridge-actions',
        h('button.small.primary-soft', { onclick: () => planSheet(r) }, '📅 Plan'),
        missing.length ? h('button.small', {
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            const wk = iso(mondayOf(todayUTC()));
            const rowsToAdd = missing.map((m) => ({ week_start: wk, item: m.charAt(0).toUpperCase() + m.slice(1), is_extra: true }));
            const { error } = await db.from('shopping').upsert(rowsToAdd, { onConflict: 'week_start,item' });
            if (error) return fail(error);
            buzz(); toast(`Added ${missing.length} to this week’s list`, { label: 'Open list', run: () => { location.hash = '#/shop'; } });
          },
        }, '🛒 Add missing') : null))));
  }
  draw();
  render('What’s in the fridge?',
    h('form.row', { onsubmit: (e) => { e.preventDefault(); add(input.value); input.value = ''; } }, input, h('button.primary', {}, 'Add')),
    haveEl,
    h('details.quick-wrap', { open: !have.length }, h('summary', {}, 'Common ingredients'), quick),
    have.length ? h('p', {}, h('button.link', { onclick: () => { have = []; save(); draw(); } }, 'Clear all')) : null,
    head, results);
}

// ---------- one recipe ----------
async function recipeView(id, params) {
  const [{ data: r, error }, { data: cooked }] = await Promise.all([
    db.from('recipes').select('*').eq('id', id).single(),
    db.from('cooked').select('cooked_on').eq('recipe_id', id).order('cooked_on', { ascending: false }),
  ]);
  if (error) throw error;
  tidyRecipe(r);
  const postIt = isPostIt(r);
  const fixed = isFixedBatch(r) || !r.base_servings;
  let serves = fixed ? null : (+params.get('s') || DEFAULT_SERVES);
  const ingList = h('ul.ingredients');
  const batchNote = h('p.batch-note', { 'aria-live': 'polite' });
  const drawIng = () => {
    const f = fixed ? 1 : factorFor(r, serves);
    ingList.replaceChildren(...r.ingredients.map((i) => h('li', {}, scaleLine(i, f, fixed ? 1 : exactFactor(r, serves)))));
    batchNote.textContent = f === 1 ? (serves && serves !== r.base_servings ? `Recipe as written (serves ${r.base_servings}) covers ${serves}` : '') : `Showing ${batchLabel(f)} (it serves ${r.base_servings})`;
  };
  drawIng();
  const src = safeUrl(r.source_url);
  const { data: upcoming } = await db.from('plan').select('day').eq('recipe_id', id).gte('day', iso(todayUTC())).order('day').limit(1);
  const plannedNote = upcoming?.length ? h('p.planned-note', {}, `📅 Planned for ${iso(todayUTC()) === upcoming[0].day ? 'tonight' : fmtWeekday.format(utcDay(upcoming[0].day))}`) : null;
  const made = cooked?.length ? `Made ${cooked.length}× · last ${fmtShort.format(utcDay(cooked[0].cooked_on))}` : 'Not made yet';

  async function planIt() {
    const start = todayUTC();
    const days = Array.from({ length: 10 }, (_, i) => addDays(start, i));
    const { data: plan } = await db.from('plan').select('day,kind,recipe_id').gte('day', iso(start)).lte('day', iso(days.at(-1)));
    await loadRecipes();
    const d = await openSheet('Which night?', (close) => h('ul.pick-list', days.map((day) => {
      const e = (plan || []).filter((p) => p.day === iso(day));
      const what = e.map((p) => (p.kind === 'cook' ? byId(p.recipe_id)?.title : p.kind === 'out' ? 'Eating out' : 'Leftovers')).filter(Boolean).join(', ');
      return h('li', {}, h('button.pick', { onclick: () => close(day) },
        h('span', {}, h('b', {}, iso(day) === iso(start) ? 'Tonight' : fmtWeekday.format(day)), h('small', {}, `${fmtShort.format(day)}${what ? ' · ' + what : ' · free'}`))));
    })));
    if (!d) return;
    const { error } = await db.from('plan').insert({ day: iso(d), recipe_id: id, servings: serves || DEFAULT_SERVES, kind: 'cook' });
    if (error) return fail(error);
    toast(`Planned for ${fmtWeekday.format(d)}`, { label: 'See week', run: () => { location.hash = `#/?w=${iso(mondayOf(d))}`; } });
  }

  render(r.title,
    h('article.recipe',
      img(r.image_url, 'hero'),
      h('h1', {}, r.title),
      h('p.muted', {}, [r.section, mins(r.total_min) && `⏱ ${mins(r.total_min)}`, made].filter(Boolean).join(' · ')),
      plannedNote,
      h('div.actions',
        postIt ? null : h('a.button.primary.big', { href: `#/cook/${id}${serves ? '?s=' + serves : ''}`, onclick: (e) => { e.currentTarget.href = `#/cook/${id}${serves ? '?s=' + serves : ''}`; } }, '👩‍🍳  Start cooking'),
        h('button.big', { onclick: planIt }, '📅  Plan it')),
      postIt ? h('div.postit',
        h('p', {}, h('b', {}, '📝 Post-it dish'), ' — no ingredients saved yet, so it won’t add anything to the shopping list.'),
        h('a.button.small', { href: `#/edit/${id}` }, 'Add ingredients')) : [
        h('div.ing-head', h('h2', {}, 'Ingredients'),
          fixed ? h('span.muted.small', {}, r.servings ? (/make|loaf|pie|jar/i.test(r.servings) ? r.servings : `Makes ${r.servings}`) : 'As written') : stepper(serves, (v) => { serves = v; drawIng(); })),
        batchNote,
        ingList],
      r.steps.length ? [h('h2', {}, 'Method'), h('ol.steps', r.steps.filter((s) => !s.startsWith('## ')).map((s) => h('li', {}, s)))] : null,
      r.notes ? [h('h2', {}, 'Notes'), h('p.pre', {}, r.notes)] : null,
      h('div.footer-links',
        src ? h('a', { href: src, target: '_blank', rel: 'noopener noreferrer' }, 'Original recipe ↗') : null,
        h('a', { href: `#/edit/${id}` }, 'Edit'),
        h('button.link', { onclick: async () => { const { error } = await db.from('cooked').insert({ recipe_id: id }); if (error) return fail(error); invalidate(); toast('Marked as made'); route(); } }, 'Mark as made'))));
}

// ---------- cooking mode ----------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not supported or denied */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && document.body.classList.contains('cooking')) keepAwake(true); });

const timers = [];
function beep() {
  try {
    const ac = new AudioContext();
    [0, 0.35, 0.7].forEach((t) => { const o = ac.createOscillator(); const g = ac.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0.3, ac.currentTime + t); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.2); });
  } catch { /* no audio */ }
  navigator.vibrate?.([300, 150, 300, 150, 300]);
}
function startTimer(label, minutes, bar) {
  const t = { label, end: Date.now() + minutes * 60000 };
  timers.push(t);
  const tick = () => {
    const left = Math.round((t.end - Date.now()) / 1000);
    if (left <= 0) { beep(); toast(`⏰ ${label} — time’s up`); timers.splice(timers.indexOf(t), 1); drawTimers(bar); return; }
    t.text = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    drawTimers(bar);
    t.handle = setTimeout(tick, 1000);
  };
  tick();
}
function drawTimers(bar) {
  if (!bar.isConnected) return;
  bar.replaceChildren(...timers.map((t) => h('button.timer', { onclick: () => { clearTimeout(t.handle); timers.splice(timers.indexOf(t), 1); drawTimers(bar); }, 'aria-label': `${t.label} timer, tap to cancel` }, `⏱ ${t.text}`)));
}
const TIME_RE = /(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(hours?|hrs?|minutes?|mins?)\b/gi;

async function cookView(id, params) {
  const { data: r, error } = await db.from('recipes').select('*').eq('id', id).single();
  if (error) throw error;
  tidyRecipe(r);
  if (isPostIt(r)) { location.replace(`#/r/${id}`); return; }
  const serves = +params.get('s') || r.base_servings || null;
  const f = serves ? factorFor(r, serves) : 1;
  const steps = r.steps.filter((s) => !s.startsWith('## '));
  const total = steps.length + 2; // ingredients + steps + done
  let i = 0;
  const got = new Set();
  document.body.classList.add('cooking');
  keepAwake(true);
  const timerBar = h('div.timers');
  const stage = h('div.stage', { 'aria-live': 'polite' });
  const progress = h('div.progress', h('span'));
  const back = h('button.big', { onclick: () => go(i - 1) }, '‹ Back');
  const next = h('button.primary.big', { onclick: () => go(i + 1) }, 'Next ›');
  let speak = localStorage.getItem('rg-speak') === '1';
  const say = (text) => { if (!speak || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; u.rate = 0.95; speechSynthesis.speak(u); };
  const speakBtn = 'speechSynthesis' in window ? h('button.icon', { 'aria-pressed': String(speak), 'aria-label': 'Read steps aloud', title: 'Read aloud', onclick: () => { speak = !speak; localStorage.setItem('rg-speak', speak ? '1' : '0'); speakBtn.setAttribute('aria-pressed', String(speak)); if (speak && i > 0 && i <= steps.length) say(steps[i - 1]); else speechSynthesis.cancel(); } }, '🔊') : null;
  const exit = () => { try { speechSynthesis.cancel(); } catch { /* none */ } document.body.classList.remove('cooking'); keepAwake(false); location.hash = `#/r/${id}?s=${serves}`; };

  function go(n) {
    i = Math.max(0, Math.min(total - 1, n));
    progress.firstChild.style.width = `${(i / (total - 1)) * 100}%`;
    back.disabled = i === 0;
    next.hidden = i === total - 1;
    if (i === 0) {
      fill(stage, h('p.step-no', {}, f === 1 ? 'Get ready' : `Get ready · ${batchLabel(f)}`), h('h2', {}, 'Ingredients'),
        h('ul.check-list', r.ingredients.map((ing, k) => {
          const box = h('input', { type: 'checkbox', checked: got.has(k), onchange: () => (box.checked ? got.add(k) : got.delete(k)) });
          return h('li', {}, h('label.check', {}, box, h('span', {}, scaleLine(ing, f, serves ? exactFactor(r, serves) : 1))));
        })));
    } else if (i <= steps.length) {
      const text = steps[i - 1];
      const found = [...text.matchAll(TIME_RE)].map((m) => {
        const n = +(m[2] || m[1]); const isH = /^h/i.test(m[3]);
        return { label: m[0], minutes: isH ? n * 60 : n };
      }).filter((x) => x.minutes > 0 && x.minutes <= 600);
      say(text);
      fill(stage, h('p.step-no', {}, `Step ${i} of ${steps.length}`), h('p.step-text', {}, text),
        found.length ? h('div.timer-offers', found.map((x) => h('button', { onclick: () => startTimer(`Step ${i}`, x.minutes, timerBar) }, `⏱ Start ${x.label} timer`))) : null);
    } else {
      fill(stage, h('div.done', h('p.logo', {}, '🎉'), h('h2', {}, 'Enjoy!'),
        h('button.primary.big', { onclick: async (e) => { e.currentTarget.disabled = true; const { error } = await db.from('cooked').insert({ recipe_id: id }); if (error) return fail(error); invalidate(); toast('Logged as made'); exit(); } }, 'We made this ✓'),
        h('button.big', { onclick: exit }, 'Close without logging')));
    }
    stage.scrollTop = 0;
  }
  // swipe
  let x0 = null;
  stage.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  addEventListener('keydown', function keys(e) { if (!stage.isConnected) return removeEventListener('keydown', keys); if (e.key === 'ArrowRight' || e.key === ' ') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); });
  stage.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 60) go(i + (dx < 0 ? 1 : -1)); x0 = null; });

  render(r.title, h('div.cook',
    h('div.cook-head', h('button.icon', { 'aria-label': 'Close cooking mode', onclick: exit }, '✕'), h('b', {}, r.title), timerBar, speakBtn),
    progress, stage, h('div.cook-nav', back, next)));
  drawTimers(timerBar);
  go(0);
}

// ---------- shopping ----------
async function shopView(params) {
  const start = params.get('w') ? mondayOf(utcDay(params.get('w'))) : mondayOf(todayUTC());
  const end = addDays(start, 6);
  const wk = iso(start);
  await loadRecipes();
  await flushPending();
  const [{ data: plan, error }, { data: marks, error: e2 }] = await Promise.all([
    db.from('plan').select('day,recipe_id,servings,kind').eq('kind', 'cook').gte('day', wk).lte('day', iso(end)).order('day'),
    db.from('shopping').select('*').eq('week_start', wk).order('created_at'),
  ]);
  if (error) throw error;
  if (e2) throw e2;
  const meals = plan.map((p) => ({ ...p, r: byId(p.recipe_id) })).filter((m) => m.r);
  const lines = meals.flatMap((m) => m.r.ingredients.map((text) => ({ text, recipe: m.r.title, factor: factorFor(m.r, m.servings), exact: exactFactor(m.r, m.servings) })));
  const { buy, check } = buildList(lines);
  try { localStorage.setItem('rg-shop', JSON.stringify({ wk, range: `${fmtShort.format(start)} – ${fmtShort.format(end)}`, buy, check, extras: marks.filter((m) => m.is_extra).map((m) => m.item), ticked: marks.filter((m) => m.checked).map((m) => m.item.toLowerCase()) })); } catch { /* storage full */ }
  const marked = new Map(marks.map((m) => [m.item.toLowerCase(), m]));
  const extras = marks.filter((m) => m.is_extra);
  const isTicked = (k) => !!marked.get(k.toLowerCase())?.checked;
  const remaining = h('p.muted.small');
  const bar = h('div.shop-progress', { 'aria-hidden': 'true' }, h('span'));
  const allItems = [...buy.flatMap((g) => g.items.map((i) => i.key)), ...extras.map((e) => e.item)];
  const updateRemaining = () => {
    const left = allItems.filter((k) => !isTicked(k)).length;
    remaining.textContent = !allItems.length ? 'Nothing on the list yet' : left ? `${left} of ${allItems.length} to get` : 'All done 🎉';
    bar.firstChild.style.width = `${allItems.length ? ((allItems.length - left) / allItems.length) * 100 : 0}%`;
    bar.classList.toggle('done', !left && allItems.length > 0);
  };

  const rows = new Map();
  async function toggle(key, isExtra, li, checked) {
    li.classList.toggle('got', checked);
    if (checked) buzz(12);
    const row = { week_start: wk, item: marked.get(key.toLowerCase())?.item || key, is_extra: isExtra, checked };
    marked.set(key.toLowerCase(), { ...(marked.get(key.toLowerCase()) || {}), ...row });
    updateRemaining();
    let error;
    try { ({ error } = await db.from('shopping').upsert(row, { onConflict: 'week_start,item' })); } catch (e) { error = e; }
    if (error) { queueTick(row); toast('No signal — tick saved on this phone'); }
  }
  const row = (it, isExtra = false) => {
    const key = isExtra ? it.item : it.key;
    const box = h('input', { type: 'checkbox', checked: isTicked(key) });
    const li = h('li', { class: isTicked(key) ? 'got' : '' }, h('label.check', {}, box,
      h('span', {}, h('b', {}, isExtra ? it.item : it.name), !isExtra && it.amount ? h('span.amt', {}, it.amount) : null,
        !isExtra ? h('small', {}, it.recipes.join(', ')) : null)),
      isExtra ? h('button.icon', { 'aria-label': `Remove ${it.item}`, onclick: async () => { await db.from('shopping').delete().eq('id', it.id); route(); } }, '✕') : null);
    box.addEventListener('change', () => toggle(key, isExtra, li, box.checked));
    rows.set(key.toLowerCase(), { li, box });
    return li;
  };
  const extraIn = h('input', { placeholder: 'Add anything else (e.g. toilet roll)', 'aria-label': 'Add an item', enterkeyhint: 'done' });
  const toGet = () => buy.flatMap((g) => g.items.filter((i) => !isTicked(i.key)));
  const ocadoText = () => [...toGet().map((i) => i.name), ...extras.filter((e) => !isTicked(e.item)).map((e) => e.item)].join('\n');
  const listText = () => [
    ...buy.flatMap((g) => { const items = g.items.filter((i) => !isTicked(i.key)); return items.length ? [`${g.aisle}`, ...items.map((i) => `• ${i.name}${i.amount ? ' – ' + i.amount : ''}`), ''] : []; }),
    ...extras.filter((e) => !isTicked(e.item)).map((e) => `• ${e.item}`),
  ].join('\n').trim();
  updateRemaining();

  render('Shopping',
    h('div.weeknav',
      h('a.button.icon', { href: `#/shop?w=${iso(addDays(start, -7))}`, 'aria-label': 'Previous week' }, '‹'),
      h('p', {}, `${fmtShort.format(start)} – ${fmtShort.format(end)}`),
      h('a.button.icon', { href: `#/shop?w=${iso(addDays(start, 7))}`, 'aria-label': 'Next week' }, '›')),
    meals.length
      ? h('div.for', meals.map((m) => h('a.for-chip', { href: `#/r/${m.r.id}?s=${m.servings}` }, `${fmtDay.format(utcDay(m.day)).split(' ')[0]} · ${m.r.title}`)))
      : h('p.note', {}, 'No dinners planned this week. ', h('a', { href: `#/?w=${wk}` }, 'Plan the week')),
    meals.some((m) => isPostIt(m.r)) ? h('p.muted.small', {}, `📝 No ingredients saved for ${meals.filter((m) => isPostIt(m.r)).map((m) => m.r.title).join(', ')} — add what you need as extras.`) : null,
    meals.length ? bar : null,
    meals.length ? h('div.shop-actions',
      remaining,
      h('button.small', { onclick: async () => { await navigator.clipboard.writeText(ocadoText()); toast('Copied — in Ocado, paste into “Search multiple items”'); } }, 'Copy for Ocado'),
      navigator.share ? h('button.small', { onclick: () => navigator.share({ title: 'Shopping list', text: listText() }).catch(() => {}) }, 'Share') : null) : null,
    buy.map((g) => [h('h2.aisle', {}, g.aisle), h('ul.shop', g.items.map((i) => row(i)))]),
    extras.length ? [h('h2.aisle', {}, 'Extras'), h('ul.shop', extras.map((e) => row(e, true)))] : null,
    h('form.row.add-extra', {
      onsubmit: async (e) => {
        e.preventDefault();
        const v = extraIn.value.trim();
        if (!v) return;
        const { error } = await db.from('shopping').upsert({ week_start: wk, item: v, is_extra: true }, { onConflict: 'week_start,item' });
        if (error) return fail(error);
        route();
      },
    }, extraIn, h('button', {}, 'Add')),
    check.length ? h('details.cupboard',
      h('summary', {}, h('b', {}, `Check you have (${check.length})`), h('small', {}, 'Cupboard staples and small amounts')),
      h('ul.shop', check.map((i) => row(i)))) : null);

  // Live: ticks from the other phone appear straight away.
  addLive(() => db.channel(chName(`shop-${wk}`)).on('postgres_changes', { event: '*', schema: 'public', table: 'shopping', filter: `week_start=eq.${wk}` }, (p) => {
    if (p.eventType === 'DELETE') { if (p.old?.is_extra) route(); return; }
    const rec = p.new;
    if (!rec?.item) return;
    const k = rec.item.toLowerCase();
    const known = rows.get(k);
    marked.set(k, rec);
    if (known) {
      if (known.box.checked !== rec.checked) {
        known.box.checked = rec.checked;
        known.li.classList.toggle('got', rec.checked);
        known.li.classList.remove('remote'); void known.li.offsetWidth; known.li.classList.add('remote');
      }
      updateRemaining();
    } else if (rec.is_extra) route();
  }).subscribe());
  watchPlan(wk, iso(end));
}

// Offline in the supermarket: show the last list we loaded, ticks kept on this phone.
function offlineShop() {
  let snap;
  try { snap = JSON.parse(localStorage.getItem('rg-shop')); } catch { /* none */ }
  if (!snap) return render('Shopping', h('p.note', {}, 'You’re offline and there’s no saved list on this phone yet.'));
  const ticked = new Set(snap.ticked);
  const save = () => { snap.ticked = [...ticked]; localStorage.setItem('rg-shop', JSON.stringify(snap)); };
  const row = (key, name, amount) => {
    const box = h('input', { type: 'checkbox', checked: ticked.has(key.toLowerCase()) });
    const li = h('li', { class: box.checked ? 'got' : '' }, h('label.check', {}, box, h('span', {}, h('b', {}, name), amount ? h('span.amt', {}, amount) : null)));
    box.addEventListener('change', () => { box.checked ? ticked.add(key.toLowerCase()) : ticked.delete(key.toLowerCase()); li.classList.toggle('got', box.checked); save(); buzz(12); queueTick({ week_start: snap.wk, item: key, is_extra: snap.extras.includes(key), checked: box.checked }); });
    return li;
  };
  render('Shopping',
    h('p.note', {}, `📶 Offline — showing your list for ${snap.range}. Ticks are kept on this phone.`),
    snap.buy.map((g) => [h('h2.aisle', {}, g.aisle), h('ul.shop', g.items.map((i) => row(i.key, i.name, i.amount)))]),
    snap.extras.length ? [h('h2.aisle', {}, 'Extras'), h('ul.shop', snap.extras.map((e) => row(e, e)))] : null);
}

// ---------- add a recipe ----------
async function addView(params) {
  const shared = params.get('url') || (params.get('text') || '').match(/https?:\/\/\S+/)?.[0] || '';
  const link = h('input', { type: 'url', inputmode: 'url', placeholder: 'Paste a recipe link', value: shared, 'aria-label': 'Recipe link' });
  const msg = h('p.muted', { role: 'status' });
  const text = h('textarea', { rows: 8, placeholder: 'Paste the recipe — e.g. an Instagram caption or typed-up notes. Include the ingredients and the method.', 'aria-label': 'Recipe text', value: params.get('text') && !shared ? params.get('text') : '' });

  async function fromLink(btn) {
    const url = safeUrl(link.value.trim());
    if (!url) { msg.textContent = 'That doesn’t look like a web address.'; return; }
    btn.disabled = true; msg.textContent = 'Reading the recipe…';
    const { data, error } = await db.functions.invoke('import-recipe', { body: { url } });
    btn.disabled = false;
    if (error || !data?.recipe?.ingredients?.length) {
      msg.textContent = /instagram|tiktok|facebook|youtube/.test(url)
        ? 'Social posts don’t share the recipe with apps. Copy the caption and paste it below.'
        : 'Couldn’t read a recipe from that page. Paste the recipe text below instead.';
      textBox.open = true; text.focus();
      return;
    }
    const x = data.recipe;
    editForm({ title: x.title, source_url: url, image_url: x.image, servings: x.yield, base_servings: parseInt(x.yield) || null, prep_min: x.prep, cook_min: x.cook, total_min: x.total, ingredients: x.ingredients, steps: x.steps }, 'Check and save');
  }
  const textBox = h('details.card', { open: !!(params.get('text') && !shared) },
    h('summary', {}, h('b', {}, 'Paste recipe text'), h('small', {}, 'Instagram, TikTok, a cookbook, a message')),
    text,
    h('button.primary', {
      onclick: () => {
        const p = parseRecipeText(text.value);
        if (!p.ingredients.length) { msg.textContent = 'I couldn’t spot the ingredients — put each on its own line.'; return; }
        editForm({ title: p.title, source_url: safeUrl(link.value.trim()), ingredients: p.ingredients, steps: p.steps, total_min: p.total, base_servings: p.serves }, 'Check and save');
      },
    }, 'Read recipe'));

  render('Add a recipe',
    h('div.card.add',
      h('h2', {}, 'From a website'),
      h('div.row', link, h('button.primary', { onclick: (e) => fromLink(e.currentTarget) }, 'Get it')),
      msg),
    textBox,
    h('p.center', {}, h('button.link', { onclick: () => editForm({}, 'New recipe') }, 'Or type one in from scratch')),
    h('p.muted.small.center', {}, 'Tip: install the app on your home screen, then use Share → RedGiraffes from any recipe page.'));
  if (shared) fromLink(view.querySelector('.add .primary'));
}

// ---------- edit form (new or existing) ----------
async function editView(id) {
  const { data, error } = await db.from('recipes').select('*').eq('id', id).single();
  if (error) throw error;
  editForm(tidyRecipe(data), 'Edit recipe');
}
async function editForm(r0, heading) {
  await loadRecipes();
  const r = { title: '', section: '', source_url: '', image_url: '', servings: '', base_servings: null, prep_min: null, cook_min: null, total_min: null, ingredients: [], steps: [], notes: '', ...r0 };
  const f = {};
  const field = (name, label, el, hint) => { f[name] = el; return h('label.field', {}, h('span', {}, label), el, hint ? h('small.muted', {}, hint) : null); };
  const sections = [...new Set(cache.recipes.map((x) => x.section).filter((s) => s && s !== '(no section)'))].sort();
  const num = (v) => h('input', { type: 'number', inputmode: 'numeric', min: '0', value: v ?? '' });
  render(heading,
    h('form.card.edit', {
      onsubmit: async (e) => {
        e.preventDefault();
        const lines = (s) => s.split('\n').map((x) => x.replace(/^\s*(\d+[.)]|[-•*▢])\s*/, '').trim()).filter(Boolean);
        const n = (el) => (el.value === '' ? null : Math.max(0, parseInt(el.value, 10)));
        const row = {
          title: f.title.value.trim(), section: f.section.value.trim() || null, source_url: safeUrl(f.source_url.value.trim()),
          image_url: safeUrl(f.image_url.value.trim()), base_servings: n(f.base_servings), servings: f.base_servings.value || null,
          prep_min: n(f.prep_min), cook_min: n(f.cook_min), total_min: n(f.total_min) || ((n(f.prep_min) || 0) + (n(f.cook_min) || 0)) || null,
          ingredients: lines(f.ingredients.value), steps: lines(f.steps.value), notes: f.notes.value.trim() || null,
        };
        const q = r.id ? db.from('recipes').update(row).eq('id', r.id).select('id').single() : db.from('recipes').insert(row).select('id').single();
        const { data, error } = await q;
        if (error) return fail(error);
        invalidate(); toast('Saved');
        location.hash = `#/r/${data.id}`;
      },
    },
      field('title', 'Name', h('input', { required: true, value: r.title })),
      h('div.two',
        field('section', 'Section', h('input', { value: r.section === '(no section)' ? '' : r.section || '', list: 'sections' })),
        field('base_servings', 'Serves (as written)', num(r.base_servings))),
      h('datalist', { id: 'sections' }, sections.map((s) => h('option', { value: s }))),
      h('div.three', field('prep_min', 'Prep min', num(r.prep_min)), field('cook_min', 'Cook min', num(r.cook_min)), field('total_min', 'Total min', num(r.total_min))),
      field('ingredients', 'Ingredients', h('textarea', { rows: 9, value: r.ingredients.join('\n') }), 'One per line'),
      field('steps', 'Method', h('textarea', { rows: 10, value: r.steps.filter((s) => !s.startsWith('## ')).join('\n') }), 'One step per line'),
      field('notes', 'Notes', h('textarea', { rows: 2, value: r.notes || '' })),
      h('details', {}, h('summary', {}, 'Link and photo'),
        field('source_url', 'Recipe link', h('input', { type: 'url', value: r.source_url || '' })),
        field('image_url', 'Photo link', h('input', { type: 'url', value: r.image_url || '' }))),
      h('div.actions',
        h('button.primary.big', {}, 'Save'),
        h('a.button.big', { href: r.id ? `#/r/${r.id}` : '#/add' }, 'Cancel')),
      r.id ? h('p.center', {}, h('button.link.danger', {
        type: 'button', onclick: async () => {
          if (!confirm(`Delete “${r.title}”? This can’t be undone.`)) return;
          const { error } = await db.from('recipes').delete().eq('id', r.id);
          if (error) return fail(error);
          invalidate(); toast('Deleted'); location.hash = '#/recipes';
        },
      }, 'Delete recipe')) : null));
}

// ---------- router ----------
let routing = 0;
async function route() {
  const my = ++routing;
  lastRouteAt = Date.now();
  stopLive();
  const { data: { session } } = await db.auth.getSession();
  if (my !== routing) return;
  if (!session) return signInView();
  tabs.hidden = false;
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  const tab = { recipes: 'recipes', r: 'recipes', edit: 'recipes', shop: 'shop', add: 'add', cook: 'recipes', fridge: 'recipes' }[parts[0]] || 'week';
  tabs.querySelectorAll('a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (parts[0] !== 'cook' && document.body.classList.contains('cooking')) { document.body.classList.remove('cooking'); keepAwake(false); }
  try {
    if (parts[0] === 'r' && parts[1]) await recipeView(parts[1], params);
    else if (parts[0] === 'cook' && parts[1]) await cookView(parts[1], params);
    else if (parts[0] === 'edit' && parts[1]) await editView(parts[1]);
    else if (parts[0] === 'add') await addView(params);
    else if (parts[0] === 'fridge') await fridgeView();
    else if (parts[0] === 'recipes') await recipesView(params);
    else if (parts[0] === 'shop') await shopView(params);
    else await weekView(params);
  } catch (e) {
    if (e?.status === 401) return signInView();
    if (parts[0] === 'shop' && (!navigator.onLine || /fetch|network/i.test(e?.message || ''))) return offlineShop();
    console.error(e);
    render('Oops', h('p.note', {}, 'Couldn’t load that. ', e?.message || ''), h('button', { onclick: route }, 'Try again'));
  }
}

// Shared from another app (Web Share Target): /app/?url=…&text=…
{
  const sp = new URLSearchParams(location.search);
  if (sp.has('url') || sp.has('text')) {
    const p = new URLSearchParams();
    for (const k of ['url', 'text', 'title']) if (sp.get(k)) p.set(k, sp.get(k));
    history.replaceState(null, '', location.pathname + '#/add?' + p);
  }
}
addEventListener('hashchange', () => {
  const go = () => { scrollTo(0, 0); return route(); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) { const vt = document.startViewTransition(go); vt.ready.catch(() => {}); vt.finished.catch(() => {}); }
  else go();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !document.body.classList.contains('cooking') && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input,textarea')) { invalidate(); route(); }
});
db.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT') route(); });
route();
