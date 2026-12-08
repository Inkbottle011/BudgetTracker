// Dashboard numbers, as plain functions so they can be tested without the screen.

import { MONTHS } from '../../../shared/dates'

interface Tx {
    id?: string
    date: string
    type: string
    amount: number | string
    category_label?: string | null
    reimburses_id?: string | null
}

export function sumByType(list: Tx[], type: string): number {
    return list.filter(t => t.type === type).reduce((s, t) => s + Number(t.amount), 0)
}

/** What you actually spent: expenses minus money paid back to you (Venmo from friends, refunds). */
export function netSpent(list: Tx[]): number {
    return sumByType(list, 'expense') - sumByType(list, 'reimbursement')
}

/**
 * Counts a payback in the month of the expense it pays back, so a split dinner on Sept 30
 * repaid on Oct 2 costs your share in September instead of overspending Sept and underspending Oct.
 * Use the result for totals only; show transactions with their real dates.
 */
export function attributeReimbursements<T extends Tx>(list: T[]): T[] {
    const dateOf = new Map(list.filter(t => t.id).map(t => [t.id!, t.date]))
    return list.map(t => {
        const expenseDate = t.type === 'reimbursement' && t.reimburses_id ? dateOf.get(t.reimburses_id) : undefined
        return expenseDate ? { ...t, date: expenseDate } : t
    })
}

/** Money put into savings minus money taken back out. */
export function netSaved(list: Tx[]): number {
    return sumByType(list, 'savings') - sumByType(list, 'withdrawal')
}

export function actualAmount(periodList: Tx[], itemName: string, itemType: string): number {
    const inCategory = periodList.filter(t => t.category_label === itemName)
    // Paybacks in a category reduce what was spent in it; withdrawals reduce what was saved
    if (itemType === 'expense') return netSpent(inCategory)
    if (itemType === 'savings') return netSaved(inCategory)
    return sumByType(inCategory, itemType)
}

export interface TrendMonth { month: number; year: number; label: string }

/** The months the trend chart shows: the last 6 up to today, or all 12 of the selected year. */
export function trendMonths(today: Date, showAll: boolean, selectedYear: number): TrendMonth[] {
    if (showAll) return MONTHS.map((label, i) => ({ month: i + 1, year: selectedYear, label }))
    return Array.from({ length: 6 }, (_, i) => {
        const d = new Date(today.getFullYear(), today.getMonth() - 5 + i, 1)
        return { month: d.getMonth() + 1, year: d.getFullYear(), label: MONTHS[d.getMonth()] }
    })
}

export function monthlyTrend(list: Tx[], months: TrendMonth[]) {
    return months.map(({ month, year, label }) => {
        const yearMonth = `${year}-${String(month).padStart(2, '0')}`
        const inMonth = list.filter(t => t.date.startsWith(yearMonth))
        const income = sumByType(inMonth, 'income')
        const expense = netSpent(inMonth)
        return { label, income, expense, net: income - expense }
    })
}
