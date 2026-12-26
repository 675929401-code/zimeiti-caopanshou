import type { DirectorTurnContext } from './director-conversation-schema';

// An earlier V2 instruction allows incidental styling to be left blank.
// Keep the raw gateway receipt intact. Only an unbound first draft may use
// a continuity instruction in place of a blank, never a guessed appearance.
const styled = /@角色|脸|人像|人物图|人物参考|角色图|模特|真人|相貌|面容|发型|发色|短发|长发|造型|着装|穿着|穿搭|身穿|穿上|衣服|服装|上衣|外套|裙|衬[衣衫]|西装|制服|工装|围裙|裤|妆容|眼镜|服饰|(?:衣|装)扮|穿.{0,12}色|portrait|face|outfit|wardrobe|wearing|hairstyle|clothing/iu;

export function directorCastContinuity(raw: string, turn: DirectorTurnContext, brief: string): string {
  if (turn.outputProtocol !== 'director-script/v2' || turn.expectedScriptMessageId !== null ||
      raw.length > 100000 || !/"(?:appearance|wardrobe)"\s*:\s*"\s*"/u.test(raw) ||
      turn.references.some(r => r.sceneRole === 'character' || r.slot === 'character') ||
      turn.settings.sceneTask || Object.keys(turn.settings.selections).length || styled.test(brief)) return raw;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return raw; }
  const script = parsed?.script;
  if (parsed?.schema !== 'director-script/v2' || parsed.replyType !== 'script' ||
      !Array.isArray(script?.characters) || !Array.isArray(script.materials) ||
      !Array.isArray(script.factLedger)) return raw;
  // Ordinary image slots can also be face or clothing references.
  if (script.materials.some((m: unknown) => styled.test(JSON.stringify(m))) ||
      script.factLedger.some((f: unknown) => styled.test(JSON.stringify(f)))) return raw;
  let changed = false;
  for (const person of script.characters) {
    if (!person || typeof person !== 'object' || Array.isArray(person) ||
        typeof person.identity !== 'string' || !person.identity.trim() ||
        typeof person.continuity !== 'string' || !person.continuity.trim() ||
        styled.test(person.identity) || styled.test(person.continuity)) return raw;
    for (const key of ['appearance', 'wardrobe'] as const) {
      if (typeof person[key] !== 'string' || person[key].length > 1000) return raw;
      if (!person[key].trim()) {
        person[key] = key === 'appearance' ? '保持首次出镜时的相貌' : '沿用首次出镜的服装';
        changed = true;
      }
    }
  }
  return changed ? JSON.stringify(parsed) : raw;
}
