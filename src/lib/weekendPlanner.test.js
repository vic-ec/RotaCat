import { describe, it, expect } from 'vitest'
import {
  approvedLeaveBySaturday,
  groupForCategory, saturdaysInRange, groupEntriesByWeekend, computeWeekendPlannerDrift, weekendPlannerChangedSince,
  saturdaysInMonth, nextWeekendSaturday, weekendCoverageSummary, isProfileAssignedToWeekend,
  isEvenWeekend, weekendExceptionRequestsBySaturday, weekendExceptionsForMonth, weekendHealthState, planWeekendPaste,
  planWeekendPasteAcrossMonths, planBatchRestore, resolveEffectiveCategory, resolveWeekendCategoryForDoctor,
  leaveCoveringSaturdays, splitPasteOnLeave,
} from './weekendPlanner'

describe('groupForCategory', () => {
  it('maps finer categories down to the 4 rotation groups', () => {
    expect(groupForCategory('MO')).toBe('MO')
    expect(groupForCategory('Registrar')).toBe('Registrar')
    expect(groupForCategory('EC_Intern')).toBe('COSMO')
    expect(groupForCategory('Intern')).toBe('COSMO')
    expect(groupForCategory('OT_Intern')).toBe('COSMOPsych')
  })

  // COSMO/COSMOPsych/EC_COSMO_Intern/OT_COSMO_Intern were retired from the
  // staff_category enum in Aug 2026 (folded into Intern/EC_Intern/OT_Intern,
  // with every existing row rewritten by that migration) — a raw category
  // value can never be one of these again, so they no longer map anywhere.
  it('returns null for the retired COSMO-named category values', () => {
    expect(groupForCategory('COSMO')).toBeNull()
    expect(groupForCategory('COSMOPsych')).toBeNull()
    expect(groupForCategory('EC_COSMO_Intern')).toBeNull()
    expect(groupForCategory('OT_COSMO_Intern')).toBeNull()
  })

  it('returns null for categories that never rotate weekends', () => {
    expect(groupForCategory('Consultant')).toBeNull()
    expect(groupForCategory('Locum')).toBeNull()
    expect(groupForCategory(null)).toBeNull()
    expect(groupForCategory(undefined)).toBeNull()
  })
})

describe('saturdaysInRange', () => {
  it('lists every Saturday in range starting from a Saturday', () => {
    expect(saturdaysInRange('2026-08-01', '2026-08-22')).toEqual([
      '2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22',
    ])
  })

  it('advances to the first Saturday on or after a non-Saturday start', () => {
    // 2026-08-03 is a Monday
    expect(saturdaysInRange('2026-08-03', '2026-08-16')).toEqual([
      '2026-08-08', '2026-08-15',
    ])
  })

  it('returns an empty list when no Saturday falls in range', () => {
    expect(saturdaysInRange('2026-08-03', '2026-08-04')).toEqual([])
  })
})

describe('groupEntriesByWeekend', () => {
  it('groups entries by weekend then by category group', () => {
    const entries = [
      { id: '1', weekend_saturday: '2026-08-01', profile_id: 'p1', category: 'MO' },
      { id: '2', weekend_saturday: '2026-08-01', profile_id: 'p2', category: 'EC_Intern' },
      { id: '3', weekend_saturday: '2026-08-08', profile_id: 'p3', category: 'Registrar' },
    ]
    const grouped = groupEntriesByWeekend(entries)
    expect(grouped.get('2026-08-01').MO).toEqual([entries[0]])
    expect(grouped.get('2026-08-01').COSMO).toEqual([entries[1]])
    expect(grouped.get('2026-08-08').Registrar).toEqual([entries[2]])
  })

  it('drops entries in a category with no rotation group', () => {
    const entries = [{ id: '1', weekend_saturday: '2026-08-01', profile_id: 'p1', category: 'Consultant' }]
    const grouped = groupEntriesByWeekend(entries)
    expect(grouped.size).toBe(0)
  })
})

describe('saturdaysInMonth', () => {
  it('lists every Saturday landing in the given calendar month', () => {
    // 2026-08-01 is a Saturday
    expect(saturdaysInMonth(2026, 8)).toEqual(['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22', '2026-08-29'])
  })

  it('advances to the first Saturday on/after the 1st for a month that doesn\'t start on one', () => {
    // 2026-09-01 is a Tuesday
    expect(saturdaysInMonth(2026, 9)).toEqual(['2026-09-05', '2026-09-12', '2026-09-19', '2026-09-26'])
  })
})

describe('nextWeekendSaturday', () => {
  it('returns the same date when it is already a Saturday', () => {
    expect(nextWeekendSaturday('2026-08-01')).toBe('2026-08-01')
  })

  it('advances to the next Saturday from a Sunday (not back to the day before)', () => {
    expect(nextWeekendSaturday('2026-08-02')).toBe('2026-08-08')
  })

  it('advances to the first Saturday on/after a midweek date', () => {
    expect(nextWeekendSaturday('2026-08-03')).toBe('2026-08-08') // Monday
  })
})

describe('weekendCoverageSummary', () => {
  it('reports open groups for a partially covered weekend', () => {
    const summary = weekendCoverageSummary({
      MO: [{ profile_id: 'p1' }],
      COSMO: [{ profile_id: 'p2' }],
    })
    expect(summary).toEqual({ filledGroups: 2, totalGroups: 4, openGroups: ['Registrar', 'COSMOPsych'] })
  })

  it('reports every group open for an empty weekend', () => {
    expect(weekendCoverageSummary({})).toEqual({
      filledGroups: 0, totalGroups: 4, openGroups: ['MO', 'Registrar', 'COSMO', 'COSMOPsych'],
    })
  })

  it('handles undefined (no entries fetched for this weekend at all)', () => {
    expect(weekendCoverageSummary(undefined).filledGroups).toBe(0)
  })
})

describe('weekendHealthState', () => {
  it('is red when no group is filled', () => {
    expect(weekendHealthState({})).toBe('red')
    expect(weekendHealthState(undefined)).toBe('red')
  })

  it('is amber when some but not all groups are filled', () => {
    expect(weekendHealthState({ MO: [{ profile_id: 'p1' }] })).toBe('amber')
  })

  it('is green when every group is filled', () => {
    expect(weekendHealthState({
      MO: [{ profile_id: 'p1' }], Registrar: [{ profile_id: 'p2' }],
      COSMO: [{ profile_id: 'p3' }], COSMOPsych: [{ profile_id: 'p4' }],
    })).toBe('green')
  })
})

describe('isProfileAssignedToWeekend', () => {
  it('finds a profile assigned to any group', () => {
    const bySaturday = { MO: [{ profile_id: 'p1' }], Registrar: [{ profile_id: 'p2' }] }
    expect(isProfileAssignedToWeekend(bySaturday, 'p2')).toBe(true)
  })

  it('returns false when the profile is not assigned that weekend', () => {
    const bySaturday = { MO: [{ profile_id: 'p1' }] }
    expect(isProfileAssignedToWeekend(bySaturday, 'p2')).toBe(false)
  })

  it('returns false for an undefined weekend (nothing planned yet)', () => {
    expect(isProfileAssignedToWeekend(undefined, 'p2')).toBe(false)
  })
})

describe('isEvenWeekend', () => {
  it('alternates strictly between consecutive Saturdays', () => {
    // 2026-08-01 is a Saturday
    const results = ['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22'].map(isEvenWeekend)
    expect(results[0]).not.toBe(results[1])
    expect(results[1]).not.toBe(results[2])
    expect(results[2]).not.toBe(results[3])
  })

  it('is stable/deterministic for the same date', () => {
    expect(isEvenWeekend('2026-08-01')).toBe(isEvenWeekend('2026-08-01'))
  })
})

describe('weekendExceptionRequestsBySaturday', () => {
  it('maps each request to its weekend by date_from', () => {
    const requests = [
      { id: 'r1', date_from: '2026-08-01', status: 'pending' },
      { id: 'r2', date_from: '2026-08-08', status: 'approved' },
    ]
    const map = weekendExceptionRequestsBySaturday(requests)
    expect(map.get('2026-08-01')).toEqual(requests[0])
    expect(map.get('2026-08-08')).toEqual(requests[1])
    expect(map.has('2026-08-15')).toBe(false)
  })

  it('returns an empty map for no requests', () => {
    expect(weekendExceptionRequestsBySaturday([]).size).toBe(0)
  })
})

describe('weekendExceptionsForMonth', () => {
  // Aug 29-30 sits wholly inside August; Aug 1 likewise. The Aug 31/Sep 1
  // pair is the month-straddling case that has to appear under BOTH months.
  const WITHIN_AUG = { id: 'r1', profile_id: 'p1', date_from: '2026-08-01', date_to: '2026-08-02', status: 'approved' }
  const SPANNING = { id: 'r2', profile_id: 'p2', date_from: '2026-10-31', date_to: '2026-11-01', status: 'pending' }
  const WITHIN_NOV = { id: 'r3', profile_id: 'p3', date_from: '2026-11-07', date_to: '2026-11-08', status: 'approved' }
  const ALL = [WITHIN_NOV, SPANNING, WITHIN_AUG]

  it('returns only the requests touching the given month', () => {
    expect(weekendExceptionsForMonth(ALL, 2026, 8)).toEqual([WITHIN_AUG])
  })

  it('lists a month-straddling weekend under BOTH of its months', () => {
    expect(weekendExceptionsForMonth(ALL, 2026, 10)).toEqual([SPANNING])
    expect(weekendExceptionsForMonth(ALL, 2026, 11)).toEqual([SPANNING, WITHIN_NOV])
  })

  it('lists a year-straddling weekend under both December and the next January', () => {
    const newYear = { id: 'r4', profile_id: 'p4', date_from: '2026-12-31', date_to: '2027-01-01', status: 'approved' }
    expect(weekendExceptionsForMonth([newYear], 2026, 12)).toEqual([newYear])
    expect(weekendExceptionsForMonth([newYear], 2027, 1)).toEqual([newYear])
    expect(weekendExceptionsForMonth([newYear], 2027, 2)).toEqual([])
  })

  it('sorts chronologically regardless of input order', () => {
    const result = weekendExceptionsForMonth(ALL, 2026, 11)
    expect(result.map(r => r.id)).toEqual(['r2', 'r3'])
  })

  it('keeps both approved and pending requests', () => {
    expect(weekendExceptionsForMonth(ALL, 2026, 11).map(r => r.status)).toEqual(['pending', 'approved'])
  })

  it('is empty for a month with no exceptions, and tolerates no requests at all', () => {
    expect(weekendExceptionsForMonth(ALL, 2026, 9)).toEqual([])
    expect(weekendExceptionsForMonth([], 2026, 8)).toEqual([])
    expect(weekendExceptionsForMonth(undefined, 2026, 8)).toEqual([])
  })
})

describe('computeWeekendPlannerDrift', () => {
  const shiftTypeCodes = { 'st-we08': 'WE_08', 'st-we20': 'WE_20', 'st-wd08': 'WD_08' }

  it('finds no drift when the draft matches the planner exactly', () => {
    const rosterEntries = [
      { profile_id: 'p1', date: '2026-08-01', shift_type_id: 'st-we08' },
      { profile_id: 'p2', date: '2026-08-02', shift_type_id: 'st-we20' },
    ]
    const plannerEntries = [
      { weekend_saturday: '2026-08-01', profile_id: 'p1' },
      { weekend_saturday: '2026-08-01', profile_id: 'p2' },
    ]
    expect(computeWeekendPlannerDrift(rosterEntries, plannerEntries, shiftTypeCodes)).toEqual([])
  })

  it('flags a doctor added to the planner after the draft was generated', () => {
    const rosterEntries = [
      { profile_id: 'p1', date: '2026-08-01', shift_type_id: 'st-we08' },
    ]
    const plannerEntries = [
      { weekend_saturday: '2026-08-01', profile_id: 'p1' },
      { weekend_saturday: '2026-08-01', profile_id: 'p2' },
    ]
    expect(computeWeekendPlannerDrift(rosterEntries, plannerEntries, shiftTypeCodes)).toEqual([
      { saturday: '2026-08-01', added: ['p2'], removed: [] },
    ])
  })

  it('flags a doctor removed from the planner after the draft was generated', () => {
    const rosterEntries = [
      { profile_id: 'p1', date: '2026-08-01', shift_type_id: 'st-we08' },
      { profile_id: 'p2', date: '2026-08-02', shift_type_id: 'st-we20' },
    ]
    const plannerEntries = [
      { weekend_saturday: '2026-08-01', profile_id: 'p1' },
    ]
    expect(computeWeekendPlannerDrift(rosterEntries, plannerEntries, shiftTypeCodes)).toEqual([
      { saturday: '2026-08-01', added: [], removed: ['p2'] },
    ])
  })

  it('ignores non-weekend shift codes and locum placeholders (null profile_id)', () => {
    const rosterEntries = [
      { profile_id: null, date: '2026-08-01', shift_type_id: 'st-we08' },
      { profile_id: 'p1', date: '2026-08-03', shift_type_id: 'st-wd08' },
    ]
    const plannerEntries = []
    expect(computeWeekendPlannerDrift(rosterEntries, plannerEntries, shiftTypeCodes)).toEqual([])
  })
})

// A date exactly `weeks` weeks from `dateStr` — an EVEN weeks shift always
// preserves isEvenWeekend parity (each week shifts the underlying
// days-since-epoch/7 count by exactly 1), which several tests below use to
// build a single source weekend guaranteed to share its target's parity
// without hand-computing/hardcoding which real dates are odd vs even.
function shiftWeeks(dateStr, weeks) {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + weeks * 7)
  return d.toISOString().slice(0, 10)
}

describe('planWeekendPaste', () => {
  const targetSaturdays = ['2026-05-02', '2026-05-09', '2026-05-16', '2026-05-23']
  // Same parity as targetSaturdays[0] (2 weeks earlier) — the single-source
  // tests below all use this so a source weekend lands on targetSaturdays[0]
  // exactly like before parity-based matching existed.
  const sourceSaturday = shiftWeeks(targetSaturdays[0], -2)

  it('fill-empty mode: inserts every copied entry into an empty target weekend', () => {
    const sourceWeekends = [
      { saturday: sourceSaturday, entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }, { groupKey: 'Registrar', profileId: 'p2', category: 'Registrar' }] },
    ]
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['p1', 'p2']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([
      { weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' },
      { weekendSaturday: '2026-05-02', groupKey: 'Registrar', profileId: 'p2', category: 'Registrar' },
    ])
    expect(plan.toDelete).toEqual([])
    expect(plan.skipped).toEqual([])
    expect(plan.unmatchedSourceCount).toBe(0)
  })

  it('fill-empty mode: skips a group that already has someone assigned in the target, leaving other groups untouched', () => {
    const sourceWeekends = [
      { saturday: sourceSaturday, entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }, { groupKey: 'Registrar', profileId: 'p2', category: 'Registrar' }] },
    ]
    const existingByWeekend = new Map([
      ['2026-05-02', { MO: [{ id: 'e9', profile_id: 'p9', category: 'MO' }] }],
    ])
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend,
      activeDoctorIds: new Set(['p1', 'p2']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([
      { weekendSaturday: '2026-05-02', groupKey: 'Registrar', profileId: 'p2', category: 'Registrar' },
    ])
    expect(plan.toDelete).toEqual([])
    expect(plan.skipped).toEqual([]) // a filled-group skip isn't a "skipped" anomaly, so it doesn't appear here
  })

  it('overwrite mode: deletes every existing entry on the target weekend and inserts the full copied set', () => {
    const sourceWeekends = [
      { saturday: sourceSaturday, entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] },
    ]
    const existing = { id: 'e9', weekend_saturday: '2026-05-02', profile_id: 'p9', category: 'Registrar' }
    const existingByWeekend = new Map([['2026-05-02', { Registrar: [existing] }]])
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend,
      activeDoctorIds: new Set(['p1']), mode: 'overwrite',
    })
    expect(plan.toDelete).toEqual([existing])
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' }])
  })

  it('overwrite mode: a copied profile can land even where they were previously assigned to a different group (that entry is being deleted anyway)', () => {
    const sourceWeekends = [{ saturday: sourceSaturday, entries: [{ groupKey: 'Registrar', profileId: 'p1', category: 'Registrar' }] }]
    const existingByWeekend = new Map([
      ['2026-05-02', { MO: [{ id: 'e1', weekend_saturday: '2026-05-02', profile_id: 'p1', category: 'MO' }] }],
    ])
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend,
      activeDoctorIds: new Set(['p1']), mode: 'overwrite',
    })
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-05-02', groupKey: 'Registrar', profileId: 'p1', category: 'Registrar' }])
    expect(plan.skipped).toEqual([])
  })

  it('skips a copied doctor who is no longer active', () => {
    const sourceWeekends = [{ saturday: sourceSaturday, entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] }]
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([])
    expect(plan.skipped).toEqual([{ reason: 'inactive', weekendIndex: 0, groupKey: 'MO', profileId: 'p1' }])
  })

  it('skips a copied doctor already assigned to a different group on the target weekend', () => {
    const sourceWeekends = [{ saturday: sourceSaturday, entries: [{ groupKey: 'Registrar', profileId: 'p1', category: 'Registrar' }] }]
    const existingByWeekend = new Map([
      ['2026-05-02', { MO: [{ id: 'e1', profile_id: 'p1', category: 'MO' }] }],
    ])
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend,
      activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([])
    expect(plan.skipped).toEqual([{ reason: 'already-assigned', weekendIndex: 0, groupKey: 'Registrar', profileId: 'p1' }])
  })

  it('matches by real calendar parity, not raw position — a 5-Saturday source month copied onto a 4-Saturday target keeps each group on the correct doctors', () => {
    // Mirrors the actual reported bug: August 2026 has 5 Saturdays (1, 8,
    // 15, 22, 29), September 2026 has 4 (5, 12, 19, 26) — the extra
    // Saturday shifts which index is odd/even between the two months, so
    // naive position-mapping (source[i] -> target[i]) put the wrong group
    // on every single September weekend.
    const augSaturdays = ['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22', '2026-08-29']
    const sepSaturdays = ['2026-09-05', '2026-09-12', '2026-09-19', '2026-09-26']
    const augFirstIsEven = isEvenWeekend(augSaturdays[0])

    // Group A works every Saturday of augSaturdays[0]'s own parity (3 of
    // the 5); Group B works the other parity (the remaining 2) — whichever
    // those actually are, isEvenWeekend decides, not this test.
    const sourceWeekends = augSaturdays.map(saturday => {
      const isGroupA = isEvenWeekend(saturday) === augFirstIsEven
      return { saturday, entries: [{ groupKey: isGroupA ? 'MO' : 'Registrar', profileId: isGroupA ? 'groupA' : 'groupB', category: isGroupA ? 'MO' : 'Registrar' }] }
    })

    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays: sepSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['groupA', 'groupB']), mode: 'fill-empty',
    })

    // Every inserted entry lands on a September Saturday of the SAME
    // parity as the doctor's own group actually worked in August.
    expect(plan.toInsert.length).toBeGreaterThan(0)
    for (const insert of plan.toInsert) {
      const shouldBeEven = insert.profileId === 'groupA' ? augFirstIsEven : !augFirstIsEven
      expect(isEvenWeekend(insert.weekendSaturday)).toBe(shouldBeEven)
    }
    // 5 source weekends, 4 targets — one parity's extra weekend has nowhere
    // to land.
    expect(plan.unmatchedSourceCount).toBe(1)
  })

  it('a single copied weekend (weekend granularity) pastes onto the specific chosen target regardless of parity', () => {
    // Adjacent Saturdays are always opposite parity — copying one specific
    // weekend and pasting it one week over is an extremely common case,
    // and must still work: there's no ambiguity to resolve for a single
    // source weekend, so parity bucketing doesn't apply to it at all.
    const source = '2026-08-01'
    const target = '2026-08-08' // guaranteed opposite parity from source
    expect(isEvenWeekend(source)).not.toBe(isEvenWeekend(target))

    const plan = planWeekendPaste({
      sourceWeekends: [{ saturday: source, entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] }],
      targetSaturdays: [target], existingByWeekend: new Map(), activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([{ weekendSaturday: target, groupKey: 'MO', profileId: 'p1', category: 'MO' }])
    expect(plan.unmatchedSourceCount).toBe(0)
  })

  it("drops source weekends beyond the target's same-parity length, without erroring", () => {
    const sourceWeekends = [0, 1, 2, 3, 4].map(i => ({
      saturday: shiftWeeks(sourceSaturday, i),
      entries: i === 4 ? [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] : [], // 5th weekend, no matching same-parity target
    }))
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([])
    expect(plan.unmatchedSourceCount).toBe(1)
  })

  it('names the dropped source weekend when the source runs longer', () => {
    const sourceWeekends = [0, 1, 2, 3, 4].map(i => ({
      saturday: shiftWeeks(sourceSaturday, i),
      entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }],
    }))
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.unmatchedSourceSaturdays).toEqual([shiftWeeks(sourceSaturday, 4)])
    expect(plan.unfilledTargets).toEqual([])
  })

  it('a target that runs a weekend longer is reported with the weekend it would repeat, and filled from it only when asked', () => {
    // 4 source weekends into 5 targets: the 5th target shares parity with
    // the 3rd, which received the 3rd source — so that is what repeats.
    const sourceWeekends = [0, 1, 2, 3].map(i => ({
      saturday: shiftWeeks(sourceSaturday, i),
      entries: [{ groupKey: 'MO', profileId: `p${i}`, category: 'MO' }],
    }))
    const fiveTargets = [...targetSaturdays, shiftWeeks(targetSaturdays[3], 1)]
    const base = { sourceWeekends, targetSaturdays: fiveTargets, existingByWeekend: new Map(), activeDoctorIds: new Set(['p0', 'p1', 'p2', 'p3']), mode: 'fill-empty' }

    const plan = planWeekendPaste(base)
    expect(plan.unfilledTargets).toEqual([{ saturday: fiveTargets[4], repeatOf: fiveTargets[2] }])
    expect(plan.unmatchedSourceCount).toBe(0)
    expect(plan.toInsert.map(i => i.weekendSaturday)).not.toContain(fiveTargets[4])

    const filled = planWeekendPaste({ ...base, fillExtraTargets: true })
    expect(filled.toInsert.filter(i => i.weekendSaturday === fiveTargets[4])).toEqual([
      { weekendSaturday: fiveTargets[4], groupKey: 'MO', profileId: 'p2', category: 'MO' },
    ])
    expect(filled.toInsert).toHaveLength(5)
  })

  it('within one target weekend, a profile copied into two groups only lands in the first (defensive dedupe)', () => {
    const sourceWeekends = [{
      saturday: sourceSaturday,
      entries: [
        { groupKey: 'MO', profileId: 'p1', category: 'MO' },
        { groupKey: 'Registrar', profileId: 'p1', category: 'Registrar' },
      ],
    }]
    const plan = planWeekendPaste({
      sourceWeekends, targetSaturdays, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' }])
    expect(plan.skipped).toEqual([{ reason: 'already-assigned', weekendIndex: 0, groupKey: 'Registrar', profileId: 'p1' }])
  })
})

describe('planWeekendPasteAcrossMonths', () => {
  it('weekend granularity: a single source weekend maps onto a single target weekend', () => {
    const targetSaturday = '2026-05-02'
    const sourceMonths = [[{ saturday: shiftWeeks(targetSaturday, -2), entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] }]]
    const targetMonths = [[targetSaturday]]
    const plan = planWeekendPasteAcrossMonths({
      sourceMonths, targetMonths, existingByWeekend: new Map(), activeDoctorIds: new Set(['p1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' }])
    expect(plan.unmatchedSourceCount).toBe(0)
  })

  it('month granularity: behaves exactly like a single call to planWeekendPaste', () => {
    const targetSaturdays = ['2026-05-02', '2026-05-09']
    const sourceMonths = [[
      { saturday: shiftWeeks(targetSaturdays[0], -2), entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] },
      { saturday: shiftWeeks(targetSaturdays[1], -2), entries: [{ groupKey: 'MO', profileId: 'p2', category: 'MO' }] },
    ]]
    const targetMonths = [targetSaturdays]
    const plan = planWeekendPasteAcrossMonths({
      sourceMonths, targetMonths, existingByWeekend: new Map(), activeDoctorIds: new Set(['p1', 'p2']), mode: 'fill-empty',
    })
    expect(plan.toInsert.map(e => e.weekendSaturday).sort()).toEqual([...targetSaturdays].sort())
  })

  it('quarter granularity: each month is matched against the SAME-INDEX target month only, never flattened across the quarter', () => {
    // Month 1 (Jan) has 2 weekends, month 2 (Feb) has 1 — a flattened
    // cross-month index would slide Feb's paste into March's target slot;
    // per-month mapping keeps Feb -> Feb regardless.
    const targetMonths = [
      ['2026-04-04', '2026-04-11'], // April (month 1 of target quarter)
      ['2026-05-02'], // May (month 2)
      ['2026-06-06'], // June (month 3)
    ]
    const sourceMonths = [
      [
        { saturday: shiftWeeks(targetMonths[0][0], -2), entries: [{ groupKey: 'MO', profileId: 'jan1', category: 'MO' }] },
        { saturday: shiftWeeks(targetMonths[0][1], -2), entries: [{ groupKey: 'MO', profileId: 'jan2', category: 'MO' }] },
      ],
      [
        { saturday: shiftWeeks(targetMonths[1][0], -2), entries: [{ groupKey: 'MO', profileId: 'feb1', category: 'MO' }] },
      ],
      [
        { saturday: shiftWeeks(targetMonths[2][0], -2), entries: [{ groupKey: 'MO', profileId: 'mar1', category: 'MO' }] },
      ],
    ]
    const plan = planWeekendPasteAcrossMonths({
      sourceMonths, targetMonths, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['jan1', 'jan2', 'feb1', 'mar1']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual(expect.arrayContaining([
      { weekendSaturday: '2026-04-04', groupKey: 'MO', profileId: 'jan1', category: 'MO' },
      { weekendSaturday: '2026-04-11', groupKey: 'MO', profileId: 'jan2', category: 'MO' },
      { weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'feb1', category: 'MO' },
      { weekendSaturday: '2026-06-06', groupKey: 'MO', profileId: 'mar1', category: 'MO' },
    ]))
    expect(plan.toInsert).toHaveLength(4)
  })

  it('counts a whole dropped source month (quarter longer than the target) toward unmatchedSourceCount', () => {
    const targetMonths = [['2026-04-04']] // only one target month available
    const sourceMonths = [
      [{ saturday: shiftWeeks(targetMonths[0][0], -2), entries: [{ groupKey: 'MO', profileId: 'p1', category: 'MO' }] }],
      [
        { saturday: '2026-01-03', entries: [{ groupKey: 'MO', profileId: 'p2', category: 'MO' }] },
        { saturday: '2026-01-10', entries: [{ groupKey: 'MO', profileId: 'p3', category: 'MO' }] },
      ],
    ]
    const plan = planWeekendPasteAcrossMonths({
      sourceMonths, targetMonths, existingByWeekend: new Map(),
      activeDoctorIds: new Set(['p1', 'p2', 'p3']), mode: 'fill-empty',
    })
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-04-04', groupKey: 'MO', profileId: 'p1', category: 'MO' }])
    expect(plan.unmatchedSourceCount).toBe(2) // the entire 2nd source month's weekends dropped wholesale
  })
})

describe('planBatchRestore', () => {
  it('restores a pure-remove batch (a Clear) by re-inserting every row', () => {
    const batchChanges = [
      { weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'remove' },
      { weekend_saturday: '2026-05-02', category: 'Registrar', profile_id: 'p2', action: 'remove' },
    ]
    const plan = planBatchRestore({ batchChanges, existingByWeekend: new Map(), activeDoctorIds: new Set(['p1', 'p2']) })
    expect(plan.toInsert).toEqual([
      { weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' },
      { weekendSaturday: '2026-05-02', groupKey: 'Registrar', profileId: 'p2', category: 'Registrar' },
    ])
    expect(plan.toDelete).toEqual([])
  })

  it('restores a pure-add batch (a paste) by removing every row that\'s still there', () => {
    const stillThere = { id: 'e1', profile_id: 'p1', category: 'MO' }
    const batchChanges = [{ weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'add' }]
    const existingByWeekend = new Map([['2026-05-02', { MO: [stillThere] }]])
    const plan = planBatchRestore({ batchChanges, existingByWeekend, activeDoctorIds: new Set(['p1']) })
    expect(plan.toDelete).toEqual([stillThere])
    expect(plan.toInsert).toEqual([])
  })

  it('a no-longer-there add row is a silent no-op, not an error', () => {
    const batchChanges = [{ weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'add' }]
    const plan = planBatchRestore({ batchChanges, existingByWeekend: new Map(), activeDoctorIds: new Set(['p1']) })
    expect(plan.toDelete).toEqual([])
    expect(plan.skipped).toEqual([])
  })

  it('restores a MIXED batch (an overwrite paste) correctly: re-inserts the removed rows AND removes the added rows', () => {
    const stillThere = { id: 'e9', profile_id: 'p3', category: 'Registrar' }
    const batchChanges = [
      { weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'remove' }, // was overwritten away
      { weekend_saturday: '2026-05-02', category: 'Registrar', profile_id: 'p3', action: 'add' }, // the overwrite's own insert
    ]
    const existingByWeekend = new Map([['2026-05-02', { Registrar: [stillThere] }]])
    const plan = planBatchRestore({ batchChanges, existingByWeekend, activeDoctorIds: new Set(['p1', 'p3']) })
    expect(plan.toInsert).toEqual([{ weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' }])
    expect(plan.toDelete).toEqual([stillThere])
  })

  it('skips restoring a doctor no longer active', () => {
    const batchChanges = [{ weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'remove' }]
    const plan = planBatchRestore({ batchChanges, existingByWeekend: new Map(), activeDoctorIds: new Set() })
    expect(plan.toInsert).toEqual([])
    expect(plan.skipped).toEqual([{ reason: 'inactive', saturday: '2026-05-02', groupKey: 'MO', profileId: 'p1' }])
  })

  it('skips restoring a doctor already assigned to a different group on that weekend now', () => {
    const batchChanges = [{ weekend_saturday: '2026-05-02', category: 'Registrar', profile_id: 'p1', action: 'remove' }]
    const existingByWeekend = new Map([['2026-05-02', { MO: [{ id: 'e1', profile_id: 'p1', category: 'MO' }] }]])
    const plan = planBatchRestore({ batchChanges, existingByWeekend, activeDoctorIds: new Set(['p1']) })
    expect(plan.toInsert).toEqual([])
    expect(plan.skipped).toEqual([{ reason: 'already-assigned', saturday: '2026-05-02', groupKey: 'Registrar', profileId: 'p1' }])
  })

  it('silently (uncounted) skips restoring into a group someone else has since filled', () => {
    const batchChanges = [{ weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'remove' }]
    const existingByWeekend = new Map([['2026-05-02', { MO: [{ id: 'e2', profile_id: 'p9', category: 'MO' }] }]])
    const plan = planBatchRestore({ batchChanges, existingByWeekend, activeDoctorIds: new Set(['p1']) })
    expect(plan.toInsert).toEqual([])
    expect(plan.skipped).toEqual([])
  })

  it('re-inserts multiple removed doctors in the same group on the same weekend (all absent from the live snapshot)', () => {
    const batchChanges = [
      { weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p1', action: 'remove' },
      { weekend_saturday: '2026-05-02', category: 'MO', profile_id: 'p2', action: 'remove' },
    ]
    const plan = planBatchRestore({ batchChanges, existingByWeekend: new Map(), activeDoctorIds: new Set(['p1', 'p2']) })
    expect(plan.toInsert).toEqual([
      { weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p1', category: 'MO' },
      { weekendSaturday: '2026-05-02', groupKey: 'MO', profileId: 'p2', category: 'MO' },
    ])
  })
})

describe('resolveEffectiveCategory', () => {
  it('passes through every non-ambiguous category unchanged and resolved', () => {
    for (const category of ['MO', 'Registrar', 'Consultant', 'Locum', 'EC_Intern', null, undefined]) {
      expect(resolveEffectiveCategory({ category, profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId: new Map() }))
        .toEqual({ category: category ?? null, resolved: true })
    }
  })

  // Real boundary case (doctor 598ccb0a-2958-44ce-92d0-72d593746cf0,
  // "CodeSpace"): two OT rotations overlap for Aug 5-31 (2026-07-01 to
  // 2026-08-31, and 2026-08-05 onward with no end). The most-recently-
  // STARTED row must win, not array order.
  it('resolves the most recently started rotation when two rows overlap for the same date', () => {
    const rotationsByDoctorId = new Map([
      ['codespace', [
        { start_date: '2026-07-01', end_date: '2026-08-31', rotation_type: 'OT' },
        { start_date: '2026-08-05', end_date: null, rotation_type: 'OT' },
      ]],
    ])
    const result = resolveEffectiveCategory({
      category: 'Intern', profileId: 'codespace', targetDate: '2026-08-15', rotationsByDoctorId,
    })
    expect(result).toEqual({ category: 'OT_Intern', resolved: true })
  })

  it('picks the most-recently-started row even when it is listed first in the array', () => {
    const rotationsByDoctorId = new Map([
      ['p1', [
        { start_date: '2026-08-05', end_date: null, rotation_type: 'EC' }, // most recent, listed first
        { start_date: '2026-07-01', end_date: '2026-08-31', rotation_type: 'OT' },
      ]],
    ])
    expect(resolveEffectiveCategory({ category: 'Intern', profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId }))
      .toEqual({ category: 'EC_Intern', resolved: true })
  })

  it('resolves an Intern with an EC rotation to EC_Intern', () => {
    const rotationsByDoctorId = new Map([['p1', [{ start_date: '2026-01-01', end_date: null, rotation_type: 'EC' }]]])
    expect(resolveEffectiveCategory({ category: 'Intern', profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId }))
      .toEqual({ category: 'EC_Intern', resolved: true })
  })

  // Real case: an Intern with no intern_rotations row
  // at all — falls back to the plain base category, flagged unresolved
  // rather than guessed.
  it('falls back to the base category, unresolved, when no rotation covers the target date', () => {
    expect(resolveEffectiveCategory({ category: 'Intern', profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId: new Map() }))
      .toEqual({ category: 'Intern', resolved: false })
  })

  it('falls back when a rotation row exists but does not cover the target date (starts later)', () => {
    const rotationsByDoctorId = new Map([['p1', [{ start_date: '2026-09-01', end_date: null, rotation_type: 'OT' }]]])
    expect(resolveEffectiveCategory({ category: 'Intern', profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId }))
      .toEqual({ category: 'Intern', resolved: false })
  })

  it('accepts a plain object keyed by profileId, not just a Map', () => {
    const rotationsByDoctorId = { p1: [{ start_date: '2026-01-01', end_date: null, rotation_type: 'OT' }] }
    expect(resolveEffectiveCategory({ category: 'Intern', profileId: 'p1', targetDate: '2026-08-15', rotationsByDoctorId }))
      .toEqual({ category: 'OT_Intern', resolved: true })
  })
})

describe('resolveWeekendCategoryForDoctor', () => {
  it('resolves both the effective category and its group key together', () => {
    const rotationsByDoctorId = new Map([['p1', [{ start_date: '2026-01-01', end_date: null, rotation_type: 'OT' }]]])
    const doctor = { id: 'p1', category: 'Intern' }
    expect(resolveWeekendCategoryForDoctor({ doctor, targetDate: '2026-08-15', rotationsByDoctorId }))
      .toEqual({ category: 'OT_Intern', groupKey: 'COSMOPsych', resolved: true })
  })

  it('still resolves a group key for an unresolved fallback (existing groupForCategory mapping, unchanged)', () => {
    const doctor = { id: 'p1', category: 'Intern' }
    expect(resolveWeekendCategoryForDoctor({ doctor, targetDate: '2026-08-15', rotationsByDoctorId: new Map() }))
      .toEqual({ category: 'Intern', groupKey: 'COSMO', resolved: false })
  })

  it('returns a null group key for a category outside weekend rotation', () => {
    const doctor = { id: 'p1', category: 'Consultant' }
    expect(resolveWeekendCategoryForDoctor({ doctor, targetDate: '2026-08-15', rotationsByDoctorId: new Map() }))
      .toEqual({ category: 'Consultant', groupKey: null, resolved: true })
  })
})

describe('computeWeekendPlannerDrift — doctors outside the planner', () => {
  it('ignores a ⅝ doctor rostered on a weekend they were never planned for', () => {
    const codes = { st1: 'WE_13' }
    const roster = [
      { profile_id: 'planned', shift_type_id: 'st1', date: '2026-12-05' },
      { profile_id: 'five-eighths', shift_type_id: 'st1', date: '2026-12-05' },
    ]
    const planner = [{ weekend_saturday: '2026-12-05', profile_id: 'planned' }]
    expect(computeWeekendPlannerDrift(roster, planner, codes)).toHaveLength(1)
    expect(computeWeekendPlannerDrift(roster, planner, codes, new Set(['five-eighths']))).toEqual([])
  })
})

describe('weekendPlannerChangedSince', () => {
  const entries = [
    { created_at: '2026-11-15T08:17:04Z' },
    { created_at: '2026-11-15T09:30:00Z' }, // hand-added later — must not move "generated at"
  ]

  it('is false when every planner row predates the draft (the draft just differs)', () => {
    const planner = [{ created_at: '2026-11-10T08:00:00Z', updated_at: '2026-11-14T08:08:57Z' }]
    expect(weekendPlannerChangedSince(entries, planner)).toBe(false)
  })

  it('is true when a planner row was updated or added after generation', () => {
    expect(weekendPlannerChangedSince(entries, [{ created_at: '2026-11-10T08:00:00Z', updated_at: '2026-11-15T08:30:00Z' }])).toBe(true)
    expect(weekendPlannerChangedSince(entries, [{ created_at: '2026-11-16T08:00:00Z', updated_at: null }])).toBe(true)
  })

  it('is false with no entries to date the draft by', () => {
    expect(weekendPlannerChangedSince([], [{ created_at: '2026-11-16T08:00:00Z' }])).toBe(false)
  })
})

describe('computeWeekendPlannerDrift — weekends split across two months', () => {
  const codes = { we: 'WE_08' }
  const planner = [
    { weekend_saturday: '2026-01-31', profile_id: 'sat-only' },
    { weekend_saturday: '2026-01-31', profile_id: 'sun-only' },
  ]

  it('compares only what this month holds: the other month\'s day is not drift', () => {
    const febRoster = [{ date: '2026-02-01', shift_type_id: 'we', profile_id: 'sun-only' }]
    expect(computeWeekendPlannerDrift(febRoster, planner, codes, new Set(), { monthStart: '2026-02-01', monthEnd: '2026-02-28' })).toEqual([])
    const janRoster = [{ date: '2026-01-31', shift_type_id: 'we', profile_id: 'sat-only' }]
    expect(computeWeekendPlannerDrift(janRoster, planner, codes, new Set(), { monthStart: '2026-01-01', monthEnd: '2026-01-31' })).toEqual([])
  })

  it('still flags someone this month has on its day who the planner lacks', () => {
    const febRoster = [{ date: '2026-02-01', shift_type_id: 'we', profile_id: 'stranger' }]
    expect(computeWeekendPlannerDrift(febRoster, planner, codes, new Set(), { monthStart: '2026-02-01', monthEnd: '2026-02-28' }))
      .toEqual([{ saturday: '2026-01-31', added: [], removed: ['stranger'] }])
  })

  it('without month bounds the whole weekend is compared, as before', () => {
    const febRoster = [{ date: '2026-02-01', shift_type_id: 'we', profile_id: 'sun-only' }]
    expect(computeWeekendPlannerDrift(febRoster, planner, codes)).toEqual([{ saturday: '2026-01-31', added: ['sat-only'], removed: [] }])
  })
})

describe('computeWeekendPlannerDrift — locums', () => {
  it('ignores a locum on a weekend shift, even one with an account', () => {
    const roster = [{ date: '2026-03-07', shift_type_id: 'we', profile_id: 'locum-1', is_locum: true }]
    expect(computeWeekendPlannerDrift(roster, [], { we: 'WE_08' })).toEqual([])
  })
})

describe('approvedLeaveBySaturday', () => {
  const SATS = ['2026-08-08', '2026-08-15']
  it('maps approved leave onto each weekend it touches, Saturday or Sunday', () => {
    const map = approvedLeaveBySaturday([
      { id: 'a', profile_id: 'p1', leave_type: 'course', date_from: '2026-08-14', date_to: '2026-08-15', status: 'approved' },
      { id: 'b', profile_id: 'p2', leave_type: 'annual', date_from: '2026-08-09', date_to: '2026-08-12', status: 'approved' },
    ], SATS)
    expect([...map.get('2026-08-15').keys()]).toEqual(['p1'])
    expect([...map.get('2026-08-08').keys()]).toEqual(['p2'])
  })
  it('leaves out weekend off, leave that is not approved, and weekdays only', () => {
    const map = approvedLeaveBySaturday([
      { id: 'a', profile_id: 'p1', leave_type: 'weekend_exception', date_from: '2026-08-15', date_to: '2026-08-16', status: 'approved' },
      { id: 'b', profile_id: 'p2', leave_type: 'sick', date_from: '2026-08-15', date_to: '2026-08-15', status: 'pending' },
      { id: 'c', profile_id: 'p3', leave_type: 'study', date_from: '2026-08-10', date_to: '2026-08-14', status: 'approved' },
      { id: 'd', profile_id: 'p4', date_from: '2026-08-15', date_to: '2026-08-16', status: 'approved' },
    ], SATS)
    expect(map.size).toBe(0)
  })
})

describe('leaveCoveringSaturdays / splitPasteOnLeave', () => {
  const rows = [
    { id: 'a', profile_id: 'p1', leave_type: 'annual', date_from: '2026-08-14', date_to: '2026-08-18', status: 'approved' },
    { id: 'b', profile_id: 'p2', leave_type: 'weekend_exception', date_from: '2026-08-22', date_to: '2026-08-23', status: 'approved' },
    { id: 'c', profile_id: 'p3', leave_type: 'annual', date_from: '2026-08-15', date_to: '2026-08-16', status: 'pending' },
    { id: 'd', profile_id: 'p4', leave_type: 'sick', date_from: '2026-08-16', date_to: '2026-08-16', status: 'approved' },
  ]
  it('maps approved leave of every type, a weekend off included, onto the weekends it touches', () => {
    const map = leaveCoveringSaturdays(rows, ['2026-08-08', '2026-08-15', '2026-08-22'])
    expect(map.has('2026-08-08')).toBe(false)
    // Sunday-only leave counts; pending leave does not.
    expect([...map.get('2026-08-15').keys()].sort()).toEqual(['p1', 'p4'])
    expect([...map.get('2026-08-22').keys()]).toEqual(['p2'])
  })
  it('splits a paste plan into the clear inserts and the ones on leave', () => {
    const map = leaveCoveringSaturdays(rows, ['2026-08-15', '2026-08-22'])
    const toInsert = [
      { weekendSaturday: '2026-08-15', profileId: 'p1', groupKey: 'MO', category: 'MO' },
      { weekendSaturday: '2026-08-15', profileId: 'p2', groupKey: 'Registrar', category: 'Registrar' },
      { weekendSaturday: '2026-08-22', profileId: 'p2', groupKey: 'Registrar', category: 'Registrar' },
    ]
    const { clear, onLeave } = splitPasteOnLeave(toInsert, map)
    expect(clear.map(i => `${i.weekendSaturday}:${i.profileId}`)).toEqual(['2026-08-15:p2'])
    expect(onLeave.map(i => `${i.weekendSaturday}:${i.profileId}:${i.leave.id}`)).toEqual(['2026-08-15:p1:a', '2026-08-22:p2:b'])
  })
})
