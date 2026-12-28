# Timesheets App: Research & Design (v1 proposal)

Status: proposal, nothing built yet. Date: 2026-12-22.
Schema: see `schema.sql` (executable, SQLite).

## 1. Problem & goals
I log work in many places (Azure DevOps, GrowthTrack, Teams, OneNote, ...). None gives me one private record of what I did each day, how long I worked, and what the outcome was. I need that for performance conversations and as portable career evidence if I change company.

**Goals**
1. Manual entry only. No sync or integration with Azure DevOps/Teams/OneNote/Project.
2. Check-in / check-out for the day, plus "what am I doing now" task logging (timer or after-the-fact).
3. Alerts that nudge me to check in, log, and check out, so the log stays complete.
4. Private: visible only to me, offline, data on my machine.
5. Answer: how many hours do I really work on average (day/week/month), where does the time go, what did I achieve.
6. Exportable: review-ready reports (Markdown/PDF/CSV) and a full backup.

**Non-goals**: multi-user, cloud, invoicing, approvals, integrations, mobile (maybe later).

## 2. Users & key scenarios
Single user (me). Scenarios:
- Morning: alert "Check in?" -> one click, optionally type today's plan.
- During day: alert every ~90 min "What have you been doing?" -> quick-add (title + project + minutes) in under 10 seconds. Or start a timer.
- Lunch: start/stop break.
- Evening: alert "Check out?" -> shows today's logged vs. present hours, gaps; I add summary and leave.
- Friday: weekly review prompt with this week's stats and starred achievements.
- Review season / job change: filter a date range, export achievements and impact as a document.
- Forgot to log yesterday: edit/add entries for past days (flagged as edited).

## 3. Research: what existing tools do (and why not just use one)
| Tool type | Examples | Takeaway |
|---|---|---|
| Time trackers | Toggl Track, Clockify, Harvest | Great timer UX and reports, but cloud-hosted; work data on third-party servers (risky to put employer details there). Free tiers limit features. |
| Local/open-source | ActivityWatch, Timewarrior (CLI), Super Productivity | ActivityWatch auto-tracks windows (not what I want: no outcomes). Timewarrior is CLI-only with no alerts. Super Productivity is task-centric. |
| Notes / journals | OneNote, Obsidian daily notes | Flexible but no hours math, no check-in alerts, hard to aggregate. |
| Brag-document practice | "Brag doc" (Julia Evans), engineering ladders | The valuable field is the **impact** line per item, not the hours. Design must make logging impact effortless. |

Conclusion: build a small custom local app. The differentiators are (a) check-in/out with nudges, (b) impact/achievement capture, (c) full privacy, (d) review exports.

## 4. Research: key design decisions
**Hours semantics.** Three different numbers; show all and never mix them:
- *Present hours* = checkout - checkin - breaks.
- *Logged hours* = sum of entry minutes.
- *Coverage* = logged / present. Low coverage tells me I'm forgetting to log. The nudge system targets coverage.
Average-hours answers use present hours (that is what "how long do I work" means). Reports by project/category use logged hours.

**Time storage.** UTC timestamps plus separate `local_date`. Avoids day-shift bugs on timezone/DST changes and travel. Duration stored as integer minutes (authoritative) so manual "2h" entries without start/end work.

**Entry model.** Timer entries and manual blocks share one table. Only one running timer (enforced by a partial unique index). Starting a new timer auto-stops the previous one.

**Corrections.** Editing check-in/out sets an `*_edited` flag. Soft delete with Trash for 30 days.

**Impact capture.** Optional `impact` field and a star (`is_achievement`) on each entry. The weekly review lists starred items.

**Alerts: reliability matters most.** A browser tab or PWA cannot alert me reliably when closed; Windows toasts from a background desktop process can. This drives the stack choice (section 6).
Alert rules (`reminder` table): check-in at 09:30 if not checked in; log nudge every 90 min while checked in and no entry ended in the last N min; idle (no input/entry); timer-running-too-long (>3h); checkout at 18:30; break-over; Friday review. Rules: weekdays only, skip on leave/holiday day_type, snooze, "ignored" counted in `reminder_fire` so I can see nudge fatigue. Missed-app-open catch-up: on launch, evaluate what should have fired and show a single combined prompt, not a pile of toasts.

**Privacy & security.** Local-only SQLite in the user data folder. No network calls, no telemetry, no auto-update pinging at v1. Optional app lock (PIN) on launch; optional DB encryption (SQLCipher) as v1.1, trade-off: native build complexity. Backups to a user-chosen folder (encrypt with a passphrase if it's a synced folder). Never store credentials or employer secrets; the UI hint says "describe, don't paste confidential data".

## 5. Information architecture (pages)
1. **Today** (home): check-in/out button with live clock, present vs logged vs target progress bar, running timer, quick-add bar (title, project, category, minutes, impact), today's entries list, break button, plan/summary notes.
2. **Day / History**: calendar heatmap (hours per day), pick a day -> same layout as Today, editable. Missing-day detection ("no log for Tue 15").
3. **Entries**: searchable table (FTS), filters (date, project, category, source, tag, starred), bulk edit, Trash.
4. **Insights**: avg hours/day, week, month; median start/end times; coverage %; overtime/undertime vs target; by project/category/source (bar + donut); trend lines; busiest weekdays; longest streaks.
5. **Achievements / Brag doc**: starred entries grouped by quarter/project with impact text; one-click "copy as bullets".
6. **Reviews**: weekly reflection form (wins, challenges, learned, next goals) pre-filled with stats.
7. **Reports / Export**: choose range + template (Performance review, Weekly status, Resume bullets, Raw CSV, Full backup JSON/SQLite). Output Markdown, CSV, PDF.
8. **Settings**: target hours, workdays, timezone, rounding, projects/categories/sources/tags management, reminder rules, app lock, backup folder, theme.
Plus system tray menu (check in/out, start/stop timer, quick-add) and the toast/popup quick-add window; these are the main daily surface.

## 6. Tech stack options and recommendation
Constraints found on this machine: Node 24, npm 11, Python 3.10, Git installed. No Rust/.NET/Go (so Tauri and WPF are extra installs). Existing projects here are mostly JS/TS, so familiar tooling is a plus.

| Option | Alerts/tray/autostart | Effort | Size/RAM | Verdict |
|---|---|---|---|---|
| Local web app + PWA | Poor (only while browser open) | Low | tiny | Fails the core need |
| **Electron + React + TypeScript + SQLite** | Native toasts, tray, global hotkey, start-on-login, all built in | Low-medium | ~150 MB, ~100 MB RAM | **Recommended**: works with installed Node, no new toolchain |
| Tauri 2 + React + SQLite | Good | Medium (install Rust + MSVC build tools) | ~10 MB | Best footprint, more setup; option for later |
| .NET MAUI/WPF | Good | Medium (install .NET SDK, new language) | small | Unfamiliar, little reuse |
| Python + tray (pystray) + Tk/Qt | OK | Medium | medium | UI/reports weaker |

**Recommendation: Electron + Vite + React + TypeScript.**
- **DB**: SQLite via `better-sqlite3` (synchronous, fast, FTS5 included), raw SQL migrations keyed by `PRAGMA user_version`. Skip a heavy ORM; a thin typed query layer (or Kysely) suffices. Data file: `%APPDATA%/Timesheets/timesheets.db`.
- **UI**: React + Tailwind + shadcn/ui; TanStack Table for entries; Recharts (or visx) for charts; date-fns with `Intl` for local dates. State: Zustand + TanStack Query over IPC.
- **Main process**: scheduler (setInterval tick every 30s evaluating reminder rules from DB, not in-memory timers, so it survives sleep/resume; also listen to `powerMonitor` resume/unlock), `Notification` API with action buttons (Check in / Snooze), `Tray`, `globalShortcut` (e.g. Ctrl+Alt+L opens quick-add), `app.setLoginItemSettings` for autostart, single-instance lock.
- **Security**: contextIsolation on, nodeIntegration off, a typed preload IPC API (`contextBridge`), strict CSP, no remote content.
- **Validation**: zod schemas shared between renderer and main.
- **Export**: Markdown/CSV generated in main; PDF via Electron `printToPDF` from an HTML template.
- **Testing**: Vitest for services (hours math, reminder evaluator with fake clock, DST/timezone cases); Playwright-Electron for 3-4 smoke flows.
- **Packaging**: electron-builder -> NSIS installer / portable exe. Native module rebuild via `@electron/rebuild`.
- **Layering** (keeps a Tauri port feasible): `core/` pure TS (hours math, reminder rules, report builders; no Electron imports) -> `db/` repositories -> `main/` IPC + OS integrations -> `renderer/` UI.

Risk: `better-sqlite3` native build on Electron; mitigation: prebuilt binaries exist for Electron on win32-x64; fall back to `node:sqlite`-free alternative `sql.js` (WASM) if needed.

## 7. Architecture
```
Renderer (React) --typed IPC--> Main process
                                 |- services: DayService, EntryService, TimerService,
                                 |            InsightService, ReportService, BackupService
                                 |- Scheduler (reminder evaluator, 30s tick, resume-aware)
                                 |- OS: Tray, Notifications, Shortcut, Autostart
                                 '- DB (better-sqlite3, WAL, migrations)  -> %APPDATA%\Timesheets\timesheets.db
core/ (pure TS): time math, rule evaluation, aggregations, templates
```
Key service rules: all writes in transactions; timer start stops the running one; check-out auto-stops timer and open break; edits recompute nothing (minutes is authoritative; derived values come from queries/view); daily auto-backup (keep last 14) to the backup folder.

## 8. Core flows
**Check-in**: tap -> create/resume `work_day` (checkin_at=now, local_date) -> optional plan note -> scheduler arms rest-of-day reminders. If already checked in: no-op with toast. If a prior day has no check-out: prompt "Close yesterday at ___?" (default = last entry end or target hours).
**Quick-add**: hotkey/tray -> small window; fields: title (required), minutes (or start/end), project/category/source (remembered last + autocomplete), impact (optional), star. Enter to save. If not checked in, offers auto check-in at the entry start.
**Timer**: Start (title, project) -> running chip in tray + Today; Stop sets end_at/minutes. Reminder `timer_running` asks "still on this?".
**Break**: start/stop; auto-offer break when idle detected >15 min (`powerMonitor.getSystemIdleTime`). Idle time can be assigned to a break, discarded, or logged as a task.
**Check-out**: shows present, logged, coverage; lists the gap with "Add entry to fill gap" (prefilled minutes); summary note + mood; confirms. Edit later allowed.
**Reminder lifecycle**: evaluate -> skip if disabled/weekday/leave/already done -> fire toast with actions -> record `reminder_fire` outcome -> snooze re-arms after N min.
**Weekly review**: Friday prompt -> stats summary + starred wins -> fill 4 fields -> saved as `review_note` -> appears in Reports.

## 9. Key queries (to validate the schema)
- Avg present hours/day over a range: `SELECT AVG(present_min)/60.0 FROM v_day_summary WHERE local_date BETWEEN ? AND ? AND checkout_at IS NOT NULL;`
- Hours by project: `SELECT p.name, SUM(e.minutes)/60.0 FROM entry e JOIN project p ON p.id=e.project_id WHERE e.deleted_at IS NULL AND e.local_date BETWEEN ? AND ? GROUP BY p.id;`
- Missing days: generate workdays in range LEFT JOIN `work_day` where no row or no entries.
- Brag doc: `SELECT local_date, title, impact FROM entry WHERE is_achievement=1 AND deleted_at IS NULL ORDER BY local_date;`
- Search: `SELECT e.* FROM entry_fts f JOIN entry e ON e.id=f.rowid WHERE entry_fts MATCH ?;`

## 10. Migrating the current CSV log
`log.csv` columns map to `entry` (date->local_date, hours->minutes*60, source/project/category by name -> lookup/insert, description->title, impact->impact). One-time import in Settings; the PowerShell scripts stay usable until the app ships.

## 11. Roadmap
- **M0 (1 day)**: scaffold Electron+Vite+React+TS, migrations, DB layer, tests for time math.
- **M1 (3-4 days)**: Today page, check-in/out, breaks, quick-add, timer, tray, entries list/edit/soft-delete.
- **M2 (2-3 days)**: reminders (scheduler, toasts with actions, settings UI), resume/idle handling, autostart.
- **M3 (3 days)**: Insights, History heatmap, search, achievements page.
- **M4 (2 days)**: Reports/exports, weekly review, backups, CSV import, app lock.
- **M5**: installer, polish, optional SQLCipher.

## 12. Risks & open questions
- Do I want a stricter or looser nudge cadence? (default 90 min, configurable.)
- Rounding policy for reports (none by default; 5/15 min optional).
- Should the DB be encrypted at v1? (default no, rely on Windows user-account + optional PIN; BitLocker covers disk.)
- Backup location: a OneDrive/synced folder leaks to the cloud; default to a local folder.
- Electron footprint vs Tauri: accept Electron for v1 given toolchain.
- Employer data policy: log descriptions, not confidential content; keep the DB out of any shared drive.

## 13. Decisions I made (change any)
Electron + React + TS + SQLite; local-only; three-hours model (present/logged/coverage); impact + star on entries; reminders stored as DB rules; start with desktop Windows only.

## 14. Voice dictation (added)
**Goal:** log by speaking, without breaking the "private, nothing leaves the PC" promise.

| Decision | Choice | Why |
|---|---|---|
| Engine | Whisper (OpenAI weights, ONNX, 8-bit) via `@huggingface/transformers` + `onnxruntime-node`, CPU | runs in Electron 45 with no compiler, no Python, no cloud; measured below |
| Where | worker thread in the main process (`voiceWorker.ts`), idle-terminated after 3 min | keeps the UI responsive, frees model memory |
| Models | `tiny.en` 41 MB, `base.en` 77 MB (default); user downloads on demand | keeps the installer at 145 MB (was 122 MB); no network without a click |
| Audio | MediaRecorder in the renderer, decoded to 16 kHz mono floats, sent over IPC, never written to disk | privacy; verified: no audio file exists in the profile after use |
| Network | the download worker is the only one allowed remote access; the transcription worker has `allowRemoteModels=false` | cannot call out even by accident |
| Permissions | `media` granted for this app's own pages and audio only; camera, screen, location, clipboard-read denied | verified without any test override flag |
| Silence | peak < 0.01 or RMS < 0.002 is not sent to the model; known filler outputs ("Thank you.", "[BLANK_AUDIO]") are dropped | Whisper invents text for silence |
| Quiet mics | auto-gain up to 8x before transcription | tiny/base degrade on low-level audio |
| Form filling | `core/spoken.ts` (unit-tested): spoken duration ("an hour and a half", "45 minutes", "two hours"), project name match, long note -> title + details | a sentence replaces three fields |
| Accuracy fixes | Settings "words it gets wrong" (`heard = write this`), applied after transcription | proper nouns ("EverGreen") are the weak spot |

**Measured (this PC, CPU only, synthetic Windows TTS voice, so real speech will differ):** model load 1.8 s; 3.8-8 s clips transcribe in 1.4-2.6 s (tiny) and 2.2-2.6 s (base). Both got every number and the sentence right; "EverGreen" was heard as "forever green" (fixed by the vocabulary list); base heard "pull request" as "poll request" once. Dictation is therefore a fast first draft that the form shows for review before saving, never saved silently.

**Not done / limits:** English only (`.en` models); no real human voices or accents tested; no GPU path; no push-to-talk hotkey outside the app window; not tested with a Bluetooth headset or with several microphones.

## 15. Sessions, seconds and the day log (added)
**Asked for:** durations with minutes and seconds; start and end times (24-hour) that produce the duration; one task with several start/end spans over several days that totals correctly; click a date and see what was done from start to end, including lunch and gaps, to the second.

| Decision | Choice | Why |
|---|---|---|
| Duration unit | `entry.seconds` is authoritative; `minutes` is kept as `seconds/60.0` (REAL) | every existing report/insight keeps working and stays exact; no rounding drift |
| Sessions | new table `entry_span(entry_id,start_at,end_at,seconds)`; `entry.start_at/end_at` stay as first-start/last-end caches | a v1 timed entry is simply one session; the single-running-timer rule moved to a unique index on spans |
| Task over several days | one `entry` row per day, linked by `series_id`; the edit dialog edits the whole series as one list of sessions | per-day totals, week grid, insights and exports are unchanged and correct; no aggregate had to be rewritten |
| Midnight | a session crossing midnight is split into two days automatically; a timer left running is capped at 23:59:59 of its day | a day never absorbs the next day's time |
| Validation | end after start, max 24 h per session, no overlap inside one task, one running session | bad data cannot be stored; nothing half-saved (transaction) |
| Overlaps between different tasks | allowed but flagged in the day log | real work overlaps (meeting while coding); silent double counting is the danger |
| Day log | `dayLog(date)`: sessions, labelled breaks, gaps >= 15 s between check-in and check-out (or now), check-in/out markers, totals | answers "what did I do on 20 Dec" without opening each entry |
| Time input | own `TimeInput` (24-hour, `14`, `1430`, `14:30:15`, `2:30pm`, arrows nudge); native `type=time` removed everywhere | Windows regional settings would otherwise show AM/PM |
| Migration | `schema-v2.sql`, transactional, `PRAGMA user_version=2`, `timesheets.db.v1.bak` written first when data exists | tested with a real v1 file holding a timed, a duration-only and a running entry |

**Verified:** 88 unit/integration tests (incl. the lunch / 30-second-gap example and the v1 migration); in the built app: Start 14:00 + End 15:00:30 gives `1h 30s`, Start + `45m` gives the end, a second session on tomorrow gives a 2-day series (`3h 00m 30s`), the Day log lists each step to the second, no horizontal overflow from 1200 down to 320 px, and no AM/PM anywhere.

**Limits:** gaps shorter than 15 s are not shown; a session cannot be entered as "22:00 to 01:00" in one row (add one on each date, or it is split if saved that way via the API); the date picker itself still uses the Windows date format; editing one day of a multi-day task goes through the whole-task dialog; no real-human testing of the form's ergonomics.

## 16. Away (idle) detection (added)
**Goal:** stop a forgotten timer or a long lunch from inflating hours, without ever deleting time silently.

| Decision | Choice | Why |
|---|---|---|
| Signal | `powerMonitor.getSystemIdleTime()` every 5 s + lock/suspend/unlock/resume events | OS-level, works with the window hidden in the tray; no keylogging (only a counter) |
| Logic | pure `IdleTracker` (`core/idle.ts`), 10 unit tests | lock, sleep, short locks, thresholds are easy to get wrong |
| Away start | the LAST INPUT (not when it was noticed); a lock after a long idle counts from the last input | the question shows the real length |
| When | only while checked in, not checked out, not on a break | otherwise there is nothing to correct |
| Threshold | Settings, default 10 min, 0 = off; locks/sleeps shorter than it are silent | avoids nagging |
| Answer | Keep / Remove from timer / Break ("Away") / Log other work; Esc = Keep | safe default; remove only on an explicit choice |
| Remove from timer | the running session ends at the away start and a new one begins at the return on the same task; if the timer began during the away time it starts at the return; across midnight the timer just ends | totals stay exact, no orphan time |
| Persistence | unanswered periods stored in settings (max 5) | survives restarts and the PIN lock |
| Surfacing | window comes forward + a Windows toast "Welcome back" | the app may be hidden in the tray |

**Verified:** 107 tests (10 tracker, 9 resolution incl. across midnight); in the built app via a test-only hook (`--ts-test-hooks`, counts up like the real counter): prompt on return, Esc keeps, Remove splits the timer (18 min kept, away removed, timer running again), Break records "Away", silent on a break and when set to 0.
**Not verified / limits:** the real Windows idle counter, lock and sleep events were never exercised (only the logic with simulated inputs); calls, screen-share and reading have no input and will look idle (raise the delay); a screen locked by a screensaver with the PIN lock may show the prompt after unlock only.

## 17. Polish pass (added)
| Gap | Fix |
|---|---|
| Reminder toast had no actions | In-app toast with **Snooze 10 min** (stored, bounded 1-240 min, expires) and **Log now**. Windows toasts cannot carry buttons without a packaged AppUserModelID registration, so the buttons live in the app |
| Check-out was final | **Undo** on the toast reopens the day (a stopped timer stays stopped) |
| Archive was one-way | Undo on the toast (`unarchiveLookup`) |
| Closing a form lost edits | `Modal` asks "Discard your unsaved changes?" only when the form changed (Esc, X, backdrop) |
| Overnight work | an end earlier than the start means after midnight (22:00-01:00 = 3h), stored as two daily rows linked as one task |
| Big lists | Entries render 150 at a time with "Show more" (400 rows: 150 in the DOM, re-render 123 ms). Not a full virtual list, but the DOM stays small |
| Keyboard | global start/stop timer (Ctrl+Alt+T, continues the last task); both global shortcuts editable; taken/invalid ones are reported; in-app Help (`?`) |
| Tray | tooltip names the running task; taskbar overlay dot while a timer runs |
| Voice | any-language Whisper (tiny/base) with a language picker; English-only models kept |
| Day log | unlogged gaps shown from 5 s (was 15 s) |

**Still not fixable from here:** testing with real human speech and accents, a screen-reader session, code signing (needs a paid certificate), and disk encryption (the PIN is a lock, not encryption).

## 18. Test coverage (added)
`npm run coverage`. 148 tests. Measured line coverage of the logic: `core/` 97-100%, `api.ts` 96%, `scheduler.ts` 100%, `voice.ts` 98%, `main/idle.ts` 100%, `lock.ts` 96%, `db.ts` 87%. Not unit-tested: `main/index.ts` (window/tray/IPC wiring) and `voiceWorker.ts` (the real Whisper model); both are exercised only by the end-to-end runs in the packaged app. The React screens have no unit tests; they are covered by end-to-end runs (entry forms, sessions, day log, undo, lock, reminders, idle prompt).
`channels.test.ts` forces every exported api function to be declared a read or a write. It caught `openDays` being treated as a write, so the Today page refreshed itself in a loop (about 2 CPU cores idle). Fixed: 14.7 -> 0.09 CPU-seconds per 8 idle seconds.

## 19. Real-world verification (measured)
**Voice, real recordings** (public LibriSpeech: 24 different speakers; FLEURS English: 20 clips; 32 Windows-TTS work sentences in 2 voices x 3 speeds), through the packaged app's own engine, CPU only:
| Set | Model | Word error | Notes |
|---|---|---|---|
| LibriSpeech (24 speakers) | base.en / tiny.en / base | 4.4% / 4.4% / 3.8% | in line with published figures |
| FLEURS English (quiet recordings) | base.en | 7.9% | was 64.7%: the old silence gate dropped 13 of 20 quiet clips |
| Spoken work sentences | base.en | 5.6% | all 32 durations and 12 of 12 project names parsed right |
| Hindi (Indian speakers) | small | 28% char error | tiny/base: unusable (romanised guesses) |
| Tamil (Indian speakers) | small | 21% char error | tiny/base: empty or wrong |
Bugs found and fixed by this: (1) the speech detector used an absolute volume cut-off; it now looks at loudness variation, so quiet microphones work while fan hum, clicks and silence still give no words (6 noise cases verified); (2) the noise filter deleted every non a-z character, so ALL non-Latin output (Hindi, Tamil, Chinese...) was discarded; (3) a decoder loop on Hindi ("pra pra pra..."): repeat guard + length cap + retry, a clip can no longer crash the engine; (4) automatic language detection turned Hindi into English: Settings now says to pick the language.
**Not covered:** no Indian-accented ENGLISH recordings were available (only Hindi/Tamil speech); accuracy for your own voice and microphone remains unmeasured. Speed is 1-5x real time on CPU for base.en; the small model is about 1x or slower.
**Idle detection with the real Windows counter** (no test hook): the OS counter and Electron's reading both climb while idle and reset to 0 on real input (verified with a synthetic mouse event); a real 14 minute absence produced exactly one event starting at the true last input. An earlier run reported one absence twice; not reproduced, so overlapping events are now merged into one. Lock/sleep/resume events were NOT exercised on a real session.
**Screen reader:** read through Chromium's accessibility tree (what NVDA/Narrator get): 1,766 nodes, 564 controls, every page, settings tab and dialog: 0 unnamed controls, one h1 per page, no skipped heading levels, landmarks, polite live region for toasts, dialogs expose only their own content (the page behind is inert). Fixed: skipped heading levels, an unnamed list in the command palette, the page behind a dialog being reachable. NOT done: listening with an actual screen reader.
**Soak:** 30 days of data (120 entries), timer running: memory flat (400 MB for all processes, +3 MB in 3 minutes). Found and fixed: the pulsing "running" dot kept the GPU redrawing 60x/s (up to 2.2 CPU-s per 6 s idle); now 0.11-0.28 on every page.

## 20. Parallel work (added, schema v3)
| Topic | Decision | Why |
|---|---|---|
| Timers | one focus timer, any number of background ones (`uq_one_running_span` covers focus only) | attention is on one task; logged hours must not exceed the time present |
| Shared time | `core/share.ts` splits every overlapping second by `entry.share_weight`; `entry.seconds` stores what a task earns, `entry_span.seconds` stays the time on the clock | every report reads `entry.seconds`, so nothing can count twice |
| Recompute | any change to a day's sessions recomputes that whole day (`main/credit.ts`) | one task's time depends on the others |
| Background | `is_background=1`, seconds always 0, not capped at midnight, untouched by breaks and check-out | it adds no hours, so it cannot distort a day |
| Quick switch | same title + project = one task, pinned first, then latest activity (60 days) | typing a title again must not create a second row |

**Limits:** duration-only entries have no times, so they cannot be shared; work logged during a break still counts and is only flagged; a focus timer still stops counting at midnight.

## 21. Website (added)
| Topic | Decision | Why |
|---|---|---|
| Logic | the server calls the same `main/api.ts` as the desktop app | one set of rules for hours, one set of tests |
| Accounts | one SQLite file per account (`withDb`), sign-in data in a separate `accounts.db` | no query can reach another account's work |
| Time zone | each request runs with `TZ` set to the account's zone (all logic is synchronous) | "today" is the user's day, not the server's; a device in another zone gets a warning |
| Screens | same React screens; `web/bridge.ts` provides `window.ts` over HTTP | nothing is built twice |
| Live updates | server-sent events, one connection per tab | start on the laptop, stop on the phone |
| Sign-in | scrypt, random session token stored hashed, HttpOnly + SameSite=Strict cookie, 30 days, slowed after 5 wrong tries | |
| Uploads | rows of a backup are copied into a fresh database | nothing else in an uploaded file is ever used |

**Limits:** the website needs a connection (the desktop app does not, see 23); reminders only while a tab is open; no password reset or email yet; one server process with its own disk; not deployed.

## 22. Tasks (added, modelled on Zoho ToDo)
| Topic | Decision | Why |
|---|---|---|
| Task and entry | separate; `entry.task_id` links them | a plan can change without rewriting hours worked |
| Timer on a task | continues the task's entry: one line per day, project/tags copied, moves to the first "doing" column | nothing is typed twice |
| Views | Agenda, My day, Assigned to me, Created by me, Shared with me, Personal, All | same meaning as in Zoho; all are filters over one list |
| People | plain names on a task ("who does it", "who asked"); empty = me | works for one user today; no other account can see anything |
| Personal | no timer, no entries | private errands must never reach a work report |
| Board | group by status, due date, priority, project, category, tag or person; drop = change that field | every card also has a "Move to" menu for keyboard and touch |
| Columns | user-defined, each with a meaning (not started / worked on / finished) | rules follow the meaning, not the name |
| Repeating | the next copy is made when one is finished, always after today; undo removes it | no pile of missed copies |
| Alerts | only tasks with a due time; can be snoozed | |

| Files | inside the database, 5 MB each, 40 MB together; always downloaded, never opened in the page | backups and exports stay complete; an uploaded page or script cannot run |
| Many at once | one transaction: all change or none | |
| Calendar | due dates only; drag to another day | |
| Import | CSV from any app: columns are guessed, corrected by the user, previewed, then stored; duplicates are skipped | Zoho does not publish its column names |

**Not built:** real sharing between accounts, reports per task.

## 23. Desktop app and website together (added)
| Topic | Decision | Why |
|---|---|---|
| Shape | the PC keeps a complete database; only changed rows travel (`main/sync.ts`, `main/syncClient.ts`, `POST /api/sync`) | every screen stays instant and works offline |
| Noticing changes | generated triggers write to `sync_row` which row and which columns changed | no code path can forget to report a change |
| Ids | each PC gets a number; its new ids are number * 2^32 + n | rows made offline never collide |
| Same row on both sides | merged by column; for the same column the one that arrives last stays; deleted wins over changed | |
| Same project, tag or day made twice | joined into one | |
| Timers | one focus timer: the later start goes on, the earlier ends at that moment | time is never counted twice |
| First connection | backup, then both sets are joined; the same entry or task (creation time and title) counts as one | nothing lost, nothing doubled |
| Speed | sent about a second after a change; changes elsewhere arrive through the live connection; a check every minute | |
| Safety | https, or http inside the own network only; password not stored; sign-in key encrypted by Windows | |
| Restored backups | restoring on the PC disconnects it; replaced data on the website stops syncing until connected again | an old copy is never mixed in silently |

## 24. New look (0.5.0)
| Topic | Decision | Why |
|---|---|---|
| Colour | the screen is ink on paper; colour means a project, or something running now (plus warning and error) | what is running is seen at once |
| Timer bar | on every page: type and Enter starts, with a time filled in it logs (`45m`, `9:30-10`); recent work is offered. On a phone the running timer is on every page, the input on Today | the main job must not need a page change |
| Menu | 6 places instead of 10: Today, Tasks, Timesheet (Day, Week, All entries), Insights, Review (Weekly review, Achievements, Report), Settings | three pages showed the same hours |
| Today | one bar for the day (logged, present but not logged, target) instead of four boxes; to do and logged on the left, timeline on the right | |
| Timeline | a real calendar of the day; click or drag free time to log it (`DayTimeline.tsx`), also on Day | gaps are where forgotten work is |
| Tasks | one row of tools; filter and view settings open on demand; actions appear on hover or focus, always visible on touch | |
| Entry form | outcome, ticket, tags and notes fold away until used | |
| Font | Figtree, bundled (OFL) | same on every device; the page may not load anything from outside |

`styles.css` is one file: tokens, shell, timer bar, day, primitives, pages, then window sizes, touch, phone. Text contrast is at least 4.5:1 on every surface in both themes.

## 25. Clear panels (0.6.0, replaces the look in section 24)
Chosen by the user from three drawn directions (`ui-options.html`): panels as the base, status colours from the board, the day calendar kept.
| Topic | Decision | Why |
|---|---|---|
| Colour | blue = act on this or running now, green = done, amber = waiting for you, red = late or an error only; project colours only as tags and calendar blocks | one meaning per colour |
| Palette | from the user: #F5F7FA, #FFFFFF, #17243A, #2450C8; green and amber are darker as text (#127340, #8D5508) | #C17A13 on white is about 3.4:1, too weak to read |
| Controls | every input has an edge; Start and Stop are labelled; nothing needed appears only on hover | the plain look in 0.5.0 hid what could be clicked |
| Today | four panels (Logged, Present, Not logged with "Log it", To do today), then tasks and entries beside the timeline | |
| Board | the column's own colour tints its heading and background; cards stay white | colour shows state without tiring |
| Timer bar | one row while a timer runs; the input opens with "Switch" or N (always open on Today on a wide screen) | leaves the page its height, most of all on a phone |
| Cards on the board | one line of facts; tags, steps and files show in the list and in the open task | more tasks fit on the screen |

## 26. Planning, looking back, own fields (0.7.0)
| Topic | Decision | Why |
|---|---|---|
| Calendar | one component (`TimeGrid.tsx`) for Today, Day and Week; drag to move, edges to stretch, 5-minute steps, Undo; Alt + arrows with the keyboard; hold first on a phone | correcting a time must be faster than opening a form |
| Plans | table `plan_block`, dashed blocks in a lane of their own; never counted as work until started or confirmed | planned hours must not end up in a timesheet by accident |
| Too full | what is planned, due or in My Day (the larger of plan and estimate) against what is left of the target; a warning only, can be hidden for the day or turned off | asked for by the user as "just a warning" |
| Copy a week | as a plan by default, as logged time by choice; days still ahead are never logged | |
| Insights | sentences first, then hours split by project, where, when, plan against result, estimate against result; one axis, legend, numbers on pointing or Tab | |
| Goals | hours and achievements count themselves; a mark shows an even pace through the year | |
| Reports | the preview is the document (`.paper`, always light); PDF through `printToPDF` on the desktop and the print window on the website | what you see is what you hand in |
| Projects & tags | own place in the menu: use, colour, client, rename, join, archive; "Tracked in" holds the ticket address with `{ref}` or `{number}` | was hidden in Settings |
| Fields | date, period, lists, tags, colours and switches are our own (`pickers.tsx`); days with logged time have a dot; typing a date still works | the browser's fields look different on every device |
| Icons, logo | Lucide outline icons at one weight; the logo is a T made of calendar blocks (`icons.tsx`, files from `build/make-icon.cjs`) | |

Take care: `.now` is the running-timer row and `.dot` the running dot; use other names, or set `display`, for other things.

## 27. 0.8.0: changes after first use

- **Menu:** the pages of every place are always listed. A place can be folded with its arrow; the device remembers it (`ts.menu`). Settings stays in view on short screens. On a narrow window and on a phone the pages stay tabs above the page.
- **Tasks:** the views are Agenda, My day, All tasks and Personal. "Assigned to me", "Created by me" and "Shared with me" are gone: they only make sense when several people share tasks. All tasks stays, because it is the only view that shows tasks given to somebody else and the board by status.
- **Search (Ctrl+K)** replaces the command palette: tasks, logged work, projects, pages and actions in one box.
- **Estimate:** usual lengths, hour and minute counters, arrow keys (15 minutes) or typing. A plain number is minutes.
- **People:** names for "Who does it?" and "Who asked for it?". Kept in the setting `people` plus the names on tasks, so there is no schema change and they sync. They are not accounts.
- **Tags** can be made on the Tags page. Projects, categories and tools nobody uses can be archived in one go, with undo.
- **New task:** files and a first comment can be added before saving; they are stored right after the task. My day and Personal explain themselves.
- **Icon:** browsers keep an icon by its address, so a new logo needs new file names (`logo.svg`, `logo-192.png`, `favicon.ico`), not only new content.
