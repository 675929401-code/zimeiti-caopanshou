export const DIRECTOR_LANGUAGES = ['中文', '英文', '泰国', '马来西亚', '巴西', '不限'] as const;
export const DIRECTOR_SCRIPT_MIN = 4;
export const DIRECTOR_SCRIPT_MAX = 90;
export const DIRECTOR_SCRIPT_DEFAULT = 15;

export function directorDurationLimits(rules?:{min?:number;max?:number}){
  const min=Math.max(DIRECTOR_SCRIPT_MIN,Math.ceil(rules?.min??DIRECTOR_SCRIPT_MIN));
  const max=Math.min(DIRECTOR_SCRIPT_MAX,Math.floor(rules?.max??DIRECTOR_SCRIPT_MAX));
  // A malformed publication must not break the whole workspace. The server
  // still validates against the published field and rejects incompatible limits.
  if(!Number.isFinite(min)||!Number.isFinite(max)||min>max)return {min:DIRECTOR_SCRIPT_MIN,max:DIRECTOR_SCRIPT_MAX};
  return {min,max};
}

export function restoreDirectorDuration(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DIRECTOR_SCRIPT_DEFAULT;
  return Math.min(DIRECTOR_SCRIPT_MAX, Math.max(DIRECTOR_SCRIPT_MIN, Math.round(value)));
}
