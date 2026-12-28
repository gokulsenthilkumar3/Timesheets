# Timesheets

A private work log for Windows. Write down what you do as you do it, see where the week went, and turn it into a report when someone asks.

**[Download for Windows](https://github.com/gokulsenthilkumar3/Timesheets/releases/latest)** · [Guide](docs/GUIDE.md) · [Design notes](docs/DESIGN.md)

![A walk through the app: start a timer, then look at tasks, the day, the week, insights and a report](docs/images/demo.webp)

<sub>All names and hours in these pictures are made up.</sub>

## What it does

- **Log work** with a timer, a start and end time, or just `45m`. Ctrl+Alt+L works from any program.
- **Work on several things at once.** Switch with one click; time that overlaps is shared, so it counts once.
- **Find the gaps.** The day view shows every hour, including the time you forgot to log.
- **Plan tasks** on a board, a list or a calendar, and start the timer from any of them.
- **Look back** with insights, goals, achievements and a weekly review.
- **Report** as PDF, CSV or text.
- **Keep it private.** Everything stays in one file on your PC, with hourly backups and an optional PIN. No account needed.

| Tasks | Day |
| --- | --- |
| ![Task board sorted by due date](docs/images/tasks.webp) | ![One day hour by hour, with gaps](docs/images/day.webp) |
| **Week** | **Insights** |
| ![Hours per project and day](docs/images/week.webp) | ![Hours per day and share per project](docs/images/insights.webp) |

## Install

1. Download `Timesheets-Setup-0.9.0.exe` from [Releases](https://github.com/gokulsenthilkumar3/Timesheets/releases/latest).
2. Run it. The installer is not signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

Your log is kept in `%APPDATA%\timesheets`. It is never part of this repository.

## Build it yourself

You need Node.js 24 or newer.

```
cd app
npm install
npm run dev      # run with hot reload
npm test         # tests
npm run dist     # build the installer into app/dist
```

Made with Electron, React, TypeScript and the SQLite that comes with Node.

| Folder | What is in it |
| --- | --- |
| `app/src/core` | Rules: time, sharing, dates |
| `app/src/main` | Data and the desktop app |
| `app/src/renderer` | Screens |
| `app/src/server`, `app/src/web` | A website version, for later |
| `docs` | Guide, design notes, database |

## What comes next

The desktop app is the focus. There is also a website version that runs on one PC with its own local data; putting it online comes later.
