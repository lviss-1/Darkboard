// Which sites DarkBoard may theme, from the origins Chrome says are granted.
// Pure, so it runs in Node:  node test/sites.test.mjs
import * as sites from '../src/sites.js';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
const statics = manifest.content_scripts.flatMap((script) => script.matches);
const failures = [];
const check = (what, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures.push(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
};

const { HOSTED_PATTERN, COMPANY_HOSTS, patternFor, covers, isHostedSchool, isCompanyHost, sitePatternsFrom } = sites;

check('exact host', covers('https://learn.x.edu/*', 'learn.x.edu'), true);
check('exact host, other host', covers('https://learn.x.edu/*', 'evil-learn.x.edu'), false);
check('wildcard, subdomain', covers(HOSTED_PATTERN, 'school.blackboard.com'), true);
check('wildcard, deeper subdomain', covers(HOSTED_PATTERN, 'a.b.blackboard.com'), true);
check('wildcard, lookalike', covers(HOSTED_PATTERN, 'notblackboard.com'), false);
check('wildcard, suffix attack', covers(HOSTED_PATTERN, 'blackboard.com.evil.test'), false);
check('not a host pattern', covers('<all_urls>', 'learn.x.edu'), false);

check('a school on blackboard.com', isHostedSchool('school.blackboard.com'), true);
check('a school on its own domain', isHostedSchool('learn.x.edu'), false);
for (const host of COMPANY_HOSTS) {
  check(`${host} is the company's`, [isCompanyHost(host), isHostedSchool(host)], [true, false]);
}
check('the bare domain', isHostedSchool('blackboard.com'), false);

const granted = (...origins) => sitePatternsFrom([...statics, ...origins], statics);
check('nothing granted beyond the manifest', granted(), []);
check('one school', granted('https://learn.x.edu/*'), ['https://learn.x.edu/*']);
check('every blackboard.com school', granted(HOSTED_PATTERN), [HOSTED_PATTERN]);
check('both', granted('https://learn.x.edu/*', HOSTED_PATTERN), ['https://learn.x.edu/*', HOSTED_PATTERN]);
// Only chrome://extensions can grant one of these by name. The popup calls them
// "not Blackboard" either way, so themed here is themed with no way back.
for (const host of COMPANY_HOSTS) {
  check(`${host}, granted by name`, granted(patternFor(host)), []);
  check(`${host}, by name beside the wildcard`, granted(patternFor(host), HOSTED_PATTERN), [HOSTED_PATTERN]);
}
check('a real school beside one of them', granted('https://docs.blackboard.com/*', 'https://school.blackboard.com/*'), ['https://school.blackboard.com/*']);
// Already injected by the manifest, under a different spelling.
check('a host the manifest covers', granted('https://x.blackboardcdn.com/*'), []);
// chrome://extensions lets a user grant everything an optional permission
// could ask for. That is access, not a request to theme the whole web.
check('all sites, from chrome://extensions', granted('https://*/*'), []);
check('some other wildcard', granted('https://*.x.edu/*'), []);
check('not https', granted('http://learn.x.edu/*'), []);

check('pattern for a host', patternFor('learn.x.edu'), 'https://learn.x.edu/*');
check('the manifest can ask for it', manifest.optional_host_permissions, ['https://*/*']);

console.log(failures.length ? failures.join('\n') + `\nFAIL — ${failures.length}` : 'PASS — no failures');
process.exitCode = failures.length ? 1 : 0;
