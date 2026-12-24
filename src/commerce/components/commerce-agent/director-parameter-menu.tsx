'use client';
import {useEffect,useId,useRef, type RefObject} from 'react';
import {DIRECTOR_LANGUAGES} from '../../shared/director-parameters';
import './director-parameter-menu.css';

type Props = {
  trigger: RefObject<HTMLButtonElement|null>;
  language: string;
  duration: number;
  limits:{min:number;max:number};
  disabled: boolean;
  audio: boolean;
  muteRequested: boolean;
  onAudioChange?: (value:boolean)=>void;
  onLanguage: (value:string)=>void;
  onDuration: (value:number)=>void;
  onClose: ()=>void;
};

export function DirectorParameterMenu({trigger,language,limits:{min,max},duration,disabled,audio,muteRequested,onAudioChange,onLanguage,onDuration,onClose}:Props) {
  const menu=useRef<HTMLDivElement>(null);
  const rangeId=useId();
  const span=Math.max(max-min,1);
  const percent=(duration-min)*100/span;
  const stops=[min,...[30,60].filter(n=>n-min>=span*0.15&&max-n>=span*0.15),...(min===max?[]:[max])];

  useEffect(()=>{
    const outside=(event:PointerEvent|FocusEvent)=>{
      const target=event.target;
      if(target instanceof Node&&!menu.current?.contains(target)&&!trigger.current?.contains(target))onClose();
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape')return;
      event.stopPropagation();
      onClose();
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',escape,true);};
  },[onClose,trigger]);

  return <div ref={menu} className="cs-script-parameters" role="dialog" aria-label="编导语言与脚本时长">
    <div className="cs-script-caption" id={rangeId+'-lang'}>语言</div>
    <div className="cs-script-languages" role="radiogroup" aria-labelledby={rangeId+'-lang'}>
      {DIRECTOR_LANGUAGES.map(value=><label key={value}>
        <input type="radio" name={rangeId+'-language'} value={value} checked={value===language}
          disabled={disabled} onChange={()=>onLanguage(value)}/>
        <span>{value}</span>
      </label>)}
    </div>
    <div className="cs-script-duration">
      <div className="cs-script-heading">
        <label htmlFor={rangeId} className="cs-script-caption">视频时长
          {!stops.includes(duration)&&<output htmlFor={rangeId}>{duration}s</output>}
        </label>
        {onAudioChange&&<label className="cs-script-audio">
          <input type="checkbox" checked={audio} disabled={disabled||muteRequested}
            onChange={event=>onAudioChange(event.currentTarget.checked)}/>
          {muteRequested?'已按文案静音':'生成声音'}
        </label>}
      </div>
      <div className="cs-script-track">
        <input id={rangeId} type="range" aria-label="脚本对应视频时长" aria-valuetext={duration+' 秒'}
          min={min} max={max} step={1} value={duration} disabled={disabled||min===max} onChange={e=>onDuration(e.currentTarget.valueAsNumber)}
          style={{backgroundImage:`linear-gradient(to right, var(--cb-ink,#171717) ${percent}%, var(--cb-line,#efefef) ${percent}%)`}}/>
        <div className="cs-script-stops">
          {stops.map(value=><button type="button" key={value} disabled={disabled}
            style={{left:((value-min)*100/span)+'%'}} aria-pressed={duration===value}
            onClick={()=>onDuration(value)}>{value}s</button>)}
        </div>
      </div>
    </div>
  </div>;
}
