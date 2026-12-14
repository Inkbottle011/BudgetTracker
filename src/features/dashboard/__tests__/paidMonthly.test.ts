import { findPaidMonthly } from '../logic/paidMonthly'
import { periodRange, plannedForRange, budgetRows, goalRows } from '../logic/summary'

const tx = (date: string, type: string, amount: number, category_label = '') => ({ id: `${date}${type}${amount}${category_label}`, date, type, amount, category_label })

const items = [
    { id: 'rent', name: 'Rent', type: 'expense' },
    { id: 'food', name: 'Groceries', type: 'expense' },
    { id: 'pay', name: 'Paycheck', type: 'income' },
]
const plan = (month: number) => [
    { budget_item_id: 'rent', month, year: 2026, amount: 1200 },
    { budget_item_id: 'food', month, year: 2026, amount: 400 },
    { budget_item_id: 'pay', month, year: 2026, amount: 3000 },
]
const amounts = [...plan(10), ...plan(11), ...plan(12)]
const list = [
    tx('2026-10-01', 'expense', 1200, 'Rent'),
    tx('2026-11-02', 'expense', 1200, 'Rent'),
    tx('2026-12-01', 'expense', 1200, 'Rent'),
    tx('2026-12-02', 'expense', 60, 'Groceries'),
    tx('2026-12-05', 'expense', 80, 'Groceries'),
    tx('2026-11-07', 'expense', 90, 'Groceries'),
    tx('2026-11-20', 'expense', 110, 'Groceries'),
    tx('2026-11-30', 'income', 3000, 'Paycheck'),
]
const TODAY = '2026-12-09'

describe('findPaidMonthly (things paid in one go each month, like rent)', () => {
    it('finds a category paid in one payment each month, and the day it was paid', () => {
        const paid = findPaidMonthly(items, amounts, list, TODAY)
        expect(paid.rent.paidOn['2026-12']).toBe('2026-12-01')
        expect(paid.rent.paidOn['2026-11']).toBe('2026-11-02')
        expect(paid.rent.usualDay).toBe(1)                         // the latest month's day
    })

    it('leaves out categories spent a bit at a time', () => {
        expect(findPaidMonthly(items, amounts, list, TODAY).food).toBeUndefined()
    })

    it('works for income too: a monthly paycheck', () => {
        expect(findPaidMonthly(items, amounts, list, TODAY).pay.usualDay).toBe(30)
    })

    it('one big shop is not a monthly bill: with one month to go on, it must be most of the plan', () => {
        const once = [tx('2026-12-03', 'expense', 300, 'Groceries')]
        expect(findPaidMonthly(items, amounts, once, TODAY).food).toBeUndefined()   // 300 of 400
        expect(findPaidMonthly(items, amounts, [tx('2026-12-01', 'expense', 1200, 'Rent')], TODAY).rent).toBeDefined()
    })

    it('ignores categories with no plan, and payments from long ago', () => {
        expect(findPaidMonthly(items, [], list, TODAY).rent).toBeUndefined()
        expect(findPaidMonthly(items, amounts, [tx('2025-01-01', 'expense', 1200, 'Rent')], TODAY).rent).toBeUndefined()
    })
})

describe('plans for things paid monthly go on the day they are paid', () => {
    const paid = findPaidMonthly(items, amounts, list, TODAY)

    it('the week rent was paid gets the whole month of rent; the other weeks get none', () => {
        expect(plannedForRange(amounts, 'rent', periodRange('week', '2026-12-01'), paid.rent)).toBe(1200)
        expect(plannedForRange(amounts, 'rent', periodRange('week', '2026-12-08'), paid.rent)).toBe(0)
        expect(plannedForRange(amounts, 'rent', periodRange('day', '2026-12-01'), paid.rent)).toBe(1200)
        expect(plannedForRange(amounts, 'rent', periodRange('month', '2026-12-15'), paid.rent)).toBe(1200)
    })

    it('a month not paid yet expects it on the usual day', () => {
        expect(plannedForRange(amounts, 'rent', periodRange('day', '2026-10-01'), paid.rent)).toBe(1200)   // paid that day
        expect(plannedForRange([{ budget_item_id: 'rent', month: 1, year: 2027, amount: 1200 }], 'rent', periodRange('day', '2027-01-01'), paid.rent)).toBe(1200)
    })

    it('in the week you pay rent, rent is not over budget', () => {
        const week = budgetRows(items, amounts, list, periodRange('week', '2026-12-01'), TODAY)
        const rent = week.rows.find(r => r.name === 'Rent')!
        expect(rent).toEqual({ name: 'Rent', planned: 1200, spent: 1200, left: 0, paidMonthly: true })
        expect(week.totalPlanned).toBeCloseTo(1200 + 400 / 30 + 400 * 6 / 31, 1)   // Mon Nov 30 to Sun Dec 6
    })

    it('a monthly paycheck counts on payday', () => {
        const week = goalRows(items, amounts, list, periodRange('week', '2026-11-30'), TODAY)
        expect(week.find(g => g.name === 'Paycheck')).toMatchObject({ planned: 3000, actual: 3000 })
        expect(goalRows(items, amounts, list, periodRange('week', '2026-11-23'), TODAY).find(g => g.name === 'Paycheck')!.planned).toBe(0)
    })

    it('what you should have spent by today counts rent once it is due, not a slice of it each day', () => {
        // Dec 9: rent (due the 1st) plus 9 of 31 days of groceries
        const month = budgetRows(items, amounts, list, periodRange('month', '2026-12-15'), TODAY)
        expect(month.expectedByToday).toBeCloseTo(1200 + 400 * 9 / 31, 1)
        // A past month: all of it. A future one: none.
        expect(budgetRows(items, amounts, list, periodRange('month', '2026-11-15'), TODAY).expectedByToday).toBe(1600)
        expect(budgetRows(items, amounts, list, periodRange('month', '2027-01-15'), TODAY).expectedByToday).toBe(0)
    })
})
