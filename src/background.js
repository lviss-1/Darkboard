/**
 * background.js — Service Worker
 *
 * Responsibilities:
 *   1. Set the toolbar icon badge so users can see dark mode status at a glance.
 *   2. Keep one runtime content-script registration in step with the schools
 *      the user has enabled from the popup or the welcome page.
 */

import { COMPANY_HOSTS, HOSTED_PATTERN, isCompanyHost, patternFor, sitePatternsFrom } from './sites.js';

// ─── Shared helper: read storage and repaint badge ─────────────────────────
// Extracted so it can be called on install, browser startup, AND service worker
// restart — MV3 workers are terminated after ~30s of inactivity, which wipes
// any in-memory badge state. Calling this at the top level ensures the badge
// is correct every time the script is evaluated, regardless of what triggered
// the restart.
function restoreBadge() {
  chrome.storage.local.get('darkModeEnabled', (result) => {
    const enabled = result.darkModeEnabled !== false;
    chrome.action.setBadgeText({ text: enabled ? 'ON' : '' });
    chrome.action.setBadgeBackgroundColor({ color: enabled ? '#6f2c3e' : '#666' });
  });
}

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

restoreBadge();
syncSiteScripts();

chrome.runtime.onStartup.addListener(restoreBadge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'darkModeEnabled' in changes) restoreBadge();
});

chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  await syncSiteScripts();
  await injectIntoOpenTabs(sitePatternsFrom(origins, staticMatches()));
});

// Pages already themed stay themed until they reload; the popup says so.
chrome.permissions.onRemoved.addListener(() => {
  syncSiteScripts();
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.storage.local.get('darkModeEnabled', (result) => {
    if (result.darkModeEnabled === undefined) {
      chrome.storage.local.set({ darkModeEnabled: true });
    }
  });
  restoreBadge();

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
