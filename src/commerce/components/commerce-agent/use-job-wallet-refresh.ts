'use client';

import {useEffect} from 'react';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';

type Receipt = {id:string;status:string;billing?:{status:string;amount:number}|null};

// Track money movement, not polling timestamps or UI selection. A final status also
// covers receipts where settlement completed between two polls.
export function jobWalletReceiptKey(job?:Receipt) {
  if(!job)return '';
  const terminal=['succeeded','failed','save_failed','unknown','cancelled'].includes(job.status);
  return [job.id,job.billing?.status,job.billing?.amount,terminal?job.status:'active'].join('|');
}

export function useJobWalletRefresh(job?:Receipt) {
  const key=jobWalletReceiptKey(job);
  useEffect(()=>{
    if(!key)return;
    try{invalidatePaymentWallet(localStorage.getItem('auth_token')||'');}
    catch{/* A temporarily unavailable wallet must never resubmit the order. */}
  },[key]);
}
