import assert from "node:assert/strict";
import { buildSecureSkillImagePayload, type SecureSkillImageRequestInput } from "../src/lib/secure-skill-image-adapter";

const request: SecureSkillImageRequestInput = {
  modelName: "nano-banana-pro",
  prompt: "contract verification only",
  resolution: "4K",
  aspectRatio: "9:16",
  provider: "lconai",
  adapterContract: "openai_images_generations_v1",
  referenceImageUrls: ["https://example.com/reference.png"],
};

assert.deepEqual(buildSecureSkillImagePayload(request), {
  model: "nano-banana-pro", prompt: request.prompt, n: 1, size: "3072x5504",
  image: request.referenceImageUrls, response_format: "url",
});
assert.deepEqual(buildSecureSkillImagePayload({
  ...request, modelName: "gemini-3.1-flash-image", resolution: "2K", aspectRatio: "1:1",
  referenceImageUrls: [],
}), {
  model: "gemini-3.1-flash-image", prompt: request.prompt, n: 1, size: "2048x2048",
  response_format: "url",
});
assert.equal(buildSecureSkillImagePayload({ ...request, provider: "openai_compat" }).image_size, "4K");
assert.equal(buildSecureSkillImagePayload({ ...request, modelName: "gemini-3.1-flash-image-4k" }).image_size, "4K");
assert.throws(() => buildSecureSkillImagePayload({ ...request, resolution: "3K" }), /IMAGE_PROVIDER_CONTRACT_MISMATCH/u);

console.log("lconai synchronous image request contract passed");
