// The browser job has a clean checkout. Its public overlay must contain the
// actual home gallery and avatar bytes selected by the candidate, including
// variants that a carousel can request after the first paint.
export function homeBrowserAssets(manifest) {
  const wanted = /^(?:public\/official-home\/cases-v1\/[a-z0-9_-]+|public\/avatars\/(?:cute-semantic|roles-v1)\/[a-z0-9_-]+|public\/avatars\/optimized\/ip-positioning-v1-256)\.(webp|jpg|png)$/u;
  // Full-screen originals are opened only on an explicit visitor action.
  // Keep the launch bundle to preview frames, posters, thumbnails and avatars.
  const entries = manifest.files.filter(row => wanted.test(row.path)
    && !/\/cases-v1\/[a-z0-9_-]+-(?:full|[0-9]+)\.webp$/u.test(row.path));
  const seen = new Set();
  for (const row of entries) {
    if (seen.has(row.path) || !/^[a-f0-9]{64}$/u.test(row.sha256) ||
        !Number.isSafeInteger(row.bytes) || row.bytes < 1) throw Error('HOME_ASSET_METADATA_INVALID');
    seen.add(row.path);
  }
  for (const prefix of ['public/official-home/cases-v1/', 'public/avatars/cute-semantic/', 'public/avatars/roles-v1/', 'public/avatars/optimized/ip-positioning-v1-256.']) {
    if (!entries.some(x => x.path.startsWith(prefix))) throw Error('HOME_ASSET_GROUP_MISSING');
  }
  return entries.map(({path, bytes, sha256}) => {
    const ext = path.split('.').at(-1);
    return { path, urlPath: path.slice(6), bytes, sha256,
      contentType: 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
      fixturePath: 'scripts/fixtures/release-browser-assets/home-' + sha256 + '.' + ext };
  });
}
