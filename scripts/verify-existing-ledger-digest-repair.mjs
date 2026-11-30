import assert from "node:assert/strict";
import { test } from "node:test";
import { semanticSnapshotFromRows, sha256, stableJson } from "./lib/database-semantic-catalog.mjs";
import { repairExistingLedgerDigests, verifyExistingLedgerDigestRepair } from "./lib/existing-ledger-digest-repair.mjs";

function fixture() {
  const migrations = ["first", "second", "pending", "stable"].map((slug, index) => ({
    slug,
    version: `2099030100000${index}`,
    name: `2099030100000${index}_${slug}.sql`,
    sha256: sha256(slug),
  }));
  const manifest = { manifestSha256: sha256("manifest") };
  const contract = { kind: "database-semantic-contract", migrationManifestSha256: manifest.manifestSha256 };
  contract.contractSha256 = sha256(stableJson(contract));
  const productionIdentity = { database: "isolated_ledger_test", oid: "12345", systemIdentifier: "7471111510023768023" };
  const appliedAt = "2099-03-01T08:00:00.123456+08:00";
  const receipt = {
    schema: "zimeiti-existing-ledger-digest-repair-preflight.v1", state: "non-executed",
    productionIdentity, currentSchemaSha256: semanticSnapshotFromRows({}).sha256,
    manifestSha256: manifest.manifestSha256, reviewedContractSha256: contract.contractSha256,
    changedProductionRows: 0, preserveOriginalTimestamp: true, preserveOriginalActor: true, historicalSqlNotReplayed: true,
    scopeExcludesPendingMigrations: [migrations[2].version],
    rows: migrations.slice(0, 2).map((migration) => ({
      version: migration.version, expectedName: migration.slug, expectedAppliedBy: "verified-history", expectedAppliedAt: appliedAt,
      expectedDigest: null, expectedStatementCount: 0, requiredSourceSha256: migration.sha256,
      equivalence: "rollback-rehearsal-schema-unchanged",
    })),
  };
  const seal = () => {
    const { digest, ...core } = receipt;
    receipt.digest = sha256(stableJson(core));
    return { receipt, confirmedDigest: receipt.digest, manifest, migrations, contract };
  };
  const ledger = new Map(receipt.rows.map((row) => [
    row.version, { version: row.version, name: row.expectedName, appliedBy: row.expectedAppliedBy, appliedAt, count: 0, hash: null },
  ]));
  ledger.set(migrations[3].version, { version: migrations[3].version, name: "stable", hash: migrations[3].sha256 });
  const writes = [];
  const mock = {
    identity: { ...productionIdentity },
    snapshotRows: [],
    async query(statement, params = []) {
      const sql = statement.trim();
      if (sql.startsWith("lock table")) return {};
      if (sql.startsWith("select current_database")) return { rows: [this.identity] };
      if (sql.startsWith("select version::text")) return { rows: [...ledger.values()].map(({ version, hash }) => ({ version, hash })) };
      const [version, name, appliedBy, date, count, hash] = params;
      const row = ledger.get(version);
      const matches = row && row.name === name && row.appliedBy === appliedBy && row.appliedAt === date && row.count === count;
      if (sql.startsWith("select hash")) return { rows: matches ? [{ hash: row.hash }] : [] };
      if (sql.startsWith("update supabase_migrations.schema_migrations")) {
        assert.match(sql, /set hash = \$6[\s\S]+and hash is null/u);
        assert.doesNotMatch(sql, /set\s+(?:applied_at|name|statements|applied_by)\b/iu);
        if (!matches || row.hash !== null) return { rows: [], rowCount: 0 };
        row.hash = hash;
        writes.push(version);
        return { rows: [{ hash }], rowCount: 1 };
      }
      assert.match(sql, /^select\b/iu);
      return { rows: this.snapshotRows };
    },
  };
  return { seal, receipt, migrations, ledger, mock, writes };
}

test("repairs only existing, approved hashes and readback is idempotent", async () => {
  const { seal, ledger, mock, writes, migrations, receipt } = fixture();
  const input = seal();
  verifyExistingLedgerDigestRepair(input);
  const metadata = [...ledger.values()].map(({ hash, ...row }) => row);
  const result = await repairExistingLedgerDigests(mock, input);
  assert.deepEqual(result.repaired, receipt.rows.map((row) => row.version));
  assert.deepEqual(result.pending, [migrations[2].version]);
  assert.equal(ledger.has(migrations[2].version), false);
  assert.deepEqual([...ledger.values()].map(({ hash, ...row }) => row), metadata);
  const again = await repairExistingLedgerDigests(mock, input);
  assert.deepEqual(again.repaired, []);
  assert.deepEqual(again.alreadyRepaired, result.repaired);
  assert.equal(writes.length, 2);
});

test("receipt, canonical migration bytes, scope and current contract must match", () => {
  const wrongDigest = fixture().seal();
  assert.throws(() => verifyExistingLedgerDigestRepair({ ...wrongDigest, confirmedDigest: sha256("other") }), /RECEIPT_SHA256_MISMATCH/u);
  const changedMigration = fixture().seal();
  changedMigration.migrations[0].sha256 = sha256("changed");
  assert.throws(() => verifyExistingLedgerDigestRepair(changedMigration), /ROW_INVALID/u);
  const excluded = fixture();
  excluded.receipt.scopeExcludesPendingMigrations.push(excluded.receipt.rows[0].version);
  assert.throws(() => verifyExistingLedgerDigestRepair(excluded.seal()), /ROW_INVALID/u);
  const contractChanged = fixture().seal();
  contractChanged.contract.snapshot = {};
  assert.throws(() => verifyExistingLedgerDigestRepair(contractChanged), /CONTRACT_MISMATCH/u);
});

test("target, schema, pending set and original metadata drift prevent all writes", async () => {
  for (const [breakFixture, error] of [
    [(value) => { value.mock.identity.oid = "54321"; }, /LIVE_IDENTITY_MISMATCH/u],
    [(value) => { value.mock.snapshotRows.push({ relation_name: "changed" }); }, /LIVE_SCHEMA_MISMATCH/u],
    [(value) => { value.ledger.set(value.migrations[2].version, { version: value.migrations[2].version }); }, /PENDING_SET_CHANGED/u],
    [(value) => { value.ledger.get(value.migrations[3].version).hash = null; }, /OUT_OF_SCOPE_DRIFT/u],
    [(value) => { value.ledger.get(value.migrations[1].version).appliedAt = "2099-03-01T08:00:00.123457+08:00"; }, /ROW_CHANGED/u],
    [(value) => { value.ledger.get(value.migrations[1].version).hash = sha256("historic-conflict"); }, /NONEMPTY_CONFLICT/u],
  ]) {
    const value = fixture();
    breakFixture(value);
    await assert.rejects(repairExistingLedgerDigests(value.mock, value.seal()), error);
    assert.deepEqual(value.writes, []);
  }
});
