"use client";

import { useMemo, useSyncExternalStore, type SetStateAction } from "react";

export type ComposerDraft = {
  text: string;
  images: { key: string; url: string; name: string }[];
  editingMessageId: string | null;
};
const empty: ComposerDraft = { text: "", images: [], editingMessageId: null };

// One store per signed-in app session. No message bodies, tokens or file data in browser storage.
export function createComposerDrafts() {
  const drafts = new Map<string, ComposerDraft>();
  const listeners = new Set<() => void>();
  let index = new Set<string>();
  function notify() {
    for (const listener of listeners) listener();
  }
  function get(id: string) { return drafts.get(id) ?? empty; }
  function put(id: string, draft: ComposerDraft) {
    if (!id) return;
    const keep = Boolean(draft.text || draft.images.length || draft.editingMessageId);
    if (keep) drafts.set(id, draft);
    else if (!drafts.delete(id)) return;
    if (index.has(id) !== keep) index = new Set(drafts.keys());
    notify();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    // The sidebar only needs to re-render when a draft appears or disappears.
    getIndex: (): ReadonlySet<string> => index,
    get, put,
    clear(id: string) { put(id, empty); },
    move(from: string, to: string) {
      if (from === to || !drafts.has(from) || drafts.has(to)) return;
      drafts.set(to, get(from));
      drafts.delete(from);
      index = new Set(drafts.keys());
      notify();
    },
  };
}

export type ComposerDrafts = ReturnType<typeof createComposerDrafts>;

export function useComposerDraft(store: ComposerDrafts, conversationId: string | null) {
  const id = conversationId ?? "";
  const actions = useMemo(() => {
    function setField<K extends keyof ComposerDraft>(key: K) {
      return (change: SetStateAction<ComposerDraft[K]>) => {
        const previous = store.get(id);
        const value = typeof change === "function" ? change(previous[key]) : change;
        if (value !== previous[key]) store.put(id, { ...previous, [key]: value });
      };
    }
    return {
      read: () => store.get(id),
      setInputValue: setField("text"),
      setPendingImages: setField("images"),
      setEditingMessageId: setField("editingMessageId"),
    };
  }, [store, id]);
  const draft = useSyncExternalStore(store.subscribe, actions.read, actions.read);
  return { ...actions, inputValue: draft.text, pendingImages: draft.images, editingMessageId: draft.editingMessageId };
}
