/**
 * settings.js — whether a page is dark, from what is stored.
 *
 * One answer for the page, the popup and the keyboard shortcut. Pure, so
 * test/settings.test.js can run it in Node: it is given the time, and what the
 * computer's own theme is comes out of storage like everything else.
 *
 * A site is the host of the page in the address bar. A frame asks about that
 * one and not its own, or pausing a school would leave the files it embeds
 * dark.
 */

const DarkboardSettings = (() => {
  const DARK_KEY = 'darkModeEnabled';
  const PAUSED_KEY = 'pausedSites';
  // Absent, { mode: 'hours', from, to } in minutes after midnight, or
  // { mode: 'system' }.
  const SCHEDULE_KEY = 'darkSchedule';
  // What a switch by hand holds against the schedule: { dark, until } or, with
  // no time to hold it until, { dark, system }.
  const HELD_KEY = 'darkOverride';
  // The computer's own theme, as the last page or popup to look found it. A
  // frame cannot look for itself: Chrome tells it what the frame element
  // around it is set to, which is dark because this theme set it.
  const SYSTEM_KEY = 'systemDark';
  const THEME_KEY = 'theme';
  const KEYS = [DARK_KEY, PAUSED_KEY, SCHEDULE_KEY, HELD_KEY, SYSTEM_KEY, THEME_KEY];
  // { src, hex, off }, where hex is null for a logo with no colour in it and
  // off is the student preferring the plain indigo. Each school has a key of
  // its own because each writes its own: in one shared map, two schools opened
  // together would each save it without the other's.
  const colourKey = (site) => `schoolColour:${site}`;
  const keysFor = (site) => (site ? [...KEYS, colourKey(site)] : KEYS);

  const THEMES = ['standard', 'black', 'soft'];
  const themeOf = (stored) => (THEMES.includes(stored?.[THEME_KEY]) ? stored[THEME_KEY] : 'standard');

  const DEFAULT_HOURS = { from: 20 * 60, to: 7 * 60 };
  const DAY_MINUTES = 24 * 60;
  // A day is at most 25 hours long. Anything held for longer was held while
  // the clock was wrong.
  const LONGEST_HOLD_MS = 25 * 60 * 60 * 1000;

  const foundColour = (stored, site) => stored?.[colourKey(site)] ?? null;

  function colourOf(stored, site) {
    const found = foundColour(stored, site);
    return found && !found.off && /^#[0-9a-f]{6}$/i.test(found.hex) ? found.hex : null;
  }

  const isMinute = (value) => Number.isInteger(value) && value >= 0 && value < DAY_MINUTES;
  const minuteOf = (now) => new Date(now).getHours() * 60 + new Date(now).getMinutes();

  function modeOf(stored) {
    const mode = stored?.[SCHEDULE_KEY]?.mode;
    return mode === 'hours' || mode === 'system' ? mode : 'always';
  }

  function hoursOf(stored) {
    const { from, to } = stored?.[SCHEDULE_KEY] || {};
    return { from: isMinute(from) ? from : DEFAULT_HOURS.from, to: isMinute(to) ? to : DEFAULT_HOURS.to };
  }

  function scheduledDark(stored, now) {
    if (modeOf(stored) === 'system') return stored[SYSTEM_KEY] !== false;
    const { from, to } = hoursOf(stored);
    const minute = minuteOf(now);
    if (from === to) return true;
    return from < to ? minute >= from && minute < to : minute >= from || minute < to;
  }

  // When the schedule next changes anything, or null when time alone never
  // will. Asked of the calendar rather than added up, because a day with a
  // clock change in it is not 24 hours long.
  function nextChange(stored, now) {
    if (modeOf(stored) !== 'hours') return null;
    const { from, to } = hoursOf(stored);
    if (from === to) return null;
    const minute = scheduledDark(stored, now) ? to : from;
    const next = new Date(now);
    next.setHours(0, minute, 0, 0);
    if (next.getTime() <= now) {
      next.setDate(next.getDate() + 1);
      next.setHours(0, minute, 0, 0);
    }
    return next.getTime();
  }

  function isHeld(stored, now) {
    const held = stored?.[HELD_KEY];
    if (!held || typeof held.dark !== 'boolean') return false;
    if (modeOf(stored) === 'hours') return held.until > now && held.until - now <= LONGEST_HOLD_MS;
    if (modeOf(stored) === 'system') return held.system === (stored[SYSTEM_KEY] !== false);
    return false;
  }

  // With no schedule, on unless switched off, so dark mode just works from the
  // first install, and when storage cannot be read.
  function isOn(stored, now = Date.now()) {
    if (modeOf(stored) === 'always') return !stored || stored[DARK_KEY] !== false;
    return isHeld(stored, now) ? stored[HELD_KEY].dark : scheduledDark(stored, now);
  }

  const pausedSites = (stored) => (stored && Array.isArray(stored[PAUSED_KEY]) ? stored[PAUSED_KEY] : []);
  const isPaused = (stored, site) => pausedSites(stored).includes(site);
  const isDark = (stored, site, now = Date.now()) => isOn(stored, now) && !isPaused(stored, site);

  // ─── What to write ────────────────────────────────────────────────────

  function withPause(stored, site, paused) {
    const others = pausedSites(stored).filter((other) => other !== site);
    return { [PAUSED_KEY]: paused ? [...others, site] : others };
  }

  function withPausesWhere(stored, keep) {
    const kept = pausedSites(stored).filter(keep);
    return kept.length === pausedSites(stored).length ? null : { [PAUSED_KEY]: kept };
  }

  // Switched by hand. Against a schedule that holds until the schedule would
  // next change something, or the page would flip back a moment later.
  function afterSwitch(stored, dark, now = Date.now()) {
    const mode = modeOf(stored);
    if (mode === 'always') return { [DARK_KEY]: dark };
    if (scheduledDark(stored, now) === dark) return { [HELD_KEY]: null };
    if (mode === 'system') return { [HELD_KEY]: { dark, system: stored[SYSTEM_KEY] !== false } };
    return { [HELD_KEY]: { dark, until: nextChange(stored, now) ?? now + LONGEST_HOLD_MS } };
  }

  // The shortcut pressed on a page of `site`, or on one that is not Blackboard
  // when it is null. It always changes the page being looked at: flipping the
  // main switch alone would do nothing visible on a paused site, which reads
  // as a shortcut that does not work.
  function afterShortcut(stored, site, now = Date.now()) {
    if (isDark(stored, site, now)) return afterSwitch(stored, false, now);
    return {
      ...afterSwitch(stored, true, now),
      ...(isPaused(stored, site) ? withPause(stored, site, false) : {}),
    };
  }

  function withSchedule(mode, hours) {
    if (mode === 'always') return { [SCHEDULE_KEY]: null, [HELD_KEY]: null, [DARK_KEY]: true };
    return { [SCHEDULE_KEY]: { mode, ...(mode === 'hours' ? hours || DEFAULT_HOURS : {}) }, [HELD_KEY]: null };
  }

  function withColour(stored, site, found) {
    return { [colourKey(site)]: { ...foundColour(stored, site), ...found } };
  }

  // The computer changed its theme, which ends whatever was held against it.
  // Left in place, that would count again the next time it changed back.
  function withSystem(stored, systemDark) {
    if (stored?.[SYSTEM_KEY] === systemDark) return null;
    return { [SYSTEM_KEY]: systemDark, [HELD_KEY]: null };
  }

  // ─── The mirror ───────────────────────────────────────────────────────
  // What the first frame has to go on, before storage answers. With a schedule
  // it has to be the rule: an answer written at noon is wrong after dark, and
  // the first page of the evening would flash white. With nothing to say but
  // on or off it stays what earlier versions wrote. Only this site's own pause
  // and colour go in, because the page's origin can read it.

  function toMirror(stored, site) {
    const hex = colourOf(stored, site);
    if (modeOf(stored) === 'always' && themeOf(stored) === 'standard' && !hex) return isDark(stored, site) ? 'on' : 'off';
    return JSON.stringify({
      [DARK_KEY]: stored[DARK_KEY],
      [PAUSED_KEY]: isPaused(stored, site) ? [site] : [],
      [SCHEDULE_KEY]: stored[SCHEDULE_KEY],
      [HELD_KEY]: stored[HELD_KEY] ?? null,
      [SYSTEM_KEY]: stored[SYSTEM_KEY],
      [THEME_KEY]: themeOf(stored),
      ...(hex ? { [colourKey(site)]: { hex } } : {}),
    });
  }

  function fromMirror(text) {
    if (text === 'off') return { [DARK_KEY]: false };
    if (!text || text[0] !== '{') return {};
    try {
      return JSON.parse(text);
    } catch (e) {
      return {};
    }
  }

  // What chrome.storage.onChanged says, taken into settings already read. Null
  // when none of it is about this site.
  function withChanges(stored, changes, site) {
    const changed = keysFor(site).filter((key) => key in changes);
    if (!changed.length) return null;
    return { ...stored, ...Object.fromEntries(changed.map((key) => [key, changes[key].newValue])) };
  }

  return {
    KEYS, keysFor, themeOf, foundColour, colourOf, modeOf, hoursOf, nextChange, isHeld, isOn, isPaused, isDark,
    withPause, withPausesWhere, withSchedule, withSystem, withColour, afterSwitch, afterShortcut, toMirror, fromMirror, withChanges,
  };
})();

// The worker is a module, where a top-level const stays private to the file.
globalThis.DarkboardSettings = DarkboardSettings;

if (typeof module !== 'undefined' && module.exports) module.exports = DarkboardSettings;
