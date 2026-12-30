import { getTokenFromHeaders, verifyToken } from "@/lib/auth";
import type { PublicModelDto } from "@/lib/public-model-dto";

// Direct server callers use the same catalog to bind a quote to an order.
// The marker belongs to this Request object and cannot arrive in an HTTP request.
export class BillingCatalogRequest extends Request {}

// Internal read after the workspace-admin permission check. Use the same
// channel listing as a member without granting access to a member's rates.
export class WorkspaceDirectoryReadbackRequest extends Request {}

export async function catalogRatesForMember(request?: Request) {
  if (request instanceof BillingCatalogRequest) return true;
  const token = request && getTokenFromHeaders(request.headers);
  return Boolean(token && await verifyToken(token));
}

export function withoutCatalogRates({publicPrice, tokenPricing, capabilities, ...model}: PublicModelDto) {
  const {resolutionPrices, referenceImageUnitPrice, explicitlyFree, ...publicCapabilities} = capabilities;
  return {...model, capabilities: publicCapabilities};
}
