import { captureSemanticSnapshot, sha256, stableJson } from "./database-semantic-catalog.mjs";

const HASH = /^[a-f0-9]{64}$/u;
const VERSION = /^\d{14}$/u;
const APPLIED_AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/u;
const EQUIVALENCE = new Set(["rollback-rehearsal-schema-unchanged", "production-function-body-equals-source"]);

export function verifyExistingLedgerDigestRepair({ receipt, confirmedDigest, manifest, migrations, contract }) {
  if (!receipt || !contract || typeof receipt !== "object" || typeof contract !== "object") {
    throw new Error("LEDGER_DIGEST_REPAIR_RECEIPT_INVALID");
  }
  const { digest, ...reviewed } = receipt;
  if (!HASH.test(digest) || sha256(stableJson(reviewed)) !== digest || confirmedDigest !== digest) {
    throw new Error("LEDGER_DIGEST_REPAIR_RECEIPT_SHA256_MISMATCH");
  }
  if (receipt.schema !== "zimeiti-existing-ledger-digest-repair-preflight.v1"
    || receipt.state !== "non-executed" || receipt.changedProductionRows !== 0
    || receipt.preserveOriginalTimestamp !== true || receipt.preserveOriginalActor !== true
    || receipt.historicalSqlNotReplayed !== true || !HASH.test(receipt.currentSchemaSha256)) {
    throw new Error("LEDGER_DIGEST_REPAIR_RECEIPT_INVALID");
  }
  if (receipt.manifestSha256 !== manifest.manifestSha256 || contract.migrationManifestSha256 !== manifest.manifestSha256) {
    throw new Error("LEDGER_DIGEST_REPAIR_MANIFEST_MISMATCH");
  }
  const { contractSha256, ...contractContents } = contract;
  if (contract.kind !== "database-semantic-contract" || !HASH.test(contractSha256)
    || contractSha256 !== receipt.reviewedContractSha256 || sha256(stableJson(contractContents)) !== contractSha256) {
    throw new Error("LEDGER_DIGEST_REPAIR_CONTRACT_MISMATCH");
  }
  const production = receipt.productionIdentity;
  if (!production || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(production.database)
    || !/^\d{1,10}$/u.test(production.oid) || typeof production.oid !== "string"
    || !/^\d{1,20}$/u.test(production.systemIdentifier) || typeof production.systemIdentifier !== "string") {
    throw new Error("LEDGER_DIGEST_REPAIR_IDENTITY_REQUIRED");
  }
  const lookup = new Map(migrations.map((migration) => [migration.version, migration]));
  const pending = receipt.scopeExcludesPendingMigrations;
  const rows = receipt.rows;
  if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(pending)
    || new Set(pending).size !== pending.length || pending.some((version) => !lookup.has(version))) {
    throw new Error("LEDGER_DIGEST_REPAIR_SCOPE_INVALID");
  }
  const seen = new Set(pending);
  for (const row of rows) {
    const migration = lookup.get(row?.version);
    if (!migration || !VERSION.test(row.version) || seen.has(row.version)
      || row.requiredSourceSha256 !== migration.sha256 || row.expectedDigest !== null
      || row.expectedStatementCount !== 0 || !EQUIVALENCE.has(row.equivalence)
      || ![migration.slug, migration.name].includes(row.expectedName)
      || typeof row.expectedAppliedBy !== "string" || !row.expectedAppliedBy.trim()
      || row.expectedAppliedBy.length > 120 || typeof row.expectedAppliedAt !== "string"
      || !APPLIED_AT.test(row.expectedAppliedAt) || !Number.isFinite(Date.parse(row.expectedAppliedAt))) {
      throw new Error("LEDGER_DIGEST_REPAIR_ROW_INVALID");
    }
    seen.add(row.version);
  }
}

export async function assertLedgerDigestRepairTarget(client, target) {
  const { rows: [identity] } = await client.query(`
    select current_database() as database,
           (select oid::text from pg_database where datname = current_database()) as oid,
           (pg_control_system()).system_identifier::text as "systemIdentifier"
  `);
  if (!identity || identity.database !== target.database || identity.oid !== target.oid
    || identity.systemIdentifier !== target.systemIdentifier) {
    throw new Error("LEDGER_DIGEST_REPAIR_LIVE_IDENTITY_MISMATCH");
  }
}

export async function repairExistingLedgerDigests(client, { receipt, migrations }) {
  await client.query("lock table supabase_migrations.schema_migrations in share row exclusive mode");
  await assertLedgerDigestRepairTarget(client, receipt.productionIdentity);
  if ((await captureSemanticSnapshot(client)).sha256 !== receipt.currentSchemaSha256) {
    throw new Error("LEDGER_DIGEST_REPAIR_LIVE_SCHEMA_MISMATCH");
  }

  const existing = await client.query("select version::text as version, hash::text as hash from supabase_migrations.schema_migrations");
  const ledger = new Map(existing.rows.map((row) => [row.version, row.hash]));
  const repairVersions = new Set(receipt.rows.map((row) => row.version));
  const pending = migrations.filter((migration) => !ledger.has(migration.version)).map((migration) => migration.version);
  if (JSON.stringify([...pending].sort()) !== JSON.stringify([...receipt.scopeExcludesPendingMigrations].sort())) {
    throw new Error("LEDGER_DIGEST_REPAIR_PENDING_SET_CHANGED");
  }
  if (migrations.some((migration) => ledger.has(migration.version) && !repairVersions.has(migration.version)
    && ledger.get(migration.version) !== migration.sha256)) {
    throw new Error("LEDGER_DIGEST_REPAIR_OUT_OF_SCOPE_DRIFT");
  }

  const planned = [];
  const alreadyRepaired = [];
  for (const row of receipt.rows) {
    const parameters = [row.version, row.expectedName, row.expectedAppliedBy, row.expectedAppliedAt, row.expectedStatementCount];
    const current = await client.query(`
      select hash from supabase_migrations.schema_migrations
       where version = $1 and name = $2 and applied_by = $3 and applied_at = $4::timestamptz
         and cardinality(statements) = $5::integer
    `, parameters);
    if (current.rows.length !== 1) throw new Error(`LEDGER_DIGEST_REPAIR_ROW_CHANGED:${row.version}`);
    if (current.rows[0].hash === row.requiredSourceSha256) {
      alreadyRepaired.push(row.version);
    } else if (current.rows[0].hash === null) {
      planned.push({ row, parameters });
    } else {
      throw new Error(`LEDGER_DIGEST_REPAIR_NONEMPTY_CONFLICT:${row.version}`);
    }
  }
  for (const { row, parameters } of planned) {
    const updated = await client.query(`
      update supabase_migrations.schema_migrations
         set hash = $6
       where version = $1 and name = $2 and applied_by = $3 and applied_at = $4::timestamptz
         and cardinality(statements) = $5::integer and hash is null
       returning hash
    `, [...parameters, row.requiredSourceSha256]);
    if (updated.rowCount !== 1 || updated.rows[0]?.hash !== row.requiredSourceSha256) {
      throw new Error(`LEDGER_DIGEST_REPAIR_UPDATE_FAILED:${row.version}`);
    }
  }
  return { repaired: planned.map(({ row }) => row.version), alreadyRepaired, pending };
}
