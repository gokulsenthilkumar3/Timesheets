import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

export function dbPath(): string {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'timesheets.db')
}
