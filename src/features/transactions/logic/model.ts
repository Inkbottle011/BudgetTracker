export type TransactionType = 'income' | 'expense' | 'savings' | 'investment'

/** A saved transaction, as the app reads it. */
export interface Transaction {
    id: string
    user_id: string
    amount: number
    type: TransactionType
    note?: string
    name?: string
    /** The bank's or file's wording, kept when you rename a transaction */
    original_name?: string | null
    category_label?: string
    date: string
    created_at: string
    subscription_id?: string | null
}
