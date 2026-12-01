import { useState } from 'react'
import { useTheme, useStyles, Palette } from '../../../shared/theme/theme'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { HIGH_CARD_USAGE, updatedAgo, shortDate, dueIn } from '../../bank/api'
import { AccountGroup } from '../logic/summary'
import { tabular, money, ordinal } from '../logic/display'
import { DueDayPicker } from './DueDayPicker'
import { Private } from '../../../shared/ui/Private'

interface Props {
    cash: AccountGroup
    savings: AccountGroup
    cards: AccountGroup
    updatedAt: string | null
    wide: boolean
    /** After a card's due date is changed, so the balances can be loaded again */
    onChanged?: () => void
}

/** Due within this many days: shown in the warning color */
const DUE_SOON_DAYS = 3

/** "Dec 15" further away; "tomorrow" or "today" when it's that close. */
const dueWhen = (due: { date: string; days: number }) => (due.days <= 1 ? dueIn(due.days) : shortDate(due.date))

type Key = 'cash' | 'savings' | 'cards'
const LABELS: Record<Key, string> = { cash: 'Checking', savings: 'Savings', cards: 'Owed on cards' }
const DOT: Record<Key, (C: Palette) => string> = { cash: C => C.primary, savings: C => C.savedMark, cards: C => C.spendMark }

/** Balances from your linked banks. Tap a group to see its accounts. */
export function AccountsRow({ cash, savings, cards, updatedAt, wide, onChanged }: Props) {
    const { c: C } = useTheme()
    const styles = useStyles(makeStyles)
    const [open, setOpen] = useState<Key | null>(null)
    const [picking, setPicking] = useState<{ id: string; name: string; day: number | null } | null>(null)
    const groups = ([['cash', cash], ['savings', savings], ['cards', cards]] as [Key, AccountGroup][]).filter(([, g]) => g.accounts.length > 0)
    if (!groups.length) return null
    const shown = open ? groups.find(([k]) => k === open)?.[1] : null

    return (
        <View style={styles.box}>
            <View style={[styles.tiles, !wide && styles.tilesNarrow]}>
                {groups.map(([key, g], i) => (
                    <TouchableOpacity key={key} onPress={() => setOpen(o => (o === key ? null : key))}
                        accessibilityRole="button" accessibilityState={{ expanded: open === key }} accessibilityLabel={`${LABELS[key]}, show accounts`}
                        style={[styles.tile, i > 0 && (wide ? styles.dividerLeft : styles.dividerTop), open === key && styles.tileOpen]}>
                        <View style={styles.labelRow}>
                            <View style={[styles.dot, { backgroundColor: DOT[key](C) }]} />
                            <Text style={styles.tileLabel}>{LABELS[key]}</Text>
                        </View>
                        <Text style={[styles.tileValue, tabular, key === 'savings' && { color: C.saved }, key === 'cards' && g.total > 0 && { color: C.bad }]}><Private kind="balances">{money(g.total)}</Private></Text>
                        {key === 'cards' && g.processing > 0 && (
                            <Text style={styles.processing}><Private kind="balances">{money(g.processing)}</Private> payment processing</Text>
                        )}
                        {key === 'cards' && g.nextDue && (
                            <Text style={[styles.due, g.nextDue.days <= DUE_SOON_DAYS && styles.dueSoon]}>Next payment due {dueWhen(g.nextDue)}</Text>
                        )}
                        <Text style={styles.tileMeta}>{g.accounts.length} account{g.accounts.length === 1 ? '' : 's'} {open === key ? '▴' : '▾'}</Text>
                    </TouchableOpacity>
                ))}
            </View>
            {shown && (
                <View style={styles.list}>
                    {shown.accounts.map(a => {
                        const available = a.balance_available === null || a.balance_available === undefined ? null : Number(a.balance_available)
                        // While a payment is processing, the bank's numbers are out of date: leave out the limit used
                        const used = open === 'cards' && a.processing === 0 && a.balance !== null && available !== null && a.balance + available > 0
                            ? Math.round((a.balance / (a.balance + available)) * 100) : null
                        const cardName = `${a.name ?? 'Card'}${a.last_four ? ` ••${a.last_four}` : ''}`
                        const owed = (a.balance ?? 0) > 0
                        return (
                            <View key={a.id} style={styles.item}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.itemName}>{`${a.name ?? 'Account'}${a.last_four ? ` ••${a.last_four}` : ''}`}</Text>
                                    {a.processing > 0 && a.reported !== null && (
                                        <Text style={styles.itemMeta}>
                                            {a.balance === 0 ? 'Paid off once your ' : ''}<Private kind="balances">{money(a.processing)}</Private>
                                            {a.balance === 0 ? ' payment posts.' : ' payment still processing.'} Your bank still shows <Private kind="balances">{money(a.reported)}</Private>.
                                        </Text>
                                    )}
                                    {open === 'cards' && a.due && (
                                        <Text style={[styles.itemMeta, owed && a.due.days <= DUE_SOON_DAYS && styles.dueSoon]}>
                                            {owed
                                                ? `Payment due ${shortDate(a.due.date)}, ${dueIn(a.due.days)}`
                                                : `Nothing to pay. Due on the ${ordinal(Number(a.payment_due_day))} each month.`}
                                        </Text>
                                    )}
                                    {open === 'cards' && (
                                        <TouchableOpacity onPress={() => setPicking({ id: a.id, name: cardName, day: a.payment_due_day ? Number(a.payment_due_day) : null })}
                                            accessibilityRole="button" accessibilityLabel={`${a.due ? 'Change' : 'Add'} due date for ${cardName}`} hitSlop={6}>
                                            <Text style={styles.link}>{a.due ? 'Change due date' : 'Add due date'}</Text>
                                        </TouchableOpacity>
                                    )}
                                    {used !== null && (
                                        <Text style={[styles.itemMeta, used >= HIGH_CARD_USAGE && { color: C.bad }]}>
                                            {used}% of the limit used{used >= HIGH_CARD_USAGE ? ', which can lower your credit score' : ''}
                                        </Text>
                                    )}
                                </View>
                                <Text style={[styles.itemValue, tabular]}>{a.balance === null ? 'After the next sync' : <Private kind="balances">{money(a.balance)}</Private>}</Text>
                            </View>
                        )
                    })}
                </View>
            )}
            {picking && (
                <DueDayPicker accountId={picking.id} cardName={picking.name} current={picking.day}
                    onClose={() => setPicking(null)} onSaved={() => onChanged?.()} />
            )}
            {updatedAt && <Text style={styles.updated}>Balances from your banks. {updatedAgo(updatedAt)}.</Text>}
        </View>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    box: { backgroundColor: C.surface, borderRadius: 14, marginBottom: 20, overflow: 'hidden', borderWidth: 1, borderColor: C.line },
    tiles: { flexDirection: 'row' },
    tilesNarrow: { flexDirection: 'column' },
    tile: { flex: 1, paddingVertical: 14, paddingHorizontal: 18 },
    tileOpen: { backgroundColor: C.surfaceAlt },
    dividerLeft: { borderLeftWidth: 1, borderColor: C.line },
    dividerTop: { borderTopWidth: 1, borderColor: C.line },
    labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    tileLabel: { fontSize: 13, color: C.muted, fontWeight: '600' },
    tileValue: { fontSize: 22, fontWeight: '700', color: C.ink, marginTop: 2 },
    processing: { fontSize: 12, color: C.good, fontWeight: '600', marginTop: 2 },
    due: { fontSize: 12, color: C.muted, fontWeight: '600', marginTop: 2 },
    dueSoon: { color: C.warn, fontWeight: '700' },
    link: { fontSize: 12, color: C.primary, fontWeight: '600', marginTop: 4 },
    tileMeta: { fontSize: 12, color: C.faint, marginTop: 2 },
    list: { borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 18, paddingVertical: 6 },
    item: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 12 },
    itemName: { fontSize: 14, color: C.ink },
    itemMeta: { fontSize: 12, color: C.muted, marginTop: 2 },
    itemValue: { fontSize: 14, fontWeight: '600', color: C.ink },
    updated: { fontSize: 11, color: C.faint, paddingHorizontal: 18, paddingBottom: 10, paddingTop: 2 },
})
