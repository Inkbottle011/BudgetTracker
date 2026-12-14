// Numbers for the dashboard, all for one period (a month or a year).
import { isSavingsAccount, BankAccountRow, PendingCharge, nextPaymentDue } from '../../bank/api'
import { localToday } from '../../../shared/dates'
import { sumByType, netSpent, netSaved, actualAmount } from './calculations'
import { findPaidMonthly, payDate, PaidMonthly } from './paidMonthly'

export type Period = 'day' | 'week' | 'month' | 'year'
/** Dates as 'YYYY-MM-DD'; start is included, end is not. */
export interface Range { start: string; end: string }
interface Tx { date: string; type: string; amount: number | string; category_label?: string | null }

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAY = 86_400_000

// Date math on the calendar date itself (UTC), so time zones never shift a day
const toUTC = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const addDaysTo = (d: string, n: number) => fromUTC(toUTC(d) + n * DAY)
const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY)
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const round = (n: number) => Math.round(n * 100) / 100

/** The day, week (Monday to Sunday), month or year that `anchor` falls in. */
export function periodRange(view: Period, anchor: string): Range {
    const y = +anchor.slice(0, 4), m = +anchor.slice(5, 7)
    if (view === 'day') return { start: anchor, end: addDaysTo(anchor, 1) }
    if (view === 'week') {
        const sinceMonday = (new Date(toUTC(anchor)).getUTCDay() + 6) % 7
        const start = addDaysTo(anchor, -sinceMonday)
        return { start, end: addDaysTo(start, 7) }
    }
    if (view === 'month') return { start: fromUTC(Date.UTC(y, m - 1, 1)), end: fromUTC(Date.UTC(y, m, 1)) }
    return { start: `${y}-01-01`, end: `${y + 1}-01-01` }
}

/** The same kind of period, one step back (-1) or forward (+1). */
export function shiftAnchor(view: Period, anchor: string, step: number): string {
    const y = +anchor.slice(0, 4), m = +anchor.slice(5, 7)
    if (view === 'day') return addDaysTo(anchor, step)
    if (view === 'week') return addDaysTo(anchor, 7 * step)
    if (view === 'month') return fromUTC(Date.UTC(y, m - 1 + step, 1))
    return `${y + step}-01-01`
}

const short = (d: string) => `${MONTH_NAMES[+d.slice(5, 7) - 1].slice(0, 3)} ${+d.slice(8, 10)}`

/** "Today", "Mon, Oct 5", "Oct 11 – 17", "October 2026", "2026" */
export function periodTitle(view: Period, range: Range, today: string): string {
    if (view === 'day') {
        if (range.start === today) return 'Today'
        if (range.start === addDaysTo(today, -1)) return 'Yesterday'
        const weekday = new Date(toUTC(range.start)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
        return `${weekday}, ${short(range.start)}`
    }
    if (view === 'week') {
        const last = addDaysTo(range.end, -1)
        return last.slice(5, 7) === range.start.slice(5, 7) ? `${short(range.start)} – ${+last.slice(8, 10)}` : `${short(range.start)} – ${short(last)}`
    }
    if (view === 'month') return `${MONTH_NAMES[+range.start.slice(5, 7) - 1]} ${range.start.slice(0, 4)}`
    return range.start.slice(0, 4)
}

export const inRange = (date: string, r: Range) => {
    const d = String(date).slice(0, 10)
    return d >= r.start && d < r.end
}

/**
 * Your plan for a budget item over the range: each month's amount spread evenly over its days. Things
 * paid in one go each month (`paid`, like rent) count all at once, on the day they're paid.
 */
export function plannedForRange(amounts: { budget_item_id: string; month: number; year?: number | null; amount: number | string }[], itemId: string, r: Range, paid?: PaidMonthly): number {
    const mine = amounts.filter(a => a.budget_item_id === itemId)
    let total = 0
    let day = r.start
    while (day < r.end) {
        const y = +day.slice(0, 4), m = +day.slice(5, 7)
        const monthEnd = fromUTC(Date.UTC(y, m, 1))
        const until = monthEnd < r.end ? monthEnd : r.end
        const days = daysBetween(day, until)
        const amount = mine.filter(a => a.month === m && (a.year === undefined || a.year === null || a.year === y))
            .reduce((s, a) => s + Number(a.amount), 0)
        if (!paid) total += amount * (days / daysInMonth(y, m))
        else if (inRange(payDate(paid, y, m), { start: day, end: until })) total += amount
        day = until
    }
    return round(total)
}

/** How much of the range has gone by on `today`, counting today: 0 before it starts, 1 once it's over. */
export function periodElapsed(r: Range, today: string): number {
    if (today < r.start) return 0
    if (today >= r.end) return 1
    return (daysBetween(r.start, today) + 1) / daysBetween(r.start, r.end)
}

/** Days still to come after today, while the range is going on; null for past or future ranges. */
export function daysLeftAfterToday(r: Range, today: string): number | null {
    if (today < r.start || today >= r.end) return null
    return daysBetween(today, r.end) - 1
}

/** Earned, spent (net of paybacks), saved (net of withdrawals), and what's left of what you earned. */
export function periodSummary(list: Tx[], r: Range) {
    const inside = list.filter(t => inRange(t.date, r))
    const income = round(sumByType(inside as any, 'income'))
    const spent = round(netSpent(inside as any))
    const saved = round(netSaved(inside as any))
    return { income, spent, saved, left: round(income - spent) }
}

export interface BudgetRow {
    name: string; planned: number; spent: number; left: number
    /** Paid in one go each month (like rent): its plan counts on the day it's paid */
    paidMonthly?: boolean
}

/** The part of the range up to and including today. */
const upToToday = (r: Range, today: string): Range => {
    const tomorrow = addDaysTo(today, 1)
    return { start: r.start, end: tomorrow < r.end ? tomorrow : r.end }
}

/**
 * One row per spending category: your budget's categories, plus any you spent in without a budget.
 * Overspent categories first (most over first), then by amount spent. `expectedByToday` is what the
 * plan says you'd have spent by the end of today.
 */
export function budgetRows(items: { id: string; name: string; type: string }[], amounts: any[], list: Tx[], r: Range, today = localToday()) {
    const periodList = list.filter(t => inRange(t.date, r))
    const spending = items.filter(i => i.type === 'expense')
    const paid = findPaidMonthly(spending, amounts, list, today)
    const rows: BudgetRow[] = spending.map(i => {
        const planned = plannedForRange(amounts, i.id, r, paid[i.id])
        const spent = round(actualAmount(periodList as any, i.name, 'expense'))
        return { name: i.name, planned, spent, left: round(planned - spent), ...(paid[i.id] && { paidMonthly: true }) }
    })
    const expectedByToday = round(spending.reduce((s, i) => s + plannedForRange(amounts, i.id, upToToday(r, today), paid[i.id]), 0))
    const known = new Set(spending.map(i => i.name))
    const others = new Set(periodList.filter(t => (t.type === 'expense' || t.type === 'reimbursement') && t.category_label && !known.has(t.category_label))
        .map(t => String(t.category_label)))
    for (const name of others) {
        const spent = round(actualAmount(periodList as any, name, 'expense'))
        if (spent > 0) rows.push({ name, planned: 0, spent, left: round(-spent) })
    }
    const over = (r: BudgetRow) => r.planned > 0 && r.spent > r.planned
    rows.sort((a, b) => Number(over(b)) - Number(over(a)) || (over(a) ? a.left - b.left : b.spent - a.spent))

    const uncategorized = round(netSpent(periodList.filter(t => !(t.category_label ?? '').trim()) as any))
    const totalPlanned = round(rows.reduce((s, r) => s + r.planned, 0))
    return { rows, uncategorized, totalPlanned, expectedByToday }
}

/** Income and savings categories against the plan. A monthly paycheck counts on payday. */
export function goalRows(items: { id: string; name: string; type: string }[], amounts: any[], list: Tx[], r: Range, today = localToday()) {
    const periodList = list.filter(t => inRange(t.date, r))
    const goals = items.filter(i => i.type === 'income' || i.type === 'savings')
    const paid = findPaidMonthly(goals, amounts, list, today)
    return goals.map(i => ({
        name: i.name,
        type: i.type,
        planned: plannedForRange(amounts, i.id, r, paid[i.id]),
        actual: round(actualAmount(periodList as any, i.name, i.type)),
    }))
}

export interface AccountGroup {
    total: number
    /** Card payments your bank hasn't posted yet, already taken off `total` */
    processing: number
    /** Cards: the soonest payment due on a card with money owed, if you've entered due days */
    nextDue: { date: string; days: number } | null
    accounts: (BankAccountRow & {
        balance: number | null
        /** Cards: payments still processing (taken off `balance`), and the balance the bank reports */
        processing: number
        reported: number | null
        /** Cards: when the next payment is due, if you've entered its day */
        due: { date: string; days: number } | null
    })[]
}

/**
 * Linked accounts in three groups: checking (spending money), savings and vaults, and cards (owed).
 * A card payment your bank hasn't posted yet already counts against what that card owes (never below
 * nothing), since the card company's balance only drops once the payment posts, a few days later.
 */
export function accountsSummary(accounts: BankAccountRow[], pending: PendingCharge[] = [], today = localToday()) {
    const group = (list: BankAccountRow[], isCard = false): AccountGroup => {
        const rows = list.map(a => {
            const reported = a.balance_current === null || a.balance_current === undefined ? null : Number(a.balance_current)
            const processing = !isCard ? 0 : round(pending
                .filter(p => p.money_in && p.bank_account_id === a.id)
                .reduce((s, p) => s + Number(p.amount), 0))
            const balance = reported === null ? null : processing > 0 ? Math.max(0, round(reported - processing)) : reported
            const due = isCard && a.payment_due_day ? nextPaymentDue(Number(a.payment_due_day), today) : null
            return { ...a, balance, processing, reported, due }
        })
        const owedDue = rows.filter(a => a.due && (a.balance ?? 0) > 0).map(a => a.due!).sort((x, y) => x.date.localeCompare(y.date))
        return {
            total: round(rows.reduce((s, a) => s + (a.balance ?? 0), 0)),
            processing: round(rows.reduce((s, a) => s + a.processing, 0)),
            nextDue: owedDue[0] ?? null,
            accounts: rows,
        }
    }
    const cards = accounts.filter(a => a.type === 'credit')
    const savings = accounts.filter(a => isSavingsAccount(a))
    const cash = accounts.filter(a => a.type === 'depository' && !isSavingsAccount(a))
    return { cash: group(cash), savings: group(savings), cards: group(cards, true), any: accounts.length > 0 }
}

/** Card payments due in the next 30 days, for "Coming up" (cards with money owed and a due day). */
export function cardPaymentsDue(bank: { cards: AccountGroup }) {
    return bank.cards.accounts
        .filter(a => a.due && a.due.days <= 30 && (a.balance ?? 0) > 0)
        .map(a => ({
            id: `card-${a.id}`, name: `${a.name ?? 'Card'} payment`, date: a.due!.date,
            type: 'expense', amount: a.balance as number, sub: 'Card payment due',
        }))
}

export { activityDirection } from '../../../shared/money/direction'

export type BudgetTone = 'unplanned' | 'onTrack' | 'close' | 'over'
/** How a category is doing against its plan: under 85% is on track, up to 100% is close, then over. */
export function budgetTone(spent: number, planned: number): BudgetTone {
    if (planned <= 0) return 'unplanned'
    if (spent > planned) return 'over'
    return spent / planned >= 0.85 ? 'close' : 'onTrack'
}
