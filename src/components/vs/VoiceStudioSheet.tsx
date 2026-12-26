'use client';

import {useEffect, useRef, type ReactNode} from 'react';
import {X} from 'lucide-react';

export default function VoiceStudioSheet({label, kind, onDismiss, children}: {
  label: string;
  kind: 'voices' | 'scenes';
  onDismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const panel = ref.current!;
    const trigger = document.activeElement;
    panel.showModal();
    return ()=>{
      panel.close();
      if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  },[]);
  return <dialog className="vs-studio-sheet" data-library={kind} ref={ref} aria-label={label}
    onCancel={event=>{event.preventDefault();onDismiss()}}
    onClick={event=>{if(event.target===ref.current)onDismiss()}}>
    <div className="vs-sheet-body">
      <button className="vs-close-sheet" aria-label={'关闭'+label} type="button" onClick={onDismiss}>
        <X size={18} aria-hidden="true"/>
      </button>
      {children}
    </div>
  </dialog>;
}
