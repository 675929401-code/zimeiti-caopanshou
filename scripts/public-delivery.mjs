// Inventory the development public tree BEFORE the release snapshot filters it.
// The release repo contains only the generated list. No discovery ever reads member uploads.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const sort = (a,b) => a.localeCompare(b,"en");
const digest = b => createHash("sha256").update(b).digest("hex");
const legacyFile = "deploy/manifests/public-local-only.v1.json";
const trackFile = "deploy/manifests/public-code-track.v1.txt";
const policyFile = "deploy/policies/release-policy.json";
const inTree = (p, prefix) => p===prefix || p.startsWith(prefix+"/");
const autoMedia = /^public\/(?:commerce|ip-guide|commerce-video-families)\/(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|svg|mp4|webm)$/u;
const allowedOcr = /^public\/creator-ocr\/(?:chi_sim\.traineddata\.gz|eng\.traineddata\.gz|tesseract-core-lstm\.wasm\.js|tesseract\.min\.js|worker\.min\.js|LICENSE(?:\.md)?|(?:worker|tesseract)\.min\.js\.LICENSE\.txt)$/u;

function walk(root, dir, skip, visit) {
  const abs = path.join(root,dir);
  assert(!fs.lstatSync(abs).isSymbolicLink(),"unsafe directory "+dir);
  for (const e of fs.readdirSync(abs,{withFileTypes:true})) {
    const rel=dir+"/"+e.name;
    if(skip(rel)) continue;
    assert(!e.isSymbolicLink(),"public link needs review: "+rel);
    if(e.isDirectory()) walk(root,rel,skip,visit);
    else if(e.isFile()) visit(rel);
    else throw Error("unknown public entry "+rel);
  }
}
function update(root, rel, data) {
  const target=path.join(root,rel);
  if(fs.readFileSync(target,"utf8").replaceAll("\r\n","\n")===data) return;
  const tmp=target+".tmp-"+process.pid;
  fs.writeFileSync(tmp,data,{flag:"wx"});
  fs.renameSync(tmp,target);
}
export function checkPublicDelivery(root,{write=false}={}) {
  const load=p=>JSON.parse(fs.readFileSync(path.join(root,p),"utf8"));
  const policy=load(policyFile), src=policy.source, external=policy.assets.externalRoots;
  const code=fs.readFileSync(path.join(root,trackFile),"utf8").trim().split(/\r?\n/u).map(p=>"public/"+p);
  const selected=new Set([...code,"public/version.json"]);
  assert.equal(selected.size,code.length+1,"duplicate public code path");
  const ignored=[...policy.runtime.mutablePaths,...policy.runtime.secretPaths,...policy.assets.forbiddenPublicRoots];
  const skip=p=>ignored.some(d=>inTree(p,d));
  const asset=p=>external.some(d=>inTree(p,d));
  const local=new Map(load(legacyFile).files.map(x=>[x.path,x.sha256]));
  const discovered=[], unknown=[], referenced=[], seen=new Set();
  for(const rel of selected) {
    assert(rel.startsWith("public/")&&!rel.includes("..")&&!rel.includes("\\")&&!skip(rel),"invalid public code path "+rel);
    const file=path.join(root,rel);
    assert(fs.existsSync(file)&&fs.lstatSync(file).isFile(),"missing required file "+rel);
  }
  walk(root,"public",skip,rel=>{
    const key=rel.toLowerCase();
    assert(!seen.has(key),"case-colliding path "+rel);
    seen.add(key);
    if(selected.has(rel)||asset(rel)) return;
    if(local.has(rel)&&digest(fs.readFileSync(path.join(root,rel)))===local.get(rel)) return;
    if((autoMedia.test(rel)||allowedOcr.test(rel))&&!rel.split("/").some(x=>x.startsWith(".")||x.includes(".."))) {
      if(fs.statSync(path.join(root,rel)).size>src.maxFileBytes) throw Error("large asset needs external storage "+rel);
      discovered.push(rel);
    } else unknown.push(rel);
  });
  // A missing file cannot be found by a directory walk. Check literal URLs independently.
  const externalFiles = new Set(load(policy.assets.manifest).files.map(x=>x.path));
  const available=new Set([...selected,...discovered,...externalFiles]);
  walk(root,"src",p=>p.endsWith("/node_modules")||p.endsWith("/__tests__"),rel=>{
    if(!/\.(?:tsx?|jsx?|css|mjs)$/u.test(rel)||/\.(?:spec|test)\./u.test(rel))return;
    const s=fs.readFileSync(path.join(root,rel),"utf8");
    for(const m of s.matchAll(/["'\x60(]\/([a-zA-Z0-9_.-]+(?:\/[\w.-]+)*\.(?:svg|png|webp|jpe?g|gif|mp4|webm|wav|mp3|woff2?|js|traineddata\.gz))(?=["'\x60)?#])/gu)){
      if (/\+\s*$/u.test(s.slice(Math.max(0,m.index-32),m.index))) continue; // concatenated suffix, not an absolute URL
      const p="public/"+m[1];
      if(skip(p)||/^public\/(?:api|_next|voice-app)\//u.test(p))continue;
      if(!available.has(p)) referenced.push(rel+" -> "+p);
    }
  });
  if(unknown.length||referenced.length) throw Error("unclassified or missing public resources:\n"+[...unknown,...new Set(referenced)].sort(sort).slice(0,60).join("\n"));
  if(write) for(const p of discovered) selected.add(p);
  else assert(!discovered.length,"public resources missing from candidate: "+discovered.sort(sort).join(", "));
  const paths=Array.from(selected).sort(sort);
  if(write) {
    src.publicSourcePaths=paths;
    src.requiredBuildPaths=paths;
    update(root,trackFile,paths.filter(p=>p!=="public/version.json").map(p=>p.slice(7)).join("\n")+"\n");
    update(root,policyFile,JSON.stringify(policy,null,2)+"\n");
  }
  assert.deepEqual(src.publicSourcePaths,paths,"public source lists disagree");
  assert.deepEqual(src.requiredBuildPaths,paths,"public build requirements disagree");
  return {code:paths.length,external:externalFiles.size,added:discovered.length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(JSON.stringify(checkPublicDelivery(process.cwd(),{write:process.argv.includes("--write")})));
}
