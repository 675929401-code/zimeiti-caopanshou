export function spokenUnits(value: string) {
  const body = value.replace(/^[^：:\n]{0,40}[：:]\s*/u, '').trim();
  const han = body.match(/[\u3400-\u9fff]/gu)?.length || 0;
  const words = body.replace(/[\u3400-\u9fff]/gu, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/gu)?.length || 0;
  return han + words;
}

export function spokenUnitLimit(seconds: number) {
  return Math.max(1, Math.floor(seconds * 5));
}
