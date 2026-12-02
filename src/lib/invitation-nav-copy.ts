export const INVITATION_NAV_MAX_CHARACTERS = 6;
export const INVITATION_NAV_COPY_FIELDS = ["title", "firstLine", "secondLine"] as const;
export type InvitationNavCopy = Record<(typeof INVITATION_NAV_COPY_FIELDS)[number], string>;

export const DEFAULT_INVITATION_NAV_COPY: InvitationNavCopy = {
  title: "邀请有你",
  firstLine: "一起创作",
  secondLine: "分享有礼",
};

export const INVITATION_NAV_COPY_RULE = "邀请入口每行最多 6 个字符，文案须为单行。";

const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });

export function invitationNavCopyLength(value: string) {
  return Array.from(segmenter.segment(value.trim())).length;
}

export function isInvitationNavCopy(value: unknown): value is InvitationNavCopy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const draft = value as Partial<Record<keyof InvitationNavCopy, unknown>>;
  return INVITATION_NAV_COPY_FIELDS.every(field => {
    const text = draft[field];
    return typeof text === "string" && text.length <= 256
      && !/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u.test(text)
      && invitationNavCopyLength(text) <= INVITATION_NAV_MAX_CHARACTERS;
  });
}
