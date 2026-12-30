// Zero-network checks. Optional command line arguments are local test boards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { fitStoryboardStart, prepareStoryboardPanels, splitStoryboardPanels } from "../src/lib/server/storyboard-video-panels";

async function checkBoard(buffer: Buffer) {
  const regions = await splitStoryboardPanels(buffer);
  assert(regions && regions.length === 4, "Should identify four frames with a separate footer");
  const [a,b,c,d] = regions;
  assert(a.left < b.left && c.left < d.left && a.top < c.top && b.top < d.top);
  const input = { userId: "test-owner", reference: { schema: "generated_image_ref.v1" as const, recordId: "a".repeat(64) } };
  const panels: Buffer[] = [];
  let failure = "";
  const deps = {
    read: async (params: typeof input) => {
      assert.deepEqual(input, params);
      if (failure === "owner") throw Error("internal image address");
      return { buffer };
    },
    storage: {
      upload: async (panel: Buffer, fileName: string, contentType: string, opts: {prefix: string;publicRead: boolean;strictProvider: boolean}) => {
        assert.equal(opts.publicRead, false);
        assert.equal(opts.strictProvider, true);
        assert.match(opts.prefix,/^video-inputs\/generated-provider-bridge\/[0-9a-f]{16}\/panels\/$/u);
        panels.push(panel);
        return { key: opts.prefix+"2026/12/28/"+fileName, provider: "tencent_cos", size: panel.length, contentType, isPublic: failure === "public" };
      },
      getSignedUrl: async (key: string, opts: {expireTime:number}) => {
        assert.equal(opts.expireTime,3600);
        return "https://"+(failure === "url" ? "bad.invalid" : "test-111.cos.ap-test.myqcloud.com")+"/"+key+"?fixture=1";
      },
    },
  } as unknown as NonNullable<Parameters<typeof prepareStoryboardPanels>[1]>;
  const urls = await prepareStoryboardPanels(input, deps);
  assert.equal(urls?.length,4);
  assert.equal(panels.length,4);
  for (const [i, panel] of panels.entries()) {
    const info = await sharp(panel).metadata();
    assert.equal(info.format, "jpeg");
    assert.equal(info.width,regions[i].width);
    assert.equal(info.height,regions[i].height);
  }
  assert.equal(await prepareStoryboardPanels({...input,reference:{...input.reference,transform:{kind:"crop",x:0,y:0,width:50,height:50}}},deps),null);
  assert.equal(panels.length,4);
  // A stored card has an owned COS key, not an image_ref. It must use the
  // existing bridge bytes and must never refetch the transient image URL.
  failure = "owner";
  panels.length=0;
  assert.deepEqual(await prepareStoryboardPanels({userId:input.userId,verifiedBuffer:buffer},deps),urls);
  assert.equal(panels.length,4);
  assert.equal(await prepareStoryboardPanels({userId:"",verifiedBuffer:buffer},deps),null);
  assert.equal(panels.length,4);
  panels.length = 0;
  assert.deepEqual(await prepareStoryboardPanels({userId:input.userId,verifiedBuffer:buffer,firstOnly:true},deps),urls?.slice(0,1));
  assert.equal(panels.length,1,"single-frame mode uploads just the first verified panel");
  failure = "";
  panels.length = 0;
  assert.deepEqual(await prepareStoryboardPanels({...input,firstOnly:true},deps),urls?.slice(0,1));
  assert.equal(panels.length,1);
  for (failure of ["owner","public","url"]) {
    panels.length=0;
    await assert.rejects(prepareStoryboardPanels(input,deps),/分格准备失败/u);
    assert.equal(panels.length,failure==="owner"?0:1);
  }
  console.log("ordered panels, excluding footer",regions.map(p=>[p.left,p.top,p.width,p.height].join(",")).join(" | "));
}

async function main() {
  for (const [width, height] of [[640,360],[360,640]]) {
    const data = Buffer.alloc(width * height, 255);
    const board = () => sharp(data, { raw: {width, height, channels: 1} }).png().toBuffer();
    const y1 = Math.floor(height * 0.3), y2 = Math.floor(height * 0.6), footer = Math.floor(height * 0.88);
    for (let y = 0; y < footer; y++) {
      if (y >= y1 && y < y1 + 3 || y >= y2 && y < y2 + 3) continue;
      data.fill(60, y * width, (y + 1) * width);
      if (y < y2) data.fill(255, y * width + width / 2, y * width + width / 2 + 3);
    }
    assert.equal(await splitStoryboardPanels(await board(), 5), null, "missing captions");
    for (let y = footer + 6; y < footer + 12; y++) data.fill(30, y * width + 10, y * width + width / 4);
    const five = await board();
    const first = {left: 0, top: 0, width: Math.floor(width / 2), height: y1};
    const pixels = Buffer.alloc(first.width * first.height, 64);
    const [x, y] = width > height ? [16, 9] : [9, 16];
    const start = fitStoryboardStart(first, pixels, x + ":" + y);
    assert(start && start.height * x === start.width * y, "first frame must preserve the video aspect");
    assert(start.left >= 0 && start.top >= 0 && start.width + start.left <= first.width && start.height + start.top <= first.height);
    assert.equal(fitStoryboardStart(first, pixels, "unsupported"), null);
    if (width > height) assert.equal(fitStoryboardStart(first, pixels, "9:16"), null, "reject extreme opposite crop");
    const regions = await splitStoryboardPanels(five, 5);
    assert(regions?.length === 5 && regions[0].top === 0 && regions[0].left === 0);
    assert(regions[0].width < width / 2 && regions[0].height < y1 && regions[4].width === width);
    assert.equal(await splitStoryboardPanels(five), null, "five cannot masquerade as four");
    for (let y = y2; y < footer; y++) data.fill(255, y * width + width / 2, y * width + width / 2 + 3);
    assert.equal(await splitStoryboardPanels(await board(), 5), null, "reject six panels");
  }
  const raw=Buffer.alloc(640*360*3,255);
  const raster=()=>sharp(raw,{raw:{width:640,height:360,channels:3}}).png().toBuffer();
  assert.equal(await splitStoryboardPanels(await raster()),null);
  for(let y=0;y<322;y++) for(let x=0;x<640;x++){
    if(x>=319&&x<322 || y>=160&&y<163)continue;
    raw.fill(40+(x>320?35:0)+(y>161?80:0),(y*640+x)*3,(y*640+x+1)*3);
  }
  assert.equal(await splitStoryboardPanels(await raster()),null,"no text footer");
  for(let y=336;y<343;y++)raw.fill(30,(y*640+54)*3,(y*640+156)*3);
  await checkBoard(await raster());
  const original = Buffer.from(raw);
  // Some providers print the first two captions between the picture rows.
  raw.fill(255, 151*640*3, 173*640*3);
  for(let y=158;y<166;y++)raw.fill(30,(y*640+50)*3,(y*640+172)*3);
  const doubleBand = await raster();
  await checkBoard(doubleBand);
  const regions = (await splitStoryboardPanels(doubleBand))!;
  for(const [i, region] of regions.entries()) {
    assert(i < 2 ? region.top + region.height < 151 : region.top > 173);
    assert(region.top + region.height < 322);
  }
  raw.fill(255, 151*640*3, 173*640*3);
  assert.equal(await splitStoryboardPanels(await raster()),null,"empty middle strip");
  original.copy(raw);
  raw.fill(255, 173*640*3, 176*640*3);
  assert.equal(await splitStoryboardPanels(await raster()),null,"ambiguous horizontal lines");
  original.copy(raw);
  for(let y=0;y<322;y++)raw.fill(255,(y*640+346)*3,(y*640+349)*3);
  assert.equal(await splitStoryboardPanels(await raster()),null,"ambiguous separators");
  for(const arg of process.argv.slice(2))await checkBoard(readFileSync(arg));
  console.log("storyboard panel checks OK, no network");
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
