# Job-Tracker

A work-order and team-chat web app for event-booth electrical staff. Counter staff create jobs, Electrical staff accept
and close them, and everyone chats in real time. Real staff use it all day on Android phones, iPhones and computers,
often on several devices at once. The owner is Thai and not a programmer.

- **Live site**: GitHub Pages from `main`. Anything pushed to `main` reaches every user's phone.
- **Backend**: Supabase project `cptxntlllvexgywlteqi` (Free plan), tables `jobs`, `chat_messages`, `online_users`,
  `system_alerts`, `chat_reads` (who has read which chat) and `event_plans` (this event's booths for the 3D hall, and the
  list of booth drawings), and photos in Storage bucket `job-media`.
- **Code**: the app is `index.html` (HTML + inline JS), styled by a prebuilt `tailwind.css`. The 3D hall is a separate
  page in `hall/`, loaded only when its button is pressed (see "3D hall" in `references/architecture.md`).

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
3. After any change to `index.html` or `hall/`, stamp the version with
   `bash .claude/skills/job-tracker-web/scripts/stamp-version.sh` (writes `<meta name="jt-build">` and `version.txt`;
   phones that keep the app open show "มีเวอร์ชันใหม่" when `version.txt` changes). `test19.js` fails if you forget.
4. Run the checks below. All of them must pass before you commit.

   | What | Command (scripts are in `.claude/skills/job-tracker-web/scripts/`) |
   |---|---|
   | Phones | `node mobile-check.js index.html <screenshot-dir>` |
   | Computer layout | `node desktop-diff.js` (compares with `HEAD`) |
   | Behaviour | `bash run-tests.sh`: about 1,000 checks against an in-memory Supabase, takes about 5 minutes |
   | Speed | `node perf.js` (20 jobs should reach the other device in well under 0.5 s) |
   | Memory | `node soak.js` (heap and DOM must stay flat) |
   | Quota use | `node usage.js` (idle devices should get about 0 realtime messages and download about 1 KB a minute) |

5. Commit and push the branch. **Ask the owner before merging to `main`**: "ให้รวมเข้า main ให้เว็บจริงอัปเดตเลยไหมครับ?"
6. Report to the owner in Thai, briefly and plainly.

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
  - Storage: 1 GB, which is about 2,000 photos at about 500 KB each (3 million pixels, see `compressPhoto`).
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

When the owner talks about pits (หลุม) such as `4D2` or about an event floor plan (แปลน), read
`docs/floor-plan-holes.md`: the confirmed naming (lines A–W, rows 1–17, 4 sub-pits) and the Hall 5–6 table.

## Talking with the owner

- Reply in Thai, in plain words, with short steps they can follow (exact SQL to paste in the Supabase SQL Editor, where
  to click).
- Check work thoroughly before answering.
- Fix exactly what was asked. Mention anything else you noticed separately; don't change it silently.

## Working as a team with Gemini and ChatGPT (Claude leads)

The owner wants Claude, Google Gemini and ChatGPT to work as a team on every task, whatever it is. Claude is the lead.
Gemini and ChatGPT have the same role: they discuss the plan, look for cases the tests miss, and review the work.
Two more members join every change: a Claude independent reviewer, and a real person on a real phone (see below).

> **ChatGPT is on hold.** The owner said not to include ChatGPT in the team for now. Don't call the OpenAI API until
> the owner says to bring it back. Until then the outside partner is Gemini only, and ChatGPT's starting work (edge
> cases, a second code review, Thai text) goes to Gemini and the Claude independent reviewer. Everything written here
> about ChatGPT applies again once it is back.

1. **Discuss before starting.** Hold a real back-and-forth with each partner in one ongoing conversation per task:
   share the request and the relevant code, trade ideas, push back, and agree on a plan. Don't stop at one question.
2. **Build.** Claude makes the change. Gemini and ChatGPT can't edit or run anything here.
3. **Test together.**
   - Claude runs the checks (see "Workflow in short").
   - Send the partners the results and the diff.
   - Ask them for cases the tests miss, and add the useful ones.
4. **Review together.**
   - The partners review the diff and any Thai text shown in the page.
   - Ask each partner on its own first, so their answers are independent. Then put any disagreement between them
     back to both.
   - Discuss each point until Claude has decided it.
   - **Claude independent reviewer**: also start a fresh Claude subagent (Agent tool, no earlier context) to review
     the diff on its own. Give it the diff, the test results and this file only, not your reasoning, so it isn't
     steered. It costs nothing extra (same plan, no key). Treat its points like a partner's: verify each one.
5. **Claude checks everything in detail, every round, before anything goes to the owner.**
   - Verify every suggestion yourself before using it.
   - A partner's agreement, or both partners agreeing, is never a reason to skip a check.
6. **Report.**
   - Tell the owner what each partner and the independent reviewer suggested.
   - Say which points were used and which were not, and why.
7. **Real person on a real phone, right after merging to `main`.**
   - The tests' "iPhone" is Safari's engine on a server, not a real iPhone. Swipes, rotation, the keyboard, a weak
     signal or a low battery only show up on a real device.
   - With the merge question, give the owner a short Thai checklist (about 5 minutes) for the parts this change
     touches. GitHub Pages has no preview for a branch, so the owner, or 1–2 staff with at least one iPhone and one
     Android, try the live site right after the merge and tell Claude what they saw.
   - If they find a problem, fix it on the branch at once and ask before merging the fix, or ask the owner whether to
     put `main` back to the previous version. The task is done only after this check.

### Who does what: give each the work it is best at

The owner's rule: each member works on what it does best. Claude assigns the work at the start of every task.

The owner approved this split (agreed by Claude and Gemini):

| Kind of task | Who leads | Who checks |
|---|---|---|
| Look or motion from the owner's video or picture | Gemini watches it and writes the spec; Claude builds | Gemini watches Claude's preview video; then a real phone |
| Speed, sync between devices, photos, Supabase quota | Claude (runs the tests, measures speed and quota) | Gemini reads the whole file for races and odd cases |
| New feature (closing jobs, floor plan, LINE, ...) | Claude builds | Gemini looks for snags before building; the independent reviewer reviews the code line by line |
| Thai text | Claude or Gemini drafts | Gemini checks it reads naturally; the owner has the last word |
| Tiny change (a word on a button, a colour, spacing) | Claude | Collected and sent to Gemini in one round a day, before it reaches `main` |
| Whole-file health check, every 1–2 weeks or after a big feature | Gemini reads all of `index.html` | Claude verifies every finding |

- **Claude (lead)**: decides, builds, runs every test and check, verifies every suggestion, reports to the owner.
- **Gemini Helium** is good at watching video for motion timing, reading the whole file at once, short natural Thai,
  and spotting what Claude misses. It can't run code, can miss subtle order-of-execution bugs, and can describe an
  iPhone problem that doesn't exist, so verify everything it says.
  - Package a round as one message: goal and the 3–5 questions, what was already tested, pictures or video, the diff,
    then the whole `index.html` only when other parts could be affected, then a short test summary. Ask for answers
    under: blockers, likely bugs (with steps to reproduce), look and motion notes, Thai text, real-phone checklist,
    and "looks scary but is fine".
- When a change touches LINE login or uploads, add "open it inside the LINE app" to the real-phone checklist.
- **ChatGPT** (on hold, see above), to start with:
  - hunting for edge cases and test cases the tests miss;
  - a second, independent code review;
  - checking Thai text in the page.
- **Claude independent reviewer**: a fresh subagent that has not seen the work; a final, unbiased code review.
- **Real person + real phone** (the owner or staff): the last check, on a real iPhone and Android, right after a
  merge.
- **Claude Haiku 5.5 helper** (Agent tool, `model: "haiku"`), approved by the owner: finding and summarizing only, so
  Claude's own context doesn't fill up.
  - Search the long `index.html` for where a button, text or function is used, and report only the places.
  - Read long test output and report which checks failed, with their messages.
  - List the Thai text staff see, for Gemini to check in one round.
  - Never let it review, decide, or edit code. Claude checks anything it reports that a change depends on.
- **Claude Sonnet 5.6 stand-in for Gemini** (Agent tool, `model: "sonnet"`, `effort: "xhigh"`), the owner's standing rule:
  whenever Gemini isn't available (busy or quota used up), start it at once and don't wait for Gemini. It is a second
  independent review next to the Claude independent reviewer.
  - It does Gemini's part of the work: reading the whole `index.html` for odd cases, judging look and motion, and
    checking the Thai text.
  - Give it the same things as the independent reviewer (the diff, the test results and this file), not Claude's
    reasoning. For motion, let it take timed screenshots of the real page on the tests' mock.
  - Don't use it to build the web page or for tiny changes; Claude does those itself.
- This split is a starting point, not a fixed rule.
  - After each task, note who found real problems and who was wrong.
  - Move work towards whoever does it better, and tell the owner when the split changes.
- Both partners still review every change. The split decides who leads each kind of work.

### Gemini

- **API**: `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`.
  - For a back-and-forth, resend the whole conversation (`contents`) each turn.
  - Keep Gemini's reply parts unchanged, including `thoughtSignature`.
- **Key**: the owner's key is saved as a network secret for `generativelanguage.googleapis.com` (header
  `x-goog-api-key`). The proxy adds it to every request, so send no key yourself.
  - Never write a key into the repository, and don't ask for one in chat.
  - If the key stops working, ask the owner to fix it in the environment's network secrets.
- **Model**: always Gemini Helium (`gemini-helium`), with the thinking level set to high. This is the owner's rule.
  - Send `"generationConfig":{"thinkingConfig":{"thinkingLevel":"high"}}` with every request.
  - `gemini-4-helium` is an alias. It answers as the same `gemini-helium` model.
  - Use no other model, such as Flash or Pro.
- **Limits**: the free plan allows about 20 requests a day for this model. Put a whole round in one message.
  - If the API answers 503 (busy), retry once or twice, then start the Claude Sonnet 5.6 stand-in instead of waiting.
  - If it answers 429 with a daily quota (`PerDay` in the message), stop at once: retrying can't help,
    and `gemini-4-helium` shares the same quota. It resets the next day (about 15:00 Thai time). Carry on with
    the Claude independent reviewer and the Claude Sonnet 5.6 stand-in (and ChatGPT, when it is back) and tell
    the owner.
  - A 429 without `PerDay` is the per-minute size limit (big diffs plus the resent conversation): wait the
    `retryDelay` it gives, then retry once.

### ChatGPT (on hold)

The owner has put ChatGPT on hold: don't call it until the owner says to bring it back. These notes are for then.

- **API**: `POST https://api.openai.com/v1/responses` with `"model":"gpt-6.3-astra"`.
  - Send `"reasoning":{"effort":"high"}` with every request, the same level as Gemini.
  - For a back-and-forth, resend the whole conversation (`input`) each turn.
- **Key**: the owner's key is saved as a network secret for `api.openai.com` (`Authorization: Bearer`). The proxy adds
  it to every request, so send no key yourself.
  - Never write a key into the repository, and don't ask for one in chat.
  - If the key stops working, ask the owner to fix it in the environment's network secrets.
- **Model**: always `gpt-6.3-astra`. This is the owner's rule. Use no other model.
- **Credit**: the API is paid from the owner's prepaid credit.
  - If it answers `insufficient_quota` or `credit_balance_exhausted`, tell the owner to add credit at
    platform.openai.com (Settings, Billing).
  - If it answers 429 or 5xx otherwise, wait and retry. If it still fails, tell the owner.

### What never goes to Gemini or ChatGPT

The reset PIN, any key, and real staff data. Send code, diffs and test data only.
