import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {runtimeDir} from './store';

const pending = new Map<string,Promise<Buffer>>();
const thumbnailWidth = 480;

/** The caller resolves a published cover and verifies its source bytes on a cache miss. */
export async function discoveryThumbnail(hash:string, readOriginal:()=>Promise<Buffer>) {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('INVALID_DISCOVERY_COVER');
  const directory = path.join(runtimeDir(), 'discovery-thumbnails', '480-v1');
  const target = path.join(directory, hash + '.webp');
  const existing = pending.get(target);
  if (existing) return existing;
  const task = (async()=>{
    try { return await fs.readFile(target); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const bytes = await sharp(await readOriginal()).rotate().resize({width:thumbnailWidth,withoutEnlargement:true}).webp({quality:74}).toBuffer();
    const temporary = target + '.' + randomUUID() + '.tmp';
    try {
      await fs.mkdir(directory,{recursive:true});
      await fs.writeFile(temporary,bytes,{flag:'wx'});
      await fs.rename(temporary,target);
    } catch {
      // A read-only cache or a concurrent writer must not prevent serving the decoded cover.
      await fs.rm(temporary,{force:true}).catch(()=>{});
    }
    return bytes;
  })();
  pending.set(target,task);
  try { return await task; } finally { pending.delete(target); }
}
