// Keep pending jobs visible until both the provider and the wallet have settled.
export function mayRemoveRecent(job:{status:string;billing?:{status:string};billingError?:string}){
  if(job.status!=='succeeded'&&job.status!=='failed')return false;
  return !job.billingError&&(!job.billing||['exempt','zero_price','not_charged','refunded','revenue_recorded'].includes(job.billing.status));
}
