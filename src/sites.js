/**
 * sites.js — which sites DarkBoard may theme.
 *
 * Shared by the worker, which registers and injects, and the popup and welcome
 * page, which ask for access and describe it, so they cannot disagree. Pure,
 * so test/sites.test.mjs can run it in Node.
 *
 * Granted permissions are the only record of which schools are enabled. An
 * origin is either one school's own host, enabled from the popup, or
 * HOSTED_PATTERN, enabled for every blackboard.com school from the welcome
 * page.
 */

export const HOSTED_PATTERN = 'https://*.blackboard.com/*';

// The hosts under blackboard.com that answered on 2026-12-29 and are the
// company's own sites rather than anyone's Blackboard. HOSTED_PATTERN covers
// them, and nobody who enables their school means its documentation.
export const COMPANY_HOSTS = [
  'blackboard.com',
  'www.blackboard.com',
  'community.blackboard.com',
  'developer.blackboard.com',
  'docs.blackboard.com',
  'help.blackboard.com',
  'status.blackboard.com',
  'support.blackboard.com',
];

const HOST_PATTERN = /^https:\/\/([^/*:]+)\/\*$/;

export const patternFor = (hostname) => `https://${hostname}/*`;

export const isCompanyHost = (hostname) => COMPANY_HOSTS.includes(hostname);

export const isHostedSchool = (hostname) => covers(HOSTED_PATTERN, hostname) && !isCompanyHost(hostname);

// Blackboard's file host. The manifest covers it for the frames schools embed,
// and it is nobody's school.
export const isFilesHost = (hostname) => covers('https://*.blackboardcdn.com/*', hostname);

export function covers(pattern, hostname) {
  const host = /^https:\/\/([^/]+)\//.exec(pattern)?.[1];
  if (!host) return false;
  if (!host.startsWith('*.')) return hostname === host;
  const domain = host.slice(2);
  return hostname === domain || hostname.endsWith('.' + domain);
}

/**
 * The granted origins to theme beyond the manifest's own.
 *
 * content.js throws if it is evaluated twice in one frame, so an origin the
 * manifest already injects must never be registered again. Matched on hosts
 * rather than by string equality because a wildcard static pattern covers
 * hosts that are spelled differently: https://x.blackboardcdn.com/* is not the
 * string https://*.blackboardcdn.com/* but is the same frames.
 *
 * HOSTED_PATTERN is the one wildcard accepted. chrome://extensions lets a user
 * grant others, up to every site there is, and that is access, not a request
 * to theme them. It can also grant a company host by name, and the popup, which
 * does not take those for a school, would offer no way to turn it off again.
 */
export function sitePatternsFrom(origins, staticPatterns) {
  return origins.filter((origin) => {
    if (origin === HOSTED_PATTERN) return true;
    const host = HOST_PATTERN.exec(origin)?.[1];
    return Boolean(host) && !isCompanyHost(host)
      && !staticPatterns.some((pattern) => covers(pattern, host));
  });
}
