// Some things are paid in one go each month: rent, insurance, a phone bill, a monthly paycheck.
// Spreading their plan evenly over the days would make the week you pay rent look far over budget,
// and every other week look like it has rent money to spare. So their plan goes on the day they're paid.

interface Item { id: string; name: string; type: string }
interface Amount { budget_item_id: string; month: number; year?: number | null; amount: number | string }
interface Tx { date: string; type: string; amount: number | string; category_label?: string | null }

export interface PaidMonthly {
    /** The day of the month it was paid most recently, for months it hasn't been paid yet */
    usualDay: number
    /** 'YYYY-MM' → the date it was paid that month */
    paidOn: Record<string, string>
}

/** How many months back to look, counting this one */
const MONTHS_BACK = 6

/** The plan for one item in one month. */
export function monthPlan(amounts: Amount[], itemId: string, year: number, month: number): number {
    return amounts
        .filter(a => a.budget_item_id === itemId && a.month === month && (a.year === undefined || a.year === null || a.year === year))
        .reduce((s, a) => s + Number(a.amount), 0)
}

/**
 * Budget items paid in one payment each month, by item id. A month counts when one payment is at least
 * 80% of everything paid in it that month. Every recent month with payments must count, and the latest
 * payment must be a big part of that month's plan: half of it, or 80% when there's only one month to go
 * on, so one big grocery shop isn't mistaken for rent.
 */
export function findPaidMonthly(items: Item[], amounts: Amount[], list: Tx[], today: string): Record<string, PaidMonthly> {
    const y = +today.slice(0, 4), m = +today.slice(5, 7)
    const first = new Date(Date.UTC(y, m - MONTHS_BACK, 1)).toISOString().slice(0, 7)
    const thisMonth = today.slice(0, 7)
    const found: Record<string, PaidMonthly> = {}

    for (const item of items) {
        const byMonth: Record<string, { biggest: Tx; total: number }> = {}
        for (const t of list) {
            const month = String(t.date).slice(0, 7)
            if (t.category_label !== item.name || t.type !== item.type || month < first || month > thisMonth) continue
            const amount = Number(t.amount)
            if (!(amount > 0)) continue
            const seen = byMonth[month] ??= { biggest: t, total: 0 }
            seen.total += amount
            if (amount > Number(seen.biggest.amount)) seen.biggest = t
        }
        const months = Object.keys(byMonth).sort()
        if (!months.length) continue
        if (!months.every(k => Number(byMonth[k].biggest.amount) >= 0.8 * byMonth[k].total)) continue

        const latest = months[months.length - 1]
        const planned = monthPlan(amounts, item.id, +latest.slice(0, 4), +latest.slice(5, 7))
        const share = months.length === 1 ? 0.8 : 0.5
        if (!(planned > 0) || Number(byMonth[latest].biggest.amount) < share * planned) continue

        found[item.id] = {
            usualDay: +String(byMonth[latest].biggest.date).slice(8, 10),
            paidOn: Object.fromEntries(months.map(k => [k, String(byMonth[k].biggest.date).slice(0, 10)])),
        }
    }
    return found
}

/** The date it was paid in that month, or else its usual day (the month's last day if shorter). */
export function payDate(p: PaidMonthly, year: number, month: number): string {
    const key = `${year}-${String(month).padStart(2, '0')}`
    if (p.paidOn[key]) return p.paidOn[key]
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return `${key}-${String(Math.min(p.usualDay, last)).padStart(2, '0')}`
}
