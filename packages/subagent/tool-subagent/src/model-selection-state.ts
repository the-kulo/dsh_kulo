/** Session event types for child LLM route selection. */

import type { AllowedModelRoute, ModelWorkNature, TaskCategory, TaskClassificationSource } from './model-selection.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Child provider/model routes recorded by earlier releases. Current
     * releases neither append nor read it: delegation reads the Host setting
     * at each call. Log-only: it carries no `surfaceOp` and never enters model history.
     */
    'subagent/model-selection-policy': {
      /** Exact routes the Session could select explicitly for a child. */
      allowedModels: AllowedModelRoute[]
    }
    /**
     * Records an automatic model selection before child creation. Log-only:
     * it carries no `surfaceOp` and never enters model history.
     * @param data - Work nature, classifiers, and selected exact route.
     */
    'subagent/model-auto-selection': {
      /** Coarser legacy category; derived from `nature` on router classifications. */
      taskCategory: TaskCategory
      /** Work nature that determined the route. */
      nature: ModelWorkNature
      /** Which classifier produced the nature. */
      classifier: TaskClassificationSource
      /** Selected provider id. */
      selectedProvider: string
      /** Selected model id within the provider. */
      selectedModel: string
    }
  }
}
