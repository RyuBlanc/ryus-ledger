# Stage 3 (version 5.6): cards, loans, net worth, calculators

Progress notes, so work can carry on after any interruption. Started 2 Jan 2027.

## Rules
- Card purchase: counts as Spending (and against budgets) on the day, but leaves cash and bank alone.
- Card bill payment: `Other → Card bill paid`. Takes cash and bank money, lowers the card's dues. Not counted as spending again.
- Loan EMI: principal is `Other → Loan EMI paid`; interest is a Spending entry. Together they equal the EMI.
- Net worth: cash + saved and invested + money lent + other things owned − card dues − loans − money borrowed.
- Existing entries are never changed. Old entries marked "Credit card" already lowered cash and stay that way.

## Data
- New lists: `cards`, `debts` (loans), `assets`. New entry fields: `cardId`, `debtId`.
- Merge: two copies of an item with the same edit time keep all fields of both, so a copy that passed through 5.5 cannot strip `cardId`.
- Sync: sender marks `model: 3`. With cards, loans or assets present, data from an older app is refused.

## Progress
- [x] 1. Money rules, merge and sync safety (`ui/debts.js`)
- [x] 2. Cards & loans page, quick add, planner, history, Excel (PC tests pass)
- [x] 3. Net worth and calculators (`ui/worth.js`, PC tests pass)
- [x] 4. Tests, screenshots, version 5.6.0, README, GitHub build
