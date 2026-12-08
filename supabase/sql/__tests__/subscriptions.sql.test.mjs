// Runs the real SQL files in supabase/sql/subscriptions against an in-memory Postgres
// that mimics Supabase's auth schema, roles and row-level security.
// Uses Node's built-in test runner (run with `npm run test:db`, or `npm test` for everything).
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb as makeDb, sql as readSql, ALICE, BOB } from './helpers.mjs'

const sql = (file) => readSql(`subscriptions/${file}`)

let db, as, rows, one

/** A fresh database for each test, as the shared helper builds it. */
async function freshDb() {
    const h = await makeDb()
    ;({ as, rows, one } = h)
    return h.db
}

const generate = async (today) => (await one(`select generate_subscription_transactions($1::date) as n`, [today])).n
const charges = async (name) =>
    (await rows(`select date::text d from transactions where name = $1 and subscription_id is not null order by date`, [name])).map(r => r.d)

async function addSubscription(fields) {
    const cols = Object.keys(fields)
    const vals = cols.map((_, i) => `$${i + 1}`)
    return one(`insert into subscriptions (${cols.join(',')}) values (${vals.join(',')}) returning id`, Object.values(fields))
}

describe('01_setup.sql', () => {
    beforeEach(async () => {
        db = await freshDb()
        await db.exec(sql('01_setup.sql'))
    })

    it('lets signed-in users use the table even when Supabase does not grant access automatically', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-09-15' })
        assert.deepEqual((await rows(`select name from subscriptions`)).map(r => r.name), ['Netflix'])
    })

    it('can be run more than once', async () => {
        await db.exec(sql('01_setup.sql'))
    })

    it('fills in every missed charge once, on its real date', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-06-15' })
        assert.equal(await generate('2026-10-05'), 4) // Oct 15 isn't due yet
        assert.deepEqual(await charges('Netflix'), ['2026-06-15', '2026-07-15', '2026-08-15', '2026-09-15'])
    })

    it('does nothing when run again', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-06-15' })
        await generate('2026-10-05')
        assert.equal(await generate('2026-10-05'), 0)
    })

    it('keeps month-end charges on the last day without drifting', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Gym', amount: 30, frequency: 'monthly', start_date: '2026-01-31' })
        await generate('2026-05-01')
        assert.deepEqual(await charges('Gym'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    })

    it('stops at the end date and skips paused subscriptions', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Trial', amount: 5, frequency: 'weekly', start_date: '2026-09-01', end_date: '2026-09-15' })
        await addSubscription({ name: 'Paused', amount: 5, frequency: 'weekly', start_date: '2026-09-01', status: 'paused' })
        await generate('2026-10-05')
        assert.deepEqual(await charges('Trial'), ['2026-09-01', '2026-09-08', '2026-09-15'])
        assert.deepEqual(await charges('Paused'), [])
    })

    it('does not bring back a charge you deleted', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-08-15' })
        await generate('2026-10-05')
        await db.exec(`delete from transactions where name = 'Netflix' and date = '2026-09-15'`)
        assert.equal(await generate('2026-10-05'), 0)
        assert.deepEqual(await charges('Netflix'), ['2026-08-15'])
    })

    it('ignores a date in the future', async () => {
        await as(ALICE)
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-01-01' })
        const today = (await one(`select current_date::text d`)).d
        await generate('2099-01-01')
        const latest = (await charges('Netflix')).pop()
        assert.equal(latest <= today, true)
    })

    it('refuses a second charge for the same subscription and date', async () => {
        await as(ALICE)
        const { id } = await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-09-15' })
        await generate('2026-10-05')
        await assert.rejects(db.query(
            `insert into transactions (user_id, type, amount, name, date, subscription_id) values ($1, 'expense', 15.99, 'Netflix', '2026-09-15', $2)`,
            [ALICE, id],
        ), /duplicate key/)
    })

    it('keeps past charges when a subscription is deleted', async () => {
        await as(ALICE)
        const { id } = await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-09-15' })
        await generate('2026-10-05')
        await db.query(`delete from subscriptions where id = $1`, [id])
        assert.deepEqual(await one(`select count(*)::int c from transactions where name = 'Netflix'`), { c: 1 })
    })

    describe('security', () => {
        it('users only see and generate their own subscriptions', async () => {
            await as(ALICE)
            await addSubscription({ name: 'Alice sub', amount: 1, frequency: 'weekly', start_date: '2026-10-01' })
            await as(BOB)
            await addSubscription({ name: 'Bob sub', amount: 1, frequency: 'weekly', start_date: '2026-10-01' })
            assert.deepEqual((await rows(`select name from subscriptions`)).map(r => r.name), ['Bob sub'])
            assert.equal(await generate('2026-10-05'), 1)
            await as(ALICE)
            assert.deepEqual(await charges('Bob sub'), [])
        })

        it('users cannot create subscriptions for someone else', async () => {
            await as(ALICE)
            await assert.rejects(addSubscription({ user_id: BOB, name: 'X', amount: 1, frequency: 'weekly', start_date: '2026-10-01' }), /row-level security/)
        })

        it('the public anon key cannot run the generator', async () => {
            await as('anon')
            await assert.rejects(generate('2026-10-05'), /permission denied/)
        })

        it('the scheduled job generates for everyone', async () => {
            await as(ALICE)
            await addSubscription({ name: 'A', amount: 1, frequency: 'weekly', start_date: '2026-10-01' })
            await as(BOB)
            await addSubscription({ name: 'B', amount: 1, frequency: 'weekly', start_date: '2026-10-01' })
            await as('job')
            assert.equal(await generate('2026-10-05'), 2)
        })
    })

    it('rejects invalid subscriptions', async () => {
        await as(ALICE)
        await assert.rejects(addSubscription({ name: ' ', amount: 1, frequency: 'weekly', start_date: '2026-10-01' }), /check/)
        await assert.rejects(addSubscription({ name: 'X', amount: 0, frequency: 'weekly', start_date: '2026-10-01' }), /check/)
        await assert.rejects(addSubscription({ name: 'X', amount: 1, frequency: 'daily', start_date: '2026-10-01' }), /check/)
        await assert.rejects(addSubscription({ name: 'X', amount: 1, frequency: 'weekly', start_date: '2026-10-01', end_date: '2026-09-01' }), /check/)
    })
})

describe('places you said are not subscriptions', () => {
    beforeEach(async () => {
        db = await freshDb()
        await db.exec(sql('01_setup.sql'))
    })

    it('are remembered for you, once each', async () => {
        await as(ALICE)
        await db.query(`insert into dismissed_subscription_suggestions (merchant_key) values ('spotify') on conflict do nothing`)
        await db.query(`insert into dismissed_subscription_suggestions (merchant_key) values ('spotify') on conflict do nothing`)
        assert.deepEqual((await rows(`select merchant_key from dismissed_subscription_suggestions`)).map(r => r.merchant_key), ['spotify'])
    })

    it('are private, and can be undone', async () => {
        await as(ALICE)
        await db.query(`insert into dismissed_subscription_suggestions (merchant_key) values ('spotify')`)
        await as(BOB)
        assert.deepEqual(await rows(`select merchant_key from dismissed_subscription_suggestions`), [])
        await db.query(`delete from dismissed_subscription_suggestions`)
        await as(ALICE)
        assert.equal((await rows(`select merchant_key from dismissed_subscription_suggestions`)).length, 1)
        await db.query(`delete from dismissed_subscription_suggestions where merchant_key = 'spotify'`)
        assert.deepEqual(await rows(`select merchant_key from dismissed_subscription_suggestions`), [])
    })

    it('setup can be run more than once', async () => {
        await db.exec(sql('01_setup.sql'))
    })
})

describe('preview and conversion of old recurring transactions', () => {
    beforeEach(async () => {
        db = await freshDb()
        // What the old copying bug left behind: multiplied copies on the same date
        await db.exec(`
            insert into transactions (user_id, type, amount, name, category_label, date, recurring, recurring_end, created_at) values
              ('${ALICE}', 'expense', 15.99, 'Netflix', 'Entertainment', '2026-06-15', 'monthly', null, now() - interval '30 days'),
              ('${ALICE}', 'expense', 15.99, 'Netflix', 'Entertainment', '2026-06-15', 'monthly', null, now() - interval '20 days'),
              ('${ALICE}', 'expense', 15.99, 'Netflix', 'Entertainment', '2026-06-15', 'monthly', null, now() - interval '10 days'),
              ('${ALICE}', 'income', 2000, 'Paycheck', 'Salary', '2026-09-12', 'biweekly', null, now()),
              ('${ALICE}', 'income', 2000, 'Paycheck', 'Salary', '2026-09-26', 'biweekly', null, now()),
              ('${ALICE}', 'expense', 50, 'Old gym', null, '2026-03-01', 'monthly', '2026-02-01', now()),
              ('${ALICE}', 'expense', 42.10, 'Groceries', 'Food', '2026-09-20', 'none', null, now()),
              ('${BOB}', 'expense', 9.99, 'Spotify', null, '2026-08-03', 'monthly', null, now()),
              ('${BOB}', 'expense', 9.99, 'Spotify', null, '2026-08-03', 'monthly', null, now());
        `)
        await db.exec(sql('01_setup.sql'))
    })

    it('step 2 previews one subscription per charge', async () => {
        const preview = await rows(sql('02_preview_subscriptions.sql'))
        assert.deepEqual(preview.map(r => [r.subscription_name, r.rows_now, r.copies_to_delete]), [
            ['Netflix', 3, 2], ['Old gym', 1, 0], ['Paycheck', 2, 0], ['Spotify', 2, 1],
        ])
    })

    it('step 3 lists exactly the extra copies, keeping the oldest', async () => {
        const toDelete = await rows(sql('03_preview_deletions.sql'))
        assert.deepEqual(toDelete.map(r => r.name).sort(), ['Netflix', 'Netflix', 'Spotify'])
        const oldestNetflix = await one(`select id from transactions where name = 'Netflix' order by created_at limit 1`)
        assert.ok(!toDelete.map(r => r.id).includes(oldestNetflix.id))
    })

    it('step 4 converts, and running it again changes nothing', async () => {
        assert.deepEqual(await one(sql('04_convert_old_recurring.sql')), {
            duplicate_copies_deleted: 3, subscriptions_created: 4, transactions_linked: 5,
        })
        assert.deepEqual(await one(sql('04_convert_old_recurring.sql')), {
            duplicate_copies_deleted: 0, subscriptions_created: 0, transactions_linked: 0,
        })
        const subs = await rows(`select name, frequency, start_date::text s, generated_through::text g, status from subscriptions order by name`)
        assert.deepEqual(subs, [
            { name: 'Netflix', frequency: 'monthly', s: '2026-06-15', g: '2026-06-15', status: 'active' },
            { name: 'Old gym', frequency: 'monthly', s: '2026-03-01', g: '2026-03-01', status: 'cancelled' },
            { name: 'Paycheck', frequency: 'biweekly', s: '2026-09-12', g: '2026-09-26', status: 'active' },
            { name: 'Spotify', frequency: 'monthly', s: '2026-08-03', g: '2026-08-03', status: 'active' },
        ])
        assert.deepEqual(await one(`select count(*)::int c from transactions where recurring <> 'none'`), { c: 0 })
        assert.deepEqual(await one(`select subscription_id from transactions where name = 'Groceries'`), { subscription_id: null })
    })

    it('step 4 finishes the job if an earlier attempt only deleted the copies', async () => {
        await db.exec(`delete from transactions t using (${sql('03_preview_deletions.sql').replace(/;\s*$/, '')}) d where t.id = d.id`)
        assert.deepEqual(await one(sql('04_convert_old_recurring.sql')), {
            duplicate_copies_deleted: 0, subscriptions_created: 4, transactions_linked: 5,
        })
    })

    it('after converting, catch-up continues from the last charge without duplicates', async () => {
        await db.query(sql('04_convert_old_recurring.sql'))
        await as('job')
        await generate('2026-10-05')
        assert.deepEqual(await charges('Netflix'), ['2026-06-15', '2026-07-15', '2026-08-15', '2026-09-15'])
        assert.deepEqual(await charges('Old gym'), ['2026-03-01'])
        assert.deepEqual(await one(`select count(*)::int c from (select 1 from transactions where subscription_id is not null group by subscription_id, date having count(*) > 1) x`), { c: 0 })
    })
})

describe('when a subscription was paused', () => {
    beforeEach(async () => {
        db = await freshDb()
        await db.exec(sql('01_setup.sql'))
        await as(ALICE)
    })
    const pausedAt = async () => (await one(`select paused_at::text p, paused_charges_seen_until::text s from subscriptions`))

    it('is remembered when you pause it, and forgotten when you resume', async () => {
        await addSubscription({ name: 'Netflix', amount: 15.99, frequency: 'monthly', start_date: '2026-01-15' })
        await db.query(`update subscriptions set status = 'paused'`)
        assert.equal((await pausedAt()).p, (await one(`select current_date::text d`)).d)
        await db.query(`update subscriptions set paused_charges_seen_until = '2026-12-03'`)
        await db.query(`update subscriptions set name = 'Netflix Premium'`)   // other changes keep the date
        assert.equal((await pausedAt()).p, (await one(`select current_date::text d`)).d)
        await db.query(`update subscriptions set status = 'active'`)
        assert.deepEqual(await pausedAt(), { p: null, s: null })
    })

    it('one added already paused counts from then', async () => {
        await addSubscription({ name: 'Gym', amount: 40, frequency: 'monthly', start_date: '2026-01-05', status: 'paused' })
        assert.equal((await pausedAt()).p, (await one(`select current_date::text d`)).d)
    })

    it('subscriptions paused before this existed count from the last charge the app added', async () => {
        await addSubscription({ name: 'Gym', amount: 40, frequency: 'monthly', start_date: '2026-01-05', status: 'paused', generated_through: '2026-09-05' })
        await addSubscription({ name: 'Rent', amount: 900, frequency: 'monthly', start_date: '2026-01-01' })
        await as('job')
        await db.query(`update subscriptions set paused_at = null`)
        await db.exec(sql('01_setup.sql'))
        await as(ALICE)
        const got = await rows(`select name, paused_at::text p from subscriptions order by name`)
        assert.deepEqual(got, [{ name: 'Gym', p: '2026-09-05' }, { name: 'Rent', p: null }])
    })
})
