import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { requireServerSecret } from "@/lib/server-secrets";
import { storyboardGrokPlan, type VideoGenerateParams, type VideoModelConfig } from "@/lib/video-adapter";

export function isLocalVideoWorker() {
  if (process.env.LOCAL_ACCEPTANCE_PREVIEW !== "true") return false;
  try { return new URL(process.env.COZE_SUPABASE_URL || "").hostname === "127.0.0.1"; }
  catch { return false; }
}

// Outside the local preview the web server and the dedicated worker are
// enabled together only after the migration has been installed.
export function workspaceVideoEnabled() {
  return isLocalVideoWorker() || process.env.WORKSPACE_VIDEO_QUEUE === "1";
}

type Identity = { taskIdInternal: string; userId: string; requestFingerprint: string };
type Inputs = {
  params: Omit<VideoGenerateParams, "inputOwnerId" | "onProviderRequest">;
  storyboard: boolean;
  panels?: string[];
};

export class StoryboardLayoutError extends Error {
  constructor(count: 4 | 5 = 4) {
    super(count === 5 ? "五格分镜首帧无法确认，视频未提交。请使用上两排各两格、下方一格全宽、白色细分隔线和独立英文底栏的原图。" : "这张分镜图没能分成四张独立画面，视频未提交。请换用分隔线清晰的四格原图，图注放在整图底部或每排下方。");
  }
}

// Functions and image buffers do not survive JSON serialization. Split only
// verified boards, and keep temporary URLs inside the sealed queue payload.
export async function prepareWorkspaceInputs(config: VideoModelConfig, params: VideoGenerateParams,
  storyboard: boolean, prepare?: VideoGenerateParams["prepareStoryboardPanels"]): Promise<Inputs> {
  if (!storyboard || !params.imageUrl || config.protocol_type !== "secure_skill_grok_video") {
    return { params, storyboard };
  }
  const plan = storyboardGrokPlan(config, { ...params, storyboardBoardReference: true });
  if (!plan.fourShots && !plan.fiveShots) return { params, storyboard };
  const panels = plan.fiveShots ? await prepare?.(true, 5) : await prepare?.(!plan.referenceBoard);
  if (plan.fiveShots && !panels) throw new StoryboardLayoutError(5);
  // A numbered action sequence can also describe an ordinary photo. Only
  // require a successful split when the script explicitly describes a board.
  if (!panels && /整板|分镜板|四宫格|四格分镜|底栏|格线|2\s*[×x*]\s*2|contact sheet/iu.test(params.prompt)) {
    throw new StoryboardLayoutError();
  }
  if (panels && panels.length !== (plan.referenceBoard ? 4 : 1)) throw Error("STORYBOARD_PANEL_COUNT_INVALID");
  return panels ? { params, storyboard, panels } : { params, storyboard };
}

function keyAndBinding(id: Identity) {
  const binding = Buffer.from(JSON.stringify([id.taskIdInternal, id.userId, id.requestFingerprint]));
  const key = Buffer.from(hkdfSync("sha256", requireServerSecret("JWT_SECRET"),
    "workspace-video-queue.v1", binding, 32));
  return { key, binding };
}

// Persist only the prepared adapter parameters, never request headers, cookies,
// the full model row or the resolved provider key. Signed inputs stay sealed.
export function sealWorkspaceVideo(id: Identity, inputs: Inputs) {
  const { key, binding } = keyAndBinding(id);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(binding);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(inputs), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function openWorkspaceVideo(id: Identity, payload: string): Inputs {
  const { key, binding } = keyAndBinding(id);
  const bytes = Buffer.from(payload, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAAD(binding);
  decipher.setAuthTag(bytes.subarray(12, 28));
  const inputs: Inputs = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
  if (inputs.storyboard) {
    inputs.params.storyboardBoardReference = true;
    const panels = inputs.panels;
    if (panels) inputs.params.prepareStoryboardPanels = async () => panels;
  }
  return inputs;
}
