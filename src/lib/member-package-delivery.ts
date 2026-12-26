export function memberPackageLevel(template: { key: string; membershipStatus: string }) {
  if (template.membershipStatus === "trial") return 1;
  return template.key === "super_vip" ? 3 : 2;
}

export function fixedMemberPackageStatus(key: string) {
  if (key === "trial_member") return "trial";
  if (key === "formal_member" || key === "super_vip") return "active";
  return null;
}

export function effectiveMemberStatus(status: string | null | undefined, expiresAt: string | null | undefined, now = Date.now()) {
  if ((status === "active" || status === "trial") && expiresAt && !(Date.parse(expiresAt) > now)) return "expired";
  return status || "inactive";
}

export type CurrentMembership = {
  status: "registered" | "trial" | "formal" | "vip" | "expired" | "staff" | "unverified";
  profileKey: string | null;
  packageName: string | null;
  expiresAt: string | null;
};
