'use client';

import { useRef, useState, type ReactNode } from 'react';
import { AtSign, AudioLines, ChevronDown, Timer, Upload, WandSparkles } from 'lucide-react';
import { SPEECH_WAND_INPUT_LIMIT, type SpeechLayout } from '@/lib/vs/seed-audio-prompt';

type AudioReference = { assetId: string; name: string };
type NarrationInput = {
  mode: 'guided' | 'raw';
  layout: SpeechLayout;
  onLayoutChange: (layout: SpeechLayout) => void;
  onArrange: () => Promise<void>;
  arranging: boolean;
  arrangementError: string;
  arrangementStatus: string;
  onReturn: () => void;
  onEditPrompt: () => void;
  script: string;
  onScriptChange: (script: string) => void;
  onReuse?: () => void;
  submittedPrompt: string;
};

type Props = {
  prompt: string;
  onChange: (prompt: string) => void;
  maxLength: number;
  placeholder: string;
  references: AudioReference[];
  referenceCount: number;
  outputCount?: { value: number; onChange: (value: number) => void };
  presetVoiceNames: string[];
  scene?: {
    title: string;
    voiceSource: 'prompt' | 'preset' | 'reference';
    selectedRole: number;
    onClear: () => void;
    onChooseVoice: (index: number) => void;
  };
  hideReferenceTools?: boolean;
  maxReferences: number;
  onUpload: () => void;
  onReference: () => void;
  uploading: boolean;
  busy: boolean;
  supportsTimeRange: boolean;
  narration?: NarrationInput;
  children: ReactNode;
};

export default function VoiceAudioComposer(props: Props) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [showReferences, setShowReferences] = useState(false);
  const guided = props.narration?.mode === 'guided';
  const submittedLength = (props.narration?.submittedPrompt ?? props.prompt).length;
  const wandText = (guided ? props.narration?.script ?? '' : props.prompt).trim();
  const dialogue = props.narration && !guided
    ? [...props.prompt.matchAll(/(^[^\n“”「」]*?)(?:“([^”\n]*)”|「([^」\n]*)」)/gmu)]
      .filter(([, context, curlySpeech]) => curlySpeech !== undefined || !context.trim() || /^角色[12][：:]$/u.test(context.trim()))
    : [];
  const [showPrompt, setShowPrompt] = useState(false);
  const hasSceneLines = Boolean(props.scene && dialogue.length > 0);
  const linesVisible = hasSceneLines && !showPrompt;
  const dialogueFields = (
        <div className="vs-audio-dialogue-fields" id="voice-dialogue-lines" aria-label="分角色台词">
          {dialogue.map((line, index) => {
            const [, context, curlySpeech, cornerSpeech] = line;
            const speech = curlySpeech ?? cornerSpeech;
            const start = (line.index ?? 0) + context.length + 1;
            const label = /角色\s*\d+/u.exec(context)?.[0] ?? '台词';
            return <label key={index}><span>{label} · {index + 1}</span>
              <input aria-label={label + ' · 第 ' + (index + 1) + ' 句'} title={speech} value={speech} disabled={props.busy} onChange={event => {
                const text = event.target.value.replace(cornerSpeech === undefined ? /[“”]/gu : /[「」]/gu, '"');
                const next = props.prompt.slice(0, start) + text + props.prompt.slice(start + speech.length);
                if (next.length <= props.maxLength) props.onChange(next);
              }} />
            </label>;
          })}
        </div>
  );
  function insert(text: string, activateUploads = false) {
    if (linesVisible) setShowPrompt(true);
    const start = editor.current?.selectionStart ?? props.prompt.length;
    const end = editor.current?.selectionEnd ?? start;
    const before = props.prompt.slice(0, start);
    const after = props.prompt.slice(end);
    const insertion = `${before && !/\s$/u.test(before) ? ' ' : ''}${text}${after && !/^\s/u.test(after) ? ' ' : ''}`;
    if (before.length + insertion.length + after.length > props.maxLength) return;
    if (activateUploads) props.onReference();
    props.onChange(before + insertion + after);
    setShowReferences(false);
    requestAnimationFrame(() => {
      editor.current?.focus();
      editor.current?.setSelectionRange(start + insertion.length, start + insertion.length);
    });
  }
  return (
    <div className="vs-audio-composer" onKeyDown={event => { if (event.key === 'Escape') setShowReferences(false); }}>
      {props.narration && !props.scene && <div className="vs-audio-composer-head">
        <div className="vs-audio-input-modes" role="group" aria-label="音频输入方式">
          <button type="button" aria-pressed={guided} disabled={props.busy} onClick={props.narration.onReturn}>贴文案</button>
          <button type="button" aria-pressed={!guided} disabled={props.busy} onClick={props.narration.onEditPrompt}>完整提示词</button>
        </div>

      </div>}
      {props.scene && <div className="vs-audio-scene-applied">
        <span aria-live="polite"><strong>{props.scene.title}</strong> · {{
          prompt: '按描述配音',
          preset: props.presetVoiceNames.length ? '已绑定 ' + props.presetVoiceNames.length + ' 路音色' : '请选择预置音色',
          reference: '使用参考音频',
        }[props.scene.voiceSource]}</span>
        <button type="button" disabled={props.busy} onClick={props.scene.onClear}>清空模板</button>
      </div>}
      {props.presetVoiceNames.length > 0 && <div className="vs-audio-reference-list" aria-label="已绑定的参考音色" aria-live="polite">
        {props.presetVoiceNames.map((name, index) => props.scene
          ? <button type="button" key={index} className="vs-audio-reference-binding" disabled={props.busy}
              aria-pressed={props.scene.selectedRole === index}
              title={'选择角色 ' + (index + 1) + '，在音色库中换声'}
              onClick={() => props.scene?.onChooseVoice(index)}>
              <AudioLines size={16} aria-hidden="true" /><span>角色 {index + 1}</span><strong>{name}</strong><code>@音频{index + 1}</code>
            </button>
          : <p className="vs-audio-reference-binding" key={name}>参考音色 <strong>{name}</strong> <code>@音频{index + 1}</code></p>)}
      </div>}
      {hasSceneLines && <div className="vs-lines-head">
        <div className="vs-audio-input-modes" role="group" aria-label="模板编辑方式">
          <button type="button" aria-pressed={linesVisible} onClick={() => setShowPrompt(false)}>编辑台词 · {dialogue.length} 段</button>
          <button type="button" aria-pressed={showPrompt} onClick={() => setShowPrompt(true)}>完整提示词</button>
        </div>
        {linesVisible && <span>只改台词，保留角色和环境声</span>}
      </div>}
      {linesVisible && dialogueFields}
      {!linesVisible && <div className="vs-audio-composer-entry" data-guided={guided || undefined} data-scene={Boolean(props.scene) || undefined}>
        {guided && props.narration && <div className="vs-audio-field">
          <div className="vs-audio-field-label">
            <label htmlFor="voice-narration-script">口播或对话文案</label>
            <span className="vs-audio-draft-actions">
              <label className="vs-audio-output-count">说话人数
                <select value={props.narration.layout} disabled={props.busy}
                  onChange={event => props.narration?.onLayoutChange(event.target.value as SpeechLayout)}>
                  <option value="auto">自动识别</option>
                  <option value="single">单人口播</option>
                  <option value="dual">双人对话</option>
                </select>
              </label>
              {props.narration.onReuse && <button type="button" onClick={props.narration.onReuse} disabled={props.busy}>沿用普通配音文案</button>}
            </span>
          </div>
          <textarea id="voice-narration-script" value={props.narration.script} maxLength={props.maxLength}
            readOnly={props.narration.arranging}
            aria-describedby="voice-narration-help" placeholder="例如：窗外开始下雪了，屋里还亮着一盏灯。"
            onChange={event => props.narration?.onScriptChange(event.target.value)} />
          <small id="voice-narration-help">直接贴要说的原文。双人台词可分行，点魔法棒后可核对说话人。</small>
        </div>}
        <div className="vs-audio-field">
          {props.narration && <div className="vs-audio-field-label"><label htmlFor="voice-audio-prompt">
            {guided ? <>声音要求 <span>可选</span></> : '完整提示词'}
          </label></div>}
          <textarea id="voice-audio-prompt" ref={editor} aria-label={guided ? '声音要求' : props.narration ? '完整提示词' : '提示词 / 文案'}
            readOnly={props.narration?.arranging}
            aria-describedby={props.narration ? 'voice-direction-help' : undefined} value={props.prompt} maxLength={props.maxLength}
            placeholder={guided ? '例如：语速稍慢，句尾停一拍，保留轻微风声。' : props.placeholder}
            onChange={event => props.onChange(event.target.value)} />
          {props.narration && <small id="voice-direction-help">{guided
            ? '可写语气、语速和环境声。留空按自然旁白生成。'
            : '用引号标出台词，可写角色、说话时间、环境声和配乐。'}</small>}
        </div>
      </div>}
      {!props.scene && dialogue.length > 0 && <details className="vs-audio-prompt-preview">
        <summary>只替换台词 · {dialogue.length} 段</summary>
        {dialogueFields}
      </details>}
      <div className="vs-audio-composer-toolbar">
        {!linesVisible && !props.hideReferenceTools && <button type="button" onClick={props.onUpload}
          disabled={props.busy || props.uploading || props.references.length >= props.maxReferences} aria-label="上传参考音频">
          <Upload size={16} aria-hidden="true" />
          {props.uploading ? '上传中…' : '参考音频'} <small>{props.referenceCount}/{props.maxReferences}</small>
        </button>}
        {!linesVisible && !props.hideReferenceTools && <div className="vs-audio-reference-tools">
          <button type="button" aria-expanded={showReferences} aria-controls="voice-audio-references-menu"
            disabled={props.busy} onClick={() => setShowReferences(open => !open)}>
            <AtSign size={16} aria-hidden="true" />引用素材<ChevronDown size={12} aria-hidden="true" />
          </button>
          {showReferences && (
            <div id="voice-audio-references-menu" className="vs-audio-reference-menu">
              {props.presetVoiceNames.length
                ? props.presetVoiceNames.map((name, index) => (
                    <button type="button" key={index} onClick={() => insert('@音频' + (index + 1))}>
                      <AudioLines size={15} aria-hidden="true" /><span>@音频{index + 1} · {name}</span>
                    </button>
                  ))
                : props.references.map((reference, index) => (
                    <button type="button" key={reference.assetId} onClick={() => insert('@音频' + (index + 1), true)}>
                      <AudioLines size={15} aria-hidden="true" /><span>音频 {index + 1} · {reference.name}</span>
                    </button>
                  ))}
              {props.presetVoiceNames.length === 0 && props.references.length === 0 && <button type="button" onClick={() => { setShowReferences(false); props.onUpload(); }}>
                <Upload size={15} aria-hidden="true" />上传参考音频
              </button>}
            </div>
          )}
        </div>}
        {!linesVisible && props.supportsTimeRange && <button type="button" disabled={props.busy} onClick={() => insert('[0.0s:5.0s]')}>
          <Timer size={16} aria-hidden="true" />插入时间段
        </button>}
        {props.outputCount && <label className="vs-audio-output-count">生成份数
          <select disabled={props.busy} value={props.outputCount.value} onChange={event => props.outputCount?.onChange(Number(event.target.value))}>
            {[1, 2, 3].map(count => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>}
        <span className="vs-audio-composer-counter" data-over-limit={submittedLength > props.maxLength || undefined}>
          {submittedLength.toLocaleString('zh-CN')} / {props.maxLength.toLocaleString('zh-CN')}
        </span>
      </div>
      {!linesVisible && props.narration && <div className="vs-audio-prompt-actions">
        <button className="vs-audio-compose-prompt" type="button" onClick={() => void props.narration?.onArrange()}
          disabled={props.busy || !wandText || wandText.length > SPEECH_WAND_INPUT_LIMIT}
          title="调用文字模型整理说话人和表演说明，按文字模型计量">
          <WandSparkles size={15} aria-hidden="true" />{props.narration.arranging ? '正在优化提示词…' : '魔法棒 · 优化提示词'}
        </button>
        {guided && props.narration.submittedPrompt && <details className="vs-audio-prompt-preview">
          <summary>查看将发送的提示词</summary>
          <pre>{props.narration.submittedPrompt}</pre>
        </details>}
        {props.narration.arrangementError && <p role="alert">{props.narration.arrangementError}</p>}
        {props.narration.arrangementStatus && <p role="status">{props.narration.arrangementStatus}</p>}
      </div>}
      {props.children}
    </div>
  );
}
