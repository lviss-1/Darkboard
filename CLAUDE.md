# DarkBoard — working notes for Claude

A Manifest V3 Chrome extension that themes Blackboard Ultra dark at
`https://online.iona.edu/*` and `https://*.blackboardcdn.com/*` (static), plus
any other school the user enables from the popup or the welcome page (beta; see
**Other schools**). Chrome only.
No build step, no npm, no bundler: plain files, loaded unpacked from the repo
root. Published on the Chrome Web Store as id `ogkjalalkednannikfgjhcnmgcepkeip`;
the current version is whatever `manifest.json` says.

This file is meant to be enough to plan most changes without re-reading the
source. The deep "why" — measured ratios, regressions and their history —
lives in `test/README.md` and in the rationale comments above each block of
`src/`. Read those for the section you are about to touch.

## File map

| Path | Role |
|---|---|
| `manifest.json` | Injects `src/accent.js`, `src/due.js`, `src/settings.js`, `src/content.js`, `src/course-cards.js`, `src/school-colour.js`, plus `src/dark-mode.css` and `src/course-cards.css`, at `document_start` in **all frames** |
| `src/content.js` | Gate, preference mirror, observers, inline-style passes, grade colorizer (~1,040 lines) |
| `src/course-cards.js` | Collapsible Due section on the course-list cards, plus the overall-grade badge when the student opts in (see **Course cards**). Top frame only. Of `chrome.*` it uses the `showCardGrades` preference and three messages about the due count |
| `src/due.js` | What Blackboard's to-do answer means: request path, order, labels, safe links. Pure; a classic script like `accent.js`, shared by the cards and the popup. Also `require`d by Node |
| `src/school-colour.js` | Reads a school's accent off its logo and stores it (see **Accent**). Top frame, `/ultra/` pages, never Iona |
| `src/settings.js` | Whether a page is dark, in which theme and colour, from what is stored; what to write to change it; the mirror's format. Pure; shared by content scripts, popup and worker. Also `require`d by Node |
| `src/due-store.js` | ES module: the counts, course names and links remembered per school, in `chrome.storage.session` |
| `src/popup-due.js` | The popup's DUE SOON list (see **What is due**) |
| `src/course-cards.css` | The cards' light-mode styles and the card-grid fix, ungated; dark colours live in section 37 |
| `src/dark-mode.css` | The theme: palette tokens, then sections 1–38 (~2,470 lines, ~360 `!important`) |
| `src/accent.js` | Pure OKLCH maths: the accent ramp from one colour, measured for one theme, and one colour from a logo's pixels. Also `require`d by Node |
| `src/background.js` | Service worker: keeps the `darkboard-sites` registration in step with granted schools, paints the due count on the toolbar button, handles the keyboard shortcut; on a first install seeds the default, themes the tabs already open and opens the welcome page |
| `src/sites.js` | ES module, pure: which granted origins to theme. Shared by the worker, the popup and the welcome page |
| `src/welcome.js`, `welcome.html` | The page a first install opens: one button for every `*.blackboard.com` school, directions for the rest |
| `src/popup.js`, `popup.html` | DARK MODE and COURSE GRADES toggles, when it is on, which theme, pause for the site in front, the shortcut Chrome really assigned, per-tab site panel (enable / beta + remove / reload a tab out of reach / scope note), rating link (Chrome listing, or Edge's when Edge installed it). Fonts in `src/fonts/` |
| `.github/ISSUE_TEMPLATE/school-report.md` | The popup's "Report a problem" target for beta schools, with the diagnostic snippet. Not shipped |
| `test/` | Browser fixtures, `accent.test.js`, `due.test.js`, `settings.test.js` and `sites.test.mjs` (Node), helpers `contrast.js` and `restyle.js`, and `README.md` (the reference) |
| `test/grades/fixture-gradebook.html` | Shaped from real-page evidence (with `fixture-cards`, the only two). **The `/grades` directory name is load-bearing** |
| `promo/*.html` | Store promo tiles rendered as pages, fonts base64-inlined, exported to JPEG/PNG in the browser |
| `icons/` | 16/48/128 PNGs |
| `googlef3331e5ec48014da.html` | Google Search Console verification token. **Never delete** |
| `.claude/launch.json` | The fixture server config (`python3 -m http.server 8899`) |

## Runtime architecture

**The gate.** Every rule in `dark-mode.css` is scoped under `html[data-bb-dark]`.
The attribute is the on/off switch; the palette lives on `:root` ungated.

**Zero flash.** The CSS is injected at `document_start`, but it only helps if
the gate is already up. `content.js` therefore:
1. reads the `localStorage` mirror `darkboard.enabled` **synchronously**
   (unreadable storage → on);
2. on the next lines sets the theme attribute and the accent (`showTheme()`)
   and the gate;
3. reads the settings from `chrome.storage.local` (the single source of
   truth) and `follow()`s them, which corrects all three and the mirror;
4. starts enhancements after `DOMContentLoaded` if enabled.

Only `content.js` can write the mirror — the popup runs on the extension origin
and cannot reach Blackboard's `localStorage`. The mirror is stale only when the
preference changed while no tab of that origin was open; that costs one frame.

**Settings.** `src/settings.js` is the only place that decides whether a page is
dark. `darkModeEnabled` is the main switch (`!== false`, so absent = on) and
`pausedSites` lists hosts left light while it is on.
- **Schedule** (`darkSchedule`): absent, `{ mode: 'hours', from, to }` in minutes
  after midnight, or `{ mode: 'system' }`. While there is one it decides, and
  the main switch does not. No `alarms` permission: each page sets a timer for
  `nextChange()` and looks again on `visibilitychange`, because timers do not
  run while a laptop sleeps.
- **Switched by hand against a schedule** (`darkOverride`), it holds until the
  schedule would next change something. A change of the computer's theme clears
  it (`withSystem`); left in place it would count again the next time round.
- **`systemDark` is stored because a frame cannot ask.** Chrome tells a frame
  what the frame element around it is set to, and section 14 sets that to dark.
  Only top pages and the popup call `matchMedia('(prefers-color-scheme…)')`.
- **Theme** (`theme`: `standard`, `black`, `soft`): see **Surface ladder**.
- A site is the host of the page in the address bar. Frames ask about that one
  (`topHostname()`), or a paused school would keep its embedded files dark.
- **The mirror holds the rule, not the answer**, as JSON: an answer written at
  noon is a white flash after dark. With no schedule, theme or school colour
  it is still the plain `on` / `off` earlier versions wrote, and those are
  still read. Only this site's own pause and colour go in it, because the
  page's origin can read it.
- **The shortcut** (`toggle-dark-mode`, suggested Alt+Shift+D) always changes
  the page in front (`afterShortcut`): on a paused site it resumes, because
  flipping the main switch there would show nothing. Presses are queued, or
  two quick ones would count as one.
- Chrome leaves a shortcut unset, without an error, when another extension has
  it, so the popup shows `chrome.commands.getAll()` and links to Chrome's own
  page. `chrome.commands` does not exist without `commands` in the manifest,
  and `popup.js` dies on it.
- The worker drops a school's pause when access to it goes, from the popup or
  from chrome://extensions, so enabling it again brings it back dark.

**Toggle flow.** `chrome.storage.local` is the only path. Write a setting
from anywhere; every frame of every themed tab hears
`chrome.storage.onChanged` and runs `follow()` (the mirror, the theme and
accent, then `applyPreference()`: the flag, the gate, the enhancements). There
is no toggle message. Until 1.5.0 the popup also announced each change through
a relay in the worker, so nothing but the popup could change the theme of an
open tab. Do not add a second path: it applies changes twice.
The open popup follows the same event (`withChanges`). The paused sites are one
list, saved whole, so from an old copy, pausing one school would resume another
paused meanwhile.

**Tabs out of reach.** An update cuts open tabs off from the extension: their
old scripts keep running but hear nothing. The popup sends the active tab
`DARKBOARD_PING` (frame 0; `content.js` answers) and, when a fully loaded
covered tab is silent, offers `RELOAD THIS TAB`. Nothing ever reloads a tab by
itself: only the student knows what is unsaved in it.

**Printing.** `beforeprint` runs `stopEnhancements()` then drops the gate, and
`afterprint` puts both back, in every frame. `_printing` tells the
attribute-strip guard to stand down in between; without it the guard restores
the gate before Chrome lays the page out. `applyPreference()` stands down too,
or eight o'clock would turn a page dark in the printer.

**Observers** (all in `content.js`):
- attribute-strip guard on `<html>` — re-adds the gate and the theme if Blackboard removes them;
- `streamObserver` (`childList`, `subtree`, `class`/`style` attributes) → `runStreamPass`;
- `gradeObserver` (`childList`, `subtree`, `characterData`) → `runGradePass`.
  The Navigation API's `currententrychange` also schedules a full pass when
  the path changes, because the path decides what counts as a grade and Ultra
  may change it after drawing the page.

Both work observers debounce through `requestAnimationFrame` and only process
the changed subtrees (`collectMutationRoots` → `resolveRoots`, which drops
nested roots and widens to `<body>` past `MAX_ROOTS = 50`). A
`prefers-reduced-transparency` media listener also triggers `runStreamPass`.

**Inline-style passes.** CSS cannot win some fights (ID-scoped or class rules
from Blackboard, values only knowable by measuring), so three passes write
inline `!important` styles and tag what they touched:

| Pass | Marker attribute | What it does |
|---|---|---|
| `enforceStreamDark` | `data-darkboard-bg` | Paints light/gradient stream rows the canvas colour; skips anything already on a theme surface (`theme()` reads the tokens from CSS) |
| `reconcileScrims` | `data-darkboard-scrim` = `clear` \| `dim` \| `dim-sharp` | Decides per full-viewport fixed/absolute element whether it is an active modal scrim (dim 0.65 + `blur(3px)`; 0.75 no blur under reduced transparency) or must paint nothing |
| `restoreEventDots` | `data-darkboard-dot` | Recolours calendar `.event-dot` from the `border-left-color` of a non-dot `.course-color-N` carrier; falls back to `--text-main` |

`runStreamPass` disconnects `streamObserver`, runs all three, reconnects.
`stopEnhancements` disconnects everything and runs the three `revert*`
functions, plus `revertGrades`.

**Grade colorizer.** A `TreeWalker` over text nodes (linear; not an element
walk). A string is a grade if it matches `FRACTION` or `PERCENTAGE` (optional
short label only when it ends in `:` or `-`), is not in a heading, and hits
none of `DATE_WORDS` / `COUNTER_WORDS` / `PROGRESS_WORDS`.
- **Where.** `inGradebookContext` (the URL path contains `/grades`, or an
  ancestor matches `GRADEBOOK_SELECTORS`) accepts any such value. Everywhere
  else it must name itself a grade (`GRADE_LABEL`: "Score:", "Grade
  posted:"), because a syllabus weight, a date and a score are the same text.
- **Never**, gradebook included: the choices of a question
  (`isAnswerChoice`: a radio or checkbox around, labelling or beside the
  text), or anything inside `CLAIMED` — editable content, `role="textbox"`,
  course cards. Before 1.4.2 test answers were coloured by value and typing
  `45/50` in an editor put our markup in the submission.
- **Split values.** Numeric fragments escalate up to 3 ancestors with ≤4
  children to catch `<span>7.5</span> / <span>10</span>`, stopping at
  `STRUCTURE` (rows, tables, lists, `body`) and at anything holding something
  `UNMOVABLE`: a pill, a card, or any field or iframe, because wrapping a box
  moves what is in it, which blurs a field and reloads an iframe.
- Status thresholds: ≥90 `good`, ≥80 `fair`, ≥70 `average`, else `poor`,
  stamped as `data-grade-status`.
- Inline hosts (`INLINE_HOSTS`) get `.darkboard-pill` directly
  (`data-darkboard-pill="host"`); block hosts get a wrapper
  `span.darkboard-pill` (`="wrap"`) and **no mark of their own**.
- A pill is judged again only when its text changes (`pillText`), not when
  the path does: a gradebook left mounted under another page keeps its pills.
- `SKIP_HOSTS` (script, style, textarea…) are never touched.

**Accent.** `DarkboardAccent.baseFor()` looks up `INSTITUTIONS` (only
`online.iona.edu` → `#6f2c3e`) under the frame's own host, then under the top
page's (`location.ancestorOrigins`), so a `blackboardcdn.com` frame wears the
accent of the school embedding it. Any other host gets the colour read off its
logo, and until there is one `DEFAULT_BASE` (`#4a5a8a`, a neutral indigo, so
other schools don't wear Iona maroon) → `derive(base, theme)` returns eleven
custom properties (`--accent-primary/hover/deep/edge`, `--text-on-accent`,
`--border-focus`, `--bg-hover`, `--text-link`, `--text-link-hover`,
`--accent-glow`, `--shadow-maroon`) or `null` if the colour cannot produce an
accessible ramp → written inline on `<html>`. A `null` ramp or a missing
`accent.js` leaves the CSS `:root` values (Iona maroon).
- `--bg-hover` and the two link colours keep Iona's OKLCH lightness and
  chroma at the school's hue. Before 1.4.1 they were fixed Iona tints, so
  UMBC got pink links and maroon hovers beside its indigo.
- The link solves for ≥4.5:1 on every surface, including the school's own
  hover, and falls back to the ring, so no school's ramp is ever rejected for
  its link.
- The ring is also measured against the school's hover in place of
  `#3f2b3e`.
- Iona's derived values sit within ΔE 0.03 of the shipped CSS ones, on the
  standard theme.
- `derive()` measures against `THEMES[name]`. All three themes accept and
  reject exactly the same colours, so a school never loses its colour to a
  change of theme.

**School colours.** `school-colour.js` looks for the logo on `/ultra/` pages of
any school not in `INSTITUTIONS`, reads it through a canvas
(`baseFromPixels()`: the commonest hue, white, black and grey ignored) and
stores `schoolColour:<host>` = `{ src, hex, off }`.
- **One key per school, not one map**, because each school's page writes its
  own: two opened together would each save the map without the other's.
  `keysFor(site)` is what to read; `KEYS` alone has no colour in it.
- **Found by measurement, not by name:** a same-origin `<img>` at the very top
  left, outside the page's content, and never a person's picture. The student's
  photo sits in the same rail. Sign-in pages are left out because their logo
  is another picture and the school would change colour at every sign-in.
- `hex: null` is a logo with no colour in it, stored so it is not read again.
- `off` is the student choosing indigo from the popup's beta panel.
- **Unverified: where the logo sits on the real page.** All that was ever
  recorded is that it is an `<img>` on the school's own origin and that Iona's
  gives `#681838` and `#f8a818`. If it is not found, the indigo stays.

`DarkboardAccent`
is a top-level `const`: shared across content scripts' lexical scope, **not**
a `window` property.

**Background worker.** `paintBadge()` runs at top level, on startup and when
what it shows changes (MV3 workers die after ~30 s idle). `onInstalled` seeds
`darkModeEnabled: true` only if unset and, only when `reason === 'install'`,
injects into the open tabs the manifest covers and opens `welcome.html`. Never
on an update: the old scripts are still running there and two copies would
fight over the page, and nobody updating needs a welcome.

**What is due.** The cards, the popup and the toolbar button.
- **The popup asks Blackboard live**, each time it opens, with the student's own
  session: the school of the tab in front, else `lastSchool`, and only if
  access to it is still held. So a shared computer cannot show the last
  student's work: there is no stored list to show.
- **It must stay a plain GET from an extension page.** Blackboard answers 403 to
  a foreign `Origin` (checked on Iona, signed out: 403 with the extension's
  origin, 401 without). Chrome names no origin on such a GET, and sends the
  session cookies, `SameSite=Strict` included.
- **What is remembered**, per school in `chrome.storage.session` (`due:<host>`):
  whose it is, counts, course names by id, links by content id. **Never a
  title or a date.** Memory only, gone when the browser closes; `lastSchool`
  is the one thing on disk.
- **The record has an `owner`**, because the count outlives the page. Every
  top-frame load asks the worker whose it is (`DARKBOARD_DUE_OWNER`) and, only
  if there is one, asks `users/me`; nobody or somebody else means
  `DARKBOARD_DUE_FORGET`. A failure keeps it. The popup uses remembered names
  and links only for their owner, and is stricter: with a list but nobody to
  attribute it to, it drops the record rather than keep one that may be
  somebody else's. The count can
  still show on a school's own sign-in site, until the next Blackboard page.
- `course-cards.js` sends the record as `DARKBOARD_DUE` once it knows it and
  whose it is, and again only when it changes. It waits for the owner check
  first (`countChecked`), or forgetting the last student's would take this
  one's. The worker takes the school from the sender, not from the message. `paintBadge()` follows storage: the count for
  `lastSchool`, red when anything is overdue. It replaced "ON" in 1.6.0.
- Chrome cuts a popup off at 600px. Panels the student must act on go above
  the list (`showPanel({ first: true })`).
- Unverified: the popup's request on a signed-in Iona session.

**Other schools (beta).** `optional_host_permissions: ["https://*/*"]` plus
the `scripting` permission; neither shows an install warning, so existing
users are not re-prompted. Granted origins are the **only** record of enabled
schools; nothing is kept in storage.
- **Two kinds of grant.** `https://<host>/*` for one school, from the popup; or
  `HOSTED_PATTERN` (`https://*.blackboard.com/*`) for every school there, from
  the welcome page. Luis chose the button over putting the wildcard in the
  manifest, which would have disabled the extension for existing users until
  they accepted it. It is the only wildcard `sitePatternsFrom` accepts:
  chrome://extensions lets a user grant every site there is, and that is not
  a request to theme the web.
- **`COMPANY_HOSTS`** (docs, support, www…) sit under the wildcard and are not
  schools: excluded from the registration and from injection, however they
  were granted, and the popup calls them "not Blackboard".
- **`activeTab`, not `tabs`.** It gives the popup the address of the tab it was
  opened on, without the "Read your browsing history" warning. The worker's
  `tabs.query({ url })` runs on host permissions.
- Popup (`resolveSite`) classifies the active tab: `static` (manifest covers
  it) → pills only; `granted` (`permissions.contains`) → beta panel, remove
  button, report link; `candidate` (https and path `/ultra…` or `/webapps…`)
  → `ENABLE ON THIS SCHOOL`, which calls `permissions.request` for
  `https://<host>/*` inside the click; `other` → the scope note. A school on
  through the wildcard gets `TURN OFF FOR BLACKBOARD.COM`, which removes the
  wildcard **and** its own grant: either one alone would leave it on.
- Worker: `syncSiteScripts()` (serialised; top level and every
  `permissions.onAdded/onRemoved`) rebuilds one registration, id
  `darkboard-sites`, from what `sitePatternsFrom` keeps. Its js/css/runAt/
  allFrames are read from the manifest's `content_scripts[0]`, so a school gets
  exactly what Iona gets, at `document_start`. Origins the manifest already
  covers (host-matched, so `x.blackboardcdn.com` counts) are filtered out,
  because `content.js` throws on a second evaluation.
- `onAdded` also injects the CSS and scripts into tabs of that school that are
  already open, instead of reloading them, so unsaved work in another tab
  survives. It pings each tab first (`hasDarkBoard`) and skips one that
  answers, because a school enabled by hand is also under the wildcard. Removing a school does not un-theme open tabs; the popup says to
  reload.
- Chrome may close the popup during the permission prompt. That's why the
  worker, not the popup, does the registering and injecting.
- Verified live: `/ultra` on Iona's course outline; the button, grant,
  `darkboard-sites` registration, in-place injection, restart and removal on
  another school's public login page. Unverified: the theme on any other
  school's logged-in pages (there is no tester at another school).

**Course cards.** `course-cards.js` decorates `/ultra/course` cards
(`article#course-list-course-<courseId>`; Ultra also renders blank-id
`course-list-course-` cards, which are skipped). Independent of dark mode.
- **The Due section is always on.** The **grade badge is opt-in**:
  `chrome.storage.local.showCardGrades`, on only when `=== true`, so absent
  (every 1.4.0 upgrader, every new install) means off. The popup's COURSE
  GRADES row writes it.
  - `course-cards.js` reads the preference **before its first draw**, so a
    card is never drawn without its badge and then again with it. It follows
    `chrome.storage.onChanged` live, with no relay message: off removes every
    `[data-darkboard-card="grade"]`, on draws from cache and fetches the rest.
  - A `chrome.*` call that throws (context invalidated after an extension
    update) counts as off.
  - **While off, no grade request is made at all**, and a grade never counts
    as `missing`. Otherwise every DOM mutation would refetch for a badge
    nobody asked for.
  - A badge is stamped with its grade and replaced when that changes, or
    removed when the grade is withdrawn. A request that failed keeps it.
- Data, same-origin with the student's session, the endpoints Ultra's own pages call:
  - `GET /learn/api/public/v1/users/me` → the user id, once per load that
    shows cards, grades on or off, or that finds a due count remembered: it
    decides whose both are;
  - `GET /learn/api/v1/calendars/todo/studentItems?since=now&until=+14d` →
    `overdueItems` / `dueTodayItems` / `futureDueItems`, each item with
    `column.courseId`. **A past `since` is a 400**; the server decides overdue;
  - per course, only with grades on, `GET /learn/api/v1/courses/<id>/gradebook/columns` then
    `…/gradebook/grades?limit=100&userId=<id>`;
  - per **shown** Due item (≤ 3 per visible course),
    `GET /learn/api/public/v1/courses/<id>/contents/<contentId>`. Its
    `links[rel="alternate"]` ("User Interface View") is
    `/ultra/redirect?redirectType=nautilus&courseId&contentId&parentId`:
    Blackboard's own deep link, which opens assessments and LTI items alike.
    `parentId` is only available here, so the link is fetched, not built.
- Overall column: the single `externalGrade: true`, else the single
  calculated (`calculationType` ≠ `NON_CALCULATED`) column, else one named
  overall/total/final, else nothing.
- Display: `displayGrade.grade` (a letter) when present, else
  `displayGrade.score.toFixed(2) + '%'`. `score` is the percentage, not points.
  Both were matched against what Ultra's own course gradebook shows (3 Iona
  courses). Status comes from `statusForPercent` in `content.js`.
- Due section: `<details>` on every decorated card once the due data
  arrives, even with nothing due (`Due · 0`, "Nothing due in the next 2
  weeks"), so rows line up.
  - **Closed by default.** Each course's open state is remembered in
    `localStorage['darkboard.cards.dueOpen']` (a JSON array of course ids on
    Blackboard's origin) and re-applied when Ultra re-renders the card.
  - Header `Due · <total in window>` plus `· N overdue` when anything is late;
    the list itself still caps at 3.
  - A failed due fetch keeps the list it already had; with none, it draws no
    section at all, rather than "Due · 0" everywhere.
  - Coming back to `/ultra/course` (or loading it) refetches a list older than
    `DUE_RECHECK_MS` (30 s), so work just handed in leaves it. The old list
    stays drawn meanwhile, and known item links are carried over.
  - Each item links to its alternate link. The link is accepted only if it
    is same-origin and under `/ultra/`; anything else, a 4xx, or a missing
    `contentId` falls back to the course outline. A section is drawn only
    once its course's links are resolved (`linksExpires`), so a link never
    changes under the student.
- **Ultra sets `<base href>` to its CDN**
  (`//dmuwut6e40u5o.cloudfront.net/ultra/…`), so a relative href on an Ultra
  page opens an S3 "NoSuchKey" page. Every href we create goes through
  `ultraUrl()` (`new URL(path, location.origin)`), never a bare `/ultra/…`.
  - The disclosure chevron is drawn in CSS, because Ultra's sheet strips the
    native `<summary>` marker.
- Card layout (measured live, BetterCampus off; BetterCampus rewrites it):
  the list is a 3-column grid that stretches each card to its row's tallest.
  `.element-details` is a CSS grid (columns 266px + 88px, five placed rows)
  whose **title row is a flexible track**, so a stretched card opens a gap
  between the title and "Open".
  - Our section spans `grid-column: 1 / -1`.
  - `course-cards.css` restates the rows as
    `auto auto minmax(30px, auto) auto auto !important` with
    `align-content: start` on every card in a list holding our section, so
    spare height falls at the bottom. That template reproduces the native rows
    exactly when unstretched.
  - Ultra's CSS is cross-origin, so its declared template is unknown.
- Cache: `sessionStorage['darkboard.cards.v4']`. Entries carry `expires`:
  10 min for an answer (4xx included), 1 min for a transient failure, so a
  failed request is never retried on every DOM mutation.
  - **It has an `owner`.** sessionStorage survives signing out, so until 1.4.2
    the next student on a shared computer saw the last one's grades. A stored
    cache stays `unclaimed`, and nothing is drawn from it, until `users/me`
    answers with the same id. No answer means it is not used.
- Steps aside on any card holding BetterCampus nodes
  (`bettercampus-card-grade` / `bettercampus-grade-anchor`), including ones
  decorated after ours, and never fetches for them.
- Verified live (code injected into an Iona course list, not installed):
  - the data path: 14 requests for 7 cards, badge values and due items
    correct (before item links, which add one request per shown item);
  - item links: all 5 of the student's due items (3 assessments, 2 LTI)
    resolve to a same-origin `/ultra/redirect` with matching ids. Clicking
    one through to the item was left to the student, because opening an
    item can mark it started;
  - the layout rule: with one card open, no gap on its neighbours;
  - the drawn chevron.
- Unverified: list view, letter/score-scale schemas beyond one letter course,
  more than 100 grade rows, other schools.

## Stylesheet map (`src/dark-mode.css`)

Unnumbered MUI blocks at the top (floating labels, backdrops/popovers, paper,
menu items), then:

1 palette · 1b the other themes · 2 gate (header only) · **3 global reset + universal inherit** ·
3b content imagery · 4 typography · 4b muted text tier · 5 high-level
containers · 6 cards & panels · 7 forms · 8 buttons · 9 tables · 10 modals &
overlays · 11 scrollbars · 12 status badges · 13 grade pills · 14 iframes ·
15 color-scheme · 16–17 Iona-specific gradebook / institution page · 18 inline
light-background catchers · 19 stream hover · 20 profile · 21 grades overview ·
22 activity stream zero-white · 23 zero-grey hover & focus (+ inline `rgb(2x`
catchers) · 24 right sidebar · 25 announcements / messages toolbar · 26 global
`bb-*` web-component sweep · 27 ultimate fallback (+ institution maroon sniff) ·
28 semantic state colours · 29 disabled · 30 nav is not primary buttons ·
31 Blackboard's light artwork · 32 focus rings · 33 selection · 34 motion &
forced colours · 35 peek-panel header · 36 calendar week strip · 37 course
cards (badge and Due list) · 38 Blackboard's light-theme borders (named
containers → `--border-strong`, the list/grid switch → `--border-interactive`).

**Outlines.** `--border-interactive` is `#6e6e82` (was `#85859a`, which read
as white boxes at another school). It is 3.97:1 on the canvas and 3.28 on
cards, but only 2.81 on tertiary and 2.32 on raised surfaces. That is fine
for a *labelled* button, which its label identifies (1.4.11). Text inputs use
`--border-strong`. Icon-only buttons (`svg`, `i` or Ultra's `bb-svg-icon` as
only child) and MUI link-buttons (`button[class*="MuiLink-button"]`, the
course-outline titles) carry no border at all.

**Surface ladder** (designed in CIE L*, each tier ≥3 L* from its neighbours;
contrast ratio is the wrong metric between near-blacks). Section 1b holds the
other two themes, chosen by `data-bb-theme` on `<html>`: `black` starts at
`#000000`, `soft` at `#1c1c22` with its own muted text, links, red and borders,
because the standard ones drop under 4.5:1 there. The standard one:
`--bg-primary #0a0a0c` 2.8 → `--bg-sidebar #131319` 6.1 → `--bg-secondary
#1f1f27` 12.1 → `--bg-row-alt #26262f` 15.5 → `--bg-tertiary #2b2b35` 17.9 →
`--bg-raised #383844` 24.0. `--bg-hover #3f2b3e` is maroon-cast on purpose.

**Section 3 is the root of most bugs.** `html[data-bb-dark] * {
background-color: inherit !important; color: inherit !important; }` means every
element inherits `body`'s opaque canvas. Anything Blackboard left transparent
on purpose (scrims, backdrops) becomes an opaque sheet, and anything whose
colour lives only in `background-color` (event dots) vanishes.

**Specificity.** Most rules sit at (0,1,x)–(0,3,x). Blackboard has ID-scoped
rules that beat all of those. Section 35 reaches ID level with
`:not(#_darkboard)` — it matches every element and exists only to add (1,0,0).
**It is not a typo; deleting it brings back the unreadable panel title.**
A few selectors in sections 5 and 16 name Blackboard IDs directly
(`#main-content`, `#side-panel`, …). Section 35's comment says nothing else
exceeds (0,3,x); those ID selectors make that claim inaccurate.

## Invariants — do not break

- **The gate is set synchronously** at top level (right after `showTheme()`).
  Never move it into a callback, a `whenDomReady`, or after an `await`.
- **Turning off: `stopEnhancements()` before `setDarkMode(false)`.** Inline
  `!important` styles are not gated by the attribute; reversing the order
  leaves a frame of black rows on a light page.
- **Every inline write has a marker attribute and a revert** called from
  `stopEnhancements`. Revert by querying the marker, not by holding element
  references (the SPA detaches nodes).
- **Observers disconnect around their own writes.** Style writes are exactly
  what `streamObserver` watches, and wrapping a value is what `gradeObserver`
  watches; writing while connected loops or nests.
- **Never modify what a student is writing or choosing.** Editable content and
  answer choices are off limits to every pass that changes the DOM.
- **Never draw cached student data before knowing whose it is.**
- **Never store the title or date of anything a student has due.** Those come
  from Blackboard each time, as whoever is signed in. Counts, course names and
  links may be remembered, in memory only and with an `owner`.
- **Scrims are decided by measurement and modality, never by name.** Names only
  *find* candidates. Uncertain cases fall toward painting less (a missed dim is
  cheap; a false dim blacks out the page). Deepest candidate first; an ancestor
  of something dimmed clears. `visibility`, `display`, `opacity` are never
  overridden by modality. **The CSS must not set `pointer-events` or
  `visibility` on real elements** — `reconcileScrims` reads them as signals.
- **Pills never go on block hosts** (`inline-flex` collapses table cells), and
  block hosts are never marked, so a wrapper the framework reconciles away gets
  re-wrapped on the next pass.
- **`accent.js` stays pure** — no DOM, no `chrome.*`, no module system. Its
  `THEMES` must equal the CSS ladders; `accent.test.js` checks this, and
  measures every text colour on every surface of every theme.
- **`stopEnhancements()` before a theme changes.** The inline colours are the
  last theme's canvas, which the new one takes for a dark row and leaves.
- **Never ask `prefers-color-scheme` in a frame.** See **Settings**.
- **Accessibility thresholds are measured, not hardcoded**: 4.5:1 text
  (1.4.3), 3:1 focus rings and any boundary that alone identifies a control
  (1.4.11). A labelled button's outline is not one, which is what lets
  `--border-interactive` drop below 3:1 on raised surfaces. The focus ring
  must be an `outline`, not a `box-shadow` (section 22 forces `box-shadow:
  none` in the stream).
- **`content.js` throws if evaluated twice** (top-level `const`s). Anything
  that loads it more than once needs a fresh frame, as `fixture-fouc` does.
- **`course-cards.js` stays inside its IIFE.** Content scripts share one
  lexical scope; a top-level `const` there that collides with `content.js`
  throws at load and kills both. It reaches `statusForPercent` (a
  `content.js` function declaration) through that shared scope and tolerates
  its absence.
- **Card nodes carry `data-darkboard-card`**, and a card BetterCampus
  decorates loses ours by querying it. The grade colorizer skips anything
  inside that marker, or it would nest a pill in the badge.

Duplicated values — change every copy together:
- Host patterns: `manifest.json` `host_permissions` and `content_scripts.matches`.
  `background.js` and `popup.js` read the manifest at runtime; granted
  schools live only in Chrome's permissions.
- Iona maroon `#6f2c3e`: CSS `:root`, `accent.js` `INSTITUTIONS`,
  `background.js` badge, `popup.html` and `welcome.html` `--c-accent`. The
  `[style*="#6f2c3e"]` selector in section 27 *matches* Blackboard's inline
  value and is not a copy of the token.
- Storage keys for the theme: `settings.js` `KEYS`, the default `background.js`
  seeds, `popup.js` (`theme`, `systemDark`), and the fixture stubs. A school's
  colour has its key made by `settings.js`, and spelled out in `fixture-logo`,
  `fixture-popup` and `settings.test.js`.
- Theme names: `settings.js` `THEMES`, `accent.js` `THEMES`, section 1b, the
  popup's menu.
- Command name `toggle-dark-mode`: `manifest.json`, `background.js`, `popup.js`,
  the `fixture-popup` stub.
- Message type `DARKBOARD_PING`: `popup.js`, `background.js`, `content.js`.
- Message types `DARKBOARD_DUE`, `DARKBOARD_DUE_OWNER` and
  `DARKBOARD_DUE_FORGET`: `course-cards.js`, `background.js`, `fixture-cards`. The storage keys behind it (`lastSchool`, `due:<host>`)
  live only in `due-store.js` and the `fixture-popup` stub.
- `HOSTED_PATTERN` and `COMPANY_HOSTS` live only in `src/sites.js`; the
  `fixture-popup` / `fixture-welcome` stubs spell the pattern out.
- The popup's colours: `popup.html` and `welcome.html` `:root`.
- Surface tokens: CSS sections 1 and 1b, `accent.js` `THEMES`,
  `THEME_SURFACE_TOKENS` and `CANVAS_FALLBACK` in `content.js`.
- Storage key `showCardGrades` (`chrome.storage.local`, opt-in): `popup.js`,
  `course-cards.js`, and the `fixture-popup` / `fixture-cards` stubs.
- Storage keys `darkboard.cards.v4` (sessionStorage) and
  `darkboard.cards.dueOpen` (localStorage): `course-cards.js` and the
  `fixture-cards` setup that clears them.
- Marker `data-darkboard-card`: `course-cards.js`, `CLAIMED` in
  `content.js`, `course-cards.css`, section 37.

## Side-effect traps — check these in every plan

If you touch… | …also check
---|---
Any rule that sets `background-color` | Section 3 inheritance: a fill on a container **floods its whole subtree**. Guard substring/row selectors with `:not(:has(…))` so only the innermost match paints (see section 23 and the calendar `tr:hover` flood)
A transparent/overlay rule | Sections 18, 26 (`[class*="bb-"]` matches `bb-offcanvas-overlay`), 27 — later equal-specificity rules win on source order and have undone fixes before (section 10 vs 26)
Section 26's `[class*="bb-"]` sweep | It paints `--bg-primary` on *anything* whose class contains `bb-`, inline text included: `bb-ui-username` (inside every `bb-username`) was a near-black box on each card. Exempt by adding to its `:not(:where(…))`; a plain `:not()` raises the rule's specificity over everything it now ties or loses to
A `:hover` or `:focus-within` rule | `:focus-within` propagates to every ancestor, so a flood *persists*. FullCalendar rows must not hover
Section 8 buttons | Calendar day buttons (section 36), icon detection (`svg` / `i` / `bb-svg-icon` as only child), MUI link-buttons (no box), anchors styled as buttons, the primary CTA rim. Known and pre-existing: a primary button whose class contains `bb-` (the fixture's `bb-button-primary`) loses its fill to section 26's sweep at (0,5,1)
A border colour Blackboard draws | Section 3 never resets `border-color`, so Blackboard's light-theme greys survive as near-white lines. Add the element to section 38 by measured class; **never a universal `border-color` reset**: `restoreEventDots` reads `border-left-color` from `.course-color-N`. `fixture-overrides` `__borders`
Section 18's `[class*="filter"]` | It boxes anything whose class contains "filter"; `h1.page-title.has-filter` is excluded via `:not(:where(…))`, which keeps its (0,1,1)
A palette token | Section 1b, which overrides only what it has to, every measured ratio in `test/README.md`, `accent.js` `THEMES`, the `theme()` surface set in `content.js` (it skips surfaces the theme already painted)
Progress-bar rules (end of section 28) | Never fill `> *` of a bar: with the role or class on a wrapper, that child is the track (the "all maroon" report). Fills are empty `div`/`span` leaves. Ultra's JSS classes are camelCase `makeStyles<name>-0-2-N`, so list `progressBar` beside `progress-bar` and never key on the `-0-2-N` suffix. Colours: fill `--accent-edge` on a `--bg-primary` track. That is the one ramp/ladder pairing `accent.js` guarantees at 3:1 for every school (`derive()` only returns ramps whose edge clears the canvas at 3.5:1); the 1.4.0 `--accent-primary` on `--bg-tertiary` was 1.40:1. `fixture-progress` `legibility.fillMeets3to1`
Grade regexes or guards | Date/counter/progress words, heading exclusion, `/grades` path rule, `GRADE_LABEL` off it, `isAnswerChoice`. Loosening any of them colours syllabus weights or test answers; tightening the path rule kills the feature on the real gradebook, as in September; both `fixture-grades.html` and `grades/fixture-gradebook.html`. The 90/80/70 thresholds (`statusForPercent`) also colour the course-card badge
Anything that builds a URL on an Ultra page | Ultra's `<base href>` points at its CDN: a relative href opens an S3 error. Build with `new URL(path, location.origin)`. `fixture-cards` inserts a CDN `<base>` and checks `linksSameOrigin`
`course-cards.js` endpoints, selectors or cache | Requests per load (`fixture-cards` cold = 2 + shown due items, plus 2×cards with grades on; warm = 1, the identity check); a failure must still make the entry fresh, or every mutation refetches; BetterCampus step-aside; the card is click-to-invoke, so our links stop propagation. The card's details area is a CSS grid with a flexible title row: anything added must place itself (`grid-column: 1 / -1`), and anything that changes a card's height stretches its whole row (`fixture-cards` `__openDue`, `gap` must stay 0)
How `content.js` finds anything in the DOM | Blackboard's real DOM differs from every fixture except the gradebook and cards ones. Ask for a live-page diagnostic first
A new inline-style pass | Add it inside `runStreamPass`'s disconnect window, give it a marker, add its revert to `stopEnhancements`, make it idempotent (mark + priority check)
Observer config or debounce | Hidden tabs pause rAF; `MAX_ROOTS` widening; `characterData` is how Angular text rewrites are seen
Host patterns, message type, storage key | Every copy listed above, the popup scope note, fixture stubs
`permissions`, `host_permissions` or `content_scripts.matches` | **A new install warning disables the extension for every existing user until they accept it.** Compare `chrome.management.getPermissionWarningsByManifest` for the released manifest and the new one, run from any extension page: nothing may be added. Dropping one is one-way for the same reason; `tabs` must not come back
Anything that injects `content.js` (registration, `executeScript`) | It throws on a second evaluation: never inject where the manifest or `darkboard-sites` already has. `sitePatternsFrom` (registration) and `hasDarkBoard` (open tabs) are the guards
`popup.js` top level | The fixture stub must answer everything it calls at load, or the whole script dies and the fixture measures a blank page
Anything shipped | `src/`, `popup.html` and `welcome.html` land in the next store zip; behaviour changes want a version bump at release

## Testing and verification

- **Node:** `node test/accent.test.js` — must end `PASS — no failures`.
  Sweeps 14 real brand colours and 1,080 synthetic ones, checks Iona has not
  drifted (OKLab ΔE), reads colours off made-up logos, and checks all three
  themes against the CSS.
  `node test/sites.test.mjs` — the same ending; which origins are themed.
  `node test/due.test.js` — the same; what counts as due, and which links.
  `node test/settings.test.js` — the same; dark or not, pausing, the shortcut,
  schedules across midnight and clock changes, the mirror.
- **Fixtures:** serve the repo root with `python3 -m http.server 8899`, open
  `http://localhost:8899/test/<fixture>.html`, and call the `window.__*`
  helpers from DevTools or via claude-in-chrome `javascript_tool`. Most expose
  `__cssReady` / `__scriptReady` promises; await them before `__probe()`.
  Each fixture's expected results are tabled in `test/README.md`.

| Fixture | Covers |
|---|---|
| `fixture-fouc` | Gate before first paint, the mirror, pausing a site, a schedule and waking from sleep (`__scenario`) |
| `fixture-stream` | Stream row killer on/off (`__fireToggle`, `?off`), changing theme on an open page (`__checkThemes`) |
| `fixture-logo` | A school's colour from its logo, and everything that must not be taken for one (`await __check()`, `?case=`) |
| `fixture-scrim`, `fixture-overlay` | Scrim modality, closed backdrops (`__setReducedTransparency`) |
| `fixture-grades`, `grades/fixture-gradebook` | What counts as a grade, and what never may (answers, editors, syllabus weights): `await __check()`; split values, block vs inline hosts, and pills updating, not nesting and coming off: `await __lifecycle()` |
| `fixture-welcome` | The first-install page: what the button asks Chrome for, on / refused / failed, contrast, type size, phone width (`await __probe()`, `?held`, `?refuse`, `?throw`, `?width=`) |
| `fixture-print` | The theme off for paper and back after, frames included (`await __probe()`, `?off`) |
| `fixture-calendar` | Event dots, today fill, hover flood (`__calibrate`, `__checkHover`) |
| `fixture-surfaces`, `fixture-panel` | Surface ladder tiers; ID-level panel header |
| `fixture-buttons`, `fixture-hover`, `fixture-focus` | Button shapes (incl. Ultra's `bb-svg-icon` star and MUI link-buttons); which elements hover; focus/selection/motion/scrollbar |
| `fixture-semantics`, `fixture-overrides` | Status colours; inline catchers, striping, MUI label, section 38's light-border recolouring (`__borders`), the unboxed `has-filter` page title |
| `fixture-progress` | Progress-bar track vs fill vs started stripes across plausible shapes, and fill-vs-track contrast ≥3:1 (`legibility`); the real learning-module bar was never observed |
| `fixture-cards` | Course-card badge, collapsible Due section and the card-row layout, and the instructor name sitting on the card in dark mode (`instructorOffCard` empty), from live-shaped markup and API stubs (`?grades` to start with the badge on, `?dark`, `?warm`, `?keepOpen`, `?cardsCss=`, `?css=`; `__grades(bool)`, `__openDue`, `__layout`, `__rerender`, `__lateBetterCampus`, `__clickBadge`; data changing under an open page: `__freshness`; one tab, two students: `?grades` then `?grades&warm&user=2` and `__handover`; what it tells the worker: `__announced`, and whose count it may keep: `__ownership` with `?remembered=`) |
| `fixture-accent`, `fixture-popup`, `fixture-perf` | Accent reaches `<html>` (Iona maroon, unknown host indigo, including its own hover surface and link colour on a real `<a>`); popup contrast/copy and the opt-in COURSE GRADES row (`await __probe()`, `?site=static\|granted\|hosted\|company\|candidate\|other`, `?store=chrome\|edge`, `__clickSiteAction()`, `__clickDarkToggle()`, `__clickGradesToggle()`, `?silent` and `__checkReach()` for a tab out of reach, `?due=` and `__checkDue()` for the due list, `__checkQuick()` for pause and shortcut, `__checkWhen()`, `__checkTheme()` and `__checkColour()` for the menus and the way back to indigo, `__checkElsewhere()` for settings changed while it is open); scan cost (`__run`) |

- **Before/after comparisons:** `git show HEAD:src/content.js > test/.tmp-old-content.js`
  then `?impl=.tmp-old-content.js` (fouc, perf, gradebook); or
  `git show HEAD:src/dark-mode.css > test/.tmp-old.css` then `?css=.tmp-old.css`
  (hover, focus, overrides, panel, overlay, progress, cards with `?dark`).
  `test/.tmp-*` is gitignored.
- **Caching:** fixtures cache-bust their assets but not themselves — add
  `?v=N` after editing a fixture's own HTML.
- **Hidden tabs lie.** Chrome defers style recalculation in a hidden tab, so
  `getComputedStyle` returns user-agent values and assertions can **pass for
  the wrong reason**. Read computed styles through `restyle.js`
  (`__restyle`, `__restyleTree`, `__computed`). Exception: never restyle while
  measuring a real hover — reinserting the node cancels it.
- **`:hover` cannot be synthesised** by `dispatchEvent`. The calendar fixture
  drives a real pointer and calibrates with two points (the pane is scaled).
- **Fixtures are not proof.** They build invented markup, and a green suite has
  coexisted with a dead feature on the real site. Never report something as
  working on Blackboard because fixtures pass. State what was verified and name
  the live page as unconfirmed. Chrome blocks pasting into DevTools until the
  user types `allow pasting` — say so whenever asking for console output.

## Planning protocol

Every non-trivial plan in this repo contains:

1. **A dependency-ordered step list.** For each step, say what it depends on
   and why the order is safe, so no later step undoes or invalidates an
   earlier one. Mark steps that are independent.
2. **Non-obvious side effects per step**, starting from the traps table above
   and adding anything new: other rules the cascade will now reach, other
   copies of a value, fixtures whose meaning changes, what ships.
3. **Verification per step**: which fixture or test proves it, what the
   expected output is, and what remains unverified on the live site.
4. **Whether this file needs updating.**

Before editing any code: read the rationale comment above the block being
changed (these comments record past regressions), and run
`git log -S '<selector or constant>' --oneline` to see why it is the way it
is. Ask when a decision is the user's to make.

## Conventions

- Comments explain a non-obvious *why* — a cascade argument, a constraint from
  Blackboard, a regression — and never restate the next line. Strip
  restatement comments from functions you touch anyway.
- Name colours by token; literal colours in CSS appear only inside selectors
  that sniff Blackboard's inline styles.
- Commit subjects are imperative and describe the user-visible effect ("Stop
  the…", "Make the…", "Give the calendar back…"); the body explains the cause
  and what was measured.
- **Release:** bump `manifest.json` `version` (the README no longer carries a
  version badge), then zip `manifest.json popup.html welcome.html icons/ src/` into
  `darkboard-<version>.zip` (gitignored — never commit it).
- Promo tiles: nothing real (course or student names) goes on them.

Known, deliberate limitations: a bare text node beside an icon counts as
icon-only (`:only-child` ignores text); `div[tabindex="0"]` gets no hover
(it matched page-sized scroll regions); inline-style prefix catchers cannot
tell `rgb(20, …)` from `rgb(200, …)`; a school whose logo is grey, or not
found, keeps the `DEFAULT_BASE` indigo; Blackboard's light-theme borders are
recoloured only where section 38 names them (no universal `border-color`
reset, see the traps table).

## Keeping this file true

Every session trusts this file, so a wrong line here becomes a wrong
instruction. Any change that invalidates a statement above updates
`CLAUDE.md` in the same commit.
