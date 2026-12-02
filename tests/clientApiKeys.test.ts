import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { ApiKeysCardEditor } from '@/features/config/components/blocks/ApiKeysCardEditor';
import {
  areClientApiKeysEqual,
  clientApiKeyWritePayload,
  mergeClientApiKeyUsage,
  normalizeClientApiKeys,
  summarizeClientApiKeyUsage,
} from '@/utils/clientApiKeys';
import { formatCny } from '@/utils/format';
import type { ClientApiKeyEntry } from '@/types/config';

describe('client API key normalization', () => {
  test('accepts legacy string entries and trims structured billing fields', () => {
    expect(
      normalizeClientApiKeys([
        '  fixture-legacy  ',
        '',
        {
          key: '  fixture-structured  ',
          name: '  self  ',
          'billing-mode': 'postpaid',
          'monthly-credit-limit': 100,
          used: 12.3456,
          'wallet-balance': 20,
          'prepaid-balance': 20,
          'monthly-credit-used': 12.3456,
          available: 107.6544,
          'current-month': ' 2026-10 ',
          'key-hash': ' abc123 ',
        },
        { name: 'missing key' },
        null,
      ])
    ).toEqual([
      { key: 'fixture-legacy' },
      {
        key: 'fixture-structured',
        name: 'self',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        used: 12.3456,
        'wallet-balance': 20,
        'prepaid-balance': 20,
        'monthly-credit-used': 12.3456,
        available: 107.6544,
        'current-month': '2026-10',
        'key-hash': 'abc123',
      },
    ]);
  });

  test('preserves negative wallet-balance for overdraft and ignores invalid billing modes', () => {
    expect(
      normalizeClientApiKeys([
        {
          key: 'a',
          'billing-mode': 'prepaid',
          'wallet-balance': -5.5,
          'prepaid-balance': 0,
          'overdraft-limit': 10,
          available: 4.5,
        },
        { key: 'b', 'billing-mode': 'invalid-mode', available: null },
      ])
    ).toEqual([
      {
        key: 'a',
        'billing-mode': 'prepaid',
        'wallet-balance': -5.5,
        'prepaid-balance': 0,
        'overdraft-limit': 10,
        available: 4.5,
      },
      { key: 'b', available: null },
    ]);
  });

  test('ignores non-array payloads', () => {
    expect(normalizeClientApiKeys(undefined)).toEqual([]);
    expect(normalizeClientApiKeys({ key: 'a' })).toEqual([]);
  });
});

describe('client API key write payload', () => {
  test('strips backend-owned billing usage fields and preserves writable policy fields', () => {
    const entries: ClientApiKeyEntry[] = [
      {
        key: ' fixture-a ',
        name: ' self ',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        used: 1.2345,
        'wallet-balance': 20,
        'prepaid-balance': 20,
        'monthly-credit-used': 1.2345,
        available: 118.7655,
        'current-month': '2026-10',
        'key-hash': 'abc123',
      },
      { key: ' fixture-b ', name: '   ', used: 2 },
      { key: '   ' },
    ];

    expect(clientApiKeyWritePayload(entries)).toEqual([
      {
        key: 'fixture-a',
        name: 'self',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
      },
      { key: 'fixture-b' },
    ]);
  });

  test('equality ignores read-only usage refreshes', () => {
    const before: ClientApiKeyEntry[] = [
      {
        key: 'a',
        name: 'self',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        used: 1,
        'current-month': '2026-10',
        'key-hash': 'h1',
      },
    ];
    const refreshed: ClientApiKeyEntry[] = [
      {
        key: 'a',
        name: 'self',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        used: 9,
        'monthly-credit-used': 9,
        available: 91,
        'current-month': '2026-10',
        'key-hash': 'h1',
      },
    ];
    expect(areClientApiKeysEqual(before, refreshed)).toBe(true);

    const edited: ClientApiKeyEntry[] = [
      { key: 'a', name: 'renamed', 'billing-mode': 'postpaid', 'monthly-credit-limit': 100 },
    ];
    expect(areClientApiKeysEqual(before, edited)).toBe(false);
  });

  test('merges billing state by full key without taking editable name from usage', () => {
    const configured: ClientApiKeyEntry[] = [{ key: 'a', name: 'local-name' }, { key: 'b' }];
    const usage: ClientApiKeyEntry[] = [
      {
        key: 'a',
        name: 'server-name',
        'billing-mode': 'prepaid',
        'overdraft-limit': 10,
        used: 1.2345,
        'wallet-balance': 50,
        'prepaid-balance': 50,
        available: 60,
        'current-month': '2026-10',
        'key-hash': 'h1',
      },
      { key: 'unknown', used: 3 },
    ];
    expect(mergeClientApiKeyUsage(configured, usage)).toEqual([
      {
        key: 'a',
        name: 'local-name',
        'billing-mode': 'prepaid',
        'overdraft-limit': 10,
        used: 1.2345,
        'wallet-balance': 50,
        'prepaid-balance': 50,
        available: 60,
        'current-month': '2026-10',
        'key-hash': 'h1',
      },
      { key: 'b' },
    ]);
  });
});

describe('client API key usage summary', () => {
  test('summarizes postpaid credit thresholds and danger when available <= 0', () => {
    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        'monthly-credit-used': 10,
        'prepaid-balance': 20,
        available: 110,
        used: 10,
      })
    ).toMatchObject({
      mode: 'postpaid',
      percent: 10,
      tone: 'normal',
    });

    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        'monthly-credit-used': 85,
        available: 15,
      }).tone
    ).toBe('warning');

    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'postpaid',
        'monthly-credit-limit': 100,
        'monthly-credit-used': 100,
        available: 0,
      })
    ).toMatchObject({
      percent: 100,
      tone: 'danger',
    });
  });

  test('summarizes prepaid balance, overdraft warning, and exhausted danger', () => {
    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'prepaid',
        'prepaid-balance': 30,
        'wallet-balance': 30,
        'overdraft-limit': 10,
        available: 40,
        used: 5,
      })
    ).toMatchObject({
      mode: 'prepaid',
      overdraftUsed: 0,
      tone: 'normal',
    });

    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'prepaid',
        'prepaid-balance': 0,
        'wallet-balance': -4,
        'overdraft-limit': 10,
        available: 6,
        used: 14,
      })
    ).toMatchObject({
      mode: 'prepaid',
      overdraftUsed: 4,
      tone: 'warning',
    });

    expect(
      summarizeClientApiKeyUsage({
        key: 'a',
        'billing-mode': 'prepaid',
        'prepaid-balance': 0,
        'wallet-balance': -10,
        'overdraft-limit': 10,
        available: 0,
        used: 20,
      }).tone
    ).toBe('danger');
  });

  test('treats missing or unlimited mode as unlimited', () => {
    expect(
      summarizeClientApiKeyUsage({ key: 'a', used: 1.5, 'current-month': '2026-10' })
    ).toMatchObject({
      mode: 'unlimited',
      used: 1.5,
      month: '2026-10',
      available: null,
      ratio: null,
      percent: null,
      tone: 'unlimited',
    });
  });

  test('formats CNY with ¥ and at least two, at most four decimals', () => {
    expect(formatCny(20)).toBe('¥20.00');
    expect(formatCny(1.2345)).toBe('¥1.2345');
    expect(formatCny(0)).toBe('¥0.00');
    expect(formatCny(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('client API key locale coverage', () => {
  test('zh-CN and en translate billing fields', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const translation = (i18n.getResource(locale, 'translation') ?? {}) as Record<string, unknown>;
      const resolve = (path: string): unknown =>
        path.split('.').reduce<unknown>((node, part) => {
          if (node && typeof node === 'object') return (node as Record<string, unknown>)[part];
          return undefined;
        }, translation);
      for (const key of [
        'config_management.visual.api_keys.billing.mode_postpaid',
        'config_management.visual.api_keys.billing.mode_prepaid',
        'config_management.visual.api_keys.billing.mode_unlimited',
        'config_management.visual.api_keys.billing.used',
        'config_management.visual.api_keys.billing.credit',
        'config_management.visual.api_keys.billing.prepaid',
        'config_management.visual.api_keys.billing.overdraft_used',
        'config_management.visual.api_keys.billing.overdraft_limit',
        'config_management.visual.api_keys.billing.available',
        'config_management.visual.api_keys.billing.aria_label',
        'config_management.visual.api_keys.billing.month_label',
      ]) {
        expect(typeof resolve(key)).toBe('string');
      }
    }
  });
});

describe('ApiKeysCardEditor rendering', () => {
  test('shows postpaid, prepaid, and unlimited billing states in CNY without USD', async () => {
    await i18n.changeLanguage('zh-CN');
    const markup = renderToStaticMarkup(
      createElement(ApiKeysCardEditor, {
        value: [
          {
            key: 'sk-postpaid-secret',
            name: 'postpaid-user',
            'billing-mode': 'postpaid',
            'monthly-credit-limit': 100,
            'monthly-credit-used': 25,
            'prepaid-balance': 10,
            available: 85,
            used: 25,
            'current-month': '2026-12',
          },
          {
            key: 'sk-prepaid-secret',
            name: 'prepaid-user',
            'billing-mode': 'prepaid',
            'prepaid-balance': 0,
            'wallet-balance': -5,
            'overdraft-limit': 20,
            available: 15,
            used: 35,
            'current-month': '2026-12',
          },
          {
            key: 'sk-unlimited-secret',
            'billing-mode': 'unlimited',
            used: 1.2345,
          },
        ],
        onChange: () => {},
      })
    );

    expect(markup).toContain('postpaid-user');
    expect(markup).toContain('prepaid-user');
    expect(markup).toContain('2026-12');
    expect(markup).not.toContain('sk-postpaid-secret');
    expect(markup).not.toContain('sk-prepaid-secret');
    expect(markup).not.toContain('sk-unlimited-secret');
    expect(markup).toContain('月结后付');
    expect(markup).toContain('预付充值');
    expect(markup).toContain('不限额');
    expect(markup).toContain('当前透支 ¥5.00');
    expect(markup).toContain('¥1.2345');
    expect(markup).toContain('role="progressbar"');
    expect(markup).not.toContain('$');
  });
});
