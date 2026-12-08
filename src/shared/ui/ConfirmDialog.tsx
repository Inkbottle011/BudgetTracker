// "Are you sure?" before something is deleted, as a small card over the page.
import { Text, StyleSheet } from 'react-native'
import { useStyles } from '../theme/theme'
import type { Palette } from '../theme/themes'
import { Button } from './ui'
import { Dialog } from './Dialog'

export function ConfirmDialog({ visible, title, message, confirmLabel, onConfirm, onCancel, busy }: {
    visible: boolean
    title: string
    message?: string
    confirmLabel: string
    onConfirm: () => void
    onCancel: () => void
    busy?: boolean
}) {
    const s = useStyles(makeStyles)
    return (
        <Dialog visible={visible} alert title={title} onClose={onCancel} maxWidth={420} buttons={<>
            <Button variant="secondary" label="Cancel" onPress={onCancel} disabled={busy} />
            <Button variant="danger" label={confirmLabel} onPress={onConfirm} loading={busy} />
        </>}>
            {message && <Text style={s.message}>{message}</Text>}
        </Dialog>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    message: { fontSize: 14, color: C.text, lineHeight: 20 },
})
