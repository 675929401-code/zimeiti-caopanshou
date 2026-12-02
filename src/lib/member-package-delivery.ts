export function memberPackageLevel(template: { key: string; membershipStatus: string }) {
  if (template.membershipStatus === "trial") return 1;
  return template.key === "super_vip" ? 3 : 2;
}

export type CurrentMembership = {
  status: "registered" | "trial" | "formal" | "vip" | "expired";
  profileKey: string | null;
  packageName: string | null;
  expiresAt: string | null;
};
