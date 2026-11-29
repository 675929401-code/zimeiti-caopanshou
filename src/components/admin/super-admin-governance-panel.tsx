"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminPermissionDialog } from "./admin-permission-dialog";
import { AdminAuthorizationStatus } from "./admin-authorization-status";
import { AdminGovernanceAuditTable } from "./admin-governance-audit-table";
import {
  ChevronRight,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import {
  canAccessAdminTab,
  type AdminAccessClientState,
  type AdminPermissionDefinition,
} from "@/lib/admin-governance";
import {
  ADMIN_CORE_TECH_PERMISSION_KEYS,
  ADMIN_JOB_TEMPLATES,
  ADMIN_OWNER_ONLY_PERMISSION_KEYS,
  ADMIN_PERMISSION_DEPENDENCIES,
  normalizeDelegableAdminPermissionKeys,
  visibleAdminPermissionSurfaces,
} from "@/lib/admin-permission-design";
import { buildHomeLoginPath } from "@/lib/admin-entry";
import { useAdminStepUpReady } from "@/components/admin/admin-sensitive-unlock-control";

type AdministratorRow = {
  user_id: string;
  admin_level: "super_admin" | "admin";
  permission_keys: string[];
  revision: number;
  checksum: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  user: {
    id: string;
    username: string;
    display_name: string;
    phone?: string | null;
    email?: string | null;
    is_active: boolean;
    status?: string | null;
    last_sign_in_at?: string | null;
    created_at?: string | null;
  } | null;
};

type GovernanceAudit = {
  id: string;
  actor_id?: string | null;
  actor_level?: string | null;
  target_user_id?: string | null;
  permission_key?: string | null;
  action: string;
  result: string;
  reason_code?: string | null;
  request_ip?: string | null;
  created_at: string;
};

type RegisteredMemberCandidate = {
  id: string;
  username: string;
  display_name: string;
  phone?: string | null;
  email?: string | null;
  role: string;
  is_active: boolean;
  status: string;
  member_status: string;
  last_sign_in_at?: string | null;
  created_at?: string | null;
  has_password: boolean;
  eligible: boolean;
};

export type GovernancePayload = {
  administrators: AdministratorRow[];
  candidates: RegisteredMemberCandidate[];
  audit: GovernanceAudit[];
  health: {
    healthy: boolean;
    active_super_count: number;
    missing_profile_count: number;
    invalid_checksum_count: number;
    noncanonical_profile_count: number;
    orphan_profile_count: number;
    expired_session_count: number;
    catalog_invalid_dependency_count: number;
    catalog_cycle_count: number;
  };
  catalog: AdminPermissionDefinition[];
  catalogCoverage: {
    healthy: boolean;
    codeCount: number;
    databaseCount: number;
    missingCount: number;
    inactiveCount: number;
    unknownCount: number;
    contractMismatchCount: number;
    codeContractMismatchCount: number;
    fieldMismatchCounts: Record<string, number>;
    affectedPermissions?: { label: string; fields: string[] }[];
  };
};

const ACTION_LABELS: Record<string, string> = {
  super_admin_bootstrap: "建立超级管理员",
  admin_account_create: "新增管理员",
  admin_account_promote: "授权已注册会员为管理员",
  admin_account_update: "修改管理员资料",
  admin_permissions_update: "调整管理员权限",
  admin_infrastructure_grants_restricted: "收口核心运维权限",
  admin_permission_policy_v2_migration: "升级权限策略",
  admin_step_up_unlock: "敏感操作解锁",
  admin_step_up_lock: "主动锁定",
  management_password_generate: "生成管理密码",
  management_password_verify: "核对当前管理密码",
  management_password_set: "设置管理密码",
  management_password_change: "修改管理密码",
  management_password_remove: "移除管理密码",
};

function formatDate(value?: string | null) {
  if (!value) return "暂无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date).replaceAll("/", "-");
}

function permissionGroups(catalog: readonly AdminPermissionDefinition[]) {
  const groups = new Map<string, AdminPermissionDefinition[]>();
  for (const permission of catalog) {
    const current = groups.get(permission.group) || [];
    current.push(permission);
    groups.set(permission.group, current);
  }
  return Array.from(groups.entries());
}

function permissionDependencyKeys(permissionKeys: readonly string[]) {
  const selected = new Set(normalizeDelegableAdminPermissionKeys(permissionKeys));
  const dependencies = new Set<string>();
  const visit = (permissionKey: string, trail: Set<string>) => {
    if (trail.has(permissionKey)) return;
    const nextTrail = new Set(trail).add(permissionKey);
    for (const dependency of ADMIN_PERMISSION_DEPENDENCIES[permissionKey] || []) {
      if (!selected.has(dependency)) continue;
      dependencies.add(dependency);
      visit(dependency, nextTrail);
    }
  };
  for (const permissionKey of selected) visit(permissionKey, new Set());
  return dependencies;
}

function permissionDependents(permissionKeys: readonly string[], dependencyKey: string) {
  const selected = new Set(normalizeDelegableAdminPermissionKeys(permissionKeys));
  return [...selected].filter((permissionKey) => {
    const pending = [...(ADMIN_PERMISSION_DEPENDENCIES[permissionKey] || [])];
    const visited = new Set<string>();
    while (pending.length > 0) {
      const candidate = pending.shift();
      if (!candidate || visited.has(candidate)) continue;
      if (candidate === dependencyKey) return true;
      visited.add(candidate);
      pending.push(...(ADMIN_PERMISSION_DEPENDENCIES[candidate] || []));
    }
    return false;
  });
}

function samePermissionKeys(left: readonly string[], right: readonly string[]) {
  const normalizedLeft = normalizeDelegableAdminPermissionKeys(left);
  const normalizedRight = normalizeDelegableAdminPermissionKeys(right);
  return normalizedLeft.length === normalizedRight.length
    && normalizedLeft.every((permissionKey, index) => permissionKey === normalizedRight[index]);
}

export function filterAdminPermissionCatalog(
  catalog: readonly AdminPermissionDefinition[],
  search: string,
  groupFilter: string,
) {
  const query = search.trim().toLowerCase();
  return catalog.filter((permission) => {
    if (groupFilter && permission.group !== groupFilter) return false;
    if (!query) return true;
    return [permission.label, permission.description, permission.group, permission.key]
      .some((value) => value.toLowerCase().includes(query));
  });
}

function PermissionCatalogMatrix({
  catalog,
  selectedKeys,
  search,
  groupFilter,
  onSearchChange,
  onGroupFilterChange,
  onToggle,
  testIdPrefix,
}: {
  catalog: readonly AdminPermissionDefinition[];
  selectedKeys: readonly string[];
  search: string;
  groupFilter: string;
  onSearchChange: (value: string) => void;
  onGroupFilterChange: (value: string) => void;
  onToggle: (permissionKey: string) => void;
  testIdPrefix: string;
}) {
  const groupOptions = permissionGroups(catalog).map(([group]) => group);
  const visibleCatalog = filterAdminPermissionCatalog(catalog, search, groupFilter);
  const selected = new Set(selectedKeys);
  const dependencies = permissionDependencyKeys(selectedKeys);

  return (
    <div data-testid={`${testIdPrefix}-catalog`}>
      <div className="sticky top-0 z-10 mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 bg-[var(--card)] pb-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
        <label className="relative block">
          <span className="sr-only">搜索权限</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2b3]" />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索权限"
            className="h-10 w-full rounded-xl border border-[#d0d5dd] bg-white pl-10 pr-3 text-sm outline-none focus:border-[#079455]"
            data-testid={`${testIdPrefix}-search`}
          />
        </label>
        <label>
          <span className="sr-only">按权限分组筛选</span>
          <select
            value={groupFilter}
            onChange={(event) => onGroupFilterChange(event.target.value)}
            className="h-10 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm text-[#344054] outline-none focus:border-[#079455]"
            data-testid={`${testIdPrefix}-group-filter`}
          >
            <option value="">全部分组</option>
            {groupOptions.map((group) => <option key={group} value={group}>{group}</option>)}
          </select>
        </label>
        <p className="hidden whitespace-nowrap text-xs text-[var(--muted-foreground)] sm:block">显示 {visibleCatalog.length} / {catalog.length}</p>
      </div>

      {visibleCatalog.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#d0d5dd] bg-[#f9fafb] p-6 text-center text-sm text-[#667085]">没有匹配的权限</div>
      ) : (
        <div className="space-y-4">
          {permissionGroups(visibleCatalog).map(([group, permissions]) => (
            <div key={group}>
              <p className="mb-2 text-xs font-black text-[#475467]">{group} · {permissions.length}</p>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {permissions.map((permission) => {
                  const checked = selected.has(permission.key);
                  const dependency = dependencies.has(permission.key);
                  return (
                    <label key={permission.key} data-permission-key={permission.key}
                      className="flex cursor-pointer items-start gap-2 border-b border-[var(--border)] px-1 py-2 text-sm">
                      <input type="checkbox" checked={checked} onChange={() => onToggle(permission.key)}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--primary)]" />
                      <span className="min-w-0"><span className="font-medium">{permission.label}</span>
                        <span className="ml-2 text-xs text-[var(--muted-foreground)]">{dependency ? "关联权限" : permission.stepUpRequired ? "需验证" : ""}</span>
                        <span className="block text-xs leading-5 text-[var(--muted-foreground)]">{permission.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SuperAdminGovernancePanel({
  token,
  state,
  navigationTabs,
  onRequestUnlock,
  onAccessChanged,
}: {
  token: string;
  state: AdminAccessClientState;
  navigationTabs?: readonly { id: string; label: string }[];
  onRequestUnlock: () => void;
  onAccessChanged: () => Promise<void> | void;
}) {
  const [section, setSection] = useState<"accounts" | "audit" | "settings">("accounts");
  const [auditFocus, setAuditFocus] = useState<{ targetId?: string; result?: string }>({});
  const [editingPermissions, setEditingPermissions] = useState(false);
  const [createStep, setCreateStep] = useState<"account" | "permissions">("account");
  const [showPermissionReview, setShowPermissionReview] = useState(false);
  const [changeReason, setChangeReason] = useState("");
  const [payload, setPayload] = useState<GovernancePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [permissionDraft, setPermissionDraft] = useState<string[]>([]);
  const [permissionSearch, setPermissionSearch] = useState("");
  const [permissionGroupFilter, setPermissionGroupFilter] = useState("");
  const [coreGrantConfirmation, setCoreGrantConfirmation] = useState("");
  const [activeDraft, setActiveDraft] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [createMode, setCreateMode] = useState<"promote" | "create">("promote");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [createPermissionSearch, setCreatePermissionSearch] = useState("");
  const [createPermissionGroupFilter, setCreatePermissionGroupFilter] = useState("");
  const [createCoreGrantConfirmation, setCreateCoreGrantConfirmation] = useState("");
  const [showAccountEditor, setShowAccountEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createForm, setCreateForm] = useState({ username: "", displayName: "", phone: "", email: "", password: "", permissionKeys: [] as string[] });
  const [accountForm, setAccountForm] = useState({ displayName: "", phone: "", email: "", newPassword: "" });
  const [managementForm, setManagementForm] = useState({ action: (state.managementPasswordSet ? "change" : "set") as "generate" | "set" | "change" | "remove", currentPassword: "", newPassword: "" });
  const [maintenanceReason, setMaintenanceReason] = useState("");
  const [maintenanceDuration, setMaintenanceDuration] = useState(30);
  const [generatedPassword, setGeneratedPassword] = useState("");
  const isSuper = state.access.adminLevel === "super_admin";
  const unlocked = useAdminStepUpReady(state.stepUp.status === "ready" ? "ready" : "missing", state.stepUp.expiresAt);
  useEffect(() => {
    const result = new URL(window.location.href).searchParams.get("adminAudit");
    if (result === "denied") {
      setAuditFocus({ result });
      setSection("audit");
    }
  }, []);
  const unlockedRef = useRef(unlocked);
  const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const managementPasswordSequenceRef = useRef(0);
  const managementPasswordAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    unlockedRef.current = isSuper && unlocked;
  }, [isSuper, unlocked]);

  const load = useCallback(async () => {
    if (!isSuper || !unlocked) return false;
    const requestSequence = ++loadSequenceRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/access-control", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted || requestSequence !== loadSequenceRef.current || !unlockedRef.current) return false;
      if (!response.ok) throw new Error(data.error || "超级管理员数据读取失败");
      if (!data.health || !data.catalogCoverage || !Array.isArray(data.catalog) || !Array.isArray(data.administrators) || !Array.isArray(data.audit)) throw new Error("返回的权限资料不完整。");
      const next = data as GovernancePayload;
      setReadError("");
      setPayload(next);
      setSelectedId((current) => next.administrators.some((row) => row.user_id === current) ? current : next.administrators[0]?.user_id || "");
      return next;
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return false;
      if (requestSequence === loadSequenceRef.current && !controller.signal.aborted) {
        setReadError(loadError instanceof Error ? loadError.message : "请检查网络连接。");
      }
      return false;
    } finally {
      if (requestSequence === loadSequenceRef.current) {
        loadAbortRef.current = null;
        setLoading(false);
      }
    }
  }, [isSuper, token, unlocked]);

  useEffect(() => {
    if (isSuper && unlocked) return;
    loadSequenceRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    managementPasswordSequenceRef.current += 1;
    managementPasswordAbortRef.current?.abort();
    managementPasswordAbortRef.current = null;
    setPayload(null);
    setReadError("");
    setSelectedId("");
    setEditingPermissions(false);
    setShowPermissionReview(false);
    setChangeReason("");
    setPermissionDraft([]);
    setPermissionSearch("");
    setPermissionGroupFilter("");
    setCoreGrantConfirmation("");
    setSelectedCandidateId("");
    setCandidateSearch("");
    setCreatePermissionSearch("");
    setCreatePermissionGroupFilter("");
    setCreateCoreGrantConfirmation("");
    setShowCreate(false);
    setShowAccountEditor(false);
    setCreateForm({ username: "", displayName: "", phone: "", email: "", password: "", permissionKeys: [] });
    setAccountForm({ displayName: "", phone: "", email: "", newPassword: "" });
    setManagementForm((current) => ({ ...current, currentPassword: "", newPassword: "" }));
    setMaintenanceReason("");
    setGeneratedPassword("");
    setNotice("");
    setError("");
    setLoading(false);
    setSaving(false);
  }, [isSuper, unlocked]);

  useEffect(() => () => {
    loadAbortRef.current?.abort();
    managementPasswordAbortRef.current?.abort();
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setManagementForm((current) => {
      if (state.managementPasswordSet && current.action === "set") return { ...current, action: "change" };
      if (!state.managementPasswordSet && (current.action === "change" || current.action === "remove")) return { ...current, action: "set" };
      return current;
    });
  }, [state.managementPasswordSet]);

  const selected = payload?.administrators.find((administrator) => administrator.user_id === selectedId) || null;
  useEffect(() => {
    if (!selected) return;
    setShowPermissionReview(false);
    setChangeReason("");
    setPermissionDraft(normalizeDelegableAdminPermissionKeys(selected.permission_keys));
    setCoreGrantConfirmation("");
    setActiveDraft(selected.is_active);
    setAccountForm({
      displayName: selected.user?.display_name || "",
      phone: selected.user?.phone || "",
      email: selected.user?.email || "",
      newPassword: "",
    });
    setShowAccountEditor(false);
  }, [selected]);

  const catalog = useMemo(
    () => isSuper && payload?.catalog ? payload.catalog : [],
    [isSuper, payload],
  );
  const delegableCatalog = useMemo(
    () => catalog.filter((permission) =>
      !ADMIN_OWNER_ONLY_PERMISSION_KEYS.includes(
        permission.key as (typeof ADMIN_OWNER_ONLY_PERMISSION_KEYS)[number],
      ),
    ),
    [catalog],
  );
  const catalogReady = Boolean(
    !readError && !loading && payload?.catalogCoverage.healthy
    && payload.catalogCoverage.codeCount === 31
    && payload.catalogCoverage.databaseCount === 31
    && catalog.length === 31,
  );
  const administratorNames = useMemo(() => new Map((payload?.administrators || []).map((row) => [row.user_id, row.user?.display_name || row.user?.username || row.user_id])), [payload]);
  const filteredCandidates = useMemo(() => {
    const query = candidateSearch.trim().toLowerCase();
    const candidates = payload?.candidates || [];
    if (!query) return candidates;
    return candidates.filter((candidate) => [candidate.display_name, candidate.username, candidate.phone, candidate.email]
      .some((value) => String(value || "").toLowerCase().includes(query)));
  }, [candidateSearch, payload?.candidates]);
  const selectedCandidate = useMemo(
    () => (payload?.candidates || []).find((candidate) => candidate.id === selectedCandidateId) || null,
    [payload?.candidates, selectedCandidateId],
  );
  const draftVisibleSurfaces = useMemo(
    () => !activeDraft ? [] : navigationTabs
      ? navigationTabs.filter((item) => canAccessAdminTab(item.id, "admin", permissionDraft))
      : visibleAdminPermissionSurfaces(permissionDraft),
    [activeDraft, navigationTabs, permissionDraft],
  );
  const draftCoreTechnologyPermissions = useMemo(
    () => delegableCatalog.filter((permission) =>
      ADMIN_CORE_TECH_PERMISSION_KEYS.includes(
        permission.key as (typeof ADMIN_CORE_TECH_PERMISSION_KEYS)[number],
      ) && permissionDraft.includes(permission.key),
    ),
    [delegableCatalog, permissionDraft],
  );
  const draftDependencyPermissions = useMemo(() => {
    const dependencyKeys = permissionDependencyKeys(permissionDraft);
    return delegableCatalog.filter((permission) => dependencyKeys.has(permission.key));
  }, [delegableCatalog, permissionDraft]);
  const draftCoreFingerprint = useMemo(
    () => draftCoreTechnologyPermissions.map((permission) => permission.key).join("|"),
    [draftCoreTechnologyPermissions],
  );
  const draftCoreConfirmed = draftCoreTechnologyPermissions.length === 0
    || coreGrantConfirmation === draftCoreFingerprint;
  const activeDraftTemplate = useMemo(
    () => ADMIN_JOB_TEMPLATES.find((template) => samePermissionKeys(template.permissionKeys, permissionDraft))?.id || "",
    [permissionDraft],
  );
  const createVisibleSurfaces = useMemo(
    () => navigationTabs
      ? navigationTabs.filter((item) => canAccessAdminTab(item.id, "admin", createForm.permissionKeys))
      : visibleAdminPermissionSurfaces(createForm.permissionKeys),
    [createForm.permissionKeys, navigationTabs],
  );
  const createCoreTechnologyPermissions = useMemo(
    () => delegableCatalog.filter((permission) =>
      ADMIN_CORE_TECH_PERMISSION_KEYS.includes(
        permission.key as (typeof ADMIN_CORE_TECH_PERMISSION_KEYS)[number],
      ) && createForm.permissionKeys.includes(permission.key),
    ),
    [createForm.permissionKeys, delegableCatalog],
  );
  const createDependencyPermissions = useMemo(() => {
    const dependencyKeys = permissionDependencyKeys(createForm.permissionKeys);
    return delegableCatalog.filter((permission) => dependencyKeys.has(permission.key));
  }, [createForm.permissionKeys, delegableCatalog]);
  const createCoreFingerprint = useMemo(
    () => createCoreTechnologyPermissions.map((permission) => permission.key).join("|"),
    [createCoreTechnologyPermissions],
  );
  const createCoreConfirmed = createCoreTechnologyPermissions.length === 0
    || createCoreGrantConfirmation === createCoreFingerprint;
  const activeCreateTemplate = useMemo(
    () => ADMIN_JOB_TEMPLATES.find((template) => samePermissionKeys(template.permissionKeys, createForm.permissionKeys))?.id || "",
    [createForm.permissionKeys],
  );
  const permissionDirty = Boolean(selected && selected.admin_level !== "super_admin" && (
    !samePermissionKeys(permissionDraft, normalizeDelegableAdminPermissionKeys(selected.permission_keys))
    || activeDraft !== selected.is_active
  ));
  const accountDirty = Boolean(selected && (
    accountForm.displayName !== (selected.user?.display_name || "")
    || accountForm.newPassword.length > 0
  ));
  const governanceDirty = permissionDirty || accountDirty;
  const addedPermissions = delegableCatalog.filter((permission) => permissionDraft.includes(permission.key) && !selected?.permission_keys.includes(permission.key));
  const removedPermissions = delegableCatalog.filter((permission) => !permissionDraft.includes(permission.key) && selected?.permission_keys.includes(permission.key));

  const discardGovernanceDraft = () => {
    if (!selected) return;
    setShowPermissionReview(false);
    setChangeReason("");
    setPermissionDraft(normalizeDelegableAdminPermissionKeys(selected.permission_keys));
    setActiveDraft(selected.is_active);
    setCoreGrantConfirmation("");
    setAccountForm({
      displayName: selected.user?.display_name || "",
      phone: selected.user?.phone || "",
      email: selected.user?.email || "",
      newPassword: "",
    });
    setError("");
    setNotice("已撤销当前未保存修改，恢复到上次保存的状态。");
  };

  useEffect(() => {
    if (!governanceDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [governanceDirty]);

  const togglePermission = (key: string, target: "edit" | "create") => {
    const toggle = (current: string[]) => {
      if (ADMIN_OWNER_ONLY_PERMISSION_KEYS.includes(
        key as (typeof ADMIN_OWNER_ONLY_PERMISSION_KEYS)[number],
      )) return current;
      if (!current.includes(key)) {
        const next = normalizeDelegableAdminPermissionKeys([...current, key]);
        const automaticallyAdded = next.filter((permissionKey) =>
          permissionKey !== key && !current.includes(permissionKey),
        );
        setError("");
        setNotice(automaticallyAdded.length > 0
          ? `已自动补齐依赖：${automaticallyAdded.map((permissionKey) => catalog.find((permission) => permission.key === permissionKey)?.label || permissionKey).join("、")}`
          : ""
        );
        return next;
      }
      const dependents = permissionDependents(current, key);
      if (dependents.length > 0) {
        const labels = dependents.map((permissionKey) =>
          catalog.find((permission) => permission.key === permissionKey)?.label || permissionKey,
        );
        const dependencyLabel = catalog.find((permission) => permission.key === key)?.label || key;
        setError(`“${dependencyLabel}”正被这些权限依赖，请先取消：${labels.join("、")}`);
        return current;
      }
      setError("");
      setNotice("");
      return normalizeDelegableAdminPermissionKeys(current.filter((item) => item !== key));
    };
    if (target === "edit") setPermissionDraft(toggle);
    else setCreateForm((current) => ({ ...current, permissionKeys: toggle(current.permissionKeys) }));
  };

  const applyJobTemplate = (templateId: string, target: "edit" | "create") => {
    const template = ADMIN_JOB_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    const permissionKeys = normalizeDelegableAdminPermissionKeys(template.permissionKeys);
    if (target === "edit") setPermissionDraft(permissionKeys);
    else setCreateForm((current) => ({ ...current, permissionKeys }));
    setError("");
    setNotice(`已选用「${template.label}」，可以继续调整。`);
  };

  const savePermissions = async () => {
    if (!selected || selected.admin_level === "super_admin" || saving || !permissionDirty || changeReason.trim().length < 3) return;
    if (!catalogReady) {
      setError("请先检查权限目录，再保存授权。");
      return;
    }
    if (!draftCoreConfirmed) {
      setError("请先核对并确认本次保存包含的敏感权限。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/access-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ action: "permissions", userId: selected.user_id, permissionKeys: normalizeDelegableAdminPermissionKeys(permissionDraft), isActive: activeDraft, expectedRevision: selected.revision, reason: changeReason.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "权限保存失败");
      const reloaded = await load();
      const saved = reloaded && reloaded.administrators.find((row) => row.user_id === selected.user_id);
      if (saved && saved.revision === data.profile?.revision && saved.is_active === activeDraft
        && samePermissionKeys(saved.permission_keys, permissionDraft)) {
        setEditingPermissions(false);
        setNotice("授权已保存并核对。该账号旧的敏感操作解锁已失效。");
      } else setError("服务器已接收保存请求。请重新检查该账号的授权结果，再决定是否修改。");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "权限保存失败"); }
    finally { setSaving(false); }
  };

  const createAdministrator = async () => {
    if (saving) return;
    if (!catalogReady) {
      setError("请先检查权限目录，再添加管理员。");
      return;
    }
    if (!createCoreConfirmed) {
      setError("请先核对并确认本次保存包含的敏感权限。");
      return;
    }
    if (createMode === "promote" && !selectedCandidateId) {
      setError("请先选择一位已注册会员");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/access-control", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(createMode === "promote"
          ? { mode: "promote", existingUserId: selectedCandidateId, permissionKeys: normalizeDelegableAdminPermissionKeys(createForm.permissionKeys) }
          : { ...createForm, mode: "create", permissionKeys: normalizeDelegableAdminPermissionKeys(createForm.permissionKeys) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "管理员创建失败");
      setShowCreate(false);
      setCreateForm({ username: "", displayName: "", phone: "", email: "", password: "", permissionKeys: [] });
      setCreateCoreGrantConfirmation("");
      setCandidateSearch("");
      setSelectedCandidateId("");
      const reloaded = await load();
      if (reloaded) setNotice(createMode === "promote"
        ? "已注册会员已授权为管理员并完成数据库权威读回；原登录会话已撤销，请从后台专用入口重新登录。"
        : "管理员已创建并完成数据库权威读回；账号默认只拥有你勾选的后台权限。");
      else setError("创建已返回成功，但数据库权威读回失败；请勿重复提交，先重新刷新核对。");
    } catch (createError) { setError(createError instanceof Error ? createError.message : "管理员创建失败"); }
    finally { setSaving(false); }
  };

  const copyAdminLoginAddress = async () => {
    const address = `${window.location.origin}/?login=1&redirect=%2Fadmin`;
    try {
      await navigator.clipboard.writeText(address);
      setNotice("后台专用登录地址已复制。");
    } catch {
      setNotice(`后台专用登录地址：${address}`);
    }
  };

  const saveAccount = async () => {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/access-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ action: "account", userId: selected.user_id, ...accountForm, newPassword: accountForm.newPassword || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "管理员资料保存失败");
      setShowAccountEditor(false);
      if (data.reauthRequired) window.setTimeout(() => window.location.assign(buildHomeLoginPath("/admin")), 1200);
      else {
        const reloaded = await load();
        if (reloaded) setNotice("管理员资料已保存并完成数据库权威读回；如修改密码，旧登录会话已全部撤销。");
        else setError("保存已返回成功，但数据库权威读回失败；请勿重复保存，先重新刷新核对。");
      }
      if (data.reauthRequired) setNotice("超级管理员资料已更新；密码已修改，请重新登录。");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "管理员资料保存失败"); }
    finally { setSaving(false); }
  };

  const updateManagementPassword = async () => {
    if (saving) return;
    const requestSequence = ++managementPasswordSequenceRef.current;
    managementPasswordAbortRef.current?.abort();
    const controller = new AbortController();
    managementPasswordAbortRef.current = controller;
    setSaving(true);
    setError("");
    setGeneratedPassword("");
    try {
      const response = await fetch("/api/settings/operation-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: managementForm.action, oldPassword: managementForm.currentPassword, newPassword: managementForm.newPassword }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted || requestSequence !== managementPasswordSequenceRef.current || !unlockedRef.current) return;
      if (!response.ok) throw new Error(data.error || "管理密码操作失败");
      if (data.password) setGeneratedPassword(data.password);
      setManagementForm((current) => ({ ...current, currentPassword: "", newPassword: "" }));
      setNotice(data.password ? "随机管理密码已生成，只显示这一次，请安全保存。" : "平台管理密码设置已更新。");
      await onAccessChanged();
    } catch (updateError) {
      if (!(updateError instanceof DOMException && updateError.name === "AbortError")) {
        setError(updateError instanceof Error ? updateError.message : "管理密码操作失败");
      }
    } finally {
      if (requestSequence === managementPasswordSequenceRef.current) {
        managementPasswordAbortRef.current = null;
        setSaving(false);
      }
    }
  };

  const updateMaintenanceLock = async (enabled: boolean) => {
    if (saving) return;
    const reason = maintenanceReason.trim() || (enabled ? "超级管理员执行本地限时维护" : "超级管理员立即恢复所有二次验证锁");
    if (reason.length < 3) {
      setError("请填写至少 3 个字的维护原因。");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/access-control/maintenance-lock", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          enabled,
          reason,
          durationMinutes: maintenanceDuration,
          expectedRevision: state.maintenanceLock.revision,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "维护模式状态更新失败");
      setMaintenanceReason("");
      setNotice(enabled
        ? `已开启 ${maintenanceDuration} 分钟限时维护。仅发起人可在品牌和平台配置中免重复验证。`
        : "限时维护已结束，旧解锁会话已撤销。"
      );
      await onAccessChanged();
    } catch (maintenanceError) {
      setError(maintenanceError instanceof Error ? maintenanceError.message : "维护模式状态更新失败");
    } finally {
      setSaving(false);
    }
  };

  if (!isSuper) return null;

  if (!unlocked) {
    return (
      <div data-testid="super-admin-step-up-required" className="flex items-center rounded-2xl border border-[var(--border)] bg-[var(--card)] px-6 py-6">
        <div className="max-w-xl"><div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck className="h-8 w-8" /></div><h1 className="mt-5 text-2xl font-black text-[#101828]">权限管理</h1><p className="mt-3 text-sm leading-7 text-[#667085]">验证密码后可管理后台账号、调整工作范围并查看操作审计。</p><button type="button" onClick={onRequestUnlock} className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#079455] px-5 text-sm font-bold text-white"><KeyRound className="h-4 w-4" />验证密码并进入</button></div>
      </div>
    );
  }

  return (
    <section data-testid="super-admin-governance" className="space-y-3 text-[#101828]">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">权限管理</h1><p className="mt-2 text-sm text-[#667085]">为每位管理员分配工作范围，并核对授权变更和安全操作。</p>{governanceDirty && <span data-testid="admin-governance-dirty" className="mt-2 inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-800">有未保存修改</span>}</div><div className="flex gap-2">{governanceDirty && <button type="button" onClick={discardGovernanceDraft} className="h-10 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm font-bold text-amber-800">撤销修改</button>}<button type="button" data-testid="admin-governance-refresh" title={governanceDirty ? "请先保存或撤销当前修改" : "重新检查权限目录和账号状态"} onClick={() => void load()} disabled={loading || governanceDirty} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#d0d5dd] px-4 text-sm font-bold text-[#475467] disabled:cursor-not-allowed disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />重新检查</button><button type="button" onClick={() => { setError(""); setNotice(""); setCreateStep("account"); setCreatePermissionSearch(""); setCreatePermissionGroupFilter(""); setCreateCoreGrantConfirmation(""); setShowCreate(true); }} disabled={!catalogReady || governanceDirty} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#079455] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />添加管理员</button></div></div>

      {error && !editingPermissions && !showCreate && <div role="alert" className="border-l-2 border-rose-600 py-1 pl-3 text-sm">{error}</div>}
      {readError && section !== "accounts" && <p role="alert">未能读取权限管理数据。{readError} 请重新检查。</p>}
      {notice && !editingPermissions && !showCreate && <div role="status" className="py-1 text-sm text-[var(--secondary-foreground)]">{notice}</div>}

      <nav className="flex flex-wrap gap-2" aria-label="权限管理分区">
        {([["accounts", "账号与授权"], ["audit", "操作审计"], ["settings", "安全设置"]] as const).map(([id, label]) => (
          <button type="button" key={id} aria-pressed={section === id} onClick={() => { if (id === "audit") setAuditFocus({}); setSection(id); }}
            className={`rounded-lg border px-4 py-2 text-sm font-medium ${section === id ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--primary)]" : "border-[var(--border)] bg-[var(--card)]"}`}>{label}</button>
        ))}
      </nav>
      {section === "accounts" && <>
      <AdminAuthorizationStatus payload={payload} loading={loading} readError={readError} catalogReady={catalogReady} hasDraft={governanceDirty} />
      <div data-testid="admin-login-entry-card" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
        <span>管理员登录入口</span>
        <code>/?login=1&amp;redirect=%2Fadmin</code>
        <button type="button" onClick={() => void copyAdminLoginAddress()} className="inline-flex items-center gap-1 py-1 text-[var(--primary)] hover:underline">
          <Copy className="h-3.5 w-3.5" />复制后台地址
        </button>
      </div>

      {payload && <div className="grid gap-4 lg:grid-cols-[minmax(180px,240px)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-2xl border border-[#d0d5dd] bg-white">
          <div className="border-b border-[#eaecf0] px-4 py-3"><p className="font-black">管理员名单</p><p className="mt-1 text-xs text-[#667085]">选择账号以查看或调整工作范围。</p></div>
          <div className="divide-y divide-[#eaecf0]">
            {(payload?.administrators || []).map((administrator) => (
              <button key={administrator.user_id} type="button" disabled={governanceDirty && selectedId !== administrator.user_id} title={governanceDirty && selectedId !== administrator.user_id ? "请先保存或撤销当前修改" : undefined} onClick={() => setSelectedId(administrator.user_id)} className={`flex w-full items-center gap-3 px-4 py-4 text-left disabled:cursor-not-allowed disabled:opacity-40 ${selectedId === administrator.user_id ? "bg-[#ecfdf3]" : "hover:bg-[#f9fafb]"}`}>
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${administrator.admin_level === "super_admin" ? "bg-[#101828] text-white" : "bg-[#f2f4f7] text-[#475467]"}`}><UserCog className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-black">{administrator.user?.display_name || administrator.user?.username || "管理员"}</span><span className="mt-1 block truncate text-xs text-[#667085]">{administrator.admin_level === "super_admin" ? "超级管理员" : `${administrator.permission_keys.length} 项授权`} · {administrator.is_active ? "启用" : "停用"}</span></span><ChevronRight className="h-4 w-4 text-[#98a2b3]" />
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#d0d5dd] bg-white p-5">
          {!selected ? <div className="grid min-h-80 place-items-center text-sm text-[#667085]">请选择一位管理员</div> : <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#eaecf0] pb-4"><div><div className="flex items-center gap-2"><h2 className="text-xl font-black">{selected.user?.display_name || selected.user?.username}</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${selected.admin_level === "super_admin" ? "bg-[#101828] text-white" : "bg-[#ecfdf3] text-[#067647]"}`}>{selected.admin_level === "super_admin" ? "超级管理员" : "管理员"}</span></div><p className="mt-2 text-xs text-[#667085]">账号 {selected.user?.username} · 最近登录 {formatDate(selected.user?.last_sign_in_at)} · 权限版本 R{selected.revision}</p></div><button type="button" onClick={() => setShowAccountEditor((value) => !value)} className="rounded-xl border border-[#d0d5dd] px-3 py-2 text-sm font-bold text-[#475467]">修改资料/密码</button></div>

            {showAccountEditor && <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-[#d0d5dd] bg-[#f9fafb] p-4"><label className="text-xs font-bold text-[#475467]">姓名<input value={accountForm.displayName} onChange={(event) => setAccountForm((current) => ({ ...current, displayName: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm" /></label><label className="text-xs font-bold text-[#475467]">手机号（需本人邮箱验证）<input value={accountForm.phone} readOnly aria-readonly="true" className="mt-1.5 h-10 w-full cursor-not-allowed rounded-xl border border-[#d0d5dd] bg-[#eef2f6] px-3 text-sm text-[#667085]" /></label><label className="text-xs font-bold text-[#475467]">安全邮箱（不可更改）<input value={accountForm.email} readOnly aria-readonly="true" className="mt-1.5 h-10 w-full cursor-not-allowed rounded-xl border border-[#d0d5dd] bg-[#eef2f6] px-3 text-sm text-[#667085]" /></label><label className="text-xs font-bold text-[#475467]">新密码（不修改请留空）<input type="password" value={accountForm.newPassword} onChange={(event) => setAccountForm((current) => ({ ...current, newPassword: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm" /></label><p className="col-span-2 rounded-xl border border-[#b2ddff] bg-[#eff8ff] px-3 py-2 text-xs leading-5 text-[#175cd3]">管理员如需更换手机号，请登录本人个人中心，并使用当前QQ安全邮箱验证码完成。</p><div className="col-span-2 flex items-center justify-between gap-3">{accountDirty ? <span className="text-xs font-bold text-amber-700">资料有未保存修改</span> : <span className="text-xs text-[#667085]">资料已保存</span>}<button type="button" disabled={saving || !accountDirty} onClick={() => void saveAccount()} className="inline-flex items-center gap-2 rounded-xl bg-[#101828] px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Save className="h-4 w-4" />保存管理员资料</button></div></div>}

            {selected.admin_level === "super_admin" ? <div className="mt-5 rounded-2xl border border-[#d0d5dd] bg-[#f9fafb] p-5"><p className="font-black">超级管理员拥有全部当前及未来后台权限</p><p className="mt-2 text-sm leading-6 text-[#667085]">权限来自唯一超级管理员身份，不依赖前端勾选项。该身份不能在页面中降级或停用，避免误操作导致整个平台失去所有者。</p></div> : <>
              <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div><h3 className="font-semibold">账号授权</h3>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">{selected.is_active ? "已启用" : "已停用"} · 已授予 {selected.permission_keys.length} 项权限</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <button type="button" onClick={() => { setAuditFocus({ targetId: selected.user_id }); setSection("audit"); }} className="text-[var(--muted-foreground)] hover:underline">授权记录</button>
                  <button type="button" disabled={!catalogReady || accountDirty} onClick={() => {
                    setPermissionSearch(""); setPermissionGroupFilter(""); setShowPermissionReview(false);
                    setError(""); setNotice(""); setEditingPermissions(true);
                  }} className="rounded-md bg-[var(--primary)] px-4 py-2 font-medium text-[var(--primary-foreground)] disabled:opacity-50">调整权限</button>
                </div>
              </div>
              {editingPermissions && <AdminPermissionDialog title={showPermissionReview ? "核对授权变更" : "调整权限"}
                subtitle={selected.user?.display_name || selected.user?.username} testId="edit-admin-authorization"
                dirty={permissionDirty} busy={saving} step={showPermissionReview ? "review" : "choose"} message={error || readError || notice} error={Boolean(error || readError)}
                onClose={() => { if (permissionDirty) discardGovernanceDraft(); setEditingPermissions(false); }}
                footer={<><span>已选 {permissionDraft.length} 项权限</span>
                  {showPermissionReview ? <>
                    <button type="button" disabled={saving} onClick={() => setShowPermissionReview(false)}>返回调整</button>
                    <button type="button" disabled={saving || !catalogReady || !draftCoreConfirmed || changeReason.trim().length < 3}
                      onClick={() => void savePermissions()}>{saving ? "保存中…" : "确认保存授权"}</button>
                  </> : <button type="button" disabled={!catalogReady || !permissionDirty} onClick={() => { setNotice(""); setShowPermissionReview(true); }}>下一步：核对变更</button>}
                </>}>
                {showPermissionReview ? <div className="space-y-4 text-sm">
                  <p>新增权限　{addedPermissions.length ? addedPermissions.map(p => p.label).join("、") : "无"}</p>
                  <p>收回权限　{removedPermissions.length ? removedPermissions.map(p => p.label).join("、") : "无"}</p>
                  {activeDraft !== selected.is_active && <p>{activeDraft ? "此账号将恢复使用。" : "此账号将停用，现有登录将失效。"}</p>}
                  {draftCoreTechnologyPermissions.length > 0 && <label className="flex items-start gap-2" data-testid="admin-core-technology-warning">
                    <input type="checkbox" checked={draftCoreConfirmed} onChange={event => setCoreGrantConfirmation(event.target.checked ? draftCoreFingerprint : "")} />
                    我已核对本次保存包含的敏感权限：{draftCoreTechnologyPermissions.map(p => p.label).join("、")}
                  </label>}
                  <label className="grid gap-1">变更原因（至少 3 个字）
                    <input required minLength={3} maxLength={300} value={changeReason} onChange={event => setChangeReason(event.target.value)} className="rounded-md border px-3 py-2" />
                  </label>
                </div> : <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <label data-testid="admin-job-template-drafts">岗位模板　<select aria-label="岗位模板" value={activeDraftTemplate} onChange={event => applyJobTemplate(event.target.value, "edit")} className="rounded-md border px-2 py-1">
                      <option value="">自定义权限</option>{ADMIN_JOB_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select></label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={activeDraft} onChange={event => setActiveDraft(event.target.checked)} />账号启用</label>
                  </div>
                  <PermissionCatalogMatrix catalog={delegableCatalog} selectedKeys={permissionDraft} search={permissionSearch} groupFilter={permissionGroupFilter}
                    onSearchChange={setPermissionSearch} onGroupFilterChange={setPermissionGroupFilter} onToggle={key => togglePermission(key, "edit")}
                    testIdPrefix="edit-admin-permission" />
                  <details data-testid="admin-permission-effect-preview" className="border-t py-2 text-sm text-[var(--muted-foreground)]">
                    <summary>查看授权后的菜单（{draftVisibleSurfaces.length}）</summary>
                    <p>{draftVisibleSurfaces.map(item => item.label).join("、") || "无"}</p>
                    <p data-testid="admin-permission-dependency-preview">关联权限：{draftDependencyPermissions.map(item => item.label).join("、") || "无"}</p>
                  </details>
                </div>}
              </AdminPermissionDialog>}
            </>}
          </>}
        </div>
      </div>}

      </>}
      {section === "settings" && <div className="grid grid-cols-2 gap-5">
        <div className={`col-span-2 rounded-2xl border p-5 ${state.maintenanceLock.enabled ? "border-amber-300 bg-amber-50" : "border-[#d0d5dd] bg-white"}`} data-testid="admin-maintenance-lock-card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="flex items-center gap-3">
                <span className={`grid h-10 w-10 place-items-center rounded-xl ${state.maintenanceLock.enabled ? "bg-amber-900 text-white" : "bg-[#f2f4f7] text-[#475467]"}`}><ShieldAlert className="h-5 w-5" /></span>
                <div>
                  <h2 className="font-black">所有者限时维护</h2>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">只对发起人的平台与品牌配置请求生效。账号授权、核心运维和普通管理员的敏感操作始终要验证密码。</p>
                </div>
              </div>
              {state.maintenanceLock.enabled && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-white/70 p-3 text-xs leading-5 text-amber-950">
                  <p className="font-black">当前已开启，到期时间 {formatDate(state.maintenanceLock.expiresAt)}</p>
                  <p className="mt-1">原因：{state.maintenanceLock.enableReason || "本地限时维护"}</p>
                </div>
              )}
            </div>
            <span className={`rounded-full px-3 py-1.5 text-xs font-black ${state.maintenanceLock.enabled ? "bg-amber-900 text-white" : "bg-emerald-50 text-emerald-700"}`}>{state.maintenanceLock.enabled ? "限时维护中" : "验证正常"}</span>
          </div>
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)_140px_auto] gap-3">
            <input
              value={maintenanceReason}
              onChange={(event) => setMaintenanceReason(event.target.value)}
              maxLength={300}
              placeholder={state.maintenanceLock.enabled ? "填写恢复原因（留空使用默认原因）" : "填写本次限时维护原因"}
              className="h-10 min-w-0 rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm outline-none focus:border-[#079455]"
            />
            {!state.maintenanceLock.enabled && (
              <select value={maintenanceDuration} onChange={(event) => setMaintenanceDuration(Number(event.target.value))} className="h-10 rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm">
                <option value={10}>10 分钟</option>
                <option value={20}>20 分钟</option>
                <option value={30}>30 分钟（上限）</option>
              </select>
            )}
            <button
              type="button"
              disabled={saving || (!state.maintenanceLock.enabled && maintenanceReason.trim().length < 3)}
              onClick={() => void updateMaintenanceLock(!state.maintenanceLock.enabled)}
              className={`h-10 rounded-xl px-4 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-50 ${state.maintenanceLock.enabled ? "bg-amber-950" : "bg-[#079455]"}`}
            >
              {saving ? "处理中…" : state.maintenanceLock.enabled ? "立即恢复所有锁" : "开启限时维护"}
            </button>
          </div>
          {!state.maintenanceLock.enabled && <p className="mt-2 text-xs text-[#667085]">首次开启必须已完成当前有效的二次验证，最长 30 分钟；不能永久绕过。</p>}
        </div>
        <div className="rounded-2xl border border-[#d0d5dd] bg-white p-5"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-700"><KeyRound className="h-5 w-5" /></span><div><h2 className="font-black">平台管理密码</h2><p className="text-xs text-[#667085]">超级管理员可以在本人的登录密码和平台管理密码中任选一种验证。</p></div></div><div className="mt-4 grid grid-cols-2 gap-3"><select value={managementForm.action} onChange={(event) => setManagementForm((current) => ({ ...current, action: event.target.value as typeof current.action }))} className="h-10 rounded-xl border border-[#d0d5dd] px-3 text-sm"><option value="generate">生成随机管理密码</option><option value={state.managementPasswordSet ? "change" : "set"}>{state.managementPasswordSet ? "修改管理密码" : "设置管理密码"}</option>{state.managementPasswordSet && <option value="remove">移除管理密码</option>}</select>{state.managementPasswordSet && <input type="password" placeholder="当前管理密码" autoComplete="current-password" value={managementForm.currentPassword} onChange={(event) => setManagementForm((current) => ({ ...current, currentPassword: event.target.value }))} className="h-10 rounded-xl border border-[#d0d5dd] px-3 text-sm" />}{managementForm.action !== "generate" && managementForm.action !== "remove" && <input type="password" placeholder="新管理密码（字母+数字，至少8位）" value={managementForm.newPassword} onChange={(event) => setManagementForm((current) => ({ ...current, newPassword: event.target.value }))} className="col-span-2 h-10 rounded-xl border border-[#d0d5dd] px-3 text-sm" />}</div>{generatedPassword && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-bold text-amber-800">仅显示一次</p><p className="mt-1 select-all break-all font-mono text-base font-black text-[#101828]">{generatedPassword}</p></div>}<button type="button" onClick={() => void updateManagementPassword()} disabled={saving || (state.managementPasswordSet && !managementForm.currentPassword)} className="mt-4 rounded-xl bg-[#101828] px-4 py-2.5 text-sm font-bold text-white">确认管理密码操作</button></div>
        <section className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <h2 className="font-semibold">账号与权限检查</h2>
          <p className="text-sm text-[var(--muted-foreground)]">查看已启用的权限和账号授权记录。</p>
          <button type="button" className="text-sm font-medium text-[var(--primary)] hover:underline" onClick={() => setSection("accounts")}>查看检查结果</button>
        </section>
      </div>}
      {section === "audit" && <AdminGovernanceAuditTable token={token} administratorNames={administratorNames} actionLabels={ACTION_LABELS}
        permissionLabels={new Map(catalog.map(({key,label}) => [key,label]))} initialFocus={auditFocus} />}

      {showCreate && <AdminPermissionDialog title={createStep === "account" ? "添加管理员" : "选择授权"}
        subtitle={createStep === "permissions" ? (createMode === "promote" ? selectedCandidate?.display_name || selectedCandidate?.username : createForm.displayName || createForm.username) : undefined}
        testId="add-administrator-dialog" step={createStep} busy={saving}
        dirty={Boolean(selectedCandidateId || createForm.username || createForm.displayName || createForm.phone || createForm.email || createForm.password || createForm.permissionKeys.length)}
        message={error || notice} error={Boolean(error)}
        onClose={() => { setShowCreate(false); setError(""); setNotice(""); setSelectedCandidateId(""); setCandidateSearch(""); setCreatePermissionSearch(""); setCreatePermissionGroupFilter(""); setCreateCoreGrantConfirmation(""); setCreateForm({ username: "", displayName: "", phone: "", email: "", password: "", permissionKeys: [] }); }}
        footer={createStep === "account" ? <button type="button"
          disabled={createMode === "promote" ? !selectedCandidate?.eligible : !createForm.username.trim() || !createForm.displayName.trim() || !createForm.password}
          onClick={() => { setError(""); setCreateStep("permissions"); }}>下一步：选择权限</button> : <>
            <span>已选 {createForm.permissionKeys.length} 项权限</span>
            <button type="button" disabled={saving} onClick={() => setCreateStep("account")}>返回账号</button>
            <button type="button" disabled={saving || !catalogReady || !createCoreConfirmed || (createMode === "promote" && !selectedCandidate?.eligible)}
              data-testid="confirm-add-administrator" onClick={() => void createAdministrator()}>{saving ? "保存中…" : createMode === "promote" ? "确认授权" : "确认创建"}</button>
          </>}>
        {createStep === "account" ? <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#f2f4f7] p-1" role="tablist" aria-label="添加管理员方式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={createMode === "promote"}
                  onClick={() => setCreateMode("promote")}
                  className={`rounded-lg px-4 py-2.5 text-sm font-black ${createMode === "promote" ? "bg-white text-[#067647] shadow-sm" : "text-[#667085]"}`}
                >
                  从已注册会员添加
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={createMode === "create"}
                  onClick={() => setCreateMode("create")}
                  className={`rounded-lg px-4 py-2.5 text-sm font-black ${createMode === "create" ? "bg-white text-[#067647] shadow-sm" : "text-[#667085]"}`}
                >
                  新建内部管理员账号
                </button>
              </div>

              {createMode === "promote" ? (
                <div className="rounded-2xl border border-[#d0d5dd] p-4" data-testid="registered-member-admin-picker">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2b3]" />
                    <input
                      value={candidateSearch}
                      onChange={(event) => setCandidateSearch(event.target.value)}
                      placeholder="搜索姓名、账号、手机号或邮箱"
                      className="h-11 w-full rounded-xl border border-[#d0d5dd] pl-10 pr-3 text-sm outline-none focus:border-[#079455]"
                    />
                  </div>
                  <div className="mt-3 max-h-64 divide-y divide-[#eaecf0] overflow-y-auto rounded-xl border border-[#eaecf0]">
                    {filteredCandidates.length === 0 ? (
                      <div className="p-6 text-center text-sm text-[#667085]">没有匹配的已注册会员</div>
                    ) : filteredCandidates.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        disabled={!candidate.eligible}
                        onClick={() => setSelectedCandidateId(candidate.id)}
                        className={`flex w-full items-center gap-3 p-3 text-left transition ${selectedCandidateId === candidate.id ? "bg-[#ecfdf3]" : "bg-white hover:bg-[#f9fafb]"} disabled:cursor-not-allowed disabled:opacity-55`}
                      >
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${selectedCandidateId === candidate.id ? "bg-[#079455] text-white" : "bg-[#f2f4f7] text-[#475467]"}`}>
                          <Users className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-black">{candidate.display_name || candidate.username || "未命名会员"}</span>
                          <span className="mt-0.5 block truncate text-xs text-[#667085]">{candidate.phone || candidate.email || candidate.username} · 注册 {formatDate(candidate.created_at)}</span>
                        </span>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${candidate.eligible ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                          {candidate.eligible ? (candidate.member_status === "active" ? "正式会员 · 可授权" : "已注册 · 可授权") : !candidate.has_password ? "未设登录密码" : "账号不可用"}
                        </span>
                      </button>
                    ))}
                  </div>
                  {selectedCandidate && (
                    <div className="mt-3 rounded-xl border border-[#b2ddff] bg-[#eff8ff] p-3 text-xs leading-5 text-[#175cd3]">
                      将把“{selectedCandidate.display_name || selectedCandidate.username}”授权为普通管理员并撤销其旧登录会话；会员资产不会删除。其后可使用原账号密码登录后台。
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-bold text-[#475467]">姓名
                    <input value={createForm.displayName} onChange={(event) => setCreateForm((current) => ({ ...current, displayName: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm" />
                  </label>
                  <label className="text-xs font-bold text-[#475467]">登录账号
                    <input value={createForm.username} onChange={(event) => setCreateForm((current) => ({ ...current, username: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm" />
                  </label>
                  <label className="text-xs font-bold text-[#475467]">手机号
                    <input value={createForm.phone} onChange={(event) => setCreateForm((current) => ({ ...current, phone: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm" />
                  </label>
                  <label className="text-xs font-bold text-[#475467]">邮箱
                    <input value={createForm.email} onChange={(event) => setCreateForm((current) => ({ ...current, email: event.target.value }))} className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm" />
                  </label>
                  <label className="col-span-2 text-xs font-bold text-[#475467]">初始密码
                    <input type="password" autoComplete="new-password" value={createForm.password} onChange={(event) => setCreateForm((current) => ({ ...current, password: event.target.value }))} placeholder="至少8位，同时包含字母和数字" className="mt-1.5 h-10 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm" />
                  </label>
                </div>
              )}

        </div> : <div className="space-y-3">
          <label className="text-sm">岗位模板　<select aria-label="岗位模板" value={activeCreateTemplate} onChange={event => applyJobTemplate(event.target.value, "create")} className="rounded-md border px-2 py-1">
            <option value="">自定义权限</option>{ADMIN_JOB_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select></label>
                {createCoreTechnologyPermissions.length > 0 && (
                  <label className="mb-4 flex items-start gap-3 rounded-md border border-[var(--border)] p-3 text-sm" data-testid="create-admin-core-technology-warning">
                    <input
                      type="checkbox"
                      checked={createCoreConfirmed}
                      onChange={(event) => setCreateCoreGrantConfirmation(event.target.checked ? createCoreFingerprint : "")}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                    />
                    <span><strong className="block">确认向新管理员授予敏感权限</strong><span className="mt-1 block text-xs leading-5">将开放：{createCoreTechnologyPermissions.map((permission) => permission.label).join("、")}。确认前不能创建或授权管理员。</span></span>
                  </label>
                )}
                <PermissionCatalogMatrix
                  catalog={delegableCatalog}
                  selectedKeys={createForm.permissionKeys}
                  search={createPermissionSearch}
                  groupFilter={createPermissionGroupFilter}
                  onSearchChange={setCreatePermissionSearch}
                  onGroupFilterChange={setCreatePermissionGroupFilter}
                  onToggle={(permissionKey) => togglePermission(permissionKey, "create")}
                  testIdPrefix="create-admin-permission"
                />
            <details data-testid="create-admin-permission-dependency-preview" className="border-t py-2 text-sm">
              <summary>查看授权后的菜单（{createVisibleSurfaces.length}）</summary>
              <p>{createVisibleSurfaces.map(item => item.label).join("、") || "无"}</p>
              <p>关联权限：{createDependencyPermissions.map(item => item.label).join("、") || "无"}</p>
            </details>
        </div>}
      </AdminPermissionDialog>}
    </section>
  );
}
