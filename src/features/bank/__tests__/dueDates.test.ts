import { nextPaymentDue, dueIn, setCardDueDay, loadAccountBalances } from '../logic/bank'
import { fake } from '../../../../test/fakeSupabase'

jest.mock('../../../shared/supabase', () => require('../../../../test/fakeSupabase').module)

beforeEach(() => fake.reset())

describe('when the next card payment is due', () => {
    it('later this month', () => {
        expect(nextPaymentDue(15, '2026-12-01')).toEqual({ date: '2026-12-15', days: 14 })
    })

    it('today', () => {
        expect(nextPaymentDue(1, '2026-12-01')).toEqual({ date: '2026-12-01', days: 0 })
    })

    it("next month, once this month's has passed (across a new year too)", () => {
        expect(nextPaymentDue(10, '2026-12-20')).toEqual({ date: '2027-01-10', days: 21 })
    })

    it('on the last day of shorter months', () => {
        expect(nextPaymentDue(31, '2027-02-03')).toEqual({ date: '2027-02-28', days: 25 })
        expect(nextPaymentDue(30, '2028-02-29')).toEqual({ date: '2028-02-29', days: 0 })
        // Past the 28th of February: next is March 31, not March 28
        expect(nextPaymentDue(31, '2027-03-01')).toEqual({ date: '2027-03-31', days: 30 })
    })

    it('says it in words', () => {
        expect(dueIn(0)).toBe('today')
        expect(dueIn(1)).toBe('tomorrow')
        expect(dueIn(9)).toBe('in 9 days')
    })
})

describe('saving the due day', () => {
    it('saves the day of the month on that card only', async () => {
        await setCardDueDay('card-1', 15)
        const call = fake.calls('bank_accounts')[0]
        expect(call.ops).toContainEqual({ method: 'update', args: [{ payment_due_day: 15 }] })
        expect(call.ops).toContainEqual({ method: 'eq', args: ['id', 'card-1'] })
    })

    it('can be cleared', async () => {
        await setCardDueDay('card-1', null)
        expect(fake.calls('bank_accounts')[0].ops).toContainEqual({ method: 'update', args: [{ payment_due_day: null }] })
    })

    it('says plainly when it could not be saved', async () => {
        fake.table('bank_accounts', { data: null, error: { message: 'JWT expired' } })
        await expect(setCardDueDay('card-1', 15)).rejects.toThrow("Couldn't save the due date. Check your connection and try again.")
    })

    it('rejects days that do not exist', async () => {
        await expect(setCardDueDay('card-1', 32)).rejects.toThrow()
        expect(fake.calls('bank_accounts')).toEqual([])
    })

    it('balances come with the due day', async () => {
        await loadAccountBalances()
        expect(fake.calls('bank_accounts')[0].ops[0].args[0]).toContain('payment_due_day')
    })
})
