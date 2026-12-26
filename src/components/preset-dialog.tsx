"use client";

import { useState } from "react";
import type { PresetField } from "@/types/coze";
import { getAgentIntakeLayout } from "@/lib/agent-intake-layout";
import { ChevronDown, X, Send } from "lucide-react";
import { AgentIntakeHeader } from "./agent-intake-header";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import styles from "./agent-intake.module.css";
import { STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID } from "@/lib/story-director-overtime-gate";
import { highEnergyNotes } from "@/lib/high-energy-outfits";
import { HighEnergyOutfitPicker } from "./high-energy-outfit-picker";

interface PresetDialogProps {
  agentId?: string;
  previewToken?: string | null;
  agentName: string;
  agentIconUrl: string;
  fields: PresetField[];
  onStart: (values: Record<string, string>) => void;
  onSkip: () => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  preview?: boolean;
}

/** 高能版时长只显示秒数；选项 value 与发送内容仍保留接收卡原值。 */
function getDisplayText(opt: string, fieldId: string, agentId?: string): string {
  if (agentId === "agent-1786843330392-emdjv2" && (fieldId === "segment_duration" || fieldId === "target_duration_seconds")) {
    return opt.match(/^\s*(\d+)\s*秒(?:版)?(?:\s*[：:].*)?\s*$/u)?.[1]?.concat("秒") ?? opt;
  }
  return opt;
}

/** 多行内容与字段标题分行，避免第 1 段挤在标题后、后续段落另起一行。 */
export function formatPresetFieldValue(field: PresetField, rawValue: string, includeLabel: boolean): string {
  let userValue = rawValue.trim();
  if (!userValue) return "";

  // 转义行首的编号，保留逐行纯文本排版，避免 Markdown 自动转换为有序列表。
  if (field.type === "textarea") {
    userValue = userValue.replace(/^(\d+)\. /gm, "$1\\. ");
  }

  if (field.contentPrefix) {
    const separator = field.type === "textarea" && !field.contentPrefix.endsWith("\n") ? "\n" : "";
    return `${field.contentPrefix}${separator}${userValue}`;
  }

  if (!includeLabel) return userValue;

  const label = field.sendText || field.label;
  const separator = field.type === "textarea" ? "\n" : "";
  return `${label}：${separator}${userValue}`;
}

/** 让“例如：”独占一行，使第 1、2 段从同一列开始。 */
export function formatTextareaPlaceholder(placeholder: string): string {
  return placeholder.replace(/(例如[：:])\s*(?=\d+\.)/, "$1\n");
}

function isSelectField(field: PresetField): boolean {
  return field.type === "select" || (field.type === "text" && Boolean(field.options?.length));
}

export function PresetDialog({ agentId, agentName, agentIconUrl, fields, onStart, onSkip, onClose, onCloseAutoFocus, preview = false, previewToken }: PresetDialogProps) {
  const highEnergy = agentId === STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID;
  const [outfit, setOutfit] = useState("");
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(
    fields.flatMap((field) => {
      const value = field.defaultValue?.trim();
      return value && (!isSelectField(field) || field.options.includes(value)) ? [[field.id, value]] : [];
    }),
  ));
  const [showValidation, setShowValidation] = useState(false);
  const [sendLabel, setSendLabel] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    fields.forEach(f => {
      init[f.id] = f.sendLabel ?? !f.contentPrefix;
    });
    return init;
  });

  const { fields: layout, textareaRows } = getAgentIntakeLayout(fields);
  const sortedFields = layout.map(({ field }) => field);

  const handleChange = (fieldId: string, value: string) => {
    setValues((prev) => ({ ...prev, [fieldId]: value }));
  };

  const handleStart = () => {
    // 检查必填字段
    const missing = sortedFields.filter(
      (f) => f.required && !values[f.id]?.trim()
    );
    if (missing.length > 0) {
      setShowValidation(true);
      document.getElementById(`preset-${missing[0].id}`)?.focus();
      return;
    }

    // 构建发送值：根据sendLabel开关决定是否带上标签
    const sendValues: Record<string, string> = {};
    sortedFields.forEach(f => {
      const original = values[f.id] || "";
      const submitted = highEnergy && f.id === "special_notes" ? highEnergyNotes(original, outfit) : original;
      const formattedValue = formatPresetFieldValue(f, submitted, sendLabel[f.id]);
      if (formattedValue) sendValues[f.id] = formattedValue;
    });

    onStart(sendValues);
  };

  // 渲染单个字段
  const renderField = (field: PresetField) => {
    const isSelect = isSelectField(field);
    const isTextarea = field.type === "textarea";
    const invalid = showValidation && field.required && !values[field.id]?.trim();
    // 动画风格的选择器只保留清晰的操作提示；长说明放进 title，避免把两列弹窗标签挤变形。
    const displayLabel = field.id === "animation_style" ? "选择动画风格" : field.label;

    return (
      <div key={field.id} className="w-full">
        {/* 标签行 */}
        <div className="flex items-center mb-1.5 min-w-0">
          <label
            htmlFor={`preset-${field.id}`}
            className="flex min-w-0 items-center gap-1 text-sm font-medium text-[var(--foreground)]"
            title={field.description || undefined}
          >
            <span className="min-w-0 break-words">{displayLabel}</span>
            {field.required && <span className="text-[var(--destructive)] text-[11px]">*</span>}
          </label>
        </div>

        {/* 文本输入 */}
        {!isSelect && !isTextarea && (
          <input
            id={`preset-${field.id}`}
            type="text"
            aria-required={field.required || undefined}
            aria-invalid={invalid || undefined}
            value={values[field.id] || ""}
            onChange={(e) => handleChange(field.id, e.target.value)}
            placeholder={field.placeholder}
            className="w-full px-3 py-2 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] placeholder:opacity-60 focus:outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/30 transition-colors"
          />
        )}

        {/* 多行文本输入 */}
        {isTextarea && (
          <textarea
            id={`preset-${field.id}`}
            aria-required={field.required || undefined}
            aria-invalid={invalid || undefined}
            value={values[field.id] || ""}
            onChange={(e) => handleChange(field.id, e.target.value)}
            placeholder={formatTextareaPlaceholder(field.placeholder)}
            rows={textareaRows}
            className="w-full px-3 py-2 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--foreground)] text-left placeholder:text-[var(--muted-foreground)] placeholder:opacity-60 focus:outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/30 transition-colors resize-y min-h-[80px] whitespace-pre-wrap"
          />
        )}

        {/* 下拉选择 */}
        {isSelect && (
          <div className="relative group">
            <select
              id={`preset-${field.id}`}
              aria-required={field.required || undefined}
              aria-invalid={invalid || undefined}
              value={values[field.id] || ""}
              onChange={(e) => handleChange(field.id, e.target.value)}
              className="w-full px-3 py-2 pr-8 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--foreground)] appearance-none focus:outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/30 transition-colors cursor-pointer"
            >
              <option value="" disabled={field.required} hidden={field.required}>
                {field.placeholder || "请选择"}
              </option>
              {field.options.map((opt, idx) => (
                <option key={idx} value={opt} className="bg-[var(--card)] text-[var(--foreground)]">
                  {getDisplayText(opt, field.id, agentId)}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--primary)] pointer-events-none opacity-80 group-hover:opacity-100 transition-opacity" />
          </div>
        )}
      </div>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className={styles.surface}
        data-testid="agent-preset-intake"
        data-intake-preview={preview || undefined}
        aria-describedby={undefined}
        showCloseButton={false}
      >
        <AgentIntakeHeader agentId={agentId} agentName={agentName} iconUrl={agentIconUrl} />
        <button type="button" onClick={onClose} aria-label="关闭接收卡" data-slot="dialog-close">
          <X className="size-4" />
        </button>

        {/* 字段区域 - 2列网格；textarea 与奇数分组的末项跨2列 */}
        <div className={styles.body}>
          <div className={styles.pair}>
            {layout.map(({ field, fullWidth }) => (
              <div key={field.id} className={fullWidth ? styles.fullWidth : undefined}>
                  {highEnergy && field.id === "special_notes" && (
                    <HighEnergyOutfitPicker value={outfit} choose={setOutfit} token={previewToken}
                      reference={/参考|selected|reference/i.test(values.visual_asset_mode || "")} />
                  )}
                {renderField(field)}
              </div>
            ))}
          </div>
        </div>

        {/* 底部按钮 */}
        <DialogFooter className={styles.footer}>
          {showValidation && sortedFields.some((field) => field.required && !values[field.id]?.trim()) && (
            <span role="status" className={styles.validation}>请填写标有 * 的必填项</span>
          )}
          {preview && <span className={styles.note}>预览模式 · 不发送或保存</span>}
          <button type="button" onClick={onSkip}>跳过</button>
          <button type="button" onClick={handleStart} className={styles.primary}>
            <Send className="size-4" aria-hidden="true" />
            开始
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
