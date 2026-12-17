// Content model for the approved lesson library.
// Every asset in every modality is compiled from these records — nothing is
// delivered to a player unless it can be traced back to a reviewed source record.

export type Diagram =
  | { kind: 'compare'; left: { title: string; items: string[] }; right: { title: string; items: string[] } }
  | { kind: 'flow'; steps: { label: string; detail: string }[] }
  | { kind: 'stack'; layers: { label: string; detail: string }[] }
  | { kind: 'callout'; glyph: string; points: { label: string; detail: string }[] }

/** A teachable unit that produces one segment in every modality. */
export interface SegmentSeed {
  title: string
  /** One-line takeaway — becomes on-screen text, card caption, and recall prompt. */
  key: string
  /** Narration script. Spoken in audio, captioned in video, condensed in picture. */
  script: string
  diagram: Diagram
}

export interface ConceptSeed extends SegmentSeed {
  id: string
}

export interface QuestionSeed {
  id: string
  type: 'multiple_choice' | 'short_answer'
  stem: string
  options?: string[]
  /** Option index for multiple_choice, canonical string for short_answer. */
  answer: number | string
  /** Accepted alternatives for short_answer (normalised substring match). */
  accept?: string[]
  explanation: string
  hint?: string
}

export interface SourceRef {
  label: string
  note: string
}

export interface SubTopicSeed {
  id: string
  title: string
  /** One observable outcome. */
  outcome: string
  description: string
  difficulty: 'beginner' | 'developing' | 'proficient' | 'advanced'
  prereqs: string[]
  hook: SegmentSeed
  concepts: ConceptSeed[]
  example: SegmentSeed
  questions: QuestionSeed[]
  sources: SourceRef[]
}

export interface TopicSeed {
  id: string
  title: string
  tagline: string
  description: string
  category: string
  level: 'beginner' | 'intermediate' | 'advanced' | 'mixed'
  risk: 'low' | 'moderate' | 'high' | 'restricted'
  tags: string[]
  outcomes: string[]
  /** Typographic mark shown on the topic card. */
  mark: string
  /** Accent hue (HSL hue 0-360) used to tint the topic surface. */
  hue: number
  featured: number | null
  disclaimer?: string
  subtopics: SubTopicSeed[]
}
