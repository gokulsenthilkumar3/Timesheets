# Review, research and validation (2026-12-22)

Scope: whole app (main process, IPC, DB, lock, scheduler, UI) at commit 62ee4d5, plus the changes made from this review.

## Findings and what was done
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | `addLookup/archiveLookup` interpolated a table name received over IPC into SQL. Renderer is trusted local code with a strict CSP, so exploitation needs a renderer compromise, but it is a classic injection shape. | Medium (defence in depth) | Fixed: whitelist; tests incl. `constructor`, `entry`, injected strings |
| 2 | Deleted entries were never purged although the UI promises 30-day trash. | Low | Fixed: purge at app start |
| 3 | Blank/0 "target hours" gave NaN/Infinity in the progress bar and insights. | Low | Fixed: single `targetMinutes()` with fallback to 8h; tests |
| 4 | A timer left running overnight would be stopped the next day with ~24h+ minutes, wrecking totals. | Medium (data accuracy) | Fixed: capped at end of its own day; test |
| 5 | A day never checked out was silently estimated forever; there was no way to correct it. | Medium (data accuracy) | Fixed: Today banner "Close it at HH:MM" (`openDays` / `closeDay`, also ends that day's timer and break, marks the check-out as edited); tests |
| 6 | PIN lockout counter lived in memory, so restarting the app reset the brute-force delay. | Medium | Fixed: persisted in protected `pin_*` settings; test simulates relaunch |
| 7 | Entries page silently truncated at 500 rows. | Low | Fixed: limit 1000 plus an explicit notice (reports/CSV are unlimited) |
| 8 | Reminder delivery on Windows could not be verified from inside the app. | Medium (core feature) | Added "Send test notification" in Settings -> Reminders |
| 9 | Break end in the same millisecond as its start violated a CHECK constraint (found as a flaky test). | Low | Fixed earlier (`closeBreaks`) |

## Research notes
- Windows toasts need an app identity (Start-menu shortcut with AppUserModelID). Electron docs and Microsoft guidance say this explicitly. Validation: the unpacked build calls `setAppUserModelId('com.personal.timesheets')` (same as installer `appId`); Windows already had a `Timesheets.lnk` and the test notification reported `show` (accepted). Could not verify visually, so the test button exists. Focus Assist / Do-not-disturb can still hide toasts.
- `node:sqlite` works inside Electron 45 with FTS5; chosen because `better-sqlite3` has no prebuilt binary for this Electron and there is no MSVC toolchain.
- WCAG 2.2: 24px targets, contrast, visible focus; applied in the redesign.

## Validation results
- `tsc --noEmit`: clean. Unit/integration tests: 55 passing (time math, reminder rules, API/SQL, insights, week grid, lock, review fixes, SQLite `integrity_check` and `foreign_key_check` after a busy session).
- Production build, `electron-builder --dir` and NSIS installer build: OK. Packaged exe starts, creates its DB, accepts a toast.
- UI driven through the Chrome DevTools protocol on a throwaway profile: onboarding, log via Enter, delete + undo, Shift+Enter timer, check-out dialog, Ctrl+K palette, all 8 pages, week-cell dialog, light theme, 800px layout. No console errors.
- Security checks: `contextIsolation` on, `nodeIntegration` off, `sandbox` on, CSP `default-src 'self'`, navigation and new windows blocked, IPC limited to exported API functions, every data call refused while locked, `pin_*` settings unreadable/unwritable through the settings API, scrypt PIN hash with per-PIN salt.
- `npm audit --omit=dev`: 0 vulnerabilities. Full audit still lists 4-5 moderate/high items inside the packaging toolchain (electron-builder -> minimatch/plist/semver); these are build-time only and not shipped. Fixing needs `npm audit fix --force` (breaking), deliberately not done.

## Known limits (accepted or planned)
- The database file is not encrypted; PIN is an application lock (BitLocker recommended). Someone with file access can read or edit the DB.
- Installer is unsigned (SmartScreen warning) and uses no auto-update.
- Schema is the v1 baseline; future changes need `if (user_version < N)` migration blocks in `db.ts`.
- Legacy CSV import does not support quoted fields spanning several lines.
- No idle detection yet; toast notifications have no Snooze button (they re-arm by interval).
- Starting a timer on a day already checked out does not reopen the day.
