import { wholeWalletCredits } from "../wallet-credit-conversion";
/**
 * 智音工坊定价模块
 * 
 * 读取 voice-platform 的 SQLite ModelConfig 表，计算 TTS 合成费用。
 * 定价公式（加价率模式）：
 *   售价 = costPrice × (1 + profitMargin / 100)
 *   实际费用 = 售价 × (字符数 / 1000)        [千字符单位]
 *   实际费用 = 售价 × 原始秒数 ÷ 60           [分钟单位]
 * 
 * costPrice 自动计算：
 *   costPrice = totalPrice ÷ totalChars × 1000   [千字符单位]
 */

import Database from 'better-sqlite3';
import { findVoiceBySpeakerId } from './voices-data';
import { resolveVoiceSqlitePath } from '@/lib/voice-studio/database-path';
import { hasVoiceServiceBillingUnit } from './model-config';
import { ARK_AUDIO_TASKS } from './advanced-voice-config';
import { isSeedAudioModel } from './seed-audio-config';

// ─── 类型 ───────────────────────────────────────────

export interface VoiceModelPricing {
  /** ModelConfig.id */
  id: string;
  /** 显示名称，如"语音合成 2.0" */
  name: string;
  /** API模型ID，如 seed-tts-2.0 */
  modelId: string;
  /** 套餐总价（元） */
  totalPrice: number;
  /** 套餐总字数 */
  totalChars: number;
  /** 单位成本（元/单位） */
  costPrice: number;
  /** 计费单位：千字符 / 次 / 分钟 */
  unit: string;
  /** 利润率（%） */
  profitMargin: number;
  /** 是否激活 */
  isActive: boolean;
}

export interface CostBreakdown {
  /** 原始字符数 */
  charCount: number;
  /** 模型定价 */
  pricing: VoiceModelPricing;
  /** 售价（元） */
  sellPriceRmb: number;
  /** 成本（元） */
  costPriceRmb: number;
  /** 利润（元） */
  profitRmb: number;
  /** 应扣积分（1元 = creditsPerYuan 积分） */
  creditsToCharge: number;
}

export class VoicePricingCatalogError extends Error {
  readonly code = 'VOICE_PRICING_CATALOG_UNAVAILABLE';

  constructor() {
    super('语音模型价格暂时无法读取');
    this.name = 'VoicePricingCatalogError';
  }
}

// ─── 数据库连接 ──────────────────────────────────

let _db: Database.Database | null = null;

function getVoicePlatformDb(): Database.Database {
  if (_db) return _db;
  _db = new Database(resolveVoiceSqlitePath(), {
    readonly: true,
    fileMustExist: process.env.NODE_ENV === 'production',
  });
  _db.pragma('busy_timeout = 5000');
  return _db;
}

function canUseVoicePricingRow(row: Record<string, unknown>): boolean {
  const cost = Number(row.costPrice);
  const markup = Number(row.profitMargin);
  return hasVoiceServiceBillingUnit(String(row.modelId), row.unit)
    && Number.isFinite(cost) && cost > 0
    && Number.isFinite(markup) && markup >= 0 && markup <= 10000;
}

// ─── 读取模型定价 ─────────────────────────────────

/**
 * 根据 modelId 读取 ModelConfig 定价
 * @param modelId 如 "seed-tts-2.0", "seed-icl-2.0", "seed-audio-1.0"
 */
export function getModelPricing(modelId: string): VoiceModelPricing | null {
  try {
    const db = getVoicePlatformDb();
    const row = db.prepare(
      'SELECT id, name, modelId, totalPrice, totalChars, costPrice, unit, profitMargin, isActive FROM ModelConfig WHERE modelId = ? AND isActive = 1 ORDER BY sort ASC LIMIT 1'
    ).get(modelId) as Record<string, unknown> | undefined;

    if (!row || !canUseVoicePricingRow(row)) return null;

    return {
      id: row.id as string,
      name: row.name as string,
      modelId: row.modelId as string,
      totalPrice: Number(row.totalPrice),
      totalChars: Number(row.totalChars),
      costPrice: Number(row.costPrice),
      unit: row.unit as string,
      profitMargin: Number(row.profitMargin),
      isActive: Boolean(row.isActive),
    };
  } catch (e) {
    console.warn('[vs/pricing] 读取ModelConfig失败:', e);
    return null;
  }
}

/**
 * 读取所有激活的模型定价（供管理页面使用）
 */
export function getAllModelPricing(): VoiceModelPricing[] {
  try {
    const db = getVoicePlatformDb();
    const rows = db.prepare(
      'SELECT id, name, modelId, totalPrice, totalChars, costPrice, unit, profitMargin, isActive FROM ModelConfig WHERE isActive = 1 ORDER BY sort ASC'
    ).all() as Record<string, unknown>[];

    return rows.filter(canUseVoicePricingRow).map(row => ({
      id: row.id as string,
      name: row.name as string,
      modelId: row.modelId as string,
      totalPrice: Number(row.totalPrice),
      totalChars: Number(row.totalChars),
      costPrice: Number(row.costPrice),
      unit: row.unit as string,
      profitMargin: Number(row.profitMargin),
      isActive: Boolean(row.isActive),
    }));
  } catch (e) {
    console.warn('[vs/pricing] 读取所有ModelConfig失败:', e);
    throw new VoicePricingCatalogError();
  }
}

// ─── 费用计算 ─────────────────────────────────────

/** Supplier metering can be smaller than one fen; do not discard it per task. */
export function roundVoiceAccounting(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function roundVoiceSale(sale: number, minimum = 0): number {
  const floorFen = Math.ceil(Math.round(minimum * 1_000_000) / 10_000);
  return Math.max(1, floorFen, Math.round(sale * 100)) / 100;
}

/**
 * 计算 TTS 合成的费用明细
 * 
 * @param charCount 文本字符数
 * @param modelId 模型ID（如 seed-tts-2.0）
 * @param creditsPerYuan 积分汇率（1元=多少积分，默认50）
 * @returns 费用明细，或 null（无匹配定价时）
 */
export function calculateVoiceCost(
  charCount: number,
  modelId: string,
  creditsPerYuan: number = 50,
  /** 按分钟计价时的音频时长（秒），默认60秒=1分钟 */
  durationSeconds?: number,
  settlement: 'standard' | 'commerce-cash' = 'standard',
): CostBreakdown | null {
  if (charCount <= 0) return null;

  const pricing = getModelPricing(modelId);
  if (!pricing) return null;

  const unitPrice = pricing.costPrice * (1 + pricing.profitMargin / 100);

  let sellPriceRmb: number;
  let costPriceRmb: number;

  if (pricing.unit === '千字符') {
    const multiplier = charCount / 1000;
    sellPriceRmb = unitPrice * multiplier;
    costPriceRmb = pricing.costPrice * multiplier;
  } else if (pricing.unit === '分钟') {
    // 按分钟计价：根据实际音频时长计算
    // 未指定时长时返回每分钟目录价。订单按供应商返回的原始秒数结算。
    const minutes = durationSeconds === undefined ? 1 : durationSeconds / 60;
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    const perSecond = isSeedAudioModel(modelId) || Object.values(ARK_AUDIO_TASKS).some(task => task.modelId === modelId);
    const billableMinutes = perSecond ? minutes : Math.ceil(minutes);
    sellPriceRmb = unitPrice * billableMinutes;
    costPriceRmb = pricing.costPrice * billableMinutes;
  } else {
    // 默认按次计价
    sellPriceRmb = unitPrice;
    costPriceRmb = pricing.costPrice;
  }

  costPriceRmb = roundVoiceAccounting(costPriceRmb);
  // Both workbenches settle metered voice orders on the same six-decimal ledger.
  const metered = pricing.unit === '千字符' || pricing.unit === '分钟';
  const minimum = settlement === 'commerce-cash' && pricing.unit === '千字符' ? costPriceRmb : 0;
  sellPriceRmb = metered ? roundVoiceAccounting(sellPriceRmb) : roundVoiceSale(sellPriceRmb, minimum);

  const profitRmb = roundVoiceAccounting(sellPriceRmb - costPriceRmb);
  const creditsToCharge = metered ? roundVoiceAccounting(sellPriceRmb * creditsPerYuan) : wholeWalletCredits(sellPriceRmb, creditsPerYuan, "ceil");

  return {
    charCount,
    pricing,
    sellPriceRmb,
    costPriceRmb,
    profitRmb,
    creditsToCharge,
  };
}

/** 公开预设的完整 ID 优先于私人音色的历史命名规则。 */
export function inferModelId(speakerId: string, engine?: string): string {
  if (engine === 'volcano' && !findVoiceBySpeakerId(speakerId) &&
      (speakerId?.startsWith('ICL_') || speakerId?.startsWith('S_'))) {
    return 'seed-icl-2.0';
  }
  return 'seed-tts-2.0';
}
