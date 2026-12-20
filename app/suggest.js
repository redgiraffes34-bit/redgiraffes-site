// Dinner suggestions: quick on weeknights, no recent repeats,
// share fresh ingredients with the rest of the week, vary the cuisine.
import { _parse } from './shop.js?v=202612201625s';

const FRESH = /\b(onion|garlic|carrot|potato|tomato|pepper|courgette|aubergine|leek|celery|spinach|kale|lettuce|cabbage|cauliflower|broccoli|mushroom|squash|sweet potato|parsnip|cucumber|avocado|lemon|lime|ginger|chilli|spring onion|coriander|parsley|basil|mint|green beans|peas|chicken|beef|pork|lamb|turkey|mince|bacon|chorizo|sausage|salmon|cod|prawn|fish|cream|cheese|cheddar|parmesan|mozzarella|feta|halloumi|yoghurt|crème fraîche)/;
const STAPLE = /\b(salt|pepper|oil|sugar|flour|stock|water|spice|powder|dried|paprika|cumin)\b/;

const NOT_DINNER_SECTION = /^(desert|dessert|herbs and spice mixes|breakfast|bread|jams and chutney|baking|drinks)$/i;
const NOT_DINNER_TITLE = /\b(brownies?|cakes?|cookies?|muffins?|scones?|bread|loaf|jam|chutney|dressing|seasoning|spice mix|rub|breakfast|pancakes?|granola|smoothie|pudding|tart|crumble|fudge|biscuits?|marinade|stock|gravy|pickle|salsa|dip|hummus|tzatziki|pico de gallo|guacamole|coleslaw|slaw)\b/i;
const SIDE_SECTION = /^(vegetables|potatoes|salad)$/i;
export const isDinner = (r) => !NOT_DINNER_SECTION.test(r.section || '') && !NOT_DINNER_TITLE.test(r.title || '');

const keyCache = new Map();
export function freshKeys(recipe) {
  if (keyCache.has(recipe.id)) return keyCache.get(recipe.id);
  const keys = new Set();
  for (const line of recipe.ingredients || []) {
    const { name } = _parse(line);
    if (FRESH.test(name) && !STAPLE.test(name)) keys.add(name.replace(/s$/, ''));
  }
  keyCache.set(recipe.id, keys);
  return keys;
}

const isWeeknight = (date) => { const d = date.getUTCDay(); return d >= 1 && d <= 4; };

/**
 * @param recipes all recipes (with ingredients, total_min, section)
 * @param ctx { day: Date, plannedIds: Set, plannedRecipes: [], recentIds: Set, exclude: Set }
 */
export function suggest(recipes, ctx) {
  const week = ctx.plannedRecipes;
  const weekKeys = new Map();
  for (const r of week) for (const k of freshKeys(r)) weekKeys.set(k, (weekKeys.get(k) || 0) + 1);
  const weekSections = new Set(week.map((r) => r.section).filter(Boolean));
  const weeknight = isWeeknight(ctx.day);

  const scored = [];
  for (const r of recipes) {
    if (!isDinner(r)) continue; // post-its (no ingredients) compete at a neutral score
    if (ctx.plannedIds.has(r.id) || ctx.exclude.has(r.id)) continue;
    let s = Math.random() * 2;                         // keep it fresh
    if (SIDE_SECTION.test(r.section || '')) s -= 1.5;  // more likely a side than a dinner
    if (ctx.recentIds.has(r.id)) s -= 6;               // made or planned in the last 3 weeks
    const t = r.total_min;
    if (weeknight) {
      if (t && t <= 30) s += 3; else if (t && t <= 45) s += 1.5; else if (t && t > 60) s -= 4;
      else if (!t && (r.ingredients?.length || 0) <= 10) s += 0.5;
    } else if (t && t > 45) s += 1;                   // weekend: room for a longer cook
    let shared = 0;
    for (const k of freshKeys(r)) if (weekKeys.has(k)) shared++;
    s += Math.min(shared, 4) * 0.9;                    // use up the same fresh stuff
    if (r.section && weekSections.has(r.section)) s -= 1.5; // vary the cuisine
    scored.push([s, r, shared]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const top = scored.slice(0, 6);
  if (!top.length) return null;
  const pick = top[Math.floor(Math.random() * Math.min(3, top.length))];
  return { recipe: pick[1], shared: pick[2] };
}

export function whyText(recipe, shared, day) {
  const bits = [];
  if (recipe.total_min && recipe.total_min <= 30 && isWeeknight(day)) bits.push('quick weeknight');
  if (shared >= 2) bits.push(`shares ${shared} ingredients with your week`);
  return bits.join(' · ');
}
