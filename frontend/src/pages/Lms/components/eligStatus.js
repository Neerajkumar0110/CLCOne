// One wording for an eligibility criterion everywhere (LMS gaps PDF 2026-12-13 #03):
// the engine sends status ok | pending | na | error with a detail line, so a
// genuine "not applicable" never looks like "not calculated yet" or "couldn't load".
export const statusOf = (it) => (it && it.status) || (it && it.applicable ? 'ok' : 'na');

export const SHORT = { na: 'Not applicable', pending: 'Not yet', error: 'Couldn’t load' };

// short chip text: "Not applicable" / "Not yet" / "Couldn’t load" / null for real values
export const eligShort = (it) => SHORT[statusOf(it)] || null;

// full sentence for a tooltip / second line
export function eligNote(it) {
  const st = statusOf(it);
  const d = (it && it.detail) || '';
  if (st === 'na') return `Not applicable${d ? ` — ${d}` : ''}`;
  if (st === 'pending') return `Not calculated yet${d ? ` — ${d}` : ''}`;
  if (st === 'error') return `Could not load this value${d ? ` — ${d}` : ''}. Try again later.`;
  return d;
}
