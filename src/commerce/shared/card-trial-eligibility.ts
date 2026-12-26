// The parent must be an unpublished candidate. A carried-over published card
// is read-only and only eligible while it is also in the active release.
export function canTrialCardVersion(
  version: {id?:unknown; status?:unknown; validation_result?:unknown; test_cases?:unknown},
  activeIds: readonly string[] | undefined
): boolean {
  const validation = version.validation_result as {contractTestsPassed?:unknown} | null;
  if (validation?.contractTestsPassed !== true) return false;
  if (version.status === 'pending_validation' || version.status === 'validated') return true;
  if (version.status !== 'published' || typeof version.id !== 'string' || !activeIds?.includes(version.id)) return false;
  const tests = version.test_cases;
  return Array.isArray(tests) && tests.length >= 3 && tests.every(test => test?.status === 'passed');
}
