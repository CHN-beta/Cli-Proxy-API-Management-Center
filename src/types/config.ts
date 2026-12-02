/**
 * 配置相关类型定义
 * 与基线 /config 返回结构保持一致（内部使用驼峰形式）
 */

import type { GeminiKeyConfig, ProviderKeyConfig, OpenAIProviderConfig } from './provider';

export interface QuotaExceededConfig {
  antigravityCredits?: boolean;
}

/** Billing mode for a client access key. */
export type ClientApiKeyBillingMode = 'postpaid' | 'prepaid' | 'unlimited';

/**
 * Client access key at `access.api-keys`.
 * Billing usage fields (`used`, `wallet-balance`, `prepaid-balance`,
 * `monthly-credit-used`, `available`, `current-month`, `key-hash`) are
 * backend-owned and never written back.
 */
export interface ClientApiKeyEntry {
  key: string;
  name?: string;
  /** Billing mode: `postpaid`, `prepaid`, or `unlimited`. */
  'billing-mode'?: ClientApiKeyBillingMode;
  /** Monthly credit limit in CNY (postpaid). */
  'monthly-credit-limit'?: number;
  /** Overdraft limit in CNY (prepaid). */
  'overdraft-limit'?: number;
  /** Optional allowlist of model patterns (case-insensitive `*` wildcards). */
  models?: string[];
  /** Optional denylist of model patterns. */
  'excluded-models'?: string[];
  /** Current-month total spend in CNY. */
  used?: number;
  /** Wallet balance in CNY (negative means currently in overdraft). */
  'wallet-balance'?: number;
  /** Prepaid balance in CNY (>= 0). */
  'prepaid-balance'?: number;
  /** Current-month credit used in CNY (postpaid). */
  'monthly-credit-used'?: number;
  /** Total available balance/credit in CNY; `null`/absent for unlimited. */
  available?: number | null;
  /** Billing month, e.g. `"2026-10"`. */
  'current-month'?: string;
  /** SHA-256 hex digest of the key. */
  'key-hash'?: string;
}

/** Writable subset accepted by `PUT /config/access/api-keys`. */
export interface ClientApiKeyWriteEntry {
  key: string;
  name?: string;
  'billing-mode'?: ClientApiKeyBillingMode;
  'monthly-credit-limit'?: number;
  'overdraft-limit'?: number;
  models?: string[];
  'excluded-models'?: string[];
}

export interface Config {
  serverId?: string;
  providerGroups?: Record<string, unknown>;
  debug?: boolean;
  proxyUrl?: string;
  requestRetry?: number;
  quotaExceeded?: QuotaExceededConfig;
  requestLog?: boolean;
  loggingToFile?: boolean;
  logsMaxTotalSizeMb?: number;
  wsAuth?: boolean;
  forceModelPrefix?: boolean;
  routingStrategy?: string;
  apiKeys?: ClientApiKeyEntry[];
  geminiApiKeys?: GeminiKeyConfig[];
  interactionsApiKeys?: GeminiKeyConfig[];
  codexApiKeys?: ProviderKeyConfig[];
  metaApiKeys?: ProviderKeyConfig[];
  xaiApiKeys?: ProviderKeyConfig[];
  claudeApiKeys?: ProviderKeyConfig[];
  vertexApiKeys?: ProviderKeyConfig[];
  openaiCompatibility?: OpenAIProviderConfig[];
  oauthExcludedModels?: Record<string, string[]>;
  raw?: Record<string, unknown>;
}

export type RawConfigSection =
  | 'debug'
  | 'proxy-url'
  | 'request-retry'
  | 'quota-exceeded'
  | 'request-log'
  | 'logging-to-file'
  | 'logs-max-total-size-mb'
  | 'ws-auth'
  | 'force-model-prefix'
  | 'routing/strategy'
  | 'api-keys'
  | 'gemini-api-key'
  | 'interactions-api-key'
  | 'codex-api-key'
  | 'meta-api-key'
  | 'xai-api-key'
  | 'claude-api-key'
  | 'vertex-api-key'
  | 'openai-compatibility'
  | 'oauth-excluded-models';
