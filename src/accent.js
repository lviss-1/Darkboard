/**
 * accent.js — derives the theme's accent ramp from one institution colour.
 *
 * The theme used to carry a hand-tuned maroon: --accent-primary plus six
 * values eyeballed from it. That is fine for one university and wrong for the
 * next, whose brand colour this would fight on every page. This turns the
 * whole ramp into a function of a single base colour.
 *
 * Deliberately pure — no DOM, no chrome.*, no side effects — so the maths can
 * be swept over hundreds of colours in Node rather than eyeballed in a
 * browser. See test/accent.test.js. Every rule below exists because a simpler
 * version of it was written first and then failed that sweep.
 *
 * Loaded as a content script before content.js, and read directly by the test
 * through the same global. No module system, because the extension has no
 * build step and should not grow one for this.
 */

const DarkboardAccent = (() => {
  // ─── sRGB ↔ OKLab ───────────────────────────────────────────────────────
  // OKLCH rather than HSL because lightness steps have to look even across
  // hues. An HSL step of 6% is a different perceptual distance at yellow than
  // at navy, and the ramp needs one rule that works for both. This is the same
  // reasoning that put the surface ladder in CIE L*.
  const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

  function parseHex(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  }

  const toHex = (rgb) =>
    '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

  function rgbToOklab([r, g, b]) {
    r = srgbToLinear(r); g = srgbToLinear(g); b = srgbToLinear(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }

  function oklabToRgb([L, a, b]) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
    return [
      linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }

  function toLCH(hex) {
    const rgb = parseHex(hex);
    if (!rgb) return null;
    const [L, a, b] = rgbToOklab(rgb);
    return { L, C: Math.hypot(a, b), H: Math.atan2(b, a) };
  }

  const fromLCH = ({ L, C, H }) =>
    toHex(oklabToRgb([L, C * Math.cos(H), C * Math.sin(H)]));

  // ─── WCAG ───────────────────────────────────────────────────────────────
  function luminance(hex) {
    const [r, g, b] = parseHex(hex).map(srgbToLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    const hi = Math.max(x, y), lo = Math.min(x, y);
    return (hi + 0.05) / (lo + 0.05);
  }

  // The surface ladders from dark-mode.css section 1, one per theme, canvas
  // first. The focus ring has to clear every one of these, because it can be
  // drawn on any of them.
  //
  // `hover` is the interactive hover surface: each school's own hue at the
  // lightness and chroma of this theme. It was a fixed Iona tint, so every
  // other school got maroon hovers beside its own accent (a tester's
  // screenshots from UMBC, indigo, showed it).
  const THEMES = {
    standard: {
      surfaces: ['#0a0a0c', '#131319', '#1f1f27', '#26262f', '#2b2b35', '#383844'],
      hover: { L: 0.320, C: 0.043 },
    },
    black: {
      surfaces: ['#000000', '#0e0e13', '#19191f', '#202028', '#25252e', '#32323d'],
      hover: { L: 0.300, C: 0.043 },
    },
    soft: {
      surfaces: ['#1c1c22', '#24242b', '#2f2f38', '#363640', '#3b3b46', '#484855'],
      hover: { L: 0.395, C: 0.043 },
    },
  };
  const WHITE = '#ffffff';
  const NEAR_BLACK = '#0a0a0c';

  // Targets sit above the WCAG floor on purpose. Deriving to exactly 3.00
  // leaves a value one rounding error from failing, and it produced a visibly
  // dimmer rim and ring than the hand-tuned ones it replaced.
  const LABEL_MIN = 4.5;
  const BOUNDARY_MIN = 3;
  const RIM_TARGET = 3.5;
  const RING_TARGET = 4.5;

  // The smallest OKLab lightness move that reads as a deliberate state change
  // rather than a rendering artefact. In the same units as the surface ladder's
  // steps, which is the point of measuring here rather than in contrast ratio.
  const MIN_STEP_L = 0.045;

  // The rim is lightened AND saturated; see where it is derived below.
  // MAX_CHROMA keeps the boost inside a range sRGB can actually render, so a
  // colour that is already vivid does not get clipped into a different hue.
  const RIM_CHROMA_BOOST = 1.8;
  const MAX_CHROMA = 0.37;

  // Below this chroma there is no hue to build a ramp from — a near-black or
  // near-white "brand colour" is not an accent. Blackboard's own default
  // --palette-primary-main (#262626) lands here, which is why it cannot be
  // used as a source.
  const MIN_CHROMA = 0.035;

  // The link colours were fixed Iona tints as well. Iona's shipped values sit
  // at these OKLCH lightnesses and chromas; each school keeps them and takes
  // its own hue. The link search starts at Iona's link lightness and only
  // climbs, so Iona's own link moves as little as possible.
  const LINK = { L: 0.744, C: 0.093 };
  const LINK_HOVER = { step: 0.10, C: 0.064 };
  const LINK_TARGET = 4.5;

  /** Whichever of white / near-black reads better on this fill. */
  const labelFor = (fill) => (contrast(WHITE, fill) >= contrast(NEAR_BLACK, fill) ? WHITE : NEAR_BLACK);

  /**
   * Derives the full accent ramp from a base colour, for one theme.
   * Returns null when the colour cannot produce an accessible ramp, so the
   * caller falls back to the stylesheet's own values rather than shipping
   * something unreadable.
   */
  function derive(base, theme = THEMES.standard) {
    const PAGE = theme.surfaces[0];
    const lch = toLCH(base);
    if (!lch || !Number.isFinite(lch.L)) return null;
    if (lch.C < MIN_CHROMA) return null;

    const { C, H } = lch;
    const at = (L) => fromLCH({ L: Math.max(0.05, Math.min(0.97, L)), C, H });

    // Fit the fill by searching, not by clamping to a guessed range: start
    // from the institution's own lightness and only move if its own colour
    // cannot carry a label.
    let accent = null, accentL = null;
    const candidates = [lch.L].concat(Array.from({ length: 60 }, (_, i) => 0.25 + i * 0.01));
    for (const L of candidates) {
      const hex = at(L);
      if (contrast(labelFor(hex), hex) >= LABEL_MIN) { accent = hex; accentL = L; break; }
    }
    if (!accent) return null;

    const onAccent = labelFor(accent);

    // Hover prefers to lighten: on a dark canvas a control under the pointer
    // should advance, not recede. It gives that up for two reasons — when
    // lightening would cost the label its contrast (a mid-light fill like
    // UCLA blue), and when the fill is already so light there is no headroom
    // left and the "step" clamps to no movement at all. A near-white fill
    // produced a hover identical to itself until the sweep caught it.
    //
    // Distinctness is measured as a difference in OKLab lightness, not as a
    // contrast ratio. Ratio compresses at both ends of the range, so it calls
    // a clearly visible step between two pale yellows 1.00 while calling an
    // invisible one between two near-blacks 1.10. The whole reason this module
    // is in OKLCH is that its lightness is perceptually even; the threshold
    // should be too.
    const stepped = (magnitude, preferLighter) => {
      for (const dir of preferLighter ? [1, -1] : [-1, 1]) {
        const L = accentL + dir * magnitude;
        const hex = at(L);
        const moved = Math.abs(toLCH(hex).L - toLCH(accent).L);
        if (moved < MIN_STEP_L) continue;              // clamped, or too close to see
        if (contrast(onAccent, hex) < LABEL_MIN) continue;
        return hex;
      }
      return null;
    };
    const hover = stepped(0.06, true);
    const deep = stepped(0.12, false);
    if (!hover || !deep) return null;

    // A rim only earns its place when the fill is not already its own
    // boundary. WCAG 1.4.11 wants 3:1 for the edge of a control; a light
    // accent on this canvas clears that unaided and a rim would just be noise.
    //
    // Where one is needed it gains chroma as well as lightness. Lightening at
    // constant chroma washes the rim out — on Iona it derived a muted mauve
    // where the hand-tuned value was vivid, a visible downgrade on every
    // primary button. Measuring the shipped rim showed why: it carried nearly
    // twice the base's chroma. With the boost the derived value lands ΔE 0.011
    // from it, inside a just-noticeable difference. A rim exists to be seen.
    let edge = accent;
    if (contrast(accent, PAGE) < BOUNDARY_MIN) {
      edge = null;
      const rimC = Math.min(C * RIM_CHROMA_BOOST, MAX_CHROMA);
      for (let d = 0.04; d <= 0.65; d += 0.01) {
        const hex = fromLCH({ L: Math.min(accentL + d, 0.97), C: rimC, H });
        if (contrast(hex, PAGE) >= RIM_TARGET) { edge = hex; break; }
      }
      if (!edge) return null;
    }

    // This school's hover surface stands in for Iona's in the ladder, so the
    // ring and the link below are measured against the surface they will
    // actually sit on.
    const hoverSurface = fromLCH({ L: theme.hover.L, C: Math.min(C, theme.hover.C), H });
    const surfaces = theme.surfaces.concat(hoverSurface);
    const worst = (hex) => Math.min.apply(null, surfaces.map((s) => contrast(hex, s)));

    // The ring is measured against the surfaces and not against the fill,
    // because outline-offset draws it outside the control. Requiring it to
    // clear the fill as well made light accents unsolvable for no benefit.
    let ring = null;
    for (let L = 0.70; L <= 0.98; L += 0.01) {
      const hex = fromLCH({ L, C: Math.min(C, 0.09), H });
      if (worst(hex) >= RING_TARGET) { ring = hex; break; }
    }
    if (!ring) return null;

    // Link text has to read on every surface it can land on. The ring already
    // passed exactly that test, so it is the fallback: a school never loses
    // its whole ramp over its link colour.
    let link = ring;
    for (let L = LINK.L; L <= 0.98; L += 0.01) {
      const hex = fromLCH({ L, C: Math.min(C, LINK.C), H });
      if (worst(hex) >= LINK_TARGET) { link = hex; break; }
    }
    const linkHover = fromLCH({ L: Math.min(toLCH(link).L + LINK_HOVER.step, 0.97), C: Math.min(C, LINK_HOVER.C), H });

    const [r, g, b] = parseHex(accent).map((v) => Math.round(v * 255));
    return {
      '--accent-primary': accent,
      '--accent-hover': hover,
      '--accent-deep': deep,
      '--accent-edge': edge,
      '--text-on-accent': onAccent,
      '--border-focus': ring,
      '--bg-hover': hoverSurface,
      '--text-link': link,
      '--text-link-hover': linkHover,
      '--accent-glow': `rgba(${r}, ${g}, ${b}, 0.25)`,
      '--shadow-maroon': `0 2px 16px rgba(${r}, ${g}, ${b}, 0.3)`,
    };
  }

  // ─── A school's colour, from its logo ───────────────────────────────────
  // The most common hue among the pixels that have one. White, black and grey
  // are what logos are printed on and lettered in, so they count for nothing,
  // and a hue has to cover a real part of the logo or it is JPEG noise.
  // Counted by hue rather than by exact colour because a gradient or a second
  // shade of the same red is still the school's red.
  const HUE_BINS = 24;
  const LOGO_CHROMA = 0.05;
  const LOGO_SHARE = 0.04;

  function baseFromPixels(data) {
    const bins = Array.from({ length: HUE_BINS }, () => ({ count: 0, L: 0, a: 0, b: 0 }));
    let opaque = 0;

    for (let i = 0; i + 3 < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      opaque++;
      const [L, a, b] = rgbToOklab([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]);
      if (Math.hypot(a, b) < LOGO_CHROMA) continue;
      const turn = Math.atan2(b, a) / (2 * Math.PI) + 1;
      const bin = bins[Math.floor(turn * HUE_BINS) % HUE_BINS];
      bin.count++; bin.L += L; bin.a += a; bin.b += b;
    }
    if (!opaque) return null;

    // Neighbouring bins are taken together, around the circle, so a colour that
    // falls on the line between two is not split into two losers.
    const pairs = bins.map((bin, i) => {
      const next = bins[(i + 1) % HUE_BINS];
      return { count: bin.count + next.count, L: bin.L + next.L, a: bin.a + next.a, b: bin.b + next.b };
    });
    const top = pairs.reduce((best, pair) => (pair.count > best.count ? pair : best));
    if (top.count < opaque * LOGO_SHARE) return null;

    const hex = toHex(oklabToRgb([top.L / top.count, top.a / top.count, top.b / top.count]));
    return derive(hex) ? hex : null;
  }

  // ─── Source ─────────────────────────────────────────────────────────────
  // Iona is pinned rather than read from its logo, so the appearance does not
  // move for the students already on it. Any other school's comes from
  // school-colour.js, and until that has found one, from DEFAULT_BASE.
  const INSTITUTIONS = {
    'online.iona.edu': '#6f2c3e',
  };

  const baseFor = (hostname) =>
    Object.prototype.hasOwnProperty.call(INSTITUTIONS, hostname) ? INSTITUTIONS[hostname] : null;

  // What a school outside INSTITUTIONS gets until its own colour can be read.
  // The stylesheet's :root values are Iona maroon, so falling through to them
  // would put another university's colours on every page. A muted indigo
  // belongs to nobody and derives a full ramp; accent.test.js holds it to
  // both of those.
  const DEFAULT_BASE = '#4a5a8a';

  return { derive, baseFor, baseFromPixels, contrast, toLCH, fromLCH, labelFor, THEMES, INSTITUTIONS, DEFAULT_BASE };
})();

// Read by test/accent.test.js, which evaluates this file directly. Guarded so
// the same source works unchanged as a content script, where module is absent.
if (typeof module !== 'undefined' && module.exports) module.exports = DarkboardAccent;
