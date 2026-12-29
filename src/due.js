/**
 * due.js — what Blackboard's to-do answer means.
 *
 * Shared by the course cards and the popup, so the two cannot disagree about
 * what is due. Pure: no DOM, no chrome.*, no requests, which is what lets
 * test/due.test.js run it in Node.
 *
 * A classic script like accent.js, not a module like sites.js, because content
 * scripts cannot import. The popup loads it ahead of its own module and reads
 * the same top-level name.
 */

const DarkboardDue = (() => {
  const WINDOW_DAYS = 14;
  const WINDOW_MS = WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const RANK = { overdue: 0, today: 1, upcoming: 2 };

  // The endpoint rejects a `since` in the past with a 400; it works out which
  // items are overdue itself.
  function requestPath(now = Date.now()) {
    const since = encodeURIComponent(new Date(now).toISOString());
    const until = encodeURIComponent(new Date(now + WINDOW_MS).toISOString());
    return `/learn/api/v1/calendars/todo/studentItems?since=${since}&until=${until}`;
  }

  function readItem(raw, state) {
    const column = raw && raw.column;
    const due = raw && Date.parse(raw.dueDate);
    if (!column || !column.courseId || !Number.isFinite(due)) return null;
    const title = raw.title || column.effectiveColumnName || column.columnName;
    if (!title) return null;
    const contentId = typeof column.contentId === 'string' ? column.contentId : null;
    return { title, due, state, courseId: column.courseId, contentId };
  }

  // Null means Blackboard did not answer, which must not read as nothing due.
  function parse(body) {
    if (!body || typeof body !== 'object') return null;
    const read = (list, state) => (Array.isArray(list) ? list : []).map((raw) => readItem(raw, state)).filter(Boolean);
    return [
      ...read(body.overdueItems, 'overdue'),
      ...read(body.dueTodayItems, 'today'),
      ...read(body.futureDueItems, 'upcoming'),
    ].sort((a, b) => RANK[a.state] - RANK[b.state] || a.due - b.due);
  }

  const count = (items) => ({
    total: items.length,
    overdue: items.filter((item) => item.state === 'overdue').length,
  });

  function whenLabel(item, formatDate) {
    if (item.state === 'overdue') return 'Overdue';
    if (item.state === 'today') return 'Today';
    return formatDate(item.due);
  }

  // Accepted only on the school's own origin and under /ultra/, so whatever a
  // response holds cannot become a javascript: URL or a link off the site.
  // Resolved against the origin given rather than the page, because Ultra sets
  // <base href> to its CDN and a relative link there opens an S3 error.
  function safeLink(href, origin) {
    if (typeof href !== 'string' || !href) return null;
    let url;
    try {
      url = new URL(href, origin);
    } catch (e) {
      return null;
    }
    return url.origin === origin && url.pathname.startsWith('/ultra/') ? url.href : null;
  }

  // Whose session it is. Everything DarkBoard remembers belongs to somebody,
  // and this is what it is checked against.
  const IDENTITY_PATH = '/learn/api/public/v1/users/me';
  const studentIn = (body) => (body && typeof body.id === 'string' && body.id ? body.id : null);

  const outlineLink = (courseId, origin) => new URL(`/ultra/courses/${courseId}/outline`, origin).href;

  return { WINDOW_DAYS, IDENTITY_PATH, requestPath, parse, studentIn, count, whenLabel, safeLink, outlineLink };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = DarkboardDue;
