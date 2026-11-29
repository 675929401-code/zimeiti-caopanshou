import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  WhiteLabelValidationError,
  parseWhiteLabelDraftInput,
  parseWhiteLabelVerificationInput,
} from "../src/lib/white-label-profile-contract";
import { canServeWhiteLabelPublicRoute, parseWhiteLabelAppearance, whiteLabelButtonInk } from "../src/lib/white-label-appearance";

const root = path.resolve(import.meta.dirname, "..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const draft = parseWhiteLabelDraftInput({
  profileId: null,
  expectedRevision: 0,
  brandName: "示例内容科技",
  brandShortName: "示例品牌",
  hostname: "AI.Customer-Domain.CN",
  contact: {
    name: "张经理",
    wechat: "example_service",
    phone: "13800000000",
    email: "service@customer-domain.cn",
  },
});

assert.equal(draft.domain.asciiHostname, "ai.customer-domain.cn");
assert.equal(draft.domain.expectedTxtName, "_zimeiti-domain-verification.ai.customer-domain.cn");
assert.equal(draft.contact.wechat, "example_service");
assert.throws(
  () => parseWhiteLabelDraftInput({ ...draft, hostname: "https://ai.customer-domain.cn" }),
  (error: unknown) => error instanceof Error,
  "domain input must not accept a URL",
);
assert.equal(canServeWhiteLabelPublicRoute("/", "GET"), true);
assert.equal(canServeWhiteLabelPublicRoute("/api/auth/login", "POST"), false);
assert.equal(canServeWhiteLabelPublicRoute("/_next/image", "GET"), false);
assert.equal(canServeWhiteLabelPublicRoute("/api/branding", "POST"), false);
assert.throws(() => parseWhiteLabelAppearance({ font: "custom-css" }));
assert.throws(() => parseWhiteLabelAppearance({ primary: "url(https://example.test)" }));
assert.throws(() => parseWhiteLabelAppearance({ html: "<script>" }));
assert.equal(whiteLabelButtonInk("#111111"), "#FFFFFF");
assert.equal(whiteLabelButtonInk("#EEEEEE"), "#000000");
assert.throws(
  () => parseWhiteLabelVerificationInput({ profileId: "not-a-uuid", expectedRevision: 1 }),
  (error: unknown) => error instanceof WhiteLabelValidationError
    && error.code === "WHITE_LABEL_PROFILE_ID_INVALID",
);

const api = read("src/app/api/admin/white-label/route.ts");
const panel = read("src/components/admin/WhiteLabelReadinessPanel.tsx");
const ingress = read("src/lib/server/white-label-ingress.ts");
const siteMigration = read("supabase/migrations/20261128010000_white_label_public_site_closure.sql");
const migration = read("supabase/migrations/20261009051000_white_label_draft_control_plane.sql");
const shaCompatMigration = read("supabase/migrations/20261009052000_white_label_dns_sha256_compat.sql");
const environment = read("deploy/environments/production.env.example");

assert.match(api, /authorizeAdminCapability\(request, "white_label\.manage", \{[\s\S]*requireStepUp: true/u);
assert.match(api, /resolveTxt\(target\.expectedTxtName\)/u, "TXT ownership must use a real DNS resolver");
assert.match(api, /observedValuesHash/u, "raw DNS answers must be reduced to evidence hashes before persistence");
assert.match(ingress, /normalizeDomainClaim\(process\.env\.WHITE_LABEL_CNAME_TARGET\)/u);
assert.match(ingress, /hostname: target,[\s\S]*?servername: hostname,/u);
assert.match(ingress, /rejectUnauthorized: true/u);
assert.match(panel, /品牌名称/u);
assert.match(panel, /微信号/u);
assert.match(panel, /客户域名/u);
assert.match(panel, /onDirtyChange\?\.\(dirty\)/u, "unsaved draft must notify the shared navigation guard");
assert.match(panel, /if \(dirty && !window\.confirm/u);
assert.match(panel, /读回结果不一致/u, "operations must be read back");
assert.match(panel, /检查公开访问/u);
assert.match(siteMigration, /site_paused/u);
assert.doesNotMatch(panel, /dirty && form\.profileId !== profile\.profileId/u, "the current profile must not retain a dirty-state reset loophole");
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.white_label_profiles/u);
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.white_label_profile_events/u);
assert.match(migration, /WHITE_LABEL_EVENT_IMMUTABLE/u);
assert.match(migration, /FOR UPDATE/u, "revision checks must serialize concurrent writes");
assert.match(migration, /binding_status, blocked_reason/u, "a draft must start with a blocked runtime binding");
assert.match(migration, /DOMAIN_RUNTIME_NOT_CONNECTED/u);
assert.match(shaCompatMigration, /pg_catalog\.sha256/u, "DNS evidence hashing must work without optional pgcrypto");
assert.doesNotMatch(shaCompatMigration, /CREATE EXTENSION/u, "the control plane must not mutate extension topology");
assert.doesNotMatch(
  migration,
  /UPDATE public\.domain_hostnames SET[\s\S]{0,500}routing_status = 'verified'/u,
  "DNS ownership alone must not claim routing verification",
);
assert.match(environment, /^WHITE_LABEL_CNAME_TARGET=/mu);

console.log(JSON.stringify({
  status: "PASS",
  domainNormalization: draft.domain.asciiHostname,
  saveBoundary: "revision + idempotency + immutable event",
  runtimeBoundary: "public brand only; checks bind DNS, TLS and exact release",
}, null, 2));
