// Reads and admin writes for the public_holidays table. Kept apart from
// publicHolidays.js so the pure helpers there (used by display components)
// never pull in the Supabase client.
import { supabase } from './supabase'

export async function fetchPublicHolidaysForYear(year) {
  const { data, error } = await supabase
    .from('public_holidays').select('id, date, name')
    .gte('date', `${year}-01-01`).lte('date', `${year}-12-31`).order('date', { ascending: true })
  if (error) throw new Error(error.message)
  return (data || []).map(h => ({ ...h, date: h.date?.slice(0, 10) }))
}

// One date can only be one holiday (the table enforces it); say so plainly
// rather than surfacing the database's own wording.
function friendlyError(error) {
  if (error?.code === '23505') return new Error('That date is already a public holiday.')
  return new Error(error?.message || 'Could not save the public holiday.')
}

export async function addPublicHolidays(rows) {
  const clean = rows.map(r => ({ date: r.date, name: r.name.trim() }))
  const { error } = await supabase.from('public_holidays').insert(clean)
  if (error) throw friendlyError(error)
}

export async function updatePublicHoliday(id, { date, name }) {
  const { error } = await supabase.from('public_holidays').update({ date, name: name.trim() }).eq('id', id)
  if (error) throw friendlyError(error)
}

export async function deletePublicHoliday(id) {
  const { error } = await supabase.from('public_holidays').delete().eq('id', id)
  if (error) throw friendlyError(error)
}
