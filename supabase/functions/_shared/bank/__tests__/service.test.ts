/** @jest-environment node */
import { linkBank, syncConnection, unlinkBank, syncUser, startLink } from '../service.ts'
import { encryptToken, decryptToken } from '../crypto.ts'
import { ProviderError, type BankProvider } from '../types.ts'
import { fake, supabase as db } from '../../../../../test/fakeSupabase'

const KEY = Buffer.alloc(32, 3).toString('base64')

function fakeProvider(over: Partial<BankProvider> = {}): BankProvider & { calls: any[] } {
    const calls: any[] = []
    return {
        name: 'plaid',
        calls,
        // The sign-in window's one-time token, exchanged for the lasting one ("public-bad" gives a bad one)
        exchangeLinkResult: jest.fn(async ({ publicToken }: { publicToken: string }) =>
            ({ accessToken: publicToken === 'public-bad' ? 'bad' : 'token_good', enrollmentId: 'enr_1' })),
        listAccounts: jest.fn(async (token: string) => {
            calls.push(['listAccounts', token])
            return [
                { providerAccountId: 'acc_checking', name: 'Checking', type: 'depository', subtype: 'checking', lastFour: '1234', institutionName: 'Chase' },
                { providerAccountId: 'acc_card', name: 'Sapphire', type: 'credit', subtype: 'credit_card', lastFour: '9876', institutionName: 'Chase' },
            ]
        }),
        listTransactions: jest.fn(async (token: string, accountId: string, since: string) => {
            calls.push(['listTransactions', token, accountId, since])
            return accountId === 'acc_checking'
                ? [
                    { externalId: 't1', providerAccountId: 'acc_checking', date: '2026-10-02', amount: -12.5, description: 'Corner Store', pending: false },
                    { externalId: 't2', providerAccountId: 'acc_checking', date: '2026-10-03', amount: -500, description: 'CHASE CREDIT CRD AUTOPAY', pending: false },
                ]
                : [{ externalId: 't3', providerAccountId: 'acc_card', date: '2026-10-02', amount: -45.99, description: 'Amazon', pending: false }]
        }),
        disconnect: jest.fn(async (token: string) => { calls.push(['disconnect', token]) }),
        getBalance: jest.fn(async (_token: string, accountId: string) =>
            accountId === 'acc_card' ? { current: 812.4, available: 4187.6 } : { current: 1500.25, available: 1400 }),
        ...over,
    } as any
}

const ops = (table: string, method: string) =>
    fake.calls(table).flatMap(c => c.ops.filter(o => o.method === method).map(o => ({ args: o.args, call: c })))

/** A fake database with one linked connection and its two accounts. */
async function databaseWithConnection(status = 'active', lastSynced: string | null = null) {
    const token = await encryptToken('token_good', KEY)
    fake.table('bank_connections', call => {
        if (call.ops.some(o => ['update', 'delete', 'upsert'].includes(o.method))) return { data: { id: 'conn-1' }, error: null }
        return {
            data: [{ id: 'conn-1', user_id: 'user-1', provider: 'plaid', encrypted_token: token, status, sync_from: '2026-09-01', last_synced_at: lastSynced, transfers_checked: true }],
            error: null,
        }
    })
    fake.table('bank_accounts', call => {
        if (call.ops.some(o => o.method === 'upsert' || o.method === 'update')) return { data: [{ id: 'db-acc-1' }, { id: 'db-acc-2' }], error: null }
        return {
            data: [
                { id: 'db-acc-1', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', type: 'depository' },
                { id: 'db-acc-2', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_card', type: 'credit' },
            ],
            error: null,
        }
    })
    fake.table('transactions', call => {
        const upsert = call.ops.find(o => o.method === 'upsert')
        if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
        return { data: [], error: null }
    })
}

const deps = (provider = fakeProvider()) => ({ db: db as any, provider, key: KEY, today: () => '2026-10-06' })

beforeEach(() => fake.reset())

describe('linkBank', () => {
    it('checks the token works, stores it encrypted, saves the accounts and does a first sync', async () => {
        await databaseWithConnection()
        const provider = fakeProvider()
        const result = await linkBank(deps(provider), {
            userId: 'user-1', publicToken: 'public-abc', institutionName: 'Chase', syncFrom: '2026-09-01',
        })
        const saved = ops('bank_connections', 'upsert')[0].args[0]
        expect(saved).toMatchObject({ user_id: 'user-1', provider: 'plaid', provider_enrollment_id: 'enr_1', institution_name: 'Chase', sync_from: '2026-09-01', status: 'active' })
        expect(saved.encrypted_token).not.toContain('token_good')
        expect(await decryptToken(saved.encrypted_token, KEY)).toBe('token_good')
        expect(ops('bank_accounts', 'upsert')[0].args[0]).toEqual([
            expect.objectContaining({ connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', name: 'Checking', last_four: '1234' }),
            expect.objectContaining({ provider_account_id: 'acc_card', type: 'credit' }),
        ])
        expect(result).toMatchObject({ connectionId: 'conn-1', added: 3 })
    })

    it('exchanges the one-time token from the sign-in window when the provider uses one (Plaid)', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ exchangeLinkResult: jest.fn(async () => ({ accessToken: 'token_good', enrollmentId: 'item_1' })) } as any)
        await linkBank(deps(provider), { userId: 'user-1', publicToken: 'public-abc', institutionName: 'Chase', syncFrom: '2026-09-01' })
        expect(provider.exchangeLinkResult).toHaveBeenCalledWith({ publicToken: 'public-abc' })
        const saved = ops('bank_connections', 'upsert')[0].args[0]
        expect(saved.provider_enrollment_id).toBe('item_1')
        expect(await decryptToken(saved.encrypted_token, KEY)).toBe('token_good')
    })

    it('reports that transactions are still loading right after linking, without marking the bank broken', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ listTransactions: jest.fn(async () => { throw new ProviderError('not_ready', 'still loading') }) })
        const result = await linkBank(deps(provider), { userId: 'user-1', publicToken: 'public-abc', institutionName: 'Chase', syncFrom: '2026-09-01' })
        expect(result).toMatchObject({ connectionId: 'conn-1', added: 0, status: 'pending' })
        const lastUpdate = ops('bank_connections', 'update').at(-1)!.args[0]
        expect(lastUpdate).toEqual({ status: 'active', last_error: null })
    })

    it('stores nothing if the bank rejects the token', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ listAccounts: jest.fn(async () => { throw new ProviderError('needs_relink', 'disconnected') }) })
        await expect(linkBank(deps(provider), { userId: 'user-1', publicToken: 'public-bad', institutionName: 'Chase', syncFrom: '2026-09-01' }))
            .rejects.toThrow(/disconnected/)
        expect(ops('bank_connections', 'upsert')).toHaveLength(0)
    })
})

describe('syncConnection', () => {
    it('adds new transactions; a card payment from checking stays spending when no matching payment is on a linked card', async () => {
        await databaseWithConnection()
        const result = await syncConnection(deps(), 'conn-1')
        const rows = ops('transactions', 'upsert')[0]
        expect(rows.args[0].map((r: any) => [r.external_id, r.type])).toEqual([['t1', 'expense'], ['t2', 'expense'], ['t3', 'expense']])
        expect(rows.args[1]).toEqual({ onConflict: 'user_id,provider,external_id', ignoreDuplicates: true })
        expect(result).toMatchObject({ added: 3 })
        expect(ops('bank_connections', 'update').at(-1)!.args[0]).toMatchObject({ status: 'active', last_error: null, last_synced_at: expect.any(String) })
    })

    it('holds back likely duplicates for you to review instead of adding them', async () => {
        await databaseWithConnection()
        // You typed in $12.50 "Snacks" on Oct 1; the bank says "Corner Store" on Oct 2
        fake.table('transactions', call => {
            const upsert = call.ops.find(o => o.method === 'upsert')
            if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
            if (call.ops.some(o => o.method === 'is' && o.args[0] === 'external_id')) {
                return { data: [{ id: 'mine-1', date: '2026-10-01', amount: 12.5, name: 'Snacks', note: '', type: 'expense' }], error: null }
            }
            return { data: [], error: null }
        })
        fake.table('bank_possible_duplicates', call => {
            const upsert = call.ops.find(o => o.method === 'upsert')
            return { data: upsert ? upsert.args[0].map((_: any, i: number) => ({ id: `rev-${i}` })) : [], error: null }
        })
        const result = await syncConnection(deps(), 'conn-1')
        expect(ops('transactions', 'upsert')[0].args[0].map((r: any) => r.external_id)).toEqual(['t2', 't3'])
        const held = ops('bank_possible_duplicates', 'upsert')[0]
        expect(held.args[0]).toEqual([{
            user_id: 'user-1', provider: 'plaid', external_id: 't1', bank_account_id: 'db-acc-1', date: '2026-10-02',
            amount: 12.5, type: 'expense', name: 'Corner Store', category_label: '', existing_transaction_id: 'mine-1',
        }])
        expect(held.args[1]).toEqual({ onConflict: 'user_id,provider,external_id', ignoreDuplicates: true })
        expect(result).toMatchObject({ added: 2, toReview: 1 })
    })

    it('looks for your matching transactions a few days either side of the sync window', async () => {
        await databaseWithConnection()
        await syncConnection(deps(), 'conn-1')
        const mine = fake.calls('transactions').find(c => c.ops.some(o => o.method === 'is' && o.args[0] === 'external_id'))!
        // a week either side: the same purchase at the same place can post days later
        expect(mine.ops.find(o => o.method === 'gte')!.args).toEqual(['date', '2026-08-25'])
    })

    it('never re-adds bank transactions already imported or waiting for review', async () => {
        await databaseWithConnection()
        fake.table('transactions', call => {
            const upsert = call.ops.find(o => o.method === 'upsert')
            if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
            if (call.ops.some(o => o.method === 'not' && o.args[0] === 'external_id')) return { data: [{ external_id: 't1', provider: 'plaid' }, { external_id: 't2', provider: 'plaid' }], error: null }
            return { data: [], error: null }
        })
        fake.table('bank_possible_duplicates', { data: [{ external_id: 't3' }] })
        const result = await syncConnection(deps(), 'conn-1')
        expect(ops('transactions', 'upsert')).toHaveLength(0)
        expect(result).toMatchObject({ added: 0, toReview: 0 })
    })

    describe('transfers between your own accounts', () => {
        /** Savings -> checking at the same bank, plus whatever's already saved. */
        function bankWithTransfer(saved: any[] = [], transfersChecked = true) {
            return fakeProvider({
                listAccounts: jest.fn(async () => []),
                listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
                    ? [{ externalId: 'in1', providerAccountId: 'acc_checking', date: '2026-10-05', amount: 500, description: 'From Savings - 5213', pending: false }]
                    : [{ externalId: 'out1', providerAccountId: 'acc_card', date: '2026-10-05', amount: -42, description: 'Lunch', pending: false }]),
            })
        }
        async function database(saved: any[], transfersChecked: boolean, lastSynced: string | null = null) {
            await databaseWithConnection()
            fake.table('bank_connections', call => {
                if (call.ops.some(o => ['update', 'delete', 'upsert'].includes(o.method))) return { data: { id: 'conn-1' }, error: null }
                return { data: [{ id: 'conn-1', user_id: 'user-1', provider: 'plaid', encrypted_token: (globalThis as any).__tok, status: 'active',
                    sync_from: '2026-09-01', last_synced_at: lastSynced, transfers_checked: transfersChecked }], error: null }
            })
            fake.table('transactions', call => {
                const upsert = call.ops.find(o => o.method === 'upsert')
                if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
                if (call.ops.some(o => o.method === 'update')) return { data: null, error: null }
                if (call.ops.some(o => o.method === 'not' && o.args[0] === 'provider')) return { data: saved, error: null }
                return { data: [], error: null }
            })
        }
        beforeEach(async () => { (globalThis as any).__tok = await encryptToken('token_good', KEY) })

        it('saves a new transfer as "transfer" when its other side is already saved from another account', async () => {
            // The savings side came in earlier (e.g. from another bank's sync)
            await database([{ id: 'saved-out', bank_account_id: 'other-savings', date: '2026-10-04', amount: 500, type: 'expense', name: 'To Checking - 0026' }], true)
            fake.table('bank_accounts', call => call.ops.some(o => o.method === 'update') ? { data: null, error: null } : { data: [
                { id: 'db-acc-1', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', type: 'depository' },
                { id: 'db-acc-2', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_card', type: 'credit' },
                { id: 'other-savings', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'x', type: 'depository' },
            ], error: null })
            const result = await syncConnection(deps(bankWithTransfer()), 'conn-1')
            const rows = ops('transactions', 'upsert')[0].args[0]
            expect(rows.map((r: any) => [r.external_id, r.type])).toEqual([['in1', 'transfer'], ['out1', 'expense']])
            const update = ops('transactions', 'update')[0]
            expect(update.args[0]).toEqual({ type: 'transfer', category_label: '' })
            expect(update.call.ops.find(o => o.method === 'in')!.args).toEqual(['id', ['saved-out']])
            expect(result).toMatchObject({ transfers: 2 })
        })

        it('the one-time check re-reads the bank from your start date, to pair card payments imported before', async () => {
            await database([], false, '2026-10-05T08:00:00Z')
            const provider = bankWithTransfer()
            await syncConnection(deps(provider), 'conn-1')
            expect((provider.listTransactions as jest.Mock).mock.calls[0][2]).toBe('2026-09-01')
            // ...and only the usual last week after that
            fake.reset()
            await database([], true, '2026-10-05T08:00:00Z')
            const later = bankWithTransfer()
            await syncConnection(deps(later), 'conn-1')
            expect((later.listTransactions as jest.Mock).mock.calls[0][2]).toBe('2026-09-28')
        })

        it('fixes transfers already imported, once', async () => {
            const saved = [
                { id: 'a', bank_account_id: 'db-acc-1', date: '2026-09-10', amount: 300, type: 'expense', name: 'To Savings - 5213' },
                { id: 'b', bank_account_id: 'other-savings', date: '2026-09-10', amount: 300, type: 'income', name: 'From Checking - 0026' },
                { id: 'c', bank_account_id: 'db-acc-2', date: '2026-09-20', amount: 99, type: 'reimbursement', name: 'CAPITAL ONE MOBILE PYMT' },
            ]
            await database(saved, false)
            fake.table('bank_accounts', call => call.ops.some(o => o.method === 'update') ? { data: null, error: null } : { data: [
                { id: 'db-acc-1', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', type: 'depository' },
                { id: 'db-acc-2', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_card', type: 'credit' },
                { id: 'other-savings', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'x', type: 'depository' },
            ], error: null })
            await syncConnection(deps(bankWithTransfer()), 'conn-1')
            const updated = ops('transactions', 'update').flatMap(u => u.call.ops.find(o => o.method === 'in')!.args[1])
            expect(updated.sort()).toEqual(['a', 'b', 'c'])
            expect(ops('bank_connections', 'update').some(u => u.args[0].transfers_checked === true)).toBe(true)
        })

        it('keeps money you marked as Savings or Investment counted; only the other side becomes a transfer', async () => {
            await database([{ id: 'saved-out', bank_account_id: 'other-savings', date: '2026-10-05', amount: 500, type: 'savings', name: 'To Savings' }], true)
            fake.table('bank_accounts', call => call.ops.some(o => o.method === 'update') ? { data: null, error: null } : { data: [
                { id: 'db-acc-1', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', type: 'depository' },
                { id: 'db-acc-2', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_card', type: 'credit' },
                { id: 'other-savings', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'x', type: 'depository' },
            ], error: null })
            await syncConnection(deps(bankWithTransfer()), 'conn-1')
            expect(ops('transactions', 'upsert')[0].args[0].find((r: any) => r.external_id === 'in1').type).toBe('transfer')
            expect(ops('transactions', 'update')).toHaveLength(0)
        })

        it('pairs a payment from checking with the payment arriving on a linked card', async () => {
            await database([], true)
            const provider = fakeProvider({
                listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
                    ? [{ externalId: 'chk', providerAccountId: 'acc_checking', date: '2026-10-05', amount: -353.35, description: 'CAPITAL ONE', pending: false }]
                    : [{ externalId: 'card', providerAccountId: 'acc_card', date: '2026-10-05', amount: 353.35, description: 'CAPITAL ONE MOBILE PYMT', pending: false }]),
            })
            await syncConnection(deps(provider), 'conn-1')
            expect(ops('transactions', 'upsert')[0].args[0].map((r: any) => [r.external_id, r.type])).toEqual([['chk', 'transfer'], ['card', 'transfer']])
        })

        const accountsWithSavings = (extra: any[] = []) => fake.table('bank_accounts', call => call.ops.some(o => o.method === 'update') ? { data: null, error: null } : { data: [
            { id: 'db-acc-1', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_checking', type: 'depository', subtype: 'checking' },
            { id: 'db-acc-2', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_card', type: 'credit', subtype: 'credit card' },
            { id: 'sofi-savings', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'x', type: 'depository', subtype: 'savings' },
            { id: 'car-vault', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'y', type: 'depository', subtype: 'savings' },
            ...extra,
        ], error: null })

        it('money taken out of savings into checking is a Withdrawal; the savings side is a transfer', async () => {
            await database([{ id: 'sv-out', bank_account_id: 'sofi-savings', date: '2026-10-05', amount: 500, type: 'expense', name: 'To Checking - 0026' }], true)
            accountsWithSavings()
            await syncConnection(deps(bankWithTransfer()), 'conn-1')
            expect(ops('transactions', 'upsert')[0].args[0].find((r: any) => r.external_id === 'in1').type).toBe('withdrawal')
            const update = ops('transactions', 'update')[0]
            expect(update.args[0]).toEqual({ type: 'transfer', category_label: '' })
            expect(update.call.ops.find(o => o.method === 'in')!.args).toEqual(['id', ['sv-out']])
        })

        it('money put from checking into savings counts as Savings; the savings side is a transfer', async () => {
            await database([{ id: 'sv-in', bank_account_id: 'sofi-savings', date: '2026-10-05', amount: 300, type: 'income', name: 'From Checking - 0026' }], true)
            accountsWithSavings()
            const provider = fakeProvider({
                listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
                    ? [{ externalId: 'dep', providerAccountId: 'acc_checking', date: '2026-10-05', amount: -300, description: 'To Savings - 5213', pending: false }]
                    : []),
            })
            await syncConnection(deps(provider), 'conn-1')
            expect(ops('transactions', 'upsert')[0].args[0].find((r: any) => r.external_id === 'dep').type).toBe('savings')
            expect(ops('transactions', 'update')[0].args[0]).toEqual({ type: 'transfer', category_label: '' })
        })

        it('SoFi vaults ("cash management" accounts) count as savings: checking -> vault is Savings, vault -> checking a Withdrawal', async () => {
            await database([
                { id: 'v-in', bank_account_id: 'pc-vault', date: '2026-10-05', amount: 100, type: 'income', name: 'From checking balance' },
                { id: 'v-out', bank_account_id: 'rent-vault', date: '2026-10-05', amount: 700, type: 'expense', name: 'To checking balance' },
            ], true)
            accountsWithSavings([
                { id: 'pc-vault', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'z', type: 'depository', subtype: 'cash management' },
                { id: 'rent-vault', connection_id: 'conn-2', user_id: 'user-1', provider_account_id: 'w', type: 'depository', subtype: 'cash management' },
            ])
            const provider = fakeProvider({
                listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking' ? [
                    { externalId: 'to-vault', providerAccountId: 'acc_checking', date: '2026-10-05', amount: -100, description: 'To PC Fund Vault', pending: false },
                    { externalId: 'from-vault', providerAccountId: 'acc_checking', date: '2026-10-05', amount: 700, description: 'From Rent Willington Vault', pending: false },
                ] : []),
            })
            await syncConnection(deps(provider), 'conn-1')
            const rows = ops('transactions', 'upsert')[0].args[0]
            expect(rows.map((r: any) => [r.external_id, r.type])).toEqual([['to-vault', 'savings'], ['from-vault', 'withdrawal']])
            const updated = ops('transactions', 'update').flatMap(u => u.call.ops.find(o => o.method === 'in')!.args[1])
            expect(updated.sort()).toEqual(['v-in', 'v-out'])
        })

        it('moves between savings accounts or vaults are transfers on both sides', async () => {
            await database([
                { id: 'a', bank_account_id: 'sofi-savings', date: '2026-08-01', amount: 100, type: 'expense', name: 'To Car Vault' },
                { id: 'b', bank_account_id: 'car-vault', date: '2026-08-01', amount: 100, type: 'income', name: 'From savings balance' },
            ], false)
            accountsWithSavings()
            await syncConnection(deps(bankWithTransfer()), 'conn-1')
            const updates = ops('transactions', 'update')
            expect(updates.map(u => u.args[0])).toEqual([{ type: 'transfer', category_label: '' }])
            expect(updates[0].call.ops.find(o => o.method === 'in')!.args[1].sort()).toEqual(['a', 'b'])
        })

        it('the one-time check also re-sorts transfers marked by the earlier version into Savings and Withdrawals', async () => {
            // Both sides were marked 'transfer' before savings were told apart; the bank says which way the money went
            await database([
                { id: 'chk-in', external_id: 'in1', bank_account_id: 'db-acc-1', date: '2026-10-05', amount: 500, type: 'transfer', name: 'From Savings - 5213' },
                { id: 'sv-out', external_id: 'svo', bank_account_id: 'sofi-savings-here', date: '2026-10-05', amount: 500, type: 'transfer', name: 'To Checking - 0026' },
            ], false)
            accountsWithSavings([{ id: 'sofi-savings-here', connection_id: 'conn-1', user_id: 'user-1', provider_account_id: 'acc_sav', type: 'depository', subtype: 'savings' }])
            const provider = fakeProvider({
                listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
                    ? [{ externalId: 'in1', providerAccountId: 'acc_checking', date: '2026-10-05', amount: 500, description: 'From Savings - 5213', pending: false }]
                    : accountId === 'acc_sav'
                        ? [{ externalId: 'svo', providerAccountId: 'acc_sav', date: '2026-10-05', amount: -500, description: 'To Checking - 0026', pending: false }]
                        : []),
            })
            // both are already saved, so neither is added again
            fake.table('transactions', call => {
                const upsert = call.ops.find(o => o.method === 'upsert')
                if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
                if (call.ops.some(o => o.method === 'update')) return { data: null, error: null }
                if (call.ops.some(o => o.method === 'not' && o.args[0] === 'provider')) return { data: [
                    { id: 'chk-in', external_id: 'in1', bank_account_id: 'db-acc-1', date: '2026-10-05', amount: 500, type: 'transfer', name: 'From Savings - 5213' },
                    { id: 'sv-out', external_id: 'svo', bank_account_id: 'sofi-savings-here', date: '2026-10-05', amount: 500, type: 'transfer', name: 'To Checking - 0026' },
                ], error: null }
                if (call.ops.some(o => o.method === 'not' && o.args[0] === 'external_id')) return { data: [{ external_id: 'in1', provider: 'plaid' }, { external_id: 'svo', provider: 'plaid' }], error: null }
                return { data: [], error: null }
            })
            await syncConnection(deps(provider), 'conn-1')
            const updates = ops('transactions', 'update')
            expect(updates.map(u => [u.args[0], u.call.ops.find(o => o.method === 'in')!.args[1]])).toEqual([[{ type: 'withdrawal' }, ['chk-in']]])
        })

        it('after that, leaves transactions you already have alone (so changing one back sticks)', async () => {
            const saved = [
                { id: 'a', bank_account_id: 'db-acc-1', date: '2026-09-10', amount: 300, type: 'expense', name: 'To Savings - 5213' },
                { id: 'b', bank_account_id: 'other-savings', date: '2026-09-10', amount: 300, type: 'income', name: 'From Checking - 0026' },
            ]
            await database(saved, true)
            await syncConnection(deps(bankWithTransfer()), 'conn-1')
            expect(ops('transactions', 'update')).toHaveLength(0)
        })
    })

    it('uses your names for places you renamed', async () => {
        await databaseWithConnection()
        fake.table('merchant_renames', { data: [{ merchant_key: 'corner store', display_name: 'Corner Store (snacks)' }] })
        await syncConnection(deps(), 'conn-1')
        const rows = ops('transactions', 'upsert')[0].args[0]
        expect(rows.find((r: any) => r.external_id === 't1')).toMatchObject({ name: 'Corner Store (snacks)', original_name: 'Corner Store' })
        expect(rows.find((r: any) => r.external_id === 't3')).toMatchObject({ name: 'Amazon', original_name: null })
    })

    it('still syncs if renaming isn\'t set up yet', async () => {
        await databaseWithConnection()
        fake.table('merchant_renames', { data: null, error: { message: 'relation "merchant_renames" does not exist' } })
        const result = await syncConnection(deps(), 'conn-1')
        expect(result.status).toBe('active')
        expect('original_name' in ops('transactions', 'upsert')[0].args[0][0]).toBe(false)
    })

    it('re-checks the last week on each sync to catch late-posting transactions', async () => {
        await databaseWithConnection('active', '2026-10-05T08:00:00Z')
        const provider = fakeProvider()
        await syncConnection(deps(provider), 'conn-1')
        expect(provider.calls.find(c => c[0] === 'listTransactions')![3]).toBe('2026-09-28')
    })

    it('never fetches before the chosen start date', async () => {
        await databaseWithConnection('active', null)
        const provider = fakeProvider()
        await syncConnection(deps(provider), 'conn-1')
        expect(provider.calls.find(c => c[0] === 'listTransactions')![3]).toBe('2026-09-01')
    })

    it('marks the connection as needing relinking when the bank revoked access', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ listTransactions: jest.fn(async () => { throw new ProviderError('needs_relink', 'The enrollment was disconnected') }) })
        const result = await syncConnection(deps(provider), 'conn-1')
        expect(result).toMatchObject({ added: 0, status: 'needs_relink' })
        expect(ops('bank_connections', 'update').at(-1)!.args[0]).toMatchObject({ status: 'needs_relink', last_error: 'The enrollment was disconnected' })
    })

    it('records temporary problems without giving up on the connection', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ listTransactions: jest.fn(async () => { throw new ProviderError('temporary', 'Bank is down') }) })
        expect(await syncConnection(deps(provider), 'conn-1')).toMatchObject({ status: 'error' })
    })

    it('never puts the bank token in an error message', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ listTransactions: jest.fn(async () => { throw new Error('failed with token_good in it') }) })
        await syncConnection(deps(provider), 'conn-1')
        expect(JSON.stringify(ops('bank_connections', 'update'))).not.toContain('token_good')
    })
})

describe('weekend purchase dates, fixed once for transactions imported before', () => {
    // Card charges from the weekend: the bank now gives the purchase date, and the day it posted
    const weekendBank = () => fakeProvider({
        name: 'plaid',
        listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_card'
            ? [
                { externalId: 'sat', providerAccountId: 'acc_card', date: '2026-09-12', postedDate: '2026-09-14', amount: -20, description: 'Diner', pending: false },
                { externalId: 'sun', providerAccountId: 'acc_card', date: '2026-09-13', postedDate: '2026-09-14', amount: -8, description: 'Coffee', pending: false },
                { externalId: 'edited', providerAccountId: 'acc_card', date: '2026-09-19', postedDate: '2026-09-21', amount: -5, description: 'Snack', pending: false },
                { externalId: 'tue', providerAccountId: 'acc_card', date: '2026-09-15', amount: -3, description: 'Gum', pending: false },
            ]
            : []),
    } as any)
    const savedRows = [
        { id: 'r-sat', external_id: 'sat', date: '2026-09-14' },
        { id: 'r-sun', external_id: 'sun', date: '2026-09-14' },
        { id: 'r-edited', external_id: 'edited', date: '2026-09-20' },   // you changed this one yourself
        { id: 'r-tue', external_id: 'tue', date: '2026-09-15' },
    ]
    async function database(datesChecked: boolean) {
        const token = await encryptToken('token_good', KEY)
        await databaseWithConnection()
        fake.table('bank_connections', call => {
            if (call.ops.some(o => ['update', 'delete', 'upsert'].includes(o.method))) return { data: { id: 'conn-1' }, error: null }
            return { data: [{ id: 'conn-1', user_id: 'user-1', provider: 'plaid', encrypted_token: token, status: 'active',
                sync_from: '2026-09-01', last_synced_at: '2026-10-05T08:00:00Z', transfers_checked: true, dates_checked: datesChecked }], error: null }
        })
        fake.table('transactions', call => {
            const upsert = call.ops.find(o => o.method === 'upsert')
            if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
            if (call.ops.some(o => o.method === 'update')) return { data: null, error: null }
            if (call.ops.some(o => o.method === 'select' && String(o.args[0]).includes('external_id, date'))) return { data: savedRows, error: null }
            return { data: [], error: null }
        })
    }
    const dateUpdates = () => ops('transactions', 'update')
        .filter(u => 'date' in u.args[0])
        .map(u => [u.args[0].date, u.call.ops.find(o => o.method === 'in')!.args[1].slice().sort()])

    it('moves weekend charges saved on the day they posted to the day you bought them', async () => {
        await database(false)
        const provider = weekendBank()
        await syncConnection(deps(provider), 'conn-1')
        // Re-reads the whole history, once
        expect((provider.listTransactions as jest.Mock).mock.calls[0][2]).toBe('2026-09-01')
        expect(dateUpdates().sort()).toEqual([['2026-09-12', ['r-sat']], ['2026-09-13', ['r-sun']]])
        // Only your own rows
        const u = ops('transactions', 'update').find(x => 'date' in x.args[0])!
        expect(u.call.ops.find(o => o.method === 'eq' && o.args[0] === 'user_id')!.args[1]).toBe('user-1')
        expect(ops('bank_connections', 'update').some(x => x.args[0].dates_checked === true)).toBe(true)
    })

    it('leaves a date you changed yourself alone', async () => {
        await database(false)
        await syncConnection(deps(weekendBank()), 'conn-1')
        expect(dateUpdates().flatMap(([, ids]) => ids)).not.toContain('r-edited')
    })

    it('does nothing more after the first time', async () => {
        await database(true)
        const provider = weekendBank()
        await syncConnection(deps(provider), 'conn-1')
        expect((provider.listTransactions as jest.Mock).mock.calls[0][2]).toBe('2026-09-28')
        expect(dateUpdates()).toEqual([])
    })
})

describe('the bank charge for a subscription the app already added', () => {
    it('updates the app\'s entry to the real charge (amount, date, bank link) instead of adding a second one', async () => {
        await databaseWithConnection()
        fake.table('transactions', call => {
            const upsert = call.ops.find(o => o.method === 'upsert')
            if (upsert) return { data: upsert.args[0].map((_: any, i: number) => ({ id: `new-${i}` })), error: null }
            if (call.ops.some(o => o.method === 'update')) return { data: null, error: null }
            if (call.ops.some(o => o.method === 'is' && o.args[0] === 'external_id'))
                return { data: [{ id: 'sub-entry', date: '2026-10-01', amount: 15.49, name: 'Netflix', type: 'expense', subscription_id: 's1' }], error: null }
            return { data: [], error: null }
        })
        const provider = fakeProvider({
            listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
                ? [{ externalId: 'nf', providerAccountId: 'acc_checking', date: '2026-10-02', amount: -17.99, description: 'NETFLIX.COM', pending: false }]
                : []),
        })
        const result = await syncConnection(deps(provider), 'conn-1')
        const saved = ops('transactions', 'upsert').flatMap(u => u.args[0])
        expect(saved.map((r: any) => r.external_id)).not.toContain('nf')
        const update = ops('transactions', 'update').find(u => u.args[0].external_id === 'nf')!
        expect(update.args[0]).toMatchObject({ amount: 17.99, date: '2026-10-02', provider: 'plaid', external_id: 'nf', bank_account_id: 'db-acc-1', original_name: 'NETFLIX.COM' })
        expect(update.call.ops.find(o => o.method === 'eq' && o.args[0] === 'id')!.args[1]).toBe('sub-entry')
        expect(update.call.ops.find(o => o.method === 'eq' && o.args[0] === 'user_id')!.args[1]).toBe('user-1')
        expect(result.skipped).toMatchObject({ subscriptionCharge: 1 })
    })
})

describe('pending charges', () => {
    const withPending = () => fakeProvider({
        listTransactions: jest.fn(async (_t: string, accountId: string) => accountId === 'acc_checking'
            ? [
                { externalId: 'posted', providerAccountId: 'acc_checking', date: '2026-10-02', amount: -9, description: 'Bakery', pending: false },
                { externalId: 'p1', providerAccountId: 'acc_checking', date: '2026-10-05', amount: -12.5, description: 'Lunch', pending: true },
                { externalId: 'p2', providerAccountId: 'acc_checking', date: '2026-10-05', amount: 40, description: 'Refund', pending: true },
            ]
            : []),
    })

    it('replaces the saved list with the bank\'s current pending charges on every sync', async () => {
        await databaseWithConnection()
        fake.table('bank_pending_transactions', { data: null, error: null })
        await syncConnection(deps(withPending()), 'conn-1')
        const calls = fake.calls('bank_pending_transactions')
        const del = calls.find(c => c.ops.some(o => o.method === 'delete'))!
        expect(del.ops.find(o => o.method === 'eq')!.args).toEqual(['connection_id', 'conn-1'])
        const insert = calls.find(c => c.ops.some(o => o.method === 'insert'))!.ops.find(o => o.method === 'insert')!.args[0]
        expect(insert).toEqual([
            { user_id: 'user-1', connection_id: 'conn-1', bank_account_id: 'db-acc-1', external_id: 'p1', date: '2026-10-05', amount: 12.5, money_in: false, name: 'Lunch' },
            { user_id: 'user-1', connection_id: 'conn-1', bank_account_id: 'db-acc-1', external_id: 'p2', date: '2026-10-05', amount: 40, money_in: true, name: 'Refund' },
        ])
        // Deleted before the new list goes in
        expect(calls.indexOf(del)).toBeLessThan(calls.findIndex(c => c.ops.some(o => o.method === 'insert')))
    })

    it('keeps syncing if pending charges can\'t be saved yet (setup not run)', async () => {
        await databaseWithConnection()
        fake.table('bank_pending_transactions', { data: null, error: { message: 'relation "bank_pending_transactions" does not exist' } })
        const result = await syncConnection(deps(withPending()), 'conn-1')
        expect(result.status).toBe('active')
        expect(ops('transactions', 'upsert')[0].args[0].map((r: any) => r.external_id)).toEqual(['posted'])
    })
})

describe('balances', () => {
    it('saves each account\'s balance on every sync', async () => {
        await databaseWithConnection()
        await syncConnection(deps(), 'conn-1')
        const updates = ops('bank_accounts', 'update')
        expect(updates.map(u => [u.args[0].balance_current, u.args[0].balance_available])).toEqual([[1500.25, 1400], [812.4, 4187.6]])
        expect(updates[1].args[0].balance_updated_at).toEqual(expect.any(String))
        expect(updates[1].call.ops).toContainEqual({ method: 'eq', args: ['id', 'db-acc-2'] })
    })

    it('keeps syncing transactions if a balance can\'t be fetched', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ getBalance: jest.fn(async () => { throw new ProviderError('other', 'Balance product not enabled') }) })
        const result = await syncConnection(deps(provider), 'conn-1')
        expect(result).toMatchObject({ added: 3, status: 'active' })
        expect(ops('bank_accounts', 'update')).toHaveLength(0)
    })

    it('works with providers that have no balances', async () => {
        await databaseWithConnection()
        const provider = fakeProvider()
        delete (provider as any).getBalance
        expect(await syncConnection(deps(provider), 'conn-1')).toMatchObject({ status: 'active' })
    })
})

describe('startLink', () => {
    it('asks the provider for a sign-in session for this user', async () => {
        const provider = fakeProvider({ createLinkSession: jest.fn(async (id: string) => ({ linkToken: `link-${id}` })) } as any)
        expect(await startLink(deps(provider), 'user-1')).toEqual({ linkToken: 'link-user-1' })
    })

    it('returns nothing for a provider whose sign-in needs no session', async () => {
        expect(await startLink(deps(), 'user-1')).toEqual({})
    })
})

describe('syncUser', () => {
    it('syncs every connection of the user and totals the results', async () => {
        await databaseWithConnection()
        expect(await syncUser(deps(), 'user-1')).toMatchObject({ added: 3, toReview: 0, connections: 1 })
    })
})

describe('unlinkBank', () => {
    it('removes access at the provider, then deletes the connection (keeping transactions)', async () => {
        await databaseWithConnection()
        const provider = fakeProvider()
        await unlinkBank(deps(provider), { userId: 'user-1', connectionId: 'conn-1' })
        expect(provider.disconnect).toHaveBeenCalledWith('token_good')
        const del = ops('bank_connections', 'delete')[0]
        expect(del.call.ops).toContainEqual({ method: 'eq', args: ['id', 'conn-1'] })
        expect(del.call.ops).toContainEqual({ method: 'eq', args: ['user_id', 'user-1'] })
        expect(ops('transactions', 'delete')).toHaveLength(0)
    })

    it('only unlinks the signed-in user\'s own connections', async () => {
        await databaseWithConnection()
        await expect(unlinkBank(deps(), { userId: 'someone-else', connectionId: 'conn-1' })).rejects.toThrow(/not found/i)
    })

    it('still removes the connection if the provider already forgot it', async () => {
        await databaseWithConnection()
        const provider = fakeProvider({ disconnect: jest.fn(async () => { throw new ProviderError('needs_relink', 'gone') }) })
        await unlinkBank(deps(provider), { userId: 'user-1', connectionId: 'conn-1' })
        expect(ops('bank_connections', 'delete')).toHaveLength(1)
    })
})

describe('more than one bank provider', () => {
    it('links with the provider asked for, and syncs each bank through the provider it was linked with', async () => {
        await databaseWithConnection()
        const plaid = fakeProvider({ name: 'plaid' })
        const simplefin = fakeProvider({ name: 'simplefin', exchangeLinkResult: jest.fn(async () => ({ accessToken: 'token_good', enrollmentId: 'sf_1' })) } as any)
        const both = { ...deps(plaid), providers: { plaid, simplefin } }
        await linkBank(both, { userId: 'user-1', provider: 'simplefin', publicToken: 'setup-token', institutionName: null, syncFrom: '2026-09-01' })
        expect(simplefin.exchangeLinkResult).toHaveBeenCalledWith({ publicToken: 'setup-token' })
        expect(ops('bank_connections', 'upsert')[0].args[0]).toMatchObject({ provider: 'simplefin', provider_enrollment_id: 'sf_1' })
        expect(plaid.listAccounts).not.toHaveBeenCalled()
        // The fake connection in the database was linked with Plaid, so it syncs through Plaid
        expect(simplefin.listTransactions).not.toHaveBeenCalled()
        expect(plaid.listTransactions).toHaveBeenCalled()
    })
})
