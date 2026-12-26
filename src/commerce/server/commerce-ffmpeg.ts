import {existsSync} from 'node:fs';
import path from 'node:path';
import {runtimeDir} from './store';

// The working directory of the child can be a scratch directory. Resolve
// packaged executables against the server root before handing them to spawn.
export function commerceFfmpegExecutable():string{
 const configured=process.env.COMMERCE_FFMPEG_PATH?.trim();
 if(configured)return configured;
 const windows=process.platform==='win32';
 const packaged=path.resolve(windows?'runtime-tools/ffmpeg.exe':'runtime-tools/ffmpeg');
 if(existsSync(/* turbopackIgnore: true */ packaged))return packaged;
 const legacy=path.join(runtimeDir(),'bin','ffmpeg.exe');
 if(existsSync(/* turbopackIgnore: true */ legacy))return legacy;
 // Match the platform literals used by video-postprocess. Importing its media
 // downloader or the dynamic ffmpeg-static entrypoint bloats the worker trace.
 const local=process.env.FFMPEG_PATH?.trim()||path.resolve(windows?'node_modules/ffmpeg-static/ffmpeg.exe':'node_modules/ffmpeg-static/ffmpeg');
 return existsSync(/* turbopackIgnore: true */ local)?local:'ffmpeg';
}
