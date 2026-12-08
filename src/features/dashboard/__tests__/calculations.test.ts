import { sumByType, actualAmount } from '../logic/calculations'

const tx = (date: string, type: string, amount: number | string, category_label = '') =>
    ({ id: `${date}-${type}-${amount}`, date, type, amount, category_label }) as any

describe('sumByType', () => {
    it('adds amounts of one type, including amounts stored as text', () => {
        const list = [tx('2026-10-01', 'expense', 10), tx('2026-10-02', 'expense', '2.50'), tx('2026-10-03', 'income', 100)]
        expect(sumByType(list, 'expense')).toBe(12.5)
        expect(sumByType(list, 'income')).toBe(100)
        expect(sumByType(list, 'savings')).toBe(0)
    })
})

describe('actualAmount', () => {
    it('sums transactions with the item\'s name and type', () => {
        const list = [
            tx('2026-10-01', 'expense', 900, 'Rent'),
            tx('2026-10-02', 'expense', 100, 'Rent'),
            tx('2026-10-03', 'income', 50, 'Rent'),
            tx('2026-10-04', 'expense', 7, 'Food'),
        ]
        expect(actualAmount(list, 'Rent', 'expense')).toBe(1000)
    })
})

import { monthlyTrend, trendMonths } from '../logic/calculations'

describe('trendMonths', () => {
    it('lists the last 6 months ending this month, across a year boundary', () => {
        expect(trendMonths(new Date(2026, 1, 15), false, 2026).map(m => `${m.label} ${m.year}`))
            .toEqual(['Sep 2025', 'Oct 2025', 'Nov 2025', 'Dec 2025', 'Jan 2026', 'Feb 2026'])
    })
    it('lists all 12 months of the selected year', () => {
        const months = trendMonths(new Date(2026, 9, 5), true, 2025)
        expect(months).toHaveLength(12)
        expect(months[0]).toEqual({ month: 1, year: 2025, label: 'Jan' })
    })
})

describe('monthlyTrend', () => {
    it('totals income and expenses per month, counting the 1st in its own month', () => {
        const list = [
            tx('2026-09-30', 'expense', 10),
            tx('2026-10-01', 'income', 100),
            tx('2026-10-01', 'expense', '25'),
            tx('2026-10-31', 'savings', 50),
        ]
        expect(monthlyTrend(list, [{ month: 9, year: 2026, label: 'Sep' }, { month: 10, year: 2026, label: 'Oct' }])).toEqual([
            { label: 'Sep', income: 0, expense: 10, net: -10 },
            { label: 'Oct', income: 100, expense: 25, net: 75 },
        ])
    })
})

import { attributeReimbursements, netSpent, netSaved } from '../logic/calculations'

describe('reimbursements', () => {
    // $120 dinner on Sept 30, friends pay back $90 in October
    const dinner = { ...tx('2026-09-30', 'expense', 120, 'Food'), id: 'dinner' }
    const sam = { ...tx('2026-10-02', 'reimbursement', 30, 'Food'), id: 'sam', reimburses_id: 'dinner' }
    const alex = { ...tx('2026-10-03', 'reimbursement', '60', 'Food'), id: 'alex', reimburses_id: 'dinner' }
    const refund = { ...tx('2026-10-10', 'reimbursement', 15, 'Shopping'), id: 'refund' } // not linked to anything
    const shirt = { ...tx('2026-10-05', 'expense', 40, 'Shopping'), id: 'shirt' }
    const pay = { ...tx('2026-10-01', 'income', 3000, 'Salary'), id: 'pay' }
    const all = attributeReimbursements([dinner, sam, alex, refund, shirt, pay])

    it('counts a linked payback in the month of the expense it pays back', () => {
        expect(all.find(t => t.id === 'sam')!.date).toBe('2026-09-30')
        expect(all.find(t => t.id === 'refund')!.date).toBe('2026-10-10')
        expect(all.find(t => t.id === 'dinner')!.date).toBe('2026-09-30')
    })

    it('leaves a payback on its own date when its expense is not in the list', () => {
        expect(attributeReimbursements([sam])[0].date).toBe('2026-10-02')
    })

    it('net spending subtracts reimbursements', () => {
        expect(netSpent(all)).toBe(120 + 40 - 90 - 15)
    })

    it('a split dinner costs your share in its month, and does not touch the next month', () => {
        const sept = all.filter(t => t.date.startsWith('2026-09'))
        const oct = all.filter(t => t.date.startsWith('2026-10'))
        expect(netSpent(sept)).toBe(30)
        expect(netSpent(oct)).toBe(40 - 15)
    })

    it('does not count paybacks as income', () => {
        expect(sumByType(all, 'income')).toBe(3000)
        expect(netSpent(all)).toBe(55)
    })

    it('budget actuals are net of paybacks', () => {
        expect(actualAmount(all, 'Food', 'expense')).toBe(30)
        expect(actualAmount(all, 'Shopping', 'expense')).toBe(25)
    })

    it('the trend chart uses net spending', () => {
        expect(monthlyTrend(all, [{ month: 9, year: 2026, label: 'Sep' }])[0]).toMatchObject({ expense: 30, net: -30 })
    })
})

describe('transfers between your own accounts', () => {
    it('never count as income, spending or savings', () => {
        const list = [tx('2026-03-01', 'income', 1000), tx('2026-03-02', 'expense', 100), tx('2026-03-03', 'transfer', 500), tx('2026-03-03', 'transfer', 500)]
        expect([sumByType(list, 'income'), netSpent(list), netSaved(list)]).toEqual([1000, 100, 0])
    })
})

describe('money into and out of savings', () => {
    const list = [
        tx('2026-03-01', 'income', 1000),
        tx('2026-03-02', 'savings', 500, 'Emergency Fund'),
        tx('2026-03-20', 'withdrawal', 200, 'Emergency Fund'),
    ]
    it('taking money back out of savings lowers what was saved', () => {
        expect(netSaved(list)).toBe(300)
    })
    it('a withdrawal reduces what was saved in its category', () => {
        expect(actualAmount(list, 'Emergency Fund', 'savings')).toBe(300)
    })
    it('withdrawals are never spending or income', () => {
        expect([sumByType(list, 'income'), netSpent(list)]).toEqual([1000, 0])
    })
})
