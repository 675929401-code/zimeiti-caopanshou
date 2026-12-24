import type { OperationPerformanceTrace } from "./operation-performance-trace";
import { SseEventStreamDecoder, type DecodedSseEvent } from "./sse-stream-decoder";

/** Observe the delivered protocol, without cloning, withholding or rewriting bytes. */
export function observeLlmPerformanceResponse(
  response: Response,
  trace: OperationPerformanceTrace | null,
): Response {
  if (!trace) return response;
  const sse = response.headers.get("content-type")?.toLowerCase().includes("text/event-stream") === true;
  const decoder = sse ? new SseEventStreamDecoder() : null;
  let completed = false;
  let billingComplete = false;
  let firstByteMs: number | null = null;
  let firstProgressMs: number | null = null;
  let firstReasoningMs: number | null = null;
  let firstAnswerMs: number | null = null;
  let settlementMs: number | null = null;
  let delivery: "live" | "buffered" | null = null;
  let businessError: { outcome: "error" | "unknown"; errorCode: string } | null = null;
  const inspect = (events: DecodedSseEvent[]) => {
    for (const event of events) {
      if (event.data.trim() === "[DONE]" || event.event === "done" || event.event === "conversation.chat.completed") completed = true;
      let payload: {
        type?: unknown;
        stream_delivery?: unknown;
        received_chars?: unknown;
        activity?: unknown;
        delta?: unknown;
        choices?: Array<{ delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }; message?: { content?: unknown } }>;
        billing_complete?: unknown;
        error?: unknown;
        code?: unknown;
        reconciliation_required?: unknown;
      };
      try { payload = JSON.parse(event.data); } catch {
        if (event.event === "error" && !businessError) businessError = { outcome: "error", errorCode: "LLM_RESPONSE_ERROR" };
        continue;
      }
      if (!payload || typeof payload !== "object") continue;
      if (payload.type === "stream_delivery" && (payload.stream_delivery === "buffered" || payload.stream_delivery === "live")) {
        delivery = payload.stream_delivery;
      }
      if (firstProgressMs === null && payload.type === "generation_progress"
        && (payload.activity === true || (typeof payload.received_chars === "number" && payload.received_chars > 0))) {
        firstProgressMs = trace.checkpoint("response.first_progress", { httpStatus: response.status }).elapsed_ms;
      }
      const choice = payload.choices?.[0];
      const reasoning = payload.type === "thinking_preview" ? payload.delta : choice?.delta?.reasoning_content || choice?.delta?.reasoning;
      if (firstReasoningMs === null && typeof reasoning === "string" && reasoning.trim()) {
        firstReasoningMs = trace.checkpoint("response.first_reasoning", { httpStatus: response.status }).elapsed_ms;
      }
      const answer = payload.type === "answer_preview" ? payload.delta : choice?.delta?.content ?? choice?.message?.content;
      if (firstAnswerMs === null && typeof answer === "string" && answer.trim()) {
        firstAnswerMs = trace.checkpoint("response.first_answer", { httpStatus: response.status }).elapsed_ms;
      }
      if (!billingComplete && payload.billing_complete === true) {
        billingComplete = true;
        settlementMs = trace.checkpoint("response.settlement", { httpStatus: response.status }).elapsed_ms;
      }
      if (payload.error || event.event === "error" || payload.reconciliation_required === true) {
        const code = typeof payload.code === "string" ? payload.code : "LLM_RESPONSE_ERROR";
        const unknown = payload.reconciliation_required === true || /UNKNOWN|RECONCILIATION|PERSISTENCE_FAILED/u.test(code);
        // Unknown settlement/persistence must not be overwritten by a later error.
        if (!businessError || unknown) businessError = { outcome: unknown ? "unknown" : "error", errorCode: code };
      }
    }
  };
  let terminalObserved = false;
  const terminal = (override?: { outcome: "error" | "cancelled"; errorCode: string }) => {
    if (terminalObserved) return;
    terminalObserved = true;
    const result = override || businessError || (!response.ok
      ? { outcome: "error" as const, errorCode: "LLM_RESPONSE_ERROR" }
      : sse && !(completed && (billingComplete || response.headers.get("X-LLM-Guarded") === "true"))
        ? { outcome: "unknown" as const, errorCode: "LLM_STREAM_TERMINAL_UNKNOWN" }
        : { outcome: "success" as const, errorCode: null });
    const event = trace.checkpoint("response.terminal", { ...result, httpStatus: response.status });
    // Keep slow-stream diagnostics in the service log. The operation recorder
    // continues to retain only faults, and receives no new successful writes.
    const slowAnswer = (firstAnswerMs ?? event.elapsed_ms) >= 12_000;
    const slowClose = settlementMs !== null && event.elapsed_ms - settlementMs >= 4_000;
    if (sse && (slowAnswer || slowClose || process.env.LLM_CHAT_PERFORMANCE_LOG === "1")) {
      console.info("[LLM_STREAM_TIMING]", JSON.stringify({
        traceId: event.trace_id, delivery, outcome: event.outcome,
        firstByteMs, firstProgressMs, firstReasoningMs, firstAnswerMs, settlementMs, finishedMs: event.elapsed_ms,
      }));
    }
  };
  if (!response.body) {
    trace.checkpoint("response.first_byte", { httpStatus: response.status });
    terminal();
    return response;
  }
  const reader = response.body.getReader();
  let firstChunkObserved = false;
  const observedBody = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (terminalObserved) return;
        if (done) {
          if (decoder) inspect(decoder.finish());
          terminal();
          controller.close();
          return;
        }
        if (!firstChunkObserved) {
          // A heartbeat is a byte, not a provider answer.
          firstByteMs = trace.checkpoint("response.first_byte", { httpStatus: response.status }).elapsed_ms;
          firstChunkObserved = true;
        }
        if (decoder) inspect(decoder.push(value));
        controller.enqueue(value);
      } catch (error) {
        if (!terminalObserved) {
          terminal({ outcome: "error", errorCode: "LLM_STREAM_OBSERVE_FAILED" });
          controller.error(error);
        }
      }
    },
    async cancel(reason) {
      terminal({ outcome: "cancelled", errorCode: "LLM_STREAM_CANCELLED" });
      await reader.cancel(reason).catch(() => undefined);
    },
  }, { highWaterMark: 0 });
  return new Response(observedBody, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}
