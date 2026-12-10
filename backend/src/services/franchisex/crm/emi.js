// EMI maths. Rules come from settings (services/franchisex/crm/settings.js):
//   tenure <= noCostMaxMonths  → No Cost EMI (no interest, total / months)
//   tenure  > noCostMaxMonths  → interest at `interestRate` % p.a. on the
//                                reducing balance (standard EMI formula)
// Amounts are whole rupees. The last instalment absorbs rounding so the
// schedule adds up exactly to the final payable amount.

function quote(total, tenure, rules) {
  const n = Math.max(1, Math.round(Number(tenure) || 1));
  const P = Math.max(0, Math.round(Number(total) || 0));
  const noCost = n <= rules.noCostMaxMonths || !(rules.interestRate > 0);
  if (noCost) return { tenure: n, noCost: true, rate: 0, emi: Math.round(P / n), interest: 0, finalPayable: P, total: P };
  const r = rules.interestRate / 12 / 100;
  const f = Math.pow(1 + r, n);
  const exact = (P * r * f) / (f - 1);
  const finalPayable = Math.round(exact * n);
  return { tenure: n, noCost: false, rate: rules.interestRate, emi: Math.round(exact), interest: finalPayable - P, finalPayable, total: P };
}

/** All tenure options for one total (Fees & EMI table, referral form cards). */
const options = (total, rules) => (rules.tenures || []).map((t) => quote(total, t, rules));

/** Instalment rows: { no, dueDate, amount, principal, interest, balanceAfter }. */
function schedule(total, tenure, rules, firstDueDate) {
  const q = quote(total, tenure, rules);
  const r = q.noCost ? 0 : q.rate / 12 / 100;
  const rows = [];
  let balance = q.total;
  let paidSoFar = 0;
  const start = new Date(firstDueDate);
  for (let i = 1; i <= q.tenure; i += 1) {
    const due = new Date(start);
    due.setMonth(start.getMonth() + (i - 1));
    // keep the same day; a short month (e.g. 31st) rolls back to its last day
    if (due.getDate() !== start.getDate()) due.setDate(0);
    const last = i === q.tenure;
    // the last row clears the balance and makes the total exactly finalPayable
    const amount = last ? q.finalPayable - paidSoFar : q.emi;
    const principal = last ? balance : amount - Math.round(balance * r);
    const interest = amount - principal;
    balance = Math.max(0, balance - principal);
    paidSoFar += amount;
    rows.push({ no: i, of: q.tenure, dueDate: due, amount, principal, interest, balanceAfter: balance });
  }
  return { quote: q, rows };
}

module.exports = { quote, options, schedule };
