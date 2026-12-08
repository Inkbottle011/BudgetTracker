// Linked banks, from the app's side. All bank access happens in the "bank" server function;
// the app never sees or stores a bank token.
import { supabase } from '../../../shared/supabase'
import { addDays, toDateString, daysInMonth } from '../../../shared/dates'
import { transactionsByIds } from '../../transactions/api'

export interface LinkedBank {
    id: string
    /** plaid, teller or simplefin */
    provider?: string
    institution_name: string | null
    status: 'active' | 'error' | 'needs_relink'
    last_error: string | null
    last_synced_at: string | null
    sync_from: string
    accounts: BankAccountRow[]
}

export interface BankAccountRow {
    id: string
    name: string | null
    last_four: string | null
    type: string | null
    subtype?: string | null
    balance_current?: number | string | null
    balance_available?: number | string | null
    balance_updated_at?: string | null
    /** Cards: the day of the month the payment is due (you enter it; banks don't send it) */
    payment_due_day?: number | null
}

const toNumber = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

export function formatBalance(n: number | null | undefined): string {
    if (n === null || n === undefined || Number.isNaN(n)) return '—'
    const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return `${n < 0 ? '-' : ''}$${s}`
}

/** Usage at or above this share of the limit is flagged (it starts to affect credit scores). */
export const HIGH_CARD_USAGE = 30

/** Linked credit cards: what's owed, credit left, and share of the limit used, plus totals. */
export function cardSummary(accounts: BankAccountRow[]) {
    const usedPercent = (owed: number | null, available: number | null) =>
        owed === null || available === null || owed + available <= 0 ? null : Math.round((owed / (owed + available)) * 100)
    const cards = accounts.filter(a => a.type === 'credit').map(a => {
        const owed = toNumber(a.balance_current), available = toNumber(a.balance_available)
        return { ...a, owed, available, usedPercent: usedPercent(owed, available) }
    })
    const known = cards.filter(c => c.owed !== null)
    const round = (n: number) => Math.round(n * 100) / 100
    const totalOwed = round(known.reduce((s, c) => s + (c.owed ?? 0), 0))
    const totalAvailable = round(known.reduce((s, c) => s + (c.available ?? 0), 0))
    return { cards, totalOwed, totalAvailable, usedPercent: known.length ? usedPercent(totalOwed, totalAvailable) : null }
}

/** One line for an account in Settings, e.g. "Sapphire ••9876 · $812.40 owed". */
export function accountLabel(a: BankAccountRow): string {
    const base = `${a.name ?? 'Account'}${a.last_four ? ` ••${a.last_four}` : ''}`
    const bal = toNumber(a.balance_current)
    if (bal === null) return base
    return `${base} · ${formatBalance(bal)}${a.type === 'credit' ? ' owed' : ''}`
}

/** "Updated 3 hours ago" for a balance timestamp. */
export function updatedAgo(iso: string, now = new Date()): string {
    return describeStatus({ status: 'active', last_error: null, last_synced_at: iso }, now).replace('Synced', 'Updated')
}

/**
 * Where importing should start for a newly linked bank: the day after your latest transaction,
 * so nothing you already have is imported twice. With nothing recent, the last 30 days.
 */
/** How far back a newly linked bank is asked to share transactions: January 1 of this year. */
export function earliestStartDate(today: string): string {
    return `${today.slice(0, 4)}-01-01`
}

/** The day after your latest transaction (so nothing overlaps), but no earlier than January 1. */
export function suggestedStartDate(transactions: { date: string }[], today: string): string {
    const earliest = earliestStartDate(today)
    const latest = transactions.map(t => String(t.date).slice(0, 10)).sort().at(-1)
    if (!latest || latest < earliest) return earliest
    const next = addDays(latest, 1)
    return next > today ? today : next
}

export function describeStatus(bank: Pick<LinkedBank, 'status' | 'last_error' | 'last_synced_at'>, now = new Date()): string {
    if (bank.status === 'needs_relink') return 'Needs relinking: the bank stopped sharing data'
    if (bank.status === 'error') return `Last sync failed: ${bank.last_error ?? 'unknown error'}`
    if (!bank.last_synced_at) return 'Not synced yet'
    const minutes = Math.max(0, Math.round((now.getTime() - new Date(bank.last_synced_at).getTime()) / 60000))
    const plural = (n: number, unit: string) => `Synced ${n} ${unit}${n === 1 ? '' : 's'} ago`
    if (minutes < 60) return plural(minutes, 'minute')
    if (minutes < 60 * 24) return plural(Math.round(minutes / 60), 'hour')
    return plural(Math.round(minutes / (60 * 24)), 'day')
}

export class BankError extends Error {
    constructor(message: string, public code?: string) { super(message) }
}

/** Calls the bank server function, turning its errors into readable messages. */
export async function callBank(action: 'link' | 'link-session' | 'sync' | 'unlink' | 'providers', extra: Record<string, unknown> = {}): Promise<any> {
    const { data, error } = await supabase.functions.invoke('bank', { body: { action, ...extra } })
    if (!error) return data
    let body: any = null
    try { body = await (error as any).context?.json?.() } catch { /* no body */ }
    if (body?.error) throw new BankError(body.error, body.code)
    throw new BankError("Couldn't reach the bank service. Check your connection and try again.")
}

export async function fetchLinkedBanks(): Promise<LinkedBank[]> {
    const { data: banks, error } = await supabase.from('bank_connections')
        .select('id, provider, institution_name, status, last_error, last_synced_at, sync_from')
        .order('created_at')
    if (error) throw new Error(error.message)
    const { data: accounts } = await supabase.from('bank_accounts')
        .select('id, connection_id, name, last_four, type, balance_current, balance_available, balance_updated_at')
    return (banks ?? []).map((b: any) => ({
        ...b,
        accounts: (accounts ?? []).filter((a: any) => a.connection_id === b.id),
    }))
}

// ---------------------------------------------------------------- possible duplicates

/** A bank transaction held back because it looks like one you already have. */
export interface PossibleDuplicate {
    id: string
    date: string
    amount: number
    type: string
    name: string | null
    existing_transaction_id: string | null
    /** Yours, or null if you've deleted it since */
    mine: { id: string; date: string; amount: number; name: string | null; note: string | null } | null
}

export type DuplicateChoice = 'keep_mine' | 'use_bank' | 'keep_both'

export async function fetchPossibleDuplicates(): Promise<PossibleDuplicate[]> {
    const { data, error } = await supabase.from('bank_possible_duplicates')
        .select('id, date, amount, type, name, existing_transaction_id')
        .order('date', { ascending: false })
    if (error) throw new Error(error.message)
    const reviews = data ?? []
    const ids = reviews.map((r: any) => r.existing_transaction_id).filter(Boolean)
    let mine: any[] = []
    if (ids.length) {
        mine = await transactionsByIds(ids)
    }
    return reviews.map((r: any) => ({
        ...r,
        amount: Number(r.amount),
        mine: mine.find(m => m.id === r.existing_transaction_id) ?? null,
    }))
}

export async function resolvePossibleDuplicate(id: string, choice: DuplicateChoice) {
    const { error } = await supabase.rpc('resolve_possible_duplicate', { p_id: id, p_choice: choice })
    if (error) throw new Error(error.message)
}

/** "Oct 1" */
export function shortDate(date: string): string {
    return new Date(`${String(date).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Added to the message after linking or syncing, when some transactions need a look. */
export function reviewNote(n: number | undefined): string {
    if (!n) return ''
    return n === 1
        ? ' 1 might already be in the app: check it under Possible duplicates.'
        : ` ${n} might already be in the app: check them under Possible duplicates.`
}

/**
 * Savings-type accounts: savings, vaults (SoFi labels them "cash management"), money market, CDs.
 * Matches how the bank sync decides what counts as savings.
 */
export function isSavingsAccount(a: { type?: string | null; subtype?: string | null }): boolean {
    return a.type === 'depository' && /savings|money\s*market|cash\s*management|\bcd\b/i.test(a.subtype ?? '')
}

/** Latest balances of every linked account, for the dashboard. */
export async function loadAccountBalances(): Promise<BankAccountRow[]> {
    const { data } = await supabase.from('bank_accounts')
        .select('id, name, last_four, type, subtype, balance_current, balance_available, balance_updated_at, payment_due_day')
    return (data ?? []) as BankAccountRow[]
}

/**
 * The next date a card payment is due, given the day of the month (1-31) and today.
 * In shorter months it's the last day (31 → February 28). Today counts as still to come.
 */
export function nextPaymentDue(day: number, today: string): { date: string; days: number } {
    const [y, m] = today.split('-').map(Number)
    const inMonth = (year: number, month0: number) =>
        toDateString(new Date(year, month0, Math.min(day, daysInMonth(year, month0))))
    let date = inMonth(y, m - 1)
    if (date < today) date = inMonth(y, m)
    const days = Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000)
    return { date, days }
}

/** "today", "tomorrow" or "in 9 days". */
export function dueIn(days: number): string {
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

/** Saves the day of the month a card's payment is due, or clears it (null). */
export async function setCardDueDay(accountId: string, day: number | null): Promise<void> {
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) throw new Error('Pick a day from 1 to 31.')
    const { error } = await supabase.from('bank_accounts').update({ payment_due_day: day }).eq('id', accountId)
    if (error) throw new Error("Couldn't save the due date. Check your connection and try again.")
}

export interface PendingCharge {
    id: string; date: string; amount: number; money_in: boolean; name: string | null
    /** Which linked account it's on (so a card payment that's still processing can count against that card) */
    bank_account_id?: string | null
}

/** Charges your bank hasn't posted yet, newest first. Empty if there are none, or before the setup has run. */
export async function loadPendingCharges(): Promise<PendingCharge[]> {
    const { data, error } = await supabase.from('bank_pending_transactions')
        .select('id, date, amount, money_in, name, bank_account_id').order('date', { ascending: false })
    if (error) return []
    return (data ?? []).map((r: any) => ({ ...r, amount: Number(r.amount) }))
}

/** Ways this person can link a bank: plaid (only for people it's turned on for) and simplefin (everyone). */
export async function linkMethods(): Promise<string[]> {
    try {
        const r = await callBank('providers')
        return Array.isArray(r?.providers) ? r.providers : ['simplefin']
    } catch {
        return ['simplefin']
    }
}
