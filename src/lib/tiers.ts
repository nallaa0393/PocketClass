// Duration tier blueprints — PRD §3.1.
// Exact wall-clock allocations; active recall is reserved, never compressed below its floor.

export type TierId = 'nano' | 'quick' | 'standard' | 'deep' | 'mastery'
export type Modality = 'audio' | 'video' | 'picture'

export interface TierBlueprint {
  id: TierId
  label: string
  seconds: number
  hook: number
  core: number
  example: number
  recall: number
  /** Number of recall questions for this tier (PRD §3.1 segment content rules). */
  questions: number
  /** Short description shown in the duration selector. */
  blurb: string
}

export const TIERS: Record<TierId, TierBlueprint> = {
  nano: {
    id: 'nano',
    label: 'Nano',
    seconds: 120,
    hook: 10,
    core: 65,
    example: 25,
    recall: 20,
    questions: 1,
    blurb: 'One idea, one question. 2 minutes.',
  },
  quick: {
    id: 'quick',
    label: 'Quick',
    seconds: 300,
    hook: 20,
    core: 165,
    example: 65,
    recall: 50,
    questions: 2,
    blurb: 'One concept cluster, checked. 5 minutes.',
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    seconds: 600,
    hook: 30,
    core: 330,
    example: 150,
    recall: 90,
    questions: 2,
    blurb: 'A full sub-topic with worked and transfer examples. 10 minutes.',
  },
  deep: {
    id: 'deep',
    label: 'Deep',
    seconds: 900,
    hook: 45,
    core: 495,
    example: 225,
    recall: 135,
    questions: 3,
    blurb: 'Deeper explanations and a longer recall. 15 minutes.',
  },
  mastery: {
    id: 'mastery',
    label: 'Mastery',
    seconds: 1200,
    hook: 60,
    core: 660,
    example: 300,
    recall: 180,
    questions: 3,
    blurb: 'Twenty-minute block with recovery break. Full recall.',
  },
}

export const TIER_ORDER: TierId[] = ['nano', 'quick', 'standard', 'deep', 'mastery']

export const isTier = (v: unknown): v is TierId => typeof v === 'string' && v in TIERS

export const MODALITIES: Modality[] = ['audio', 'video', 'picture']

export const isModality = (v: unknown): v is Modality => typeof v === 'string' && (MODALITIES as string[]).includes(v)

/** Recall floor: 15% of instructional time (hook+core+example) for standard and above. */
export function recallFloor(tier: TierBlueprint): number {
  return Math.ceil((tier.hook + tier.core + tier.example) * 0.15)
}

/** Ratio of the tier blueprint to a requested budget, used for re-slicing. */
export interface BudgetSlice {
  hook: number
  core: number
  example: number
  recall: number
  total: number
  action: 'full' | 'compress' | 'split' | 'defer'
  rationale: string
}

/** Deterministic time-budget optimizer used by the agent layer and the "fit this in N minutes" control. */
export function sliceBudget(tier: TierBlueprint, availableSeconds: number): BudgetSlice {
  const total = Math.max(60, Math.round(availableSeconds))
  if (total >= tier.seconds) {
    return { hook: tier.hook, core: tier.core, example: tier.example, recall: tier.recall, total: tier.seconds, action: 'full', rationale: `Full ${tier.label} blueprint (${tier.seconds}s).` }
  }
  const minRecall = Math.max(15, Math.round(total * 0.15))
  const minHook = Math.min(10, Math.round(total * 0.08))
  const remaining = total - minRecall - minHook
  if (remaining < 20) {
    return { hook: minHook, core: 0, example: 0, recall: minRecall, total, action: 'defer', rationale: 'There is not enough time to teach and assess this objective. Checkpoint saved; resume next session.' }
  }
  // Compress: drop the worked example first, then shorten delivery.
  const example = total >= 180 ? Math.round(remaining * 0.15) : 0
  const core = remaining - example
  return {
    hook: minHook,
    core,
    example,
    recall: minRecall,
    total,
    action: total >= 180 ? 'compress' : 'split',
    rationale:
      total >= 180
        ? 'Optional depth removed, narration condensed; all essential concepts and the recall floor are preserved.'
        : 'Only the highest-priority unfinished concept fits; the remainder is saved as a continuation node.',
  }
}
