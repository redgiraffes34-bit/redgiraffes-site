// Turn pasted recipe text (Instagram caption, cookbook notes, an email) into
// a title, ingredients and steps.
const QTY_START = /^\s*([-•*▢◻️☐]\s*)?(\d|[¼½¾⅓⅔⅛]|a |an |one |two |three |half |pinch|handful|salt|pepper)/i;
const ING_HEAD = /^\s*(ingredients?|you('| wi)ll need|what you need|shopping list)\s*:?\s*$/i;
const STEP_HEAD = /^\s*(method|instructions?|directions?|steps?|preparation|how to make( it)?|to make)\s*:?\s*$/i;
const NOISE = /^\s*(#\w+(\s+#\w+)*|follow|link in bio|save this|like and|tag a friend|❤️|🔥)/i;

const clean = (l) => l.replace(/^\s*([-•*▢◻️☐]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim();

export function parseRecipeText(text) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !NOISE.test(l));
  let title = '';
  let ingredients = [];
  let steps = [];
  const iIng = lines.findIndex((l) => ING_HEAD.test(l));
  const iStep = lines.findIndex((l) => STEP_HEAD.test(l));
  if (iIng >= 0) {
    const end = iStep > iIng ? iStep : lines.length;
    ingredients = lines.slice(iIng + 1, end).map(clean).filter(Boolean);
    if (iStep > iIng) steps = lines.slice(iStep + 1).map(clean).filter(Boolean);
    const before = lines.slice(0, iIng).filter((l) => l.length < 90);
    title = before[0] || '';
  } else {
    // No headings: quantity-led short lines are ingredients, long sentences are steps.
    for (const [i, l] of lines.entries()) {
      if (i === 0 && !QTY_START.test(l) && l.length < 90) { title = l; continue; }
      if (STEP_HEAD.test(l)) continue;
      if (QTY_START.test(l) && l.length < 90 && !/[.!?]$/.test(l)) ingredients.push(clean(l));
      else if (l.length > 25) steps.push(clean(l));
    }
  }
  // Split one long method paragraph into sentences-ish steps.
  if (steps.length === 1 && steps[0].length > 300) steps = steps[0].split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  title = title.replace(/[#*_]/g, '').replace(/\p{Extended_Pictographic}/gu, '').trim();
  const t = text.match(/(?:ready in|takes|total(?: time)?:?|in just)\s*(\d+)\s*(?:mins?|minutes)/i) || text.match(/\b(\d+)\s*(?:mins?|minutes)\b(?![^\n]*\b(each|side|until))/i);
  const sv = text.match(/\b(?:serves|servings?:?|feeds)\s*(\d+)/i);
  return { title, ingredients, steps, total: t ? +t[1] : null, serves: sv ? +sv[1] : null };
}
