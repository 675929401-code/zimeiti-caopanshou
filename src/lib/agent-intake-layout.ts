import type { AgentPresetField } from "./agent-preset-schema";

/** Preserve configured order. Each textarea begins its own row. */
export function getAgentIntakeLayout<T extends Pick<AgentPresetField, "type" | "order">>(fields: readonly T[]) {
  const sorted = [...fields].sort((a, b) => a.order - b.order);
  let shortFieldsInRow = 0;
  let textareaCount = 0;

  const layout = sorted.map((field, index) => {
    if (field.type === "textarea") {
      textareaCount += 1;
      shortFieldsInRow = 0;
      return { field, fullWidth: true };
    }
    shortFieldsInRow = (shortFieldsInRow + 1) % 2;
    const lastInGroup = index === sorted.length - 1 || sorted[index + 1].type === "textarea";
    return { field, fullWidth: lastInGroup && shortFieldsInRow === 1 };
  });

  const textareaRows = sorted.length < 4 ? 5 : textareaCount >= 4 && sorted.length > 4 ? 3 : 4;
  return { fields: layout, textareaRows };
}
