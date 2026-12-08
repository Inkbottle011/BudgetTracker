// Tests for supabase/sql/budget/01_setup.sql: the order of budget items.
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, sql, ALICE } from './helpers.mjs'

let h
beforeEach(async () => { h = await freshDb() })

const makeBudgetItems = () => h.db.exec(`
    create table public.budget_items (id uuid primary key default gen_random_uuid(), user_id uuid, name text, type text, created_at timestamptz default now());
`)

describe('budget item order', () => {
    it('adds a position to budget items, and can be set up more than once', async () => {
        await makeBudgetItems()
        await h.db.exec(sql('budget/01_setup.sql'))
        await h.db.exec(sql('budget/01_setup.sql'))
        const cols = await h.rows(`select column_name, is_nullable from information_schema.columns where table_name = 'budget_items' and column_name = 'position'`)
        assert.deepEqual(cols, [{ column_name: 'position', is_nullable: 'YES' }])
    })

    it('does nothing (and does not fail) where there is no budget table yet', async () => {
        await h.db.exec(sql('budget/01_setup.sql'))
        assert.equal((await h.one(`select to_regclass('public.budget_items') as t`)).t, null)
    })
})

describe('retiring a budget item', () => {
    let item
    const save = (month, year, amount = 100) => h.db.query(
        `insert into budget_amounts (user_id, budget_item_id, month, year, amount) values ($1, $2, $3, $4, $5)
         on conflict (budget_item_id, month, year) do update set amount = excluded.amount`, [ALICE, item, month, year, amount])
    const planned = () => h.rows(`select year, month from budget_amounts order by year, month`).then(r => r.map(x => `${x.year}-${x.month}`))

    beforeEach(async () => {
        await h.db.exec(`drop table if exists public.transactions`)
        await h.db.exec(sql('core/00_tables.sql'))
        await h.db.exec(sql('budget/01_setup.sql'))
        await h.as(ALICE)
        item = await h.insert('budget_items', { user_id: ALICE, name: 'Gym', type: 'expense' })
    })

    it('remembers the month it retires from', async () => {
        await h.db.query(`update budget_items set retired_from = '2026-03-01' where id = $1`, [item])
        assert.equal((await h.one(`select retired_from::text as r from budget_items`)).r, '2026-03-01')
    })

    it('always the first of a month', async () => {
        await assert.rejects(h.db.query(`update budget_items set retired_from = '2026-03-15' where id = $1`, [item]), /check/)
    })

    it('nothing can be planned from that month on, however it is saved; earlier months are untouched', async () => {
        await h.db.query(`update budget_items set retired_from = '2026-03-01' where id = $1`, [item])
        await save(1, 2026)
        await save(2, 2026)
        await save(3, 2026)
        await save(12, 2026)
        await save(1, 2027)
        assert.deepEqual(await planned(), ['2026-1', '2026-2'])
        await save(2, 2026, 250)
        assert.equal((await h.one(`select amount::float as a from budget_amounts where month = 2`)).a, 250)
    })

    it('retiring clears what was planned from that month on, in later years too, and keeps the months before', async () => {
        for (const [m, y] of [[1, 2026], [2, 2026], [3, 2026], [11, 2026], [4, 2027]]) await save(m, y)
        await h.db.query(`update budget_items set retired_from = '2026-03-01' where id = $1`, [item])
        assert.deepEqual(await planned(), ['2026-1', '2026-2'])
    })

    it('renaming or moving an item leaves its plan alone', async () => {
        await save(5, 2026)
        await h.db.query(`update budget_items set name = 'Fitness', position = 2 where id = $1`, [item])
        assert.deepEqual(await planned(), ['2026-5'])
    })

    it('bringing it back lets you plan it again', async () => {
        await h.db.query(`update budget_items set retired_from = '2026-03-01' where id = $1`, [item])
        await h.db.query(`update budget_items set retired_from = null where id = $1`, [item])
        await save(6, 2026)
        assert.deepEqual(await planned(), ['2026-6'])
    })

    it('setting up again keeps it', async () => {
        await h.db.query(`update budget_items set retired_from = '2026-03-01' where id = $1`, [item])
        await h.as('job')
        await h.db.exec(sql('budget/01_setup.sql'))
        await h.as(ALICE)
        assert.equal((await h.one(`select retired_from::text as r from budget_items`)).r, '2026-03-01')
    })
})
