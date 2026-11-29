import { AUTODL_H3_SELFHOST_PROTOCOL } from "@/lib/autodl-h3-selfhost";
import { RETIRED_MODEL_PROVIDER } from "@/lib/model-retirement";

export function isRetiredVideoWorkspaceModel(model: Record<string, unknown>): boolean {
  return model.provider === RETIRED_MODEL_PROVIDER
    || model.protocol_type === AUTODL_H3_SELFHOST_PROTOCOL
    || model.protocol_type === "autodl_comfyui_workflow";
}
