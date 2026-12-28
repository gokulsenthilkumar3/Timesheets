# Guide

How each part of Timesheets works. The short version is in the [README](../README.md); the reasons behind it are in [DESIGN.md](DESIGN.md).

## Sessions
Log a task with Start and End (any two of Start / End / Duration give the third; quick presets 15m-2h) or a duration like `1h 1m 1s`, `45m 30s`, `1:01:01`. One task can have several start/end sessions, on different days: open it, "Add session", pick the date. Each day counts only its own sessions; the entry shows the total over all days. "Continue" (play button) starts a new session today on an earlier task.

## Day log
Open it with the calendar icon, or click a date in Week or Entries. It shows any date hour by hour, to the second: check-in, each work session, breaks (Lunch...), unlogged gaps (one click to log them or mark them as a break), check-out, and a 24-hour strip. Overlapping sessions are flagged.

## Several tasks at once
One focus timer at a time, with one-click switching (Today, tray menu, or Ctrl+Alt+S from anywhere) and pinned tasks. Tasks that overlap **share** the time, so it counts once; change the split (e.g. 70/30) in the Day log. **Background** tasks (builds, long test runs, AI agents) run beside the timer, show in the Day log, and add no hours.

## Shortcuts
Ctrl+Alt+L quick add and Ctrl+Alt+T start/stop the timer work from anywhere (both changeable in Settings); `?` opens Help. Reminder toasts in the app have Snooze 10 min / Log now. Check-out and archive can be undone. A session that ends after midnight is one row (22:00 to 01:00 = 3h, split over two days). Voice has any-language models (Tiny/Base) with a language picker. The tray tooltip names a running timer and the taskbar icon shows a green dot.

## Away detection
Set it under Settings, General (10 minutes at first, 0 turns it off). While you are checked in, if there is no keyboard/mouse input for that long, or Windows locks / sleeps, the app asks when you return what to do with that time: keep it, remove it from the running timer (the timer is split and carries on), record it as an "Away" break, or log it as other work. Esc keeps the time, so nothing is ever removed unless you choose. Calls and reading have no input and can look like "away".

## Voice
Measured on real recordings: ~4-8% word errors in English with the English models; Tamil and Hindi need the 249 MB Small model, ~21-28% character errors; details in [DESIGN.md](DESIGN.md), section 19.

Turn it on under Settings, Voice. Click the mic beside a title or details field (or Ctrl+M, or Search) and speak; "Code review for Tracker, 45 minutes" fills the title, duration and project. Speech-to-text runs **locally** with a Whisper model (tiny.en 41 MB or base.en 77 MB) in a worker thread. Audio is held in memory only and discarded; nothing is recorded to disk or sent anywhere. The one-time model download (from huggingface.co) is started by a button and is the only network use; transcription itself runs with remote access disabled. The installer does not bundle a model.

## PIN lock
Set it under Settings, Security. The PIN is stored as a scrypt hash. The app locks at app start, when Windows locks the screen, after being hidden in the tray for N minutes, or via tray "Lock now". While locked, every data call is refused by the main process, and wrong PINs are rate-limited. It is an app lock, not disk encryption (the .db file is not encrypted; use BitLocker).

## The screens
Light/dark/system theme, toasts with Undo, `Ctrl+K` search, shortcuts `N` (new entry) and `/` (search), Week grid page, day timeline, project colours, first-run setup. Insights estimates presence from logged time on days without a check-out (marked "estimated").

## Backups
The app makes a backup every hour in `TimesheetsBackups` in your user folder, not in OneDrive, and keeps the last 14 days. Restore one under Settings, Data & backup.

## Window and tray
Closing the window hides it to the tray so reminders keep working. Quit from the tray menu. "Start with Windows" in Settings only makes sense in the installed app.

## Icon
Regenerate it with `cd app && npx electron build/make-icon.cjs`. It writes the desktop and website icons. Give website icons a new name when the logo changes.

## The website
The same screens in a browser. It is not online; it runs on one PC and is meant for later. The desktop app does not need it.

```
cd app
npm run web:build     # builds dist/web (site) and dist/server
npm run web           # http://localhost:4820, this PC only
npm run web:lan       # also from a phone on the same Wi-Fi (not encrypted: trusted networks only)
```

- `start-website.cmd` starts it with a double click.
- Data is in `TimesheetsServer` in your user folder; `TIMESHEETS_DATA` changes that. Connect the desktop app under Settings, Website to keep both in sync.
- The first account can be created on this PC, or elsewhere with the setup code printed at start. After that sign-up is closed unless `TIMESHEETS_OPEN_SIGNUP=1`.
- Only the desktop app has global shortcuts, the tray, away detection, voice, the PIN and reminders while closed.
- Putting it online: [HOSTING.md](HOSTING.md).
