export const feedbackStatuses = { open: "待回复", answered: "待会员确认", resolved: "已解决" } as const;
export type FeedbackStatus = keyof typeof feedbackStatuses;
export type FeedbackAction = "create" | "reply" | "reopen" | "resolve";
export interface FeedbackTicket {
  id: string;
  summary: string;
  page_path: string;
  reference_id: string | null;
  status: FeedbackStatus;
  revision: number;
  created_at: string;
  updated_at: string;
  member_name?: string;
  member_id?: string;
}
export interface FeedbackEvent {
  id: string;
  revision: number;
  action: FeedbackAction;
  body: string;
  created_at: string;
}

export const feedbackUuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function feedbackNoticeHref(notice: { type: string; metadata?: Record<string, unknown> }) {
  const id = notice.metadata?.feedback_id;
  return notice.type === "feedback_reply" && typeof id === "string" && feedbackUuid.test(id)
    ? "/profile?tab=feedback&ticket=" + id : null;
}
export function feedbackPageName(path: string) {
  const names: Record<string, string> = { "/": "应用广场", "/profile": "个人中心", "/storyboard-workbench": "分镜编排",
    "/cover": "封面设计", "/tools": "效率工具", "/video": "视频创作", "/voice-studio": "声音制作" };
  return names[path] || path;
}
export function feedbackPath(value: unknown) {
  return typeof value === "string" && value.length <= 160 && /^\/(?:[a-zA-Z0-9_-]+\/?)*$/.test(value) ? value : null;
}
export function feedbackReference(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : null;
}

export type FeedbackRecord =
  | { status: "unavailable"; reason: string }
  | { status: "task"; id: string; title: string; createdAt: string; outcome: string; billing: string | null }
  | {
    status: "ready"; projectId: string; title: string; revision: number; updatedAt: string;
    tasks: Array<{ shot: string; kind: string; id: string | null; outcome: string; billing: string | null }>;
    page: number; pageCount: number;
  };
