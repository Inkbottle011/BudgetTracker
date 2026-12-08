import { create } from 'zustand'
import { Transaction } from './model'

/** Your transactions, shared by every page that shows or adds up spending. */
export const useTransactionStore = create<{ transactions: Transaction[]; setTransactions: (t: Transaction[]) => void }>((set) => ({
    transactions: [],
    setTransactions: (transactions) => set({ transactions }),
}))
