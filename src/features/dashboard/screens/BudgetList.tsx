import { useTheme, useStyles, Palette } from '../../../shared/theme/theme'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { BudgetRow, budgetTone } from '../logic/summary'
import { tabular, money } from '../logic/display'
import { Private } from '../../../shared/ui/Private'

interface Props {
    title: string
    rows: BudgetRow[]
    uncategorized: number
    goals: { name: string; type: string; planned: number; actual: number }[]
    onCategorize: () => void
    onEditBudget: () => void
    /** Opens the transactions behind a category */
    onOpenCategory: (name: string) => void
}

/** Every spending category against its plan, then income and savings goals. */
export function BudgetList({ title, rows, uncategorized, goals, onCategorize, onEditBudget, onOpenCategory }: Props) {
    const { c: C } = useTheme()
    const styles = useStyles(makeStyles)
    const visible = rows.filter(r => r.planned > 0 || r.spent > 0)
    return (
        <View style={styles.section}>
            <View style={styles.head}>
                <Text style={styles.title}>{title}</Text>
                <TouchableOpacity onPress={onEditBudget}><Text style={styles.link}>Edit budget</Text></TouchableOpacity>
            </View>

            {visible.length === 0 && uncategorized === 0 && (
                <Text style={styles.empty}>No spending yet. Add categories on the Budget tab to plan how much to spend on each.</Text>
            )}

            {visible.map(r => {
                const tone = budgetTone(r.spent, r.planned)
                const over = tone === 'over'
                const share = r.planned > 0 ? Math.min(1, r.spent / r.planned) : 1
                const barColor = { unplanned: C.faint, onTrack: C.paceMark, close: C.warnMark, over: C.spendMark }[tone]
                const statusColor = { unplanned: C.muted, onTrack: C.good, close: C.warn, over: C.bad }[tone]
                return (
                    <TouchableOpacity key={r.name} style={styles.row} accessibilityRole="button" accessibilityLabel={`See ${r.name} transactions`} onPress={() => onOpenCategory(r.name)}>
                        <View style={styles.rowTop}>
                            <Text style={styles.name} numberOfLines={1}>{r.name}</Text>
                            <Text style={[styles.status, tabular, { color: statusColor }]}>
                                {r.planned === 0 ? 'No budget' : <Private kind="budget">{over ? `${money(r.spent - r.planned)} over` : `${money(r.left)} left`}</Private>}
                            </Text>
                        </View>
                        <View style={styles.track}>
                            <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: barColor }]} />
                        </View>
                        <Text style={[styles.detail, tabular]}><Private kind="budget">{r.planned > 0 ? `${money(r.spent)} of ${money(r.planned)}${r.paidMonthly ? ' · paid once a month' : ''}` : `${money(r.spent)} spent`}</Private></Text>
                    </TouchableOpacity>
                )
            })}

            {uncategorized > 0 && (
                <View style={[styles.row, styles.uncat]}>
                    <View style={styles.rowTop}>
                        <Text style={styles.name}>Uncategorized</Text>
                        <Text style={[styles.status, tabular, { color: C.ink }]}><Private kind="totals">{money(uncategorized)}</Private></Text>
                    </View>
                    <TouchableOpacity onPress={onCategorize}>
                        <Text style={styles.link}>Give these a category</Text>
                    </TouchableOpacity>
                </View>
            )}

            {goals.length > 0 && (
                <>
                    <Text style={styles.subTitle}>Income and savings</Text>
                    {goals.map(g => {
                        const share = g.planned > 0 ? Math.min(1, g.actual / g.planned) : 0
                        const reached = g.planned > 0 && g.actual >= g.planned
                        return (
                            <View key={`${g.type}-${g.name}`} style={styles.row}>
                                <View style={styles.rowTop}>
                                    <Text style={styles.name} numberOfLines={1}>{g.name}</Text>
                                    <Text style={[styles.status, tabular, reached && { color: g.type === 'savings' ? C.saved : C.good }]}>
                                        {reached && g.planned !== 0 ? 'Reached' : <Private kind="budget">{g.planned === 0 ? money(g.actual) : `${money(g.planned - g.actual)} to go`}</Private>}
                                    </Text>
                                </View>
                                {g.planned > 0 && (
                                    <View style={styles.track}>
                                        <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: g.type === 'savings' ? C.savedMark : C.incomeMark }]} />
                                    </View>
                                )}
                                {g.planned > 0 && <Text style={[styles.detail, tabular]}><Private kind="budget">{money(g.actual)} of {money(g.planned)}</Private></Text>}
                            </View>
                        )
                    })}
                </>
            )}
        </View>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    section: { backgroundColor: C.surface, borderRadius: 14, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: C.line },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 },
    title: { fontSize: 18, fontWeight: '700', color: C.ink },
    subTitle: { fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 20, marginBottom: 2 },
    link: { fontSize: 13, color: C.primary, fontWeight: '600' },
    empty: { fontSize: 14, color: C.muted, lineHeight: 20, marginVertical: 8 },
    row: { paddingVertical: 10 },
    rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
    name: { fontSize: 15, color: C.ink, fontWeight: '500', flexShrink: 1 },
    status: { fontSize: 14, fontWeight: '600', color: C.muted },
    track: { height: 6, backgroundColor: C.track, borderRadius: 3, marginTop: 7, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3 },
    detail: { fontSize: 12, color: C.muted, marginTop: 5 },
    uncat: { borderTopWidth: 1, borderColor: C.line, marginTop: 6, paddingTop: 14 },
})
