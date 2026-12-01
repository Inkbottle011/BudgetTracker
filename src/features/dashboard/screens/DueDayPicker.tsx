import { useState } from 'react'
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView } from 'react-native'
import { useStyles, Palette } from '../../../shared/theme/theme'
import { Button } from '../../../shared/ui/ui'
import { setCardDueDay } from '../../bank/api'
import { ordinal } from '../logic/display'

interface Props {
    accountId: string
    cardName: string
    current: number | null
    onClose: () => void
    onSaved: () => void
}

/** Pick the day of the month a card's payment is due (it's on your card statement). */
export function DueDayPicker({ accountId, cardName, current, onClose, onSaved }: Props) {
    const styles = useStyles(makeStyles)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function save(day: number | null) {
        setSaving(true)
        setError(null)
        try {
            await setCardDueDay(accountId, day)
            onSaved()
            onClose()
        } catch (e: any) {
            setError(e?.message ?? "Couldn't save the due date.")
        } finally {
            setSaving(false)
        }
    }

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <ScrollView contentContainerStyle={styles.scroll}>
                    <View style={styles.card}>
                        <Text style={styles.title} accessibilityRole="header">When is the {cardName} payment due?</Text>
                        <Text style={styles.help}>Pick the day of the month. It's on your card statement, as the payment due date.</Text>
                        <View style={styles.grid}>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                                const selected = day === current
                                return (
                                    <TouchableOpacity key={day} disabled={saving} onPress={() => save(day)}
                                        accessibilityRole="button" accessibilityLabel={`The ${ordinal(day)}`}
                                        accessibilityState={{ selected, disabled: saving }}
                                        style={[styles.day, selected && styles.daySelected]}>
                                        <Text style={[styles.dayText, selected && styles.dayTextSelected]}>{day}</Text>
                                    </TouchableOpacity>
                                )
                            })}
                        </View>
                        <Text style={styles.note}>In shorter months, a day past the end (like the 31st) means the last day.</Text>
                        {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
                        <View style={styles.buttons}>
                            {current !== null && <Button variant="secondary" label="Remove due date" disabled={saving} onPress={() => save(null)} />}
                            <Button variant="ghost" label="Cancel" onPress={onClose} />
                        </View>
                    </View>
                </ScrollView>
            </View>
        </Modal>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: C.scrim },
    scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
    card: { width: '100%', maxWidth: 400, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 20, gap: 10 },
    title: { fontSize: 18, fontWeight: '700', color: C.ink, lineHeight: 24 },
    help: { fontSize: 13, color: C.muted, lineHeight: 18 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    day: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
    daySelected: { backgroundColor: C.primary, borderColor: C.primary },
    dayText: { fontSize: 14, color: C.ink, fontWeight: '600' },
    dayTextSelected: { color: C.onPrimary },
    note: { fontSize: 12, color: C.faint },
    error: { fontSize: 13, color: C.bad },
    buttons: { gap: 6, marginTop: 4 },
})
