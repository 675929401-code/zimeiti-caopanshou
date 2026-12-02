export const INVITATION_LEDGER_FILTERS = ["all", "pending", "inactive", "active", "completed", "anomaly"] as const;
export type InvitationLedgerFilter = (typeof INVITATION_LEDGER_FILTERS)[number];

type MemberIdentity = {
  display_name?: string | null;
  username?: string | null;
  phone?: string | null;
  email?: string | null;
};

type InvitationLedgerRecord = {
  inviter_id: string | null;
  invitee_id: string | null;
  invitation_code: string | null;
  inviter: MemberIdentity;
  invitee: MemberIdentity;
  invitee_activated: boolean;
  risk_status?: string | null;
  reward_network_blocked?: boolean;
  workflow: { pendingActions: readonly string[]; completed: boolean };
};

export function filterInvitationLedger<T extends InvitationLedgerRecord>(
  records: readonly T[],
  { memberId, query, filter, canManagePackages }: {
    memberId: string;
    query: string;
    filter: InvitationLedgerFilter;
    canManagePackages: boolean;
  },
): T[] {
  const needle = query.trim().toLowerCase();
  return records.filter(record => {
    if (memberId && record.inviter_id !== memberId && record.invitee_id !== memberId) return false;
    if (filter === "active" && !record.invitee_activated) return false;
    if (filter === "inactive" && record.invitee_activated) return false;
    if (filter === "completed" && !record.workflow.completed) return false;
    if (filter === "anomaly" && !record.reward_network_blocked && record.risk_status !== "review" && record.risk_status !== "blocked") return false;
    if (filter === "pending" && !record.workflow.pendingActions.some(action => canManagePackages || action !== "invitee_package")) return false;
    if (!needle) return true;
    const { inviter, invitee } = record;
    return [record.invitation_code, record.inviter_id, record.invitee_id,
      inviter.display_name, inviter.username, inviter.phone, inviter.email,
      invitee.display_name, invitee.username, invitee.phone, invitee.email,
    ].some(value => (value || "").toLowerCase().includes(needle));
  });
}
