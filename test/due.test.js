// What Blackboard's to-do answer means, shared by the course cards and the
// popup. Pure, so it runs in Node:  node test/due.test.js
const due = require('../src/due.js');

const failures = [];
const check = (what, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures.push(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
};

const now = Date.parse('2027-01-20T15:00:00Z');
const DAY = 864e5;
const item = (title, offset, extra = {}) => ({
  title, dueDate: new Date(now + offset).toISOString(), column: { courseId: '_1_1', contentId: '_9_1', ...extra },
});

// The endpoint answers 400 to a `since` in the past.
const url = new URL(due.requestPath(now), 'https://x.test');
check('path', url.pathname, '/learn/api/v1/calendars/todo/studentItems');
check('since', url.searchParams.get('since'), '2027-01-20T15:00:00.000Z');
check('until', url.searchParams.get('until'), '2027-02-03T15:00:00.000Z');

const parsed = due.parse({
  futureDueItems: [item('Later', 5 * DAY), item('Sooner', 2 * DAY)],
  dueTodayItems: [item('Tonight', 3600e3)],
  overdueItems: [item('Late', -1 * DAY), item('Latest', -9 * DAY)],
});
check('order', parsed.map((i) => i.title), ['Latest', 'Late', 'Tonight', 'Sooner', 'Later']);
check('states', parsed.map((i) => i.state), ['overdue', 'overdue', 'today', 'upcoming', 'upcoming']);
check('fields', parsed[2], { title: 'Tonight', due: now + 3600e3, state: 'today', courseId: '_1_1', contentId: '_9_1' });
check('counts', due.count(parsed), { total: 5, overdue: 2 });
check('counts of nothing', due.count([]), { total: 0, overdue: 0 });

check('an empty answer is nothing due', due.parse({}), []);
check('no answer is not', [due.parse(null), due.parse('x'), due.parse(undefined)], [null, null, null]);
check('odd rows are dropped', due.parse({
  overdueItems: 'x',
  dueTodayItems: [null, {}, { title: 'No date', column: { courseId: '_1_1' } }, { title: 'No course', dueDate: new Date(now).toISOString() }],
  futureDueItems: [item('', DAY), { ...item('', DAY), column: { courseId: '_1_1', effectiveColumnName: 'Named by its column' } }],
}).map((i) => [i.title, i.contentId]), [['Named by its column', null]]);

const format = (ms) => new Date(ms).toISOString().slice(5, 10);
check('labels', parsed.map((i) => due.whenLabel(i, format)), ['Overdue', 'Overdue', 'Today', '01-22', '01-25']);

check('who is signed in', due.studentIn({ id: '_900_1', userName: 'x' }), '_900_1');
check('nobody', [null, {}, { id: 7 }, { id: '' }, 'x'].map(due.studentIn), [null, null, null, null, null]);

const origin = 'https://learn.x.edu';
const link = (href) => due.safeLink(href, origin);
check('a deep link', link('/ultra/redirect?contentId=_9_1'), 'https://learn.x.edu/ultra/redirect?contentId=_9_1');
check('the same, absolute', link('https://learn.x.edu/ultra/redirect?a=1'), 'https://learn.x.edu/ultra/redirect?a=1');
for (const bad of ['https://evil.test/ultra/x', '//evil.test/ultra/x', 'javascript:alert(1)', '/webapps/login', '/ultra/../webapps/x', 'http://learn.x.edu/ultra/x', '', null, undefined, 7]) {
  check(`refused: ${bad}`, link(bad), null);
}
check('outline', due.outlineLink('_1_1', origin), 'https://learn.x.edu/ultra/courses/_1_1/outline');

console.log(failures.length ? failures.join('\n') + `\nFAIL — ${failures.length}` : 'PASS — no failures');
process.exitCode = failures.length ? 1 : 0;
