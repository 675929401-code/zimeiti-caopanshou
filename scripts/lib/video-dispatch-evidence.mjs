import { readFile } from "node:fs/promises";

function projectReceipt(receipt, modelId, protocol) {
  return {
    modelId,
    protocol,
    submittedModel: receipt.submittedModel || null,
    submittedWorkflow: receipt.submittedWorkflow || null,
    endpointHost: receipt.endpointHost,
  };
}

/** Current orders use the authorized database receipt. A legacy order may have only local historical evidence. */
export async function readVideoDispatchEvidence({ readRows, ownerId, requestId, legacyPaths }) {
  const rows = await readRows("video_tasks",
    "model_id,routing_snapshot_hash,route_protocol:routing_snapshot->>protocolType,provider_dispatch_receipt",
    { user_id: "eq." + ownerId, client_request_id: "eq." + requestId, limit: "2" });
  if (rows.length > 1) throw new Error("More than one video order matches this request");
  const task = rows[0];
  const receipt = task?.provider_dispatch_receipt;
  if (receipt) {
    if (!Array.isArray(receipt.requests) || !task.routing_snapshot_hash || !task.route_protocol) {
      throw new Error("Stored provider dispatch receipt has no matching routing configuration");
    }
    return receipt.requests.map(request => {
      if (request.routingConfigVersion !== task.routing_snapshot_hash || !request.endpointHost) {
        throw new Error("Stored provider dispatch receipt does not match the order");
      }
      return projectReceipt(request, task.model_id, task.route_protocol);
    });
  }

  const records = [];
  for (const file of legacyPaths) {
    let contents;
    try { contents = await readFile(file, "utf8"); }
    catch (error) { if (error.code === "ENOENT") continue; else throw error; }
    for (const line of contents.split(/\r?\n/u)) {
      let stored;
      try { stored = JSON.parse(line); } catch { continue; }
      if (stored?.phase !== "provider_dispatch" || stored.clientRequestId !== requestId) continue;
      records.push(projectReceipt(stored, stored.modelId, stored.protocol));
    }
  }
  return records;
}
