/**
 * school-colour.js — a school's own accent, read from its logo.
 *
 * Until this has found one, every school but Iona wears the same indigo. The
 * logo at the top of Ultra's navigation is on the school's own origin, so a
 * canvas may read it. What it finds is stored per school and painted by
 * content.js, from the first frame of the next page on.
 *
 * Where the logo sits has only been seen at Iona, so nothing here goes by a
 * class name. A picture is taken for the logo by where it is and where it came
 * from; anything doubtful is left alone, and the indigo stays. The popup can
 * turn a colour off again.
 *
 * Wrapped in a function because content scripts share one lexical scope.
 */
(() => {
  'use strict';

  if (window.top !== window) return;
  const site = location.hostname;
  // Set by hand, so there is nothing to look for.
  if (typeof DarkboardAccent === 'undefined' || DarkboardAccent.baseFor(site)) return;

  // Ultra draws its navigation some time after the page has loaded.
  const LOOKS_MS = [0, 1500, 4000, 9000];
  const SAMPLE = 48;

  // The student's own photo is in the same rail, and must not set the colour
  // of the page.
  const PEOPLE = '[class*="avatar" i], [class*="profile" i], [class*="user" i]';
  const CONTENT = 'main, [role="main"], article';

  function isLogo(img) {
    if (!img.complete || !img.naturalWidth || img.closest(PEOPLE) || img.closest(CONTENT)) return false;
    if (/avatar|profile/i.test(img.currentSrc)) return false;
    // Another site's picture would taint the canvas, and is not the school's.
    if (new URL(img.currentSrc, location.href).origin !== location.origin) return false;
    const box = img.getBoundingClientRect();
    return box.width >= 24 && box.width <= 320 && box.height >= 12 && box.height <= 160
      && box.left >= 0 && box.left < 120 && box.top >= 0 && box.top < 140;
  }

  function findLogo() {
    return [...document.images].filter(isLogo)
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0] || null;
  }

  function readColour(img) {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(img, 0, 0, SAMPLE, SAMPLE);
    return DarkboardAccent.baseFromPixels(context.getImageData(0, 0, SAMPLE, SAMPLE).data);
  }

  // An inlined logo is its own address, and can be megabytes long.
  const nameOf = (src) => (src.length > 300 ? `${src.slice(0, 80)}…${src.length}` : src);

  async function look() {
    // Sign-in pages show another picture, and a school would change colour
    // each time somebody signed in.
    if (!location.pathname.startsWith('/ultra/')) return false;
    const img = findLogo();
    if (!img) return false;

    const src = nameOf(img.currentSrc);
    const stored = await chrome.storage.local.get(DarkboardSettings.keysFor(site));
    if (DarkboardSettings.foundColour(stored, site)?.src === src) return true;

    // Null is stored too: a logo with no colour in it is not worth reading
    // again on every page.
    await chrome.storage.local.set(DarkboardSettings.withColour(stored, site, { src, hex: readColour(img) }));
    return true;
  }

  async function lookUntilFound() {
    let waited = 0;
    for (const at of LOOKS_MS) {
      await new Promise((resolve) => setTimeout(resolve, at - waited));
      waited = at;
      try {
        if (await look()) return;
      } catch (e) {
        // The picture could not be read after all, or this page outlived an
        // update of the extension. Either way the indigo stays.
        return;
      }
    }
  }

  if (document.readyState === 'complete') lookUntilFound();
  else window.addEventListener('load', lookUntilFound, { once: true });
})();
