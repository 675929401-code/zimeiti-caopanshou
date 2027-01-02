// Public errors are restricted to stable codes, whether a request was rejected or a task failed later.
// No upstream content, account names or URLs should enter a public receipt.
const messages = {
  CAPACITY: '视频渠道暂时没有可用容量，请稍后再试。',
  RATE: '视频渠道请求过于频繁，请稍后再试。',
  QUOTA: '视频渠道额度不足，请联系平台处理，无需给个人钱包充值。',
  ACCESS: '视频渠道拒绝访问，请联系平台检查模型权限和素材要求。',
  MODEL: '所选视频模型当前不可用，请选择其他可用模型。',
  POLICY: '平台未接受这组素材或描述，请检查内容和使用授权。',
  PORTRAIT: '人物素材未通过渠道核验，请检查人物授权与模型要求。',
  MEDIA: '视频渠道无法读取参考素材，请检查文件格式、尺寸和时长。',
  SIZE: '提交的素材过大，请缩小文件后再试。',
  INPUT: '视频渠道未接受这组输入，请检查参考素材、画幅与时长。',
  OTHER: '视频渠道未受理本次提交，未返回任务号。请先核对所选模型和素材。'
} as const;

export type VideoRejection=keyof typeof messages;

// Internal evidence only. Never persist upstream text, account names or prompts.
export function videoRefusalEvidence(httpStatus: number, reason: string, category: VideoRejection) {
  const text = reason.slice(0, 2400).toLowerCase().replace(/[_-]+/gu, " ");
  const quotaScope = category !== "QUOTA" ? "not_applicable"
    : /(?:token|key) (?:remaining )?quota|令牌额度|密钥额度/u.test(text) ? "provider_token"
    : /user quota is not enough|insufficient user quota|用户额度不足/u.test(text) ? "provider_user"
    : "unspecified";
  return { httpStatus, category, quotaScope } as const;
}

const balanceReason = /insufficient (?:user )?(?:quota|balance|credits)|quota exhausted|(?:user )?(?:quota|balance|credits) (?:is |are )?not enough|余额不足|额度不足|配额不足|预扣费额度失败/u;

// Call only after the provider task ID, model and failed terminal state are verified.
// Read only the error fields. Prompt text, raw responses and provider account details stay private.
export function toApisTerminalFailureCode(value:unknown) {
  const error = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const fields = typeof value === 'string' ? [value] : [error.reason, error.code, error.message, error.raw_message];
  const balance = fields.some(item => typeof item === 'string' &&
    balanceReason.test(item.slice(0, 800).toLowerCase().replace(/[_-]+/gu, ' ')));
  return balance ? 'UPSTREAM_BALANCE_EXHAUSTED' : 'VIDEO_PROVIDER_FAILED';
}

export function videoRejectionCategory(status:number,details:string):VideoRejection{
  const reason=details.slice(0,2400).toLowerCase().replace(/[_-]+/gu,' ');
  if(balanceReason.test(reason)||status===402)return 'QUOTA';
  if(/no (?:available )?accounts?|no available channel|overloaded|无可用账号|暂无可用|无可用通道|渠道繁忙|通道繁忙/u.test(reason))return 'CAPACITY';
  if(status===429||/rate limit|too many requests|限流/u.test(reason))return 'RATE';
  if(status===401||/unauthorized|authentication error|invalid api key|permission denied|鉴权失败|无权访问/u.test(reason))return 'ACCESS';
  if(/real (?:person|people|human)|face (?:verification|detection)|(?:face|portrait|person).{0,24}(?:sensitive|rejected|not allowed)|人脸核验|真人|肖像|人脸验证/u.test(reason))return 'PORTRAIT';
  if(/content policy|content.?filter|moderation|sensitive|content.?safety|违规|敏感|内容审核/u.test(reason))return 'POLICY';
  if(status===403)return 'ACCESS';
  if(status===413)return 'SIZE';
  if(status===404||/model not found|unsupported model|model (?:is )?not (?:found|supported)|模型不存在|模型已下架/u.test(reason))return 'MODEL';
  if(/invalid media|download|fetch (?:the )?(?:image|video|url)|format not supported|unsupported (?:media|image|video)|视频格式|图片格式|素材下载|分辨率|像素/u.test(reason))return 'MEDIA';
  if([400,422].includes(status)||/invalid (?:request|parameter|argument)|参数/u.test(reason))return 'INPUT';
  return 'OTHER';
}

const prefix='VIDEO_SUBMISSION_REJECTED_';

export function videoProviderFailureCode(result:{status:string;taskId?:string;error?:string;submissionOutcome?:string;submissionRejection?:VideoRejection},taskId?:string){
  if (taskId && result.taskId === taskId && result.status === 'failed' && !result.submissionOutcome &&
    result.error === 'UPSTREAM_BALANCE_EXHAUSTED') return 'UPSTREAM_BALANCE_EXHAUSTED';
  const category=result.submissionRejection;
  return !taskId&&result.status==='failed'&&!result.submissionOutcome&&category&&Object.hasOwn(messages,category)
    ?prefix+category:'VIDEO_PROVIDER_FAILED';
}

export function videoFailureNotice(error?:string,billing?:{status:string;amount?:number;refundedAt?:number}){
  if(!error)return;
  const category=error.startsWith(prefix)?error.slice(prefix.length):'';
  const issue=error==='UPSTREAM_BALANCE_EXHAUSTED'?'当前视频渠道额度不足，请切换其他渠道或模型，无需给个人钱包充值。'
    :error==='VIDEO_PROVIDER_FAILED'?'视频生成失败，渠道没有返回具体原因。'
    :Object.hasOwn(messages,category)?messages[category as VideoRejection]:undefined;
  if(!issue)return;
  if(billing?.status==='refunded'&&billing.refundedAt){
    const amount=Number(billing.amount);
    return issue+(amount>0&&Number.isFinite(amount)?'本单已退款 ¥'+amount.toFixed(2)+'。':'本单已退款。');
  }
  if(billing?.status==='refund_pending')return issue+'退款处理中，请勿重复提交。';
  if(billing?.status==='charged'||billing?.status==='reconciliation_required')return issue+'费用正在核对，请勿重复提交。';
  if(billing?.status==='not_charged')return issue+'本单未扣费。';
  return issue;
}
