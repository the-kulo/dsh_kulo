/** User control for model-selectable subagent delegation in new sessions. */

import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  ModelWorkNature,
  SubagentModelCandidate,
  SubagentModelSelectionCardFace,
  SubagentModelSelectionCardState,
} from './subagent-model-selection-card-controller.ts'
import { MODEL_WORK_NATURES } from './subagent-model-selection-card-controller.ts'
import type { SubagentSettingsLocaleKey } from './locales.ts'
import css from './SubagentModelSelectionFields.module.css'

/** Locale key for one work nature's label. */
const NATURE_LABEL_KEYS: Record<ModelWorkNature, SubagentSettingsLocaleKey> = {
  code: 'subagentModelSelectionNatureCode',
  test: 'subagentModelSelectionNatureTest',
  research: 'subagentModelSelectionNatureResearch',
  discussion: 'subagentModelSelectionNatureDiscussion',
  sensitive: 'subagentModelSelectionNatureSensitive',
  simple: 'subagentModelSelectionNatureSimple',
}

/** Plain model state and callbacks supplied by the owning Subagent card. */
export type SubagentModelSelectionFieldsProps = PropsLocale<'settings.subagent'>
  & Pick<SubagentModelSelectionCardFace,
    'toggleEnabled' | 'toggleModel' | 'retryCatalog' | 'toggleAutoSelect' | 'toggleAutoSelectable'
    | 'setCapabilityNatures' | 'setCapabilityPriority' | 'setCapabilityLevel' | 'setCapabilityContextWindow'
    | 'setCapabilityModalities' | 'setCapabilityCost' | 'setCapabilitySpeed'
    | 'setCapabilityPool'>
  & { state: SubagentModelSelectionCardState }

/** One line of the read-only automatic-routing rule summary. */
function RoutingRule(props: { label: string; rule: string }) {
  return (
    <div className={css.ruleRow}>
      <span className={css.ruleCategory}>{props.label}</span>
      <span className={css.ruleText}>{props.rule}</span>
    </div>
  )
}

/**
 * Render the default-off preference and its exact adapter-route choices.
 * @param props - locale copy, the card snapshot, and its staged actions.
 * @returns the model permission and route choices inside the shared card.
 */
export function SubagentModelSelectionFields(props: SubagentModelSelectionFieldsProps) {
  const { t, state } = props
  const availableGroups = new Map<string, {
    providerName: string
    candidates: SubagentModelCandidate[]
  }>()
  const unavailable: SubagentModelCandidate[] = []
  for (const candidate of state.candidates) {
    if (!candidate.available) {
      unavailable.push(candidate)
      continue
    }
    const group = availableGroups.get(candidate.provider)
    if (group === undefined) {
      availableGroups.set(candidate.provider, {
        providerName: candidate.providerName,
        candidates: [candidate],
      })
    } else {
      group.candidates.push(candidate)
    }
  }
  const renderCandidate = (candidate: SubagentModelCandidate) => {
    const usage = state.usage === undefined ? undefined : state.usage?.get(candidate.key)
    return (
      <div key={candidate.key} className={css.modelEntry}>
        <label className={css.model}>
          <input
            type="checkbox"
            checked={candidate.selected}
            disabled={!state.writable || state.saving}
            onChange={() => { props.toggleModel(candidate.key) }}
          />
          <span>
            <span className={css.modelName}>{candidate.modelName}</span>
            <span className={css.route}>{`${candidate.providerName} · ${candidate.provider}/${candidate.model}`}</span>
          </span>
          {!candidate.available
            ? <span className={css.unavailable}>{t('subagentModelSelectionUnavailable')}</span>
            : null}
        </label>
        {candidate.selected && state.autoSelect
          ? (
            <div className={css.capability}>
              <label className={css.capabilityToggle}>
                <input
                  type="checkbox"
                  aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityAutoSelectable')}`}
                  checked={candidate.capability?.autoSelectable ?? false}
                  disabled={!state.writable || state.saving}
                  onChange={() => { props.toggleAutoSelectable(candidate.key) }}
                />
                <span>{t('subagentModelSelectionCapabilityAutoSelectable')}</span>
              </label>
              <div className={css.capabilityFields}>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityLevel')}</span>
                  <select
                    className={css.capabilitySelect}
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityLevel')}`}
                    value={String(candidate.capability?.level ?? 3)}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilityLevel(candidate.key, event.target.value) }}
                  >
                    <option value="1">{t('subagentModelSelectionCapabilityLevel1')}</option>
                    <option value="2">{t('subagentModelSelectionCapabilityLevel2')}</option>
                    <option value="3">{t('subagentModelSelectionCapabilityLevel3')}</option>
                    <option value="4">{t('subagentModelSelectionCapabilityLevel4')}</option>
                    <option value="5">{t('subagentModelSelectionCapabilityLevel5')}</option>
                  </select>
                </label>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityContextWindow')}</span>
                  <input
                    className={css.capabilityNumber}
                    type="number"
                    step={1}
                    min={1}
                    placeholder={t('subagentModelSelectionCapabilityContextWindowUndeclared')}
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityContextWindow')}`}
                    value={candidate.capability?.contextWindow ?? ''}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilityContextWindow(candidate.key, event.target.value) }}
                  />
                </label>
                <div className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityModalities')}</span>
                  <div className={css.capabilityCheckRow}>
                    {(['text', 'image'] as const).map(modality => (
                      <label className={css.capabilityCheck} key={modality}>
                        <input
                          type="checkbox"
                          aria-label={`${candidate.provider}/${candidate.model} ${t(modality === 'text'
                            ? 'subagentModelSelectionCapabilityModalityText'
                            : 'subagentModelSelectionCapabilityModalityImage')}`}
                          checked={(candidate.capability?.inputModalities ?? []).includes(modality)}
                          disabled={!state.writable || state.saving}
                          onChange={() => {
                            const current = candidate.capability?.inputModalities ?? []
                            props.setCapabilityModalities(candidate.key,
                              current.includes(modality)
                                ? current.filter(value => value !== modality)
                                : [...current, modality])
                          }}
                        />
                        <span>{t(modality === 'text'
                          ? 'subagentModelSelectionCapabilityModalityText'
                          : 'subagentModelSelectionCapabilityModalityImage')}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityPriority')}</span>
                  <input
                    className={css.capabilityNumber}
                    type="number"
                    step={1}
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityPriority')}`}
                    value={candidate.capability?.priority ?? 0}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilityPriority(candidate.key, event.target.value) }}
                  />
                  <span className={css.hint}>{t('subagentModelSelectionCapabilityPriorityHint')}</span>
                </label>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityCost')}</span>
                  <select
                    className={css.capabilitySelect}
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityCost')}`}
                    value={candidate.capability?.cost ?? ''}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilityCost(candidate.key, event.target.value) }}
                  >
                    <option value="">{t('subagentModelSelectionCapabilityTierUndeclared')}</option>
                    <option value="free">{t('subagentModelSelectionCapabilityCostFree')}</option>
                    <option value="low">{t('subagentModelSelectionCapabilityCostLow')}</option>
                    <option value="standard">{t('subagentModelSelectionCapabilityCostStandard')}</option>
                    <option value="high">{t('subagentModelSelectionCapabilityCostHigh')}</option>
                  </select>
                </label>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilitySpeed')}</span>
                  <select
                    className={css.capabilitySelect}
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilitySpeed')}`}
                    value={candidate.capability?.speed ?? ''}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilitySpeed(candidate.key, event.target.value) }}
                  >
                    <option value="">{t('subagentModelSelectionCapabilityTierUndeclared')}</option>
                    <option value="fast">{t('subagentModelSelectionCapabilitySpeedFast')}</option>
                    <option value="balanced">{t('subagentModelSelectionCapabilitySpeedBalanced')}</option>
                    <option value="slow">{t('subagentModelSelectionCapabilitySpeedSlow')}</option>
                  </select>
                </label>
                <label className={css.capabilityField}>
                  <span className={css.capabilityLabel}>{t('subagentModelSelectionCapabilityPool')}</span>
                  <input
                    className={css.capabilityTags}
                    type="text"
                    aria-label={`${candidate.provider}/${candidate.model} ${t('subagentModelSelectionCapabilityPool')}`}
                    placeholder={candidate.provider}
                    value={candidate.capability?.pool ?? ''}
                    disabled={!state.writable || state.saving}
                    onChange={(event) => { props.setCapabilityPool(candidate.key, event.target.value) }}
                  />
                  <span className={css.hint}>{t('subagentModelSelectionCapabilityPoolHint')}</span>
                </label>
                {state.usage !== undefined
                  ? (
                    <div className={css.usageRow}>
                      <span className={css.capabilityLabel}>{t('subagentModelSelectionUsage')}</span>
                      <span className={css.usageValue}>
                        {usage === undefined || usage === null
                          ? t('subagentModelSelectionUsageUnavailable')
                          : t('subagentModelSelectionUsageValue', {
                            requests: usage.requests,
                            tokens: usage.totalTokens,
                          })}
                      </span>
                    </div>
                  )
                  : null}
              </div>
            </div>
          )
          : null}
      </div>
    )
  }
  return (
    <>
      <div className={css.permission}>
        <div className={css.toggleRow}>
          <span className={css.toggleLabel}>{t('subagentModelSelectionToggle')}</span>
          <Switch
            checked={state.enabled}
            label={t('subagentModelSelectionToggle')}
            disabled={!state.writable || state.saving}
            onChange={props.toggleEnabled}
          />
        </div>
        <p className={css.hint}>
          {t(state.enabled ? 'subagentModelSelectionChoose' : 'subagentModelSelectionOff')}
        </p>
        {state.enabled
          ? (
            <>
              <div className={css.toggleRow}>
                <span className={css.toggleLabel}>{t('subagentModelSelectionAutoSelect')}</span>
                <Switch
                  checked={state.autoSelect}
                  label={t('subagentModelSelectionAutoSelect')}
                  disabled={!state.writable || state.saving}
                  onChange={props.toggleAutoSelect}
                />
              </div>
              <p className={css.hint}>{t('subagentModelSelectionAutoSelectHint')}</p>
            </>
          )
          : null}
      </div>
      {state.enabled
        ? (
          <div className={css.selection}>
            {state.catalogStatus === 'loading'
              ? <p className={css.notice} role="status">{t('subagentModelSelectionLoading')}</p>
              : null}
            {state.catalogStatus === 'error'
              ? (
                <div className={css.catalogError} role="alert">
                  <span>{t('subagentModelSelectionLoadFailed')}</span>
                  <button type="button" disabled={state.saving} onClick={props.retryCatalog}>
                    {t('subagentModelSelectionRetry')}
                  </button>
                </div>
              )
              : null}
            {state.catalogPartial
              ? <p className={css.notice}>{t('subagentModelSelectionPartial')}</p>
              : null}
            {state.candidates.length > 0
              ? (
                <fieldset className={css.models}>
                  <legend>{t('subagentModelSelectionAllowed')}</legend>
                  {[...availableGroups].map(([provider, group]) => (
                    <div key={provider} className={css.modelGroup}>
                      <div className={css.providerName}>{group.providerName}</div>
                      {group.candidates.map(renderCandidate)}
                    </div>
                  ))}
                  {unavailable.length > 0
                    ? (
                      <div className={css.modelGroup}>
                        <div className={css.providerName}>{t('subagentModelSelectionUnavailableGroup')}</div>
                        {unavailable.map(renderCandidate)}
                      </div>
                    )
                    : null}
                </fieldset>
              )
              : state.catalogStatus === 'ready'
                ? <p className={css.notice}>{t('subagentModelSelectionEmpty')}</p>
                : null}
            <div className={css.pools}>
              <div className={css.rulesTitle}>{t('subagentModelSelectionCapabilityNatures')}</div>
              {MODEL_WORK_NATURES.map(nature => (
                <fieldset key={nature} className={css.pool}>
                  <legend className={css.capabilityLabel}>{t(NATURE_LABEL_KEYS[nature])}</legend>
                  <div className={css.poolModels}>
                    {state.candidates.filter(candidate => candidate.selected).map(candidate => {
                      const selected = candidate.capability?.natures.includes(nature) ?? false
                      return (
                        <label key={candidate.key} className={css.capabilityNature}>
                          <input
                            type="checkbox"
                            aria-label={`${t(NATURE_LABEL_KEYS[nature])} ${candidate.provider}/${candidate.model}`}
                            checked={selected}
                            disabled={!state.writable || state.saving}
                            onChange={() => {
                              const current = candidate.capability?.natures ?? []
                              props.setCapabilityNatures(candidate.key,
                                selected ? current.filter(entry => entry !== nature) : [...current, nature])
                            }}
                          />
                          <span>{candidate.provider}/{candidate.model}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
            <p className={css.hint}>{t('subagentModelSelectionCapabilityNaturesHint')}</p>
            {state.invalid ? <p className={css.invalid}>{t('subagentModelSelectionRequired')}</p> : null}
            {state.autoSelect
              ? (
                <div className={css.rules}>
                  <div className={css.rulesTitle}>{t('subagentModelSelectionRoutingRules')}</div>
                  <RoutingRule
                    label={t('subagentModelSelectionRuleSensitive')}
                    rule={t('subagentModelSelectionRuleSensitiveText')}
                  />
                  <RoutingRule
                    label={t('subagentModelSelectionRuleCode')}
                    rule={t('subagentModelSelectionRuleCodeText')}
                  />
                  <RoutingRule
                    label={t('subagentModelSelectionRuleReasoning')}
                    rule={t('subagentModelSelectionRuleReasoningText')}
                  />
                  <RoutingRule
                    label={t('subagentModelSelectionRuleSimple')}
                    rule={t('subagentModelSelectionRuleSimpleText')}
                  />
                  <p className={css.hint}>{t('subagentModelSelectionRoutingSort')}</p>
                </div>
              )
              : null}
          </div>
        )
        : null}
      {state.conflicted
        ? <p className={css.conflict} role="status">{t('subagentModelSelectionConflict')}</p>
        : null}
    </>
  )
}
