// Read public metadata from the local application only. Build requests in memory, never send them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInNewContext, Script } from "node:vm";
import ts from "typescript";
import * as video from "../src/lib/video-model-capabilities.ts";
import * as modelStatus from "../src/lib/video-model-public-status.ts";
import { readVideoDurationBehavior } from "../src/lib/video-duration-behavior.ts";
import { storyboardCastIssue } from "../src/lib/storyboard-smart-continuity.ts";
import { getImageModelCapabilities } from "../src/lib/image-model-capabilities.ts";
import { parsePublicImageResolutionPrices } from "../src/lib/image-resolution-pricing.ts";
import { resolveStoryboardAutomaticVideoInputs } from "../src/lib/storyboard-automatic-video-inputs.ts";
import { needsStoryboardVideoSubmission, storyboardVideoFitsFilter, storyboardVideoInputModeIssue,
  resolveStoryboardVideoSelection } from "../src/lib/storyboard-video-model-selection.ts";

const source = readFileSync("src/components/storyboard-workbench.tsx", "utf8");
const tree = ts.createSourceFile("workbench.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(["firstText","firstNumber","firstOptionalNumber","firstOptionalBoolean","firstBoolean","stringList",
  "numberList","isWorkbenchRatio","normalizeVideoModel","normalizeImageModel","normalizeImageFamily"]);
const functions = tree.statements.filter(n => ts.isFunctionDeclaration(n) && names.has(n.name?.text));
assert.equal(functions.length, names.size);
const constants = tree.statements.filter(ts.isVariableStatement).flatMap(s=>s.declarationList.declarations)
  .filter(d=>["WORKBENCH_RATIOS","MAX_REFERENCES"].includes(d.name.getText(tree))).map(d=>"const "+d.getText(tree)+";");
const code = [...constants, ...functions.map(n => n.getText(tree)), "({normalizeImageModel,normalizeVideoModel,MAX_REFERENCES});"].join("\n");
const workspace = runInNewContext(ts.transpileModule(code, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,
  { ...video, ...modelStatus, parsePublicImageResolutionPrices, readVideoDurationBehavior });

// Execute the actual /api/video/generate body expression, never the transport.
// The quote and consent are inert fixtures, not authoritative prices.
const bodies = [];
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(tree) === "fetchStoryboardJson"
      && node.arguments[0]?.text === "/api/video/generate") {
    const body = node.arguments[1].properties.find(p => p.name?.getText(tree) === "body");
    assert.equal(body.initializer.expression.getText(tree), "JSON.stringify");
    bodies.push(body.initializer.getText(tree));
  }
  ts.forEachChild(node, visit);
}
visit(tree);
assert.equal(bodies.length, 1);
const serialize = new Script(bodies[0]);
const request = createContext({
  quotedPrice: 1.23, videoChargeInMinorUnits: video.videoChargeInMinorUnits,
  current: {id: "fixture-project", title: "分镜测试"}, card: {order: 1}, stableVideoClientRequestId: "fixture-only",
});

async function catalog(route) {
  const res = await fetch("http://127.0.0.1:5000/api/"+route+"?surface=storyboard-workbench",
    {method:"GET",redirect:"error",signal:AbortSignal.timeout(10000)});
  assert(res.ok);
  const {models} = await res.json();
  assert(models?.length);
  assert.equal(new Set(models.map(m => m.id)).size, models.length);
  return models;
}
const [images, videos] = await Promise.all([catalog("cover-models"),catalog("video/models")]);
const stats = { images: images.length, video: videos.length, imageReferences:0, multiSubject:0, linked:0,
  textOnly:0, requiresOtherInputs:0, paused:0, secondsWithBoard:0, combinations:0, channel:{}, audioInput:0, audioToggle:0 };
for(const row of images){
  const model=workspace.normalizeImageModel(row);
  const caps=getImageModelCapabilities(model);
  assert.equal(model.id, row.id);
  assert.equal(caps.supportsReferenceInput, row.capabilities.supportsReferenceInput);
  assert.equal(Math.min(workspace.MAX_REFERENCES,caps.maxReferenceImages),Math.min(workspace.MAX_REFERENCES,row.capabilities.maxReferenceImages));
  if(caps.supportsReferenceInput)stats.imageReferences++;
  if(caps.maxCharacterReferences>1)stats.multiSubject++;
}
const pair=[{role:"character"},{role:"character"}];
assert.match(storyboardCastIssue(pair,1),/最多支持 1 个/);
assert.equal(storyboardCastIssue(pair,2),"");
assert.equal(storyboardCastIssue([{role:"character"},{role:"environment"}],1),"");
const imageUrl = "https://assets.example.invalid/shot.jpg";
const card={videoPrompt:"拿起桌上的杯子",imageUrl,videoInputs:{referenceAudioUrls:["https://assets.example.invalid/stale.mp3"]}};
for (const row of videos) {
  const model=workspace.normalizeVideoModel(row);
  const caps=row.capabilities;
  assert.equal(model.id, row.id);
  assert.equal(model.billingUnit,caps.billingUnit);
  if(caps.supportsAudioInput) stats.audioInput++;
  if(caps.supportsGenerateAudioToggle) stats.audioToggle++;
  const withBoard=resolveStoryboardAutomaticVideoInputs(model,card);
  const label = model.name + " 渠道" + row.variantLabel;
  const issue = storyboardVideoInputModeIssue(model);
  if(issue) {assert(withBoard.issue);stats.requiresOtherInputs++;continue;}
  if(!caps.available || !caps.generationReady || !caps.priceReady){stats.paused++;continue;}
  // Anonymous metadata omits prices. Only test input routing here, never imply a verified price.
  const ready={...model,priceReady:caps.priceReady};
  assert.equal(withBoard.issue,"",label + ": " + withBoard.issue);
  assert.equal(storyboardVideoFitsFilter(ready,"image","",label),withBoard.usesStoryboardImage,label);
  const seconds=storyboardVideoFitsFilter(ready,"second","",label);
  assert.equal(seconds,withBoard.usesStoryboardImage && caps.billingUnit==="output_second",label);
  if(seconds)stats.secondsWithBoard++;
  if(withBoard.usesStoryboardImage){
    assert.equal(withBoard.requestFields.image_url,imageUrl,label);
    assert.deepEqual(Object.keys(withBoard.requestFields),["image_url"]);
    assert(resolveStoryboardAutomaticVideoInputs(model,{videoPrompt:card.videoPrompt}).issue);
    stats.linked++;
  }else{
    assert.deepEqual(withBoard.requestFields,{},label);
    assert(!caps.requiresImage && !caps.requiresFirstFrame && !caps.minReferenceImages);
    stats.textOnly++;
  }
  const channel = row.variantLabel || "default";
  stats.channel[channel] = (stats.channel[channel]||0)+1;
  for(const resolution of model.resolutionOptions) for(const duration of video.getVideoTargetDurationOptions(model)){
    for(const ratio of model.aspectRatios){
      const fit=resolveStoryboardVideoSelection(model,{resolution,duration,ratio});
      assert.equal(fit.duration,duration,label);
      assert.equal(fit.resolution,resolution,label);
      assert.equal(fit.ratio,ratio,label);
      Object.assign(request, {model, duration, submissionAspectRatio:ratio, resolution,
        tokenBilling: model.billingUnit==="token" ? {priceVersion:"fixture-only"} : undefined,
        submissionVideoInputs:withBoard, executionPrompt:card.videoPrompt});
      const body = JSON.parse(serialize.runInContext(request));
      assert.equal(body.model_id, row.id, label);
      assert.equal(body.duration, duration, label);
      assert.equal(body.aspect_ratio, ratio, label);
      assert.equal(body.resolution_tier, resolution, label);
      assert.equal(body.prompt, card.videoPrompt);
      assert.equal(body.surface, "storyboard-workbench");
      assert.equal(body.client_request_id, "fixture-only");
      assert.equal(body.image_url, withBoard.usesStoryboardImage ? imageUrl : undefined, label);
      assert(!JSON.stringify(body).includes("stale.mp3"));
      assert.equal(body.quoted_video_charge_fen, model.billingUnit==="token" ? undefined : 123);
      assert.equal(Boolean(body.tokenBilling),model.billingUnit==="token");
      stats.combinations++;
    }
  }
}
assert.equal(stats.linked+stats.textOnly+stats.requiresOtherInputs+stats.paused,stats.video);
assert.deepEqual(["idle","running","queued","done","failed","cancelled"].map(videoStatus =>
  needsStoryboardVideoSubmission({videoStatus,videoRetryable:true})),[true,false,false,false,true,true]);
assert(!needsStoryboardVideoSubmission({videoStatus:"failed",videoRetryable:false}));
console.log(JSON.stringify({...stats,providerRequests:0,priceVerification:false}));
