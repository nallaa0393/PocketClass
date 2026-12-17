import type { SubTopicSeed, TopicSeed } from './types'
import { spacedRepetition } from './topics/spaced-repetition'
import { compoundInterest } from './topics/compound-interest'
import { cognitiveLoad } from './topics/cognitive-load'
import { sleepLearning } from './topics/sleep-learning'

export const TOPICS: TopicSeed[] = [spacedRepetition, compoundInterest, cognitiveLoad, sleepLearning]

export const TOPIC_MAP: Record<string, TopicSeed> = Object.fromEntries(TOPICS.map((t) => [t.id, t]))

export function findSubTopic(subId: string): { topic: TopicSeed; sub: SubTopicSeed; index: number } | null {
  for (const topic of TOPICS) {
    const index = topic.subtopics.findIndex((s) => s.id === subId)
    if (index >= 0) return { topic, sub: topic.subtopics[index], index }
  }
  return null
}

export const CATEGORIES = ['Learning science', 'Money & maths', 'Health & body', 'Science', 'Work & craft']

export type { TopicSeed, SubTopicSeed }
