/*
 * The useful part of a book's own style sheets. Many books say only there which lines are headings,
 * what is bold and what is program code, so leaving the styles out would lose part of the book. Taking
 * them as they are would let a book set its own colours, sizes and fonts, or load something from
 * the internet. So only the properties below are kept, with their values brought into a sensible range.
 *
 * Class names and ids of a book get the prefix "bk-" (see chapter.js), so its styles never reach the
 * page around the text.
 */
export const PREFIX = 'bk-';

const WORDS = {
  'text-align': ['left', 'right', 'center', 'start', 'end'], // not "justify", which leaves wide gaps on a screen
  'font-style': ['normal', 'italic', 'oblique'],
  'font-variant-caps': ['normal', 'small-caps', 'all-small-caps'],
  'text-transform': ['none', 'uppercase', 'lowercase', 'capitalize'],
  'text-decoration-line': ['none', 'underline', 'line-through'],
  'vertical-align': ['baseline', 'sub', 'super', 'top', 'middle', 'bottom'],
  'white-space-collapse': ['collapse', 'preserve', 'preserve-breaks', 'break-spaces'],
  'list-style-type': ['none', 'disc', 'circle', 'square', 'decimal', 'lower-alpha', 'lower-roman', 'upper-alpha', 'upper-roman', 'lower-latin', 'upper-latin'],
  display: ['none', 'block', 'inline', 'inline-block', 'list-item', 'table', 'table-row', 'table-cell'],
};
/* Lengths, in em of the text around them: the smallest and the largest that are kept. */
const LENGTHS = { 'margin-top': [0, 3], 'margin-bottom': [0, 3], 'margin-left': [0, 4], 'margin-right': [0, 4], 'text-indent': [-2, 2] };
const SIZES = { 'xx-small': 0.75, 'x-small': 0.75, small: 0.85, smaller: 0.85, medium: 1, large: 1.2, larger: 1.2, 'x-large': 1.5, 'xx-large': 2 };
const MONO = /\b(mono\w*|courier|consolas|menlo|code|typewriter)\b/i;

export const STYLE_PROPERTIES = [...Object.keys(WORDS), ...Object.keys(LENGTHS), 'font-size', 'font-weight', 'font-family'];

/** A CSS length in em, or null when it is not one this can read. */
function inEm(value, percentOf) {
  const [, number, unit] = String(value).trim().match(/^(-?[\d.]+)(em|rem|px|pt|%)?$/) || [];
  const n = Number.parseFloat(number);
  if (!Number.isFinite(n) || (!unit && n !== 0)) return null;
  return n / ({ px: 16, pt: 12, '%': 100 / percentOf }[unit] || 1);
}
const limit = (n, [min, max]) => `${Math.round(Math.min(max, Math.max(min, n)) * 100) / 100}em`;

/** The value to keep for one property of a book's style, or '' to leave it out. */
export function safeValue(property, raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return '';
  if (WORDS[property]) return WORDS[property].includes(value) ? value : '';
  if (property === 'font-weight') return /^(normal|bold|bolder|lighter|[1-9]00)$/.test(value) ? value : '';
  if (property === 'font-family') return MONO.test(value) ? 'var(--book-mono)' : '';
  if (property === 'font-size') {
    const size = SIZES[value] ?? inEm(value, 1);
    return size > 0 ? limit(size, [0.75, 2]) : '';
  }
  if (LENGTHS[property]) {
    const length = inEm(value, 30); // a percentage is one of the line, which holds about thirty em
    return length === null ? '' : limit(length, LENGTHS[property]);
  }
  return '';
}

/** A selector of a book's style with its classes and ids renamed, or '' when it is left out. */
export function safeSelector(selector) {
  const text = String(selector ?? '').trim();
  // Selectors with attributes or escapes are rare in books and not worth a parser of their own.
  if (!text || /[[\]\\"'{}]|::/.test(text)) return '';
  return text
    .split(/,(?![^(]*\))/)
    .map((one) => one.trim().replace(/^(?:html|body)[^\s>+~]*\s*(?:[\s>])\s*(?:body[^\s>+~]*\s*[\s>]\s*)?/i, ''))
    .filter((one) => one && !/(^|[\s>+~])(html|body|:root)\b/i.test(one))
    .map((one) => one.replace(/([.#])(-?[_a-z])/gi, `$1${PREFIX}$2`))
    .join(', ');
}

function rulesOf(list, out) {
  for (const rule of list) {
    if (rule instanceof CSSStyleRule) {
      const selector = safeSelector(rule.selectorText);
      if (!selector) continue;
      const kept = STYLE_PROPERTIES.map((property) => [property, safeValue(property, rule.style.getPropertyValue(property))]).filter(([, value]) => value);
      if (kept.length) out.push(`${selector} { ${kept.map(([property, value]) => `${property}: ${value}`).join('; ')} }`);
    } else if (rule instanceof CSSMediaRule && /^(all|screen)?$/i.test(rule.conditionText.trim())) rulesOf(rule.cssRules, out);
  }
  return out;
}

/** The style sheets of a book as one style sheet that is safe to use, for the text inside `scope`. */
export function safeSheet(texts, scope = '.book-text') {
  const rules = [];
  for (const text of texts) {
    const sheet = new CSSStyleSheet(); // never put on the page, so nothing it names is loaded
    try {
      sheet.replaceSync(text);
      rulesOf(sheet.cssRules, rules);
    } catch {
      /* a style sheet that cannot be read is left out */
    }
  }
  const safe = new CSSStyleSheet();
  safe.replaceSync(`@layer book { @scope (${scope}) { ${rules.join('\n')} } }`);
  return safe;
}
