'use client';
import {memo} from 'react';
import type {DirectorReference} from '../../server/director-conversation-schema';
import {referenceLinks} from './director-reference-line';
import {readableScript} from './reply-presentation';
import './reply-presentation.css';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Keep the original string for copy/apply; this component only presents it.
export const ScriptContent=memo(function ScriptContent({text,references}:{text:string;references?:DirectorReference[]}){
 return <div className="ca-script-content"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
  ...(references?.length?{
   p:({children}:{children?:React.ReactNode})=><p>{referenceLinks(children,references)}</p>,
   li:({children}:{children?:React.ReactNode})=><li>{referenceLinks(children,references)}</li>,
   strong:({children})=><strong>{referenceLinks(children,references)}</strong>,
   em:({children})=><em>{referenceLinks(children,references)}</em>,
   td:({children})=><td>{referenceLinks(children,references)}</td>,
   h2:({children})=><h2>{referenceLinks(children,references)}</h2>,
   h3:({children})=><h3>{referenceLinks(children,references)}</h3>,
  }:{}),
  table:({children})=><div className="ca-script-table" role="region" aria-label="内容表格" tabIndex={0}><table>{children}</table></div>,
  a:({href,children})=>href?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<span>{children}</span>,
  img:({alt})=><span className="ca-script-reference">{alt||'参考图片'}</span>,
 }}>{readableScript(text)}</Markdown></div>;
});
