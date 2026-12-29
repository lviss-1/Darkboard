/**
 * due-store.js — the little DarkBoard remembers about what is due.
 *
 * Counts for the toolbar button, and the course names and deep links the popup
 * cannot read from the to-do list. Never a title or a date: the popup asks
 * Blackboard for those each time, as whoever is signed in then. Each record
 * says whose it is, and course-cards.js has it forgotten when a page is loaded
 * by anybody else.
 *
 * Kept in session storage, which Chrome holds in memory and drops when the
 * browser closes, because a school computer is shared. Only the name of the
 * school is on disk.
 */

const SCHOOL_KEY = 'lastSchool';
const PREFIX = 'due:';

export async function lastSchool() {
  const stored = await chrome.storage.local.get(SCHOOL_KEY);
  return stored[SCHOOL_KEY] || null;
}

export async function readDue(host) {
  const key = PREFIX + host;
  return (await chrome.storage.session.get(key))[key] || null;
}

export async function saveDue(host, { owner, total, overdue, names, links }) {
  await chrome.storage.session.set({ [PREFIX + host]: { owner, total, overdue, names, links } });
  await chrome.storage.local.set({ [SCHOOL_KEY]: host });
}

export const forgetDue = (host) => chrome.storage.session.remove(PREFIX + host);

export const touchesDue = (changes) => Object.keys(changes).some((key) => key === SCHOOL_KEY || key.startsWith(PREFIX));
