// One-card local migration, via with-local-admin-session + with-local-admin-step-up-session.
// Requires the explicitly reviewed UTF-8 prompt and its digest. Never retry a PUT.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import pg from "pg";

const agentId = "agent-1786843330392-emdjv2";
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const [action, candidatePath, expectedDigest] = process.argv.slice(2);
const { LOCAL_NAV_ORIGIN: origin, DATABASE_URL: connectionString,
  LOCAL_NAV_ADMIN_TOKEN: admin, LOCAL_ADMIN_STEP_UP_TOKEN: step } = process.env;

async function applyLocalRevision() {
  assert.equal(origin, "http://127.0.0.1:5000");
  const db = new URL(connectionString);
  assert.ok(db.host === "127.0.0.1:54322" && db.pathname === "/zimeiti_local");
  assert.ok(admin && step && action === "--apply-v255-visuals");
  const prompt = (await fs.readFile(candidatePath, "utf8")).trim();
  assert.ok(hash(prompt) === expectedDigest && prompt.startsWith("# 3D故事导演｜高能版"));
  const client = new pg.Client({ connectionString, application_name: "high-energy-local-readback" });
  await client.connect();
  async function read() {
    const result = await client.query(`SELECT config_revision,system_prompt,preset_fields,
        md5((to_jsonb(a) - ARRAY['config_revision','system_prompt','preset_fields','updated_at'])::text) AS unchanged
      FROM public.agents a WHERE id=$1 AND is_active AND deleted_at IS NULL`, [agentId]);
    assert.equal(result.rows.length, 1);
    return result.rows[0];
  }
  try {
    const before = await read();
    assert.equal(Number(before.config_revision), 255, "Reread current revision before any update");
    assert.equal(hash(before.system_prompt), "b049b079f23d208f68d72b2e9e2f0228b7eae5621f9f9880e65cd8e231ffb77d");
    assert.equal(hash(JSON.stringify(before.preset_fields)), "c9ca62f8d7b8be7835c5c775b2d60c42a4bd6d9978e30a97874d75187c11e9d9");
    const fields = structuredClone(before.preset_fields);
    const style = fields.find(f => f.id === "animation_style");
    const notes = fields.find(f => f.id === "special_notes");
    assert.equal(style.options[0], "皮克斯式高能3D宠物科普动画");
    style.defaultValue = style.options[0] = "皮克斯式电影级 3D 角色动画";
    notes.placeholder = "可写性别、年龄、人物阶段、穿搭或场地。例：26 岁，刚入职，内搭换白色。其余按场景搭配。";
    const response = await fetch(origin + "/api/admin/agents", {
      method: "PUT", redirect: "error",
      headers: { Authorization: "Bearer " + admin, "x-admin-step-up": step, "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ agentId, expected_revision: 255, system_prompt: prompt, preset_fields: fields }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await response.json().catch(() => ({}));
    const after = await read();
    console.log(JSON.stringify({ http: response.status, code: /^[A-Z0-9_]+$/u.test(body.code || "") ? body.code : "",
      revision: after.config_revision, unchanged: after.unchanged === before.unchanged, digest: hash(after.system_prompt) }));
    assert.ok(response.ok && Number(after.config_revision) === 256);
    assert.equal(hash(after.system_prompt), expectedDigest);
    assert.deepEqual(after.preset_fields, fields);
    assert.equal(before.unchanged, after.unchanged);
  } finally {
    await client.end();
  }
}

applyLocalRevision().catch(error => {
  console.error("Check local readback before any further action", error.code || error.name);
  process.exitCode = 1;
});
