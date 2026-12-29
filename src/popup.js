/**
 * popup.js — Toggle UI & State Management
 *
 */

import './settings.js';
import { showDue } from './popup-due.js';
import { HOSTED_PATTERN, isCompanyHost, isFilesHost, isHostedSchool, patternFor } from './sites.js';

const toggle    = document.getElementById('darkToggle');
const card      = document.getElementById('mainCard');
const statusEl  = document.getElementById('statusText');
const versionEl = document.getElementById('versionTag');
const scopeNote = document.getElementById('scopeNote');

versionEl.textContent = `v${chrome.runtime.getManifest().version}`;

// The rating prompt is a plain static link to the Chrome listing in popup.html.
// It used to be built here from chrome.runtime.id, which is the published id
// only when the extension was installed FROM a store; an unpacked build gets a
// locally generated one, so every development install linked to a listing that
// does not exist.
//
// The same package goes to Edge Add-ons, where the listing is another one. An
// update_url of Edge's own is proof of a store install, so there the runtime id
// is safe to use, and Edge opens a listing by id without a slug.
if (chrome.runtime.getManifest().update_url?.startsWith('https://edge.microsoft.com/')) {
  document.getElementById('rateLink').href = `https://microsoftedge.microsoft.com/addons/detail/${chrome.runtime.id}`;
}

// ─── The switch, and pausing one site ─────────────────────────────────────
// Writing the settings is the whole job: content.js follows them in every tab.
// The switch is for every school, so pausing one leaves it where it is.
const pauseAction = document.getElementById('pauseAction');
const colourAction = document.getElementById('colourAction');
const whenSelect  = document.getElementById('whenSelect');
const themeSelect = document.getElementById('themeSelect');
const hoursRow    = document.getElementById('hoursRow');
const hoursFrom   = document.getElementById('hoursFrom');
const hoursTo     = document.getElementById('hoursTo');

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const toField = (minutes) => new Date(0, 0, 1, 0, minutes).toTimeString().slice(0, 5);
const fromField = (value) => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };

let stored = {};
let school = null;

// This page can see the computer's own theme, like any page and unlike a
// frame, so it reports a change that no Blackboard tab was open to notice.
const computerIsDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

function statusFor(on, paused, now) {
  if (paused) return 'PAUSED ON THIS SITE';
  const word = on ? 'DARK' : 'LIGHT';
  const next = DarkboardSettings.nextChange(stored, now);
  switch (DarkboardSettings.modeOf(stored)) {
    case 'hours': return next === null ? `${word} ALL DAY` : `${word} UNTIL ${clock.format(next)}`;
    case 'system': return DarkboardSettings.isHeld(stored, now) ? `${word} FOR NOW` : `${word}, LIKE YOUR COMPUTER`;
    default: return on ? 'ACTIVE — BLACKBOARD TABS' : 'INACTIVE';
  }
}

function renderSwitch() {
  const now = Date.now();
  const on = DarkboardSettings.isOn(stored, now);
  const paused = on && DarkboardSettings.isPaused(stored, school);
  const mode = DarkboardSettings.modeOf(stored);
  const hours = DarkboardSettings.hoursOf(stored);

  toggle.checked = on;
  card.classList.toggle('active', on && !paused);
  statusEl.textContent = statusFor(on, paused, now);
  whenSelect.value = mode;
  themeSelect.value = DarkboardSettings.themeOf(stored);
  hoursRow.hidden = mode !== 'hours';
  hoursFrom.value = toField(hours.from);
  hoursTo.value = toField(hours.to);
  pauseAction.hidden = !on || !school;
  pauseAction.textContent = paused ? 'RESUME THIS SITE' : 'PAUSE THIS SITE';
}

function save(changes) {
  stored = { ...stored, ...changes };
  chrome.storage.local.set(changes);
  render();
}

// A colour read off a logo nobody here has seen may be a poor choice, so the
// panel that says a school is in beta can take it back.
const foundColour = () => DarkboardSettings.foundColour(stored, school);

function renderColour() {
  const found = foundColour();
  colourAction.hidden = !found?.hex;
  colourAction.textContent = found?.off ? 'USE YOUR SCHOOL’S COLOR' : 'USE INDIGO INSTEAD';
}

function render() {
  renderSwitch();
  renderColour();
}

colourAction.addEventListener('click', () => {
  save(DarkboardSettings.withColour(stored, school, { off: !foundColour().off }));
});

toggle.addEventListener('change', () => save(DarkboardSettings.afterSwitch(stored, toggle.checked)));

whenSelect.addEventListener('change', () => {
  save({
    ...DarkboardSettings.withSchedule(whenSelect.value),
    ...(whenSelect.value === 'system' ? { systemDark: computerIsDark() } : {}),
  });
});

themeSelect.addEventListener('change', () => save({ theme: themeSelect.value }));

for (const field of [hoursFrom, hoursTo]) {
  field.addEventListener('change', () => {
    if (!hoursFrom.value || !hoursTo.value) return;
    save(DarkboardSettings.withSchedule('hours', { from: fromField(hoursFrom.value), to: fromField(hoursTo.value) }));
  });
}

pauseAction.addEventListener('click', () => {
  save(DarkboardSettings.withPause(stored, school, !DarkboardSettings.isPaused(stored, school)));
});

// Storage that cannot be read leaves the default, which is what content.js
// does with it too, so the popup still says what the page is doing.
function readSettings() {
  chrome.storage.local.get(DarkboardSettings.keysFor(school), (result) => {
    stored = (!chrome.runtime.lastError && result) || {};
    const change = DarkboardSettings.modeOf(stored) === 'system'
      && DarkboardSettings.withSystem(stored, computerIsDark());
    if (change) save(change);
    else render();
  });
}

readSettings();

// A page, the shortcut and the worker all write settings while the popup is
// open. The paused sites are one list, saved whole, so pausing a school from an
// old copy would undo what they wrote.
chrome.storage.onChanged.addListener((changes, area) => {
  const latest = area === 'local' && DarkboardSettings.withChanges(stored, changes, school);
  if (!latest) return;
  stored = latest;
  render();
});

// ─── The keyboard shortcut ────────────────────────────────────────────────
// Chrome leaves a shortcut unset, without an error, when another extension
// already has it, so what is shown is what Chrome says and not what the
// manifest suggests. Only its own page can change one, and a link cannot open
// that.
const shortcutAction = document.getElementById('shortcutAction');

chrome.commands.getAll().then((commands) => {
  const keys = commands.find((command) => command.name === 'toggle-dark-mode')?.shortcut;
  shortcutAction.textContent = keys || 'SET SHORTCUT';
  if (keys) shortcutAction.setAttribute('aria-label', `Keyboard shortcut for dark mode: ${keys}. Change it`);
  shortcutAction.title = 'Keyboard shortcut for dark mode';
  shortcutAction.hidden = false;
}).catch(() => {});

shortcutAction.addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// ─── Is the tab you are looking at one this extension themes? ─────────────
// Opened anywhere else the popup used to show a live-looking switch and
// nothing visible would happen, which reads as a broken extension rather
// than one that is scoped.
//
// The switch stays enabled regardless. The preference is global and every
// Blackboard tab follows it, so flipping it from an unrelated tab is a real
// action with a real effect — it just is not one you can see from here. What
// was missing is the sentence saying so.
//
// Four answers:
//   static     — the manifest covers it (Iona).
//   granted    — another school the user enabled; shown as beta. `origins` is
//                what has to go to undo that: a blackboard.com school may be
//                on through its own grant, through the one for all of them, or
//                both, and removing only one would leave it on.
//   candidate  — looks like Blackboard and is not covered; offer to enable.
//   other      — anything else; the scope note.
//
// The static patterns are read back out of the manifest rather than spelled
// again, and chrome.tabs.query matches them, so there is no pattern parsing
// here. Granted schools are asked of chrome.permissions, which is what the
// service worker builds its registration from, so the two cannot disagree.
const sitePanel  = document.getElementById('sitePanel');
const siteTitle  = document.getElementById('siteTitle');
const siteDetail = document.getElementById('siteDetail');
const siteAction = document.getElementById('siteAction');
const siteReport = document.getElementById('siteReport');
const scopeInfo  = document.getElementById('scopeInfo');
const dueCard    = document.getElementById('dueCard');

// Ultra serves every page under /ultra (checked on Iona's course outline).
// /webapps/ is Learn's older path space: Original course view and the classic
// login page. A false positive costs one button the user ignores; Chrome's
// own prompt still names the site before anything is granted.
const BLACKBOARD_PATH = /^\/(ultra|webapps)(\/|$)/;

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) return null;
  try {
    return { id: tab.id, loading: tab.status !== 'complete', url: new URL(tab.url) };
  } catch (e) {
    return null;
  }
}

async function coveredByManifest() {
  const scripts = chrome.runtime.getManifest().content_scripts;
  const patterns = scripts && scripts[0] && scripts[0].matches;
  if (!patterns || !patterns.length) return false;
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true, url: patterns });
  return tabs.length > 0;
}

async function resolveSite() {
  const tab = await activeTab();
  if (!tab) return { kind: 'other' };
  const { url } = tab;
  if (await coveredByManifest()) return { kind: 'static', url, tab };
  if (url.protocol !== 'https:' || isCompanyHost(url.hostname)) return { kind: 'other' };
  const own = patternFor(url.hostname);
  if (isHostedSchool(url.hostname) && await chrome.permissions.contains({ origins: [HOSTED_PATTERN] })) {
    return { kind: 'granted', url, tab, hosted: true, origins: [HOSTED_PATTERN, own] };
  }
  if (await chrome.permissions.contains({ origins: [own] })) return { kind: 'granted', url, tab, origins: [own] };
  if (BLACKBOARD_PATH.test(url.pathname)) return { kind: 'candidate', url };
  return { kind: 'other' };
}

function setPills(labels) {
  scopeInfo.replaceChildren(...labels.map((label) => {
    const pill = document.createElement('div');
    pill.className = 'scope-pill';
    pill.textContent = label;
    return pill;
  }));
  scopeInfo.hidden = labels.length === 0;
}

// `first` puts the panel above what is due, for the messages without which
// nothing else in the popup works on this tab: Chrome cuts a popup off at
// 600px, and with a full list the panel's usual place is below that.
function showPanel({ title, detail, action = null, report = false, first = false }) {
  if (first) dueCard.before(sitePanel);
  sitePanel.hidden = false;
  siteTitle.textContent = title;
  siteDetail.textContent = detail;
  siteAction.hidden = !action;
  siteAction.disabled = false;
  if (action) {
    siteAction.textContent = action.label;
    siteAction.className = 'site-action' + (action.secondary ? ' secondary' : '');
    siteAction.onclick = action.run;
  }
  siteReport.hidden = !report;
}

function renderSite(site, notice) {
  scopeNote.hidden = site.kind !== 'other';
  sitePanel.hidden = true;
  setPills([]);

  if (site.kind === 'static') {
    setPills([site.url.hostname, 'Embedded frames']);
    return;
  }

  if (site.kind === 'granted') {
    setPills([site.url.hostname, 'Beta']);
    showPanel({
      title: 'Your school is in beta',
      detail: notice || 'DarkBoard is built and tested on Iona’s Blackboard. If a page here is hard to read, report it.',
      action: {
        label: site.hosted ? 'TURN OFF FOR BLACKBOARD.COM' : 'REMOVE THIS SCHOOL',
        secondary: true,
        run: () => removeSite(site),
      },
      report: true,
    });
    return;
  }

  if (site.kind === 'candidate') {
    showPanel({
      title: `${site.url.hostname} looks like Blackboard`,
      detail: notice || 'Turn DarkBoard on for this school (beta). Chrome will ask to allow this one site.',
      action: { label: 'ENABLE ON THIS SCHOOL', run: () => enableSite(site) },
      first: true,
    });
  }
}

// A page keeps the scripts it loaded with. After an update those can no longer
// hear this extension, so the switch above would move and the page would not.
// A tab that is still loading is silent only because it is early.
async function isOutOfReach(site) {
  if (!site.tab || site.tab.loading) return false;
  try {
    await chrome.tabs.sendMessage(site.tab.id, { type: 'DARKBOARD_PING' }, { frameId: 0 });
    return false;
  } catch (e) {
    return true;
  }
}

function offerReload(site) {
  showPanel({
    title: 'Reload this tab to use DarkBoard',
    detail: 'It was open before DarkBoard was installed or updated. Save anything unfinished first.',
    action: {
      label: 'RELOAD THIS TAB',
      run: () => {
        chrome.tabs.reload(site.tab.id);
        renderSite(site);
      },
    },
    first: true,
  });
}

// permissions.request has to run inside the click, which is why this is not
// routed through the service worker. Chrome may close the popup while its
// prompt is open, and the rest of this function never runs; that is fine,
// because the worker hears the grant through permissions.onAdded and does the
// registering and injecting itself.
async function enableSite(site) {
  siteAction.disabled = true;
  const origins = [patternFor(site.url.hostname)];
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins });
  } catch (e) {
    granted = false;
  }

  if (granted) {
    school = site.url.hostname;
    readSettings();
    renderSite({ kind: 'granted', url: site.url, origins }, 'Turned on in this tab. Something hard to read? Report it.');
  } else {
    renderSite(site, 'Chrome didn’t allow access, so nothing changed.');
  }
}

async function removeSite(site) {
  siteAction.disabled = true;
  let removed = false;
  try {
    removed = await chrome.permissions.remove({ origins: site.origins });
  } catch (e) {
    removed = false;
  }

  if (!removed) {
    renderSite(site, 'Chrome couldn’t remove access. Try again from chrome://extensions.');
    return;
  }

  school = null;
  render();

  setPills([]);
  showPanel({
    title: site.hosted ? 'Turned off for blackboard.com' : `Removed ${site.url.hostname}`,
    detail: 'Reload this tab to switch DarkBoard off here.',
  });
}

// No answer must not look like a warning: the note and panel stay hidden as
// they are in the markup.
resolveSite().then(async (site) => {
  const themed = site.kind === 'static' || site.kind === 'granted';
  site.school = themed && !isFilesHost(site.url.hostname) ? site.url.hostname : null;
  school = site.school;
  readSettings();
  renderSite(site);
  showDue(site).catch(() => {});
  if (await isOutOfReach(site)) offerReload(site);
}).catch(() => {});

// Course-card grades are opt-in: on only when the stored value is exactly
// true. course-cards.js follows chrome.storage.onChanged in every Blackboard
// tab, so writing the value is the whole job; there is no message to relay.
const GRADES_KEY = 'showCardGrades';
const gradesToggle = document.getElementById('gradesToggle');

chrome.storage.local.get(GRADES_KEY, (result) => {
  gradesToggle.checked = !chrome.runtime.lastError && !!result && result[GRADES_KEY] === true;
});

gradesToggle.addEventListener('change', () => {
  chrome.storage.local.set({ [GRADES_KEY]: gradesToggle.checked });
});
