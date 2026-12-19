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

When the owner talks about pits (หลุม) such as `4D2` or about an event floor plan (แปลน), read
`docs/floor-plan-holes.md`: the confirmed naming (lines A–W, rows 1–17, 4 sub-pits) and the Hall 5–6 table.

## Talking with the owner

- Reply in Thai, in plain words, with short steps they can follow (exact SQL to paste in the Supabase SQL Editor, where
  to click).
- Check work thoroughly before answering.
- Fix exactly what was asked. Mention anything else you noticed separately; don't change it silently.

## Working as a team with Gemini (Claude leads)

The owner wants Claude and Google Gemini to work as a team on every task, whatever it is. Claude is the lead.

1. **Discuss before starting.** Hold a real back-and-forth with Gemini in one ongoing conversation: share the request
   and the relevant code, trade ideas, push back, and agree on a plan. Don't stop at a single question.
2. **Build.** Claude makes the change. Gemini can't edit or run anything here.
3. **Test together.**
   - Claude runs the checks (see "Workflow in short").
   - Send Gemini the results and the diff.
   - Ask Gemini for cases the tests miss, and add the useful ones.
4. **Review together.**
   - Gemini reviews the diff and any Thai text shown in the page.
   - Discuss each point until Claude has decided it.
5. **Claude checks everything in detail, every round, before anything goes to the owner.**
   - Verify every Gemini suggestion yourself before using it.
   - Gemini's agreement is never a reason to skip a check.
6. **Report.**
   - Tell the owner what Gemini suggested.
   - Say which of its points were used and which were not, and why.

- **API**: `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`, with the key sent in the
  `x-goog-api-key` header.
  - For a back-and-forth, resend the whole conversation (`contents`) each turn.
  - Keep Gemini's reply parts unchanged, including `thoughtSignature`.
- **Key**: the owner's key. Never write it into the repository.
  - It is not stored in the environment yet.
  - If no key is available, ask the owner to save it as a network secret for that host.
  - Don't ask for it in chat.
- **Model**: always Gemini Helium (`gemini-helium`), with the thinking level set to high. This is the owner's rule.
  - Send `"generationConfig":{"thinkingConfig":{"thinkingLevel":"high"}}` with every request.
  - `gemini-4-helium` is an alias. It answers as the same `gemini-helium` model.
  - Use no other model, such as Flash or Pro.
  - If the API answers 503 (busy) or 429 (quota), wait and retry. If it still fails, tell the owner.
- **What never goes to Gemini**: the reset PIN, any key, and real staff data. Send code, diffs and test data only.
