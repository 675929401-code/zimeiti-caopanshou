// Hiding a reminder is a local display preference. Keep no messages or
// credentials, never acknowledge on the server, and allow a revised push.
type Inbox = "account" | "announcement";
const key = (inbox: Inbox, userId: string) => "dismissed-reminders.v1." + inbox + "." + userId;
const limit = 120;

export function dismissedReminders(inbox: Inbox, userId: string): Set<string> {
  if (!userId) return new Set();
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key(inbox, userId)) || "[]");
    if (Array.isArray(ids)) return new Set(ids.slice(-limit).filter(id => typeof id === "string"));
  } catch { /* Storage may be disabled. Use memory for this visit. */ }
  return new Set();
}

export function dismissReminder(inbox: Inbox, userId: string, ids: Set<string>, id: string) {
  if (!userId || !id) return;
  ids.add(id);
  try {
    const combined = new Set([...dismissedReminders(inbox, userId), ...ids]);
    localStorage.setItem(key(inbox, userId), JSON.stringify([...combined].slice(-limit)));
  } catch { /* The open tab still remembers the dismissal. */ }
}
