import path from "node:path";

// A reviewed Git-only check can become a runtime input. Only its previous,
// reviewed bytes may be replaced during the transition into the new manifest.
export function reviewedPromotion(name, tracked, incoming, optional, config, digest) {
  return tracked.has(name) && incoming.has(name) && optional.has(name)
    && /^[a-f0-9]{64}$/u.test(digest) && config.reviewedSha256[name] === digest;
}

// New files ship by default. Only named, reviewed, local tools can stay on the
// work disk. Even these must ship if any retained input depends on them.
const manifest = "deploy/policies/local-development-files.v1.json";
const protectedCheck = /^scripts\/verify-(?:release|deploy|public-asset|runtime-data|recovery|rollback|migration|production|database|backup|admin-permission-coverage|security|payment|billing|stage|preflight|source)/u;
// Only fixed, dated review material can be archived. Product inputs, migration
// contracts and current operating instructions stay in the source snapshot.
function datedReview(name) {
  return /^docs\/[^/]*(清单|修复|验收|报告|回归|排查|对标|记录|备忘录|分析|测试|差距|待办|gap-matrix)[^/]*-2026-(08|09|10)-\d\d\.(md|json)$/u.test(name)
    && !/部署|演练|回退|安全|服务器|支付|备份|生产|凭据|发布|运维|协议|权限|数据库|规则|契约|提示词|指令|治理|计费/u.test(name);
}
function permitted(name) {
  return typeof name === "string" && name === path.posix.normalize(name) && !name.includes("\\")
    && !protectedCheck.test(name) && (
      /^scripts\/verify-[\w.-]+\.(?:[cm]?js|[cm]?ts|tsx)$/u.test(name)
      || datedReview(name)
      || /^docs\/带货Agent镜像融合-20260925\/[^/]+\.(?:json|md)$/u.test(name)
      || /^docs\/带货Agent源码镜像融合-新窗口启动文件-2026-09-25\.md$/u.test(name)
      || /^scripts\/run-voiceover-cinematic-[\w-]+\.ts$/u.test(name)
      || /^scripts\/build-maolong-[\w-]+\.(?:mjs|ps1)$/u.test(name)
      || /^scripts\/publishing-(?:(?:cash|studio)-local-migration|studio-sql-repair)\.mjs$/u.test(name)
      || /^scripts\/manifests\/publishing-studio-143-baseline\.json$/u.test(name)
    );
}

export function localDevelopmentSet(config, data) {
  if (config !== manifest || data?.schemaVersion !== 1 || !Array.isArray(data.paths)
      || data.paths.length > 4096 || !data.paths.every(permitted)
      || new Set(data.paths).size !== data.paths.length) throw Error("invalid local development manifest");
  const reviewed = data.reviewedSha256;
  if (!reviewed || typeof reviewed !== "object" || Array.isArray(reviewed)
    || Object.keys(reviewed).length !== data.paths.length
    || !data.paths.every(name => Object.hasOwn(reviewed, name) && /^[a-f0-9]{64}$/u.test(reviewed[name]))) {
    throw Error("missing or invalid reviewed development file digest");
  }
  const index = new Map();
  const literalNames = new Map();
  for (const name of data.paths) {
    const file = path.posix.basename(name);
    if (datedReview(name)) {
      literalNames.set(file, name);
      literalNames.set(encodeURIComponent(file), name);
    }
    const keys = [file];
    if (/\.[cm]?[jt]sx?$/u.test(file)) keys.push(file.replace(/\.[^.]+$/u, ""), file.replace(/\.tsx?$/u, ".js"));
    for (const key of keys) {
      const targets = index.get(key) ?? new Set();
      targets.add(name);
      index.set(key, targets);
    }
  }
  const dependencies = new Map();
  const optional = new Set(data.paths);
  return {
    optional,
    observe(name, bytes) {
      if (name === manifest || !/\.(?:[cm]?[jt]sx?|json|ya?ml|ps1|sh|md|txt|sql|toml|conf|html|css|py|cmd)$/iu.test(name)) return;
      // Include quoted arguments, package scripts, YAML, imports, paths assembled
      // with path.join and escaped Windows separators. Traverse cycles once.
      const hits = new Set();
      const body = bytes.toString("utf8").replaceAll("\\", "/");
      // Markdown and encoded links can contain punctuation outside the token grammar.
      if (body.includes("2026-")) for (const [literal, target] of literalNames) {
        if (body.includes(literal)) hits.add(target);
      }
      for (const token of body.matchAll(/[\p{L}\p{N}_.-]{8,}/gu)) {
        const candidates = index.get(token[0]);
        if (candidates) for (const dep of candidates) hits.add(dep);
      }
      if (hits.size) dependencies.set(name, hits);
    },
    partition(files, required, failures) {
      const available = new Set(files.map(file => file.path));
      if (!available.has(manifest)) failures.push("local development manifest missing from release");
      const keep = new Set([...available].filter(name => !optional.has(name)));
      // A past review applies to those exact canonical bytes only. Promote a
      // modified tool and its dependencies before computing the build identity.
      const changed = files.filter(f => optional.has(f.path) && f.sha256 !== reviewed[f.path]);
      for (const file of changed) keep.add(file.path);
      for (const name of required) keep.add(name);
      for (const name of keep) {
        if (!available.has(name)) failures.push("missing release dependency: " + name);
        for (const dep of dependencies.get(name) ?? []) keep.add(dep);
      }
      const retained = files.filter(file => keep.has(file.path));
      const local = files.filter(file => !keep.has(file.path));
      return {
        retained,
        stats: {
          files: local.length, bytes: local.reduce((sum, file) => sum + file.bytes, 0),
          changedSinceReview: changed.map(f => f.path),
          includedDependencies: retained.filter(file => optional.has(file.path)).map(file => file.path),
        },
      };
    },
  };
}
