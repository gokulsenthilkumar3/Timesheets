# Timesheets
Personal work log: what I did each day, across Azure DevOps, GrowthTrack, Teams, OneNote, etc.
Purpose: performance-review evidence and a portable record if I change companies.

- `docs/DESIGN.md` + `docs/schema.sql` – app research, architecture, pages, SQLite schema.
- `log.csv` – the single source of truth (one row per task).
- `.\add-entry.ps1` – append an entry (prompts if no params).
- `.\summary.ps1 [-From -To] [-Report]` – avg hours/day, per week, breakdown by source/project/category, impact highlights.

Tips: log at end of day (2 min); always fill `impact` for anything notable (shipped, fixed, unblocked, saved time) – that is what lands in reviews.
Keep log.csv private: it may contain company-sensitive details; don't copy it to a new employer.

## The app (`app/`)
Electron + React + TypeScript, SQLite via Node's built-in `node:sqlite` (no native compile needed). Data: `%APPDATA%\timesheets\timesheets.db`. Private, offline.

```
cd app
npm install
npm run dev        # run with hot reload
npm run build && npm start   # run the built app
npm test           # unit/integration tests
```
- Check in / out, breaks, timer, quick-add (Ctrl+Alt+L), reminders (toast notifications), insights, achievements, weekly review, Markdown/CSV export, hourly backups with restore (`TimesheetsBackups` in your user folder, not OneDrive; last 14 days kept).
- Closing the window hides it to the tray so reminders keep working; quit from the tray menu.
- Import your old `log.csv` from Reports -> "Import old log.csv".
- Build the installer with `npm run dist` (output `app/dist/Timesheets Setup 0.2.0.exe`); `npm run pack` gives an unpacked folder. "Start with Windows" in Settings only makes sense from the installed app, not `npm run dev`.
- Design/decisions: `docs/DESIGN.md`. Schema: `docs/schema.sql` (the app loads it directly).
- **Sessions, to the second, in 24-hour time.** Log a task with Start and End (any two of Start / End / Duration give the third; quick presets 15m-2h) or a duration like `1h 1m 1s`, `45m 30s`, `1:01:01`. One task can have several start/end sessions, on different days: open it, "Add session", pick the date. Each day counts only its own sessions; the entry shows the total over all days. "Continue" (play button) starts a new session today on an earlier task.
- **Day log** (calendar icon, or click a date in Week / Entries): any date hour by hour, to the second: check-in, each work session, breaks (Lunch...), unlogged gaps (one click to log them or mark them as a break), check-out, and a 24-hour strip. Overlapping sessions are flagged.
- **Several tasks in parallel**: one focus timer at a time, with one-click switching (Today, tray menu, or Ctrl+Alt+S from anywhere) and pinned tasks. Tasks that overlap **share** the time, so it counts once; change the split (e.g. 70/30) in the Day log. **Background** tasks (builds, long test runs, AI agents) run beside the timer, show in the Day log, and add no hours.
- **Shortcuts**: Ctrl+Alt+L quick add and Ctrl+Alt+T start/stop the timer work from anywhere (both changeable in Settings); `?` opens Help. Reminder toasts in the app have Snooze 10 min / Log now. Check-out and archive can be undone. A session that ends after midnight is one row (22:00 to 01:00 = 3h, split over two days). Voice has any-language models (Tiny/Base) with a language picker. The tray tooltip names a running timer and the taskbar icon shows a green dot.
- **Away detection** (Settings -> General, default 10 minutes, 0 = off): while you are checked in, if there is no keyboard/mouse input for that long, or Windows locks / sleeps, the app asks when you return what to do with that time: keep it, remove it from the running timer (the timer is split and carries on), record it as an "Away" break, or log it as other work. Esc keeps the time, so nothing is ever removed unless you choose. Calls and reading have no input and can look like "away".
- **Voice dictation** (measured on real recordings: ~4-8% word errors in English with the English models; Tamil and Hindi need the 249 MB Small model, ~21-28% character errors; details in docs/DESIGN.md section 19).
- **Voice dictation (details)** (Settings -> Voice): click the mic beside a title or details field (or Ctrl+M, or the command palette) and speak; "Code review for Tracker, 45 minutes" fills the title, duration and project. Speech-to-text runs **locally** with a Whisper model (tiny.en 41 MB or base.en 77 MB) in a worker thread. Audio is held in memory only and discarded; nothing is recorded to disk or sent anywhere. The one-time model download (from huggingface.co) is started by a button and is the only network use; transcription itself runs with remote access disabled. The installer does not bundle a model.
- **PIN lock** (Settings -> Security): scrypt-hashed PIN; locks at app start, when Windows locks the screen, after being hidden in the tray for N minutes, or via tray "Lock now". While locked, every data call is refused by the main process, and wrong PINs are rate-limited. It is an app lock, not disk encryption (the .db file is not encrypted; use BitLocker).
- **Icon**: regenerate with `cd app && npx electron build/make-icon.cjs` (writes `resources/icon.png` and `build/icon.ico`).
- **UI**: light/dark/system theme, toasts with Undo, `Ctrl+K` command palette, shortcuts `N` (new entry) and `/` (search), Week grid page, day timeline, project colours, first-run setup. Insights estimates presence from logged time on days without a check-out (marked "estimated").

## The website (`app/src/server`, `app/src/web`)
The same screens in a browser, for laptop, phone, office PC or virtual machine. Not online yet: it runs on this PC.

```
cd app
npm run web:build     # builds dist/web (site) and dist/server
npm run web           # http://localhost:4820, this PC only
npm run web:lan       # also reachable from a phone on the same Wi-Fi (not encrypted: trusted networks only)
```
- Data: `TimesheetsServer` in your user folder (`TIMESHEETS_DATA` changes it). It is separate from the desktop app's data; move entries with Settings -> Data & backup on both sides.
- The first account can be created on this PC, or elsewhere with the setup code printed at start. After that, sign-up is closed unless `TIMESHEETS_OPEN_SIGNUP=1`.
- Desktop app only: global shortcuts, tray, away detection, voice, PIN, reminders while closed.
