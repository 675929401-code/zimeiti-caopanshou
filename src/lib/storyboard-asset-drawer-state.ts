export type DrawerAssetMetadata = { name: string; tags?: string[]; customCategory?: string };

export function parseDrawerAssetMetadata(name: string, tagsText: string, customCategory: string): DrawerAssetMetadata {
  const tags = [...new Set(tagsText.split(/[,，]/u).map(tag => tag.trim()).filter(Boolean))];
  if (!name.trim() || name.trim().length > 120) throw new Error('资产名称不能为空，且最多120字。');
  if (tags.length > 12 || tags.some(tag => tag.length > 32) || customCategory.trim().length > 40) throw new Error('标签最多12个、每个32字；自定义分类最多40字。');
  return { name: name.trim(), tags, customCategory: customCategory.trim() };
}

/** Summarize actual returned receipts, never infer that omitted cards were submitted. */
export function summarizeDrawerAssetBatch(total: number, results: Array<{ previewUrl?: string } | null>) {
  const submitted = Math.min(total, results.length);
  const succeeded = results.slice(0, submitted).filter(result => Boolean(result?.previewUrl)).length;
  return { succeeded, unresolved: submitted - succeeded, unsubmitted: Math.max(0, total - submitted) };
}

const searchKey = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[\s·,，、]+/gu, '');
const categoryNames: Record<string, string> = { character: '人物', pet: '宠物', prop: '物品', environment: '场景' };

export function drawerAssetMatchesSearch(asset: DrawerAssetMetadata & { prompt?: string; role?: string }, query: string): boolean {
  if (!query.trim()) return true;
  const facets = [asset.name, categoryNames[asset.role || ''] || '', asset.customCategory || '', ...(asset.tags || [])].map(searchKey).filter(Boolean);
  const prompt = searchKey(asset.prompt || '');
  // A compact Chinese query may combine category and tags in either order.
  return query.split(/[\s,，、]+/u).every(part => {
    const term = searchKey(part);
    if (!term || prompt.includes(term) || facets.some(field => field.includes(term))) return true;
    // A name may contain one of the terms, e.g. 清爽白衬衫 + 男性.
    // Match complete Chinese words of at least two characters, never isolated letters.
    if (term.length > 32 || !/^[\p{Script=Han}]+$/u.test(term)) return false;
    const ends = new Set([0]);
    for (const start of ends) {
      for (let end = start + 2; end <= term.length; end++) {
        const word = term.slice(start, end);
        if (!facets.some(field => field.includes(word))) break;
        if (end === term.length) return true;
        ends.add(end);
      }
    }
    return false;
  });
}

export function visualAssetCaption(asset: DrawerAssetMetadata & { role: string }): string {
  const labels = [asset.customCategory, ...(asset.tags || [])].filter((label): label is string =>
    Boolean(label && label.length <= 10 && !asset.name.includes(label)
      && !['亚洲青年', '3D动画', '皮克斯风格', '男主', '女主', '人物', '宠物', '狗', '猫', '犬类', '女装', '男装', '男性', '女性', '时尚', '基础款', '无配件', '阳光'].includes(label)));
  const unique = [...new Set(labels)];
  if (asset.role === 'character') {
    const hair = unique.find(label => /发$|马尾|辫|发髻|丸子头|编发/u.test(label));
    if (hair) return [hair, unique.find(label => label !== hair)].filter(Boolean).join(' · ');
  }
  return unique.slice(0, 2).join(' · ') || categoryNames[asset.role] || '参考图';
}
