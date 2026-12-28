// What the hub itself keeps about a Spoolman spool: whether it's private, who
// bought it, and each change of its price with what that did to earlier prints.
//
// A print that was already charged keeps its original entry. The difference goes
// to `spool_price_adjustments`, which the statement and the balances add to it.
const { splitExpense } = require('./expense-split');

// Found by name, like asset_proposals. `ended`: it became free to use, so the
// shares it had no longer count.
const migration = `
 BEGIN IMMEDIATE;
 CREATE TABLE spool_records(
   spool INTEGER PRIMARY KEY, private INTEGER NOT NULL DEFAULT 0 CHECK(private IN (0,1)), buyer TEXT,
   ended INTEGER NOT NULL DEFAULT 0 CHECK(ended IN (0,1)), actor TEXT NOT NULL, updated INTEGER NOT NULL
 );
 CREATE TABLE spool_price_changes(
   id INTEGER PRIMARY KEY, spool INTEGER NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL,
   old_cents INTEGER, new_cents INTEGER NOT NULL CHECK(new_cents>=0), net_mg INTEGER NOT NULL
 );
 CREATE INDEX spool_price_changes_spool ON spool_price_changes(spool,id);
 CREATE TABLE spool_price_adjustments(
   change INTEGER NOT NULL REFERENCES spool_price_changes(id), job TEXT NOT NULL, spool INTEGER NOT NULL,
   consumer TEXT NOT NULL, owner TEXT NOT NULL, cents INTEGER NOT NULL, PRIMARY KEY(change,job,owner)
 );
 CREATE INDEX spool_price_adjustments_job ON spool_price_adjustments(job,spool);
 CREATE VIEW spool_shares AS SELECT * FROM spool_reserves r
   WHERE NOT EXISTS(SELECT 1 FROM spool_records s WHERE s.spool=r.spool AND s.ended=1)
   -- Nor an owner from before it was free, left out when its shares started again.
   AND NOT (r.initial=0 AND r.remaining=0 AND r.paid=0
     AND NOT EXISTS(SELECT 1 FROM reserve_basis b WHERE b.spool=r.spool AND b.owner=r.owner));
 COMMIT;`;

const failed = (message, status = 409) => Object.assign(new Error(message), { status });
// Whole cents, half up, for amounts that are never negative.
const rounded = (n, d) => Number((2n * n + d) / (2n * d));

class SpoolRecords {
  constructor(db) { this.db = db; }

  get(spool) { return this.db.prepare('SELECT * FROM spool_records WHERE spool=?').get(Number(spool)) || null; }
  isPrivate(spool) { return !!this.get(spool)?.private; }

  // `values`: private, buyer or both. What isn't given stays as it is.
  set(spool, values, actor) {
    const { private: hidden, buyer } = { private: false, buyer: null, ...this.get(spool), ...values };
    this.db.prepare(`INSERT INTO spool_records(spool,private,buyer,actor,updated) VALUES (?,?,?,?,?)
      ON CONFLICT(spool) DO UPDATE SET private=excluded.private,buyer=excluded.buyer,actor=excluded.actor,updated=excluded.updated`)
      .run(spool, hidden ? 1 : 0, buyer, actor, Date.now());
  }

  // Whoever has a share: some of it left, or used what was theirs. Not who passed all of it on.
  ownsShare(user, spool) {
    return !!this.db.prepare(`SELECT 1 FROM spool_shares r LEFT JOIN reserve_basis b USING(spool,owner)
      WHERE r.spool=? AND r.owner=? AND COALESCE(b.weight,r.initial)>0`).get(Number(spool), user);
  }
  belongsTo(user, spool) { return this.get(spool)?.buyer === user || this.ownsShare(user, spool); }

  // Whether consumption was already recorded for it.
  used(spool) {
    return !!this.db.prepare(`SELECT 1 FROM spool_debits WHERE spool_id=?
      UNION ALL SELECT 1 FROM spool_usage WHERE spool=? LIMIT 1`).get(spool, spool);
  }

  changes(spool) { return this.db.prepare('SELECT * FROM spool_price_changes WHERE spool=? ORDER BY id').all(spool); }

  // The price that counts for a print made before it changed, or for a spool that became free.
  // Null while what was approved holds.
  current(spool, printedAt) {
    const last = this.changes(spool).at(-1);
    if (!last || (last.new_cents && !(printedAt <= last.created))) return null;
    return { price: (last.new_cents / 100).toFixed(2), netGrams: String(last.net_mg / 1000), source: 'spool', missing: null };
  }

  // What the charged prints of a spool cost now and would cost at another price.
  // `net` is its weight when full, in milligrams.
  plan(spool, old, next, net, buyer) {
    const reserves = this.db.prepare(`SELECT r.owner,r.paid,r.initial,r.remaining,b.mg,b.cents,b.weight FROM spool_shares r
      LEFT JOIN reserve_basis b USING(spool,owner) WHERE r.spool=? ORDER BY r.owner`).all(spool);
    const paid = reserves.reduce((sum, r) => sum + r.paid, 0);
    const { n: revisions } = this.db.prepare('SELECT COUNT(*) n FROM spool_contributions WHERE spool=?').get(spool);
    // The owners' contributions are what prints were charged by. Later ones add to the price.
    if (reserves.length && (revisions <= 1 || !old)) old = paid;
    const shared = reserves.reduce((sum, r) => sum + (r.weight ?? r.initial), 0);
    if (shared) net = shared;
    if (!(net > 0)) throw failed('The spool needs an initial weight before its price can change', 400);
    const change = { spool, old_cents: old ?? null, new_cents: next, net_mg: net, created: Infinity };
    const changes = [...this.changes(spool), change];

    const before = this.db.prepare('SELECT COALESCE(SUM(cents),0) n FROM spool_price_adjustments WHERE job=? AND spool=? AND owner=?');
    const rows = [];
    const add = (job, consumer, owner, original, target) => {
      const cents = target - original - before.get(job, spool, owner).n;
      if (cents) rows.push({ job, consumer, owner, cents });
    };
    const usage = this.db.prepare(`SELECT u.job,u.owner,u.mg,u.cents,u.created,a.consumer FROM spool_usage u JOIN spool_assignments a USING(job)
      WHERE u.spool=? AND NOT EXISTS(SELECT 1 FROM attempt_closings c WHERE c.job_id=u.job AND c.charged=0) ORDER BY u.job,u.owner`).all(spool);
    for (const u of usage) {
      // In proportion to each change since, so that going back to a price restores what it cost.
      let n = BigInt(u.cents), d = 1n;
      for (const c of changes) {
        if (c.created < u.created) continue;
        if (c.old_cents) [n, d] = [n * BigInt(c.new_cents), d * BigInt(c.old_cents)];
        else [n, d] = [BigInt(u.mg) * BigInt(c.new_cents), BigInt(c.net_mg)];
      }
      add(u.job, u.consumer, u.owner, u.cents, rounded(n, d));
    }
    // Without shares, the material was part of the amount confirmed when the print was closed.
    for (const c of this.db.prepare('SELECT * FROM attempt_closings WHERE charged=1 AND instr(cost,?)>0').all(`"spoolmanId":${spool}`)) {
      const { lines = [], rolls = [] } = JSON.parse(c.cost);
      const isShared = (id) => rolls.some((r) => r.shared && r.spoolmanId === id);
      const others = lines.filter((line) => line.kind === 'energy' || !isShared(line.roll.spoolmanId));
      const own = others.filter((line) => line.kind === 'material' && line.roll.spoolmanId === spool);
      // An amount someone typed instead of the calculated one was their decision, not this price's.
      if (!own.length || others.some((l) => l.cents == null) || others.reduce((sum, l) => sum + l.cents, 0) !== c.other_cents) continue;
      const owner = c.creditor ?? buyer;
      if (!owner || owner === c.consumer) continue;
      const mg = own.reduce((sum, line) => sum + Math.round(Number(line.grams) * 1000), 0);
      add(c.job_id, c.consumer, owner, own.reduce((sum, l) => sum + l.cents, 0), rounded(BigInt(mg) * BigInt(next), BigInt(net)));
    }
    const owed = rows.filter((r) => r.consumer !== r.owner);
    return {
      change, rows, reserves,
      summary: {
        prints: new Set(rows.map((r) => r.job)).size, people: new Set(owed.map((r) => r.consumer)).size,
        cents: owed.reduce((sum, r) => sum + r.cents, 0), shares: reserves.length, endsShares: !next && reserves.length > 0,
      },
    };
  }

  // Applies a plan someone confirmed. `expected` is the summary they saw.
  reprice(spool, old, next, net, buyer, actor, expected) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const { change, rows, reserves, summary } = this.plan(spool, old, next, net, buyer);
      if (JSON.stringify(summary) !== JSON.stringify(expected)) throw failed('The prints of this spool changed. Review the new price again.');
      const now = Date.now();
      const { lastInsertRowid: id } = this.db.prepare('INSERT INTO spool_price_changes(spool,actor,created,old_cents,new_cents,net_mg) VALUES (?,?,?,?,?,?)')
        .run(spool, actor, now, change.old_cents, next, change.net_mg);
      const insert = this.db.prepare('INSERT INTO spool_price_adjustments VALUES (?,?,?,?,?,?)');
      for (const r of rows) insert.run(id, r.job, spool, r.consumer, r.owner, r.cents);
      if (summary.endsShares) this.endShares(spool, actor);
      else if (reserves.length) this.scaleShares(spool, reserves, change.old_cents, next);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  endShares(spool, actor) {
    if (!this.get(spool)) this.set(spool, {}, actor);
    this.db.prepare('UPDATE spool_records SET ended=1 WHERE spool=?').run(spool);
    this.db.prepare('DELETE FROM reserve_basis WHERE spool=?').run(spool);
    // Usage refers to these rows, so they stay without anything left in them.
    this.db.prepare('UPDATE spool_reserves SET paid=0,remaining=0 WHERE spool=?').run(spool);
  }

  // Each owner's part of the new price stays in the same proportion.
  scaleShares(spool, rows, old, next) {
    const pay = this.db.prepare('UPDATE spool_reserves SET paid=? WHERE spool=? AND owner=?');
    const base = this.db.prepare('UPDATE reserve_basis SET cents=? WHERE spool=? AND owner=?');
    const scale = (cents) => rounded(BigInt(cents) * BigInt(next), BigInt(old));
    const total = rows.reduce((sum, r) => sum + r.paid, 0);
    const weight = (r) => (total ? r.paid : (r.weight ?? r.initial));
    const parts = new Map(splitExpense(old && total ? scale(total) : next, rows.filter((r) => weight(r) > 0).map((r) => ({ id: r.owner, weight: String(weight(r)) })))
      .map((r) => [r.id, r.cents]));
    for (const r of rows) {
      const paid = parts.get(r.owner) ?? 0;
      pay.run(paid, spool, r.owner);
      if (r.cents == null) continue;
      base.run(old ? scale(r.cents) : r.weight ? rounded(BigInt(paid) * BigInt(r.mg), BigInt(r.weight)) : 0, spool, r.owner);
    }
  }
}

module.exports = { SpoolRecords, migration };
