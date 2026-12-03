import { render, screen, fireEvent, waitFor } from '@testing-library/react-native'
import BudgetScreen from '../screens/BudgetScreen'
import { ToastContext } from '../../../shared/ui/ToastContext'
import { fake } from '../../../../test/fakeSupabase'

jest.mock('../../../shared/supabase', () => require('../../../../test/fakeSupabase').module)

const showToast = jest.fn()
const updates = () => fake.calls('budget_items').flatMap(c => c.ops.filter(o => o.method === 'update').map(o => ({ set: o.args[0], call: c })))
const months = (id: string, amount: number, year = 2026) => Array.from({ length: 12 }, (_, i) => ({ budget_item_id: id, month: i + 1, year, amount }))
let items: any[]

function setWidth(width: number) {
    jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 })
}

beforeEach(() => {
    fake.reset()
    showToast.mockClear()
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
    jest.setSystemTime(new Date(2026, 9, 22, 12))   // Oct 22, 2026
    items = [
        { id: 'rent', name: 'Rent', type: 'expense', retired_from: null },
        { id: 'gym', name: 'Gym', type: 'expense', retired_from: null },
        { id: 'pool', name: 'Pool', type: 'expense', retired_from: '2026-05-01' },
    ]
    // The database: updates change the items, and their responses come from them
    fake.table('budget_items', call => {
        const update = call.ops.find(o => o.method === 'update')
        if (update) {
            const id = call.ops.find(o => o.method === 'eq')?.args[1]
            items = items.map(i => (i.id === id ? { ...i, ...update.args[0] } : i))
            return { data: null, error: null }
        }
        return { data: items, error: null }
    })
    fake.table('budget_amounts', call => call.ops.some(o => o.method === 'upsert') ? { data: null, error: null } : { data: [
        ...months('rent', 900), ...months('gym', 40), ...months('pool', 25).slice(0, 4),
    ] })
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })

async function renderScreen() {
    await render(<ToastContext.Provider value={{ showToast }}><BudgetScreen /></ToastContext.Provider>)
    await screen.findByText('Rent')
}

async function openRetire(name: string, amount: string) {
    await fireEvent.press(screen.getByRole('button', { name: `Change ${name}, ${amount} a month` }))
    await fireEvent.press(screen.getByRole('button', { name: 'Retire' }))
}

it('retires an item from the month you pick; it leaves the budget and is listed as retired', async () => {
    await renderScreen()
    await openRetire('Gym', '$40')
    expect(screen.getByText('Retire Gym')).toBeTruthy()
    // Starts at this month; pick another
    expect(screen.getByRole('button', { name: 'October' }).props.accessibilityState).toMatchObject({ selected: true })
    await fireEvent.press(screen.getByRole('button', { name: 'September' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Retire from September 2026' }))
    await waitFor(() => expect(updates()[0]?.set).toEqual({ retired_from: '2026-09-01' }))
    expect(updates()[0].call.ops).toContainEqual({ method: 'eq', args: ['id', 'gym'] })
    await waitFor(() => expect(screen.queryByRole('button', { name: /Change Gym/ })).toBeNull())
    expect(screen.getByText('Retired')).toBeTruthy()
    expect(screen.getByText('Retired from September 2026')).toBeTruthy()
    expect(showToast).toHaveBeenLastCalledWith('Gym retired from September 2026', 'success', expect.objectContaining({ label: 'Undo' }))
})

it('can pick a month in another year', async () => {
    await renderScreen()
    await openRetire('Gym', '$40')
    await fireEvent.press(screen.getByRole('button', { name: 'Later year' }))
    await fireEvent.press(screen.getByRole('button', { name: 'February' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Retire from February 2027' }))
    await waitFor(() => expect(updates()[0]?.set).toEqual({ retired_from: '2027-02-01' }))
})

it('undo puts it back as it was, with its plan', async () => {
    await renderScreen()
    await openRetire('Gym', '$40')
    await fireEvent.press(screen.getByRole('button', { name: 'Retire from October 2026' }))
    await waitFor(() => expect(showToast).toHaveBeenCalled())
    const undo = showToast.mock.calls.at(-1)[2].onPress
    await undo()
    expect(updates().at(-1)!.set).toEqual({ retired_from: null })
    const restored = fake.calls('budget_amounts').flatMap(c => c.ops.filter(o => o.method === 'upsert').map(o => o.args[0])).flat()
    expect(restored.map((r: any) => r.month)).toEqual([10, 11, 12])
})

it('cancel leaves it alone', async () => {
    await renderScreen()
    await openRetire('Gym', '$40')
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Retire Gym')).toBeNull()
    expect(updates()).toEqual([])
})

it('a retired item can be brought back, or its month changed', async () => {
    await renderScreen()
    expect(screen.getByText('Pool')).toBeTruthy()
    expect(screen.getByText('Retired from May 2026')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Change when Pool retires' }))
    expect(screen.getByRole('button', { name: 'May' }).props.accessibilityState).toMatchObject({ selected: true })
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Bring back Pool' }))
    await waitFor(() => expect(updates()[0]?.set).toEqual({ retired_from: null }))
    expect(await screen.findByRole('button', { name: /Change Pool/ })).toBeTruthy()
})

it('by month: earlier months keep their plan, and retired months say so and cannot be changed', async () => {
    setWidth(1200)
    items = items.map(i => (i.id === 'pool' ? { ...i, retired_from: '2026-05-01' } : i))
    await renderScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'By month' }))
    expect(screen.getByRole('button', { name: 'Pool, Apr' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Pool, May' })).toBeNull()
    expect(screen.getByLabelText('Pool, May, retired')).toBeTruthy()
})

it("an item retired before this year isn't in the grid at all", async () => {
    setWidth(1200)
    items = items.map(i => (i.id === 'pool' ? { ...i, retired_from: '2026-01-01' } : i))
    await renderScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'By month' }))
    expect(screen.queryByRole('button', { name: 'Pool, Jan' })).toBeNull()
    expect(screen.queryByLabelText('Pool, Jan, retired')).toBeNull()
    expect(screen.getByText('Retired from January 2026')).toBeTruthy()
})

it('deleting suggests retiring instead, to keep its past', async () => {
    await renderScreen()
    await fireEvent.press(screen.getByLabelText('Delete Gym'))
    expect(screen.getByText('Delete Gym?')).toBeTruthy()
    expect(screen.getByText(/Retire it instead/)).toBeTruthy()
})
