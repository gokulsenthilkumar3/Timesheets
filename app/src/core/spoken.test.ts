import { describe, it, expect } from 'vitest'
import { interpretSpoken, findDuration, findName, applyVocabulary, isNoise } from './spoken'

describe('spoken duration', () => {
  const m = (s: string) => findDuration(s)?.minutes
  it('digits and words', () => {
    expect(m('code review, 45 minutes')).toBe(45)
    expect(m('sprint planning, two hours')).toBe(120)
    expect(m('an hour and a half')).toBe(90)
    expect(m('1 hour and 30 minutes')).toBe(90)
    expect(m('one and a half hours')).toBe(90)
    expect(m('half an hour')).toBe(30)
    expect(m('twenty five minutes')).toBe(25)
    expect(m('forty-five minutes')).toBe(45)
    expect(m('2.5 hours')).toBe(150)
    expect(m('an hour')).toBe(60)
  })
  it('none / absurd', () => { expect(m('fixed the bug')).toBeUndefined(); expect(m('0 minutes')).toBeUndefined(); expect(m('99 hours')).toBeUndefined() })
  it('takes the last one', () => { expect(m('met for 10 minutes then coded for 2 hours')).toBe(120) })
})

describe('interpretSpoken', () => {
  it('strips a trailing duration and finds the project', () => {
    const r = interpretSpoken('Code review of pull request 482 for the tracker project, 45 minutes.', ['Tracker', 'EverGreen'])
    expect(r).toMatchObject({ minutes: 45, project: 'Tracker', title: 'Code review of pull request 482 for the tracker project' })
  })
  it('strips "for N"', () => { expect(interpretSpoken('Sprint planning with the team for two hours').title).toBe('Sprint planning with the team') })
  it('keeps the sentence when the duration is in the middle', () => {
    const r = interpretSpoken('Spent an hour and a half fixing the stock posting bug.')
    expect(r.minutes).toBe(90); expect(r.title).toBe('Spent an hour and a half fixing the stock posting bug')
  })
  it('splits a long note into title and details', () => {
    const r = interpretSpoken('Reviewed the rice mill stock posting flow with the finance team and found two edge cases around byproducts. Need to follow up on the oil mill flow next week and update the migration notes before release.')
    expect(r.title.endsWith('byproducts')).toBe(true); expect(r.details).toMatch(/^Need to follow up/)
  })
  it('plain text passes through', () => { expect(interpretSpoken('fixed login bug')).toEqual({ title: 'Fixed login bug', details: undefined, minutes: undefined, project: undefined }) })
})

describe('helpers', () => {
  it('findName: whole words, longest wins', () => {
    expect(findName('worked on rice mill flow', ['Rice', 'Rice Mill'])).toBe('Rice Mill')
    expect(findName('priced it', ['Rice'])).toBeNull()
    expect(findName('the tracker', ['Tracker'])).toBe('Tracker')
  })
  it('vocabulary replaces whole words, case-insensitively', () => {
    expect(applyVocabulary('flow for forever green. Forever  green again', 'forever green = EverGreen')).toBe('flow for EverGreen. EverGreen again')
    expect(applyVocabulary('x', 'bad line\n=nothing\na=')).toBe('x')
  })
  it('noise filter', () => { for (const n of ['Thank you.', '[BLANK_AUDIO]', ' you ', '', '(silence)']) expect(isNoise(n)).toBe(true); expect(isNoise('Fixed the bug')).toBe(false) })
})

describe('isNoise keeps every writing system', () => {
  it('drops silence hallucinations and empty output', () => { for (const t of ['', '  ', '.', '...', 'Thank you.', 'you', '[BLANK_AUDIO]', '(silence)', 'Okay.']) expect(isNoise(t), t).toBe(true) })
  it('keeps real text in Latin and non-Latin scripts', () => {
    for (const t of ['पुलिस ने कहा कि शव लगभग एक दिन पुराना है.', 'ஆறு மைல்கள் அகலம் கொண்ட அமேசான் ஆறு', '今日はリリースノートを書きました', 'كتبت ملاحظات الإصدار', 'Wrote the release notes', 'Écrit les notes de version', 'Escribí las notas'])
      expect(isNoise(t), t).toBe(false)
  })
})
