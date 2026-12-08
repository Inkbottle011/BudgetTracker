import { render, screen } from '@testing-library/react-native'
import { SubscriptionForm } from '../screens/SubscriptionForm'

const draft = { id: 's1', type: 'Expense', name: 'Gym membership', amount: '40', category: 'Gym', frequency: 'monthly' as const, startDate: '2026-01-05', endDate: '', note: '' }

it("keeps a subscription's category when it's no longer a choice (like a retired one)", async () => {
    await render(<SubscriptionForm initial={draft} budgetCategories={{ Expense: ['Rent', 'Food'] }} onSave={jest.fn()} onCancel={jest.fn()} />)
    expect(screen.getByText('Rent')).toBeTruthy()
    expect(screen.getByText('Gym')).toBeTruthy()
})
