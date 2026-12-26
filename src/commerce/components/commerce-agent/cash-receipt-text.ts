type Receipt={status:string;amount?:number;creditsCharged?:number};

// A quote amount (including an awaiting result) is not evidence of a debit.
export function cashReceiptText(billing:Receipt|null|undefined,status:string){
 if(!billing||billing.creditsCharged!==undefined)return '';
 const amount=billing.amount;
 const price=amount!==undefined&&Number.isFinite(amount)&&amount>0?'¥'+Number(amount.toFixed(4)).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:4}):'';
 switch(billing.status){
  case 'awaiting_result':
   if(!price)return '';
   if(status==='unknown')return '结果待核对，尚未扣款';
   if(status==='succeeded')return '已交付，待结算';
   if(status==='failed')return '未扣款';
   return '交付后扣款 '+price;
  case 'not_charged':return '未扣款';
  case 'charge_pending':case 'reconciliation_required':return '费用核对中，请查看原任务';
  case 'charged':case 'revenue_pending':case 'revenue_recorded':return price?'已扣款 '+price:'';
  case 'refunded':return price?'已退款 '+price:'已退款';
  case 'refund_pending':return '退款核对中，请查看原任务';
  default:return '';
 }
}
