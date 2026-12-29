// Whether a page is dark, from what is stored. Pure, so it runs in Node:
//   node test/settings.test.js
process.env.TZ = 'America/New_York';
const settings = require('../src/settings.js');

const failures = [];
const check = (what, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures.push(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
};
const { isOn, isPaused, isDark, withPause, afterShortcut } = settings;
const A = 'online.iona.edu';
const B = 'learn.x.edu';

check('nothing stored is on', [isOn({}), isDark({}, A)], [true, true]);
check('nothing readable is on', [isOn(undefined), isDark(null, A)], [true, true]);
check('switched off', [isOn({ darkModeEnabled: false }), isDark({ darkModeEnabled: false }, A)], [false, false]);

const paused = { darkModeEnabled: true, pausedSites: [A] };
check('paused here', [isPaused(paused, A), isDark(paused, A)], [true, false]);
check('and only here', [isPaused(paused, B), isDark(paused, B)], [false, true]);
check('still on as a whole', isOn(paused), true);
check('off beats a missing pause', isDark({ darkModeEnabled: false, pausedSites: [] }, A), false);
check('junk is no pause', [isDark({ pausedSites: 'online.iona.edu' }, A), isDark({ pausedSites: [null, 7] }, A)], [true, true]);
check('no site in front', isPaused(paused, null), false);

check('pause', withPause({}, A, true), { pausedSites: [A] });
check('pause twice', withPause(paused, A, true), { pausedSites: [A] });
check('pause another', withPause(paused, B, true), { pausedSites: [A, B] });
check('resume', withPause({ pausedSites: [A, B] }, A, false), { pausedSites: [B] });
check('resume what is not paused', withPause({}, A, false), { pausedSites: [] });
check('drop the pauses of schools that are gone', settings.withPausesWhere({ pausedSites: [A, B] }, (site) => site === A), { pausedSites: [A] });
check('none gone, nothing to write', settings.withPausesWhere({ pausedSites: [A] }, () => true), null);
check('does not write to what it was given', (withPause(paused, B, true), paused.pausedSites), [A]);

// Whatever is stored, pressing it changes the page the student is looking at.
for (const stored of [{}, { darkModeEnabled: true }, { darkModeEnabled: false }, paused, { darkModeEnabled: false, pausedSites: [A, B] }]) {
  const after = { ...stored, ...afterShortcut(stored, A) };
  check(`shortcut flips the page, from ${JSON.stringify(stored)}`, isDark(after, A), !isDark(stored, A));
  check('and flips it back', isDark({ ...after, ...afterShortcut(after, A) }, A), isDark(stored, A));
}
check('it leaves other pauses alone', afterShortcut({ darkModeEnabled: false, pausedSites: [A, B] }, A), { darkModeEnabled: true, pausedSites: [B] });
check('away from Blackboard it is the main switch', [afterShortcut(paused, null), afterShortcut({ darkModeEnabled: false, pausedSites: [A] }, null)],
  [{ darkModeEnabled: false }, { darkModeEnabled: true }]);

// ─── On a schedule ────────────────────────────────────────────────────────
const { modeOf, hoursOf, nextChange, afterSwitch, withSchedule, isHeld } = settings;
const at = (h, m = 0, day = 20) => new Date(2027, 0, day, h, m).getTime();
const NIGHT = { darkSchedule: { mode: 'hours', from: 20 * 60, to: 7 * 60 } };
const DAY = { darkSchedule: { mode: 'hours', from: 9 * 60, to: 17 * 60 } };

check('no schedule', [modeOf({}), modeOf(null), modeOf({ darkSchedule: { mode: 'x' } })], ['always', 'always', 'always']);
check('across midnight', [19, 20, 23, 0, 6, 7, 12].map((h) => isOn(NIGHT, at(h))), [false, true, true, true, true, false, false]);
check('to the minute', [isOn(NIGHT, at(19, 59)), isOn(NIGHT, at(20, 0)), isOn(NIGHT, at(6, 59)), isOn(NIGHT, at(7, 0))], [false, true, true, false]);
check('within a day', [8, 9, 16, 17].map((h) => isOn(DAY, at(h))), [false, true, true, false]);
check('the same time twice is all day', [0, 12, 20].map((h) => isOn({ darkSchedule: { mode: 'hours', from: 1200, to: 1200 } }, at(h))), [true, true, true]);
check('the main switch does not matter while there is one', isOn({ ...NIGHT, darkModeEnabled: false }, at(23)), true);
check('a pause still does', isDark({ ...NIGHT, pausedSites: [A] }, A, at(23)), false);
check('junk hours fall back to 8pm to 7am', hoursOf({ darkSchedule: { mode: 'hours', from: 'x', to: 9999 } }), { from: 1200, to: 420 });

check('next change, by day', nextChange(NIGHT, at(12)), at(20));
check('next change, in the evening', nextChange(NIGHT, at(21)), at(7, 0, 21));
check('next change, after midnight', nextChange(NIGHT, at(1)), at(7));
check('next change, on the minute', nextChange(NIGHT, at(20)), at(7, 0, 21));
check('nothing to wait for', [nextChange({}, at(12)), nextChange({ darkSchedule: { mode: 'system' } }, at(12)), nextChange({ darkSchedule: { mode: 'hours', from: 5, to: 5 } }, at(12))], [null, null, null]);
// Clocks go forward at 2am on 14 March 2027 and back on 7 November.
for (const [y, mo, d] of [[2027, 2, 13], [2027, 2, 14], [2027, 10, 6], [2027, 10, 7]]) {
  for (let h = 0; h < 24; h++) {
    const now = new Date(y, mo, d, h, 17).getTime();
    const next = nextChange(NIGHT, now);
    if (!(next > now && next - now <= 25 * 3600e3)) failures.push(`next change across a clock change, ${mo + 1}/${d} ${h}:17: ${(next - now) / 3600e3}h away`);
    if (isOn(NIGHT, next + 1000) === isOn(NIGHT, now)) failures.push(`nothing changes at the next change, ${mo + 1}/${d} ${h}:17`);
  }
}

// Switched by hand: it holds until the schedule would next change anything.
const lightAtNight = { ...NIGHT, ...afterSwitch(NIGHT, false, at(22)) };
check('off at 10pm', [isOn(lightAtNight, at(22)), isHeld(lightAtNight, at(22))], [false, true]);
check('still off at 6am', isOn(lightAtNight, at(6, 0, 21)), false);
check('and the schedule is back the next evening', [isOn(lightAtNight, at(12, 0, 21)), isOn(lightAtNight, at(20, 0, 21)), isHeld(lightAtNight, at(20, 0, 21))], [false, true, false]);
const darkAtNoon = { ...NIGHT, ...afterSwitch(NIGHT, true, at(12)) };
check('on at noon, through the evening', [isOn(darkAtNoon, at(13)), isOn(darkAtNoon, at(21)), isOn(darkAtNoon, at(8, 0, 21))], [true, true, false]);
check('switching back leaves nothing behind', afterSwitch(lightAtNight, true, at(22, 5)), { darkOverride: null });
check('with no schedule it is the main switch', [afterSwitch({}, false, at(12)), afterSwitch({}, true, at(12))], [{ darkModeEnabled: false }, { darkModeEnabled: true }]);
// A clock that was wrong when it was pressed must not hold it for years.
check('held from a wrong clock', isOn({ ...NIGHT, darkOverride: { dark: false, until: at(22) + 400 * 864e5 } }, at(22)), true);

const LIKE = { darkSchedule: { mode: 'system' } };
check('like the computer', [isOn({ ...LIKE, systemDark: true }), isOn({ ...LIKE, systemDark: false }), isOn(LIKE)], [true, false, true]);
const held = { ...LIKE, systemDark: true, ...afterSwitch({ ...LIKE, systemDark: true }, false, at(12)) };
check('off by hand on a dark computer', [isOn(held), isHeld(held)], [false, true]);
check('until the computer changes', [isOn({ ...held, systemDark: false }), isOn({ ...held, systemDark: false, darkOverride: null })], [false, false]);
// Light, dark and light again must not bring back what was held the first time.
const roundTrip = [true, false, true].reduce((stored, dark) => ({ ...stored, ...settings.withSystem(stored, dark) }), held);
check('a change of the computer ends it for good', [isOn(roundTrip), isHeld(roundTrip)], [true, false]);
check('no change, nothing to write', settings.withSystem(held, true), null);
const heldLight = { ...LIKE, systemDark: false, ...afterSwitch({ ...LIKE, systemDark: false }, true, at(12)) };
check('on by hand on a light one, then it turns dark and light', [isOn(heldLight), isOn({ ...heldLight, systemDark: true })], [true, true]);

for (const [name, stored, now] of [['at night', NIGHT, at(22)], ['by day', NIGHT, at(12)], ['held', lightAtNight, at(22)], ['like the computer', { ...LIKE, systemDark: false }, at(12)], ['paused at night', { ...NIGHT, pausedSites: [A] }, at(22)], ['paused by day', { ...NIGHT, pausedSites: [A] }, at(12)]]) {
  const after = { ...stored, ...afterShortcut(stored, A, now) };
  check(`shortcut flips the page, ${name}`, isDark(after, A, now), !isDark(stored, A, now));
}

check('choosing hours drops what was held', withSchedule('hours', { from: 1290, to: 300 }), { darkSchedule: { mode: 'hours', from: 1290, to: 300 }, darkOverride: null });
check('choosing the computer', withSchedule('system'), { darkSchedule: { mode: 'system' }, darkOverride: null });
check('choosing always means dark', withSchedule('always'), { darkSchedule: null, darkOverride: null, darkModeEnabled: true });

// ─── The mirror: what the first frame has to go on ────────────────────────
const { toMirror, fromMirror } = settings;
check('with no schedule it is the answer, as it always was', [toMirror({}, A), toMirror({ darkModeEnabled: false }, A), toMirror(paused, A), toMirror(paused, B)], ['on', 'off', 'off', 'on']);
check('what earlier versions wrote', [isDark(fromMirror('on', A), A), isDark(fromMirror('off', A), A), isDark(fromMirror(null, A), A)], [true, false, true]);
check('nonsense is on', ['{', '{}', '7', 'null', '[]'].map((text) => isDark(fromMirror(text, A), A, at(12))), [true, true, true, true, true]);
// Written at noon, read after dark: the rule has to survive, not the answer.
for (const stored of [NIGHT, lightAtNight, { ...NIGHT, pausedSites: [B, A] }, { ...LIKE, systemDark: false }, held]) {
  const text = toMirror(stored, A);
  for (const now of [at(12), at(22), at(3, 0, 21), at(21, 0, 21)]) {
    check(`mirror of ${JSON.stringify(stored)} at ${new Date(now).toISOString()}`, isDark(fromMirror(text, A), A, now), isDark(stored, A, now));
  }
}
check('it does not tell one school about another', toMirror({ ...NIGHT, pausedSites: [B, A] }, A).includes(B), false);

check('theme', [settings.themeOf({}), settings.themeOf(null), settings.themeOf({ theme: 'black' }), settings.themeOf({ theme: 'soft' }), settings.themeOf({ theme: 'neon' })], ['standard', 'standard', 'black', 'soft', 'standard']);
check('a theme survives in the mirror', settings.themeOf(fromMirror(toMirror({ theme: 'soft' }, A))), 'soft');
for (const stored of [{ theme: 'soft' }, { theme: 'black', darkModeEnabled: false }, { theme: 'black', pausedSites: [A] }]) {
  check(`and so does the answer, ${JSON.stringify(stored)}`, isDark(fromMirror(toMirror(stored, A)), A), isDark(stored, A));
}
const { colourOf, withColour, withChanges, keysFor } = settings;
const [COLOUR_A, COLOUR_B] = [A, B].map((site) => `schoolColour:${site}`);
const COLOURED = { [COLOUR_A]: { src: '/logo.png', hex: '#154733' }, [COLOUR_B]: { src: '/x', hex: '#000080' } };
check('a school colour', [colourOf(COLOURED, A), colourOf(COLOURED, 'else.edu'), colourOf({}, A), colourOf(null, A)], ['#154733', null, null, null]);
check('not one that is not a colour', ['red', '#12', null, 7, 'url(x)'].map((hex) => colourOf({ [COLOUR_A]: { hex } }, A)), [null, null, null, null, null]);
check('turned off', colourOf({ [COLOUR_A]: { hex: '#154733', off: true } }, A), null);
check('found again, still turned off', withColour({ [COLOUR_A]: { src: 'old', hex: '#154733', off: true } }, A, { src: 'new', hex: '#111188' }), { [COLOUR_A]: { src: 'new', hex: '#111188', off: true } });
const readByBoth = {};
const savedByBoth = { ...withColour(readByBoth, A, { hex: '#111188' }), ...withColour(readByBoth, B, { hex: '#000080' }) };
check('two schools saving at once both keep theirs', [colourOf(savedByBoth, A), colourOf(savedByBoth, B)], ['#111188', '#000080']);
check('it is there for the first frame', colourOf(fromMirror(toMirror(COLOURED, A)), A), '#154733');
check('without the other school', toMirror(COLOURED, A).includes('000080'), false);
check('and dark or not survives with it', [true, false].map((on) => isDark(fromMirror(toMirror({ ...COLOURED, darkModeEnabled: on }, A)), A)), [true, false]);

const EVERYWHERE = ['darkModeEnabled', 'pausedSites', 'darkSchedule', 'darkOverride', 'systemDark', 'theme'];
check('what to read', [settings.KEYS, keysFor(A), keysFor(null)], [EVERYWHERE, [...EVERYWHERE, COLOUR_A], EVERYWHERE]);
check('a change is taken in, the rest is kept', withChanges({ theme: 'soft', pausedSites: [A] }, { pausedSites: { oldValue: [A], newValue: [A, B] } }, A), { theme: 'soft', pausedSites: [A, B] });
check('so is one that removes a setting', settings.themeOf(withChanges({ theme: 'soft' }, { theme: { oldValue: 'soft' } }, A)), 'standard');
check('and this school being given a colour', colourOf(withChanges({}, { [COLOUR_A]: { newValue: { hex: '#154733' } } }, A), A), '#154733');
check('nothing here is about this site', [{ showCardGrades: { newValue: true } }, { [COLOUR_B]: { newValue: { hex: '#000080' } } }, {}].map((changes) => withChanges(COLOURED, changes, A)), [null, null, null]);

console.log(failures.length ? failures.join('\n') + `\nFAIL — ${failures.length}` : 'PASS — no failures');
process.exitCode = failures.length ? 1 : 0;
