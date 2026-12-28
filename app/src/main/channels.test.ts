import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import * as api from './api'
import { isReadCall } from './channels'

// Every function exported by api.ts is either a read or a write. Adding one without listing it here fails this test on purpose.
const READS = ['hasWork', 'listReviews', 'getIdlePending', 'getReview', 'getSettings', 'getSnoozes', 'day', 'dayLog', 'entriesCsv', 'entrySessions', 'insights', 'listEntries', 'listReminders', 'lists', 'missingDays', 'reportMarkdown', 'today', 'weekGrid', 'openDays', 'quickTasks', 'listTasks', 'getTask', 'listTaskExtras', 'getTaskFile', 'listPlan', 'dayLoad', 'listLoad', 'listWeekWork', 'insightsPlan', 'insightsMore', 'listGoals', 'listLibrary', 'reportData', 'listLoggedDays', 'listCalendar', 'listPeople']
const WRITES = ['addLookup', 'archiveLookup', 'unarchiveLookup', 'checkIn', 'checkOut', 'closeDay', 'continueEntry', 'deleteBreak', 'deleteEntry', 'endBreak', 'importLegacyCsv', 'purgeTrash',
  'recordAway', 'reopenDay', 'resolveIdle', 'restoreEntry', 'saveBreak', 'saveEntry', 'saveReminder', 'saveReview', 'setColor', 'setDayTimes', 'setDayType', 'setSetting', 'snoozeReminders',
  'startBreak', 'startTimer', 'stopTimer', 'toggleStar', 'toggleTimer', 'stopEntry', 'togglePin', 'setShares', 'saveTask', 'completeTask', 'moveTask', 'deleteTask', 'restoreTask', 'startTask', 'saveTaskStatuses', 'saveTasks', 'deleteTasks', 'restoreTasks', 'saveComment', 'deleteComment', 'addTaskFile', 'deleteTaskFile', 'importTasks', 'moveSession', 'savePlan', 'deletePlan', 'startPlan', 'planTask', 'postponeTask', 'logPlan', 'copyWeek', 'saveGoal', 'deleteGoal', 'saveLookup', 'mergeLookup', 'deleteLookup', 'addPerson', 'renamePerson', 'deletePerson', 'addTag', 'archiveUnused']
// helpers that are exported for tests/other modules but are not callable from the UI
const INTERNAL = ['isRealDate', 'targetMinutes', 'peopleNames']

describe('read/write classification of the IPC surface', () => {
  const fns = Object.keys(api).filter(k => typeof (api as any)[k] === 'function')
  it('every exported function is classified', () => {
    const known = new Set([...READS, ...WRITES, ...INTERNAL]); const missing = fns.filter(f => !known.has(f))
    expect(missing, 'classify these in channels.test.ts (and channels.ts if they only read)').toEqual([])
  })
  it('reads are treated as reads (no refresh loop)', () => { for (const n of READS) expect(isReadCall(n), n).toBe(true) })
  it('writes are treated as writes (screens refresh)', () => { for (const n of WRITES) expect(isReadCall(n), n).toBe(false) })
  it('the lists contain no stale names', () => { for (const n of [...READS, ...WRITES, ...INTERNAL]) expect(fns, n).toContain(n) })
})
