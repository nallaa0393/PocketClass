import type { TopicSeed } from '../types'

export const sleepLearning: TopicSeed = {
  id: 'sleep-learning',
  title: 'Sleep & Memory',
  tagline: 'What consolidation does overnight',
  description:
    'How sleep stabilises what you learned, which sleep stages do the work, and what that means for study timing. General education, not medical advice.',
  category: 'Health & body',
  level: 'beginner',
  risk: 'moderate',
  tags: ['sleep', 'memory', 'health', 'routine'],
  outcomes: [
    'Explain what memory consolidation does during sleep',
    'Describe the roles of deep and REM sleep in learning',
    'Choose study and sleep timing that supports retention',
  ],
  mark: '☾',
  hue: 224,
  featured: null,
  disclaimer: 'General education about sleep and learning. Not medical advice.',
  subtopics: [
    {
      id: 'sleep-consolidation',
      title: 'Consolidation Overnight',
      outcome: 'Explain why a night of sleep strengthens the memories formed that day.',
      description: 'Learning does not end when you close the book — it continues while you sleep.',
      difficulty: 'beginner',
      prereqs: [],
      hook: {
        title: 'The night shift',
        key: 'Memories are stabilised and reorganised while you sleep.',
        script:
          'You learn something in the afternoon. That night, while you sleep, your brain replays it. The trace gets stronger, and it gets connected to what you already know. The study continues after you have put the book down.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Study', detail: 'A fragile new trace' },
            { label: 'Sleep', detail: 'Replay and reorganise' },
            { label: 'Next day', detail: 'More stable, better linked' },
          ],
        },
      },
      concepts: [
        {
          id: 'sleep-consolidation.replay',
          title: 'Replay',
          key: 'During sleep, the brain replays the day\'s patterns, which strengthens them.',
          script:
            'Recording activity from sleeping animals shows the same sequences firing again, compressed in time. Patterns from the day are replayed, often many times. Each replay strengthens the connections involved. This is consolidation: a labile daytime trace becomes a stable memory.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Day: learn a route', detail: 'A sequence of activity' },
              { label: 'Night: replay', detail: 'Same sequence, faster' },
              { label: 'After: stronger', detail: 'Same route, easier to recall' },
            ],
          },
        },
        {
          id: 'sleep-consolidation.stages',
          title: 'Two sleep stages, two jobs',
          key: 'Deep sleep leans on facts and motor skills; REM leans on patterns and integration.',
          script:
            'Deep, slow-wave sleep is linked to stabilising facts and motor skills. REM sleep, with its vivid dreams, is linked to procedural learning and to integrating new knowledge with old. Both stages appear to matter. Cutting sleep short cuts both.',
          diagram: {
            kind: 'compare',
            left: { title: 'Deep sleep', items: ['Facts, vocabulary', 'Motor skills'] },
            right: { title: 'REM sleep', items: ['Pattern recognition', 'Integrating with prior knowledge'] },
          },
        },
        {
          id: 'sleep-consolidation.sleep-debt',
          title: 'What sleep loss costs',
          key: 'A short night impairs new learning more than it erases old learning.',
          script:
            'After a short night, the biggest cost is often the ability to learn something new. Attention is worse, so less gets in, and the consolidation window is shorter. Existing memories may be mostly intact. That is why cramming overnight is a poor trade: you lose the night that would have locked it in.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Attention', detail: 'Less gets in' },
              { label: 'Consolidation', detail: 'Shorter window to replay' },
              { label: 'Next day', detail: 'Harder to learn the next thing' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: two study nights',
        key: 'The same two hours do more when sleep follows.',
        script:
          'One student studies two hours on Thursday night and sleeps five hours. Another studies the same two hours on Thursday afternoon and sleeps eight. On Friday they sit the same test. The second student does better on both recall and transfer. Same study time. The difference is the night that followed it.',
        diagram: {
          kind: 'compare',
          left: { title: 'Study late, sleep 5h', items: ['2 hours of study', 'Short consolidation'] },
          right: { title: 'Study earlier, sleep 8h', items: ['2 hours of study', 'Full consolidation'] },
        },
      },
      questions: [
        {
          id: 'sleep-consolidation.q1',
          type: 'multiple_choice',
          stem: 'Which happens during sleep that strengthens the day\'s memories?',
          options: ['The brain deletes unused memories', 'The day\'s activity patterns are replayed', 'The brain stops processing information', 'Memories move into muscles'],
          answer: 1,
          explanation: 'Patterns from the day are replayed during sleep, strengthening the connections they use — consolidation.',
        },
        {
          id: 'sleep-consolidation.q2',
          type: 'short_answer',
          stem: 'What is the process called by which a fragile daytime memory becomes stable during sleep?',
          answer: 'consolidation',
          accept: ['consolidation', 'memory consolidation', 'consolidating'],
          explanation: 'Consolidation. Replay during sleep stabilises the trace and links it to existing knowledge.',
        },
      ],
      sources: [
        { label: 'Wilson & McNaughton (1994), hippocampal replay during sleep', note: 'Replay evidence in rodents.' },
        { label: 'Diekelmann & Born (2010), memory function of sleep', note: 'Systems consolidation review.' },
      ],
    },
    {
      id: 'sleep-timing',
      title: 'Timing Sleep and Study',
      outcome: 'Choose study and sleep timing that gives consolidation the best chance.',
      description: 'A practical routine: what to do before a night, and what not to do to it.',
      difficulty: 'beginner',
      prereqs: ['sleep-consolidation'],
      hook: {
        title: 'Set the night up',
        key: 'When you study and how you sleep change what sticks.',
        script:
          'If sleep is part of learning, then the night is part of the study plan. A few timing choices give consolidation its best chance: learn before sleep, review briefly in the morning, and protect the sleep window.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Evening', detail: 'Learn and attempt recall' },
            { label: 'Night', detail: 'Sleep consolidates' },
            { label: 'Morning', detail: 'Quick review' },
          ],
        },
      },
      concepts: [
        {
          id: 'sleep-timing.before-sleep',
          title: 'Study before sleep',
          key: 'Material reviewed in the evening has a full night to consolidate.',
          script:
            'Material studied or reviewed close to sleep gets a longer stretch of consolidation before you need it again. That does not make late-night cramming good: if it costs you sleep, it is a bad trade. The aim is to put a brief review near the end of the day, then go to bed at a normal hour.',
          diagram: {
            kind: 'compare',
            left: { title: 'Good', items: ['15 min review', 'Full night of sleep'] },
            right: { title: 'Bad trade', items: ['2 hours of cramming', '5 hours of sleep'] },
          },
        },
        {
          id: 'sleep-timing.morning-review',
          title: 'Morning retrieval',
          key: 'A short morning recall strengthens what survived the night.',
          script:
            'The morning after is the cheapest review you will ever do. Two or three questions on yesterday\'s material, before anything new, both tells you what stuck and strengthens it. This is retrieval practice placed right after consolidation, which is an efficient combination.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Last night', detail: 'Reviewed' },
              { label: 'Slept', detail: 'Consolidated' },
              { label: 'Morning', detail: '2-3 questions' },
            ],
          },
        },
        {
          id: 'sleep-timing.consistency',
          title: 'Keep the window steady',
          key: 'A regular sleep window beats a long irregular one.',
          script:
            'Sleep timing matters as much as duration. Going to bed and waking at roughly the same time keeps the sleep stages on schedule. A large weekend shift makes Monday morning harder and shortens the deep sleep you get. Protect the window: same times, most nights.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Waking time', detail: 'Most important anchor' },
              { label: 'Bedtime', detail: 'Follows from the anchor' },
              { label: 'Weekends', detail: 'Small shift, not a reset' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: a 40-minute evening routine',
        key: 'Learn, attempt recall, sleep, then one minute in the morning.',
        script:
          'At nine in the evening, a learner spends thirty minutes on a new sub-topic, then closes the notes and writes down the three key ideas for five minutes. She sleeps at ten. In the morning, she answers two recall questions from the app over breakfast. Total extra time: a few minutes. Both the sleep and the morning review are now working for her.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: '21:00', detail: 'Learn for 30 min' },
            { label: '21:30', detail: 'Recall attempt, 5 min' },
            { label: '22:00', detail: 'Sleep' },
            { label: '07:30', detail: '2 questions' },
          ],
        },
      },
      questions: [
        {
          id: 'sleep-timing.q1',
          type: 'multiple_choice',
          stem: 'Why is late-night cramming a poor trade according to the lesson?',
          options: [
            'The brain cannot learn after dark',
            'It costs the sleep that would have consolidated the material',
            'Memory does not consolidate after midnight',
            'It uses too much working memory',
          ],
          answer: 1,
          explanation: 'Cramming into the night shortens the sleep window that consolidates the material — you trade the fix for more exposure.',
        },
        {
          id: 'sleep-timing.q2',
          type: 'short_answer',
          stem: 'What does the lesson recommend doing over breakfast the morning after study?',
          answer: 'a short recall review',
          accept: ['recall', 'review', 'retrieval', '2-3 questions', 'quick review', 'short review', 'retrieval practice'],
          explanation: 'A brief retrieval review in the morning strengthens what survived the night and shows what still needs work.',
        },
      ],
      sources: [
        { label: 'Walker, Sleep (2017)', note: 'Popular account of sleep and memory.' },
        { label: 'Van Dongen et al. (2012), targeted memory reactivation', note: 'Cueing during sleep improved recall.' },
      ],
    },
  ],
}
