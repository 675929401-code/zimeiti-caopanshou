#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const pageFile = /^(src\/app|voice-platform\/src\/app)\/((?:[^/]+\/)*)page\.(?:jsx?|tsx?|mdx)$/u;
const apiFile = /^(?:src\/app|voice-platform\/src\/app)\/api\/(?:[^/]+\/)*route\.(?:jsx?|tsx?)$/u;
const migrationFile = /^(?:supabase\/migrations|voice-platform\/prisma\/migrations)\/.+\.sql$/u;
const allowedAudiences = new Set(['visitor', 'member', 'admin', 'partner']);
const dependencyKeys = ['apis', 'assets', 'configuration', 'environment', 'migrations', 'storage'];

function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

function git(args, options = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options,
  });
}

function trackedFiles(revision) {
  const entries = new Map();
  for (const record of git(['ls-tree', '-r', '-z', '--full-tree', revision]).split('\0')) {
    const match = /^(100644|100755) blob ([a-f0-9]+)\t(.+)$/su.exec(record);
    if (match) entries.set(match[3], match[2]);
  }
  return entries;
}

function pageRoute(file) {
  const match = pageFile.exec(file);
  if (!match) return null;
  const [, app, directory] = match;
  const segments = directory.split('/').filter(Boolean);
  if (segments.some(segment => /^[@_]/u.test(segment) || /^\((?:\.|\.\.|\.\.\.)\)/u.test(segment))) return null;
  const route = '/' + segments.filter(segment => !/^\([^/]+\)$/u.test(segment)).join('/');
  return { app, route, directory: file.slice(0, file.lastIndexOf('/')) };
}

function matchesRoute(template, route) {
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/u.test(route) || (route.length > 1 && route.endsWith('/'))) return false;
  if (template === '/') return route === '/';
  const expected = template.split('/').slice(1);
  const concrete = route.split('/').slice(1).filter(Boolean);
  for (const [index, part] of expected.entries()) {
    if (index === expected.length - 1 && /^\[\[\.\.\.[^\]]+\]\]$/u.test(part)) return true;
    if (index === expected.length - 1 && /^\[\.\.\.[^\]]+\]$/u.test(part)) return index < concrete.length;
    if (!concrete[index] || (!/^\[[^\]]+\]$/u.test(part) && part !== concrete[index])) return false;
  }
  return expected.length === concrete.length;
}

function sameKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function uniqueStrings(items) {
  return Array.isArray(items) && items.every(value => typeof value === 'string' && value.length > 0)
    && items.length === new Set(items).size;
}

function trackedReference(files, reference) {
  check(typeof reference === 'string' && /^[\p{L}\p{N}./_@()[\] -]+$/u.test(reference)
    && !reference.startsWith('/') && !reference.split('/').some(segment => ['', '..', '.'].includes(segment)), '须填写仓库相对文件路径');
  check(files.has(reference), '引用不存在或不是普通文件 ' + reference);
  return files.get(reference);
}

function readBlob(files, file) {
  return git(['cat-file', 'blob', trackedReference(files, file)], { maxBuffer: 1024 * 1024 });
}

function readJson(text) {
  try { return JSON.parse(text); } catch { throw new Error('页面交接声明或环境合同不是有效 JSON'); }
}

function allowedEnvNames(files) {
  const contract = readJson(readBlob(files, 'deploy/policies/engineering-environment.v1.json'));
  check(uniqueStrings(contract.configurationNameSources), '环境变量模板未定义');
  return new Set(contract.configurationNameSources.flatMap(file =>
    [...readBlob(files, file).matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gmu)].map(match => match[1])));
}

function validatePage({ entry, descriptor, files, plannedRoutes, environmentNames }) {
  check(sameKeys(descriptor, ['schemaVersion', 'route', 'audiences', 'navigation', 'dependencies'])
    && descriptor.schemaVersion === 1, '声明字段不完整');
  check(typeof descriptor.route === 'string' && matchesRoute(entry.route, descriptor.route), '验收地址与页面文件不符');
  check(plannedRoutes.includes(descriptor.route), '发布范围缺少验收地址 ' + descriptor.route);
  check(uniqueStrings(descriptor.audiences) && descriptor.audiences.length > 0
    && descriptor.audiences.every(role => allowedAudiences.has(role)), '须列出可访问角色 visitor/member/admin/partner');
  const nav = descriptor.navigation;
  check(sameKeys(nav, ['mode', 'from', 'source']) && ['sidebar', 'contextual', 'direct'].includes(nav.mode), '导航声明无效');
  if (nav.mode === 'direct') {
    check(nav.from === null && nav.source === null, '直接访问的页面应将导航来源设为 null');
  } else {
    check(typeof nav.from === 'string' && plannedRoutes.includes(nav.from), '导航起点也须列入验收范围');
    trackedReference(files, nav.source);
  }

  const dependencies = descriptor.dependencies;
  check(sameKeys(dependencies, dependencyKeys), '须声明接口、素材、配置、环境变量、迁移和存储依赖');
  for (const key of dependencyKeys) {
    check(uniqueStrings(dependencies[key]), '依赖列表无效 ' + key);
    for (const reference of dependencies[key]) {
      if (key === 'environment') {
        check(/^[A-Z][A-Z0-9_]*$/u.test(reference), '环境依赖只填写变量名称');
        check(environmentNames().has(reference), '环境模板缺少变量 ' + reference);
      } else {
        trackedReference(files, reference);
        if (key === 'apis') check(apiFile.test(reference), '接口依赖须指向实际 route 文件 ' + reference);
        if (key === 'migrations') check(migrationFile.test(reference), '迁移依赖须指向实际 SQL ' + reference);
      }
    }
  }
  return { route: descriptor.route, audiences: descriptor.audiences, navigation: nav.mode };
}

function verify(scope) {
  const { kind, base, head } = scope.input ?? {};
  check(kind === 'git-range' && [base, head].every(value => typeof value === 'string' && /^[a-f0-9]{40}$/u.test(value)), '须使用已核验的 Git 提交范围');
  const plannedRoutes = scope.browserAcceptance?.requiredRoutes;
  check(uniqueStrings(plannedRoutes), '缺少已核验的浏览器验收范围');
  check(git(['rev-parse', '--verify', head + '^{commit}']).trim() === head, '候选提交无效');
  check(git(['rev-parse', '--verify', base + '^{commit}']).trim() === base, '基线提交无效');
  const files = trackedFiles(head);
  const existing = new Set([...trackedFiles(base).keys()].map(pageRoute).filter(Boolean).map(entry => entry.app + '|' + entry.route));
  const pages = [];
  const errors = [];
  let envNames;
  for (const file of files.keys()) {
    const entry = pageRoute(file);
    if (!entry || existing.has(entry.app + '|' + entry.route)) continue;
    const manifest = path.posix.join(entry.directory, 'release-handoff.json');
    try {
      const descriptor = readJson(readBlob(files, manifest));
      pages.push({ file, manifest, ...validatePage({
        entry, descriptor, files, plannedRoutes, environmentNames: () => envNames ??= allowedEnvNames(files),
      }) });
    } catch (error) {
      errors.push({ file, manifest, detail: error.message || '页面声明不可读取' });
    }
  }
  return { ok: errors.length === 0, base, head, pages, errors };
}

try {
  check(process.argv.length === 3, '用法 node scripts/verify-new-page-handoff.mjs <已核验的发布范围 JSON>');
  const result = verify(readJson(fs.readFileSync(process.argv[2], 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  console.error('NEW_PAGE_HANDOFF_FAILED ' + error.message);
  process.exitCode = 1;
}
