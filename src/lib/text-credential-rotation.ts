// Only a currently usable model can keep its legacy automatic context setting.
// Any additional edit or restoration goes through normal configuration validation.
export function isTextCredentialRotation(body: Record<string, unknown>, current: Record<string, unknown>,
  replacement: string | undefined): boolean {
  return body.model_type === "text" && typeof body.id === "string" && body.id === current.id &&
    Object.keys(body).length === 3 && Object.hasOwn(body, "api_key") && Boolean(replacement?.trim()) &&
    current.is_active === true && current.is_hidden === false && current.user_access === "available" &&
    current.token_billing_enabled === true && current.provider !== "retired_configuration";
}
