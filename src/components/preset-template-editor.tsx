"use client";

import React, { useState, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { Eye } from "lucide-react";
import { PresetDialog } from "@/components/preset-dialog";
import { bipStep } from "@/lib/business-ip/catalog";
import {
  createAgentPresetFieldId,
  normalizeAgentPresetFields,
  normalizeAgentPresetTemplate,
  type AgentPresetTemplateField,
  toAgentPresetEnvelope,
} from "@/lib/agent-preset-schema";

const BusinessIpIntakePreview = dynamic(
  () => import("@/components/chat/business-ip-intake").then((module) => module.BusinessIpIntakePreview),
  { ssr: false },
);

export type PresetTemplateField = AgentPresetTemplateField;

interface PresetTemplateEditorProps {
  value: PresetTemplateField[];
  onChange: (fields: PresetTemplateField[]) => void;
  agentName: string;
  agentId?: string;
  agentIconUrl?: string;
}

/**
 * Normalizes a raw JSON value into PresetTemplateField[].
 * Accepts AIWeb format ({type:"input"/"select", title, placeholder, options})
 * and our full format ({type:"text"/"select"/"textarea", label, ...}).
 * Extra fields are silently ignored.
 */
function normalizeJsonToFields(parsed: unknown): PresetTemplateField[] {
  return normalizeAgentPresetFields(parsed).sort((a, b) => a.order - b.order).map((field) => ({
    id: field.id,
    type: field.type === "text" ? "input" : field.type,
    title: field.label,
    placeholder: field.placeholder,
    order: field.order,
    options: field.options,
    required: field.required,
    contentPrefix: field.contentPrefix,
    sendLabel: field.sendLabel,
    sendText: field.sendText,
    description: field.description,
    defaultValue: field.defaultValue,
  }));
}

export function PresetTemplateEditor({ value, onChange, agentName, agentId, agentIconUrl }: PresetTemplateEditorProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewTriggerRef = useRef<HTMLButtonElement>(null);
  const dedicatedIntake = Boolean(bipStep(agentId));
  const previewFields = normalizeAgentPresetTemplate(value);
  const closePreview = () => setPreviewOpen(false);
  const restorePreviewFocus = (event: Event) => {
    event.preventDefault();
    previewTriggerRef.current?.focus();
  };
  const [mode, setMode] = useState<"template" | "json">("template");

  const addField = useCallback((type: "input" | "select" | "textarea") => {
    const newField: PresetTemplateField = {
      id: createAgentPresetFieldId(),
      type,
      title: "",
      placeholder: "",
      ...(type === "select" ? { options: [""] } : {}),
    };
    onChange([...value, newField]);
  }, [value, onChange]);

  const removeField = useCallback((index: number) => {
    onChange(value.filter((_, i) => i !== index));
  }, [value, onChange]);

  const updateField = useCallback((index: number, updates: Partial<PresetTemplateField>) => {
    const next = [...value];
    next[index] = { ...next[index], ...updates };
    onChange(next);
  }, [value, onChange]);

  const addOption = useCallback((fieldIndex: number) => {
    const next = [...value];
    const field = next[fieldIndex];
    if (field.type === "select") {
      field.options = [...(field.options || []), ""];
    }
    onChange(next);
  }, [value, onChange]);

  const removeOption = useCallback((fieldIndex: number, optionIndex: number) => {
    const next = [...value];
    const field = next[fieldIndex];
    if (field.type === "select") {
      field.options = (field.options || []).filter((_, i) => i !== optionIndex);
    }
    onChange(next);
  }, [value, onChange]);

  const updateOption = useCallback((fieldIndex: number, optionIndex: number, text: string) => {
    const next = [...value];
    const field = next[fieldIndex];
    if (field.type === "select" && field.options) {
      field.options[optionIndex] = text;
    }
    onChange(next);
  }, [value, onChange]);

  // Move field up/down
  const moveField = useCallback((index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= value.length) return;
    const next = [...value];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    onChange(next);
  }, [value, onChange]);

  // JSON mode
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState("");
  const updateJson = (text: string) => {
    setJsonText(text);
    if (!text.trim()) {
      setJsonError("");
      onChange([]);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      const fields = normalizeJsonToFields(parsed);
      const rawFields = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>).fields
          ?? (parsed as Record<string, unknown>).preset_fields
          ?? (parsed as Record<string, unknown>).presetFields
        : null;
      if (!Array.isArray(rawFields)) {
        setJsonError("请输入字段数组或包含 fields 的对象。");
        return;
      }
      if (fields.length === 0 && rawFields.length > 0) {
        setJsonError("请至少填写一个有效的字段名称。");
        return;
      }
      setJsonError("");
      onChange(fields);
    } catch {
      setJsonError("JSON 格式有误，请检查后再预览。");
    }
  };

  const switchToJson = useCallback(() => {
    setJsonText(JSON.stringify(toAgentPresetEnvelope(normalizeAgentPresetTemplate(value)), null, 2));
    setJsonError("");
    setMode("json");
  }, [value]);

  const inputCls =
    "w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/30 outline-none transition-colors";

  return (
    <div>
      <p className="mb-3 text-xs leading-5 text-[var(--muted-foreground)]">
        {dedicatedIntake
          ? "此智能体在应用广场使用专用表单。下方模板适用于通用入口。"
          : "添加字段后，用户打开智能体时会看到统一的表单弹窗。留空则直接进入聊天。"}
      </p>
      {/* Mode toggle */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button
          type="button"
          onClick={() => {
            if (mode === "json" && jsonError) return;
            setMode("template");
          }}
          className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${
            mode === "template"
              ? "bg-[var(--primary)] text-white"
              : "bg-[var(--background)] text-[var(--muted-foreground)] border border-[var(--border)] hover:border-[var(--primary)]"
          }`}
        >
          可视化编辑
        </button>
        <button
          type="button"
          onClick={() => {
            if (mode === "template") switchToJson();
            else setMode("json");
          }}
          className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${
            mode === "json"
              ? "bg-[var(--primary)] text-white"
              : "bg-[var(--background)] text-[var(--muted-foreground)] border border-[var(--border)] hover:border-[var(--primary)]"
          }`}
        >
          JSON 模式
        </button>
        <button
          ref={previewTriggerRef}
          type="button"
          aria-haspopup="dialog"
          disabled={!dedicatedIntake && (Boolean(jsonError) || !previewFields.length)}
          onClick={() => setPreviewOpen(true)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] disabled:cursor-default disabled:text-[var(--muted-foreground)]"
        >
          <Eye className="size-3.5" aria-hidden="true" />
          预览用户弹窗
        </button>
      </div>

      {mode === "template" ? (
        /* ========= Visual Template Editor ========= */
        <div className="space-y-3">
          {value.length === 0 && (
            <div className="text-center py-6 text-xs text-[var(--muted-foreground)] border-2 border-dashed border-[var(--border)] rounded-lg">
              暂无字段，点击下方按钮添加，或切换到「JSON 模式」粘贴代码
            </div>
          )}
          {value.map((field, index) => (
            <div
              key={field.id ?? index}
              className="relative p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] space-y-2"
            >
              {/* Header: type tabs + actions */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-mono text-[var(--muted-foreground)] mr-2">
                    {index + 1}.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(index, {
                        type: "input",
                        options: undefined,
                      })
                    }
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                      field.type === "input"
                        ? "bg-blue-500 text-white"
                        : "bg-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--border)]/80"
                    }`}
                  >
                    输入框
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(index, {
                        type: "textarea",
                        options: undefined,
                      })
                    }
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                      field.type === "textarea"
                        ? "bg-purple-500 text-white"
                        : "bg-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--border)]/80"
                    }`}
                  >
                    长文本
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(index, {
                        type: "select",
                        options: field.options || [""],
                      })
                    }
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                      field.type === "select"
                        ? "bg-green-500 text-white"
                        : "bg-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--border)]/80"
                    }`}
                  >
                    下拉框
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveField(index, -1)}
                    disabled={index === 0}
                    className="p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-30 transition-colors"
                    title="上移"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="18 15 12 9 6 15" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveField(index, 1)}
                    disabled={index === value.length - 1}
                    className="p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-30 transition-colors"
                    title="下移"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeField(index)}
                    className="p-1 text-red-400 hover:text-red-600 transition-colors"
                    title="删除字段"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Field config */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--muted-foreground)] mb-0.5 block">
                    字段名称 <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={field.title}
                    onChange={(e) => updateField(index, { title: e.target.value })}
                    className={inputCls}
                    placeholder="例如: 您的姓名"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--muted-foreground)] mb-0.5 block">
                    提示文字
                  </label>
                  <input
                    value={field.placeholder}
                    onChange={(e) => updateField(index, { placeholder: e.target.value })}
                    className={inputCls}
                    placeholder="例如: 请输入您的姓名"
                  />
                </div>
              </div>

              {/* Dropdown options (select type only) */}
              {field.type === "select" && (
                <div>
                  <label className="text-[10px] text-[var(--muted-foreground)] mb-1 block">
                    下拉选项
                  </label>
                  <div className="space-y-1.5">
                    {(field.options || []).map((opt, oi) => (
                      <div key={oi} className="flex items-center gap-2">
                        <input
                          value={opt}
                          onChange={(e) => updateOption(index, oi, e.target.value)}
                          className={inputCls}
                          placeholder="选项内容"
                        />
                        <button
                          type="button"
                          onClick={() => removeOption(index, oi)}
                          className="p-1.5 text-red-400 hover:text-red-600 flex-shrink-0 transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addOption(index)}
                      className="text-xs text-green-600 hover:text-green-700 flex items-center gap-1 transition-colors"
                    >
                      <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      添加选项
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Add buttons */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => addField("input")}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-600 hover:bg-blue-500/20 transition-colors"
            >
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              添加输入框
            </button>
            <button
              type="button"
              onClick={() => addField("textarea")}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-600 hover:bg-purple-500/20 transition-colors"
            >
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              添加长文本
            </button>
            <button
              type="button"
              onClick={() => addField("select")}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-green-500/10 border border-green-500/30 text-green-600 hover:bg-green-500/20 transition-colors"
            >
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              添加下拉框
            </button>
          </div>
        </div>
      ) : (
        /* ========= JSON Mode ========= */
        <div className="space-y-2">
          <div className="p-2.5 rounded-lg bg-blue-500/5 border border-blue-500/20">
            <p className="text-[10px] text-blue-600 leading-relaxed">
              <strong>兼容格式说明：</strong>支持直接粘贴 AIWeb 或其他平台的 JSON 代码。
              识别 <code className="px-1 py-0.5 bg-blue-500/10 rounded text-[9px]">type: input / select / text / textarea</code>，
              <code className="px-1 py-0.5 bg-blue-500/10 rounded text-[9px]">title</code> 或 <code className="px-1 py-0.5 bg-blue-500/10 rounded text-[9px]">label</code> 均可作为字段名称，
              其余字段自动忽略。粘贴后点击「可视化编辑」即可预览效果。
            </p>
          </div>
          <textarea
            value={jsonText}
            onChange={(e) => updateJson(e.target.value)}
            className="w-full min-h-[200px] p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono text-xs leading-relaxed resize-y focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/30 outline-none"
            placeholder={`AIWeb 格式示例：\n[\n  {\n    "type": "input",\n    "title": "课程主题",\n    "placeholder": "请输入课程主题"\n  },\n  {\n    "type": "select",\n    "title": "课程形式",\n    "placeholder": "请选择",\n    "options": ["线上课程", "线下课程"]\n  }\n]\n\n也支持我们的完整格式：\n[\n  {\n    "type": "text",\n    "label": "课程主题",\n    "placeholder": "请输入课程主题",\n    "sendLabel": true\n  }\n]`}
          />
          {jsonError && (
            <p role="status" className="text-xs text-red-600">{jsonError}</p>
          )}
          <p className="text-[10px] text-[var(--muted-foreground)]">
            支持粘贴 AIWeb 字段数组或本平台的表单 JSON。
          </p>
        </div>
      )}
      {previewOpen && (dedicatedIntake && agentId ? (
        <BusinessIpIntakePreview
          agentId={agentId}
          agentName={agentName.trim() || "未命名智能体"}
          iconUrl={agentIconUrl}
          onClose={closePreview}
          onCloseAutoFocus={restorePreviewFocus}
        />
      ) : (
        <PresetDialog
          preview
          agentId={agentId}
          agentName={agentName.trim() || "未命名智能体"}
          agentIconUrl={agentIconUrl || ""}
          fields={previewFields}
          onClose={closePreview}
          onSkip={closePreview}
          onStart={closePreview}
          onCloseAutoFocus={restorePreviewFocus}
        />
      ))}
    </div>
  );
}
