/**
 * 客户端 API 密钥（access.api-keys）的纯逻辑：
 * 读取归一化、写回裁剪、脏值比较与计费用量汇总。
 *
 * used / wallet-balance / prepaid-balance / monthly-credit-used / available /
 * current-month / key-hash 由后端维护，不参与写回与脏值判断。
 */
import type {
  ClientApiKeyBillingMode,
  ClientApiKeyEntry,
  ClientApiKeyWriteEntry,
} from '@/types/config';

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const readBillingMode = (value: unknown): ClientApiKeyBillingMode | undefined => {
  if (value === 'postpaid' || value === 'prepaid' || value === 'unlimited') return value;
  return undefined;
};

const readNonNegative = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return value;
};

const readFiniteNumber = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
};
/** 读取模型模式白名单：去空白、去空项、按首次出现去重；无有效项返回 undefined。 */
const readModelPatterns = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const patterns: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const pattern = trimmed(item);
    if (!pattern || seen.has(pattern)) continue;
    seen.add(pattern);
    patterns.push(pattern);
  }
  return patterns.length > 0 ? patterns : undefined;
};

/**
 * 接受字符串（旧版仅存密钥）或对象；缺少密钥的条目直接丢弃，避免空行进入表单。
 */
export function normalizeClientApiKeyEntry(entry: unknown): ClientApiKeyEntry | null {
  if (typeof entry === 'string') {
    const key = entry.trim();
    return key ? { key } : null;
  }
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null;

  const record = entry as Record<string, unknown>;
  const key = trimmed(record.key);
  if (!key) return null;

  const result: ClientApiKeyEntry = { key };

  const name = trimmed(record.name);
  if (name) result.name = name;

  const billingMode = readBillingMode(record['billing-mode']);
  if (billingMode) result['billing-mode'] = billingMode;

  const monthlyCreditLimit = readNonNegative(record['monthly-credit-limit']);
  if (monthlyCreditLimit !== undefined) result['monthly-credit-limit'] = monthlyCreditLimit;

  const overdraftLimit = readNonNegative(record['overdraft-limit']);
  if (overdraftLimit !== undefined) result['overdraft-limit'] = overdraftLimit;

  const models = readModelPatterns(record.models);
  if (models) result.models = models;

  const excludedModels = readModelPatterns(record['excluded-models']);
  if (excludedModels) result['excluded-models'] = excludedModels;

  const used = readNonNegative(record.used);
  if (used !== undefined) result.used = used;

  const walletBalance = readFiniteNumber(record['wallet-balance']);
  if (walletBalance !== undefined) result['wallet-balance'] = walletBalance;

  const prepaidBalance = readNonNegative(record['prepaid-balance']);
  if (prepaidBalance !== undefined) result['prepaid-balance'] = prepaidBalance;

  const monthlyCreditUsed = readNonNegative(record['monthly-credit-used']);
  if (monthlyCreditUsed !== undefined) result['monthly-credit-used'] = monthlyCreditUsed;

  if (record.available === null) {
    result.available = null;
  } else {
    const available = readFiniteNumber(record.available);
    if (available !== undefined) result.available = available;
  }

  const month = trimmed(record['current-month']);
  if (month) result['current-month'] = month;

  const keyHash = trimmed(record['key-hash']);
  if (keyHash) result['key-hash'] = keyHash;

  return result;
}

export function normalizeClientApiKeys(entries: unknown): ClientApiKeyEntry[] {
  if (!Array.isArray(entries)) return [];
  const normalized: ClientApiKeyEntry[] = [];
  for (const entry of entries) {
    const value = normalizeClientApiKeyEntry(entry);
    if (value) normalized.push(value);
  }
  return normalized;
}

/** 仅保留可写字段；后端只读计费状态字段一律省略。 */
export function toClientApiKeyWriteEntry(entry: ClientApiKeyEntry): ClientApiKeyWriteEntry | null {
  const key = trimmed(entry.key);
  if (!key) return null;

  const result: ClientApiKeyWriteEntry = { key };
  const name = trimmed(entry.name);
  if (name) result.name = name;

  const billingMode = readBillingMode(entry['billing-mode']);
  if (billingMode) result['billing-mode'] = billingMode;

  const monthlyCreditLimit = readNonNegative(entry['monthly-credit-limit']);
  if (monthlyCreditLimit !== undefined) result['monthly-credit-limit'] = monthlyCreditLimit;

  const overdraftLimit = readNonNegative(entry['overdraft-limit']);
  if (overdraftLimit !== undefined) result['overdraft-limit'] = overdraftLimit;

  const models = readModelPatterns(entry.models);
  if (models) result.models = models;

  const excludedModels = readModelPatterns(entry['excluded-models']);
  if (excludedModels) result['excluded-models'] = excludedModels;

  return result;
}

export function clientApiKeyWritePayload(
  entries: readonly ClientApiKeyEntry[]
): ClientApiKeyWriteEntry[] {
  const payload: ClientApiKeyWriteEntry[] = [];
  for (const entry of entries) {
    const value = toClientApiKeyWriteEntry(entry);
    if (value) payload.push(value);
  }
  return payload;
}

/**
 * 将专用接口返回的只读计费字段合并到配置条目上，供表单展示。
 * 可写字段永远以配置条目为准；匹配键为完整密钥。
 */
export function mergeClientApiKeyUsage(
  entries: readonly ClientApiKeyEntry[],
  usageEntries: readonly ClientApiKeyEntry[]
): ClientApiKeyEntry[] {
  const usageByKey = new Map<string, ClientApiKeyEntry>();
  for (const usage of usageEntries) {
    const key = usage.key.trim();
    if (key) usageByKey.set(key, usage);
  }

  return entries.map((entry) => {
    const usage = usageByKey.get(entry.key.trim());
    if (!usage) return entry;
    const merged: ClientApiKeyEntry = { ...entry };
    if (usage['billing-mode']) merged['billing-mode'] = usage['billing-mode'];
    if (usage['monthly-credit-limit'] !== undefined) {
      merged['monthly-credit-limit'] = usage['monthly-credit-limit'];
    }
    if (usage['overdraft-limit'] !== undefined) {
      merged['overdraft-limit'] = usage['overdraft-limit'];
    }
    if (usage.used !== undefined) merged.used = usage.used;
    if (usage['wallet-balance'] !== undefined) merged['wallet-balance'] = usage['wallet-balance'];
    if (usage['prepaid-balance'] !== undefined) {
      merged['prepaid-balance'] = usage['prepaid-balance'];
    }
    if (usage['monthly-credit-used'] !== undefined) {
      merged['monthly-credit-used'] = usage['monthly-credit-used'];
    }
    if (usage.available !== undefined) merged.available = usage.available;
    if (usage['current-month']) merged['current-month'] = usage['current-month'];
    if (usage['key-hash']) merged['key-hash'] = usage['key-hash'];
    return merged;
  });
}

/** 只比较可写内容：后端刷新 used / current-month 不应把表单标记为已修改。 */
export function areClientApiKeysEqual(
  left: readonly ClientApiKeyEntry[] | undefined,
  right: readonly ClientApiKeyEntry[] | undefined
): boolean {
  const leftPayload = clientApiKeyWritePayload(left ?? []);
  const rightPayload = clientApiKeyWritePayload(right ?? []);
  if (leftPayload.length !== rightPayload.length) return false;
  return leftPayload.every(
    (entry, index) => JSON.stringify(entry) === JSON.stringify(rightPayload[index])
  );
}

export type ClientApiKeyUsageTone = 'normal' | 'warning' | 'danger' | 'unlimited';

export interface ClientApiKeyUsageSummary {
  mode: ClientApiKeyBillingMode;
  month?: string;
  /** 本月总支出（CNY）。 */
  used: number;
  /** 月度信用已用（CNY，postpaid）。 */
  monthlyCreditUsed: number;
  /** 月度信用上限（CNY，postpaid）。 */
  monthlyCreditLimit?: number;
  /** 预存余额（CNY，>= 0）。 */
  prepaidBalance: number;
  /** 钱包余额（CNY，负值表示当前透支）。 */
  walletBalance: number;
  /** 透支上限（CNY，prepaid）。 */
  overdraftLimit: number;
  /** 当前透支金额（CNY，>= 0）。 */
  overdraftUsed: number;
  /** 总可用额度（CNY）；unlimited 时为 null。 */
  available: number | null;
  /** 信用额度使用比例（postpaid）；其他模式为 null。 */
  ratio: number | null;
  /** 0–100 的展示百分比（postpaid）；其他模式为 null。 */
  percent: number | null;
  tone: ClientApiKeyUsageTone;
}

const WARNING_RATIO = 0.8;

export function summarizeClientApiKeyUsage(entry: ClientApiKeyEntry): ClientApiKeyUsageSummary {
  const mode: ClientApiKeyBillingMode = readBillingMode(entry['billing-mode']) ?? 'unlimited';
  const month = entry['current-month'] || undefined;
  const used = readNonNegative(entry.used) ?? 0;
  const monthlyCreditUsed = readNonNegative(entry['monthly-credit-used']) ?? 0;
  const monthlyCreditLimit = readNonNegative(entry['monthly-credit-limit']);
  const prepaidBalance = readNonNegative(entry['prepaid-balance']) ?? 0;
  const walletBalance = readFiniteNumber(entry['wallet-balance']) ?? prepaidBalance;
  const overdraftLimit = readNonNegative(entry['overdraft-limit']) ?? 0;
  const overdraftUsed = walletBalance < 0 ? Math.abs(walletBalance) : 0;
  const available =
    mode === 'unlimited'
      ? null
      : typeof entry.available === 'number' && Number.isFinite(entry.available)
        ? entry.available
        : null;

  if (mode === 'unlimited') {
    return {
      mode,
      month,
      used,
      monthlyCreditUsed,
      monthlyCreditLimit,
      prepaidBalance,
      walletBalance,
      overdraftLimit,
      overdraftUsed,
      available: null,
      ratio: null,
      percent: null,
      tone: 'unlimited',
    };
  }

  if (mode === 'postpaid') {
    const limit = monthlyCreditLimit ?? 0;
    const ratio =
      limit === 0 ? (monthlyCreditUsed > 0 ? Number.POSITIVE_INFINITY : 0) : monthlyCreditUsed / limit;
    const percent = Math.min(100, Math.max(0, ratio * 100));
    const tone: ClientApiKeyUsageTone =
      available !== null && available <= 0
        ? 'danger'
        : ratio >= 1 || ratio >= WARNING_RATIO
          ? 'warning'
          : 'normal';

    return {
      mode,
      month,
      used,
      monthlyCreditUsed,
      monthlyCreditLimit: limit,
      prepaidBalance,
      walletBalance,
      overdraftLimit,
      overdraftUsed,
      available,
      ratio,
      percent,
      tone,
    };
  }

  // prepaid
  const tone: ClientApiKeyUsageTone =
    available !== null && available <= 0 ? 'danger' : overdraftUsed > 0 ? 'warning' : 'normal';

  return {
    mode,
    month,
    used,
    monthlyCreditUsed,
    monthlyCreditLimit,
    prepaidBalance,
    walletBalance,
    overdraftLimit,
    overdraftUsed,
    available,
    ratio: null,
    percent: null,
    tone,
  };
}
