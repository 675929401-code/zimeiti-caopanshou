#!/usr/bin/env node

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import COS from "cos-nodejs-sdk-v5";
import dotenv from "dotenv";

const root = process.cwd();
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const checkOnly = args.includes("--check");
const confirmPlanSha256 = valueOf("--confirm-plan-sha256").toLowerCase();
const policyPath = path.join(root, "deploy", "policies", "media-object-retention.v2.json");
const evidenceRoot = path.join(root, ".codex-evidence", "cos-media-lifecycle");
const ownedRulePrefix = "zimeiti-media-retention-v2-";
const ownedRulePrefixes = ["zimeiti-media-retention-v1-", ownedRulePrefix];
let externalWriteState = "not_started";

function valueOf(name) {
  const exact = args.find((argument) => argument.startsWith(`${name}=`));
  if (exact) return exact.slice(name.length + 1).trim();
  const index = args.indexOf(name);
  return index >= 0 ? String(args[index + 1] || "").trim() : "";
}

function requiredEnvironment(name) {
  const value = String(process.env[name] || "").trim();
  assert.ok(value, `${name}_REQUIRED`);
  return value;
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
}

function sha256(value) {
  return crypto.createHash("sha256").update(typeof value === "string" ? value : stableJson(value)).digest("hex");
}

function scalar(value) {
  if (Array.isArray(value)) return scalar(value[0]);
  return String(value ?? "").trim();
}

function rulePrefix(rule) {
  return scalar(rule?.Filter?.Prefix ?? rule?.Filter?.And?.Prefix ?? rule?.Prefix);
}

function ruleDays(rule) {
  return Number(scalar(rule?.Expiration?.Days));
}

export function desiredRules(policy) {
  return policy.rules.flatMap((policyRule) => policyRule.prefixes.map((prefix, index) => ({
    ID: `${ownedRulePrefix}${policyRule.id}-${String(index + 1).padStart(2, "0")}`,
    Status: "Enabled",
    Filter: { Prefix: prefix },
    Expiration: { Days: String(policyRule.expirationDays) },
  })));
}

function protectedExpiryRules(rules, protectedPrefixes) {
  return rules.flatMap((rule) => {
    if (scalar(rule.Status) !== "Enabled" || !(ruleDays(rule) > 0 || scalar(rule.Expiration?.Date)
      || Number(scalar(rule.NoncurrentVersionExpiration?.NoncurrentDays)) > 0)) return [];
    const filter = rulePrefix(rule);
    const affectedPrefixes = protectedPrefixes.filter(prefix => prefix.startsWith(filter) || filter.startsWith(prefix));
    return affectedPrefixes.length ? [{ ruleId: scalar(rule.ID) || null, affectedPrefixes,
      expiryDays: ruleDays(rule) || null, expiresByDate: Boolean(scalar(rule.Expiration?.Date)),
      noncurrentExpiryDays: Number(scalar(rule.NoncurrentVersionExpiration?.NoncurrentDays)) || null }] : [];
  });
}

function inspectLifecycle(rules, desired, protectedPrefixes) {
  const byId = new Map(rules.map(rule => [scalar(rule.ID), rule]));
  const desiredIds = new Set(desired.map(rule => rule.ID));
  const incorrectRuleIds = desired.flatMap(expected => {
    const actual = byId.get(expected.ID);
    return actual && scalar(actual.Status) === "Enabled" && rulePrefix(actual) === rulePrefix(expected)
      && ruleDays(actual) === ruleDays(expected) && !actual.Filter?.And && !actual.Filter?.Tag ? [] : [expected.ID];
  });
  const obsoleteRuleIds = [...byId.keys()].filter(id => ownedRulePrefixes.some(prefix => id.startsWith(prefix)) && !desiredIds.has(id));
  const protectedExpiry = protectedExpiryRules(rules, protectedPrefixes);
  return { aligned: !incorrectRuleIds.length && !obsoleteRuleIds.length && !protectedExpiry.length,
    incorrectRuleIds, obsoleteRuleIds, protectedExpiry };
}

export function buildPlan({ bucket, region, currentRules, desired, protectedPrefixes }) {
  const foreignRules = currentRules.filter((rule) => !ownedRulePrefixes.some((prefix) => scalar(rule.ID).startsWith(prefix)));
  const conflicts = foreignRules.flatMap((rule) => {
    const target = desired.find((candidate) => rulePrefix(candidate) === rulePrefix(rule));
    if (!target || (scalar(rule.Status) === "Enabled" && ruleDays(rule) === ruleDays(target))) return [];
    return [{
      existingRuleId: scalar(rule.ID) || null,
      prefix: rulePrefix(rule),
      existingStatus: scalar(rule.Status) || null,
      existingDays: Number.isFinite(ruleDays(rule)) ? ruleDays(rule) : null,
      desiredDays: ruleDays(target),
    }];
  });
  const plannedRules = [...foreignRules, ...desired];
  const livePolicy = inspectLifecycle(currentRules, desired, protectedPrefixes);
  const plannedPolicy = inspectLifecycle(plannedRules, desired, protectedPrefixes);
  const core = {
    schemaVersion: 1,
    policyVersion: "media-object-retention.v2",
    bucket,
    region,
    currentLifecycleSha256: sha256(currentRules),
    plannedLifecycleSha256: sha256(plannedRules),
    existingRuleCount: currentRules.length,
    preservedForeignRuleCount: foreignRules.length,
    desiredRuleCount: desired.length,
    conflicts,
    livePolicy,
    plannedPolicy,
    desired: desired.map((rule) => ({ id: rule.ID, prefix: rulePrefix(rule), expirationDays: ruleDays(rule) })),
  };
  return { ...core, planSha256: sha256(core), plannedRules };
}

async function readLifecycle(cos, bucket, region) {
  const result = await cos.getBucketLifecycle({ Bucket: bucket, Region: region, Headers: {} });
  assert.ok(Number(result.statusCode) === 200 && Array.isArray(result.Rules), "COS_LIFECYCLE_READ_UNCONFIRMED");
  return {
    statusCode: 200,
    rules: result.Rules,
  };
}

function writeEvidence(name, report) {
  fs.mkdirSync(evidenceRoot, { recursive: true });
  const output = path.join(evidenceRoot, name);
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return output;
}

async function main() {
  assert.ok(!(apply && checkOnly), "COS_LIFECYCLE_MODE_CONFLICT");
  dotenv.config({ path: path.join(root, ".env.local"), quiet: true });
  const policy = JSON.parse(fs.readFileSync(policyPath, "utf8"));
  assert.equal(policy.version, "media-object-retention.v2", "MEDIA_RETENTION_POLICY_VERSION_INVALID");
  const protectedPrefixes = policy.protectedObjectPrefixes;
  assert.ok(Array.isArray(protectedPrefixes) && protectedPrefixes.includes("images/")
    && protectedPrefixes.every(prefix => typeof prefix === "string" && /^[a-z0-9-]+\/$/u.test(prefix)), "COS_PROTECTED_PREFIXES_INVALID");
  const bucket = requiredEnvironment("COS_BUCKET");
  const region = requiredEnvironment("COS_REGION");
  const cos = new COS({
    SecretId: requiredEnvironment("COS_SECRET_ID"),
    SecretKey: requiredEnvironment("COS_SECRET_KEY"),
    Timeout: 30_000,
    MaxRetryTimes: 1,
  });
  const desired = desiredRules(policy);
  const before = await readLifecycle(cos, bucket, region);
  const plan = buildPlan({ bucket, region, currentRules: before.rules, desired, protectedPrefixes });
  const publicPlan = Object.fromEntries(Object.entries(plan).filter(([key]) => key !== "plannedRules"));

  if (!apply) {
    const ok = checkOnly ? plan.livePolicy.aligned : plan.conflicts.length === 0 && plan.plannedPolicy.aligned;
    const report = {
      ok,
      mode: checkOnly ? "check" : "plan",
      observedAt: new Date().toISOString(),
      ...publicPlan,
      externalWrites: 0,
      credentialsPrinted: false,
      ...(!checkOnly && ok ? { applyRequires: `--apply --confirm-plan-sha256=${plan.planSha256}` } : {}),
    };
    const output = writeEvidence(checkOnly ? "latest-check.json" : "latest-plan.json", report);
    console.log(JSON.stringify({ ...report, output }, null, 2));
    if (!ok) process.exitCode = 1;
    return;
  }

  assert.match(confirmPlanSha256, /^[a-f0-9]{64}$/u, "COS_LIFECYCLE_PLAN_CONFIRMATION_REQUIRED");
  assert.equal(confirmPlanSha256, plan.planSha256, "COS_LIFECYCLE_PLAN_CHANGED");
  assert.deepEqual(plan.conflicts, [], "COS_LIFECYCLE_CONFLICT_REQUIRES_REVIEW");
  assert.ok(plan.plannedPolicy.aligned, "COS_LIFECYCLE_PROTECTED_SCOPE_REQUIRES_REVIEW");
  externalWriteState = "outcome_unknown";
  const result = await cos.putBucketLifecycle({
    Bucket: bucket,
    Region: region,
    Rules: plan.plannedRules,
    Headers: {},
  });
  externalWriteState = "acknowledged";
  const after = await readLifecycle(cos, bucket, region);
  const readbackPolicy = inspectLifecycle(after.rules, desired, protectedPrefixes);
  assert.ok(readbackPolicy.aligned, "COS_LIFECYCLE_READBACK_MISMATCH");
  const report = {
    ok: true,
    mode: "apply-and-readback",
    appliedAt: new Date().toISOString(),
    ...publicPlan,
    putStatusCode: Number(result.statusCode || 0),
    readbackStatusCode: after.statusCode,
    readbackLifecycleSha256: sha256(after.rules),
    readbackRuleCount: after.rules.length,
    readbackPolicy,
    verifiedDesiredRuleCount: desired.length,
    externalWrites: 1,
    credentialsPrinted: false,
  };
  const timestamp = report.appliedAt.replace(/[-:.]/gu, "").replace("Z", "Z");
  const output = writeEvidence(`${timestamp}-receipt.json`, report);
  console.log(JSON.stringify({ ...report, output }, null, 2));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((error) => {
  const machineCode = error?.code === "ERR_ASSERTION" ? error.message : error?.code;
  console.error(JSON.stringify({
    ok: false,
    mode: apply ? "apply" : checkOnly ? "check" : "plan",
    code: typeof machineCode === "string" && /^[a-zA-Z0-9_]{1,100}$/u.test(machineCode) ? machineCode : "COS_LIFECYCLE_OPERATION_FAILED",
    externalWrites: externalWriteState === "not_started" ? 0 : externalWriteState === "acknowledged" ? 1 : null,
    externalWriteState,
    credentialsPrinted: false,
  }, null, 2));
  process.exitCode = 1;
});
