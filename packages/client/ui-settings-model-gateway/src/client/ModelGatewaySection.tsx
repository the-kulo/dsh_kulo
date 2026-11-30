/** Model gateway settings section for the six-dimension routing topology. */

import { Fragment, useId, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { Button, IconPlusOutlineRegular, Modal, Switch, Tag, type TagTone } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  GatewayLevel, GatewayModality, GatewayModelProfile, GatewayNature, GatewayRouteEntry, GatewayZone,
  ModelGatewayCardFace, ModelGatewayCardState,
} from './model-gateway-card-controller.ts'
import {
  COST_OPTIONS, LEVEL_OPTIONS, NATURE_OPTIONS, SPEED_OPTIONS, ZONE_OPTIONS,
  compareProfiles,
} from './model-gateway-card-controller.ts'
import type { ModelGatewayLocaleKey } from './locales.ts'
import css from './ModelGatewaySection.module.css'

/** Registration-side face for the model gateway settings section. */
export type ModelGatewaySectionFace = Pick<ModelGatewayCardFace,
  'hooks' | 'toggleEnabled' | 'save' | 'discard'
  | 'setRouteProvider' | 'setRouteModel' | 'setRouteZone' | 'setProfileField'
  | 'addRoute' | 'removeRoute'
>

/** Framework-derived props for the model gateway settings section. */
export type ModelGatewaySectionProps = PropsRuntime<'settings.section'>
  & PropsLocale<'settings.model-gateway'>
  & InjectFace<ModelGatewaySectionFace>

type Translate = (key: ModelGatewayLocaleKey) => string

/** Level badge palette: ascending tone from weakest to strongest. */
const LEVEL_TONE: Record<GatewayLevel, TagTone> = {
  1: 'neutral',
  2: 'info',
  3: 'info',
  4: 'warning',
  5: 'warning',
}

const LEVEL_COLOR: Record<GatewayLevel, string> = {
  1: 'var(--dsw-alias-state-neutral-primary)',
  2: 'var(--dsw-alias-state-info-primary)',
  3: 'var(--dsw-alias-state-info-primary)',
  4: 'var(--dsw-alias-state-warning-primary)',
  5: 'var(--dsw-alias-state-warning-primary)',
}

/** Which route the editor is opening: an existing row or a new one per zone. */
type EditorTarget =
  | { kind: 'edit', index: number }
  | { kind: 'create', zone: GatewayZone }

/**
 * Render the model gateway settings form with the six-dimension routing topology.
 * @param props - Locale, the gateway form snapshot, and its actions.
 * @returns the model-gateway settings form.
 */
export function ModelGatewaySection(props: ModelGatewaySectionProps) {
  const { t } = props
  const state = props.useModelGatewayCard(snapshot => snapshot)
  const [target, setTarget] = useState<EditorTarget | null>(null)
  const closeEditor = () => { setTarget(null) }
  const actions = {
    onProvider: props.setRouteProvider,
    onModel: props.setRouteModel,
    onZone: props.setRouteZone,
    onProfileField: props.setProfileField,
    onRemove: props.removeRoute,
    onAdd: props.addRoute,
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
                onEdit={index => { setTarget({ kind: 'edit', index }) }}
                onAdd={zone => { setTarget({ kind: 'create', zone }) }}
              />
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
    </section>
  )
}

/** One route node in a zone chain, with its table index and dedupe key. */
interface ZoneRouteNode {
  route: GatewayRouteEntry
  profile: GatewayModelProfile | undefined
  index: number
  key: string
}

/**
 * Resolve one zone's route chain: routes scoped to that zone, deduplicated by
 * provider/model so the first table occurrence owns the row, then ordered by the
 * six-dimension profile (level first, then nature, speed, price).
 * @param state - staged card snapshot.
 * @param zone - zone whose chain is resolved.
 * @returns the zone's distinct routes in ranking order.
 */
function zoneChain(state: ModelGatewayCardState, zone: GatewayZone): ZoneRouteNode[] {
  const seen = new Set<string>()
  const ordered: ZoneRouteNode[] = []
  for (const [index, route] of state.routing.entries()) {
    if (route.zone !== zone) continue
    const key = `${route.provider} ${route.model}`
    if (seen.has(key)) continue
    seen.add(key)
    const profile = state.profiles.find(candidate =>
      candidate.provider === route.provider && candidate.model === route.model)
    ordered.push({ route, profile, index, key })
  }
  return ordered.sort((left, right) => {
    const leftProfile = left.profile
    const rightProfile = right.profile
    if (leftProfile === undefined || rightProfile === undefined) {
      // Undeclared profiles sink to the end, preserving table order among them.
      const leftRank = leftProfile === undefined ? 1 : 0
      const rightRank = rightProfile === undefined ? 1 : 0
      return leftRank - rightRank || left.index - right.index
    }
    return compareProfiles(leftProfile, rightProfile) || left.index - right.index
  })
}

/** Props for the routing topology. */
interface RoutingTopologyProps {
  state: ModelGatewayCardState
  t: Translate
  disabled: boolean
  onEdit: (index: number) => void
  onAdd: (zone: GatewayZone) => void
}

/**
 * Render one route topology per zone: each lane starts at the request and walks
 * that zone's own chain in ranking order, matching the runtime profile order,
 * and owns the route editor entry point.
 */
function RoutingTopology(props: RoutingTopologyProps) {
  const { state, t, disabled, onEdit, onAdd } = props
  return (
    <div className={css.topology}>
      <div className={css.lanes}>
        {ZONE_OPTIONS.map(zone => {
          const ordered = zoneChain(state, zone.value)
          return (
            <section className={css.lane} key={zone.value}>
              <header className={css.laneHeader}>
                <h4 className={css.laneTitle}>{t(zone.key)}</h4>
                <span className={css.laneCount}>{ordered.length}</span>
                <button
                  type="button"
                  className={css.laneAdd}
                  disabled={disabled}
                  onClick={() => { onAdd(zone.value) }}
                >
                  <IconPlusOutlineRegular size={14} /> {t('routingAdd')}
                </button>
              </header>
              <div className={css.laneChain}>
                <span className={css.source}>{t('topologySource')}</span>
                {ordered.length === 0
                  ? <span className={css.hint}>{t('routingBoardEmpty')}</span>
                  : ordered.map(({ route, profile, index, key }) => (
                    <Fragment key={key}>
                      <span className={css.edge} aria-hidden="true" />
                      <button
                        type="button"
                        className={css.node}
                        style={{ '--route-tier-color': LEVEL_COLOR[profile?.level ?? 3] } as React.CSSProperties}
                        disabled={disabled}
                        onClick={() => { onEdit(index) }}
                        title={t('routingBoardHint')}
                      >
                        <span className={css.routeTierDot} />
                        <span className={css.routeModelId}>{route.model}</span>
                        <span className={css.routeProvider}>{route.provider}</span>
                        {profile === undefined
                          ? <Tag tone="neutral">?</Tag>
                          : (
                            <Tag tone={LEVEL_TONE[profile.level]}>
                              {t(`level${profile.level}` as ModelGatewayLocaleKey)}
                            </Tag>
                          )}
                      </button>
                    </Fragment>
                  ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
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
  onAdd: (seed: { zone: GatewayZone, provider?: string, model?: string }) => void
}

/** Props for the edit-route modal. */
interface EditRouteModalProps {
  index: number
  state: ModelGatewayCardState
  t: Translate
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
          onChange={value => { actions.onZone(index, value as GatewayZone) }}
        />
        <CatalogSelectField
          id={`${id}-provider`}
          label={t('routingProvider')}
          value={route.provider}
          disabled={disabled}
          options={state.catalogProviders}
          status={state.catalogStatus}
          t={t}
          onChange={value => { actions.onProvider(index, value) }}
        />
        <CatalogSelectField
          id={`${id}-model`}
          label={t('routingModel')}
          value={route.model}
          disabled={disabled}
          options={modelOptions}
          status={state.catalogStatus}
          t={t}
          onChange={value => { actions.onModel(index, value) }}
        />
        <ProfileFields
          idPrefix={id}
          profile={profile}
          disabled={disabled}
          t={t}
          onChange={patch => { actions.onProfileField(route.provider, route.model, patch) }}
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
  t: Translate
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
        onChange={value => { onChange({ level: Number(value) as GatewayLevel }) }}
      />
      <div className={css.fieldRow}>
        <SelectField
          id={`${idPrefix}-cost`}
          label={t('cost')}
          value={cost}
          disabled={disabled}
          options={[{ value: '', key: 'costUndeclared' }, ...COST_OPTIONS]}
          t={t}
          onChange={value => { onChange({ cost: value === '' ? undefined : value as GatewayModelProfile['cost'] }) }}
        />
        <SelectField
          id={`${idPrefix}-speed`}
          label={t('speed')}
          value={speed}
          disabled={disabled}
          options={[{ value: '', key: 'speedUndeclared' }, ...SPEED_OPTIONS]}
          t={t}
          onChange={value => { onChange({ speed: value === '' ? undefined : value as GatewayModelProfile['speed'] }) }}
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
          onChange={event => {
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
        onChange={values => { onChange({ inputModalities: values as GatewayModality[] }) }}
      />
      <CheckboxGroup
        idPrefix={`${idPrefix}-nature`}
        legend={t('natures')}
        options={NATURE_OPTIONS}
        values={natures}
        disabled={disabled}
        t={t}
        onChange={values => { onChange({ natures: values as GatewayNature[] }) }}
      />
    </fieldset>
  )
}

/** Props for a checkbox group. */
interface CheckboxGroupProps {
  idPrefix: string
  legend: string
  options: readonly { value: string, key: ModelGatewayLocaleKey }[]
  values: readonly string[]
  disabled: boolean
  t: Translate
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
            onChange={event => {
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
  t: Translate
  onClose: () => void
  onAdd: (seed: { zone: GatewayZone, provider?: string, model?: string }) => void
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
          onChange={value => { setZone(value as GatewayZone) }}
        />
        <CatalogSelectField
          id={`${id}-provider`}
          label={t('routingProvider')}
          value={provider}
          disabled={false}
          options={state.catalogProviders}
          status={state.catalogStatus}
          t={t}
          onChange={value => {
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
  t: Translate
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
        onChange={event => { onChange(event.target.value) }}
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
  options: readonly { value: string, key: ModelGatewayLocaleKey }[]
  t: Translate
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
        onChange={event => { onChange(event.target.value) }}
      >
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>{t(opt.key)}</option>
        ))}
      </select>
    </label>
  )
}
