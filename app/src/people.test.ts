import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import * as api from './main/api'
import { closeDb, openDb } from './main/db'
beforeEach(() => { openDb(':memory:') }); afterEach(() => closeDb())

describe('people', () => {
  it('can be added before any task uses them, and are offered in tasks', () => {
    api.addPerson(' @Ravi '); expect(api.listTasks().people).toEqual(['Ravi'])
    api.saveTask({ title: 'A', assignee: 'Mina', created_by: 'ravi' }); expect(api.listTasks().people).toEqual(['Mina', 'Ravi'])
    expect(api.listPeople()).toEqual([{ name: 'Mina', doing: 1, asked: 0, tasks: 1 }, { name: 'Ravi', doing: 0, asked: 1, tasks: 1 }])
  })
  it('refuses empty names, Me and doubles', () => { api.addPerson('Ravi'); for (const n of ['', ' ', 'me', 'ME', 'RAVI']) expect(() => api.addPerson(n), n).toThrow() })
  it('renames on every task, and joins two', () => {
    api.addPerson('Rav'); api.addPerson('Mina'); const t = api.saveTask({ title: 'A', assignee: 'Rav', created_by: 'Rav' })
    api.renamePerson('Rav', 'Ravi'); expect(api.getTask(t.id)).toMatchObject({ assignee: 'Ravi', created_by: 'Ravi' })
    api.renamePerson('Ravi', 'mina'); expect(api.listTasks().people).toEqual(['mina'])
  })
  it('is only removed when no task has the name, also not a deleted one', () => {
    api.addPerson('Mina'); const t = api.saveTask({ title: 'A', assignee: 'Mina' }); expect(() => api.deletePerson('Mina')).toThrow('still on tasks'); api.deleteTask(t.id); expect(() => api.deletePerson('Mina')).toThrow()
    api.saveTask({ id: t.id, assignee: null }); expect(api.deletePerson('mina')).toEqual([])
  })
  it('survives a broken setting', () => { api.setSetting('people', '{oops'); expect(api.listPeople()).toEqual([]); api.addPerson('A'); expect(api.listTasks().people).toEqual(['A']) })
})
describe('lists', () => {
  it('makes a tag before it is used', () => { api.addTag('#urgent'); expect(api.lists().tags.map(t => t.name)).toEqual(['urgent']); expect(() => api.addTag('Urgent')).toThrow('exists'); expect(() => api.addTag('a,b')).toThrow(); expect(() => api.addTag(' # ')).toThrow() })
  it('archives only what nothing uses', () => {
    api.saveTask({ title: 'A', category: 'Dev' }); const n = api.lists().categories.length, ids = api.archiveUnused('category'); expect(ids).toHaveLength(n - 1); expect(api.lists().categories.map(c => c.name)).toEqual(['Dev'])
    expect(() => api.archiveUnused('tag')).toThrow(); api.unarchiveLookup('category', ids[0]); expect(api.lists().categories).toHaveLength(2)
  })
})
