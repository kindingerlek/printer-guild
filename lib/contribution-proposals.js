const { randomUUID } = require('node:crypto');

// Contributions someone recorded for themself to a spool others own part of. They wait
// until everyone whose reserve gets smaller accepts. Found by name, like asset_proposals.
const migration = `
 CREATE TABLE contribution_proposals(
   id TEXT PRIMARY KEY, actor TEXT NOT NULL, created INTEGER NOT NULL, spool INTEGER NOT NULL,
   input TEXT NOT NULL, balances TEXT NOT NULL, accepted TEXT NOT NULL DEFAULT '[]',
   status TEXT NOT NULL CHECK(status IN ('waiting','accepted','refused','withdrawn')), closed INTEGER
 );
 CREATE UNIQUE INDEX one_contribution_waiting ON contribution_proposals(actor,spool) WHERE status='waiting';`;

const failed = (message, status = 409) => Object.assign(new Error(message), { status });

class ContributionProposals {
  constructor(spools) {
    this.spools = spools;
    this.db = spools.db;
  }

  // `balances`: [{ id, before, after, cents }], in milligrams and with what each one puts in now.
  // Runs inside the transaction of whoever calls it.
  add(input, actor, balances) {
    if (this.db.prepare("SELECT 1 FROM contribution_proposals WHERE status='waiting' AND actor=? AND spool=?").get(actor, input.spool))
      throw failed('Your last contribution to this spool still waits for its owners. Withdraw it first.');
    const id = randomUUID();
    const { action, spool, mode, owners, totalCents, existingShares, existingCents, revision, expected } = input;
    this.db
      .prepare("INSERT INTO contribution_proposals(id,actor,created,spool,input,balances,status) VALUES (?,?,?,?,?,?,'waiting')")
      .run(id, actor, Date.now(), spool, JSON.stringify({ action, spool, mode, owners, totalCents, existingShares, existingCents, revision, expected }), JSON.stringify(balances));
    return id;
  }

  get(id) {
    const row = typeof id === 'string' && this.db.prepare('SELECT * FROM contribution_proposals WHERE id=?').get(id);
    if (!row) return null;
    const balances = JSON.parse(row.balances), accepted = JSON.parse(row.accepted);
    const owners = balances.filter((b) => b.id !== row.actor && b.after < b.before).map((b) => b.id);
    return { ...row, input: JSON.parse(row.input), balances, accepted, owners, missing: owners.filter((o) => !accepted.includes(o)) };
  }

  // `mayRecord(userId)`: whether whoever recorded it still could.
  answer(action, id, user, exists, mayRecord) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.get(id);
      if (!row || !(action === 'withdraw' ? [row.actor] : row.owners).includes(user)) throw failed('Unknown contribution', 404);
      if (row.status !== 'waiting' || (action === 'accept' && !row.missing.includes(user))) throw failed('This contribution was already answered');
      if (action !== 'accept') this.close(id, action === 'refuse' ? 'refused' : 'withdrawn');
      else {
        if (!mayRecord(row.actor)) throw failed('Whoever recorded this contribution can’t do it any more');
        const last = row.missing.length === 1;
        // Tried on every answer, so that nobody accepts what can't happen any more.
        this.db.exec('SAVEPOINT contribution');
        try {
          this.spools.apply(row.input, row.actor, exists, { agreed: true });
        } catch (err) {
          if (err.message !== 'Refresh the spool and try again') throw err;
          throw failed('The spool changed since this was recorded. Refuse it and ask for a new contribution.');
        }
        this.db.exec(last ? 'RELEASE contribution' : 'ROLLBACK TO contribution; RELEASE contribution');
        this.db.prepare('UPDATE contribution_proposals SET accepted=? WHERE id=?').run(JSON.stringify([...row.accepted, user]), id);
        if (last) this.close(id, 'accepted');
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(id, status) {
    this.db.prepare('UPDATE contribution_proposals SET status=?,closed=? WHERE id=?').run(status, Date.now(), id);
  }

  waiting() {
    return this.db.prepare("SELECT id FROM contribution_proposals WHERE status='waiting' ORDER BY created DESC").all().map(({ id }) => this.get(id));
  }

  // What waits for or from someone whose account goes. Returns the ids.
  forget(user) {
    const gone = this.waiting().filter((row) => row.actor === user || row.owners.includes(user));
    for (const { id } of gone) this.close(id, 'withdrawn');
    return gone.map(({ id }) => id);
  }

  // An owner sees their own part and the newcomer's; without a viewer, everyone's.
  list(viewer, name) {
    return this.waiting()
      .filter((row) => !viewer || row.actor === viewer || row.owners.includes(viewer))
      .map(({ id, created, spool, actor, balances, missing }) => ({
        id, created, asset: String(spool), actor, actorName: name(actor), missing,
        balances: balances.filter((b) => !viewer || [viewer, actor].includes(b.id)).map((b) => ({ ...b, name: name(b.id) })),
      }));
  }
}

module.exports = { migration, ContributionProposals };
