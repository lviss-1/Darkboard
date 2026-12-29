/**
 * settings.js — whether a page is dark, from what is stored.
 *
 * One answer for the page, the popup and the keyboard shortcut. Pure, so
 * test/settings.test.js can run it in Node.
 *
 * A site is the host of the page in the address bar. A frame asks about that
 * one and not its own, or pausing a school would leave the files it embeds
 * dark.
 */

const DarkboardSettings = (() => {
  const DARK_KEY = 'darkModeEnabled';
  const PAUSED_KEY = 'pausedSites';
  const KEYS = [DARK_KEY, PAUSED_KEY];

  // On unless switched off, so dark mode just works from the first install,
  // and when storage cannot be read.
  const isOn = (stored) => !stored || stored[DARK_KEY] !== false;

  const pausedSites = (stored) => (stored && Array.isArray(stored[PAUSED_KEY]) ? stored[PAUSED_KEY] : []);
  const isPaused = (stored, site) => pausedSites(stored).includes(site);
  const isDark = (stored, site) => isOn(stored) && !isPaused(stored, site);

  // What to write to pause a site or resume it.
  function withPause(stored, site, paused) {
    const others = pausedSites(stored).filter((other) => other !== site);
    return { [PAUSED_KEY]: paused ? [...others, site] : others };
  }

  // What to write when the shortcut is pressed on a page of `site`, or on one
  // that is not Blackboard when it is null. It always changes the page being
  // looked at: flipping the main switch alone would do nothing visible on a
  // paused site, which reads as a shortcut that does not work.
  function afterShortcut(stored, site) {
    if (isDark(stored, site)) return { [DARK_KEY]: false };
    return { [DARK_KEY]: true, ...(isPaused(stored, site) ? withPause(stored, site, false) : {}) };
  }

  const touches = (changes) => KEYS.some((key) => key in changes);

  return { KEYS, isOn, isPaused, isDark, withPause, afterShortcut, touches };
})();

// The worker is a module, where a top-level const stays private to the file.
globalThis.DarkboardSettings = DarkboardSettings;

if (typeof module !== 'undefined' && module.exports) module.exports = DarkboardSettings;
