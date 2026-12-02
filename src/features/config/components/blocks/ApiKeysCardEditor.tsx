import { memo, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { FieldLabel } from '@/components/ui/FieldLabel';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { ClientApiKeyEntry } from '@/types/config';
import { apiKeysApi } from '@/services/api/apiKeys';
import {
  areClientApiKeysEqual,
  mergeClientApiKeyUsage,
  summarizeClientApiKeyUsage,
} from '@/utils/clientApiKeys';
import { copyToClipboard } from '@/utils/clipboard';
import { generateSecureApiKey } from '@/utils/apiKey';
import { formatCny, formatPercent, maskApiKey } from '@/utils/format';
import { isValidApiKeyCharset } from '@/utils/validation';
import { ApiKeyStrengthMeter } from './ApiKeyStrengthMeter';
import styles from './Blocks.module.scss';

interface ApiKeysCardEditorProps {
  value: ClientApiKeyEntry[];
  disabled?: boolean;
  onChange: (nextValue: ClientApiKeyEntry[]) => void;
}

/** 单条密钥的当前计费模式与只读用量状态。 */
function ApiKeyBillingStatus({ entry }: { entry: ClientApiKeyEntry }) {
  const { t } = useTranslation();
  const usage = summarizeClientApiKeyUsage(entry);
  const used = formatCny(usage.used);
  const modeLabel = t(`config_management.visual.api_keys.billing.mode_${usage.mode}`);

  const details: string[] = [];
  if (usage.mode === 'postpaid') {
    details.push(t('config_management.visual.api_keys.billing.used', { amount: used }));
    if (usage.monthlyCreditLimit !== undefined) {
      details.push(
        t('config_management.visual.api_keys.billing.credit', {
          used: formatCny(usage.monthlyCreditUsed),
          limit: formatCny(usage.monthlyCreditLimit),
        })
      );
    }
    details.push(
      t('config_management.visual.api_keys.billing.prepaid', {
        amount: formatCny(usage.prepaidBalance),
      })
    );
    if (usage.available !== null) {
      details.push(
        t('config_management.visual.api_keys.billing.available', {
          amount: formatCny(usage.available),
        })
      );
    }
  } else if (usage.mode === 'prepaid') {
    details.push(
      t('config_management.visual.api_keys.billing.prepaid', {
        amount: formatCny(usage.prepaidBalance),
      })
    );
    if (usage.overdraftUsed > 0) {
      details.push(
        t('config_management.visual.api_keys.billing.overdraft_used', {
          amount: formatCny(usage.overdraftUsed),
        })
      );
    }
    details.push(
      t('config_management.visual.api_keys.billing.overdraft_limit', {
        amount: formatCny(usage.overdraftLimit),
      })
    );
    if (usage.available !== null) {
      details.push(
        t('config_management.visual.api_keys.billing.available', {
          amount: formatCny(usage.available),
        })
      );
    }
    details.push(t('config_management.visual.api_keys.billing.used', { amount: used }));
  } else {
    details.push(t('config_management.visual.api_keys.billing.used', { amount: used }));
  }

  const percent = usage.percent;

  return (
    <span className={styles.apiKeyQuota} data-tone={usage.tone}>
      {usage.month && (
        <span
          className={styles.apiKeyQuotaMonth}
          aria-label={t('config_management.visual.api_keys.billing.month_label', {
            month: usage.month,
          })}
        >
          {usage.month}
        </span>
      )}
      <span className={styles.apiKeyBillingMode} data-mode={usage.mode}>
        {modeLabel}
      </span>
      <span className={styles.apiKeyQuotaText}>{details.join(' · ')}</span>
      {usage.mode === 'postpaid' && percent !== null && (
        <>
          <span className={styles.apiKeyQuotaPercent}>{formatPercent(percent)}</span>
          <span
            className={styles.apiKeyQuotaTrack}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
            aria-valuetext={`${formatPercent(percent)} — ${details.join(' · ')}`}
            aria-label={t('config_management.visual.api_keys.billing.aria_label')}
          >
            <span
              className={styles.apiKeyQuotaFill}
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </span>
        </>
      )}
    </span>
  );
}

export const ApiKeysCardEditor = memo(function ApiKeysCardEditor({
  value,
  disabled,
  onChange,
}: ApiKeysCardEditorProps) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const apiBase = useAuthStore((state) => state.apiBase);
  const apiKeys = value;

  // 专用接口会返回当月消费；完整配置只含可写字段，因此仅用于展示，不进入表单脏值。
  const [usageEntries, setUsageEntries] = useState<ClientApiKeyEntry[]>([]);
  useEffect(() => {
    setUsageEntries([]);
    if (!apiBase) return;
    let cancelled = false;
    apiKeysApi
      .list()
      .then((entries) => {
        if (!cancelled) setUsageEntries(entries);
      })
      .catch(() => {
        // 旧后端没有该接口时保持配置中的字段即可。
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase]);

  const displayApiKeys = useMemo(
    () => mergeClientApiKeyUsage(apiKeys, usageEntries),
    [apiKeys, usageEntries]
  );

  const apiKeyInputId = useId();
  const apiKeyHintId = `${apiKeyInputId}-hint`;
  const apiKeyErrorId = `${apiKeyInputId}-error`;
  const modelsInputId = useId();
  const modelsHintId = `${modelsInputId}-hint`;

  const [modalOpen, setModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [nameValue, setNameValue] = useState('');
  const [modelsValue, setModelsValue] = useState('');
  const [formError, setFormError] = useState('');

  const openAddModal = () => {
    setEditingIndex(null);
    setInputValue('');
    setNameValue('');
    setModelsValue('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (index: number) => {
    const entry = displayApiKeys[index];
    if (!entry) return;
    setEditingIndex(index);
    setInputValue(entry.key);
    setNameValue(entry.name ?? '');
    setModelsValue((entry.models ?? []).join('\n'));
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingIndex(null);
    setInputValue('');
    setNameValue('');
    setModelsValue('');
    setFormError('');
  };

  const handleDelete = (index: number) => {
    onChange(apiKeys.filter((_, i) => i !== index));
  };

  const handleSave = () => {
    const trimmedKey = inputValue.trim();
    if (!trimmedKey) {
      setFormError(t('config_management.visual.api_keys.error_empty'));
      return;
    }
    if (!isValidApiKeyCharset(trimmedKey)) {
      setFormError(t('config_management.visual.api_keys.error_invalid'));
      return;
    }

    // 只写可写字段；used / current-month / key-hash 由展示层的专用接口提供。
    // 编辑时以原条目为基准，避免丢弃本表单未呈现的字段（例如 excluded-models）。
    const nextEntry: ClientApiKeyEntry =
      editingIndex === null ? { key: trimmedKey } : { ...apiKeys[editingIndex], key: trimmedKey };
    const trimmedName = nameValue.trim();
    if (trimmedName) nextEntry.name = trimmedName;
    else delete nextEntry.name;

    const models = modelsValue
      .split(/[\n,]+/)
      .map((pattern) => pattern.trim())
      .filter((pattern) => pattern.length > 0)
      .filter((pattern, index, all) => all.indexOf(pattern) === index);
    if (models.length > 0) nextEntry.models = models;
    else delete nextEntry.models;

    const nextKeys =
      editingIndex === null
        ? [...apiKeys, nextEntry]
        : apiKeys.map((entry, index) => (index === editingIndex ? nextEntry : entry));

    if (!areClientApiKeysEqual(nextKeys, apiKeys)) onChange(nextKeys);
    closeModal();
  };

  const handleCopy = async (apiKey: string) => {
    const copied = await copyToClipboard(apiKey);
    showNotification(
      t(copied ? 'notification.link_copied' : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  };

  const handleGenerate = () => {
    setInputValue(generateSecureApiKey());
    setFormError('');
  };

  return (
    <div className={styles.apiKeys}>
      <div className={styles.apiKeysHeader}>
        <span className={styles.apiKeysTitle}>{t('config_management.visual.api_keys.label')}</span>
        <Button size="sm" onClick={openAddModal} disabled={disabled}>
          {t('config_management.visual.api_keys.add')}
        </Button>
      </div>

      {apiKeys.length === 0 ? (
        <div className={styles.emptyState}>{t('config_management.visual.api_keys.empty')}</div>
      ) : (
        <ol className={styles.apiKeyList}>
          {displayApiKeys.map((entry, index) => (
            <li key={index} className={styles.apiKeyRow}>
              <span className={styles.apiKeyIndex}>#{index + 1}</span>
              <span className={styles.apiKeyMeta}>
                <span className={styles.apiKeyIdentity}>
                  {entry.name && <span className={styles.apiKeyName}>{entry.name}</span>}
                  <span className={styles.apiKeyValue}>{maskApiKey(entry.key)}</span>
                  {entry.models && entry.models.length > 0 && (
                    <span className={styles.apiKeyModels}>{entry.models.join(', ')}</span>
                  )}
                </span>
                <ApiKeyBillingStatus entry={entry} />
              </span>
              <span className={styles.apiKeyActions}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopy(entry.key)}
                  disabled={disabled}
                >
                  {t('common.copy')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openEditModal(index)}
                  disabled={disabled}
                >
                  {t('config_management.visual.common.edit')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.apiKeyDelete}
                  onClick={() => handleDelete(index)}
                  disabled={disabled}
                >
                  {t('config_management.visual.common.delete')}
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={
          editingIndex !== null
            ? t('config_management.visual.api_keys.edit_title')
            : t('config_management.visual.api_keys.add_title')
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={disabled}>
              {t('config_management.visual.common.cancel')}
            </Button>
            <Button onClick={handleSave} disabled={disabled}>
              {editingIndex !== null
                ? t('config_management.visual.common.update')
                : t('config_management.visual.common.add')}
            </Button>
          </>
        }
      >
        {/* 两条说明都收进标签后的 InfoTip，并以视觉隐藏副本留给 aria-describedby。 */}
        <Input
          label={t('config_management.visual.api_keys.name_label')}
          hint={t('config_management.visual.api_keys.name_hint')}
          value={nameValue}
          onChange={(event) => setNameValue(event.target.value)}
          placeholder={t('config_management.visual.api_keys.name_placeholder')}
          disabled={disabled}
        />
        <div className="form-group">
          <FieldLabel
            htmlFor={apiKeyInputId}
            label={t('config_management.visual.api_keys.input_label')}
            hint={t('config_management.visual.api_keys.input_hint')}
            hintId={apiKeyHintId}
          />
          <div className={styles.apiKeyModalInputRow}>
            <input
              id={apiKeyInputId}
              className="input"
              placeholder={t('config_management.visual.api_keys.input_placeholder')}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={disabled}
              aria-describedby={formError ? `${apiKeyErrorId} ${apiKeyHintId}` : apiKeyHintId}
              aria-invalid={Boolean(formError)}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleGenerate}
              disabled={disabled}
            >
              {t('config_management.visual.api_keys.generate')}
            </Button>
          </div>
          <ApiKeyStrengthMeter value={inputValue} />
          {formError && (
            <div id={apiKeyErrorId} className="error-box">
              {formError}
            </div>
          )}
        </div>
        <div className="form-group">
          <label htmlFor={modelsInputId}>
            {t('config_management.visual.api_keys.models_label')}
          </label>
          <textarea
            id={modelsInputId}
            className="input"
            rows={3}
            placeholder={t('config_management.visual.api_keys.models_placeholder')}
            value={modelsValue}
            onChange={(event) => setModelsValue(event.target.value)}
            aria-describedby={modelsHintId}
            disabled={disabled}
          />
          <div id={modelsHintId} className="hint">
            {t('config_management.visual.api_keys.models_hint')}
          </div>
        </div>
      </Modal>
    </div>
  );
});
