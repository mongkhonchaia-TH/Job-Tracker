# Job-Tracker

A work-order and team-chat web app for event-booth electrical staff. Counter staff create jobs, Electrical staff accept
and close them, and everyone chats in real time. Real staff use it all day on Android phones, iPhones and computers,
often on several devices at once. The owner is Thai and not a programmer.

- **Live site**: GitHub Pages from `main`. Anything pushed to `main` reaches every user's phone.
- **Backend**: Supabase project `cptxntlllvexgywlteqi` (Free plan), tables `jobs`, `chat_messages`, `online_users`
  and `system_alerts`, and photos in Storage bucket `job-media`.
- **Code**: the whole app is `index.html` (HTML + inline JS), styled by a prebuilt `tailwind.css`.

## Before changing anything

Use the project skill **`job-tracker-web`** (`.claude/skills/job-tracker-web/SKILL.md`) for any change to the page. It
holds the workflow and the test scripts. Before a change to sync, photos, reset, SQL or the service worker, read
`.claude/skills/job-tracker-web/references/architecture.md`. Before building UI from a Figma design (or restyling),
read `.claude/skills/job-tracker-web/references/design-system.md`: tokens, classes, icons and assets.

## Workflow in short

1. Work on a development branch, never directly on `main`.
2. If you add or change Tailwind classes, rebuild the CSS with
   `bash .claude/skills/job-tracker-web/scripts/build-css.sh`. Class names must appear as whole strings in
   `index.html`.
3. Run the checks below. All of them must pass before you commit.

   | What | Command (scripts are in `.claude/skills/job-tracker-web/scripts/`) |
   |---|---|
   | Phones | `node mobile-check.js index.html <screenshot-dir>` |
   | Computer layout | `node desktop-diff.js` (compares with `HEAD`) |
   | Behaviour | `bash run-tests.sh`: about 100 checks against an in-memory Supabase, takes about 5 minutes |
   | Speed | `node perf.js` (20 jobs should reach the other device in well under 0.5 s) |
   | Memory | `node soak.js` (heap and DOM must stay flat) |
   | Quota use | `node usage.js` (idle devices should get about 0 realtime messages and download about 1 KB a minute) |

4. Commit and push the branch. **Ask the owner before merging to `main`**: "ให้รวมเข้า main ให้เว็บจริงอัปเดตเลยไหมครับ?"
5. Report to the owner in Thai, briefly and plainly.

## Never

- Never write test data to the real Supabase project.
- Never run `reset_all_workspace_data` against the real Supabase project.
- Use the tests' mock for both of the above. Read-only queries on the real project are fine.
- Never put the reset PIN or a service-role key in the page. The page only has the public publishable key.
- Never push to `main` without the owner's go-ahead for that change.
- Never broadcast photo data over realtime. Send links, or a lightweight copy and then `*_media_ready`.

## Things that have bitten before

- Off-screen job cards use `content-visibility:auto`, so their positions and heights are estimates.
  - Don't read layout (`scrollHeight`, `getBoundingClientRect`) of every card while rendering. It froze the app for
    about 2 s with 150 jobs.
  - To jump to a card, re-aim until it stops moving (`scrollJobCardIntoView`).
- A job or chat message can reach other devices live before it is in the database, because the sender is still
  uploading the photo.
  - The 12-second background check must not remove these. See `recentJobArrivals` and `recentChatArrivals`.
- A photo that was already uploaded is reused from a cache. A test that needs a real upload must use a new image.
- **Free-plan limits:**
  - Database: 500 MB.
  - Storage: 1 GB, which is about 5,000 photos at about 200 KB each.
  - Egress: 5 GB uncached plus 5 GB cached per month.
  - Realtime: 2 million messages per month and 200 connections at once.
  - Every open device runs a background check every 12 s, so polling cost is multiplied by the number of devices.
    - The check first asks only "how many + latest" (`pollJobsIfChanged`, `pollChatIfChanged`) and downloads the
      list only when that differs from the device, plus a full check every 3 minutes.
    - Online status is written every 30 s. No device subscribes to `online_users` changes, because that would be
      devices × devices realtime messages. Live join and leave come from presence.
    - Before this design, 5 idle devices used about 3.7 million realtime messages and 3.7 GB a month. Run `usage.js`
      after any change to polling, heartbeats or subscriptions.

## Floor-plan pits (หลุม)

When the owner talks about pits (หลุม) such as `4D2`, about an event floor plan (แปลน), or about equipment symbols
(สัญลักษณ์อุปกรณ์, CE, sockets, spotlights, breakers such as `15/s`), read `docs/floor-plan-holes.md`. It has:

- the confirmed pit naming (lines A–W, rows 1–17, 4 sub-pits) and the Hall 5–6 table;
- the owner's complete equipment-symbol list. The original sheet is `docs/cad/symbol-legend.pdf`.
- how to read the ELE Summary order sheet (.xls) and which symbol each column becomes.
- the owner's drawing rules for mains: one label per main, lines from pits, Socket 15Amp, 24-hour sockets by the
  colour of their symbol, green NCC mains per STD group, dark-green symbols, a red frame and name for a booth with an
  installation drawing, and mains inside the booth or else in the aisle in front of it; green 24-hour sockets one main per island of up to 3,
  `+Set` only under a blue Power main of the same size (never Lighting; a Set with only a same-size Lighting main: ask the owner each new event), the PDF: one A3 page, filled, vector so it is sharp when zoomed, no red page frames, at most 5 mains and 200 A per sub-pit, main lines off the booth grid lines, bigger water symbols, a symbol for each 5A 24-hour socket,
  a main only up a pit inside its own booth (outside only if the booth has none), no pit behind a hall partition (line L at TCF x R: a 30/T main distribution cabinet instead), a green 15/s for a raw-space (R) booth with our equipment (30/s with more than 3 plugs; a blank status without STD items counts as R), items exactly as the ELE list gives them (a note in another cell does not change them).
  Every plan that comes with an ELE Excel: the Excel is the source of truth (the equipment drawn comes only from the table sent with that plan, every time), apply every rule, check in detail, and wherever the table is unclear or no rule covers it, ask the owner first. The tools are in `docs/cad/tools/` (`draw_ele.py`, then `check_ele.py` must print `problems 0`).

## Helper models

The owner wants a team with Claude as the lead (2026-12-19). Gemini works now:
`python docs/cad/tools/ask_gemini.py [--chat CHAT.json] "message"`, always **Gemini Helium** (`gemini-helium`) with
thinking level **high** (the owner's standing choice; never another model). How every task is split:

1. Claude leads: splits the task and sends Gemini its part.
2. While working, Claude and Gemini work together, exchange views and talk it through (`--chat` keeps the
   discussion), and help each other do and check the work.
3. When the work is nearly done, both check it if possible; Claude's check is always the last one and the most
   detailed, because Claude is the lead. Gemini's points are checked against the files before they are used.
4. Tell the owner which of Gemini's points were right and which were wrong.

Never put a key in a file or ask for it in chat; never send the ELE sheet (customer names) without the owner's OK.
ChatGPT is not set up yet: the saved key for `api.openai.com` is not a real key (the owner still has to create one
and add credit).

## Talking with the owner

- Reply in Thai, in plain words, with short steps they can follow (exact SQL to paste in the Supabase SQL Editor, where
  to click).
- Check work thoroughly before answering.
- Fix exactly what was asked. Mention anything else you noticed separately; don't change it silently.
