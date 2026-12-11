import { describe, it, expect } from 'vitest'
import { contractFieldsFor } from './staffDefaults'

describe('contractFieldsFor', () => {
  it('drops OT hours and the OT placement when the category has no EC/OT choice', () => {
    expect(contractFieldsFor({ role: 'doctor', category: 'MO', contractType: 'Junior_Doctor_Overtime', subtype: 'LRCHC' })).toEqual({
      contract_type: 'full', psych_subcategory: null, min_hours: 220, max_hours: 246, swap_group: 'senior',
    })
  })
  it('keeps OT hours and the placement for a category that chooses EC or OT', () => {
    expect(contractFieldsFor({ role: 'doctor', category: 'COSMO', contractType: 'Junior_Doctor_Overtime', subtype: 'LRCHC' })).toEqual({
      contract_type: 'Junior_Doctor_Overtime', psych_subcategory: 'LRCHC', min_hours: 64, max_hours: 72, swap_group: 'junior',
    })
  })
  it('gives the new category its own hours', () => {
    expect(contractFieldsFor({ role: 'doctor', category: 'Registrar', contractType: 'full' })).toMatchObject({ min_hours: 220, max_hours: 246, swap_group: 'senior' })
    expect(contractFieldsFor({ role: 'doctor', category: 'Consultant', contractType: 'full' })).toMatchObject({ min_hours: 0, max_hours: 0 })
  })
  it('leaves a ⅝ contract and its hours alone', () => {
    expect(contractFieldsFor({ role: 'doctor', category: 'MO', contractType: 'five_eighths' })).toEqual({ psych_subcategory: null, swap_group: 'senior' })
  })
  it('gives a locum a locum’s hours and swap group whatever their category tag', () => {
    expect(contractFieldsFor({ role: 'locum', category: 'MO', contractType: 'Junior_Doctor_Overtime', subtype: 'PSYCH' })).toEqual({
      contract_type: 'full', psych_subcategory: null, min_hours: 0, max_hours: 0, swap_group: 'locum',
    })
  })
})
