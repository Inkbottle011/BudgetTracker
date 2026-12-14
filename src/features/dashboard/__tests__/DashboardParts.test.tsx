import { render, screen, fireEvent } from '@testing-library/react-native'
import { AccountsRow } from '../screens/AccountsRow'
import { BudgetList } from '../screens/BudgetList'
import { ActivityList } from '../screens/ActivityList'
import { accountsSummary } from '../logic/summary'

jest.mock('../../../shared/supabase', () => require('../../../../test/fakeSupabase').module)

describe('AccountsRow', () => {
    const s = accountsSummary([
        { id: '1', name: 'SoFi Checking', last_four: '0026', type: 'depository', subtype: 'checking', balance_current: 1843.22 },
        { id: '2', name: 'SoFi Savings', last_four: '5213', type: 'depository', subtype: 'savings', balance_current: 2410.55 },
        { id: '3', name: 'Car', last_four: null, type: 'depository', subtype: 'cash management', balance_current: 300 },
        { id: '4', name: 'Quicksilver', last_four: '4412', type: 'credit', subtype: 'credit card', balance_current: 800, balance_available: 1200 },
    ] as any)

    it('shows checking, savings and what\'s owed, and lists the accounts in a group when tapped', async () => {
        await render(<AccountsRow {...s} updatedAt={null} wide />)
        expect(screen.getByText('$1,843.22')).toBeTruthy()
        expect(screen.getByText('$2,710.55')).toBeTruthy()
        expect(screen.getByText('$800.00')).toBeTruthy()
        expect(screen.queryByText('Car')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Savings, show accounts'))
        expect(screen.getByText('SoFi Savings ••5213')).toBeTruthy()
        expect(screen.getByText('Car')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Savings, show accounts'))
        expect(screen.queryByText('Car')).toBeNull()
    })

    it('warns when a card uses a lot of its limit', async () => {
        await render(<AccountsRow {...s} updatedAt={null} wide />)
        await fireEvent.press(screen.getByLabelText('Owed on cards, show accounts'))
        expect(screen.getByText('40% of the limit used, which can lower your credit score')).toBeTruthy()
    })

    it('says when a card payment is still processing, on the tile and next to the card', async () => {
        const paying = accountsSummary([
            { id: '4', name: 'Quicksilver', last_four: '4412', type: 'credit', subtype: 'credit card', balance_current: 800, balance_available: 1200 },
        ] as any, [{ id: 'p', date: '2026-11-08', amount: 800, money_in: true, name: 'Payment', bank_account_id: '4' }])
        await render(<AccountsRow {...paying} updatedAt={null} wide />)
        expect(screen.getAllByText('$0.00').length).toBeGreaterThan(0)
        expect(screen.getByText('$800.00 payment processing')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Owed on cards, show accounts'))
        expect(screen.getByText('Paid off once your $800.00 payment posts. Your bank still shows $800.00.')).toBeTruthy()
    })

    it('shows nothing without linked banks', async () => {
        const empty = accountsSummary([])
        await render(<AccountsRow {...empty} updatedAt={null} wide />)
        expect(screen.queryByText('Checking')).toBeNull()
    })
})

describe('BudgetList', () => {
    const props = {
        title: 'Budget for October',
        rows: [
            { name: 'Entertainment', planned: 100, spent: 120, left: -20 },
            { name: 'Food', planned: 400, spent: 120, left: 280 },
            { name: 'Gifts', planned: 0, spent: 25, left: -25 },
            { name: 'Unused', planned: 0, spent: 0, left: 0 },
        ],
        uncategorized: 40,
        goals: [{ name: 'Fenner', type: 'income', planned: 1800, actual: 900 }, { name: 'Sofi Savings', type: 'savings', planned: 500, actual: 600 }],
        onCategorize: jest.fn(),
        onEditBudget: jest.fn(),
        onOpenCategory: jest.fn(),
    }

    it('shows what\'s left or over in each category, and hides categories with no plan and no spending', async () => {
        await render(<BudgetList {...props} />)
        expect(screen.getByText('$20.00 over')).toBeTruthy()
        expect(screen.getByText('$280.00 left')).toBeTruthy()
        expect(screen.getByText('$120.00 of $400.00')).toBeTruthy()
        expect(screen.getByText('No budget')).toBeTruthy()
        expect(screen.queryByText('Unused')).toBeNull()
    })

    it('says when a category is paid once a month, like rent', async () => {
        await render(<BudgetList {...props} rows={[{ name: 'Rent', planned: 1200, spent: 1200, left: 0, paidMonthly: true }]} />)
        expect(screen.getByText('$1,200.00 of $1,200.00 · paid once a month')).toBeTruthy()
    })

    it('links uncategorized spending to categorizing, and the title to editing the budget', async () => {
        await render(<BudgetList {...props} />)
        await fireEvent.press(screen.getByText('Give these a category'))
        expect(props.onCategorize).toHaveBeenCalled()
        await fireEvent.press(screen.getByText('Edit budget'))
        expect(props.onEditBudget).toHaveBeenCalled()
    })

    it('shows income and savings goals', async () => {
        await render(<BudgetList {...props} />)
        expect(screen.getByText('$900.00 to go')).toBeTruthy()
        expect(screen.getByText('Reached')).toBeTruthy()
    })
})

describe('ActivityList', () => {
    it('shows short dates, money in green with +, money out with -, and transfers as moves', async () => {
        await render(<ActivityList title="Recent" empty="None" items={[
            { id: '1', name: 'Zelle from Jake', date: '2026-10-05', type: 'income', amount: 74.2 },
            { id: '2', name: 'SEPTA', date: '2026-10-05', type: 'expense', amount: 6.5 },
            { id: '3', name: 'CHASE CREDIT CRD', date: '2026-10-06', type: 'transfer', amount: 594.8 },
        ]} />)
        expect(screen.getAllByText('Oct 5')).toHaveLength(2)
        expect(screen.getByText('+$74.20')).toBeTruthy()
        expect(screen.getByText('-$6.50')).toBeTruthy()
        expect(screen.getByText('$594.80')).toBeTruthy()
        expect(screen.getByText('Transfer between your accounts')).toBeTruthy()
    })

    it('says when there is nothing to show', async () => {
        await render(<ActivityList title="Coming up" empty="No subscriptions due in the next 30 days." items={[]} />)
        expect(screen.getByText('No subscriptions due in the next 30 days.')).toBeTruthy()
    })
})

describe('AccountsRow: card due dates', () => {
    const { fake } = require('../../../../test/fakeSupabase')
    const onChanged = jest.fn()
    const card = (over: object = {}) => ({ id: 'c1', name: 'Quicksilver', last_four: '4412', type: 'credit', subtype: 'credit card', balance_current: 500, balance_available: 1500, payment_due_day: 15, ...over })
    const row = (cards: object[], today = '2026-12-01') => accountsSummary(cards as any, [], today)
    const openCards = () => fireEvent.press(screen.getByLabelText('Owed on cards, show accounts'))

    beforeEach(() => { fake.reset(); onChanged.mockClear() })

    it('shows the next payment due on the tile and next to the card', async () => {
        await render(<AccountsRow {...row([card()])} updatedAt={null} wide onChanged={onChanged} />)
        expect(screen.getByText('Next payment due Dec 15')).toBeTruthy()
        await openCards()
        expect(screen.getByText('Payment due Dec 15, in 14 days')).toBeTruthy()
    })

    it('stands out when it is due within 3 days', async () => {
        await render(<AccountsRow {...row([card()], '2026-12-14')} updatedAt={null} wide onChanged={onChanged} />)
        expect(screen.getByText('Next payment due tomorrow')).toBeTruthy()
        await openCards()
        expect(screen.getByText('Payment due Dec 15, tomorrow')).toBeTruthy()
    })

    it('a paid-off card has nothing to pay', async () => {
        await render(<AccountsRow {...row([card({ balance_current: 0 })])} updatedAt={null} wide onChanged={onChanged} />)
        expect(screen.queryByText(/Next payment due/)).toBeNull()
        await openCards()
        expect(screen.getByText('Nothing to pay. Due on the 15th each month.')).toBeTruthy()
    })

    it('you can add a due date to a card, and the balances reload', async () => {
        await render(<AccountsRow {...row([card({ payment_due_day: null })])} updatedAt={null} wide onChanged={onChanged} />)
        await openCards()
        await fireEvent.press(screen.getByLabelText('Add due date for Quicksilver ••4412'))
        expect(screen.getByText('When is the Quicksilver ••4412 payment due?')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('The 21st'))
        expect(fake.calls('bank_accounts')[0].ops).toContainEqual({ method: 'update', args: [{ payment_due_day: 21 }] })
        expect(onChanged).toHaveBeenCalled()
        expect(screen.queryByText('When is the Quicksilver ••4412 payment due?')).toBeNull()
    })

    it('you can change or remove it', async () => {
        await render(<AccountsRow {...row([card()])} updatedAt={null} wide onChanged={onChanged} />)
        await openCards()
        await fireEvent.press(screen.getByLabelText('Change due date for Quicksilver ••4412'))
        expect(screen.getByLabelText('The 15th').props.accessibilityState).toMatchObject({ selected: true })
        await fireEvent.press(screen.getByText('Remove due date'))
        expect(fake.calls('bank_accounts')[0].ops).toContainEqual({ method: 'update', args: [{ payment_due_day: null }] })
    })

    it('says so when it could not be saved, and stays open', async () => {
        fake.table('bank_accounts', { data: null, error: { message: 'offline' } })
        await render(<AccountsRow {...row([card()])} updatedAt={null} wide onChanged={onChanged} />)
        await openCards()
        await fireEvent.press(screen.getByLabelText('Change due date for Quicksilver ••4412'))
        await fireEvent.press(screen.getByLabelText('The 3rd'))
        expect(await screen.findByText("Couldn't save the due date. Check your connection and try again.")).toBeTruthy()
        expect(onChanged).not.toHaveBeenCalled()
    })

    it('checking and savings accounts have no due date', async () => {
        await render(<AccountsRow {...row([{ id: 'k', name: 'Checking', type: 'depository', subtype: 'checking', balance_current: 10 }])} updatedAt={null} wide onChanged={onChanged} />)
        await fireEvent.press(screen.getByLabelText('Checking, show accounts'))
        expect(screen.queryByText(/due date/)).toBeNull()
    })
})
