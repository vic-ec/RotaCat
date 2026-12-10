// The staff-swap rules. They live in one file that the swap-requests Edge
// Function also imports, so the browser and the server cannot disagree:
// supabase/functions/_shared/swapRules.js. What the browser works out with
// them is for display only; the server's check at accept and at admin
// approve is the one that counts.
export * from '../../supabase/functions/_shared/swapRules.js'
