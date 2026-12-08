import { Text } from 'react-native'
import { render, screen, fireEvent } from '@testing-library/react-native'
import { Dialog } from '../Dialog'
import { Button } from '../ui'

describe('Dialog', () => {
    it('shows its title, what is in it, and its buttons', async () => {
        const save = jest.fn()
        await render(
            <Dialog title="Rename Food" onClose={() => {}} buttons={<Button label="Save" onPress={save} />}>
                <Text>New name</Text>
            </Dialog>,
        )
        expect(screen.getByRole('header', { name: 'Rename Food' })).toBeTruthy()
        expect(screen.getByText('New name')).toBeTruthy()
        await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
        expect(save).toHaveBeenCalled()
    })

    it('shows nothing when closed', async () => {
        await render(<Dialog visible={false} title="Rename Food" onClose={() => {}}><Text>New name</Text></Dialog>)
        expect(screen.queryByText('Rename Food')).toBeNull()
    })

    it('gives big ones a close button and a line above the title', async () => {
        const close = jest.fn()
        await render(<Dialog big title="Income" kicker="Step 1 of 4" onClose={close}><Text>How much?</Text></Dialog>)
        expect(screen.getByText('Step 1 of 4')).toBeTruthy()
        await fireEvent.press(screen.getByRole('button', { name: 'Close' }))
        expect(close).toHaveBeenCalled()
    })

    it('has no close button on small ones (they have Cancel)', async () => {
        await render(<Dialog title="Rename Food" onClose={() => {}}><Text>New name</Text></Dialog>)
        expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
    })
})
