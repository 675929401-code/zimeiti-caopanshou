import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { faultTraceId, recordServerOperationPerformanceEventBestEffort } from "@/lib/operation-flight-recorder";
import { createOperationPerformanceTrace, type OperationPerformancePhase } from "@/lib/operation-performance-trace";

const context = new WeakMap<Request, { order?: string; phase: OperationPerformancePhase }>();
export function observePayment(request: Request, order: string, phase: OperationPerformancePhase) {
  context.set(request, { order: createHash("sha256").update("order:" + order).digest("hex"), phase });
}

// Inspect only the HTTP result. Never consume a body, replay a handler or wait for telemetry.
export async function observedOperation<T extends Response>(
  request: NextRequest, operation: string, handle: (request: NextRequest) => Promise<T>,
): Promise<T> {
  const started = performance.now();
  let response: T | undefined;
  try {
    response = await handle(request);
    return response;
  } finally {
    if (!response || response.status >= 500) {
      try {
        const requestId = randomUUID();
        const link = context.get(request);
        const status = response?.status ?? 500;
        const trace = createOperationPerformanceTrace({
          domain: operation.startsWith("auth.") ? "auth" : operation.startsWith("admin.") || operation === "payment.refund" ? "admin" : "payment",
          operation, route: request.nextUrl.pathname,
          traceId: faultTraceId(request.headers.get("x-client-trace-id") || requestId),
          requestId, taskId: link?.order,
        }, async event => {
          const duration = Math.round(performance.now() - started);
          const saved = await recordServerOperationPerformanceEventBestEffort({ ...event, duration_ms: duration, elapsed_ms: duration });
          if (!saved) console.warn("[operation-fault]", { requestId, operation, status });
        });
        trace.checkpoint(link?.phase ?? (operation.startsWith("auth.") ? "auth.permission" : "response.terminal"), { outcome: "error", httpStatus: status, errorCode: "HTTP_" + status });
        response?.headers.set("x-fault-id", requestId);
      } catch { /* an immutable header or unavailable recorder cannot change the response */ }
    }
  }
}
