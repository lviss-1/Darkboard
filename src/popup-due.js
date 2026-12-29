/**
 * popup-due.js — what is due, in the popup.
 *
 * Asks the student's own Blackboard each time the popup opens, with the session
 * they are signed in with. Nothing about the list is stored, so a shared
 * computer cannot show the last student's work to the next one.
 *
 * Blackboard answers 403 to a request that names another site as its origin.
 * Chrome names none on a GET from an extension page to a site it has access
 * to, and sends the session cookies with it, so this has to stay a plain GET
 * and is only tried where that access is held.
 */

import { covers, patternFor } from './sites.js';
import { forgetDue, lastSchool, readDue, saveDue } from './due-store.js';

const SHOWN = 4;
const TIMEOUT_MS = 8000;
// Blackboard's file host, which the manifest covers and which is no school.
const FILES_PATTERN = 'https://*.blackboardcdn.com/*';

const card = document.getElementById('dueCard');
const school = document.getElementById('dueSchool');
const note = document.getElementById('dueNote');
const list = document.getElementById('dueList');
const more = document.getElementById('dueMore');

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

// The school in front of the student, or the last one they were at.
async function schoolFor(site) {
  const themed = site.kind === 'static' || site.kind === 'granted';
  if (themed && !covers(FILES_PATTERN, site.url.hostname)) return site.url.hostname;

  const host = await lastSchool();
  if (!host) return null;
  return await chrome.permissions.contains({ origins: [patternFor(host)] }) ? host : null;
}

async function ask(origin) {
  try {
    const response = await fetch(origin + DarkboardDue.requestPath(), {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401) return { signedOut: true };
    return { items: response.ok ? DarkboardDue.parse(await response.json()) : null };
  } catch (e) {
    return { items: null };
  }
}

function buildRow(item, origin, known) {
  const row = document.createElement('li');
  row.dataset.state = item.state;

  const link = document.createElement('a');
  link.textContent = item.title;
  link.title = item.title;
  link.href = DarkboardDue.safeLink(known.links[item.contentId], origin) || DarkboardDue.outlineLink(item.courseId, origin);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';

  const time = document.createElement('time');
  time.dateTime = new Date(item.due).toISOString();
  time.textContent = DarkboardDue.whenLabel(item, dateFormat.format);
  row.append(link, time);

  const name = known.names[item.courseId];
  if (name) {
    const course = document.createElement('span');
    course.className = 'due-course';
    course.textContent = name;
    row.append(course);
  }
  return row;
}

function show(text, { rows = [], action = null } = {}) {
  note.textContent = text;
  list.replaceChildren(...rows);
  list.hidden = rows.length === 0;
  more.hidden = !action;
  if (action) {
    more.textContent = action.label;
    more.href = action.href;
  }
}

export async function showDue(site) {
  const host = await schoolFor(site);
  if (!host) return;

  const origin = `https://${host}`;
  const courseList = `${origin}/ultra/course`;
  school.textContent = host;
  show('Checking Blackboard…');
  card.hidden = false;

  const { items, signedOut } = await ask(origin);

  if (signedOut) {
    await forgetDue(host);
    show('Sign in to Blackboard to see what’s due.', { action: { label: 'OPEN BLACKBOARD', href: courseList } });
    return;
  }
  if (!items) {
    show('Couldn’t get your due dates from Blackboard.', { action: { label: 'OPEN YOUR COURSE LIST', href: courseList } });
    return;
  }

  const known = { names: {}, links: {}, ...await readDue(host) };
  const { total, overdue } = DarkboardDue.count(items);
  await saveDue(host, { ...known, total, overdue });

  if (!total) {
    show(`Nothing due in the next ${DarkboardDue.WINDOW_DAYS / 7} weeks`);
    return;
  }
  const rest = total - SHOWN;
  show(overdue ? `${total} due, ${overdue} overdue` : `${total} due`, {
    rows: items.slice(0, SHOWN).map((item) => buildRow(item, origin, known)),
    action: rest > 0 ? { label: `${rest} MORE ON YOUR COURSE LIST`, href: courseList } : null,
  });
}
