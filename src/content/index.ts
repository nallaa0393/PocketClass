import type { SubTopicSeed, TopicSeed } from './types'
import { spacedRepetition } from './topics/spaced-repetition'
import { compoundInterest } from './topics/compound-interest'
import { cognitiveLoad } from './topics/cognitive-load'
import { sleepLearning } from './topics/sleep-learning'

export const TOPICS: TopicSeed[] = [spacedRepetition, compoundInterest, cognitiveLoad, sleepLearning]

export const TOPIC_MAP: Record<string, TopicSeed> = Object.fromEntries(TOPICS.map((t) => [t.id, t]))

/**
 * Topics published by authors through the authoring console. They live in the
 * database (topics + sub_topics) and are registered here at boot so every
 * existing learner lookup — sessions, recall, recommendations — resolves them
 * with no change to learner code paths.
 */
const DYNAMIC_TOPICS: TopicSeed[] = []

export function registerTopic(topic: TopicSeed): void {
  const i = DYNAMIC_TOPICS.findIndex((t) => t.id === topic.id)
  if (i >= 0) DYNAMIC_TOPICS[i] = topic
  else DYNAMIC_TOPICS.push(topic)
}

export function unregisterTopic(topicId: string): void {
  const i = DYNAMIC_TOPICS.findIndex((t) => t.id === topicId)
  if (i >= 0) DYNAMIC_TOPICS.splice(i, 1)
}

/** Every topic visible to learners: curated library first, then author-published. */
export function allTopics(): TopicSeed[] {
  return [...TOPICS, ...DYNAMIC_TOPICS]
}

export function findTopic(topicId: string): TopicSeed | null {
  return TOPIC_MAP[topicId] ?? DYNAMIC_TOPICS.find((t) => t.id === topicId) ?? null
}

export function findSubTopic(subId: string): { topic: TopicSeed; sub: SubTopicSeed; index: number } | null {
  for (const topic of allTopics()) {
    const index = topic.subtopics.findIndex((s) => s.id === subId)
    if (index >= 0) return { topic, sub: topic.subtopics[index], index }
  }
  return null
}

export const CATEGORIES = ['Learning science', 'Money & maths', 'Health & body', 'Science', 'Work & craft']

export type { TopicSeed, SubTopicSeed }
