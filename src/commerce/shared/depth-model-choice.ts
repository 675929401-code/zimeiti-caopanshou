import {yuanRate} from './video-picker-catalog';

// Keep the UI check independent of the server's model-identity and credential modules.
type SourceSize = {width:number;height:number};

export function depthSourceSizeIssue(profile:string|null|undefined, source?:SourceSize) {
  if (profile !== 'seedance-2-0-fast' || !source) return '';
  const {width,height}=source;
  const pixels=width*height, ratio=width/height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width,height)<300 ||
      Math.max(width,height)>6000 || ratio<0.4 || ratio>2.5 || pixels<407696 || pixels>8295044) {
    return '参考视频为 '+width+'×'+height+'，不符合 Seedance 2.0 Fast 输入规格。请换模型，或改用宽高均在 300–6000 像素、宽高比在 0.4–2.5、总像素在 407696–8295044 的视频，例如 1280×720。';
  }
  return '';
}

type OptionModel = {
  capabilities:Record<string,unknown>;
  memberBilling?:{resolutionPrices?:Record<string,number>;inputVideoPriceFactor?:number};
  memberPrice?:string;
  generationReady?:boolean;
  acceptancePending?:boolean;
  readinessMessage?:string;
  fundingPending?:boolean;
};
type Settings = {resolution:string;aspectRatio:string;duration:number|null};

// A tiered model must have its own rate for this resolution. A flat-rate
// model may use the catalog price, but only for supported output settings.
export function depthResolutions(model:OptionModel) {
  const options=model.capabilities.resolutionOptions;
  const rates=model.memberBilling?.resolutionPrices;
  const choices=Array.isArray(options)&&options.length?options:rates?Object.keys(rates):['480p','720p','1080p'];
  return choices.map(r=>String(r).toLowerCase()).filter(r=>!rates ||
    (Number.isFinite(rates[r])&&(rates[r]>0||rates[r]===0&&model.capabilities.explicitlyFree===true)));
}

export function depthSettingsIssue(model:OptionModel, settings:Settings, durations:number[]) {
  const resolutions=depthResolutions(model);
  if (!resolutions.length) return '暂无可报价的分辨率，请更换模型';
  if (!resolutions.includes(settings.resolution.toLowerCase())) return '分辨率需改为 '+resolutions.join(' 或 ');
  const ratios=model.capabilities.aspectRatios;
  if (Array.isArray(ratios)&&ratios.length&&!ratios.includes(settings.aspectRatio)) return '画幅需改为 '+ratios.join(' 或 ');
  if (settings.duration!=null && !durations.includes(settings.duration)) return '请重新选择时长';
  return '';
}

export const depthPausedLabel='上游额度不足，暂停生成';

export function depthOptionHint(model:OptionModel, resolution:string, materialIssue:string, settingsIssue:string, showRate=true) {
  if (!model.generationReady) {
    if (/(?:上游|渠道|线路)额度不足/.test(model.readinessMessage||'')) return depthPausedLabel;
    return model.acceptancePending?'复刻暂未开放':'当前暂不可用';
  }
  if (materialIssue) return materialIssue.split('。')[0];
  if (settingsIssue) return settingsIssue;
  if (model.fundingPending) return showRate?'待核额度':'渠道额度待核，报价时复查';
  if (!showRate) return model.capabilities.supportsAudioInput===true?'支持参考声音':'不接收参考声音';
  const rates=model.memberBilling?.resolutionPrices;
  if (!rates) return model.memberPrice||'';
  const rate=rates[resolution.toLowerCase()];
  if (!depthResolutions(model).includes(resolution.toLowerCase())) return '此分辨率暂不可用';
  const factor=model.memberBilling?.inputVideoPriceFactor;
  if (model.capabilities.billsInputVideoSeconds===true) {
    const inputRate=Number((rate*(factor===0.6?factor:1)).toFixed(7));
    return '成片 '+yuanRate(rate)+'/秒，原片 '+yuanRate(inputRate)+'/秒';
  }
  return yuanRate(rate)+'/秒';
}
