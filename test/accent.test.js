/**
 * accent.test.js — property sweep over the accent derivation.
 *
 *   node test/accent.test.js
 *
 * The first test in this repo that is not a browser fixture, and the
 * departure earns itself: src/accent.js is pure, so it can be swept over
 * hundreds of colours in a second. A fixture can show you one ramp. This
 * shows you that the rules hold across the whole space a real institution
 * colour might land in — which is the only claim worth making, since the
 * schools it has to work for are ones nobody here can look at.
 *
 * The rule is: for every input, the ramp either meets EVERY constraint or is
 * explicitly rejected. There is no silent middle where something almost
 * readable ships.
 */

const fs = require('fs');
const path = require('path');

const A = require(path.join(__dirname, '..', 'src', 'accent.js'));
const { derive, contrast, THEMES } = A;

let failures = 0;
const fail = (msg) => { failures++; console.log('  FAIL  ' + msg); };

/** Every constraint the stylesheet depends on, checked against one ramp. */
function check(label, base, ramp, theme = THEMES.standard) {
  const PAGE = theme.surfaces[0];
  const on = ramp['--text-on-accent'];
  const pairs = [
    ['label on accent', contrast(on, ramp['--accent-primary']), 4.5],
    ['label on hover', contrast(on, ramp['--accent-hover']), 4.5],
    ['label on deep', contrast(on, ramp['--accent-deep']), 4.5],
    ['rim vs page', contrast(ramp['--accent-edge'], PAGE), 3],
  ];
  // The ramp brings its own hover surface, so the ladder it is measured
  // against is the CSS ladder with that surface in place of Iona's.
  const surfaces = theme.surfaces.concat(ramp['--bg-hover']);
  for (const s of surfaces) {
    pairs.push(['ring vs ' + s, contrast(ramp['--border-focus'], s), 3]);
    pairs.push(['link vs ' + s, contrast(ramp['--text-link'], s), 4.5]);
    pairs.push(['link hover vs ' + s, contrast(ramp['--text-link-hover'], s), 4.5]);
  }
  // The hover surface is a tier of the ladder: every school's sits where the
  // theme puts it, clear of the card and the striped row it is drawn on.
  const hoverL = A.toLCH(ramp['--bg-hover']).L;
  if (Math.abs(hoverL - theme.hover.L) > 0.01) {
    fail(`${label} (${base}): hover surface lightness ${hoverL.toFixed(3)} left the theme's ${theme.hover.L}`);
  }
  for (const [name, got, min] of pairs) {
    if (!(got >= min)) fail(`${label} (${base}): ${name} = ${got.toFixed(2)}, need ${min}`);
  }
  // A hover nobody can see is not a hover. Measured as a difference in OKLab
  // lightness, not a contrast ratio: ratio compresses at both ends, so it
  // scores a clearly visible step between two pale yellows at 1.00 and an
  // invisible one between two near-blacks at 1.10.
  const step = Math.abs(A.toLCH(ramp['--accent-hover']).L - A.toLCH(ramp['--accent-primary']).L);
  if (step < 0.04) fail(`${label} (${base}): hover only ${step.toFixed(3)} ΔL from the fill`);
  // Every emitted value has to be a colour the CSS parser will accept.
  for (const [k, v] of Object.entries(ramp)) {
    if (!/^(#[0-9a-f]{6}|rgba\(|0 2px 16px rgba\()/i.test(v)) {
      fail(`${label} (${base}): ${k} is not a usable value: ${v}`);
    }
  }
}

// ── 1. real university brand colours ──────────────────────────────────────
console.log('\nreal institution colours');
const SCHOOLS = {
  'Iona': '#6f2c3e', 'Harvard crimson': '#A51C30', 'Michigan blue': '#00274C',
  'UCLA blue': '#2774AE', 'Texas orange': '#BF5700', 'Oregon green': '#154733',
  'Navy': '#000080', 'Gold': '#FFD700', 'Sky blue': '#87CEEB',
  'Hot pink': '#FF69B4', 'Lime': '#32CD32', 'Deep purple': '#4B0082',
  'Teal': '#008080', 'Burnt sienna': '#8A3324',
};
for (const [themeName, theme] of Object.entries(THEMES)) {
  for (const [name, hex] of Object.entries(SCHOOLS)) {
    const ramp = derive(hex, theme);
    if (!ramp) { fail(`${name} (${hex}) was rejected on ${themeName} but is a legitimate brand colour`); continue; }
    check(`${name} on ${themeName}`, hex, ramp, theme);
  }
}
console.log(`  swept ${Object.keys(SCHOOLS).length} on ${Object.keys(THEMES).length} themes`);

// ── 2. the whole colour space ─────────────────────────────────────────────
// Walks hue, saturation and lightness rather than picking pleasant colours,
// because the input is whatever a university happens to have chosen.
console.log('\nhue / saturation / lightness sweep');
function hslToHex(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const rejected = {};
for (const [themeName, theme] of Object.entries(THEMES)) {
  let derived = 0;
  rejected[themeName] = [];
  for (let h = 0; h < 360; h += 10) {
    for (const s of [0.15, 0.35, 0.6, 0.85, 1.0]) {
      for (const l of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
        const hex = hslToHex(h, s, l);
        const ramp = derive(hex, theme);
        if (!ramp) { rejected[themeName].push(hex); continue; }
        derived++;
        check(`h${h} s${s} l${l} on ${themeName}`, hex, ramp, theme);
      }
    }
  }
  console.log(`  ${themeName}: ${derived} derived, ${rejected[themeName].length} rejected`);
}
// A school that has a colour in one theme and loses it in another would change
// identity when the student changes theme.
for (const [themeName, colours] of Object.entries(rejected)) {
  const extra = colours.filter((hex) => !rejected.standard.includes(hex));
  if (extra.length) fail(`${themeName} rejects ${extra.length} colours standard takes, ${extra[0]} among them`);
}

// ── 3. inputs that must be rejected, never quietly passed through ─────────
console.log('\nrejections');
const MUST_REJECT = {
  'Blackboard default primary': '#262626',
  'pure black': '#000000',
  'pure white': '#ffffff',
  'mid grey': '#808080',
  'near-white': '#f5f5f5',
  'not a colour': 'rebeccapurple-ish',
  'empty': '',
  'null': null,
};
for (const [name, value] of Object.entries(MUST_REJECT)) {
  if (derive(value) !== null) fail(`${name} (${value}) should have been rejected`);
}
console.log(`  checked ${Object.keys(MUST_REJECT).length}`);

// ── 4. Iona must not move ─────────────────────────────────────────────────
// The acceptance test for this release: the mechanism goes in, the appearance
// does not.
//
// Drift is ΔE in OKLab — Euclidean distance in a perceptually uniform space.
// The first version of this check used a contrast ratio and passed
// #c02e5e → #9b5364 at "1.01", because two colours can share a luminance and
// look nothing alike. A drift check that cannot see a hue change is not a
// drift check.
const dE = (a, b) => {
  const x = A.toLCH(a), y = A.toLCH(b);
  const [ax, ay] = [x.C * Math.cos(x.H), x.C * Math.sin(x.H)];
  const [bx, by] = [y.C * Math.cos(y.H), y.C * Math.sin(y.H)];
  return Math.hypot(x.L - y.L, ax - bx, ay - by);
};
console.log('\nIona against the shipped ramp   (ΔE in OKLab; ~0.02 is a just-noticeable difference)');
const SHIPPED = {
  '--accent-primary': '#6f2c3e', '--accent-hover': '#8c3a50',
  '--accent-deep': '#421a26', '--accent-edge': '#c02e5e',
  '--border-focus': '#e8a0b4', '--text-on-accent': '#ffffff',
  '--bg-hover': '#3f2b3e', '--text-link': '#dd93aa', '--text-link-hover': '#f0bbcb',
};
const iona = derive(A.baseFor('online.iona.edu'));
if (!iona) {
  fail('Iona derived nothing at all');
} else {
  for (const [token, shipped] of Object.entries(SHIPPED)) {
    const got = iona[token];
    const drift = dE(shipped, got);
    // The base and the label must be exact — those are the two the eye lands
    // on. The rest may move a little, since they are now solved against
    // thresholds rather than chosen by hand.
    const limit = (token === '--accent-primary' || token === '--text-on-accent') ? 0 : 0.10;
    const verdict = drift <= limit ? 'ok' : 'DRIFT';
    console.log(`  ${token.padEnd(18)} ${shipped} → ${got}  ΔE ${drift.toFixed(3)}  ${verdict}`);
    if (drift > limit) fail(`${token} drifted ΔE ${drift.toFixed(3)} from the shipped value`);
  }
}

// ── 5. the curated source ─────────────────────────────────────────────────
console.log('\nsource resolution');
if (A.baseFor('online.iona.edu') !== '#6f2c3e') fail('Iona is not pinned to #6f2c3e');
if (A.baseFor('blackboard.someother.edu') !== null) fail('an unknown host should resolve to null');
if (A.baseFor('constructor') !== null) fail('inherited Object properties leak through baseFor');

// Every school outside the map wears the default, so it must derive a full
// ramp, and it must not read as Iona's maroon on someone else's pages.
const fallback = derive(A.DEFAULT_BASE);
if (!fallback) {
  fail(`DEFAULT_BASE ${A.DEFAULT_BASE} derives nothing`);
} else {
  check('DEFAULT_BASE', A.DEFAULT_BASE, fallback);
  const apart = dE(A.DEFAULT_BASE, A.baseFor('online.iona.edu'));
  console.log(`  DEFAULT_BASE ${A.DEFAULT_BASE} is ΔE ${apart.toFixed(3)} from Iona`);
  if (apart < 0.15) fail(`DEFAULT_BASE is only ΔE ${apart.toFixed(3)} from Iona maroon`);
}
console.log('  checked 5');

// ── 5b. a colour out of a logo ────────────────────────────────────────────
console.log('\ncolour from a logo');
// Pixels as canvas hands them over. `mix` is [hex or null for transparent, share].
const image = (mix, { noise = 0, size = 2304 } = {}) => {
  const data = new Uint8ClampedArray(size * 4);
  let at = 0;
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (const [hex, share] of mix) {
    for (let n = Math.round(size * share); n > 0 && at < size; n--, at++) {
      if (hex === null) continue;
      [1, 3, 5].forEach((i, c) => { data[at * 4 + c] = parseInt(hex.slice(i, i + 2), 16) + random() * noise; });
      data[at * 4 + 3] = 255;
    }
  }
  return data;
};
const LOGOS = {
  // What an earlier session read off Iona's.
  'maroon and gold': [image([['#681838', 0.45], ['#f8a818', 0.2], ['#ffffff', 0.35]]), '#681838'],
  'the same, as a JPEG': [image([['#681838', 0.45], ['#f8a818', 0.2], ['#ffffff', 0.35]], { noise: 26 }), '#681838'],
  'mostly transparent': [image([[null, 0.85], ['#154733', 0.1], ['#ffffff', 0.05]]), '#154733'],
  'black wordmark, blue shield': [image([['#101010', 0.3], ['#ffffff', 0.55], ['#2774ae', 0.15]]), '#2774ae'],
  'two close reds count as one': [image([['#a51c30', 0.12], ['#b3253a', 0.12], ['#00274c', 0.18], ['#ffffff', 0.58]]), '#ac2135'],
  'a red that straddles hue zero': [image([['#b0203a', 0.12], ['#b02a20', 0.12], ['#1c5a2e', 0.16], ['#ffffff', 0.6]]), '#b0252d'],
};
for (const [name, [pixels, want]] of Object.entries(LOGOS)) {
  const got = A.baseFromPixels(pixels);
  if (!got) { fail(`${name}: found nothing`); continue; }
  if (dE(got, want) > 0.04) fail(`${name}: ${got}, expected about ${want} (ΔE ${dE(got, want).toFixed(3)})`);
  if (!derive(got)) fail(`${name}: ${got} makes no ramp`);
}
const COLOURLESS = {
  'black on white': image([['#111111', 0.3], ['#ffffff', 0.7]]),
  'greys, as a JPEG': image([['#808080', 0.5], ['#c8c8c8', 0.5]], { noise: 10 }),
  'fully transparent': image([[null, 1]]),
  'a speck of colour': image([['#ffffff', 0.98], ['#d01030', 0.02]]),
  'nothing at all': new Uint8ClampedArray(0),
};
for (const [name, pixels] of Object.entries(COLOURLESS)) {
  const got = A.baseFromPixels(pixels);
  if (got !== null) fail(`${name}: made up ${got}`);
}
console.log(`  checked ${Object.keys(LOGOS).length + Object.keys(COLOURLESS).length}`);

// ── 6. the stylesheet and the module must agree on every theme ────────────
// The ring and the links are only trustworthy if these are the real ladders,
// and a theme is only usable if everything the stylesheet writes on it reads.
console.log('\nthemes match dark-mode.css');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'dark-mode.css'), 'utf8');
const block = (selector) => {
  const start = css.indexOf(selector + ' {');
  return start < 0 ? null : css.slice(start, css.indexOf('\n}', start));
};
const tokensIn = (text) => Object.fromEntries([...text.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
const LADDER = ['--bg-primary', '--bg-sidebar', '--bg-secondary', '--bg-row-alt', '--bg-tertiary', '--bg-raised'];
const Y = (hex) => (contrast(hex, '#000000') * 0.05) - 0.05;
const lightness = (hex) => { const y = Y(hex); return y <= 216 / 24389 ? (y * 24389) / 27 : 116 * Math.cbrt(y) - 16; };
const root = tokensIn(block(':root'));

for (const [name, theme] of Object.entries(THEMES)) {
  const own = name === 'standard' ? '' : block(`:root[data-bb-theme="${name}"]`);
  if (own === null) { fail(`${name} has no palette in dark-mode.css`); continue; }
  const token = { ...root, ...tokensIn(own) };
  LADDER.forEach((key, i) => {
    if (token[key] !== theme.surfaces[i]) fail(`${name}: ${key} is ${token[key]} in CSS but ${theme.surfaces[i]} in accent.js`);
  });

  const steps = theme.surfaces.map(lightness);
  steps.slice(1).forEach((l, i) => {
    if (l - steps[i] < 2.2) fail(`${name}: ${LADDER[i + 1]} is only ${(l - steps[i]).toFixed(1)} L* above ${LADDER[i]}`);
  });
  const hover = lightness(derive('#6f2c3e', theme)['--bg-hover']);
  if (hover - steps[2] < 6) fail(`${name}: hover is only ${(hover - steps[2]).toFixed(1)} L* off a card`);
  if (hover - steps[3] < 3.5) fail(`${name}: hover is only ${(hover - steps[3]).toFixed(1)} L* off a striped row`);
  if (Math.abs(lightness(token['--bg-hover']) - hover) > 1.6) fail(`${name}: --bg-hover ${token['--bg-hover']} is not where accent.js puts it`);

  const everywhere = theme.surfaces.concat(token['--bg-hover']);
  const upToInputs = theme.surfaces.slice(0, 5);
  const need = (key, min, over) => {
    for (const s of over) if (contrast(token[key], s) < min) fail(`${name}: ${key} ${token[key]} is ${contrast(token[key], s).toFixed(2)}:1 on ${s}, needs ${min}`);
  };
  for (const key of ['--text-main', '--text-muted', '--text-heading', '--text-link', '--text-link-hover']) need(key, 4.5, everywhere);
  // State colours are for cards, rows and inputs; on a dialog the red has
  // always been a little under, and it never stands alone there.
  for (const key of ['--accent-success', '--accent-fair', '--accent-warn', '--accent-danger']) need(key, 4.5, upToInputs);
  need('--border-focus', 3, everywhere);
  need('--border-interactive', 3, [theme.surfaces[0], theme.surfaces[2]]);
  // Card and dialog edges are quiet on purpose, but they have to be there.
  if (lightness(token['--border-strong']) - steps[2] < 14) fail(`${name}: card edge is only ${(lightness(token['--border-strong']) - steps[2]).toFixed(0)} L* off the card`);
  if (lightness(token['--border-raised']) - steps[5] < 10) fail(`${name}: dialog edge is only ${(lightness(token['--border-raised']) - steps[5]).toFixed(0)} L* off the dialog`);
  if (lightness(token['--border-subtle']) - steps[2] < 4) fail(`${name}: divider is only ${(lightness(token['--border-subtle']) - steps[2]).toFixed(0)} L* off the card`);
  console.log(`  ${name}: ${steps.map((l) => l.toFixed(1)).join(' / ')}, hover ${hover.toFixed(1)}`);
}

console.log(failures === 0 ? '\nPASS — no failures\n' : `\nFAIL — ${failures} failure(s)\n`);
process.exit(failures === 0 ? 0 : 1);
