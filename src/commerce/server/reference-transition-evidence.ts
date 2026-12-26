import {COMMERCE_REFERENCE_MAX_DURATION} from '../shared/video-generation-capabilities';
import fs from 'node:fs/promises';
import path from 'node:path';
import {runFFmpeg} from './media-tools';
import {runtimeDir} from './store';

const size = 24;
const fps = 16;
const frameBytes = size * size * 3;
export type ReferenceTransitionWindow = {kind: 'dissolve'; start: number; end: number};

export type ReferenceTransitionScan = {status:'complete';windows:ReferenceTransitionWindow[]} | {status:'unavailable'};

export async function scanReferenceTransitions(assetId:string,sha256:string,duration:number):Promise<ReferenceTransitionScan>{
  try { return {status:'complete',windows:await readReferenceDissolves(assetId,sha256,duration)}; }
  catch { return {status:'unavailable'}; }
}

function squaredDistance(a: Buffer,b: Buffer) {
  let sum = 0;
  for(let i=0;i<frameBytes;i++) sum += (a[i]-b[i])**2;
  return sum;
}

function spatialVariation(a:Buffer,b:Buffer, distance:number) {
  const delta=[0,0,0];
  for(let i=0;i<frameBytes;i++) delta[i%3]+=b[i]-a[i];
  const pixels=frameBytes/3;
  return distance/frameBytes-delta.reduce((sum,value)=>sum+(value/pixels)**2,0)/3;
}

/** A blend candidate must explain several actual intermediate frames with two distinct endpoints. */
export function findReferenceDissolves(raw: Buffer): ReferenceTransitionWindow[] {
  const count = Math.floor(raw.length/frameBytes);
  if(count<7||count>16*61) return [];
  const frames = Array.from({length:count},(_,i)=>raw.subarray(i*frameBytes,(i+1)*frameBytes));
  const distances = frames.map((frame,i)=>Array.from({length:Math.min(15,count-i)},(_,j)=>squaredDistance(frame,frames[i+j])));
  const candidates:{first:number;last:number;score:number}[]=[];
  for(let first=1;first<count-6;first++){
    for(let last=first+5;last<Math.min(count-1,first+14);last++){
      const distance=distances[first][last-first];
      if(distance/frameBytes<34**2)continue;
      const shoulders=(distances[first-1][1]+distances[last][1])/distance;
      if(shoulders>.13)continue;
      let previous=0,penalty=0,mixed=0,residual=0;
      for(let i=first+1;i<last;i++){
        const from=distances[first][i-first], to=distances[i][last-i];
        const weight=(from+distance-to)/(2*distance);
        penalty+=Math.max(0,previous-weight-.04);
        previous=weight;
        if(weight>=.17&&weight<=.83){
          mixed++;
          residual+=Math.max(0,from/distance-weight**2);
        }
      }
      if(mixed<3||penalty>.12)continue;
      const score=residual/mixed+shoulders*.33+penalty*.2+.013*(last-first-1-mixed);
      if(score<=.075&&spatialVariation(frames[first],frames[last],distance)>=22**2)candidates.push({first,last,score});
    }
  }
  const nonOverlapping:typeof candidates=[];
  for(const candidate of candidates.sort((a,b)=>a.score-b.score)){
    if(nonOverlapping.some(row=>row.last>=candidate.first&&row.first<=candidate.last))continue;
    nonOverlapping.push(candidate);
    if(nonOverlapping.length===24)break;
  }
  return nonOverlapping.sort((a,b)=>a.first-b.first)
    .map(x=>({kind:'dissolve',start:x.first/fps,end:x.last/fps}));
}

const scans=new Map<string,Promise<ReferenceTransitionWindow[]>>();
export function readReferenceDissolves(assetId: string, sha256: string, duration: number) {
  if(!/^[a-f0-9-]{36}$/i.test(assetId)||!/^[a-f0-9]{64}$/u.test(sha256)||!Number.isFinite(duration)||duration<=0||duration>COMMERCE_REFERENCE_MAX_DURATION)throw Error('参考过渡检测输入无效');
  const key=sha256+':'+duration;
  const cached=scans.get(key);
  if(cached)return cached;
  const work=(async()=>{
    const directory=await fs.mkdtemp(path.join(runtimeDir(),'transition-scan-'));
    try{
      const input=path.join(runtimeDir(),'assets',assetId);
      const output=path.join(directory,'frames.rgb');
      await runFFmpeg(['-hide_banner','-nostdin','-protocol_whitelist','file,pipe','-i',input,'-map','0:v:0','-an','-t',String(duration),
        '-vf',`setpts=PTS-STARTPTS,fps=${fps},scale=${size}:${size}:flags=area`,'-pix_fmt','rgb24','-f','rawvideo',output],25000,4000);
      return findReferenceDissolves(await fs.readFile(output));
    }finally{await fs.rm(directory,{recursive:true,force:true});}
  })().catch(error=>{scans.delete(key);throw error;});
  scans.set(key,work);
  if(scans.size>24)scans.delete(scans.keys().next().value!);
  return work;
}
