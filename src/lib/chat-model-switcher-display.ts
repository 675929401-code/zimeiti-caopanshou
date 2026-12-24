import type { ChatModelGroup, ChatModelOption } from "./chat-model-catalog";

function flagshipOptions(group: ChatModelGroup): ChatModelOption[] {
  const gpt = group.brand === "gpt";
  const versionPattern = gpt
    ? /^GPT[ -]+(\d+)(?:[.-](\d+))?(?:[ -]+(Astra|Sol|Terra|Luna|Pro))?(?=\s|$)/iu
    : /^Claude[ -]+(Opus|Sonnet|Haiku|Fable|Mythos)[ -]+(\d+)[.-](\d+)(?=\s|$)/iu;
  const unique = new Set<string>();
  const eligible = group.models.flatMap(model => {
    const match = versionPattern.exec(model.label);
    if (!match) return [];
    const major = Number(gpt ? match[1] : match[2]);
    const minor = Number((gpt ? match[2] : match[3]) || 0);
    const tier = (gpt ? match[3] : match[1])?.toLowerCase() || "";
    if (gpt ? major < 6 : major < 5 || (major === 5 && minor < 5)) return [];
    const familyVersion = `${major}.${minor}:${tier}`;
    if (unique.has(familyVersion)) return [];
    unique.add(familyVersion);
    return [{ model, major, minor }];
  }).sort((a, b) => b.major - a.major || b.minor - a.minor);

  if (!gpt) return eligible.slice(0, 4).map(entry => entry.model);
  const preferred = eligible.filter(entry => entry.major > 6 || entry.minor >= 2);
  return (preferred.length >= 3 ? preferred.slice(0, 4) : eligible.slice(0, 3)).map(entry => entry.model);
}

function deepSeekOptions(models: readonly ChatModelOption[]): ChatModelOption[] {
  const newest = new Map<string, { major: number; minor: number; model: ChatModelOption }>();
  for (const model of models) {
    const version = /^DeepSeek[\s_-]+v?(\d+)(?:[._-](\d+))?[\s_-]+(Flash|Pro)(?:\s*[（(][^（）()]*[）)])*$/iu.exec(model.label);
    if (!version) continue;
    const major = Number(version[1]);
    const minor = Number(version[2] || 0);
    const tier = version[3].toLowerCase();
    const previous = newest.get(tier);
    if (!previous || major > previous.major || (major === previous.major && minor > previous.minor)) {
      newest.set(tier, { major, minor, model });
    }
  }
  const flash = newest.get("flash");
  const pro = newest.get("pro");
  return [flash?.model, pro?.model].filter((model): model is ChatModelOption => Boolean(model));
}

/** Menu presentation only. The complete catalog still owns persisted choices,
 * current-model labels and submission IDs, including existing older selections.
 */
export function chatModelSwitcherDisplayGroups(groups: readonly ChatModelGroup[]): ChatModelGroup[] {
  return groups.map(group => ({
    ...group,
    models: group.brand === "deepseek" ? deepSeekOptions(group.models) : flagshipOptions(group),
  }))
    .filter(group => group.models.length > 0);
}
