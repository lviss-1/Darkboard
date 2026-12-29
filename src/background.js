/**
 * background.js — Service Worker
 *
 * Responsibilities:
 *   1. Show how much is due on the toolbar button.
 *   2. Switch dark mode when the keyboard shortcut is pressed.
 *   3. Keep one runtime content-script registration in step with the schools
 *      the user has enabled from the popup or the welcome page.
 */

import './settings.js';
import { forgetDue, lastSchool, readDue, saveDue, touchesDue } from './due-store.js';
import { COMPANY_HOSTS, HOSTED_PATTERN, covers, isCompanyHost, isFilesHost, patternFor, sitePatternsFrom } from './sites.js';

// ─── The count on the toolbar button ──────────────────────────────────────
// How much is due at the school the student was last at. It used to say ON,
// which a dark page already says.
//
// Repainted from storage rather than memory, because MV3 workers are
// terminated after ~30s of inactivity. Calling this at the top level makes
// the badge right however the worker was woken.
const OVERDUE_COLOUR = '#b91c1c';
const DUE_COLOUR = '#6f2c3e';

async function paintBadge() {
  const host = await lastSchool();
  const { total = 0, overdue = 0 } = (host && await readDue(host)) || {};
  const late = overdue ? `, ${overdue} overdue` : '';

  chrome.action.setBadgeText({ text: total > 99 ? '99+' : total ? String(total) : '' });
  chrome.action.setBadgeBackgroundColor({ color: overdue ? OVERDUE_COLOUR : DUE_COLOUR });
  chrome.action.setTitle({
    title: total ? `DarkBoard: ${total} due${late}` : chrome.runtime.getManifest().action.default_title,
  });
}

const repaintBadge = () => paintBadge()
  .catch((error) => console.error('DarkBoard: could not show the due count', error));

// From course-cards.js in the page itself. Only a top frame has cards, and the
// school is whichever site the message came from, not what the message says.
// Answered once done, so the page can wait for one before sending the next.
const DUE_MESSAGES = {
  DARKBOARD_DUE: (host, message) => saveDue(host, message),
  DARKBOARD_DUE_OWNER: async (host) => (await readDue(host))?.owner ?? null,
  DARKBOARD_DUE_FORGET: (host) => forgetDue(host),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = DUE_MESSAGES[message.type];
  if (!handle || sender.frameId !== 0 || !sender.origin) return;
  handle(new URL(sender.origin).hostname, message)
    .then((answer) => sendResponse(answer ?? null))
    .catch((error) => {
      console.error('DarkBoard: could not keep the due count', error);
      sendResponse(null);
    });
  return true;
});

// ─── Schools enabled at runtime ───────────────────────────────────────────
// Iona is in the manifest. Every other school is an optional host permission
// the user granted, and the granted permissions are the only record of which
// schools those are: there is no list in storage to drift out of step with
// them. Chrome can change them without the popup (the site-access controls on
// chrome://extensions add and remove origins too), so the registration is
// rebuilt from them whenever they change and whenever this worker starts.
//
// The registration reuses the manifest's own content_scripts entry, so a
// school added here gets exactly what Iona gets: the same files, at
// document_start, in every frame.
const SITE_SCRIPT_ID = 'darkboard-sites';

const manifestScript = () => chrome.runtime.getManifest().content_scripts[0];

function staticMatches() {
  return chrome.runtime.getManifest().content_scripts.flatMap((script) => script.matches);
}

async function grantedSitePatterns() {
  const { origins = [] } = await chrome.permissions.getAll();
  return sitePatternsFrom(origins, staticMatches());
}

async function writeSiteRegistration() {
  const matches = await grantedSitePatterns();
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SITE_SCRIPT_ID] });

  if (matches.length === 0) {
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SITE_SCRIPT_ID] });
    return;
  }

  const base = manifestScript();
  const script = {
    id: SITE_SCRIPT_ID,
    matches,
    // Always given, because an update keeps the old value of anything left
    // out, and an exclusion must not outlive the wildcard it was for.
    excludeMatches: matches.includes(HOSTED_PATTERN) ? COMPANY_HOSTS.map(patternFor) : [],
    js: base.js,
    css: base.css,
    runAt: base.run_at,
    allFrames: base.all_frames,
    persistAcrossSessions: true,
  };

  if (existing.length) {
    await chrome.scripting.updateContentScripts([script]);
  } else {
    await chrome.scripting.registerContentScripts([script]);
  }
}

// Worker start, a grant and a revoke can all land together, and two
// overlapping registers of the same id fail with a duplicate-id error. Each
// sync waits for the previous one.
let siteSync = Promise.resolve();

function syncSiteScripts() {
  siteSync = siteSync
    .then(writeSiteRegistration)
    .catch((error) => console.error('DarkBoard: could not update site registration', error));
  return siteSync;
}

// A registration only applies from the next navigation, and the manifest's own
// scripts only to pages loaded after the install, so a tab that was already
// open would stay light until the user reloaded.
// Injecting into the open tabs instead of reloading them means an unsaved
// discussion post or half-written submission in another tab of that school
// survives being enabled.
//
// A tab that answers already has DarkBoard in it, because its school was
// enabled by hand before every blackboard.com school was, or was removed and
// enabled again without a reload in between. A second copy would throw. After
// an update silence means something else: see onInstalled.
async function hasDarkBoard(tab) {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'DARKBOARD_PING' }, { frameId: 0 });
    return true;
  } catch (error) {
    return false;
  }
}

async function injectIntoOpenTabs(patterns) {
  if (patterns.length === 0) return;
  const base = manifestScript();
  const tabs = await chrome.tabs.query({ url: patterns });

  for (const tab of tabs) {
    if (isCompanyHost(new URL(tab.url).hostname) || await hasDarkBoard(tab)) continue;
    const target = { tabId: tab.id, allFrames: base.all_frames };
    try {
      await chrome.scripting.insertCSS({ target, files: base.css });
      await chrome.scripting.executeScript({ target, files: base.js });
    } catch (error) {
      // A tab that is mid-navigation or showing an error page refuses
      // injection. The registration covers its next load.
      console.warn('DarkBoard: could not inject into tab', tab.id, error);
    }
  }
}

// ─── The keyboard shortcut ────────────────────────────────────────────────
// Null when the tab in front is not one DarkBoard themes. Its address is
// only readable where access is held, which is every page this is about.
async function schoolIn(tab) {
  if (!tab?.url) return null;
  const { hostname } = new URL(tab.url);
  if (isCompanyHost(hostname) || isFilesHost(hostname)) return null;
  const themed = [...staticMatches(), ...await grantedSitePatterns()];
  return themed.some((pattern) => covers(pattern, hostname)) ? hostname : null;
}

async function pressShortcut(tab) {
  const stored = await chrome.storage.local.get(DarkboardSettings.KEYS);
  await chrome.storage.local.set(DarkboardSettings.afterShortcut(stored, await schoolIn(tab)));
}

// Each press waits for the one before it, or two quick ones would both read
// the same settings and count as one.
let lastPress = Promise.resolve();

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'toggle-dark-mode') return;
  lastPress = lastPress
    .then(() => pressShortcut(tab))
    .catch((error) => console.error('DarkBoard: could not switch dark mode', error));
});

repaintBadge();
syncSiteScripts();

chrome.runtime.onStartup.addListener(repaintBadge);

chrome.storage.onChanged.addListener((changes) => {
  if (touchesDue(changes)) repaintBadge();
});

chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  await syncSiteScripts();
  await injectIntoOpenTabs(sitePatternsFrom(origins, staticMatches()));
});

// Pages already themed stay themed until they reload; the popup says so. A
// pause goes with the access it was for, however that was taken away, or the
// school would come back light if it is ever enabled again.
chrome.permissions.onRemoved.addListener(async () => {
  syncSiteScripts();
  const themed = [...staticMatches(), ...await grantedSitePatterns()];
  const stored = await chrome.storage.local.get(DarkboardSettings.KEYS);
  const change = DarkboardSettings.withPausesWhere(stored, (site) => themed.some((pattern) => covers(pattern, site)));
  if (change) await chrome.storage.local.set(change);
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.storage.local.get('darkModeEnabled', (result) => {
    if (result.darkModeEnabled === undefined) {
      chrome.storage.local.set({ darkModeEnabled: true });
    }
  });

  // Only a first install. After an update, open tabs still run the previous
  // version's scripts, cut off from this worker but not from the page, and a
  // second copy would fight the first over it. The popup offers those tabs a
  // reload instead, because only the student knows what is unsaved in them.
  if (reason === 'install') {
    injectIntoOpenTabs(staticMatches())
      .catch((error) => console.error('DarkBoard: could not theme the open tabs', error));

    // Outside Iona nothing happens until a school is switched on, and without
    // this page nothing says so.
    chrome.tabs.create({ url: 'welcome.html' });
  }
});
