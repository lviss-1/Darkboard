// Whether a page is dark, from what is stored. Pure, so it runs in Node:
//   node test/settings.test.js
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

check('what to read', settings.KEYS, ['darkModeEnabled', 'pausedSites']);
check('what concerns it', [settings.touches({ pausedSites: {} }), settings.touches({ darkModeEnabled: {} }), settings.touches({ showCardGrades: {} })], [true, true, false]);

console.log(failures.length ? failures.join('\n') + `\nFAIL — ${failures.length}` : 'PASS — no failures');
process.exitCode = failures.length ? 1 : 0;
