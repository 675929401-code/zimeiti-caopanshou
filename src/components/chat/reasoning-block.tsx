"use client";

import { useState, useEffect, useRef, useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type ReasoningBlockProps = {
  content: string;
  isThinking: boolean;
  status: ReactNode;
  interrupted?: boolean;
  defaultCollapsed?: boolean;
};

export function ReasoningBlock({ content, isThinking, status, interrupted = false, defaultCollapsed }: ReasoningBlockProps) {
  const [collapsed, setCollapsed] = useState(() => !isThinking && defaultCollapsed !== false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasThinkingRef = useRef(isThinking);
  const contentId = useId();
  const toggleId = useId();

  useEffect(() => {
    // New chunks must respect a manual toggle. A stage boundary closes it once.
    if (wasThinkingRef.current !== isThinking) setCollapsed(!isThinking);
    wasThinkingRef.current = isThinking;
  }, [isThinking]);

  useEffect(() => {
    if (!collapsed && isThinking && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [content, collapsed, isThinking]);

  if (!content.trim()) return null;

  return (
    <div className="chat-reasoning" data-testid="chat-reasoning">
      <div className="chat-reasoning-row">
        {!isThinking && status}
        <button
          type="button"
          id={toggleId}
          aria-expanded={!collapsed}
          aria-controls={collapsed ? undefined : contentId}
          aria-label={`${collapsed ? "展开" : "收起"}${interrupted ? "思考内容" : "思考摘要"}`}
          data-testid="chat-reasoning-toggle"
          className="chat-reasoning-toggle"
          onClick={() => setCollapsed(value => !value)}
        >
          {isThinking ? status : interrupted ? "思考内容" : "思考摘要"}
          <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      {!collapsed && (
        <div
          ref={scrollRef}
          id={contentId}
          role="region"
          aria-labelledby={toggleId}
          className="chat-reasoning-summary"
          data-testid="chat-reasoning-content"
        >
          {content}
        </div>
      )}
    </div>
  );
}
