import { useState } from 'react'
import { View, ScrollView, Modal, StyleSheet } from 'react-native'
import { Page, PageTitle, Button, useIsWide } from '../../../shared/ui/ui'
import { useStyles, useTheme, Palette } from '../../../shared/theme/theme'
import { useTransactionLogic } from '../logic/useTransactionLogic'
import { TransactionList } from './TransactionList'
import { TransactionForm } from './TransactionForm'
import { OwedPanel } from './OwedPanel'
import { UncategorizedPanel } from './UncategorizedPanel'
import { PendingPanel } from './PendingPanel'

/**
 * Transactions: the list, with the add/edit form beside it on a computer,
 * or in a full-screen sheet on a phone (opened with "+ Add" or by tapping a row).
 */
export default function TransactionsScreen() {
    const logic = useTransactionLogic()
    const wide = useIsWide()
    const styles = useStyles(makeStyles)
    const { backdrop } = useTheme()
    const [addOpen, setAddOpen] = useState(false)

    const sheetOpen = !wide && (addOpen || !!logic.editingTransaction)
    const closeSheet = () => { setAddOpen(false); logic.setEditingTransaction(null) }

    const list = (
        <>
            <PendingPanel refreshWhen={logic.transactions} />
            <OwedPanel transactions={logic.transactions} onChanged={logic.fetchTransactions} />
            <UncategorizedPanel transactions={logic.transactions} budgetCategories={logic.budgetCategories} onChanged={logic.fetchTransactions} />
            <TransactionList logic={logic} wide={wide} />
        </>
    )

    const form = (variant: 'card' | 'sheet') => (
        <TransactionForm logic={logic} variant={variant} onClose={closeSheet} />
    )

    if (wide) {
        return (
            <View style={[styles.screen, { backgroundColor: backdrop }]}>
                <View style={styles.columns}>
                    <ScrollView style={styles.listColumn} contentContainerStyle={styles.columnContent} keyboardShouldPersistTaps="handled">
                        <PageTitle title="Transactions" />
                        {list}
                    </ScrollView>
                    <ScrollView style={styles.formColumn} contentContainerStyle={styles.columnContent} keyboardShouldPersistTaps="handled">
                        {form('card')}
                    </ScrollView>
                </View>
            </View>
        )
    }

    return (
        <View style={[styles.screen, { backgroundColor: backdrop }]}>
            <Page>
                <PageTitle
                    title="Transactions"
                    actions={<Button label="+ Add" accessibilityLabel="Add a transaction" onPress={() => { logic.setEditingTransaction(null); setAddOpen(true) }} />}
                />
                {list}
            </Page>
            <Modal visible={sheetOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeSheet}>
                {form('sheet')}
            </Modal>
        </View>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: C.page },
    columns: { flex: 1, flexDirection: 'row', gap: 24, width: '100%', maxWidth: 1240, alignSelf: 'center', paddingHorizontal: 28 },
    listColumn: { flex: 3 },
    formColumn: { width: 360, flexGrow: 0, flexShrink: 0 },
    columnContent: { paddingVertical: 28 },
})
