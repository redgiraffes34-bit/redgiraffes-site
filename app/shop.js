// Turns recipe ingredient lines into a sensible shopping list:
// parse quantity / unit / item, tidy the name, merge across recipes,
// convert to UK units, group by aisle, and move small amounts and
// store-cupboard staples into a "check you have" section.

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅕': 0.2 };

// unit aliases -> canonical
const UNITS = [
  [/^(kg|kgs|kilo|kilos|kilograms?)$/, 'kg'], [/^(g|gr|grams?|gm|gms)$/, 'g'],
  [/^(mg)$/, 'mg'], [/^(ml|mls|millilit(re|er)s?)$/, 'ml'], [/^(l|lit(re|er)s?)$/, 'l'],
  [/^(tsp|tsps|teaspoons?|t)$/, 'tsp'], [/^(tbsp|tbsps|tbs|tablespoons?|tbl)$/, 'tbsp'],
  [/^(cups?|c)$/, 'cup'], [/^(oz|ounces?)$/, 'oz'], [/^(lb|lbs|pounds?)$/, 'lb'], [/^(pints?)$/, 'pint'],
  [/^(cloves?)$/, 'clove'], [/^(cans?|tins?|cartons?)$/, 'tin'], [/^(packs?|packets?|pkts?|pkgs?|packages?)$/, 'pack'],
  [/^(bunch(es)?)$/, 'bunch'], [/^(handfuls?)$/, 'handful'], [/^(pinch(es)?)$/, 'pinch'], [/^(dash(es)?|splash(es)?|drizzle)$/, 'dash'],
  [/^(sprigs?)$/, 'sprig'], [/^(slices?)$/, 'slice'], [/^(sticks?)$/, 'stick'], [/^(heads?)$/, 'head'], [/^(knobs?)$/, 'knob'],
  [/^(jars?)$/, 'jar'], [/^(sachets?)$/, 'sachet'], [/^(pots?|tubs?)$/, 'pot'], [/^(bags?)$/, 'bag'], [/^(bottles?)$/, 'bottle'],
  [/^(pieces?|pcs?)$/, 'piece'], [/^(stalks?|ribs?)$/, 'stalk'], [/^(fillets?)$/, 'fillet'], [/^(leaves|leaf)$/, 'leaf'], [/^(inch(es)?|in|cm|centimet(re|er)s?)$/, 'thumb'],
];
const WHOLE_UNITS = new Set(['tin', 'pack', 'jar', 'bag', 'bottle', 'pot', 'sachet', 'bunch', 'head', 'clove', 'fillet', 'piece', 'stalk', 'slice', 'stick']);
const SMALL_UNITS = new Set(['tsp', 'tbsp', 'pinch', 'dash', 'sprig', 'knob', 'mg']);

const PREP = /\b(finely|roughly|thinly|thickly|coarsely|freshly|lightly|very|well|chopped|diced|minced|sliced|grated|crushed|peeled|deseeded|seeded|trimmed|shredded|halved|quartered|cubed|torn|beaten|melted|softened|rinsed|drained|cooked|uncooked|boneless|skinless|skin-on|bone-in|room temperature|at room temperature|to taste|to serve|optional|plus extra|plus more|for garnish|to garnish|garnish|for serving|for frying|divided|packed|heaped|level|large|medium|small|big|good|fresh|ripe|whole|about|approx|roughly|zested|juiced|cut into [^,]*|into [^,]*|of)\b/g;

const SYNONYMS = [
  [/\bscallions?\b|\bgreen onions?\b|\bspring onions?\b/, 'spring onions'],
  [/\bcilantro\b|\bcoriander leaves\b|\bfresh coriander\b/, 'coriander'],
  [/\bzucchinis?\b|\bcourgettes?\b/, 'courgette'], [/\beggplants?\b|\baubergines?\b/, 'aubergine'],
  [/\bbell peppers?\b|\b(red|green|yellow|orange) peppers?\b/, 'peppers'], [/\bchil(l)?i(e)?s?\b(?! (powder|flakes|sauce|paste))/, 'chilli'],
  [/\bgarlic cloves?\b|\bcloves? (of )?garlic\b/, 'garlic'], [/\bgarlic\b(?! (powder|granules|salt|puree|paste))/, 'garlic'],
  [/\bheavy cream\b|\bdouble cream\b|\bwhipping cream\b/, 'double cream'], [/\bsingle cream\b|\blight cream\b/, 'single cream'],
  [/\bchicken (stock|broth)\b|\bchicken stock cubes?\b/, 'chicken stock'], [/\bbeef (stock|broth)\b|\bbeef stock cubes?\b/, 'beef stock'],
  [/\bvegetable (stock|broth)\b|\bveg stock\b/, 'vegetable stock'], [/\bground beef\b|\bbeef mince\b|\bminced beef\b/, 'beef mince'],
  [/\bground pork\b|\bpork mince\b/, 'pork mince'], [/\bground turkey\b|\bturkey mince\b/, 'turkey mince'],
  [/\bchicken breasts?( fillets?)?\b/, 'chicken breasts'], [/\bchicken thighs?( fillets?)?\b/, 'chicken thighs'],
  [/\bonions?\b(?! (powder|granules))/, 'onions'], [/\bcarrots?\b/, 'carrots'], [/\bpotatoe?s?\b/, 'potatoes'],
  [/\b(chopped|crushed|diced|plum) tomatoes\b|\btinned tomatoes\b|\bcanned tomatoes\b/, 'tinned tomatoes'], [/\btomatoe?s\b(?! (puree|paste))/, 'tomatoes'],
  [/\btomato (puree|paste)\b/, 'tomato purée'], [/\bparmesan( cheese)?\b|\bparmigiano[- ]reggiano\b/, 'parmesan'],
  [/\b(sharp |mature |strong )?cheddar( cheese)?\b/, 'cheddar'], [/\bmozzarella( cheese)?\b/, 'mozzarella'],
  [/\b(all[- ]purpose|plain) flour\b|^flour$/, 'plain flour'], [/\bcornflour\b|\bcorn ?starch\b/, 'cornflour'],
  [/\bextra[- ]virgin olive oil\b|\bolive oil\b/, 'olive oil'], [/\b(vegetable|sunflower|canola|rapeseed) oil\b|^oil$/, 'vegetable oil'],
  [/\bsoy sauce\b|\bsoya sauce\b|\btamari\b/, 'soy sauce'], [/\blemons?\b(?! (juice|zest))|\blemon (juice|zest)\b/, 'lemons'],
  [/\blimes?\b(?! (juice|zest))|\blime (juice|zest)\b/, 'limes'], [/\beggs?\b/, 'eggs'], [/\bbutter\b(?! beans)/, 'butter'],
  [/\b(sea |kosher |table |flaky )?salt\b(?! and pepper)/, 'salt'], [/\bsalt and (black )?pepper\b|\b(black )?pepper\b(?!corns)(?! flakes)/, 'black pepper'],
  [/\bbay leaf\b|\bbay leaves\b/, 'bay leaves'], [/\bmushrooms?\b/, 'mushrooms'], [/\bleeks?\b/, 'leeks'], [/\bcelery\b/, 'celery'],
];

const STAPLES = /\b(salt|black pepper|pepper|olive oil|vegetable oil|oil|sugar|caster sugar|brown sugar|honey|plain flour|self[- ]raising flour|cornflour|baking powder|bicarbonate|baking soda|vinegar|soy sauce|worcestershire|stock|stock cubes?|bay leaves|dried |paprika|cumin|coriander seeds|ground |turmeric|cinnamon|nutmeg|oregano|thyme|chilli flakes|chilli powder|garlic powder|onion powder|curry powder|garam masala|spice mix|seasoning|cajun|mustard|ketchup|mayonnaise|tomato purée|vanilla|sesame oil|fish sauce|sriracha|tabasco|water|ice)\b/;
const FRIDGE_STAPLES = /(?<!(coconut|almond|oat|soya?|condensed|evaporated|buttermilk) )\bmilk\b|(?<!(peanut|almond|cashew|nut|apple) )\bbutter\b/;

const AISLES = [
  ['Fruit & veg', /\b(onion|garlic|carrot|potato|(?<!tinned )tomato(?!.*(tin|purée|paste|sauce|passata|ketchup|salsa))|pepper(?!corn)s?$|peppers|courgette|aubergine|leek|celery|spinach|kale|lettuce|gem|rocket|cabbage|cauliflower|broccoli|mushroom|squash|pumpkin|sweet potato|parsnip|swede|beetroot|cucumber|avocado|lemon|lime|orange|apple|banana|berries|grapes|mango|pineapple|ginger|chilli|spring onions|shallot|coriander$|parsley|basil|mint|dill|chives|rosemary|sage$|thyme$|tarragon|fresh|herbs?|asparagus|green beans|peas$|sugar snap|mangetout|corn on|beansprouts|pak choi|fennel|radish|salad)/],
  ['Meat & fish', /\b(chicken|beef|pork|lamb|turkey|mince|chuck|brisket|roast|gammon|veal|venison|bacon|lardons|pancetta|chorizo|sausage|ham|prosciutto|steak|duck|salmon|cod|haddock|tuna steak|prawn|shrimp|fish|mussels|squid|anchov)/],
  ['Dairy & eggs', /\b(milk|cream|butter|cheese|cheddar|parmesan|mozzarella|feta|halloumi|ricotta|mascarpone|yogh?urt|crème fraîche|creme fraiche|eggs?|soured cream|sour cream|paneer|goats?)/],
  ['Bread & bakery', /\b(bread|tortilla|wrap|pitta|pita|naan|flatbread|baguette|rolls?|buns?|breadcrumbs|panko|brioche|pastry|puff|filo)/],
  ['Tins, jars & sauces', /\b(tin|tinned|can|canned|beans|chickpeas|lentils|coconut milk|passata|tomato purée|sauce|paste|pesto|stock|gravy|olives|capers|jalapeño|sweetcorn|tuna|curry paste|salsa|mustard|ketchup|mayonnaise|vinegar|soy sauce)/],
  ['Pasta, rice & grains', /\b(pasta|spaghetti|penne|linguine|rigatoni|fusilli|tagliatelle|lasagne|lasagna|macaroni|orzo|gnocchi|noodles|rice|couscous|quinoa|bulgur|oats|flour|polenta)/],
  ['Herbs & spices', /\b(salt|pepper|paprika|cumin|turmeric|cinnamon|nutmeg|oregano|thyme|bay|chilli flakes|chilli powder|powder|garam masala|spice|seasoning|cajun|dried|seeds|cloves$|cardamom|star anise)/],
  ['Frozen', /\b(frozen)/],
  ['Drinks', /\b(wine|beer|ale|cider|stout|lager|sherry|port|brandy|rum|vodka|gin|whisk(e)?y|juice)/],
  ['Baking & cupboard', /\b(sugar|honey|syrup|baking|bicarbonate|vanilla|cocoa|chocolate|nuts|almonds|walnuts|cashews|pine nuts|raisins|dried fruit|oil)/],
];

const CUP_ML = 240;
const CUP_G = [[/yogh?urt|crème fraîche|creme fraiche|sour cream/, 245], [/rice/, 185], [/flour/, 125], [/sugar/, 200], [/cheese|cheddar|parmesan|mozzarella/, 100], [/peas|sweetcorn|corn/, 140], [/spinach|kale|rocket/, 30], [/oats/, 90], [/breadcrumbs|panko/, 60], [/nuts|almonds|cashews/, 140], [/beans|chickpeas|lentils/, 180], [/pasta|macaroni|orzo/, 100], [/broccoli|cauliflower|mushrooms|tomatoes|onions|carrots|peppers|celery|courgette/, 120]];
const LIQUID = /\b(milk|cream|stock|broth|water|wine|juice|oil|vinegar|sauce|passata|coconut milk|beer|cider)\b/;

function num(s) {
  s = s.trim();
  if (FRACTIONS[s] != null) return FRACTIONS[s];
  let m = s.match(/^(\d+)\s*([¼½¾⅓⅔⅛⅕])$/);
  if (m) return +m[1] + FRACTIONS[m[2]];
  m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return +m[1] + m[2] / m[3];
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) return m[1] / m[2];
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const QTY = String.raw`(\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[¼½¾⅓⅔⅛⅕]|[¼½¾⅓⅔⅛⅕]|\d+(?:[.,]\d+)?)`;

// Some sites (HelloFresh) write units as "200 milliliter(s)", "75 grams", "2 unit(s)", "1 carton(s)".
export function tidyUnits(t) {
  return String(t)
    .replace(/(\d)\s*millilit(?:er|re)s?\(s\)/gi, '$1ml').replace(/(\d)\s*millilit(?:er|re)s?\b/gi, '$1ml')
    .replace(/(\d)\s*grams?\b/gi, '$1g').replace(/(\d)\s*kilograms?\b/gi, '$1kg')
    .replace(/(\d)\s*units?\(s\)\s*/gi, '$1 ')
    .replace(/\b([a-z]+?)\((?:e?s)\)/gi, '$1');
}
export function parseLine(raw) {
  raw = tidyUnits(raw);
  raw = raw.replace(/(^|\s)(\d+)-(\d+\/\d+)/, '$1$2 $3');
  let s = ' ' + raw.toLowerCase().replace(/\u00a0/g, ' ').replace(/[–—]/g, '-') + ' ';
  s = s.replace(/\([^)]*\)/g, ' ');                       // drop (notes)
  s = s.replace(/\b(a|an|one)\s+(?=[a-z])/, ' 1 ');        // "a pinch" -> "1 pinch"
  s = s.replace(/\bhalf\s+(an?\s+)?/, ' 0.5 ');
  let qty = null, unit = null, size = null;
  // "1 x 400g tin ..." / "2 (400g) tins" / "400g tin"
  let m = s.match(new RegExp(String.raw`^\s*(?:${QTY}\s*(?:[x×]\s*|\s+))?(\d+(?:\.\d+)?)\s*(g|ml)\s+(tins?|cans?|cartons?|jars?|packs?|packets?|pots?|tubs?|bags?|bottles?)\b`));
  if (m) { qty = m[1] ? num(m[1]) : 1; size = `${m[2]}${m[3]}`; unit = 'tin'; for (const [re, u] of UNITS) if (re.test(m[4])) unit = u; s = s.slice(m[0].length); }
  if (!m) {
    m = s.match(new RegExp(String.raw`^\s*${QTY}(?:\s*(?:-|to)\s*${QTY})?\s*(?:(?:heaped|heaping|level|generous|large|small|medium|big|good|scant|rounded|x)\s+)*([a-z]+\.?)?\b`));
    if (m) {
      qty = num(m[2] ?? m[1]);               // use the top of a range
      const word = (m[3] || '').replace(/\.$/, '');
      let found = null;
      for (const [re, u] of UNITS) if (re.test(word)) { found = u; break; }
      if (found) { unit = found; s = s.slice(m[0].length); }
      else s = s.slice(m[0].length - (m[3] || '').length);
    }
  }
  if (unit === 'thumb') { unit = 'piece'; qty = 1; }
  if (unit === 'pint') { unit = 'ml'; qty = qty * 568; }
  if (unit === 'oz') { unit = 'g'; qty = Math.round(qty * 28); }
  if (unit === 'lb') { unit = 'g'; qty = Math.round(qty * 454); }
  if (unit === 'l') { unit = 'ml'; qty = qty * 1000; }
  if (unit === 'kg') { unit = 'g'; qty = qty * 1000; }

  // name: before the first comma, without prep words
  let name = s.split(/,| - | – |;| or /)[0];
  name = name.replace(PREP, ' ').replace(/\b(fl|x)\b/g, ' ').replace(/[^a-zà-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim();
  const first = name.split(' ')[0];
  for (const [re, u] of UNITS) if (name.includes(' ') && re.test(first)) { if (!unit) unit = u; name = name.slice(first.length).trim(); break; }
  if (unit === 'thumb') { unit = 'piece'; qty = 1; }
  if (unit === 'kg') { unit = 'g'; qty *= 1000; }
  if (unit === 'l') { unit = 'ml'; qty *= 1000; }
  if (!/\b(soup|sauce|stock|powder|paste|purée|puree|granules|seasoning|ketchup|chutney|pesto|juice)\b/.test(name) || /^(chicken|beef|vegetable) stock/.test(name)) {
    for (const [re, canon] of SYNONYMS) if (re.test(name)) { name = canon; break; }
  }
  if (!name) name = raw.trim().toLowerCase();
  if (unit === 'leaf' && /^bay$/.test(name)) { name = 'bay leaves'; unit = null; }
  if (/^bay leaf$/.test(name)) name = 'bay leaves';
  if (name === 'tomatoes' && (unit === 'tin' || /\b(tins?|cans?|canned|tinned|cartons?)\b|\b(chopped|crushed|diced|plum) tomatoes/.test(raw.toLowerCase()))) name = 'tinned tomatoes';

  if (unit === 'cup') {
    if (LIQUID.test(name)) { unit = 'ml'; qty = (qty || 1) * CUP_ML; }
    else { const g = CUP_G.find(([re]) => re.test(name)); if (g) { unit = 'g'; qty = Math.round((qty || 1) * g[1]); } }
  }
  // Some sites drop the unit ("100 Baby Spinach"): big bare numbers are grams or ml.
  if (!unit && qty >= 20) unit = LIQUID.test(name) ? 'ml' : 'g';
  name = name.replace(/^(piece|pieces)\s+/, '');
  return { raw, qty, unit, size, name };
}

function aisleOf(name) {
  if (/coconut/.test(name)) return 'Tins, jars & sauces';
  for (const [aisle, re] of AISLES) if (re.test(name)) return aisle;
  return 'Other';
}

function roundNice(n, unit) {
  if (unit === 'g' || unit === 'ml') {
    if (n >= 1000) return `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)} ${unit === 'g' ? 'kg' : 'litres'}`;
    const step = n > 200 ? 50 : n > 50 ? 10 : 5;
    return `${Math.ceil(n / step) * step} ${unit}`;
  }
  const r = Math.round(n * 4) / 4;
  const whole = Math.floor(r), frac = r - whole;
  const f = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[frac] || '';
  return (whole ? String(whole) : '') + f || String(r);
}
const plural = (u, n) => (n > 1 && !['g', 'ml', 'kg'].includes(u) ? (u.endsWith('ch') ? u + 'es' : u === 'leaf' ? 'leaves' : u + 's') : u);

function describe(parts) {
  // parts: [{qty, unit, size}] for one item, already merged by unit
  return parts.map(({ qty, unit, size }) => {
    if (qty == null) return null;
    if (!unit || WHOLE_UNITS.has(unit)) qty = qty < 0.2 ? qty : Math.ceil(qty - 0.01);
    if (size) return `${roundNice(qty)} × ${size} ${plural(unit, qty)}`;
    if (!unit) return roundNice(qty);
    if (unit === 'g' || unit === 'ml') return roundNice(qty, unit);
    return `${roundNice(qty)} ${plural(unit, qty)}`;
  }).filter(Boolean).join(' + ');
}

const KEEP_S = /(peas|hummus|asparagus|couscous|lentils|chickpeas|oats|noodles|beans|leaves|chives|greens|sprouts|brussels|lardons|breadcrumbs|crisps|flakes|onions|carrots|potatoes|tomatoes|leeks|mushrooms|peppers|eggs|lemons|limes|spring onions|chicken breasts|chicken thighs|bay leaves)$/;
function singular(name) {
  if (KEEP_S.test(name)) return name;
  if (/(ies)$/.test(name)) return name.replace(/ies$/, 'y');
  if (/(oes)$/.test(name)) return name.replace(/es$/, '');
  if (/[^s]s$/.test(name)) return name.slice(0, -1);
  return name;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const VOLUME = new Set(['cup', 'tbsp', 'tsp', 'ml', 'dash', 'pinch']);
function tidyAmounts(it) {
  const parts = [...it.amounts.values()];
  const count = parts.find((a) => !a.unit && !a.size);
  // Citrus: tablespoons/ml of juice -> whole fruit (about 3 tbsp / 45 ml each).
  if (/^(lemons|limes|orange)$/.test(it.key)) {
    let fruit = count?.any ? count.qty : 0;
    for (const a of parts) if (a.any) fruit += a.unit === 'tbsp' ? a.qty / 3 : a.unit === 'tsp' ? a.qty / 9 : a.unit === 'ml' ? a.qty / 45 : a.unit === 'cup' ? a.qty * 5 : 0;
    it.amounts = new Map([['|', { qty: Math.max(1, fruit), unit: null, size: null, any: true }]]);
    it.smallOnly = false;
    return;
  }
  // Garlic: everything in cloves.
  if (it.key === 'garlic') {
    let cloves = 0;
    for (const a of parts) if (a.any) cloves += a.unit === 'tsp' ? a.qty : a.unit === 'tbsp' ? a.qty * 3 : a.unit === 'head' ? a.qty * 10 : a.qty;
    it.amounts = new Map([['clove|', { qty: Math.max(1, cloves), unit: 'clove', size: null, any: true }]]);
    it.smallOnly = false;
    return;
  }
  // Tinned things given by weight → whole 400 g tins.
  if (/^(tinned tomatoes|chickpea|.*beans?|coconut milk|sweetcorn|lentils|passata)$/.test(it.key) || /tinned|canned/.test(it.key)) {
    let tins = 0, other = false, measured = 0, mu = '', counted = false;
    for (const a of parts) {
      if (!a.any) continue;
      if (a.unit === 'g' || a.unit === 'ml') { tins += a.qty / 400; measured += a.qty; mu = a.unit; }
      else if (a.unit === 'tin' || !a.unit) { tins += a.qty; counted = true; }
      else other = true;
    }
    if (tins && !other) { const sz = /coconut milk|passata/.test(it.key) ? '400ml' : '400g'; const whole = Math.max(1, Math.round(tins + 0.2)); if (measured && !counted && whole * 400 - measured >= 80) it.need = `${Math.round(measured / 10) * 10}${/400ml/.test(sz) ? 'ml' : mu}`; it.amounts = new Map([[`tin|${sz}`, { qty: Math.max(1, Math.round(tins + 0.2)), unit: 'tin', size: sz, any: true }]]); return; }
  }
  // Fresh produce counted in some recipes and measured in cups/spoons in others: keep the count, note the extra.
  if (count?.any && parts.some((a) => VOLUME.has(a.unit))) {
    for (const [k, a] of it.amounts) if (VOLUME.has(a.unit)) it.amounts.delete(k);
    count.qty += 1;
  }
}

// lines: [{text, recipe}]  -> { buy: [{aisle, items:[...]}], check: [...] }
// Things served one per person (fillets, breasts, steaks…) scale to the exact number of people,
// not to the nearest half-batch: 4 people from a 3-fillet recipe is 4 fillets, not 5.
export const PORTION_RE = /\b(fillets?|breasts?|steaks?|chops?|thighs?|drumsticks?|legs? of|burgers?|patties|sausages?|portions?|escalopes?|cutlets?)\b/i;
export function exactFactor(r, serves) {
  if (!serves || isFixedBatch(r) || !r.base_servings) return recipeFactor(r, serves);
  return serves / r.base_servings;
}
export function buildList(lines) {
  const items = new Map();
  for (const { text, recipe, factor: batch = 1, exact } of lines) {
    const factor = exact != null && PORTION_RE.test(text) ? exact : batch;
    const p = parseLine(text);
    if (/^(boiling |cold |warm |hot )?(water|ice)\b/.test(p.name)) continue;
    const key = singular(p.name);
    if (!items.has(key)) items.set(key, { key, name: cap(p.name), amounts: new Map(), recipes: new Set(), lines: [], smallOnly: true });
    const it = items.get(key);
    it.recipes.add(recipe);
    it.lines.push(`${text} — ${recipe}`);
    const ukey = `${p.unit || ''}|${p.size || ''}`;
    const prev = it.amounts.get(ukey) || { qty: 0, unit: p.unit, size: p.size, any: false };
    if (p.qty != null) { prev.qty += p.qty * factor; prev.any = true; }
    it.amounts.set(ukey, prev);
    if (!SMALL_UNITS.has(p.unit)) it.smallOnly = false;
  }
  const buy = new Map();
  const check = [];
  for (const it of items.values()) {
    tidyAmounts(it);
    const herb = /^(coriander|parsley|basil|mint|dill|chives|rosemary|tarragon|sage|thyme)$/.test(it.key) && ![...it.amounts.values()].some((a) => a.unit === 'g');
    it.amount = herb ? '1 bunch or pot' : describe([...it.amounts.values()].map((a) => ({ ...a, qty: a.any ? a.qty : null })));
    if (it.need) it.amount += ` (${it.need} needed)`;
    it.recipes = [...it.recipes];
    if (herb) it.smallOnly = false;
    const nm = it.name.toLowerCase();
    const staple = STAPLES.test(nm) || /^cloves?$/.test(nm) || (FRIDGE_STAPLES.test(nm) && !/cream|cheese/.test(nm));
    if (staple || it.smallOnly) { check.push(it); continue; }
    const aisle = aisleOf(nm);
    if (!buy.has(aisle)) buy.set(aisle, []);
    buy.get(aisle).push(it);
  }
  const order = [...AISLES.map(([a]) => a), 'Other'];
  return {
    buy: order.filter((a) => buy.has(a)).map((a) => ({ aisle: a, items: buy.get(a).sort((x, y) => x.name.localeCompare(y.name)) })),
    check: check.sort((x, y) => x.name.localeCompare(y.name)),
  };
}

// Scale the leading quantity of an ingredient line for display ("2 onions" x2 -> "4 onions").
// ---- scaling policy ----
// Recipes that make a set number of things (pies, a loaf, jars) or are bakes don't scale.
const MAKES_TEXT = /\b(makes?|loaf|loaves|cakes?|muffins?|cookies?|biscuits?|buns?|rolls?|jars?|pies|puds?|pieces?|slices?|bars?|squares?|scones?|dumplings?|portions? of)\b/i;
const BAKE_TITLE = /\b(cakes?|loaf|bread|brack|muffins?|cookies?|brownies?|biscuits?|scones?|tarts?|pastr(y|ies)|pasties|pies?|yorkshire|puddings?|crumble|jam|chutney|pickles?|focaccia|pizza dough|buns?|rolls|dumplings|pelmeni|pierogi|gyoza)\b/i;
const BAKE_SECTION = /^(desert|dessert|bread|jams and chutney|baking)$/i;
export function isFixedBatch(r) {
  return MAKES_TEXT.test(r.servings || '') || BAKE_TITLE.test(r.title || '') || BAKE_SECTION.test(r.section || '');
}
// Whole or half batches only, never less than you need: 6→4 = 1×, 2→4 = 2×, 3→4 = 1½×, 8→4 = ½×.
export function batchFactor(base, serves) {
  if (!base || !serves) return 1;
  return Math.max(0.5, Math.ceil((serves / base) * 2 - 0.01) / 2);
}
export function recipeFactor(r, serves) {
  if (!serves || !r.base_servings || isFixedBatch(r)) return 1;
  return batchFactor(r.base_servings, serves);
}
export const batchLabel = (f) => (f === 1 ? '' : `${{ 0.5: '½', 1.5: '1½', 2.5: '2½' }[f] || f}× the recipe`);

const UNIT_WORD = String.raw`(lbs?|pounds?|oz|ounces?|fl\.?\s?oz|pints?|g|grams?|kg|kilos?|ml|l|litres?|liters?|cups?|tbsps?|tablespoons?|tbs|tsps?|teaspoons?|tins?|cans?|cartons?|packs?|packets?|jars?|cubes?|sachets?|bags?|bottles?|pinch(?:es)?|dash(?:es)?|splash(?:es)?|cloves?|slices?|sprigs?|handfuls?|bunch(?:es)?|sticks?|stalks?|heads?|fillets?|pieces?)`;
const SINGULAR = { lbs: 'lb', pounds: 'pound', ounces: 'ounce', pints: 'pint', grams: 'gram', cups: 'cup', tbsps: 'tbsp', tablespoons: 'tablespoon', tsps: 'tsp', teaspoons: 'teaspoon', tins: 'tin', cans: 'can', cartons: 'carton', packs: 'pack', packets: 'packet', jars: 'jar', cubes: 'cube', sachets: 'sachet', bags: 'bag', bottles: 'bottle', cloves: 'clove', slices: 'slice', sprigs: 'sprig', handfuls: 'handful', bunches: 'bunch', sticks: 'stick', stalks: 'stalk', heads: 'head', fillets: 'fillet', pieces: 'piece', litres: 'litre', liters: 'liter' };
const PLURAL = Object.fromEntries(Object.entries(SINGULAR).map(([p, s]) => [s, p]));

const quarters = (v, min = 0.25) => {
  v = Math.max(min, v);
  const r = Math.round(v * 4) / 4, w = Math.floor(r), f = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[r - w] || '';
  return (w ? String(w) : '') + f || '¼';
};
const roundMetric = (v) => (v >= 200 ? Math.round(v / 10) * 10 : v >= 20 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v)));

// Format one amount for the unit it's in, after scaling and metric conversion.
function amount(v, unit) {
  const u = (unit || '').toLowerCase().replace(/\s/g, '');
  if (/^(g|grams?|kg|kilos?|ml|l|litres?|liters?)$/.test(u)) return v >= 1000 && /^(g|grams?|ml)$/.test(u) ? null : String(/^(kg|kilos?|l|litres?|liters?)$/.test(u) ? quarters(v) : roundMetric(v));
  if (/^(cups?|tbsps?|tablespoons?|tbs|tsps?|teaspoons?)$/.test(u)) return quarters(v);
  // tins, packs, cubes, eggs, onions, cloves… whole ones, rounded up
  return String(Math.max(1, Math.ceil(v - 0.1)));
}

/**
 * Ingredient line for display: scales by `factor`, converts imperial weights to metric,
 * rounds packs and countable things to whole ones, and scales amounts in brackets.
 */
export function scaleLine(text, factor = 1, exact = factor) {
  if (exact !== factor && PORTION_RE.test(text)) factor = exact;
  let t = tidyUnits(text).replace(/^(\s*)(\d+)-(\d+\/\d+)/, '$1$2 $3');
  const re = new RegExp(String.raw`^(\s*)${QTY}(?:\s*(-|–|to)\s*${QTY})?(\s*)(${UNIT_WORD}\b\.?)?`, 'i');
  const m = t.match(re);
  if (!m) return t;
  let [, lead, a, sep, b, gap, unit] = m;
  let rest = t.slice(m[0].length);
  if (unit && /^(pinch|dash|splash)/i.test(unit)) factor = 1;          // "a pinch" stays a pinch
  if (/\bto taste\b/i.test(rest)) factor = 1;
  let x = num(a) * factor, y = b ? num(b) * factor : null;
  let u = unit || '';
  // Some sites drop the unit ("450 Potatoes"): a big bare number is grams.
  if (!u && num(a) >= 20 && !b && /^\s*[A-Za-z]/.test(rest)) u = 'g';
  const imperial = /^(lbs?|pounds?|oz|ounces?|pints?|fl\.?\s?oz)\.?$/i.test(u.trim());
  if (factor === 1 && !imperial && !(u === 'g' && !unit) && !(u === 'g' && /\b(canned|tinned)\b/i.test(rest))) {
    return t.replace(/^(\s*)(\S+)\s*[-–]\s*\2\b/, '$1$2'); // as written, apart from "1-1" ranges
  }
  // Imperial → metric
  const conv = { lb: [453.6, 'g'], lbs: [453.6, 'g'], pound: [453.6, 'g'], pounds: [453.6, 'g'], oz: [28.35, 'g'], ounce: [28.35, 'g'], ounces: [28.35, 'g'], pint: [568, 'ml'], pints: [568, 'ml'] };
  const key = u.toLowerCase().replace(/\.$/, '').replace(/\s/g, '');
  if (/^fl\.?oz$/.test(key)) { x *= 29.6; if (y) y *= 29.6; u = 'ml'; }
  else if (conv[key]) { const [k, nu] = conv[key]; x *= k; if (y) y *= k; u = nu; }
  // Tinned goods measured by weight → whole 400 g tins
  if (u === 'g' && /\b(canned|tinned|tins? of|cans? of)\b/i.test(rest)) {
    const n = Math.max(1, Math.round(x / 400));
    return `${lead}${n} × 400g tin${n > 1 ? 's' : ''} ${rest.replace(/^\s*(of\s+)?(canned|tinned)\s+/i, '').replace(/^\s+/, '')}`;
  }
  let A = amount(x, u), B = y != null ? amount(y, u) : null;
  if (A == null) { A = quarters(x / 1000); B = B == null && y != null ? quarters(y / 1000) : B; u = u === 'ml' ? 'litres' : 'kg'; } // big metric amounts
  if (B != null && B === A) B = null;                                   // "1–1" → "1"
  // singular/plural unit to match the number
  const single = !B && /^(1|¼|½|¾)$/.test(A);
  const ul = u.toLowerCase();
  if (single && SINGULAR[ul]) u = u.slice(0, 1) === u.slice(0, 1).toUpperCase() ? SINGULAR[ul][0].toUpperCase() + SINGULAR[ul].slice(1) : SINGULAR[ul];
  else if (!single && PLURAL[ul] && !/^(g|ml|kg|oz|lb|tbsp|tsp)$/.test(ul)) u = PLURAL[ul];
  const space = u ? (/^(g|ml|kg)$/.test(u) ? '' : ' ') : '';
  if (!u && factor !== 1) { // "1 white onions" → "1 white onion", "3 egg" → "3 eggs"
    const NOUNS = { onions: 'onion', eggs: 'egg', potatoes: 'potato', tomatoes: 'tomato', carrots: 'carrot', peppers: 'pepper', lemons: 'lemon', limes: 'lime', shallots: 'shallot', leeks: 'leek', chillies: 'chilli', cloves: 'clove', breasts: 'breast', thighs: 'thigh' };
    const sing = !B && A === '1';
    rest = rest.replace(/\b([A-Za-z]+)\b/g, (w) => {
      const lw = w.toLowerCase();
      if (sing && NOUNS[lw]) return NOUNS[lw];
      const pl = Object.keys(NOUNS).find((k) => NOUNS[k] === lw);
      return !sing && pl ? pl : w;
    });
  }
  const amountText = A + (B != null ? `${sep === 'to' ? ' to ' : '–'}${B}` : '');
  // amounts in brackets, e.g. "(100g)", "(½ cup)"
  if (factor !== 1) {
    rest = rest.replace(/\(([^()]*)\)/g, (all, inner) => '(' + inner.replace(/(\d+(?:\.\d+)?|[¼½¾])\s*(g|kg|ml|oz|cups?)\b/gi, (_, n, un) => {
      const v = num(n) * factor;
      return /^(g|ml)$/i.test(un) ? `${roundMetric(v)}${un}` : `${quarters(v)} ${un}`;
    }) + ')');
  }
  return lead + amountText + (u ? space + u : '') + (u ? gap || ' ' : gap) + rest.replace(/^\s+/, u ? '' : '');
}
export { parseLine as _parse };
