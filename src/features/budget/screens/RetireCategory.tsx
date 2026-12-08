// Retiring a budget item from a month on: from then it's no longer part of the budget, while earlier
// months and its past transactions stay as they were.
import { useState } from 'react'
import { Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native'
import { useStyles, Palette } from '../../../shared/theme/theme'
import { Button } from '../../../shared/ui/ui'
import { BudgetItem, MONTHS, MONTH_NAMES } from '../logic/types'
import { retiredFrom, monthLabel } from '../logic/calculations'

export function RetireCategory({ item, onClose, onRetire }: {
    item: BudgetItem
    onClose: () => void
    onRetire: (year: number, month: number) => Promise<void>
}) {
    const s = useStyles(makeStyles)
    const now = new Date()
    // An item already retired starts at its month; otherwise this month
    const start = retiredFrom(item) ?? { year: now.getFullYear(), month: now.getMonth() + 1 }
    const [year, setYear] = useState(start.year)
    const [month, setMonth] = useState(start.month)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const when = monthLabel({ year, month })
    const past = year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth() + 1)

    async function go() {
        setBusy(true)
        setError(null)
        try { await onRetire(year, month) } catch (e: any) { setError(e?.message ?? `Couldn't retire ${item.name}`); setBusy(false) }
    }

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <View style={s.overlay}>
                <ScrollView contentContainerStyle={s.scroll}>
                    <View style={s.card}>
                        <Text style={s.title} accessibilityRole="header">Retire {item.name}</Text>
                        <Text style={s.body}>
                            Pick the first month it's no longer part of your budget. From then on it won't be on the Budget
                            page or the Dashboard, or a choice for new transactions. The months before, and its past
                            transactions, stay as they are.
                        </Text>

                        <View style={s.yearRow}>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Earlier year" onPress={() => setYear(y => y - 1)} style={s.arrow} hitSlop={6}>
                                <Text style={s.arrowText}>‹</Text>
                            </TouchableOpacity>
                            <Text style={s.year}>{year}</Text>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Later year" onPress={() => setYear(y => y + 1)} style={s.arrow} hitSlop={6}>
                                <Text style={s.arrowText}>›</Text>
                            </TouchableOpacity>
                        </View>
                        <View style={s.months}>
                            {MONTHS.map((short, i) => {
                                const selected = i + 1 === month
                                return (
                                    <TouchableOpacity key={short} onPress={() => setMonth(i + 1)}
                                        accessibilityRole="button" accessibilityLabel={MONTH_NAMES[i]} accessibilityState={{ selected }}
                                        style={[s.month, selected && s.monthSelected]}>
                                        <Text style={[s.monthText, selected && s.monthTextSelected]}>{short}</Text>
                                    </TouchableOpacity>
                                )
                            })}
                        </View>

                        <Text style={s.note}>
                            {past
                                ? `What's planned for ${item.name} from ${when} on will be cleared. You can undo it straight after.`
                                : `It stays in your budget until then. You can undo it straight after.`}
                        </Text>
                        {error && <Text style={s.error}>{error}</Text>}
                        <View style={s.buttons}>
                            <Button variant="secondary" label="Cancel" onPress={onClose} disabled={busy} />
                            <Button label={`Retire from ${when}`} onPress={go} loading={busy} />
                        </View>
                    </View>
                </ScrollView>
            </View>
        </Modal>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: C.scrim },
    scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    card: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 22, width: '100%', maxWidth: 440 },
    title: { fontSize: 18, fontWeight: '700', color: C.ink, marginBottom: 8 },
    body: { fontSize: 14, color: C.text, lineHeight: 20, marginBottom: 14 },
    yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 10 },
    arrow: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    arrowText: { fontSize: 24, lineHeight: 26, color: C.muted },
    year: { fontSize: 17, fontWeight: '700', color: C.ink, minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] },
    months: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginBottom: 12 },
    month: { width: 64, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
    monthSelected: { backgroundColor: C.primary, borderColor: C.primary },
    monthText: { fontSize: 14, fontWeight: '600', color: C.ink },
    monthTextSelected: { color: C.onPrimary },
    note: { fontSize: 13, color: C.muted, lineHeight: 18, marginBottom: 10 },
    error: { fontSize: 13, color: C.bad, fontWeight: '600', marginBottom: 10 },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 6, flexWrap: 'wrap' },
})
