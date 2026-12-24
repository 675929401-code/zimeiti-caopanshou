'use client';

import {useEffect,useState} from 'react';
import {subscribePaymentWallet} from '@/lib/payment-wallet-client';

export type CommerceCash={userId:string;cashCents:number;heldCents:number;availableCents:number};
type Listener=(value:CommerceCash|null|undefined)=>void;
const listeners=new Set<Listener>();
let pending:{account?:string}|undefined;

function signedInId():string|undefined{
  try{return JSON.parse(localStorage.getItem('auth_user')||'null')?.id||undefined;}catch{return undefined;}
}

export function validCommerceCash(value:CommerceCash|null,account?:string):value is CommerceCash{
  return !!value&&typeof value.userId==='string'&&!!value.userId&&(!account||value.userId===account)
    &&[value.cashCents,value.heldCents,value.availableCents].every(Number.isSafeInteger)
    &&value.heldCents>=0&&value.availableCents===Math.max(0,value.cashCents-value.heldCents);
}

async function readCash(account?:string){
  try{
    const response=await fetch('/api/commerce/wallet',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(6500)});
    if(!response.ok)return null;
    const value=await response.json();
    return validCommerceCash(value,account)&&signedInId()===account?value:null;
  }catch{return null;}
}

// Share only overlapping reads, never a previous account's balance or a previous quote's decision.
function refreshCash(force=false){
  const account=signedInId();
  if(!force&&pending&&pending.account===account)return;
  const ticket={account};
  pending=ticket;
  if(force)listeners.forEach(listener=>listener(undefined));
  void readCash(account).then(value=>{
    if(pending!==ticket)return;
    pending=undefined;
    listeners.forEach(listener=>listener(value));
  });
}
const recheck=()=>refreshCash(true);
let unsubscribe:(()=>void)|undefined;
function watchCash(listener:Listener){
  listeners.add(listener);
  if(listeners.size===1){
    unsubscribe=subscribePaymentWallet(id=>{if(id===signedInId())recheck();});
    window.addEventListener('focus',recheck);
  }
  refreshCash();
  return ()=>{
    listeners.delete(listener);
    if(listeners.size===0){
      unsubscribe?.();unsubscribe=undefined;
      window.removeEventListener('focus',recheck);
      pending=undefined;
    }
  };
}

function useCash(key?:string){
  const [snapshot,setSnapshot]=useState<{key:string;value:CommerceCash|null|undefined}>();
  useEffect(()=>{
    if(!key)return;
    return watchCash(value=>setSnapshot({key,value}));
  },[key]);
  return key&&snapshot?.key===key?snapshot.value:undefined;
}

export function useCommerceWallet(userId?:string){
  const value=useCash(userId?'account:'+userId:undefined);
  return value&&value.userId!==userId?null:value;
}
export const cashAmount=(cents:number)=>'¥'+(cents/100).toFixed(2);
export const cashSummary=(cash:CommerceCash)=>
  '现金余额 '+cashAmount(cash.cashCents)+' · 在途预留 '+cashAmount(cash.heldCents)+' · 新单可用 '+cashAmount(cash.availableCents);

function shortfall(cash:CommerceCash,amount:number){
  return Math.round((amount+Number.EPSILON)*100)-cash.availableCents;
}

// An estimate is advisory. Only the quote dialog refreshes and checks payment.
export function estimateCashHint(cash:CommerceCash|null|undefined,amount?:number){
  if(!cash||amount===undefined||!Number.isFinite(amount)||amount<=0)return '';
  const gap=shortfall(cash,amount);
  return gap>0?'新单可用 '+cashAmount(cash.availableCents)+'，按预估还差 '+cashAmount(gap)+(cash.heldCents?'。可等在途任务结算后再核对。':'。可调整设置或充值。'):'';
}

export function cashQuoteNotice(cash:CommerceCash|null|undefined,amount:number){
  if(!Number.isFinite(amount)||amount<=0)return {insufficient:false,notice:''};
  if(!cash)return {insufficient:false,notice:cash===undefined?'正在核对新单可用金额…':'暂时无法核实可用金额，付款时将由主站钱包核对。'};
  const gap=shortfall(cash,amount);
  const unpaid=gap>0?'。本次还差 '+cashAmount(gap)+(cash.heldCents?'，可等在途任务结算后重新核对或充值。':'，请先充值或调整本次任务。'):'';
  return {insufficient:gap>0,notice:cashSummary(cash)+unpaid};
}

// Used for new cash quotes only. Once confirmation was attempted the original
// receipt must remain recoverable, even if that attempt used the remaining cash.
export function useCommerceQuoteCash(quoteId?:string,amount?:number){
  const [attempted,setAttempted]=useState<string>();
  const key=quoteId&&quoteId!==attempted&&Number.isFinite(amount)&&Number(amount)>0?'quote:'+quoteId+':'+amount:undefined;
  const value=useCash(key);
  const {insufficient,notice}=cashQuoteNotice(value,key?Number(amount):0);
  const checking=!!key&&value===undefined;
  return {cash:value??null,insufficient,checking,notice,refresh:recheck,blocked:checking||insufficient,
    markAttempt:()=>{if(quoteId)setAttempted(quoteId);}};
}
export function QuoteCashNotice({state}:{state:ReturnType<typeof useCommerceQuoteCash>}){
  if(!state.notice)return null;
  return <p role={state.insufficient?'alert':'status'} style={{whiteSpace:'normal',lineHeight:1.55,overflowWrap:'anywhere'}}>
    {state.notice} {state.insufficient&&state.cash&&<a href="/profile?from=commerce&recharge=cash" target="_blank" rel="noopener" style={{color:'inherit',textDecoration:'underline',marginRight:8}}>去现金充值</a>}
    {!state.checking&&(!state.cash||state.insufficient)&&<button type="button" onClick={state.refresh}>重新核对余额</button>}
  </p>;
}
