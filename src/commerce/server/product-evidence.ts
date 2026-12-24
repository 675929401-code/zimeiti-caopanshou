import path from 'node:path';
import fs from 'node:fs/promises';

import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {runFFmpeg} from './media-tools';
import {runtimeDir} from './store';
import {validateMediaBytes} from './assets';
import type {ProductLine,ProductRead} from '../shared/product-facts';

const execute=promisify(execFile);
const windowsReader=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
$async=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
function Wait-ContentRead($op,[Type]$type) {
  $t=$async.MakeGenericMethod($type).Invoke($null,@($op))
  $t.GetAwaiter().GetResult()
}
$lang=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -like 'zh*' } | Select-Object -First 1
if(!$lang){throw 'Chinese OCR language not installed'}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
$results=foreach($index in 0..2) {
  $file=Join-Path (Get-Location).Path ('screen-'+$index+'.png')
  if(!(Test-Path -LiteralPath $file)){continue}
  $source=Wait-ContentRead ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
  $stream=Wait-ContentRead ($source.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  try {
    $decoder=Wait-ContentRead ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $image=Wait-ContentRead ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
      $detected=Wait-ContentRead ($engine.RecognizeAsync($image)) ([Windows.Media.Ocr.OcrResult])
      foreach($line in $detected.Lines) {
        if(!$line.Words.Count){continue}
        $rects=@($line.Words | ForEach-Object {$_.BoundingRect})
        $x=($rects.X|Measure-Object -Minimum).Minimum
        $y=($rects.Y|Measure-Object -Minimum).Minimum
        $right=($rects|ForEach-Object {$_.X+$_.Width}|Measure-Object -Maximum).Maximum
        $bottom=($rects|ForEach-Object {$_.Y+$_.Height}|Measure-Object -Maximum).Maximum
        [pscustomobject]@{i=$index;text=$line.Text;box=@([math]::Round($x*100/$image.PixelWidth,1),[math]::Round($y*100/$image.PixelHeight,1),[math]::Round($right*100/$image.PixelWidth,1),[math]::Round($bottom*100/$image.PixelHeight,1))}
      }
    } finally {$image.Dispose()}
  } finally {$stream.Dispose()}
}
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
[Console]::Write((ConvertTo-Json -InputObject @($results) -Depth 5 -Compress))`;
const allowed=/^(image\/(?:jpeg|webp|png)|video\/(?:mp4|webm|quicktime)|audio\/(?:mp4|mpeg|ogg|x-wav|wav|webm))$/;
export const evidenceLimit=48*1024*1024;
function localEnv(){
  return {...Object.fromEntries(['SystemRoot','WINDIR','PATH','TEMP','TMP','LD_LIBRARY_PATH'].flatMap(k=>process.env[k]?[[k,process.env[k]!]]:[])),
    NODE_ENV:process.env.NODE_ENV,OMP_NUM_THREADS:'3',HF_HUB_OFFLINE:'1'};
}
type Detected={i:number;text:string;box:[number,number,number,number]};
async function readPrintedText(dir:string,times:number[]){
  if(process.platform!=='win32')throw Error('当前主机未启用中文图片识别，可手动补录');
  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const {stdout}=await execute(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(windowsReader,'utf16le').toString('base64')],
    {cwd:dir,windowsHide:true,timeout:35000,maxBuffer:600000,encoding:'utf8',env:localEnv()});
  const rows=JSON.parse(stdout.replace(/^\ufeff/,'')) as Detected[];
  return rows.filter(row=>row.text?.trim()).map<ProductLine>(row=>({
    kind:times.length?'frame':'image',text:row.text.trim().slice(0,500),box:row.box,
    ...(times.length?{start:times[row.i]}:{})
  }));
}
async function speech(dir:string){
  const python=process.env.COMMERCE_DOCUMENT_PYTHON||path.join(runtimeDir(),'document-venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const model=process.env.COMMERCE_WHISPER_MODEL||path.join(runtimeDir(),'speech-models','whisper-base');
  await execute(python,['-I','-B',path.resolve('integrations/commerce-captions/recognize.py'),model,'zh'],{
    cwd:dir,env:localEnv(),windowsHide:true,timeout:140000,maxBuffer:250000
  });
  const result=JSON.parse(await fs.readFile(path.join(dir,'segments.json'),'utf8')) as {rows:{start:number;end:number;text:string}[]};
  return result.rows.filter(r=>r.text?.trim()&&Number.isFinite(r.start)&&r.end>r.start).map<ProductLine>(r=>
    ({kind:'speech',text:r.text.trim().slice(0,500),start:r.start,end:r.end}));
}
const inputArgs=['-hide_banner','-nostdin','-threads','2','-protocol_whitelist','file,pipe',
  '-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav,mp3,ogg','-i','original'];
export async function readProductEvidence(bytes:Buffer,type:string):Promise<ProductRead>{
  if(!bytes.length||bytes.length>evidenceLimit||!allowed.test(type))throw Error('请选择 48 MB 以内的图片、视频或录音');
  validateMediaBytes(bytes,type);
  const dir=await fs.mkdtemp(path.join(runtimeDir(),'commerce-facts-'));
  const lines:ProductLine[]=[],warnings:string[]=[],times:number[]=[];
  try{
    const visual=!type.startsWith('audio/');
    let hasSpeech=false;
    if(type.startsWith('image/')){
      const png=await sharp(bytes,{limitInputPixels:32000000,failOn:'error'}).rotate()
        .resize(2300,2300,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
      await fs.writeFile(path.join(dir,'screen-0.png'),png,{flag:'wx',mode:0o600});
    }else{
      await fs.writeFile(path.join(dir,'original'),bytes,{flag:'wx',mode:0o600});
      const probe=await runFFmpeg([...inputArgs,'-t','0','-f','null','-'],18000,60000,dir);
      const stamp=probe.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
      const duration=stamp?+stamp[1]*3600+ +stamp[2]*60+ +stamp[3]:0;
      if(!(duration>0&&duration<=120))throw Error('请使用两分钟以内、可读取时长的音视频');
      hasSpeech=/Stream [^\n]*Audio:/u.test(probe);
      if(visual){
        const samples=duration>1.5?[0,0.5,0.9]:[0];
        for(const fraction of samples){
          const time=Number((duration*fraction).toFixed(3));
          const file='screen-'+times.length+'.png';
          try{
            await runFFmpeg([...inputArgs,'-ss',String(time),'-map','0:v:0','-an','-sn','-frames:v','1','-vf',
              'scale=1920:1920:force_original_aspect_ratio=decrease','-threads','1',file],18000,4000,dir);
            await fs.access(path.join(dir,file));times.push(time);
          }catch{warnings.push('约 '+time+' 秒处画面未能读取');}
        }
        warnings.push('仅核对 '+times.length+' 个采样画面的文字，未逐帧分析');
      }
      if(!hasSpeech)warnings.push('未找到可转写的音轨');
    }
    if(visual&&(type.startsWith('image/')||times.length)){
      try{
        const pictures=await readPrintedText(dir,times);
        if(!pictures.length)warnings.push('没有读到清晰文字，可补录原文');
        if(pictures.length>60)warnings.push('已保留前 60 行画面文字');
        lines.push(...pictures.slice(0,60));
      }catch{warnings.push('中文图片识别暂不可用，请人工补录原文');}
    }
    if(hasSpeech){
      try{
        await runFFmpeg([...inputArgs,'-vn','-map','0:a:0','-t','120','-ac','1','-ar','16000','-c:a','pcm_s16le','audio.wav'],40000,4000,dir);
        const rows=await speech(dir);
        if(!rows.length)warnings.push('未识别到清晰语音，请人工核对');
        if(rows.length>96-lines.length)warnings.push('转写较长，仅保留前段');
        lines.push(...rows.slice(0,96-lines.length));
      }catch{warnings.push('本地语音转写未完成，可重试或人工补录');}
    }
    return {sha256:createHash('sha256').update(bytes).digest('hex'),lines,warnings};
  }finally{
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}
