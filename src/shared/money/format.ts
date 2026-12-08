/** "$1,234.50", "-$270.00"; with sign: "+$270.00"; without cents: "$1,235". */
export function formatMoney(n: number, opts: { sign?: boolean; cents?: boolean } = {}): string {
    const cents = opts.cents !== false
    const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })
    const rounded = cents ? Math.round(n * 100) : Math.round(n)
    const prefix = rounded < 0 ? '-' : opts.sign && rounded > 0 ? '+' : ''
    return `${prefix}$${abs}`
}

/** "$1,234.50" */
export const money = (n: number | string) => formatMoney(Number(n))

/** Whole dollars, for headline numbers and compact labels: "$1,235" */
export const dollars = (n: number) => formatMoney(n, { cents: false })

/** Rounded to the cent (1.005 → 1.01), so sums of amounts don't end in 0.30000000000000004. */
export const roundCents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
