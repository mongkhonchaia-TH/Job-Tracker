# Design-system rules (for bringing Figma designs into Job-Tracker)

Read this before turning a Figma frame into code for this app. A Figma MCP result (`get_design_context`) is a **reference**:
it usually arrives as React + Tailwind. This app has no React, no components, no bundler. Rewrite the reference into the
patterns below. Never add a framework, a build step or a CDN script to the page.

All other rules in `CLAUDE.md` and `SKILL.md` still apply (phone check, desktop diff, tests, owner's go-ahead for `main`).

## 1. Project structure

| Path | What it is |
|---|---|
| `index.html` | The whole app: `<head>` styles, all HTML, one big inline `<script>` (about 9,300 lines). |
| `tailwind.css` | Prebuilt, minified Tailwind 3.4.19. Generated: never edit by hand. |
| `tailwind/tailwind.config.js` | Tailwind theme (colour palette). `content: ['./index.html']`. |
| `tailwind/input.css` | Just `@tailwind base; components; utilities;`. |
| `booth3d.js` | Canvas 2D "3D booth plan" in the header (`window.JTBooth3D`). The login screen has a crew badge instead. |
| `line-parse.js` | Reads jobs shared from LINE (no UI). |
| `vendor/motion.js` | Motion (animation library), self-hosted. Used through `jtMotion()`. |
| `fonts/` | Self-hosted IBM Plex Sans Thai and IBM Plex Mono (`woff2`, split into Thai and Latin ranges). |
| `icons/` | App icons only (favicon, apple-touch, 192/512 PNG, `icon.svg`). |
| `stickers/` | Team-chat stickers (`<id>.svg`). |
| `manifest.webmanifest`, `sw.js` | Installable app plus offline shell cache. |
| `supabase-setup.sql`, `supabase/` | Database and Edge Functions. Not UI. |

Features are not split into files. Each feature is a block of HTML in `index.html` (popups are `<div id="…Modal">`)
plus functions in the inline script that build HTML strings (`buildJobCardHtml`, `renderJobs`, `renderChatMessages`, …).

## 2. Frameworks, styling and build

- **No UI framework.** Plain DOM: template strings → `innerHTML` / `<template>`, keyed by `data-job-card` and similar
  attributes. Cards are only rebuilt when their content signature changes (`jobContentSig`). Keep that approach for
  lists.
- **Tailwind utilities** in the markup and in the JS template strings, plus **hand-written CSS** in two `<style>`
  blocks in `<head>`:
  - the first block, before `tailwind.css`, holds fonts, tokens and base components (`.glass-*`, `.ios-*`);
  - the second block, after `tailwind.css`, holds the night/day theme overrides and the login screen (`.jt-*`), and
    must win over Tailwind.
- **Build:** `bash .claude/skills/job-tracker-web/scripts/build-css.sh` after adding or changing any Tailwind class.
  A GitHub Action also rebuilds it on `main`. Commit `tailwind.css` with `index.html`.
- **Class names must be complete strings** in `index.html` (the build scans the text):

```js
// ✅ found by the build
const cls = done ? 'bg-emerald-600 text-white' : 'bg-tint-50 text-tint-700';
// ❌ never generated: the build cannot see it
const cls = `bg-${color}-600`;
```

- Arbitrary values are used and fine (`text-[13px]`, `rounded-[16px]`, `bg-[#EEF1F6]`, `sm:w-[360px]`), but prefer a
  token from section 3 when one fits.

## 3. Design tokens

Tokens live in **two places**. Use them instead of copying hex values from Figma.

### a) CSS custom properties (`index.html`, `:root` in the first `<style>`)

```css
/* night: login screen and header */
--night: #05070C; --night-2: #0B1220; --night-line: rgba(255,255,255,.09);
--on-night: #E8ECF2; --on-night-muted: #9AA4B2;
/* day: content */
--bg: #F3F5F9; --card: #ffffff; --ink: #0E1526; --ink-muted: #5A6578; --hair: #E3E7EE;
--text: #0E1526; --muted: #5A6578; --border: #E3E7EE; --separator: rgba(14,21,38,.12);
--input-bg: #EEF1F6; --input-text: #0E1526;
--shadow-glass: 0 1px 2px rgba(14,21,38,.06), 0 10px 28px -14px rgba(14,21,38,.22);
/* brand and status */
--tint: #1D5FE0; --primary-soft: #E8EFFE; --primary-ink: #1747B5; --route: #FF5A3C;
--late: #E2541E; --late-soft: #FDECE5; --late-ink: #B43A0E;   /* overdue */
--wait: #B76E00; --wait-soft: #FFF4E0; --wait-ink: #8A5300;   /* waiting / รอรับใบงาน */
--done: #128050; --done-soft: #E3F5EC; --done-ink: #0E6B41;   /* done / งานเสร็จแล้ว */
/* radius */
--r-sm: 10px; --r-md: 14px; --r-lg: 20px; --r-xl: 26px;
/* numbers */
--mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
```

### b) Tailwind palette (`tailwind/tailwind.config.js`)

`tint-50 … tint-950` is the brand blue (`tint-600` = `#1D5FE0`, white text on it is 5.6:1). Tailwind's `emerald`,
`amber`, `orange`, `rose`/`red`, `yellow-400`, `cyan` and `blue` are **overridden** with the app's own shades (500–700).
Everything else (`slate`, `white`, …) is stock Tailwind.

**Colour meaning is fixed. Don't reuse a status colour for decoration:**

| Meaning | Colour |
|---|---|
| Primary action, links, my chat bubble | `tint-600` / `--tint` |
| Done | green `--done`, `emerald-*` |
| Waiting / to accept | amber `--wait`, `amber-*` |
| Late (over 30 min) | orange `--late`, `orange-*` |
| Cancelled / error / destructive | red `rose-*` / `red-*` |

Category colours per job come from `getCategoryColorStyle(job)` / `getBaseCategoryPalette(category)` in the script
(left rail, badge, card tint). Extend those functions rather than hard-coding colours in a card.
On phones every card has a filled label with the job type (`.ph-cat`: general = orange outline, urgent = red, extra =
cyan, change = blue, appointment = yellow). The filter dots and the picked type in Counter's form use the same colours.
Staff sort jobs by these colours, so a new look must keep all five.

### Typography

- One family everywhere: `* { font-family: 'IBM Plex Sans Thai', -apple-system, … }` at weights 400, 500, 600 and 700
  (only these files exist). Thai is the main language: keep Thai line height comfortable (`leading-snug` or more) and
  don't use weights that aren't loaded.
- Numbers, times, booth codes and counters: `.jt-mono` or `.tabular-nums` (→ `var(--mono)`, tabular figures).
  Mono exists at 500 and 600 only.
- `body` has `letter-spacing: -0.01em`. Common sizes: `text-[13px]` chat text, `text-[10px]`/`text-xs` meta,
  `text-sm` on most controls.
- Map a Figma font to these. Never add Google Fonts or a font CDN. A new weight means adding a `woff2` to `fonts/`,
  an `@font-face` and a `sw.js` `SHELL_FILES` entry.

### Spacing and radius

Tailwind's 4 px scale (`p-3`, `gap-2`, …). Cards use `--r-lg` (20 px), popups 14–20 px, chips and pills 10–14 px,
avatars `rounded-full`. Prefer Tailwind steps over Figma's odd pixel values when the difference is 1–2 px.

## 4. Components and patterns

Components are **CSS classes plus HTML-building functions**. There is no Storybook. The living reference is the page
itself: `scripts/mobile-check.js <dir>` saves screenshots of every popup on four phones.

| Pattern | Use |
|---|---|
| `.glass-panel` | White card surface with `--shadow-glass` |
| `.glass-sub` | Subtle tinted inner area |
| `.glass-input` | Text fields and selects (`--input-bg`, no border) |
| `.glass-header` | Frosted top bar (`backdrop-filter`) |
| `.glass-ticket-card` | Job card. Has `content-visibility:auto`, `.is-late` ring. Built by `buildJobCardHtml(j, ctx)` |
| `.jt-chips` + `.jt-pill` + `.glass-category-tile` | Segmented filter with a sliding white pill |
| `.ios-sheet` popup | `<div id="xxxModal" class="hidden ios-sheet fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">` with one panel child. On phones (< 640 px) it becomes a bottom sheet with a grab handle automatically |
| `.ios-alert` | Centred alert popup (`z-50`) |
| `.ios-banner` | Dark in-app notification banner inside `#toastContainer` |
| `#mobileTabBar` | Frosted bottom tab bar on phones. `.is-active` uses `--tint` |
| `.jt-*` | Login screen, night header, motion helpers |

Rules for new UI:

- **Popup**: copy an existing `…Modal` block. Keep `id` ending in `Modal` (the phone check finds popups that way). Keep
  it scrollable. Open by removing `hidden`, close with `closeModal(id)`.
- **Layers**: popups `z-40`, alerts and notifications `z-50`, team-chat bar `z-[35]`, celebration `z-60`. A Figma
  overlay must fit these.
- **Any user text in HTML strings goes through `escapeHtml()`**. Image URLs go through `safeMediaSrc()` /
  `safeImgSrc()`.
- **Buttons**: pressed state is global (`button:active { opacity:.6 }`). Primary = `bg-tint-600 text-white`; on phones,
  buttons in a row need `shrink-0` and inputs need `min-w-0`.
- **Motion**: use `jtMotion()` (Motion) or `jtAnim(el, keyframes, opts)` (Web Animations). Both do nothing when
  `prefers-reduced-motion` is set (`JT_REDUCE`). CSS animations need a matching `@media (prefers-reduced-motion: reduce)`
  rule. Decorative animation must not run while lists are first being built (see `queueHeroGlobeStart`).
- **Site-wide motion** (`jtWatchPopups`, `jtWatchPress`, `jtDeskPill`, `jtSlideIn`):
  - Popups (`div.fixed.inset-0[id$="Modal"]`) animate in and out by watching their `hidden` class, so code keeps
    opening and closing them with `classList` or `closeModal()`.
  - While a popup closes, it keeps `hidden` and gets `.jt-closing` for about 0.25 s. It stays visible, clicks pass
    through it, and scripts already treat it as closed.
  - Buttons and `.di-row` shrink slightly while pressed.
  - On computers, the left menu's white highlight (`.dn-pill`) slides to the selected button, and the middle column
    slides in when you switch jobs or open the team chat.
  - Popup contents flow in piece by piece (`jtStagger`). The send buttons (`button[aria-label="ส่ง"]`) fling
    their arrow up.
  - Computer list (`renderDeskIndex`):
    - Changing the filter makes the rows flow in.
    - A job that arrives after the first 2.5 s slides down with a blue highlight.
    - A status change pops the row's tag (`jtPop`).
  - Computer right column (`jtDeskInfoNumbers`): the overview numbers run to their new values and the bar stretches.
  - Unread chat badges pop when the count goes up.
  - After login, the computer menu and columns stagger in.
  - Hovering lifts buttons slightly and grows the round avatars a little. Online dots send out a soft ripple.
  - All of it is skipped under reduced motion. It never reads the layout of job cards.
- **Motion everywhere (round 3)**, for phones, iPhones and computers:
  - `JT_REDUCE` follows the system "reduce motion" setting live, without a reload. Check it inside handlers; don't
    cache it at startup.
  - Exits: `jtExit(el, keyframes, ms)` plays an exit and adds `.jt-exiting`, which keeps a `hidden` element showing
    with clicks off until it ends. `jtCancelExit(el)` stops it when the element reopens. State changes at once: the
    code hides the element first, and the motion follows. Used by the phone team chat and the sticker tray.
  - Login: the field label turns blue and nudges right on focus (`.fi .jt-f`), a picked avatar pops, and an empty
    name shakes the card. The rest of the login is the crew badge below.
  - Phone tab bar: `jtSyncTabs()` slides a soft pill (`.jt-tabpill`) to the active tab. The order is: settings open,
    summary open, chat open, composer in use, else list. It uses the tab's index, never its position. On iPhone,
    tapping a button inside the composer doesn't count as leaving it (`jtWatchComposerFocus`).
  - Composer: a white thumb slides between text and photo mode (`#modeSeg .jt-seg-thumb`, `jtSegThumb()` reads one
    button). A picked category pops. Sending empty shakes the field (`jtShake`). A sent job shows a check mark on the
    button for 0.7 s (`.jt-done`); new photos make it clear at once. "New job" on phones pulses a blue ring made with
    `box-shadow`, because older iPhones draw `outline` with square corners.
  - New photo thumbnails pop in (`jtPopNewThumbs`). Photos from the web fade in the first time each URL loads
    (`jtWatchImageLoads`, remembers up to 600 URLs and forgets the oldest first).
  - Full-screen photo (`jtLightboxIn`): zooms out of the tapped thumbnail when the shapes are within 15%, otherwise it
    grows in the middle. Only the backdrop colour fades. A newer open cancels an older one that is still waiting
    (`jtLbSeq`).
  - Close-job steppers nudge the number up or down (`jtNudgeNum`). A new material row fades in.
  - Phone list: when the filter changes or the search is cleared, the top 6 cards flow in (`jtListViewChanged`). It
    never runs per keystroke or during the first skeleton reveal. The empty state fades in once.
  - Not used on purpose: cards revealing as you scroll. They would lag behind the thumb in a tool used all day.
- **Opening intro** (`#jtIntro`, `jtPlayIntro`), about 5.4 s on `#05070C`:
  - Sequence: the words "ทุกงาน เริ่มจากใบงานเดียว", then a greeting with a prompt bar typing "บูธ A12 ปลั๊กไฟไม่ติด", then
    the reply "ส่งถึงทีมช่างแล้ว" with the three status chips, then the wordmark "ระบบรับ-ปิดใบงาน". Our own blue spark
    links the steps. It uses no other company's logo or name.
  - An inline script right after `<body>` decides before first paint and adds `jt-intro-on` to `<html>`. It plays at most
    once a day per device (`jt_intro_day`, the phone's own date).
  - It doesn't play for reduced motion, data saver, `navigator.webdriver` (so tests never see it), a hidden tab, or any
    URL query (deep links, LINE, share). `?intro=1` forces it for previews and doesn't record the day.
  - Any tap, the "ข้าม" button or a non-modifier key skips it. So does hiding the tab, turning on reduced motion, or a
    width change (rotation). The cover keeps catching taps while it fades, so nothing behind it is clicked.
  - While it plays, the login entrance and both 3D scenes wait (`jtIntroBusy`, `jtIntroOnDone`). Data still loads
    underneath.
  - The chips use the app's real status names and dot colours. Keep them in step if those change.
  - Thai text is typed in whole letter clusters (`JI_PROMPT`, `JI_REPLY`), so no vowel or tone mark ever shows alone.
- **Login: crew badge on a lanyard** (`#loginScreen`):
  - Layout: computers and tablets wider than 859 px put the badge on the left and the login box on the right
    (`.jt-login-main` grid). Narrower screens stack the top bar, the badge and the box. `jtBadgeFit()` scales the badge
    (`--bs`) and its strap (`--strap`) to the space left, down to 0.36 on an iPhone SE.
  - The badge mirrors the form live (`jtLoginSync()`): name and first letter (Thai clusters kept whole with
    `Intl.Segmenter`), photo, group, today's date and a clock that ticks only while the login is on screen. Colours
    follow the group through `data-role` on `#loginScreen` (`--role`, `--role-rgb`, `--role-ink`). No `color-mix` and no
    `:has()`, for older iPhones.
  - Groups are three buttons (`#loginRoleTiles .jt-tile`) with a sliding thumb. The real `<select id="loginRole">` stays
    for the code and the tests, hidden from screen readers. Setting it fires `change` and the buttons follow.
  - Two states on `#loginCard`: `is-pass` ("ยินดีต้อนรับกลับ" with the remembered person, the login button and
    "ไม่ใช่ฉัน · เปลี่ยนผู้ใช้") and the form. After switching, "← กลับไปใช้ <ชื่อ>" returns to the pass and
    "ลืมชื่อในเครื่องนี้" forgets the person. A new person's photo never replaces the remembered person's photo.
  - Swing (`jtBadge`): a small spring, at most ±12°. Drag or tap the badge; typing and changing group nudge it. It
    integrates real time in 1/60 s steps, so it settles in the same time on slow screens, and stops drawing at rest.
    Touch uses `touch-action: pan-y`; `pointercancel` and `lostpointercapture` count as letting go.
  - Sign-in (`leaveLoginScreen`, about 1.6 s): the app is ready underneath at once and the login stops taking taps
    (`inert`). The badge turns over (0–0.3 s), a scan line runs (0.26 s), "เข้าเวรแล้ว" is stamped (0.54 s), the badge
    flies up (0.8 s), then the login hides and everything is reset. WebKit ignores `backface-visibility` here, so the
    faces swap with a delayed `visibility` change. Logging out mid-exit (`cancelLoginTransition`) restores the page.
  - Reduced motion: no swing, no flip; the login closes at once.
  - Tests: `test18.js` (run it in WebKit too: `JT_ENGINE=webkit bash run-tests.sh test18.js`).

## 5. Icons

- **Inline SVG, no icon library or sprite.** Lucide-style line icons, written straight into the markup or template
  string:

```html
<svg class="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
     stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/></svg>
```

- Conventions: `viewBox="0 0 24 24"`, `stroke="currentColor"` (colour comes from the text colour), stroke width 2
  (2.2 for small emphasised icons), size 15–20 px via `width`/`height`, `aria-hidden="true"` with a visible text label
  next to it, and `class="shrink-0"`.
- From Figma: export the vector path and fit it to this template. Don't import an icon package. Don't use emoji where
  the page uses an SVG.
- Brand marks (LINE) are inline SVGs with their own fills. App icons are in `icons/`. Stickers are `stickers/<id>.svg`,
  listed in `STICKERS` in the script (id + Thai caption).

## 6. Assets

- **Static assets are files in the repo**, served by GitHub Pages with relative paths (`fonts/…`, `stickers/…`,
  `icons/…`). Add new shell assets to `SHELL_FILES` in `sw.js` and bump `VERSION` there when the list changes.
- **No CDN in normal use.** supabase-js 2.120.0 is `vendor/supabase.js` (MIT, `vendor/supabase-LICENSE.md`); only if
  that file fails to load does an `onerror` fetch the same version from jsDelivr. `tailwind.css` likewise falls back
  to the Tailwind CDN. Don't add more CDNs.
- **Photos taken by staff** are compressed in the browser (`compressImage(file, maxWidth, quality, …)`, JPEG) and
  stored in the Supabase Storage bucket `job-media`. Rows keep links. Never put photo data in realtime broadcasts
  (see `CLAUDE.md`).
- Images in lists use `loading="lazy" decoding="async"`. Thumbnails are `w-16 h-16 object-cover rounded-xl`.
- Large decorative bitmaps from Figma are not welcome: the header art is drawn on a canvas by `booth3d.js` and the login badge is plain HTML and CSS.
  Prefer CSS gradients or SVG and keep each asset small. Staff use phones on mobile data all day.

## 7. Responsive approach

- **Phone first.** Tailwind's `sm:` (640 px) is the main breakpoint. `lg:` and `xl:` are rare.
- Hand-written media queries in `<head>`: `max-width: 639px` (bottom sheets, chat above the tab bar),
  `min-width: 640px`, `min-width: 1280px` (team chat becomes a right-hand column), `1280–1599px`, `pointer: coarse`,
  `print`, `prefers-reduced-motion`.
- Always respect safe areas: `env(safe-area-inset-bottom)` / `-top` on fixed bars, sheets and toasts.
- The viewport sets `maximum-scale=1, user-scalable=no`. Don't remove it: it stops iPhone Safari from zooming into
  small text fields.
- A Figma design is usually drawn at one width. Build it for 375–390 px portrait first, then check landscape and
  1280 px. `mobile-check.js` (iPhone SE/13, Pixel 7, Galaxy S9+ landscape) must pass, and `desktop-diff.js` must
  list only intended changes.

## 8. Phone look (phones and tablets, up to 1279 px)

The work page on phones continues the opening scene ("ฉากเปิดไม่จบ", design 6, chosen by the owner). The computer page
wears the same night look on its own 3-column layout (see "Computer page" below). The login page keeps its own look and
must not change with it.

- **Where**: CSS in `<style id="phoneLook">`. Rules inside `@media (max-width: 1279px)` are for phones and tablets only.
  Rules outside it are **shared by every screen width**: colours, background, light, loading boxes, new-job form, team
  chat and all popups. After changing a shared rule, look at both a phone and a computer. JS in the "มือถือ" section
  (names start with `ph`), plus branches on `isDeskLayout()` in the shared renderers.
- **Tokens**: `--ph-night` page, `--ph-panel` cards and popups, `--ph-text` / `--ph-soft` / `--ph-muted` text,
  `--ph-glass` and `--ph-edge` glass, `--ph-wait` / `--ph-doing` / `--ph-late` / `--ph-done` / `--ph-off` status colours,
  `--ph-grad` the blue-violet headline gradient. Main button blue is `#1D5FE0`, closing/LINE green `#0F8453 → #0A7449`.
- **Parts**:
  - `phLight`: one small WebGL canvas behind the page. It moves only for a while after something happens
    (`wake(ms)`), then stops drawing. Phones under about 20 frames a second keep a still picture; without WebGL a CSS
    gradient shows.
  - `phFly` / `phRing`: the single spark. Never two at once. It flies below popups (z 39); only the arrival from the
    opening scene uses `top: true`. Its canvas takes its size in px from `innerHeight`, not `100vh`, which is taller than
    the visible page while a phone shows its address bar.
  - `renderHeroToday`: greeting, headline ("เหลืออีก N ใบ"), and the progress line with one dot per open job. Until the
    first load is done it says "กำลังโหลดใบงาน", never "no jobs".
  - `buildPhoneCardHtml`: the job card (status light `[data-rail]`, big booth number, chat, buttons by role). A late job
    has a red frame and a filled red label, also while someone is working on it. The booth number is fitted to the room
    left beside the status (`cqw` × `phBoothEm`, the width of its letters), 20 px at the smallest; longer ones wrap
    (`.is-long`). The time under the status wraps at 124 px.
  - `phSparkToCard`: accept/close. A closed job moves to the end of the list, so `phBoothSpot` notes where its number was
    before the list is redrawn and `phSparkAway` flies from there to the progress line.
  - `phFinale`: the last open job was just closed (not: a list of old closed jobs was loaded), at most once a minute and
    only near the top of the page; further down the card's own spark plays. `phEnter` / `phStop`: arriving, and leaving half-way.
    `phFollowScroll` fades the greeting with the scroll position; call it whenever the page is shown again.
    `phEntering()` is true while the entrance plays; the overdue alert waits for it (not on a hidden page).
- **Rules**:
  - No sibling or position selectors (`~`, `+`, `:nth-child`) on `#jobsList > …`. One changed card then restyles the
    whole list (about 60 ms on a slow phone with 150 jobs). Mark the element from JS instead, as `phSwipeHint` does.
  - Measure a card one frame after rendering, not right after (`phStatusSpark`).
  - Letter spacing is 0. Squeezed spacing makes tone marks overlap vowels on iPhones. The login page keeps its older
    spacing: with 0 it becomes 5 px wider than an iPhone 13.
  - Text contrast at least 4.5:1, buttons at least 44 px (40 px inside popups). `test24.js` measures both. Exception: the
    ✕ on a photo thumbnail is 26-28 px in the corner, so that tapping the photo opens it instead of deleting it.
  - Counter's buttons stay in the order แก้ไข, ตามงาน, ยกเลิก: "ตามงาน" rings phones, so nobody may hit it out of habit.
  - Everything stands still with `prefers-reduced-motion` and on a hidden page (`phCalm()`).

### Computer page (1280 px and up)

- **Where**: the layout (menu, 3 columns, dial, list rows, job sheet) and the `--dk-*` colours are in the "จอคอม 3 คอลัมน์"
  block; colours, light and shapes of each part are in `<style id="deskNight">`, which comes last.
- **Light**: the same `phLight` canvas at half strength. It moves for 6 s when the page opens and then rests; it does not
  react to jobs or scrolling. `phLight.dim(1)` removes the inline opacity a phone width leaves behind.
- **Job sheet**: `--lamp` is the status colour glowing in the top-left corner (`--sheet`, plain panel colour without
  `color-mix`). The sheet's header is sticky and must stay opaque, or a long job's text shows through the booth number.
  A late job glows inside its frame (`inset` shadows on `.job-slot::before`), because `.job-slot` clips anything outside.
- **Booth number**: 46 px, smaller for long names. `--n` (number of letters, set in `buildJobCardHtml`) drives the size.
  Under 860 px of height the sheet is tighter, so the chat box stays as reachable as before.
- **Mouse**: a computer has hover, so every new button needs a dark `:hover` that comes after its normal rule. Tailwind's
  `hover:bg-tint-50/100` and `hover:text-slate-900` are made for a light page.
- **Easy to forget**: states you rarely see (offline badge, a drawing whose booth is a guess, an empty list, a new row
  sliding in). `test30.js` measures every text against the pixels really behind it, also in these states.

## 9. Figma → code checklist

1. Get the frame (`get_design_context` + `get_screenshot`). Treat the React/Tailwind output as a sketch.
2. Replace every hex colour with a token (section 3), font with IBM Plex Sans Thai / Mono, and icons with the inline-SVG
   template.
3. Put the markup into `index.html`: static parts in the HTML, repeated parts in a `build…Html()` function with
   `escapeHtml`.
4. Reuse `.glass-*` / `.ios-*` classes. New shared CSS goes in the right `<style>` block, prefixed `jt-`.
5. Run `build-css.sh` if you added Tailwind classes, then all the checks in `CLAUDE.md`.
6. Keep labels in Thai, matching the page's existing words (ใบงาน, บูธ, ปิดงาน, …).
