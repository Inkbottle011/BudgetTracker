import { retiredFrom, isRetiredIn, retiredBy, monthLabel } from '../logic/calculations'
import { retireBudgetItem, undoRetire, bringBackBudgetItem, loadCategoryNames, applyPlan, setEveryMonth } from '../logic/data'
import { fake } from '../../../../test/fakeSupabase'

jest.mock('../../../shared/supabase', () => require('../../../../test/fakeSupabase').module)

const ops = (table: string, method: string) => fake.calls(table).flatMap(c => c.ops.filter(o => o.method === method).map(o => ({ args: o.args, call: c })))
const gym = { id: 'gym', name: 'Gym', type: 'expense', retired_from: '2026-03-01' }
const rent = { id: 'rent', name: 'Rent', type: 'expense', retired_from: null }

beforeEach(() => {
    fake.reset()
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
    jest.setSystemTime(new Date(2026, 9, 22, 12))   // Oct 22, 2026
})
afterEach(() => jest.useRealTimers())

describe('which months an item is retired', () => {
    it('reads the month it retires from', () => {
        expect(retiredFrom(gym)).toEqual({ year: 2026, month: 3 })
        expect(retiredFrom(rent)).toBeNull()
    })

    it('is retired from that month on, in every later year', () => {
        expect(isRetiredIn(gym, 2026, 2)).toBe(false)
        expect(isRetiredIn(gym, 2026, 3)).toBe(true)
        expect(isRetiredIn(gym, 2027, 1)).toBe(true)
        expect(isRetiredIn(gym, 2025, 12)).toBe(false)
        expect(isRetiredIn(rent, 2030, 1)).toBe(false)
    })

    it('lists the items retired by a month', () => {
        expect(retiredBy([gym, rent], 2026, 2)).toEqual([])
        expect(retiredBy([gym, rent], 2026, 3)).toEqual([gym])
    })

    it('says the month in words', () => {
        expect(monthLabel({ year: 2026, month: 3 })).toBe('March 2026')
    })
})

describe('retiring', () => {
    it('saves the month, and keeps what it planned from then on so it can be undone', async () => {
        fake.table('budget_amounts', { data: [
            { budget_item_id: 'gym', year: 2026, month: 2, amount: 40 },
            { budget_item_id: 'gym', year: 2026, month: 3, amount: 40 },
            { budget_item_id: 'gym', year: 2027, month: 1, amount: 45 },
        ] })
        const undo = await retireBudgetItem({ ...rent, id: 'gym' }, 2026, 3)
        expect(ops('budget_items', 'update')[0].args[0]).toEqual({ retired_from: '2026-03-01' })
        expect(ops('budget_items', 'eq')[0].args).toEqual(['id', 'gym'])
        expect(undo).toEqual({ itemId: 'gym', previous: null, amounts: [
            { budget_item_id: 'gym', year: 2026, month: 3, amount: 40 },
            { budget_item_id: 'gym', year: 2027, month: 1, amount: 45 },
        ] })
    })

    it('undo puts back the month it had (if any), then its plan', async () => {
        await undoRetire({ itemId: 'gym', previous: '2026-06-01', amounts: [{ budget_item_id: 'gym', year: 2026, month: 3, amount: 40 } as any] })
        expect(ops('budget_items', 'update')[0].args[0]).toEqual({ retired_from: '2026-06-01' })
        expect(ops('budget_amounts', 'upsert')[0].args[0]).toEqual([{ user_id: 'user-1', budget_item_id: 'gym', year: 2026, month: 3, amount: 40 }])
    })

    it('says plainly when it could not be retired', async () => {
        fake.table('budget_items', { data: null, error: { message: 'offline' } })
        await expect(retireBudgetItem(rent, 2026, 3)).rejects.toThrow("Couldn't retire Rent")
    })

    it('bringing it back makes it a normal item again', async () => {
        await bringBackBudgetItem('gym')
        expect(ops('budget_items', 'update')[0].args[0]).toEqual({ retired_from: null })
    })
})

describe('elsewhere', () => {
    it('category choices leave out items retired by this month', async () => {
        fake.table('budget_items', { data: [
            gym, rent,
            { id: 'later', name: 'Piano', type: 'expense', retired_from: '2027-01-01' },
            { id: 'now', name: 'Pool', type: 'expense', retired_from: '2026-10-01' },
        ] })
        expect((await loadCategoryNames())!.map(c => c.name)).toEqual(['Rent', 'Piano'])
    })

    it('planning with questions brings back a retired item it reuses', async () => {
        fake.table('budget_items', { data: null, error: null })
        fake.table('budget_amounts', { data: null, error: null })
        await applyPlan({ year: 2026, fromMonth: 11, existing: [gym], items: [{ name: 'Gym', type: 'expense', monthly: 30 }] })
        expect(ops('budget_items', 'update')[0].args[0]).toEqual({ retired_from: null })
        expect(ops('budget_items', 'update')[0].call.ops).toContainEqual({ method: 'eq', args: ['id', 'gym'] })
    })

    it('one amount for every month only fills the months before it retires', async () => {
        fake.table('budget_amounts', { data: null, error: null })
        await setEveryMonth('gym', 2026, 40, 2)
        expect(ops('budget_amounts', 'upsert')[0].args[0].map((r: any) => r.month)).toEqual([1, 2])
    })
})
