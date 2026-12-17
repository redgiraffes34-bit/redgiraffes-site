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
  [/^(cloves?)$/, 'clove'], [/^(cans?|tins?)$/, 'tin'], [/^(packs?|packets?|pkts?|pkgs?|packages?)$/, 'pack'],
  [/^(bunch(es)?)$/, 'bunch'], [/^(handfuls?)$/, 'handful'], [/^(pinch(es)?)$/, 'pinch'], [/^(dash(es)?|splash(es)?|drizzle)$/, 'dash'],
  [/^(sprigs?)$/, 'sprig'], [/^(slices?)$/, 'slice'], [/^(sticks?)$/, 'stick'], [/^(heads?)$/, 'head'], [/^(knobs?)$/, 'knob'],
  [/^(jars?)$/, 'jar'], [/^(sachets?)$/, 'sachet'], [/^(pots?|tubs?)$/, 'pot'], [/^(bags?)$/, 'bag'], [/^(bottles?)$/, 'bottle'],
  [/^(pieces?|pcs?)$/, 'piece'], [/^(stalks?|ribs?)$/, 'stalk'], [/^(fillets?)$/, 'fillet'], [/^(leaves|leaf)$/, 'leaf'], [/^(inch(es)?|in|cm|centimet(re|er)s?)$/, 'thumb'],
];
const SMALL_UNITS = new Set(['tsp', 'tbsp', 'pinch', 'dash', 'sprig', 'knob', 'mg']);

const PREP = /\b(finely|roughly|thinly|thickly|coarsely|freshly|lightly|very|well|chopped|diced|minced|sliced|grated|crushed|peeled|deseeded|seeded|trimmed|shredded|halved|quartered|cubed|torn|beaten|melted|softened|rinsed|drained|cooked|uncooked|boneless|skinless|skin-on|bone-in|room temperature|at room temperature|to taste|to serve|optional|plus extra|plus more|for garnish|for serving|for frying|divided|packed|heaped|level|large|medium|small|big|good|fresh|ripe|whole|about|approx|roughly|zested|juiced|cut into [^,]*|into [^,]*|of)\b/g;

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
  [/\btomatoe?s\b(?! (puree|paste))/, 'tomatoes'], [/\b(chopped|crushed|diced) tomatoes\b|\btinned tomatoes\b|\bcanned tomatoes\b/, 'tinned tomatoes'],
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
const FRIDGE_STAPLES = /\b(milk|butter)\b/;

const AISLES = [
  ['Fruit & veg', /\b(onion|garlic|carrot|potato|tomato(?!.*(tin|purée|paste|sauce|passata|ketchup|salsa))|pepper(?!corn)s?$|peppers|courgette|aubergine|leek|celery|spinach|kale|lettuce|gem|rocket|cabbage|cauliflower|broccoli|mushroom|squash|pumpkin|sweet potato|parsnip|swede|beetroot|cucumber|avocado|lemon|lime|orange|apple|banana|berries|grapes|mango|pineapple|ginger|chilli|spring onions|shallot|coriander$|parsley|basil|mint|dill|chives|rosemary|fresh|herbs?|asparagus|green beans|peas$|sugar snap|mangetout|corn on|beansprouts|pak choi|fennel|radish|salad)/],
  ['Meat & fish', /\b(chicken|beef|pork|lamb|turkey|mince|bacon|lardons|pancetta|chorizo|sausage|ham|prosciutto|steak|duck|salmon|cod|haddock|tuna steak|prawn|shrimp|fish|mussels|squid|anchov)/],
  ['Dairy & eggs', /\b(milk|cream|butter|cheese|cheddar|parmesan|mozzarella|feta|halloumi|ricotta|mascarpone|yogh?urt|crème fraîche|creme fraiche|eggs?|soured cream|sour cream|paneer|goats?)/],
  ['Bread & bakery', /\b(bread|tortilla|wrap|pitta|pita|naan|flatbread|baguette|rolls?|buns?|breadcrumbs|panko|brioche|pastry|puff|filo)/],
  ['Tins, jars & sauces', /\b(tin|tinned|can|canned|beans|chickpeas|lentils|coconut milk|passata|tomato purée|sauce|paste|pesto|stock|gravy|olives|capers|jalapeño|sweetcorn|tuna|curry paste|salsa|mustard|ketchup|mayonnaise|vinegar|soy sauce)/],
  ['Pasta, rice & grains', /\b(pasta|spaghetti|penne|linguine|rigatoni|fusilli|tagliatelle|lasagne|lasagna|macaroni|orzo|gnocchi|noodles|rice|couscous|quinoa|bulgur|oats|flour|polenta)/],
  ['Herbs & spices', /\b(salt|pepper|paprika|cumin|turmeric|cinnamon|nutmeg|oregano|thyme|bay|chilli flakes|chilli powder|powder|garam masala|spice|seasoning|cajun|dried|seeds|cloves$|cardamom|star anise)/],
  ['Frozen', /\b(frozen)/],
  ['Baking & cupboard', /\b(sugar|honey|syrup|baking|bicarbonate|vanilla|cocoa|chocolate|nuts|almonds|walnuts|cashews|pine nuts|raisins|dried fruit|oil)/],
];

const CUP_ML = 240;
const CUP_G = [[/rice/, 185], [/flour/, 125], [/sugar/, 200], [/cheese|cheddar|parmesan|mozzarella/, 100], [/peas|sweetcorn|corn/, 140], [/spinach|kale|rocket/, 30], [/oats/, 90], [/breadcrumbs|panko/, 60], [/nuts|almonds|cashews/, 140], [/beans|chickpeas|lentils/, 180], [/pasta|macaroni|orzo/, 100], [/broccoli|cauliflower|mushrooms|tomatoes|onions|carrots|peppers|celery|courgette/, 120]];
const LIQUID = /\b(milk|cream|stock|broth|water|wine|juice|oil|vinegar|sauce|passata|coconut milk|beer|cider|yogh?urt)\b/;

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

export function parseLine(raw) {
  let s = ' ' + raw.toLowerCase().replace(/\u00a0/g, ' ').replace(/[–—]/g, '-') + ' ';
  s = s.replace(/\([^)]*\)/g, ' ');                       // drop (notes)
  s = s.replace(/\b(a|an|one)\s+(?=[a-z])/, ' 1 ');        // "a pinch" -> "1 pinch"
  s = s.replace(/\bhalf\s+(an?\s+)?/, ' 0.5 ');
  let qty = null, unit = null, size = null;
  // "1 x 400g tin ..." / "2 (400g) tins" / "400g tin"
  let m = s.match(new RegExp(String.raw`^\s*${QTY}\s*(?:x\s*)?(\d+(?:\.\d+)?)\s*(g|ml)\s+(tins?|cans?|jars?|packs?|packets?|pots?|tubs?|bags?|bottles?)\b`));
  if (m) { qty = num(m[1]); size = `${m[2]}${m[3]}`; unit = 'tin'; for (const [re, u] of UNITS) if (re.test(m[4])) unit = u; s = s.slice(m[0].length); }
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
  for (const [re, canon] of SYNONYMS) if (re.test(name)) { name = canon; break; }
  if (!name) name = raw.trim().toLowerCase();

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
    if (size) return `${roundNice(qty)} × ${size} ${plural(unit, qty)}`;
    if (!unit) return roundNice(qty);
    if (unit === 'g' || unit === 'ml') return roundNice(qty, unit);
    return `${roundNice(qty)} ${plural(unit, qty)}`;
  }).filter(Boolean).join(' + ');
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// lines: [{text, recipe}]  -> { buy: [{aisle, items:[...]}], check: [...] }
export function buildList(lines) {
  const items = new Map();
  for (const { text, recipe } of lines) {
    const p = parseLine(text);
    if (/^(boiling |cold |warm |hot )?(water|ice)\b/.test(p.name)) continue;
    const key = p.name;
    if (!items.has(key)) items.set(key, { key, name: cap(p.name), amounts: new Map(), recipes: new Set(), lines: [], smallOnly: true });
    const it = items.get(key);
    it.recipes.add(recipe);
    it.lines.push(`${text} — ${recipe}`);
    const ukey = `${p.unit || ''}|${p.size || ''}`;
    const prev = it.amounts.get(ukey) || { qty: 0, unit: p.unit, size: p.size, any: false };
    if (p.qty != null) { prev.qty += p.qty; prev.any = true; }
    it.amounts.set(ukey, prev);
    if (!SMALL_UNITS.has(p.unit)) it.smallOnly = false;
  }
  const buy = new Map();
  const check = [];
  for (const it of items.values()) {
    const herb = /^(coriander|parsley|basil|mint|dill|chives|rosemary|tarragon|sage|thyme)$/.test(it.key) && ![...it.amounts.values()].some((a) => a.unit === 'g');
    it.amount = herb ? '1 bunch or pot' : describe([...it.amounts.values()].map((a) => ({ ...a, qty: a.any ? a.qty : null })));
    it.recipes = [...it.recipes];
    if (herb) it.smallOnly = false;
    const staple = STAPLES.test(it.key) || (FRIDGE_STAPLES.test(it.key) && !/cream|cheese/.test(it.key));
    if (staple || it.smallOnly) { check.push(it); continue; }
    const aisle = aisleOf(it.key);
    if (!buy.has(aisle)) buy.set(aisle, []);
    buy.get(aisle).push(it);
  }
  const order = [...AISLES.map(([a]) => a), 'Other'];
  return {
    buy: order.filter((a) => buy.has(a)).map((a) => ({ aisle: a, items: buy.get(a).sort((x, y) => x.name.localeCompare(y.name)) })),
    check: check.sort((x, y) => x.name.localeCompare(y.name)),
  };
}
