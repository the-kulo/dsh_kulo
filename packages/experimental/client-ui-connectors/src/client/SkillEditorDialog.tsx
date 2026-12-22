/**
 * Create and edit dialog for one skill document: routing fields, invocation, and body.
 * @module @deepseek-ai/dsh-client-ui-connectors/client/SkillEditorDialog
 */

import { useCallback, useState, type ChangeEvent } from 'react'
import type { SkillCreateInput, SkillDocument, SkillDocumentChange } from '@deepseek-ai/dsh-skill-market/types'
import { Button, Input, Modal, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './SkillEditorDialog.module.css'

/** Dictionary namespace whose copy this dialog renders. */
type NS = 'connectors.skills'

/** The editable fields of one skill document. */
export interface SkillEditorValues {
  readonly name: string
  readonly description: string
  readonly whenToUse: string
  readonly content: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
}

/** The blank form for a new skill. */
export function blankSkillValues(): SkillEditorValues {
  return { name: '', description: '', whenToUse: '', content: '', modelInvocable: true, userInvocable: true }
}

/** Read the editable fields of one loaded skill document. */
export function skillValuesOf(skill: SkillDocument): SkillEditorValues {
  return {
    name: skill.name,
    description: skill.description,
    whenToUse: skill.whenToUse ?? '',
    content: skill.content,
    modelInvocable: skill.invocation.modelInvocable,
    userInvocable: skill.invocation.userInvocable,
  }
}

/** Build the create input from one form. */
export function skillCreateInput(values: SkillEditorValues): SkillCreateInput {
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    ...values.whenToUse.trim() === '' ? {} : { whenToUse: values.whenToUse.trim() },
    invocation: { modelInvocable: values.modelInvocable, userInvocable: values.userInvocable },
    content: values.content,
  }
}

/** Build the update change from one form; an empty `whenToUse` clears the field. */
export function skillDocumentChange(values: SkillEditorValues): SkillDocumentChange {
  return {
    description: values.description.trim(),
    ...values.whenToUse.trim() === '' ? { whenToUse: '' } : { whenToUse: values.whenToUse.trim() },
    invocation: { modelInvocable: values.modelInvocable, userInvocable: values.userInvocable },
    content: values.content,
  }
}

/** The kebab-case skill-name grammar the host validates. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Props of the skill create/edit dialog. */
export interface SkillEditorDialogProps {
  /** Whether the dialog rewrites an existing skill instead of creating one. */
  readonly editing: boolean
  /** The form's initial values; the parent keys the dialog so they reset per skill. */
  readonly values: SkillEditorValues
  /** Whether a save is in flight. */
  readonly busy: boolean
  /** The last save failure, or null. */
  readonly failure: string | null
  /** Translate seat of the skills section namespace. */
  readonly t: TranslateNS<NS>
  /** Close the dialog without saving. */
  readonly onClose: () => void
  /** Submit the edited values. */
  readonly onSubmit: (values: SkillEditorValues) => void
}

/** Render the skill create/edit dialog. */
export function SkillEditorDialog({
  editing, values, busy, failure, t, onClose, onSubmit,
}: SkillEditorDialogProps): React.ReactElement {
  const [name, setName] = useState(values.name)
  const [description, setDescription] = useState(values.description)
  const [whenToUse, setWhenToUse] = useState(values.whenToUse)
  const [content, setContent] = useState(values.content)
  const [modelInvocable, setModelInvocable] = useState(values.modelInvocable)
  const [userInvocable, setUserInvocable] = useState(values.userInvocable)
  const nameValid = SKILL_NAME.test(name)
  const canSave = (editing || nameValid) && description.trim().length > 0 && !busy
  const submit = useCallback(() => {
    onSubmit({
      name: name.trim(),
      description,
      whenToUse,
      content,
      modelInvocable,
      userInvocable,
    })
  }, [onSubmit, name, description, whenToUse, content, modelInvocable, userInvocable])
  const changeName = useCallback((event: ChangeEvent<HTMLInputElement>) => { setName(event.target.value) }, [])
  const changeDescription = useCallback((event: ChangeEvent<HTMLInputElement>) => { setDescription(event.target.value) }, [])
  const changeWhenToUse = useCallback((event: ChangeEvent<HTMLInputElement>) => { setWhenToUse(event.target.value) }, [])
  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('editTitle') : t('createTitle')}
      closeLabel={t('close')}
      description={editing ? t('editDescription') : t('createDescription')}
      className={css.dialog as string}
      contentClassName={css.content as string}
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!canSave} onClick={submit}>{t('save')}</Button>
        </>
      )}
    >
      <label className={css.field}>
        <span className={css.label}>{t('nameLabel')}</span>
        <Input
          className={css.input as string}
          value={name}
          disabled={editing || busy}
          aria-label={t('nameLabel')}
          placeholder={t('namePlaceholder')}
          onChange={changeName}
        />
        {editing ? null : <span className={css.hint}>{t('nameHint')}</span>}
      </label>
      <label className={css.field}>
        <span className={css.label}>{t('descriptionLabel')}</span>
        <Input
          className={css.input as string}
          value={description}
          disabled={busy}
          aria-label={t('descriptionLabel')}
          placeholder={t('descriptionPlaceholder')}
          onChange={changeDescription}
        />
      </label>
      <label className={css.field}>
        <span className={css.label}>{t('whenToUseLabel')}</span>
        <Input
          className={css.input as string}
          value={whenToUse}
          disabled={busy}
          aria-label={t('whenToUseLabel')}
          placeholder={t('whenToUsePlaceholder')}
          onChange={changeWhenToUse}
        />
      </label>
      <div className={css.switches}>
        <label className={css.switchLabel}>
          <Switch checked={modelInvocable} label={t('modelInvocable')} disabled={busy} onChange={setModelInvocable} />
          <span>{t('modelInvocable')}</span>
        </label>
        <label className={css.switchLabel}>
          <Switch checked={userInvocable} label={t('userInvocable')} disabled={busy} onChange={setUserInvocable} />
          <span>{t('userInvocable')}</span>
        </label>
      </div>
      <label className={css.field}>
        <span className={css.label}>{t('contentLabel')}</span>
        <textarea
          className={css.textarea}
          value={content}
          disabled={busy}
          aria-label={t('contentLabel')}
          placeholder={t('contentPlaceholder')}
          onChange={(event) => { setContent(event.target.value) }}
        />
      </label>
      {failure === null ? null : <p className={css.error} role="alert">{failure}</p>}
    </Modal>
  )
}
