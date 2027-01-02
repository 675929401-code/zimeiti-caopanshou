import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { homeBrowserAssets } from './lib/home-browser-assets.mjs';

const write = process.argv[2] === '--sync';
if (process.argv.length !== (write ? 3 : 2)) throw Error('INVALID_HOME_ASSET_MODE');
const root = path.resolve(import.meta.dirname, '..');
const fixture = path.join(root, 'scripts/fixtures/release-browser-assets');
if (!fs.lstatSync(fixture).isDirectory() || fs.realpathSync(fixture) !== fixture) throw Error('UNSAFE_HOME_FIXTURE_ROOT');
const manifest = JSON.parse(fs.readFileSync(path.join(root,'deploy/manifests/public-assets.v1.json'), 'utf8'));
const entries = homeBrowserAssets(manifest);
const check = (file, expected) => {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || fs.realpathSync(file) !== file
      || info.size !== expected.bytes || createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== expected.sha256) {
    throw Error('HOME_ASSET_CONTENT_CHANGED ' + expected.path);
  }
};
let copied = 0;
for (const asset of entries) {
  const from = path.join(root, asset.path), to = path.join(root, asset.fixturePath);
  if (path.dirname(to) !== fixture) throw Error('INVALID_HOME_ASSET_PATH');
  if (write) {
    check(from, asset);
    if (!fs.existsSync(to)) { fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); copied++; }
  }
  check(to, asset);
}
console.log(JSON.stringify({ homeFiles: entries.length, copied, checked: true }));
