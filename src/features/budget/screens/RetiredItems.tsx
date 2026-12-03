// The items retired by the month or year shown, at the bottom of the Budget page.
import { View, Text, StyleSheet } from 'react-native'
import { useStyles, Palette } from '../../../shared/theme/theme'
import { Section, Button } from '../../../shared/ui/ui'
import { BudgetItem, SECTION_LABELS } from '../logic/types'
import { retiredFrom, monthLabel } from '../logic/calculations'

export function RetiredItems({ items, onChange, onBringBack }: {
    items: BudgetItem[]
    onChange: (item: BudgetItem) => void
    onBringBack: (item: BudgetItem) => void
}) {
    const s = useStyles(makeStyles)
    if (!items.length) return null
    return (
        <Section title="Retired">
            <Text style={s.help}>No longer part of your budget. Their earlier months and past transactions are kept.</Text>
            {items.map((item, i) => {
                const from = retiredFrom(item)
                return (
                    <View key={item.id} style={[s.row, i > 0 && s.rowBorder]}>
                        <View style={{ flex: 1, minWidth: 160 }}>
                            <Text style={s.name}>{item.name}</Text>
                            <Text style={s.meta}>{SECTION_LABELS[item.type]?.title ?? item.type}</Text>
                            {from && <Text style={s.meta}>{`Retired from ${monthLabel(from)}`}</Text>}
                        </View>
                        <View style={s.buttons}>
                            <Button small variant="ghost" label="Change month" accessibilityLabel={`Change when ${item.name} retires`} onPress={() => onChange(item)} />
                            <Button small variant="secondary" label="Bring back" accessibilityLabel={`Bring back ${item.name}`} onPress={() => onBringBack(item)} />
                        </View>
                    </View>
                )
            })}
        </Section>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    help: { fontSize: 13, color: C.muted, lineHeight: 18, marginBottom: 6 },
    row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingVertical: 10 },
    rowBorder: { borderTopWidth: 1, borderColor: C.line },
    name: { fontSize: 15, fontWeight: '600', color: C.text },
    meta: { fontSize: 12, color: C.muted, marginTop: 2 },
    buttons: { flexDirection: 'row', gap: 6 },
})
