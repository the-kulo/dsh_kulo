/** Model gateway settings section for the six-dimension routing topology. */

import { useId, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button, IconCloseOutlineRegular, IconPlusOutlineRegular, Modal, Switch, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  GatewayLevel, GatewayModality, GatewayModelProfile, GatewayNature, GatewayPool, GatewayZone,
  ModelGatewayCardFace, ModelGatewayCardState,
} from './model-gateway-card-controller.ts'
import { COST_OPTIONS, LEVEL_OPTIONS, NATURE_OPTIONS, SPEED_OPTIONS, ZONE_OPTIONS, poolColor } from './model-gateway-card-controller.ts'
import type { ModelGatewayLocaleKey, ModelGatewayTranslate } from './locales.ts'
import { RoutingTopology } from './RoutingTopology.tsx'
import css from './ModelGatewaySection.module.css'

/** Registration-side face for the model gateway settings section. */
export type ModelGatewaySectionFace = Pick<ModelGatewayCardFace,
  'hooks' | 'toggleEnabled' | 'save' | 'discard'
  | 'setRouteProvider' | 'setRouteModel' | 'setRouteZone' | 'setProfileField'
  | 'addRoute' | 'removeRoute'
  | 'addPool' | 'setPoolField' | 'removePool'
>

/** Framework-derived props for the model gateway settings section. */
export type ModelGatewaySectionProps = PropsRuntime<'settings.section'>
  & PropsLocale<'settings.model-gateway'>
  & InjectFace<ModelGatewaySectionFace>

/** Which route the editor is opening: an existing row or a new one per zone. */
type EditorTarget =
  | { kind: 'edit'; index: number }
  | { kind: 'create'; zone: GatewayZone }

/**
 * Render the model gateway settings form with the six-dimension routing topology.
 * @param props - Locale, the gateway form snapshot, and its actions.
 * @returns the model-gateway settings form.
 */
export function ModelGatewaySection(props: ModelGatewaySectionProps) {
  const { t } = props
  const state = props.useModelGatewayCard(snapshot => snapshot)
  const [target, setTarget] = useState<EditorTarget | null>(null)
  const [poolTarget, setPoolTarget] = useState<string | null>(null)
  const closeEditor = () => { setTarget(null) }
  const closePoolEditor = () => { setPoolTarget(null) }
  const actions = {
    onProvider: props.setRouteProvider,
    onModel: props.setRouteModel,
    onZone: props.setRouteZone,
    onProfileField: props.setProfileField,
    onRemove: props.removeRoute,
    onAdd: props.addRoute,
  }
  const poolActions: PoolEditorActions = {
    onSetPoolField: props.setPoolField,
    onRemovePool: props.removePool,
  }
  return (
    <section className={css.section}>
      <h2 className={css.title}>{t('gatewayTitle')}</h2>
      <p className={css.description}>{t('gatewayDescription')}</p>
      {state.available
        ? (
          <div className={css.body}>
            <div className={css.card}>
              <div className={css.cardHeader}>
                <h3 className={css.cardTitle}>{t('gatewayEnabled')}</h3>
                <p className={css.cardHint}>{t('gatewayEnabledHint')}</p>
              </div>
              <div className={css.toggleRow}>
                <span className={css.toggleLabel}>{t('gatewayEnabled')}</span>
                <Switch
                  checked={state.enabled}
                  label={t('gatewayEnabled')}
                  disabled={!state.writable || state.saving}
                  onChange={props.toggleEnabled}
                />
              </div>
            </div>

            <div className={css.card}>
              <div className={css.cardHeader}>
                <h3 className={css.cardTitle}>{t('routingTitle')}</h3>
                <p className={css.cardHint}>{t('routingDescription')}</p>
                <p className={css.cardHint}>{t('routingBoardHint')}</p>
              </div>
              <RoutingTopology
                state={state}
                t={t}
                disabled={!state.writable || state.saving}
                onEdit={(index) => { setTarget({ kind: 'edit', index }) }}
                onAdd={(zone) => { setTarget({ kind: 'create', zone }) }}
              />
            </div>

            <div className={css.card}>
              <div className={css.cardHeader}>
                <h3 className={css.cardTitle}>{t('poolsTitle')}</h3>
                <p className={css.cardHint}>{t('poolsDescription')}</p>
              </div>
              {state.pools.length === 0
                ? <p className={css.cardHint}>{t('poolsEmpty')}</p>
                : (
                  <ul className={css.poolList}>
                    {state.pools.map(pool => (
                      <li className={css.poolRow} key={pool.id}>
                        <span
                          className={css.poolSwatch}
                          style={{ background: poolColor(state.pools, pool.id) }}
                        />
                        <span className={css.poolRowName}>{pool.name === '' ? t('poolUnnamed') : pool.name}</span>
                        {pool.sticky ? <Tag tone="info">{t('poolStickyBadge')}</Tag> : null}
                        <span className={css.poolRowMeta}>
                          <span>{t('poolRowModels', { count: pool.models.length })}</span>
                          {pool.prefixes.length > 0
                            ? <span> · {t('poolRowPrefixes', { count: pool.prefixes.length })}</span>
                            : null}
                          <span>
                            {' · '}
                            {pool.dailyQuota !== undefined
                              ? t('poolQuotaPerDay', { tokens: new Intl.NumberFormat().format(pool.dailyQuota) })
                              : t('poolQuotaUnlimited')}
                          </span>
                        </span>
                        <span className={css.modalFooterSpacer} />
                        <Button size="sm" variant="ghost" disabled={!state.writable || state.saving}
                          onClick={() => { setPoolTarget(pool.id) }}>
                          {t('poolEditTitle')}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={!state.writable || state.saving}
                          onClick={() => { props.removePool(pool.id) }}>
                          {t('poolDelete')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              <Button size="sm" variant="ghost" disabled={!state.writable || state.saving}
                onClick={() => {
                  const id = props.addPool()
                  if (id !== '') setPoolTarget(id)
                }}>
                <IconPlusOutlineRegular size={12} /> {t('poolsAdd')}
              </Button>
            </div>

            {state.conflicted
              ? <p className={css.conflict} role="status">{t('gatewayConflict')}</p>
              : null}
            {state.failed
              ? <p className={css.conflict} role="status">{t('saveFailed')}</p>
              : null}
            <div className={css.saveBar}>
              <span className={css.saveState}>
                {state.dirty ? t('unsavedHint') : ''}
              </span>
              <Button
                variant="primary"
                disabled={!state.dirty || state.invalid || state.saving}
                onClick={props.save}
              >
                {state.saving ? t('saving') : t('save')}
              </Button>
            </div>
          </div>
        )
        : <p className={css.unavailable}>{t('gatewayUnavailable')}</p>}
      {target?.kind === 'edit'
        ? (
          <EditRouteModal
            index={target.index}
            state={state}
            t={t}
            actions={actions}
            onClose={closeEditor}
          />
        )
        : null}
      {target?.kind === 'create'
        ? <CreateRouteModal zone={target.zone} state={state} t={t} onClose={closeEditor} onAdd={actions.onAdd} />
        : null}
      {poolTarget !== null
        ? (
          <EditPoolModal
            poolId={poolTarget}
            state={state}
            t={t}
            actions={poolActions}
            onClose={closePoolEditor}
          />
        )
        : null}
    </section>
  )
}

/** Actions the route editor dispatches to the staged controller. */
interface RouteEditorActions {
  onProvider: (index: number, provider: string) => void
  onModel: (index: number, model: string) => void
  onZone: (index: number, zone: GatewayZone) => void
  onProfileField: (
    provider: string,
    model: string,
    patch: Partial<Omit<GatewayModelProfile, 'provider' | 'model'>>,
  ) => void
  onRemove: (index: number) => void
  onAdd: (seed: { zone: GatewayZone; provider?: string; model?: string }) => void
}

/** Props for the edit-route modal. */
interface EditRouteModalProps {
  index: number
  state: ModelGatewayCardState
  t: ModelGatewayTranslate
  actions: RouteEditorActions
  onClose: () => void
}

function EditRouteModal(props: EditRouteModalProps) {
  const { index, state, t, actions, onClose } = props
  const id = useId()
  const route = state.routing[index]
  if (route === undefined) return null
  const disabled = !state.writable || state.saving
  const profile = state.profiles.find(candidate =>
    candidate.provider === route.provider && candidate.model === route.model)
  const modelOptions = state.catalogModels.get(route.provider)
    ?? [...new Set([...state.catalogModels.values()].flat())]
  return (
    <Modal
      open
      onClose={onClose}
      title={t('routeEditTitle')}
      closeLabel={t('close')}
      description={t('routeEditorHint')}
      footer={(
        <div className={css.modalFooter}>
          <button
            type="button"
            className={css.deleteButton}
            disabled={disabled}
            onClick={() => { actions.onRemove(index); onClose() }}
          >
            {t('routeDelete')}
          </button>
          <span className={css.modalFooterSpacer} />
          <Button variant="primary" onClick={onClose}>{t('done')}</Button>
        </div>
      )}
    >
      <div className={css.editorFields}>
        <SelectField
          id={`${id}-zone`}
          label={t('routingZone')}
          value={route.zone}
          disabled={disabled}
          options={ZONE_OPTIONS}
          t={t}
          onChange={(value) => { actions.onZone(index, value as GatewayZone) }}
        />
        <CatalogSelectField
          id={`${id}-provider`}
          label={t('routingProvider')}
          value={route.provider}
          disabled={disabled}
          options={state.catalogProviders}
          status={state.catalogStatus}
          t={t}
          onChange={(value) => { actions.onProvider(index, value) }}
        />
        <CatalogSelectField
          id={`${id}-model`}
          label={t('routingModel')}
          value={route.model}
          disabled={disabled}
          options={modelOptions}
          status={state.catalogStatus}
          t={t}
          onChange={(value) => { actions.onModel(index, value) }}
        />
        <ProfileFields
          idPrefix={id}
          profile={profile}
          disabled={disabled}
          t={t}
          onChange={(patch) => { actions.onProfileField(route.provider, route.model, patch) }}
        />
      </div>
    </Modal>
  )
}

/** Props for the six-dimension profile editor. */
interface ProfileFieldsProps {
  idPrefix: string
  profile: GatewayModelProfile | undefined
  disabled: boolean
  t: ModelGatewayTranslate
  onChange: (patch: Partial<Omit<GatewayModelProfile, 'provider' | 'model'>>) => void
}

/**
 * Render the six-dimension editor for one route's profile.
 * @param props - Profile value, locale, and the patch callback.
 * @returns the profile fields.
 */
function ProfileFields(props: ProfileFieldsProps) {
  const { idPrefix, profile, disabled, t, onChange } = props
  const level = profile?.level ?? 3
  const cost = profile?.cost ?? ''
  const speed = profile?.speed ?? ''
  const contextWindow = profile?.contextWindow
  const modalities = profile?.inputModalities ?? []
  const natures = profile?.natures ?? []
  return (
    <fieldset className={css.profileFields}>
      <legend>{t('profileTitle')}</legend>
      <p className={css.fieldHint}>{t('profileHint')}</p>
      <SelectField
        id={`${idPrefix}-level`}
        label={t('level')}
        value={String(level)}
        disabled={disabled}
        options={LEVEL_OPTIONS}
        t={t}
        onChange={(value) => { onChange({ level: Number(value) as GatewayLevel }) }}
      />
      <div className={css.fieldRow}>
        <SelectField
          id={`${idPrefix}-cost`}
          label={t('cost')}
          value={cost}
          disabled={disabled}
          options={[{ value: '', key: 'costUndeclared' }, ...COST_OPTIONS]}
          t={t}
          onChange={(value) => { onChange({ cost: value === '' ? undefined : value as GatewayModelProfile['cost'] }) }}
        />
        <SelectField
          id={`${idPrefix}-speed`}
          label={t('speed')}
          value={speed}
          disabled={disabled}
          options={[{ value: '', key: 'speedUndeclared' }, ...SPEED_OPTIONS]}
          t={t}
          onChange={(value) => { onChange({ speed: value === '' ? undefined : value as GatewayModelProfile['speed'] }) }}
        />
      </div>
      <label className={css.fieldLabel} htmlFor={`${idPrefix}-context`}>
        <span className={css.fieldLabelText}>{t('contextWindow')}</span>
        <input
          id={`${idPrefix}-context`}
          className={css.input}
          type="number"
          min={1}
          step={1}
          placeholder={t('contextWindowUndeclared')}
          value={contextWindow ?? ''}
          disabled={disabled}
          onChange={(event) => {
            const raw = event.target.value
            onChange({ contextWindow: raw === '' ? undefined : Number(raw) })
          }}
        />
      </label>
      <CheckboxGroup
        idPrefix={`${idPrefix}-modality`}
        legend={t('modalities')}
        options={[
          { value: 'text', key: 'modalityText' },
          { value: 'image', key: 'modalityImage' },
        ]}
        values={modalities}
        disabled={disabled}
        t={t}
        onChange={(values) => { onChange({ inputModalities: values as GatewayModality[] }) }}
      />
      <CheckboxGroup
        idPrefix={`${idPrefix}-nature`}
        legend={t('natures')}
        options={NATURE_OPTIONS}
        values={natures}
        disabled={disabled}
        t={t}
        onChange={(values) => { onChange({ natures: values as GatewayNature[] }) }}
      />
    </fieldset>
  )
}

/** Props for a checkbox group. */
interface CheckboxGroupProps {
  idPrefix: string
  legend: string
  options: readonly { value: string; key: ModelGatewayLocaleKey }[]
  values: readonly string[]
  disabled: boolean
  t: ModelGatewayTranslate
  onChange: (values: string[]) => void
}

function CheckboxGroup(props: CheckboxGroupProps) {
  const { idPrefix, legend, options, values, disabled, t, onChange } = props
  return (
    <fieldset className={css.checkboxGroup}>
      <legend>{legend}</legend>
      {options.map(option => (
        <label className={css.checkboxLabel} key={option.value}>
          <input
            id={`${idPrefix}-${option.value}`}
            type="checkbox"
            checked={values.includes(option.value)}
            disabled={disabled}
            onChange={(event) => {
              onChange(event.target.checked
                ? [...values, option.value]
                : values.filter(value => value !== option.value))
            }}
          />
          <span>{t(option.key)}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** Props for a create-route modal. */
interface CreateRouteModalProps {
  zone: GatewayZone
  state: ModelGatewayCardState
  t: ModelGatewayTranslate
  onClose: () => void
  onAdd: (seed: { zone: GatewayZone; provider?: string; model?: string }) => void
}

function CreateRouteModal(props: CreateRouteModalProps) {
  const { zone: initialZone, state, t, onClose, onAdd } = props
  const firstProvider = state.catalogProviders[0] ?? ''
  const firstModels = firstProvider === '' ? [] : state.catalogModels.get(firstProvider) ?? []
  const firstModel = firstModels[0] ?? ''
  const [zone, setZone] = useState<GatewayZone>(initialZone)
  const [provider, setProvider] = useState<string>(firstProvider)
  const [model, setModel] = useState<string>(firstModel)
  const id = useId()
  const modelOptions = state.catalogModels.get(provider)
    ?? [...new Set([...state.catalogModels.values()].flat())]
  return (
    <Modal
      open
      onClose={onClose}
      title={t('routeAddTitle')}
      closeLabel={t('close')}
      description={t('routeEditorHint')}
      footer={(
        <div className={css.modalFooter}>
          <Button variant="ghost" onClick={onClose}>{t('close')}</Button>
          <Button variant="primary" onClick={() => { onAdd({ zone, provider, model }); onClose() }}>
            {t('routeCreate')}
          </Button>
        </div>
      )}
    >
      <div className={css.editorFields}>
        <SelectField
          id={`${id}-zone`}
          label={t('routingZone')}
          value={zone}
          disabled={false}
          options={ZONE_OPTIONS}
          t={t}
          onChange={(value) => { setZone(value as GatewayZone) }}
        />
        <CatalogSelectField
          id={`${id}-provider`}
          label={t('routingProvider')}
          value={provider}
          disabled={false}
          options={state.catalogProviders}
          status={state.catalogStatus}
          t={t}
          onChange={(value) => {
            setProvider(value)
            setModel(state.catalogModels.get(value)?.[0] ?? '')
          }}
        />
        <CatalogSelectField
          id={`${id}-model`}
          label={t('routingModel')}
          value={model}
          disabled={false}
          options={modelOptions}
          status={state.catalogStatus}
          t={t}
          onChange={setModel}
        />
      </div>
    </Modal>
  )
}

/** Props for a catalog-backed provider/model `<select>` with a missing-value marker and status hint. */
interface CatalogSelectFieldProps {
  id: string
  label: string
  value: string
  disabled: boolean
  options: readonly string[]
  status: ModelGatewayCardState['catalogStatus']
  t: ModelGatewayTranslate
  onChange: (value: string) => void
}

function CatalogSelectField(props: CatalogSelectFieldProps) {
  const { id, label, value, disabled, options, status, t, onChange } = props
  const known = status === 'ready' ? options.filter(option => option.length > 0) : []
  const missing = status === 'ready' && value !== '' && !known.includes(value)
  const bareValue = value !== '' && !known.includes(value) && !missing
  return (
    <label className={css.fieldLabel} htmlFor={id}>
      <span className={css.fieldLabelText}>{label}</span>
      <select
        id={id}
        className={css.select}
        value={value}
        disabled={disabled}
        onChange={(event) => { onChange(event.target.value) }}
      >
        {known.map(option => (
          <option key={option} value={option}>{option}</option>
        ))}
        {missing
          ? <option value={value}>{value} · {t('catalogNotListed')}</option>
          : null}
        {bareValue
          ? <option value={value}>{value}</option>
          : null}
      </select>
      {status === 'loading'
        ? <span className={css.catalogHint}>{t('catalogLoading')}</span>
        : null}
      {status === 'error'
        ? <span className={css.catalogHint}>{t('catalogError')}</span>
        : null}
      {status === 'ready' && known.length === 0
        ? <span className={css.catalogHint}>{t('catalogEmpty')}</span>
        : null}
    </label>
  )
}

/** Props for a localized `<select>` field. */
interface SelectFieldProps {
  id: string
  label: string
  value: string
  disabled: boolean
  options: readonly { value: string; key: ModelGatewayLocaleKey }[]
  t: ModelGatewayTranslate
  onChange: (value: string) => void
}

function SelectField(props: SelectFieldProps) {
  const { id, label, value, disabled, options, t, onChange } = props
  return (
    <label className={css.fieldLabel} htmlFor={id}>
      <span className={css.fieldLabelText}>{label}</span>
      <select
        id={id}
        className={css.select}
        value={value}
        disabled={disabled}
        onChange={(event) => { onChange(event.target.value) }}
      >
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>{t(opt.key)}</option>
        ))}
      </select>
    </label>
  )
}

/** Actions the pool editor dispatches to the staged controller. */
interface PoolEditorActions {
  onSetPoolField: (id: string, patch: Partial<Omit<GatewayPool, 'id'>>) => void
  onRemovePool: (id: string) => void
}

/** Props for the pool editor modal. */
interface EditPoolModalProps {
  poolId: string
  state: ModelGatewayCardState
  t: ModelGatewayTranslate
  actions: PoolEditorActions
  onClose: () => void
}

/**
 * Render the pool editor: name, sticky binding, daily token quota, and the
 * model and prefix membership lists.
 * @param props - Pool id, card snapshot, locale, actions, and the close callback.
 * @returns the pool editor modal, or null when the pool no longer exists.
 */
function EditPoolModal(props: EditPoolModalProps) {
  const { poolId, state, t, actions, onClose } = props
  const id = useId()
  const [pickedModel, setPickedModel] = useState('')
  const [freeModel, setFreeModel] = useState('')
  const [freePrefix, setFreePrefix] = useState('')
  const pool = state.pools.find(candidate => candidate.id === poolId)
  if (pool === undefined) return null
  const disabled = !state.writable || state.saving
  const catalogModels = [...new Set([...state.catalogModels.values()].flat())]
  const addModel = (model: string): void => {
    if (model === '' || pool.models.includes(model)) return
    actions.onSetPoolField(pool.id, { models: [...pool.models, model] })
  }
  const addPrefix = (prefix: string): void => {
    if (prefix === '' || pool.prefixes.includes(prefix)) return
    actions.onSetPoolField(pool.id, { prefixes: [...pool.prefixes, prefix] })
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t('poolEditTitle')}
      closeLabel={t('close')}
      description={t('poolEditorHint')}
      footer={(
        <div className={css.modalFooter}>
          <button
            type="button"
            className={css.deleteButton}
            disabled={disabled}
            onClick={() => { actions.onRemovePool(pool.id); onClose() }}
          >
            {t('poolDelete')}
          </button>
          <span className={css.modalFooterSpacer} />
          <Button variant="primary" onClick={onClose}>{t('done')}</Button>
        </div>
      )}
    >
      <div className={css.editorFields}>
        <label className={css.fieldLabel} htmlFor={`${id}-name`}>
          <span className={css.fieldLabelText}>{t('poolName')}</span>
          <input
            id={`${id}-name`}
            className={css.input}
            type="text"
            placeholder={t('poolNamePlaceholder')}
            value={pool.name}
            disabled={disabled}
            onChange={(event) => { actions.onSetPoolField(pool.id, { name: event.target.value }) }}
          />
        </label>
        <div className={css.toggleRow}>
          <span className={css.toggleLabel}>{t('poolSticky')}</span>
          <Switch
            checked={pool.sticky}
            label={t('poolSticky')}
            disabled={disabled}
            onChange={(value) => { actions.onSetPoolField(pool.id, { sticky: value }) }}
          />
        </div>
        <p className={css.fieldHint}>{t('poolStickyHint')}</p>
        <label className={css.fieldLabel} htmlFor={`${id}-quota`}>
          <span className={css.fieldLabelText}>{t('poolQuota')}</span>
          <input
            id={`${id}-quota`}
            className={css.input}
            type="number"
            min={1}
            step={1}
            placeholder={t('poolQuotaPlaceholder')}
            value={pool.dailyQuota ?? ''}
            disabled={disabled}
            onChange={(event) => {
              const raw = event.target.value
              actions.onSetPoolField(pool.id, { dailyQuota: raw === '' ? undefined : Number(raw) })
            }}
          />
          <span className={css.fieldHint}>{t('poolQuotaHint')}</span>
        </label>
        <fieldset className={css.poolMemberGroup}>
          <legend>{t('poolModels')}</legend>
          <p className={css.fieldHint}>{t('poolModelsHint')}</p>
          <div className={css.poolMemberAdd}>
            <select
              className={css.select}
              aria-label={t('poolModels')}
              value={pickedModel}
              disabled={disabled}
              onChange={(event) => { setPickedModel(event.target.value) }}
            >
              <option value="">{t('poolPickModel')}</option>
              {catalogModels.map(model => <option key={model} value={model}>{model}</option>)}
            </select>
            <Button size="sm" variant="ghost" disabled={disabled || pickedModel === ''}
              onClick={() => { addModel(pickedModel); setPickedModel('') }}>
              {t('poolAddMember')}
            </Button>
          </div>
          <div className={css.poolMemberAdd}>
            <input
              className={css.input}
              type="text"
              placeholder={t('poolModelPlaceholder')}
              aria-label={t('poolModels')}
              value={freeModel}
              disabled={disabled}
              onChange={(event) => { setFreeModel(event.target.value) }}
            />
            <Button size="sm" variant="ghost" disabled={disabled || freeModel === ''}
              onClick={() => { addModel(freeModel); setFreeModel('') }}>
              {t('poolAddMember')}
            </Button>
          </div>
          <ul className={css.memberChips}>
            {pool.models.map(model => (
              <li className={css.memberChip} key={model}>
                <span>{model}</span>
                <button
                  type="button"
                  className={css.memberRemove}
                  disabled={disabled}
                  aria-label={t('poolRemoveMember')}
                  onClick={() => { actions.onSetPoolField(pool.id, { models: pool.models.filter(item => item !== model) }) }}
                >
                  <IconCloseOutlineRegular size={12} />
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
        <fieldset className={css.poolMemberGroup}>
          <legend>{t('poolPrefixes')}</legend>
          <p className={css.fieldHint}>{t('poolPrefixesHint')}</p>
          <div className={css.poolMemberAdd}>
            <input
              className={css.input}
              type="text"
              placeholder={t('poolPrefixPlaceholder')}
              aria-label={t('poolPrefixes')}
              value={freePrefix}
              disabled={disabled}
              onChange={(event) => { setFreePrefix(event.target.value) }}
            />
            <Button size="sm" variant="ghost" disabled={disabled || freePrefix === ''}
              onClick={() => { addPrefix(freePrefix); setFreePrefix('') }}>
              {t('poolAddMember')}
            </Button>
          </div>
          <ul className={css.memberChips}>
            {pool.prefixes.map(prefix => (
              <li className={css.memberChip} key={prefix}>
                <span>{prefix}</span>
                <button
                  type="button"
                  className={css.memberRemove}
                  disabled={disabled}
                  aria-label={t('poolRemoveMember')}
                  onClick={() => { actions.onSetPoolField(pool.id, { prefixes: pool.prefixes.filter(item => item !== prefix) }) }}
                >
                  <IconCloseOutlineRegular size={12} />
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
    </Modal>
  )
}
