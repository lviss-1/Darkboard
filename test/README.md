# Fixtures

Standalone pages that reproduce Blackboard rendering conditions locally, so the
theme and the content script can be checked without a Blackboard login.

Each fixture stubs the extension APIs (`chrome.storage`, `chrome.runtime`) and
loads `src/content.js` and `src/dark-mode.css` unmodified, then exposes helpers
on `window` for driving and inspecting the result.

## Running

Two kinds of test live here. Most are browser fixtures, driven from the
DevTools console against a served copy of the repo. One — `accent.test.js` —
is a plain Node script, because the code it covers is pure and can therefore be
swept far harder than a fixture allows:

```bash
node test/accent.test.js
node test/due.test.js
node test/settings.test.js
node test/sites.test.mjs
```


Relative paths need a real HTTP origin, so serve the repo root:

```bash
python3 -m http.server 8899
```

Then open `http://localhost:8899/test/fixture-stream.html` and use the DevTools
console.

## fixture-stream.html

Covers the activity-stream background enforcement in `src/content.js`.

A light background is applied through an id-based rule, which outranks every
selector in `dark-mode.css`. That reproduces the case the stream killer exists
for: CSS alone cannot win, so the script writes an inline `!important`
override. Those inline styles are not gated by `[data-bb-dark]`, so they have
to be removed explicitly when dark mode is switched off.

Add `?off` to the URL to load with the preference already disabled.

```js
__probe()            // { gated, marked, inlineBg, computedBg, controlMarked }
__fireToggle(false)  // simulate the popup toggle
```

Expected:

| Scenario | Result |
|---|---|
| Loaded on | `gated: true`, rows marked, `computedBg` dark |
| Toggled off | `gated: false`, `marked: 0`, `inlineBg: ""`, `computedBg` back to `rgb(255, 255, 255)` |
| Toggled on again | Override re-applied, observer still catches newly injected rows |
| `await __checkThemes()` | `failures: []`: the page and the row it repaints inline take each theme's canvas while open, and a stripped theme attribute comes back |
| Loaded with `?off` | Nothing ever marked, no observer activity |

## fixture-semantics.html

Covers the semantic state colors in `dark-mode.css` section 28.

The universal rule in section 3 forces `color: inherit !important` onto every
element, which flattens the colors Blackboard uses to carry meaning. This page
applies Blackboard-style light-theme colors to status text and a progress bar,
then checks that the theme restores a distinction.

It also includes guard cases. Substring matching is fragile here: `template`
contains `late`, and `unsubmitted` and `incomplete` invert the states they
contain. None of the three may be recolored.

```js
await __cssReady;
__probe()
```

Expected:

| Element | Result |
|---|---|
| Error, overdue, `role="alert"` | `rgb(248, 113, 113)` |
| Success, submitted | `rgb(74, 222, 128)` |
| Warning, pending | `rgb(251, 191, 36)` |
| Progress fill vs track | different backgrounds |
| Control text and all three guards | `rgb(240, 238, 232)` |

This bar is the generic shape: the role on the track and one fill child.
Blackboard's learning-module bar is not, which is what `fixture-progress` covers.

## fixture-progress.html

Covers the progress-bar rules at the end of section 28. A user reported a
learning module ("2 started | 4 not started") whose bar was maroon end to end.
The screenshot sampled the track at exactly `#6f2c3e`, so one of our fill
selectors was landing on the track itself. The old fill was "any child of a
progress bar" (`[role="progressbar"] > *`, `[class*="progress-bar"] > *`). With
the role or class on a wrapper, that child is the track. Section 3 then made the
segment inside inherit the same maroon.

**The real bar's markup has never been observed.** No account we have can see
that module. Only the outline ancestors (`content-list-item
makeStylescontentListItem-0-2-196 > makeStylesitemContainer-0-2-199`) were
read from a live Iona course. The bars inside them are the plausible shapes,
each a different way the old selectors could reach the track:

| Bar | Shape |
|---|---|
| `reported` | `role` on a wrapper → track → one started segment (33%), the reported case |
| `kebab` | `progress-bar` class on a wrapper, no role |
| `camel` | JSS `makeStylesprogressBar-0-2-310`, which `progress-bar` never matched |
| `segmented` | `role` on the track, one segment per state (completed, started, not started) |
| `zero` | `aria-valuenow="0"`: the empty track is the wrapper's only child, so it looks like a fill |
| `labelled` | a screen-reader label inside the bar, which must not take a fill |
| `generic` | the `fixture-semantics` shape, as a guard |

`?css=` swaps the stylesheet.

```js
await __cssReady;
__probe().failures
```

Expected: `[]`. `__probe()` also returns each bar's booleans and the resolved
`--accent-primary` / `--bg-tertiary`. With `?css=.tmp-old.css` (HEAD before this
change), every bar except `generic` and `segmented.completedSolid` fails. The
`reported` track and segment both read `rgb(111, 44, 62)`, which is the
screenshot.

| Element | Result |
|---|---|
| Track (any shape) | `rgb(10, 10, 12)`, `--bg-primary` |
| Completed, or an unnamed fill | `rgb(192, 46, 94)`, `--accent-edge`, no image |
| Started | Diagonal `repeating-linear-gradient` of the edge over a 40% edge/track mix |
| Not started | The track colour, no image |

**Fill vs track contrast** (`__probe().legibility`, WCAG 1.4.11 wants 3:1).
In 1.4.0 the fill was `--accent-primary` on a `--bg-tertiary` track, 1.40:1.
The fill was there, but students reported they couldn't tell how far it went.
It is now `--accent-edge` on `--bg-primary`: **3.57:1** here, the shipped
Iona tokens. `?css=.tmp-old.css` reproduces 1.40 and fails `fillMeets3to1`.

The pairing holds for every school, not only Iona. Measured with
`accent.js`'s `derive()` across eight real bases:

| Fill → track | `--bg-tertiary` | `--bg-primary` |
|---|---|---|
| `--accent-primary` | 1.10–2.41 | 1.28–3.41 |
| `--accent-edge` | 2.41–2.71 | **3.41–3.83** |

`derive()` only returns a ramp whose edge clears the page canvas at 3.5:1, or
whose accent already clears it unaided, so the edge on the canvas is the one
ramp/ladder pairing that is guaranteed. The started stripes are the edge
colour too, so they clear the same 3:1. Blackboard's own light border still
outlines the track against the card.

A fill is recognised as an **empty** `div` or `span` inside a bar, and the track
as whatever directly holds one. State comes from class names
(`started` / `inProgress` → stripes; `notStarted` / `unstarted` / `remaining` →
track). If Blackboard names its segments differently, started and completed
both render solid. That still fixes the reported bug; they just aren't told
apart.

## fixture-cards.html

Covers `src/course-cards.js` and `src/course-cards.css`: the overall-grade
badge, the collapsible Due section, and the card-row layout. The markup and
its geometry were read from a live Iona course list with BetterCampus off,
because BetterCampus rewrites the card into floats:
- the list is a 3-column grid that stretches each card to its row;
- the article is a 260px `row wrap` flexbox: a 128px banner, then the details
  filling the rest;
- `.element-details` is a two-column grid with five placed rows, the title row
  flexible and the status row 30px.

Ultra's CSS is cross-origin, so the fixture reproduces that geometry rather
than the declared rules. The API response shapes are live, the values
invented. `window.fetch` is stubbed for the five `/learn/api/` endpoints and
counts every request.

**Whose count it is.** The toolbar count outlives the page, so each load checks
that it belongs to whoever is signed in. `await __ownership()` returns
`{ failures: [] }`:

| Load | Expected |
|---|---|
| `?remembered=_900_1` | Kept; one `users/me`, shared with the card cache |
| `?remembered=_777_1`, also with `&slowWorker` | Forgotten before the new student's count is sent, however long the worker takes |
| `?remembered=_900_1&whoami=401` | Forgotten, and nothing announced |
| `?remembered=_900_1&whoami=503` | Kept: unreachable is not signed out |
| nothing remembered | Nobody is asked |

**What the worker hears.** `await __announced()` returns `{ failures: [] }`:
one `DARKBOARD_DUE` per load with counts, course names and links, never a title
or a date; none for unrelated changes or while Blackboard is unreachable; one
more when the counts change.

**Links.** Ultra points `<base href>` at its CDN, so a relative href opened an
S3 "NoSuchKey" page. The fixture inserts `<base href="//cdn.invalid/ultra/…">`
before loading `course-cards.js`, the way Ultra does. With the previous code
the badge and every Due link resolved to `cdn.invalid`.
- `linksSameOrigin` checks every link we draw stays on the page's origin.
- `linksAsExpected` checks each item's target:

| Item | Content endpoint | Link |
|---|---|---|
| `_101_1` Lab 4, Quiz 11 | `alternate` → `/ultra/redirect?…` | that redirect |
| `_101_1` Assignment 7 | 403 | `/ultra/courses/_101_1/outline` |
| `_101_1` Exam 3 (4th, not shown) | never requested | — |
| `_102_1` Game Module #2 | `alternate` → `https://evil.invalid/…` | rejected → outline |
| `_105_1` (BetterCampus) | never requested | — |

Query parameters:
- `?dark` turns the gate on and loads `dark-mode.css`; without it the page is
  light and only `course-cards.css` applies.
- `?warm` keeps sessionStorage, so a reload runs from the cache.
- `?keepOpen` keeps the remembered open sections; otherwise every load starts
  with all of them closed.
- `?cardsCss=` swaps the card stylesheet (`git show HEAD:src/course-cards.css >
  test/.tmp-old-cards.css`, then `?cardsCss=.tmp-old-cards.css`).
- `?css=` swaps `dark-mode.css` the same way; it only applies with `?dark`.
- `?grades` starts with the popup's COURSE GRADES switch on. Without it the
  switch is off, as it is for every student who never touched it.

**The grade badge is opt-in.** The `chrome` stub answers `showCardGrades` and
drives `chrome.storage.onChanged` through `__setPref`, so `__grades(bool)`
exercises the real popup path:

| Run | Expected |
|---|---|
| default (switch off) | No badge on any card; Due sections, links and gaps unchanged; **6 requests** (1 identity + 1 due + 4 item links), none to `gradebook` |
| `await __grades(true)` | Badges `98.05%` and `B` appear without a reload; exactly 8 new requests (5 columns, 3 grades) |
| `await __grades(false)` | Badges removed; 0 new requests; 5 Due sections untouched |
| `?grades` cold / `?grades&warm` | 14 / 1 requests; the one is `users/me` |

**The instructor name.** Each card's status line carries the live
`bb-username` → `bb-ui-username` → `div` → `div` → `bdi` chain, read from the
Iona course list. Section 26's `[class*="bb-"]` sweep matched
`bb-ui-username` and painted it the page canvas, so every name sat in a
near-black box on the card. `__probe().contrast.instructorOffCard` lists
each layer whose background differs from the card's, in `?dark` only (in
the light theme they are transparent): four layers at `rgb(10, 10, 12)` with
`?css=.tmp-old.css` from before the fix, `[]` after. The same four were
measured on the live page before the fix, and on that page nothing else in
the cards matched the sweep.

With `?grades`:

| Card | Expected |
|---|---|
| `_101_1` external overall grade | Badge `98.05%`, `good`, 12px from the banner's top-left; header `Due · 4 · 1 overdue`; list Overdue, Today, then the soonest upcoming (cap 3) |
| `_102_1` one calculated column with a letter | Badge `B`, `fair`, label `Overall grade B, 84.50%`; header `Due · 1` |
| `_103_1` gradebook 403 | No badge; header `Due · 0`, body "Nothing due in the next 2 weeks" |
| `_104_1` two calculated columns, neither named overall | No badge (ambiguous); `Due · 0` |
| `_105_1` already decorated by BetterCampus | Nothing, and no request for it |
| blank id `course-list-course-` | Nothing, and no request for it |
| `_107_1` overall grade not released | No badge; `Due · 0` |

Every section is closed by default, spans the full card width (`spansFull`),
and its header carries an `aria-label` sentence ("Due soon: 4 items,
1 overdue").

```js
// with ?grades
await __probe()            // requests 14 cold (1 user + 1 due + 5 columns + 3 grades + 4 item links); every layout gap 0; linksSameOrigin, linksAsExpected true
await __openDue('_101_1')  // open; remembered ['_101_1']; row 1 grows, every gap still 0
await __rerender()         // replaced article re-decorated once, still open, newRequests 0
await __clickBadge()       // cardClicksFromOurs 0; the card's own title still opens it
await __lateBetterCampus() // _102_1 marks 0
```

`?warm&keepOpen` after that gives `requests: 1`, with `_101_1` open and the
rest closed.

**Whose data it is.** sessionStorage belongs to the tab and survives signing
out. Until 1.4.2 a warm load made no request, so nothing noticed when the next
student on a shared computer was shown the last one's grade. Each of these
needs two loads in the same tab:

| Load `?grades`, then | Run | Expected |
|---|---|---|
| `?grades&warm&user=2` | `await __handover()` | `failures: []`: `98.05%` never on screen, not for a frame (`__badgesSeen`), and the cache now owned by `_901_1` |
| `?grades&warm&whoami=503` | `await __unidentified()` | `failures: []`: nothing drawn from the cache, the Due list fetched live, no retry per mutation |

**Data changing under an open page.** On `?grades`, `await __freshness()`
returns `failures: []`. It moves the page's clock with `__advance(ms)` and
checks that a badge follows its grade, survives a failed request and goes when
the grade is withdrawn; and that coming back to `/ultra/course` a minute later
drops work just handed in, costs one lookup for the one item new to the list,
and asks nothing after a quick visit. `?js=` swaps `course-cards.js`.

**The dead-space check.** `__layout()` reports each card's `gap`: the distance
from the title text (the `<h4>`, not the link, which stretches with its grid
row) to the status line. With the committed `course-cards.css` before the fix,
opening `_101_1` gave its neighbours a 75px gap mid-card, the reported bug.
With the fix, every card stays at 0 and the spare height falls at the bottom.
The same rule, injected into the live course list, gave 0 on the open card's
neighbours.

Contrast, measured by `__probe().contrast` against the card:

| | Light | Dark |
|---|---|---|
| Badge text on its fill | 16.36 | 11.35 (section 13's `good` pill) |
| Header "Due" / item title | 16.36 | 14.10 |
| Header count, date, "Nothing due" | 6.61 | 6.59 |
| Header overdue flag, overdue date | 6.47 | 5.91 |
| Instructor name | 21.00 | 14.10 |

The fixture's `requestAnimationFrame` races a 50 ms timer. An occluded
Browser pane reports `document.hidden` false and still never runs a frame,
which silently stalls both observers' debounce. Without the race, the
mutation-driven checks pass or fail depending on whether the pane is on
screen.

## fixture-grades.html

Covers which strings the colorizer treats as a grade, and how it stamps them.

The matcher anchors the whole string and accepts a leading label only when it
ends in a delimiter, which is what separates `Score: 47 / 50` from
`Question 4 / 10`. Keyword guards reject counter and progress vocabulary that
would otherwise slip through a labelled form such as `Attempt: 1 / 3`.

`9/19` the date, `20%` the exam's weight and `9/10` the score are the same
text, so context decides: inside a gradebook a bare value is a grade, and
anywhere else it has to name itself one (`Score:`, `Grade posted:`). Until
1.4.2 any bare value counted, which coloured syllabus weights red and the
choices of a test question by their value.

```js
await __check()   // { failures: [] }
```

runs every row below, then types `46/50` into a `contenteditable` and checks
that the markup and the caret are untouched. Before 1.4.2 it reported 14
failures, among them our `<span>`s inside the editor. `?impl=` swaps
`content.js`.

```js
await window.__scriptReady;
__probe('g-good')    // { status, pill, display }
```

Expected:

| Element | Result |
|---|---|
| `47 / 50`, `Score: 42 / 50`, `36/50`, `20 / 50`, `88%` | stamped and pilled |
| `9/10` in a gradebook | stamped `good` |
| `9/19` in a stream item | untouched |
| `Grade posted: 47 / 50` in a stream item | stamped `good` |
| `Attempt 1 / 3`, `Attempt: 1 / 3`, `Question 4 / 10`, `Page 2 / 10` | untouched |
| `50% complete`, `Progress: 50%`, `due Fri 12/5` | untouched |
| `47 / 50`, `20%`, `Homework: 20%`, `Grade weight: 20%` outside a gradebook | untouched |
| `Score: 42 / 50`, `Final grade: 95%` outside a gradebook | stamped |
| Text labelled by, beside or inside a radio, checkbox or `role="option"`, even in a gradebook | untouched: colour on an answer is a hint |
| Text in `contenteditable` or `role="textbox"`, even in a gradebook | untouched: it is the student's own writing |
| `47 / 50` in a table cell in a gradebook | a wrapper pill inside, `display` still `table-cell` |
| Every pill's text against its fill | at least 4.5:1 |

The cell case matters because the pill sets `display: inline-flex`, which
collapses a cell and breaks the row. Block hosts get a wrapper span that wears
the pill, and nothing on the host itself.

Pill contrast is measured through `contrast.js` rather than asserted against
fixed colors. White text on the fills measured 1.4:1 on the lime and 1.7:1 on
the green and amber; dark text now measures 13.1, 11.9, 11.4 and 7.2 to one.

## fixture-buttons.html

Covers section 8. The theme used to give every non-primary button a filled grey
box with a border, which turned close buttons, kebab menus and chevrons into
chips. Labelled buttons are now outline only and icon-only controls are flat.

`svg:only-child` is what separates the two, since Blackboard wraps button text
in its own span and a labelled button therefore has two element children. The
fixture records the known limitation: a bare text node beside an icon still
counts as icon-only, because `:only-child` ignores text nodes.

The outline color is asserted by measured ratio, not by value. WCAG 1.4.11 asks
for 3:1 against the adjacent surface for a component boundary, and
`--border-strong` managed only 1.47:1, which is why `--border-interactive`
exists. In 1.4.1 it went from `#85859a` to `#6e6e82`, because a tester's
screenshots from UMBC showed the old grey reading as white boxes everywhere.
It is now **3.97:1 against the page**. Read the colours with transitions off
(`*{transition:none!important}`): the theme animates `border-color` over
0.15s, so a read straight after load catches it mid-flight.

Two live Ultra shapes were added from the UMBC report, measured on Iona:
- `#b-favorite`, the course card's star: `button.favorite` whose only child is
  Ultra's `<bb-svg-icon>`, which the old `svg` / `i` check missed;
- `#b-mui-link`, a course-outline title: `button.MuiLink-root.MuiLink-button`.

Under the previous sheet both wore the `#85859a` box.

| Case | Expected |
|---|---|
| Icon-only, `<svg>` sole child | transparent, no border |
| Icon-only, `<bb-svg-icon>` sole child (`#b-favorite`) | transparent, no border |
| MUI link-button (`#b-mui-link`) | transparent, no border |
| Class containing `icon` | transparent, no border |
| `[role="button"]` with an icon class | transparent, no border |
| Bare text beside an icon | transparent, no border (known limitation) |
| Text button, text-and-icon, `Button--secondary` | transparent, 1px solid `rgb(110, 110, 130)` |
| Text button border vs page | at least 3:1 (3.97) |
| Primary button | maroon fill, unchanged |

Known and pre-existing, not from 1.4.1: `#b-primary` (`bb-button-primary`)
reads the canvas fill, not maroon, with the previous sheet as well. Section
26's `[class*="bb-"]` sweep matches its class at (0,5,1), above section 8's
primary rule at (0,2,2). Its rim is still the edge colour.

## fixture-overrides.html

Covers where the broad overrides land: the inline-style catchers in sections
18 and 23, table striping in section 9, `aria-expanded` / `aria-selected`, and
the MUI floating label at the top of the file. Pure CSS, so the gate is set in
the markup and no content script loads. `?css=` swaps the stylesheet.

Several checks read the stylesheet through the CSSOM rather than the page, and
exist because of specific past mistakes:

- A floating-label list once read `label,h`. The comma closed that selector and
  the stray `h` bound to the next line, producing a valid selector that can
  never match. `__bareTypeSelectors()` finds that signature.
- `background-color: rgb(2` as a substring matched every red channel from 2 to
  255, which is most of the colour space rather than the light greys it aimed
  at.
- The MUI block once hardcoded its colours on the claim that JSS injection
  breaks custom-property scoping. It does not, and the label must resolve to
  the tokens.

```js
await __cssReady;
__probe('inline-light')       // { background, color }
__rowBackground('data-even')  // the <tr> fill
__bareTypeSelectors()
__selectorsContaining('rgb(2"]')
```

| Check | Expected |
|---|---|
| `#inline-light`, inline `rgb(245, 245, 245)` | `--bg-tertiary`, `--text-main` |
| `#inline-dark`, inline `rgb(20, 20, 20)` | also `--bg-tertiary` — prefix matching cannot tell it from `rgb(200, …)`; it stays dark |
| Even row of a layout table (no `thead`, no role) | not striped, the table's `--bg-secondary` |
| Even row of a `thead` table or `[role="grid"]` | `--bg-row-alt` |
| `.MuiFormLabel-root` | `--bg-primary` fill, `--text-muted` text |
| `aria-expanded="true"` trigger | no card fill — the attribute marks the control, not the panel |
| `aria-selected="true"` item | `--bg-secondary` |
| `__bareTypeSelectors()` | empty |
| any `background-color: rgb(2` prefix selector | none |
| Section 38: `#bb-item`, `#bb-folder`, `#bb-panel`, `#bb-separator`, `#bb-header` (`__borders(id)`) | every side `rgb(70, 70, 84)` (`--border-strong`); `?css=.tmp-old.css` leaves Blackboard's `229`/`205` greys |
| `#bb-toggle`, `#bb-toggle-option` (list/grid switch) | `rgb(110, 110, 130)` (`--border-interactive`, it's a control) |
| `#bb-course-color` | keeps its own `rgb(229, 229, 229)`: section 38 is a list, never a reset |
| `#page-title` (`h1.page-title.has-filter`) | no fill, no border; `#real-filter` still boxed |

**Section 38.** The light borders and their class names are measured from
Iona's themed pages: the course outline, course list, stream and calendar.
Section 3 never resets `border-color`, so Blackboard's light-theme greys
survive as near-white lines; a UMBC tester saw them on every outline item.
Injected into those live pages, the new rules left none of the `205`/`229`
borders, and the calendar's event dots kept their course colours.

The two inline cases resolve to `--bg-tertiary` rather than section 18's
`--bg-secondary`: section 23 carries a prefix block at the same specificity
(0,2,1), later in the file, so it wins on source order.

Known and not yet fixed: section 18 still lists the **shorthand** prefix
`[style*="background: rgb(2"]`, which has the same over-breadth as the removed
`background-color` one. `__selectorsContaining('rgb(2"]')` reports it.

## fixture-perf.html

Measures what the grade and stream passes cost on a large page.

Builds a deep synthetic DOM, puts the only grade-shaped text inside a region
the colorizer scopes to, then rewrites a text node outside that region once per
round to imitate an exam countdown ticking. Steady-state cost per round is the
number that matters; the initial scan is dominated by one-time work.

`?depth=` and `?breadth=` size the tree. `?impl=` points at an alternative
content script, which is how a change gets compared against the version before
it:

```bash
git show HEAD:src/content.js > test/.tmp-old-content.js
```

Then load `?impl=.tmp-old-content.js` and compare. Keep that file untracked.

```js
await window.__initialScanMs
await window.__run(50)
```

Always check `stamped` matches between runs. A faster pass that stamps fewer
nodes is not faster, it is broken.

Measured on 16,423 nodes when the scoped incremental scan replaced the
full-document sweep:

| | before | after |
|---|---|---|
| Steady state per round | 30.0 ms | 4.0 ms |
| 50 rounds | 1501 ms | 202 ms |
| Nodes stamped | 20 | 20 |

## A note on visibility

Browsers pause `requestAnimationFrame` in a hidden tab, and both observers in
`content.js` debounce through it. Run in a hidden tab without accounting for
that and the extension does no work at all, so the stream fixture fails every
assertion and the perf fixture reports a meaningless zero. Both pages shim
`requestAnimationFrame` onto `setTimeout` when `document.hidden` is set. The
shim uses a zero delay rather than 16 ms so a frame floor does not swamp the
work being measured.

A hidden tab has a second, quieter failure mode, and this one does not make
assertions fail — it makes them **pass for the wrong reason**. Chrome also
defers style recalculation while a tab is hidden, so `getComputedStyle` hands
back the user-agent value for any node that existed before the stylesheet
attached. Links read `rgb(0, 0, 238)` and themed buttons `rgb(239, 239, 239)`
with the correct rule sitting right there in the sheet, `document.styleSheets`
fully populated and `element.matches()` agreeing it applies.

The tell is that a node created *after* the stylesheet loads styles correctly,
so it is a recalculation that never ran rather than a cascade that lost.
Toggling `display` does not force it either, because an inherited property
like `color` resolves against an ancestor the toggle never dirties.

`restyle.js` is the answer; see below. **Any assertion reading a computed
style should go through it.** The fixtures that currently do are accent,
calendar, focus, hover, overlay, panel and scrim; the others read computed
styles too and should be moved over the next time they are touched.

## fixture-popup.html

Covers the popup's accent, contrast, type sizes and copy.

The popup cannot be loaded and probed directly: `popup.js` calls
`chrome.runtime.getManifest()` at the top level and throws without the
extension APIs. The fixture fetches the page and re-renders it through an
iframe `srcdoc` with a stub injected ahead of it. `srcdoc` resolves relative
URLs against the fixture, so a `<base href="../">` is what keeps the icon,
fonts and script pointing at the repo root.

The focus ring is asserted through the custom property rather than a computed
style, because `:focus-visible` does not reliably match on programmatic focus
for a checkbox. The fixture also confirms the rule actually references that
token, so the two cannot drift apart.

| Check | Expected |
|---|---|
| Muted text, footer link vs background | at least 4.5:1 |
| Focus ring vs background | at least 3:1 |
| Every element carrying its own text | at least 11px |
| Logo | an `img` whose src ends `icon48.png` |
| Title | `-webkit-text-fill-color` not transparent |
| Scope pills | `online.iona.edu` and `Embedded frames` (static); the school's host and `Beta` (granted); none otherwise |
| Site panel, `?site=candidate` | shown, `ENABLE ON THIS SCHOOL`; `__clickSiteAction()` requests exactly `https://learn.example.edu/*` and switches to the beta panel |
| Site panel, `?site=granted` | shown, `REMOVE THIS SCHOOL` and the report link; `__clickSiteAction()` removes exactly that origin and says to reload |
| Site panel, `?site=hosted` (a blackboard.com school, on through the wildcard) | shown, `TURN OFF FOR BLACKBOARD.COM`; `__clickSiteAction()` removes the wildcard and the school's own origin together, since either alone would leave it on |
| `?site=company` (docs.blackboard.com, under the same wildcard) | treated as `other`: no panel, the scope note |
| Site panel, `static` / `other` | hidden |
| Site panel contrast | title, detail, report link, button label at least 4.5:1; button edge vs panel at least 3:1 |
| Whole popup | no emoji |
| `?site=static&silent`, `?site=granted&silent`: `__checkReach()` | `failures: []`: a covered tab that does not answer the ping gets `RELOAD THIS TAB` and a warning about unsaved work, and is reloaded only by the click |
| The same with `&loading`, or without `silent`, or off a covered site | `failures: []`: no offer, and an uncovered tab is never messaged |
| Version tag | non-empty — proof `popup.js` survived load at all |
| Out-of-scope note | shown under `?site=other` (or the old `?offscope`) only |
| The toggle | enabled either way |
| `.toggle-title` | labels `darkToggle`, so the text is a hit target |
| Status text | carries `aria-live="polite"` |
| COURSE GRADES row (`grades`) | unchecked with nothing stored (opt-in); its label names `gradesToggle`; subtitle on one line; title 16.24:1, subtitle 5.19:1; `__clickGradesToggle()` writes exactly `{ showCardGrades: true }` |
| Rating prompt | shown, a static href to `chromewebstore.google.com/detail/<slug>/ogkjalalkednannikfgjhcnmgcepkeip` |
| `__clickDarkToggle()` | writes exactly `{ darkModeEnabled: … }`; the stub has no `runtime.sendMessage`, so announcing the change as well would throw |
| Rating prompt under `?store=edge` | `microsoftedge.microsoft.com/addons/detail/<runtime id>`; `?store=chrome` and an unpacked build keep the Chrome listing |
| Rating prompt under `?noid` | unchanged — still shown, still pointing at the published listing |
| Rating prompt colour | at least 4.5:1 |

The title check matters beyond looks. A gradient clipped to text needs a
transparent fill, so if the gradient ever fails to paint the title disappears
entirely.

**When, which theme, and the school's colour.** Each returns `{ failures: [] }`:
- `await __checkWhen()` for `?when=always|hours|system` with `?hour=`,
  `?computer=dark` and `?held`: the switch, the words under it, what a press
  or a choice writes, and the list still ending above 600px with the hours
  showing;
- `await __checkTheme()` for any `?theme=`: an unknown one reads as Standard, and
  no name is cut short in its menu;
- `await __checkColour()` for `?colour=` and `?plain`: the way back to indigo, only
  on a school whose logo had a colour;
- `await __checkElsewhere()` for `?site=granted`: what a page, the shortcut or the
  worker writes while the popup is open shows in it, and is not undone by the
  next thing pressed.

**Pause and shortcut.** `await __checkQuick()` returns `{ failures: [] }` for any
`?site=`, with `?paused`, `?darkOff` and `?noShortcut`. Pause shows only on a
school with dark mode on, writes `pausedSites` and leaves the main switch
alone. The shortcut shows what Chrome assigned, or `SET SHORTCUT`, and opens
`chrome://extensions/shortcuts`. Both stay on one line at least 24px tall, and
with `?due=items` the list still ends above 600px.

**The due list.** `await __checkDue()` returns `{ failures: [] }` for each
`?due=`:

| `?due=` | Expected |
|---|---|
| `items` | Four of six, overdue first, course names where known, "2 more"; a title holding HTML stays text and a link off the site becomes the course outline |
| `none` | "Nothing due in the next 2 weeks" |
| `signedout` (the default) | Asks the student to sign in, and forgets what was remembered |
| `down`, `html` | Says it could not get them, keeps what was remembered |
| `slow` | "Checking Blackboard…" |
| `otherTab` | From a tab that is not Blackboard, the last school's list |
| `noSchool`, `revoked` | No card and no request |
| `items&owner=_777_1`, `items&nobody` | The list, without the names and links another student left; the record is replaced, or dropped when nobody can be named |

Text is at least 4.5:1 and 11px throughout. `?site=static&silent&due=items` with
`__checkReach()` holds the reload offer above 600px, where Chrome cuts a popup
off.

**The stub has to answer everything `popup.js` touches at load.** It reads
`content_scripts[0].matches` out of the manifest, calls `chrome.tabs.query`
with and without them (callback and promise forms), and calls
`chrome.permissions.contains`, `chrome.commands.getAll`,
`chrome.tabs.sendMessage`, `chrome.storage.session` and `fetch`. Any one missing throws and takes the whole
popup script with it, leaving every assertion above measuring a blank page.
That is what the version tag check is for: it is the cheapest possible canary
for "the script ran".

`?site=static|granted|hosted|company|candidate|other` picks the active tab: an
Iona page, a school the user enabled, a blackboard.com school, that company's
own docs, another school's Blackboard not yet enabled, or
`example.com`. The URL-filtered `tabs.query` matches only under `static`, which
is how Chrome answers for a tab off the manifest's patterns.
`?noid` drops `chrome.runtime.id` from the stub, which is what an
unpacked build looks like. The rating link used to be assembled from that id,
and an unpacked build gets a locally generated one, so every development
install linked to a listing that does not exist. The href is written out in
`popup.html` now, and the scenario asserts the link is unaffected by the id's
absence (`rateReachesStore`) rather than hidden by it.

`__probe()` is async here, because it waits for the popup frame; `await` it.

## fixture-surfaces.html

Covers the surface ladder in section 1 and the tier assignments in sections 6
and 10.

Two things were wrong before. Elevation was only applied when a rule matched a
hashed class name like `Card__`, which much of Blackboard Ultra does not use.
And the tokens could not express a hierarchy anyway: page to card measured
1.050:1 and card to raised 1.088:1, steps too small to see, so panels read flat
however well the selectors matched.

The selector half was fixed first and the tokens after, but the threshold the
fixture asserted — 1.08:1 per step — was set below the visibility floor, so a
ladder nobody could see still passed. **Contrast ratio is the wrong metric for
a step between two near-blacks:** it compresses hard at the bottom of the
range, and 1.08:1 and 1.21:1 look far more alike as numbers than the surfaces
they describe do on screen. The ladder is designed in CIE L\* instead, where
each tier is at least 3 L\* clear of its neighbours, and the ratios below are
recorded as consequences rather than targets.

| Tier | Token | L\* | step |
|---|---|---|---|
| page | `--bg-primary` | 2.8 | — |
| sidebar | `--bg-sidebar` | 6.1 | +3.3 |
| card | `--bg-secondary` | 12.1 | +9.3 on page |
| row stripe | `--bg-row-alt` | 15.5 | +3.4 on card |
| input | `--bg-tertiary` | 17.9 | +5.8 on card |
| raised | `--bg-raised` | 24.0 | +6.0 on input |

Each tier is matched three ways in the fixture, by semantic element, by ARIA
role and by the legacy class pattern, because roles are the reliable half of
the net. Blackboard's class names are JSS-generated, but its roles are stable
since assistive technology depends on them.

| Check | Expected | Measured |
|---|---|---|
| page, card, raised backgrounds | three distinct values | — |
| page to card | at least 1.15:1 | 1.21:1 |
| card to raised | at least 1.30:1 | 1.42:1 |
| Card border against card fill | at least 1.6:1 | 1.76:1 |
| `article`, `aside`, `[role="region"]`, `Card__` | resolve to the card fill | — |
| `[role="dialog"]`, `[role="menu"]`, `[role="listbox"]`, MUI paper | resolve to the raised fill | — |

Dialogs and menus carry `--border-raised` rather than `--border-strong`. One
border token cannot serve both a near-black canvas and a `#383844` dialog:
`--border-strong` measures 1.03:1 against the raised fill, which is no border
at all.

## fixture-hover.html

Covers which elements the zero-grey block treats as hoverable, and the anchors
Blackboard styles as buttons.

Synthesising a real pointer hover is unreliable, so the fixture asks the
cascade directly. For every rule whose selector contains `:hover` it strips the
`:hover` and tests `element.matches()` against the remainder, which is exactly
the set of rules that would apply while hovered. The comma split respects
nesting depth, since a comma inside `:is()` or `:has()` is not a selector
boundary.

`?css=` points at an alternative stylesheet, which is how a change gets
compared against the version before it:

```bash
git show HEAD:src/dark-mode.css > test/.tmp-old.css
```

| Element | Expected |
|---|---|
| Plain `<li>` bullet | no hover background rule |
| `<li>` containing a link, `<li role>` | a hover background rule applies |
| `arrow-icon`, `narrow-column`, `grow-wrap` | no hover background rule |
| `table-row`, `DataRow`, `[role="row"]` | a hover background rule applies |
| `tabindex="-1"`, `tabindex="0"` | no hover background rule |
| Inline `<a>` | no hover background, hover colour resolves to `--text-link-hover` |
| A wrapper: `tabindex="0"`, `message-Rows-container`, `listItems-scroller` | no hover background rule |
| The row inside each of those wrappers | a hover background rule applies |
| `<a><span>label</span></a>` | the span resolves to `--text-link`, not `--text-main` |

### Why the wrappers matter

Section 3 gives every element `background-color: inherit !important`, which
leaves a descendant with no background of its own to fall back to. A fill
landing on a container therefore **floods its entire subtree** — measured on a
bare `<div class="message-Row" tabindex="0">`, the container, its child, its
grandchild and its sibling all resolved to the hover fill. On the live pages
that washed whole regions of the activity stream in one colour.

Two selectors were doing it. `[tabindex]:not([tabindex="-1"])` is now gone
outright, because Blackboard puts `tabindex="0"` on scroll regions and it
matched wrappers the size of a page column. **That is a deliberate coverage
loss:** a genuinely interactive `<div tabindex="0">` with no other signal no
longer gets a hover. Every discriminator tried for keeping it — requiring no
focusable descendant, requiring no element children — either still matched
scroll regions or excluded real controls, and the other selectors in the block
(rows, list items, `clickable`, `li`, `[role]`) already cover the realistic
cases. The remaining substring selectors keep their coverage and instead carry
a `:not(:has(...))` guard so only the innermost match paints.

This went unnoticed for so long because the old grey hover measured 1.09:1
against the surface beneath it, so the flood was invisible. Retuning the
palette did not cause the bug; it revealed it.

Against the previous stylesheet every one of those "no hover" elements had a
hover background, and the inline link matched two colour rules with
`--text-main` winning, which is why the link hover token never applied.

The same page covers anchors styled as buttons. Section 8 already handled the
`Button--primary` and `Button--secondary` spellings, so the gap was anchors
named some other way, `btn-primary` being the common one, which took the link
colour and rendered as plain text with no affordance.

| Element | Expected |
|---|---|
| Plain inline `<a>` | link colour, no border |
| `<a class="btn">`, `<a role="button">` | not the link colour, visible border, transparent background |
| `<a class="btn btn-primary">` | maroon fill, white text, at least 4.5:1 |
| `<a class="Button--primary">` | still maroon, to catch a regression from the new rules outranking section 8 |

## grades/fixture-gradebook.html

The first fixture built from how Blackboard actually renders, rather than from
a guess. It exists because the colorizer was scoped to container class names
that do not appear on the real gradebook, so the walk reached nothing and the
feature died silently while every other fixture kept passing.

It reproduces the two conditions that caused that, deliberately: no element
carries a class the stylesheet recognises, and every cell is a `div` rather
than a `span`.

**The directory name is load-bearing.** The page sits under `test/grades/`
because the colorizer reads `location.pathname` to decide whether a bare
integer pair like `9 / 10` is a score or a calendar date. Moving this file out
of a `/grades` path changes what it tests.

```js
await window.__scriptReady;
__probe('cell-partial')   // { hostTag, hostDisplay, pillTag, status, ... }
```

| Check | Expected |
|---|---|
| `7.5 / 10`, `10.5 / 10` in a class-less div | stamped and pilled |
| `9 / 10` on a `/grades` path | scored, not rejected as a date |
| `80%` in a span | pill applied to the host directly |
| Block host | keeps `display: block`, carries no attribute itself |
| The pill | a wrapper `span` rendering `inline-flex` |
| `Not graded` | untouched |
| `<span>8</span> / <span>10</span>` | stamped; no single text node holds the value |
| The same split one level deeper | stamped |
| A split value inside an inline host | pill applied to the host directly |

Run it against an earlier implementation with `?impl=` to see the failures it
was written for. Against the version before the container gate was dropped it
reports zero stamped and zero pills. Against the version after that, the three
split-value rows are the ones left unstamped.

**After it is drawn.** `await __lifecycle()` returns `{ failures: [] }`. It
builds its own markup in `#bench` and checks that a pill:
- follows its text (70% → 98% → "Not graded" → 85%), on inline, block and
  split hosts, and hands Blackboard back the text node it drew;
- wears one ink, the pieces of a split score included: until 1.6.0 those kept
  the page's pale text, 1.2:1 on the lime fill;
- is drawn once per value, however often the page is rescanned;
- never comes between a row and its cells or a list and its items;
- never wraps a box that also holds a field or an iframe, which would blur the
  one and reload the other (a hidden input does not count);
- is gone, markup identical to before, when dark mode goes off;
- appears when the address becomes `/grades` after the page was drawn, and
  survives the address changing away.

Version 1.4.1 fails 18 of these. On a cell alone in its row, every value there
got two nested pills.

The split rows matter most. Reading whole elements with `textContent` was what
made the published 1.1.1 handle them, and switching to a text-node walk for
speed silently dropped that ability. The walk is still what runs first; an
ancestor's combined text is only read when a node looks like a fragment of a
number, which keeps the quadratic cost from coming back.

## A note on fixture HTML caching

The fixtures cache-bust the assets they load, but not themselves. After editing
a fixture's own markup or probes, add a throwaway query such as `?v=2`, or the
browser will serve the previous copy and you will be reading stale assertions
against current code.

## fixture-focus.html

Covers section 32 (focus), 33 (selection), 34 (motion and forced colours),
the scrollbar in section 11 and the CTA rim in section 8. None of that tier
had any coverage at all, and most of it had no implementation either.

Before this, the only focusable thing on the page that showed where the
keyboard was, was a text input. Everything else — buttons, links, tabs, menu
items, options — had nothing, and inside the activity stream section 22
actively removed the browser's own ring by forcing `outline-color:
transparent` onto every descendant. Tabbing through a course was invisible.

Two constraints on the fix are what the fixture actually guards:

The ring has to be an **outline**, not a box-shadow, because that same section
22 rule forces `box-shadow: none` and would erase a shadow-based ring exactly
where it matters most. And it has to outrank (0,2,1), which is why the rule
leads with `body` and lands at (0,2,2).

Selectors are interrogated rather than focused, the same way
`fixture-hover.html` does it: strip the pseudo-class and test
`element.matches()` against the remainder. Two traps live in that technique
and both are handled here —

- The CSSOM normalises `body *:focus-visible` to `body :focus-visible`, so
  naively removing the pseudo leaves a dangling descendant combinator.
  `html[data-bb-dark] body` matches only `<body>`, not the button inside it,
  and every assertion silently reports "no ring". The universal selector goes
  back in wherever the strip leaves a trailing combinator.
- A `CSSStyleRule` now carries its own empty `cssRules` list so CSS nesting
  works, so `if (rule.cssRules)` recurses into every ordinary rule and yields
  nothing. Only rules with `cssRules.length` are grouping rules.

Declared values are read out of `cssText`, not `getPropertyValue`: a shorthand
whose value contains `var()` — `outline: 2px solid var(--border-focus)` — is
stored as a pending substitution and `getPropertyValue` returns `""`.

| Check | Expected | Measured |
|---|---|---|
| button, link, `[role="tab"]`, `[role="option"]`, `[role="menuitem"]`, `[tabindex]` | a focus ring rule applies | — |
| a button and a link **inside `.activity-stream`** | a ring too — section 22 must not win | — |
| Ring vs all seven surfaces and the CTA fill | at least 3:1 | 5.47:1 worst |
| Scrollbar thumb vs track | at least 3:1 | 5.48:1 |
| `scrollbar-color` / `scrollbar-width` | present for non-Chromium | — |
| `::selection` fill vs its text | at least 4.5:1 | 8.86:1 |
| Primary CTA rim vs page | at least 3:1 | 3.57:1 |
| A plain `div` and a `.darkboard-pill` | no transition rule |  — |
| button, link, row | a transition rule applies | — |

The pill exclusion is deliberate rather than incidental. The content script
stamps those after a re-render, and a pill fading up from the page colour
reads as a bug rather than a grade.

## fixture-panel.html

Covers section 35, and the reason it needs to exist.

Blackboard's slide-in panel — announcements, discussion threads, item details
— puts its title in `h1.panel-title` inside a wrapper it names
`black-header-contents`. The name is the intent: black text on a header bar
that is light in Blackboard's own theme. On this canvas the bar went dark and
the title stayed `rgb(38, 38, 38)`, so an announcement opened as a 30px
heading nobody could read.

**This is the first confirmed case of Blackboard outranking the entire
stylesheet.** Section 4 already sets `h1 { color: var(--text-heading) }` and
loses. Escalated against the live page:

| Selector | Specificity | Result |
|---|---|---|
| `html[data-bb-dark] h1` | (0,1,2) | loses |
| `html[data-bb-dark] body h1` | (0,1,3) | loses |
| `html[data-bb-dark] h1.panel-title` | (0,2,2) | loses |
| `html[data-bb-dark] body h1.panel-title` | (0,2,3) | loses |
| `html[data-bb-dark] body [class*="black-header"] h1` | (0,3,3) | loses |
| the same plus one `:not(#id)` | (1,2,3) | **wins** |

Blackboard has an ID-scoped colour rule here; there is an `id="site-wrap"`
ancestor and their sheets are cross-origin, so it cannot be read directly.
**Nothing else in `dark-mode.css` exceeds (0,3,x)**, which means any
ID-scoped rule of theirs beats all of it. `:not(#_darkboard)` is how section
35 reaches ID level — it matches everything and exists only to add (1,0,0).
It is not a typo, and deleting it silently reintroduces the bug.

The fixture loads a simulated Blackboard rule **after** the theme, so source
order cannot be what saves us — only specificity can.

| Check | Expected | Measured |
|---|---|---|
| Header bar | the brand maroon | `rgb(111, 44, 62)` |
| Title on the bar | at least 4.5:1 | 9.97:1 |
| Eyebrow on the bar | at least 4.5:1 | 9.97:1 |
| Panel body copy | untouched | `--text-main` |

Run it with `?css=` against the previous stylesheet and the title measures
**1.22:1** — a black heading on the dark bar, which is the bug as reported.

A first draft of this fixture also gave Blackboard the header *background*.
That was wrong, and worth recording: the live panel computes its bar as
`rgb(19, 19, 25)`, our own `--bg-sidebar`, so the theme already wins there
and only loses the text. With the invented rule in place the pre-fix
stylesheet rendered black-on-white and scored 15:1 — the fixture passed on a
fight that does not happen. **Reproduce the real cascade, not a harder
invented one**, or the fixture certifies the bug.

## fixture-fouc.html

Covers the extension's headline claim: `[data-bb-dark]` is on `<html>` before
first paint.

Half of it was already true — the manifest injects `dark-mode.css` at
`document_start`. The other half was not. Every rule in the stylesheet is
gated on that attribute, and it used to be set inside the callback of an
**async** `chrome.storage.local.get`. The stylesheet was fully loaded before
the first frame with nothing to switch it on.

The race was nearly always won, which is precisely why this fixture has to
exist and why none of the others caught it: they stub storage with
`setTimeout(…, 0)`, far too fast to ever expose the gap. This one resolves
after **300 ms**, which makes "synchronous" and "one tick later" impossible to
confuse.

`content.js` runs in an iframe per scenario so each gets a clean global scope —
the script declares `const`s at top level and throws on a second evaluation.

**The load-bearing detail:** the gate is read on the line immediately after
the script's `onload`, synchronously. Deferring that read to a timeout or a
frame would let the storage callback land first, and the assertion would prove
nothing while still passing.

| Scenario | Expected |
|---|---|
| Fresh profile, preference on | gate up **before** the read resolves, mirror written `on` |
| Mirror says `off` | no gate at any point — no dark flash for someone who turned it off |
| Mirror `on`, storage says `off` | optimistic gate, then corrected, mirror rewritten `off` |
| `localStorage` throws | gate up anyway, nothing escapes — a throw here would kill `content.js` at `document_start` and take the theme with it |
| Toggle | mirror tracks the new value both ways |
| A storage change that is not about dark mode, or not in `local` | ignored |
| The preference cleared | back on, the default |
| Paused on this site | light, mirror `off`, and no dark flash on the next load; another site's pause changes nothing |
| Resumed while the main switch is off | stays light |
| Storage that answers nothing | left on, and nothing thrown |
| A mirror written at noon, read at 9pm, with hours set | dark before storage answers; and the other way round in the morning |
| Open at 7:59:59pm | dark a second later, with nothing written |
| Woken from sleep in another hour (`wakeAt`) | follows on `visibilitychange` |
| Like the computer, in a frame | goes by the stored `systemDark`, never by what the frame is told |

`?impl=` points at an alternative content script, the same convention
`fixture-perf.html` uses:

```bash
git show HEAD:src/content.js > test/.tmp-old-content.js
```

Against the version before the fix it reports **7 failures**, led by
`gate not set synchronously`.

### The mirror

A content script has no synchronous access to `chrome.storage`, but it does
have synchronous access to `localStorage` on the page's own origin. The
preference is mirrored to `darkboard.enabled` there and read on the next line
rather than the next tick.

`chrome.storage` remains the single source of truth; the mirror is consulted
for exactly one thing, the value to use before the real one arrives. It is
written from `content.js` only — `popup.js` runs on the extension origin and
cannot reach Blackboard's `localStorage`.

It goes stale in one case: the preference changed while this origin had no tab
open. That costs a single frame of the wrong theme on the next load, after
which it is rewritten and every load thereafter is clean.

**`fixture-stream.html` clears that key on load.** It survives between runs on
this origin, so without clearing it a previous `?off` run would decide the
opening frame of the next default run and the fixture would report whatever it
was last asked to do.

## due.test.js

```bash
node test/due.test.js
```

What `src/due.js` makes of Blackboard's to-do answer: the request (a `since` in
the past is a 400), overdue before today before upcoming, rows without a course,
date or name dropped, no answer kept apart from nothing due, and links accepted
only on the school's own origin under `/ultra/`.

## settings.test.js

```bash
node test/settings.test.js
```

Whether a page is dark, from what is stored: on unless switched off, light where
paused and only there, and on when storage holds nothing or cannot be read. The
shortcut is checked from every state, because its one promise is that the page
in front changes.

The schedule is checked across midnight, to the minute, and hour by hour over
both weekends the clocks change (in New York time, which the test sets). What
is switched by hand holds until the next change and no longer. Every mirror is
written at one hour and read at four others, because that is what the first
page of the evening does.

## sites.test.mjs

```bash
node test/sites.test.mjs
```

Which granted origins `src/sites.js` lets DarkBoard theme: one school, every
blackboard.com school, neither lookalike domains nor the company's own sites
(even granted by name), never an origin the manifest already injects, and never
"all sites", which chrome://extensions lets a user grant.

## What only the installed extension proves

Fixtures stub `chrome.*`, so none of them can show that Chrome does what the
stub says. For 1.5.0 these were checked by loading the extension into headless
Chrome with every https host mapped to a local page, and need redoing whenever
`background.js`, the permissions or the welcome page change:

- `getPermissionWarningsByManifest` adds nothing to the released manifest's
  warnings;
- a click on the toolbar button, not `popup.html` opened as a page, still
  recognises a school DarkBoard has no access to. That is `activeTab`; with
  neither it nor `tabs` the popup reports "not Blackboard";
- writing `darkModeEnabled` from any extension page changes every open tab,
  and the embedded frames;
- a first install themes the open Iona tab, keeps the text typed in it, and
  opens one welcome page; an update does neither;
- granting the wildcard themes an open school tab in place, leaves one that was
  already on alone (a second copy throws "already been declared"), and leaves
  docs.blackboard.com light.

For the due list (1.6.0), the local page also signs students in with a
`SameSite=Strict` cookie and answers 403 to a foreign `Origin`, as Iona does:

- the popup, opened from a tab that is not Blackboard, lists the signed-in
  student's work, and after someone else signs in only theirs;
- signing out empties the list, the count and the remembered names, on the
  next Blackboard page and without opening the popup, and so does another
  student signing in; an outage does not;
- the tab in front decides between two schools, and a removed school is not
  asked;
- the count survives the worker being stopped, and no title or date is in
  either storage area.

For the schedule, themes and school colours (1.6.0), with the computer's theme
emulated on the page:

- pages follow it and so do the frames in them, which cannot ask; a switch by
  hand holds until it changes;
- no permission is added: `getPermissionWarningsByManifest` is unchanged;
- after a theme is chosen the next page is never dark in another one, watched
  from before its first frame, and the same goes for a school's colour;
- a file host frame wears the colour of the school around it, and Iona stays
  maroon under any logo.

For pause and the shortcut (1.6.0): pausing a school turns its open tabs and the
files embedded in them light and leaves another school dark, and the shortcut
changes the page in front from every state. The key press itself is out of
reach there, so the event is raised in the worker; press it by hand.

Chrome's permission prompt itself cannot be clicked that way. Press the button
by hand before a release.

## accent.test.js

Not a fixture. `src/accent.js` derives the whole accent ramp from a single
institution colour, and it is pure — no DOM, no `chrome.*` — so it can be run
over a thousand colours in a second. That matters more here than anywhere else
in this repo: the schools this has to work for are ones nobody can look at, so
"it looks right at Iona" is not evidence of anything.

The rule is that for every input the ramp either meets **every** constraint or
is explicitly rejected. There is no silent middle where something almost
readable ships.

| Section | What it covers |
|---|---|
| Real institution colours | 14 actual university brand colours |
| Hue / saturation / lightness sweep | 1,080 colours on each of the three themes — 874 derive, 206 correctly rejected, the same ones every time |
| Rejections | `#262626`, black, white, mid grey, malformed input, `null` |
| Iona must not move | derived ramp vs the shipped one, in OKLab ΔE, including `--bg-hover` (0.029), `--text-link` (0.010) and `--text-link-hover` (0.008) |
| Per-school hover and links (1.4.1) | every derived ramp's link and link hover clear 4.5:1 on every surface, with the ramp's own hover in place of Iona's; its hover sits at the theme's OKLab lightness ±0.01, so the ladder keeps its tier |
| Source resolution | the curated map, including prototype-chain leaks; `DEFAULT_BASE` derives a full ramp and sits ≥ ΔE 0.15 from Iona maroon |
| A colour from a logo | maroon and gold, JPEG noise, transparency, two shades of one red, a red either side of hue zero; and `null` for black on white, greys, a speck, nothing |
| Themes agree with the CSS | each ladder equals its CSS block with every step at least 2.2 L*; text, muted text and links at least 4.5:1 on every surface, the state colours up to inputs; edges and hover clear of what they sit on |

### Three bugs this caught that a fixture would not have

**A hover nobody can see.** For very light, high-chroma fills the accent sits
at the lightness ceiling, so "lighten for hover" clamped and produced a hover
*identical to the fill*. 65 colours in the sweep, all yellows and greens near
white. Hover now tries the other direction when the preferred one has no room.

**A distinctness check that could not see.** That bug was originally measured
in contrast ratio, which compresses at both ends: it scored a clearly visible
step between two pale yellows at 1.00 and an invisible one between two
near-blacks at 1.10. Both the module and the test now measure in OKLab
lightness, which is the whole reason the module is in OKLCH.

**A drift check that could not see either.** The Iona comparison first used a
contrast ratio too, and passed `#c02e5e → #9b5364` at "1.01" — two colours can
share a luminance and look nothing alike. It uses ΔE in OKLab now, which
immediately showed the rim drifting 0.087 and led to the chroma boost that
brought it to 0.011.

## fixture-accent.html

The half Node cannot see: that the derived values actually reach `<html>`, that
the stylesheet consumes them, and that every failure path leaves the theme as
it ships.

| Scenario | Expected |
|---|---|
| Curated host | derived ramp on `<html>`, primary button wears `rgb(111, 44, 62)` |
| Unknown host | `DEFAULT_BASE` ramp inline on `<html>` (`--accent-primary: #4a5a8a`), primary button wears `rgb(74, 90, 138)`; its own `--bg-hover` `#2a3249` and `--text-link` `#97aae0`, which a real `<a>` wears as `rgb(151, 170, 224)` |
| Curated host's link | `rgb(223, 147, 163)`: Iona's derived link, ΔE 0.010 from the shipped `#dd93aa` |
| Frame whose own host is in no map, inside a page whose host is | the page's `#6f2c3e`: `blackboardcdn.com` content wears its school's accent |
| `accent.js` absent entirely | `content.js` survives, gate still goes on, CSS defaults stand |

`location` is non-configurable, so rather than mocking the hostname the fixture
registers its own in the curated map — which exercises the real
`baseFor → derive → setProperty` path with nothing stubbed.

**A top-level `const` is a lexical binding, not a property of `window`.** The
first version registered through `win.DarkboardAccent`, which is `undefined`,
so it silently tested the fallback path twice and passed. It reaches the module
through the frame's own `eval` now. `content.js` sees it because content
scripts share one lexical scope — which is exactly how the manifest loads the
two files — but nothing outside that scope can.

## fixture-logo.html

A school's colour, read off its logo. **The markup is invented:** nobody has
recorded where the logo sits on the real page.

```js
await __check()   // { failures: [] }, for each ?case=
```

| `?case=` | Expected |
|---|---|
| `logo`, `svg`, `late`, `changed` | The logo's main colour, stored once, and in the mirror for the next first frame |
| `known`, `off`, `pinned` | Nothing read or stored; the stored colour, indigo, and Iona's maroon |
| `avatar`, `content`, `foreign`, `login` | Indigo: the student's photo, a picture in the page, another site's picture, and a page that is not Ultra's |
| `grey` | Indigo, and remembered as colourless |

## fixture-print.html

With background graphics on, 1.4.1 sent a black page to the printer.

```js
await __probe()   // { failures: [] }, with and without ?off
```

It dispatches `beforeprint` and `afterprint` and checks that the gate, the
inline stream override and the pills are gone in between, including after the
microtask in which the attribute guard would restore the gate and after a
setting changes meanwhile, and back afterwards.

Dispatched events prove the handlers, not Chrome. For that, print the page
(⌘P, **Background graphics** on): the preview must be white, the embedded
frame at the bottom included, and the page dark again once it is closed.
Through Chrome's own PDF path, 99.0% of the page was dark before the change
and 0.4%, the text, after it.

## fixture-welcome.html

The page a first install opens, re-rendered through `srcdoc` like the popup.

```js
await __probe()   // { failures: [] }
```

| Load | Expected |
|---|---|
| default | The button asks Chrome for exactly `https://*.blackboard.com/*`; the address bar goes from white to dark, the button goes away and focus moves to the status |
| `?refuse`, `?throw` | Nothing changes, the text says so, and the button can be pressed again |
| `?held` | Already on: no button, and Chrome is asked for nothing |
| `?width=340` | No sideways scroll |

Every run also checks that all text is at least 4.5:1 and 14px, before and
after the button. Contrast is read once the bar has finished darkening: halfway
through it belongs to neither state.

## fixture-overlay.html

Covers the black screen: every page of Blackboard rendering as a dark sheet
with no content, on one machine, with the extension on.

It never reproduced on the developer's machine, and checking the live DOM
explained why — none of the backdrop selectors in section 10 match anything on
that Blackboard build. The rules were inert there and catastrophic elsewhere.

**Two rules were painting elements that should paint nothing**, and the second
one is the one that actually blacked out the page:

- Section 10 forced eleven backdrop selectors to `rgba(0, 0, 0, 0.65)` plus a
  2px blur, with `!important` and no condition on the panel being open.
  Blackboard keeps its peek backdrop mounted when closed, hidden only by being
  transparent.
- Section 26's `[class*="bb-"]` sweep forces an **opaque** page-black fill, and
  that substring matches Blackboard's own `bb-offcanvas-overlay` and
  `bb-slideout-backdrop`. Sitting late in the file at equal specificity, it beat
  the transparent rules on source order — so fixing section 10 alone moved the
  failure count from 18 to 2 and left the screen just as black.

The fixture models both states of every affected selector. **The closed state
is the whole point**: mounted, full-viewport, and transparent, which is exactly
how a closed backdrop hides itself.

| Check | Expected |
|---|---|
| Ten closed backdrops | paint nothing, blur nothing |
| Three open backdrops | never show Blackboard's pale scrim |
| The heading behind them | still readable against the page |

Against the build before the fix it reports **18 failures**; after, zero. The
two `Overlay__` / `Backdrop__` cases are worth reading in the pre-fix output —
they land on fully opaque `rgb(10, 10, 12)` with no blur at all, which is
precisely "the screen just turns black".

### What the fix gives up

An open panel no longer gets a dimmed scrim behind it. That is a real loss and
a small one: the panel still sits on a dark page, and on every build we can
observe, the scrim was not being drawn anyway. Restoring it safely means
deciding per element whether the backdrop is genuinely open — a question only
the computed style can answer, which is what `enforceStreamDark` in
`content.js` already does for stream rows.

The fixture asserts the open state is *not pale* rather than *is dark*, so it
encodes that trade rather than quietly forbidding it.

## fixture-scrim.html

Covers the fourth instance of one bug: the theme painting an opaque background
onto something that was transparent on purpose. Reported as "opening a modal
turns the whole page behind it black, and with the extension off it does not".

The cause is the universal rule in section 3 of the stylesheet:

```css
html[data-bb-dark] * { background-color: inherit !important; }
```

Every element inherits `body`'s opaque `--bg-primary`, so an element Blackboard
deliberately left transparent becomes an opaque sheet. When it covers the
viewport, the page disappears. Section 3 patches this with a list of names —
`overlay`, `Overlay`, `backdrop`, `Backdrop` — and a scrim called anything else
falls straight through.

Measured on the live site rather than assumed: a fixed, full-viewport,
transparent `div` computes to `rgb(10, 10, 12)` **with no class at all**.
`modal-dialog`, `bb-dialog-container` and `modal-mask` all come out opaque
page-black; `ReactModal__Overlay` comes out `--bg-raised`, because section 10
mistakes it for the dialog. That list has now been patched four times — MUI
backdrops, peek backdrops, the `bb-` sweep, modal scrims — and it cannot
converge, because the theme is being asked to enumerate names it has never
seen.

So `reconcileScrims` in `content.js` decides by measurement instead, the same
way `enforceStreamDark` does for stream rows. Names are still used to *find*
candidates; they are no longer used to decide about them.

| Element | Shape | Expected |
|---|---|---|
| `#closed-scrim` | fixed, full-viewport, empty, `pointer-events: none`, no modal | paints nothing |
| `#open-scrim` | fixed, full-viewport, empty, beside a dialog | dims + blurs |
| `#wrapping-scrim` | fixed, full-viewport, **wraps its own modal** | dims + blurs |
| `#passthrough-scrim` | `pointer-events: none` **while its modal is open** | dims + blurs |
| `#nested-outer` / `#nested-inner` | two full-viewport scrims, same modal | **exactly one** dims |
| `#layer-host` | fixed, full-viewport, carries a **menu**, no modal | paints nothing |
| `#dialog` | the dialog itself | keeps its opaque `--bg-raised` |
| `#app-root` | **absolute**, full-viewport, carries content | never marked at all |

Against the build before the fix it reports **five failures** and the
screenshot is a dialog floating on a solid black page — the reported bug,
reproduced.

### Modality decides, not shape

The first version of this pass judged a candidate by its shape: an element
carrying text was a "layer host" and always cleared. That shipped, fixed the
black screen, and produced a second bug — **the dim never appeared**, because a
scrim that wraps its own dialog carries the dialog's text and was read as a
host. Measured from a screenshot of the live page, the canvas behind an open
modal read `(9, 11, 12)` against a `--bg-primary` of `(10, 10, 12)`: untouched.

So the rule is now modality. An element on an open modal's path **is** that
modal's scrim, whatever it is called, whatever text it carries, whatever it
does with `pointer-events`. `#wrapping-scrim` and `#passthrough-scrim` are the
two ways that went wrong, one per explanation.

What modality does *not* override is `visibility: hidden`, `display: none` and
`opacity: 0`. Those mean the element genuinely is not on screen, and honouring
them is what stops a mounted-but-closed backdrop painting — the bug `4befd52`
fixed, which must not come back.

`#layer-host` is why the host idea existed and why it survives for menus. It is
Fluent UI's `ms-Layer--fixed`, taken from live Blackboard, where menus and
dialogs are portalled into one as a direct child of `body`; on the real page it
measures `rgb(10, 10, 12)` at full viewport. A context menu has no business
dimming the page behind it, so a host holding a *menu* still clears. A host
holding a *modal* does not.

`#nested-outer`/`#nested-inner` guard the other failure mode. Two 0.65 washes
composite to 0.88, which is most of the way back to a black screen, so
candidates are sorted deepest-first and an ancestor of something already dimmed
stands down.

The `#app-root` row guards the last direction. A full-viewport `absolute`
element carrying content is an app shell that happens to be positioned — and it
is an ancestor of any modal rendered inside it, so modality alone would hand it
the dim. A scrim is a layer *over* the page, not the page's own container, so
both the content guard and the modality path require `fixed` unless the element
sits directly beside the modal.

### Why the dim is 0.65 and why there is a blur

Light mode's own scrim measures **45% black** — sampled from a screenshot of
this dialog, where Blackboard's white page renders at `(139, 139, 139)`.

Matching that number does not match the effect. 45% over white removes 116
levels of brightness; 45% over our near-black canvas removes four. What a dark
canvas can still deliver is suppressing the content behind, and 0.65 takes text
from `232` to `81`.

The rest cannot come from darkening at all:

| Dialog vs the backdrop behind it | ratio |
|---|---|
| Light mode, measured | **3.41:1** |
| Dark @ 0.45 | 1.75:1 |
| Dark @ 0.65 | 1.77:1 |
| Dark @ **fully opaque black** | **1.82:1** |

There is no luminance headroom left to spend — the canvas is already near
black. `blur(3px)` is the only lever that does not depend on that headroom,
which is why it is in the design rather than being decoration. It is applied
**only to a scrim confirmed active**; section 10's original sin was blurring
closed ones, which is what made the black screen read as soft blobs rather than
flat black. The fixture asserts blur on every `dim` and its absence on every
`clear`.

One fixture artefact worth knowing: it holds four independent modals open at
once, so its own screenshot stacks four washes and looks far darker than
anything real. The per-element alpha assertions are the check, not the picture.

### prefers-reduced-transparency

A reader who has asked for reduced transparency gets the blur removed and the
wash raised to 0.75 to make up the separation it was carrying — mark
`dim-sharp`. It is deliberately **not** opaque. An earlier draft used 0.92 to
read as a solid surface, which honours the preference more literally and is the
wrong trade: it makes the page behind a modal all but disappear, which is the
thing this pass spent three commits fixing.

That draft also revealed how common the setting is. It is **on for this
project's own author** — `defaults read com.apple.universalaccess
reduceTransparency` returns 1 — who approved the blurred look while running it.
A preference to avoid see-through panels is not a request to lose the page.

The fixture **controls the query rather than reading it**, via
`__setReducedTransparency`. This matters: the host's setting is not neutral
here, so the default-path assertions were silently testing the reduced path and
reporting the wrong flavour as a failure. A fixture that changes meaning with a
system preference is not a test.

The stub also notifies listeners on change, because that is the mechanism that
ships: nothing in the DOM moves when the preference flips, so `content.js`
registers a media-query handler. A fixture that nudged the DOM instead would
exercise a different path than the product does — and the first version did
exactly that, appending and removing a node in one tick, which `resolveRoots`
then discarded as disconnected so no pass ran at all.

### Which way the uncertain cases fall

Something wrongly called inert costs a dim. Something wrongly called active
costs the whole page. Every signal in the pass is therefore a reason to paint
less, and the toggle-off assertions exist because these are inline styles,
which `[data-bb-dark]` does not gate and which would otherwise survive turning
the extension off.

## fixture-calendar.html

Covers two Calendar-page reports: the day markers missing, and hovering the
hour grid washing the whole thing maroon.

### The markers were never missing

The dots are in the DOM the whole time. Blackboard renders a second list,
`ul.days.event-dots`, holding `span.event-dot.course-color-N`. Measured live,
each one computes to `rgb(10, 10, 12)` — exactly `--bg-primary`, the canvas
behind it. Blackboard sets only `background-color` on `.course-color-N` and
section 3's universal `inherit` erases it, so the dots are the right size, in
the right place, painted to match the page.

Today had the same shape of problem: the button carries `date-selected
fc-today` and computed to `rgba(0, 0, 0, 0)`. And the outline circle on all
seven dates is ours, not Blackboard's — section 8 gives every non-primary
button `border: 1px solid var(--border-interactive)`, and Blackboard's
`border-radius: 50%` turns that into a selection ring on every day of the week.

### Why the dots need JavaScript

The colour is knowable but only from a *different element*. Blackboard's
stylesheets are cross-origin, so `cssRules` throws `SecurityError` and the
value cannot be looked up — but the page carries a hidden `li.course-color-N`
legend, and there the same class also sets `border-left-color`, which the theme
does not override. CSS cannot copy a computed value across the DOM, so
`restoreEventDots` in `content.js` reads it there and writes it here.

The fixture models that split exactly: `.course-color-N` sets a background on
the dot and a left border on the legend entry. `#dot-orphan` wears a class with
no carrier and must still come out visible — what the strip communicates is
"something is due", and which course is the smaller half of that.

| Element | Expected |
|---|---|
| `#dot-teal` / `#dot-magenta` / `#dot-yellow` | the carrier's real colour, each ≥3:1 on the page |
| `#dot-orphan` | no carrier — falls back, still ≥3:1 |
| `#day-21` | filled `--accent-primary`, number ≥4.5:1, rim present |
| `#day-20` / `#day-22` | no border, no fill |

The rim on today is load bearing rather than decoration: `--accent-primary`
does not clear 3:1 against the page on its own, which is the whole reason
`accent.js` derives an edge.

### The hover flood

FullCalendar nests tables. Walking up from an hour slot on the live page finds
a `tr` that is **1195×420 — one row wrapping the entire visible grid**. Section
23's `tr:hover` had no `:has()` guard, unlike the substring row selectors
directly beneath it whose comment describes this exact failure, so that outer
row matched and `--bg-hover` flooded the whole subtree.

`:focus-within` had the same gap and is worse: focus propagates to every
ancestor, so the flood *persists* rather than following the pointer.

Both are now guarded. On top of that, FullCalendar's rows do not hover at all —
its slats are layout scaffolding, not records, and a maroon band chasing the
pointer down an hour grid is wrong at any width.

`#grade-row` is the control. The guard narrows a real feature, and a gradebook
row that stopped lighting up is the likeliest regression, so it is asserted
rather than assumed.

### Driving a real hover

`:hover` cannot be synthesised — `dispatchEvent` does not produce it. These
assertions use the Browser pane's `computer` `hover` action and then read the
computed style, and two things about that are worth knowing.

**Do not read through `__restyleTree`.** It settles a node by removing and
reinserting it, which takes the pointer off the element and cancels the hover.
The first version of these assertions did, reported every row as unhovered, and
would have passed against the broken build.

**Calibrate with two points, not one.** The pane's coordinate frame is *scaled*
relative to the page — 1.08 here, not an offset. A single-sample offset model
put the pointer on a neighbouring element, which reported a flooded row as
clean and a hovering row as inert. `__calibrate` solves
`client = screenshot * k + c` from two samples, and `__checkHover` asserts what
the pointer actually landed on before trusting anything it measured.

## restyle.js

Forces a genuine style resolution on an element before it is measured, which
a hidden tab otherwise defers. See **A note on visibility** for the symptom;
it is the one that makes assertions pass for the wrong reason rather than
fail, so it is worth knowing by sight.

```js
__restyle(el)       // re-insert in place — same identity, same position
__restyleTree(el)   // settle the whole subtree, for inherited properties
__computed(el, 'color')
```

Re-inserting a node is what forces it. Toggling `display` is not enough for
an inherited property, because the ancestor it descends from is never
dirtied.

## contrast.js

Shared WCAG luminance and contrast helper, loaded by the fixtures that assert
accessibility thresholds. Ratios are computed from whatever the page actually
renders, so the assertions keep their meaning if the palette is retuned.

## A note on caching

Every fixture loads the files under test — `dark-mode.css`, `content.js`,
`accent.js`, `popup.html` — with a timestamp query, because
`python3 -m http.server` lets the browser cache them and you would otherwise
be testing a stale copy without any sign that anything was wrong. That covers
the assets only; see **A note on fixture HTML caching** for the page itself.
