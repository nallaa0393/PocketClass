import type { TopicSeed } from '../types'

export const spacedRepetition: TopicSeed = {
  id: 'spaced-repetition',
  title: 'Spaced Repetition',
  tagline: 'Why cramming fades and reviews stick',
  description:
    'A short course in the forgetting curve, the spacing effect, interleaving and the habit that makes reviews happen. Built for anyone who studies and forgets.',
  category: 'Learning science',
  level: 'beginner',
  risk: 'low',
  tags: ['memory', 'study', 'habit', 'retrieval'],
  outcomes: [
    'Explain why memory fades fastest right after learning',
    'Choose review intervals that grow with each success',
    'Decide when to interleave practice instead of blocking it',
  ],
  mark: '∿',
  hue: 152,
  featured: 1,
  subtopics: [
    {
      id: 'sr-forgetting',
      title: 'The Forgetting Curve',
      outcome: 'Describe how memory decays without review and what that means for when you study.',
      description: 'The shape of forgetting, and why rereading notes is a poor use of a study hour.',
      difficulty: 'beginner',
      prereqs: [],
      hook: {
        title: 'The leak',
        key: 'Memory fades on a predictable curve — steepest right after you learn.',
        script:
          'You read your notes the night before. Two days later, the details are gone. Memory is not a filing cabinet. It leaks, and it leaks on a schedule. Once you can see the shape of that leak, you can plan around it instead of being surprised by it.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Just learned', detail: 'Everything feels fresh' },
            { label: '20 minutes', detail: 'Roughly 60% still there' },
            { label: '1 day', detail: 'About a third' },
            { label: '1 week', detail: 'Under a quarter' },
          ],
        },
      },
      concepts: [
        {
          id: 'sr-forgetting.ebbinghaus',
          title: 'One man, nonsense syllables',
          key: 'Forgetting is fastest right after learning, then slows.',
          script:
            'In 1885, Hermann Ebbinghaus tested himself on hundreds of meaningless syllables. He measured how many he could recall after minutes, hours, days and weeks. Recall fell fast at first, then flattened out. That shape, steep and then gentle, is the forgetting curve. Later work found it for stories, faces and physical skills too.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Learn', detail: 'Start of the curve' },
              { label: 'Minutes', detail: 'Steep drop' },
              { label: 'Days', detail: 'Gentle slope' },
              { label: 'Weeks', detail: 'Nearly flat' },
            ],
          },
        },
        {
          id: 'sr-forgetting.retrieval-failure',
          title: 'Forgetting is a failed lookup',
          key: 'Most forgetting is a failed retrieval, not an erased memory.',
          script:
            'Forgetting usually is not a deleted file. The trace is still in there. You simply cannot find the path to it. That is why you get the tip of the tongue feeling, and why a hint, or the first few letters of a name, unlocks something you could not tell me five seconds ago.',
          diagram: {
            kind: 'compare',
            left: { title: 'Storage problem', items: ['The memory is gone', 'No cue will reach it'] },
            right: { title: 'Retrieval problem', items: ['The memory is there', 'The path to it is faint'] },
          },
        },
        {
          id: 'sr-forgetting.rereading',
          title: 'Why rereading fools you',
          key: 'Fluency while reading is not the same as retrieval later.',
          script:
            'Rereading feels smooth, and we mistake that smoothness for learning. The words are right in front of you, so recognising them is easy. But an exam, or a real situation, asks you to produce the idea, not recognise it. Closing the notes and pulling the idea out is what rebuilds the path back to it.',
          diagram: {
            kind: 'compare',
            left: { title: 'Recognition', items: ['"I have seen this"', 'Easy, feels productive'] },
            right: { title: 'Recall', items: ['"Here it is"', 'Effortful, builds the path'] },
          },
        },
      ],
      example: {
        title: 'Worked example: two nights, two strategies',
        key: 'Ten minutes on three nights beats thirty minutes on one.',
        script:
          'Take two students preparing for the same test. One reads the chapter three times on Sunday night. The other reads it once on Sunday, then closes the book and writes what she remembers on Tuesday and on Thursday. By the test the rereader has spent more time. The recaller remembers more, because she practised finding the idea, not just seeing it.',
        diagram: {
          kind: 'compare',
          left: { title: 'Reread x3, one night', items: ['30 minutes', 'Smooth, familiar', 'Weak one week later'] },
          right: { title: 'Read once, recall twice', items: ['20 minutes', 'Effortful, unsteady', 'Strong one week later'] },
        },
      },
      questions: [
        {
          id: 'sr-forgetting.q1',
          type: 'multiple_choice',
          stem: 'Why does rereading notes feel more effective than it really is?',
          options: [
            'It makes the material harder to process',
            'Recognition feels easy, and we mistake that fluency for learning',
            'It stops the forgetting curve from starting',
            'It requires more effort than recall',
          ],
          answer: 1,
          explanation:
            'Rereading produces fluent recognition. The test later asks for recall — producing the idea without the text in front of you — which familiar reading does not practise.',
          hint: 'The lesson contrasts two words: recognition and recall.',
        },
        {
          id: 'sr-forgetting.q2',
          type: 'short_answer',
          stem: 'According to the lesson, when you cannot remember something you once knew, what has usually failed?',
          answer: 'retrieval',
          accept: ['retrieval', 'failed retrieval', 'a failed lookup', 'retrieving', 'find the path', 'lookup'],
          explanation:
            'Most forgetting is a retrieval failure: the trace is still stored, but the path back to it is weak. Practising recall strengthens that path.',
        },
      ],
      sources: [
        { label: 'Ebbinghaus (1885), Über das Gedächtnis', note: 'Original forgetting-curve measurements.' },
        { label: 'Bjork & Bjork, desirable difficulties', note: 'Storage vs. retrieval strength framing.' },
      ],
    },
    {
      id: 'sr-spacing',
      title: 'Why Spacing Works',
      outcome: 'Explain the spacing effect and set review intervals that grow as memory strengthens.',
      description: 'Distributed practice, the sweet spot of effort, and expanding intervals.',
      difficulty: 'developing',
      prereqs: ['sr-forgetting'],
      hook: {
        title: 'Timing as a design choice',
        key: 'Spacing puts reviews just before you would have forgotten.',
        script:
          'If forgetting is predictable, then review timing becomes a design choice. Cramming piles every review into one night. Spacing spreads the same number of reviews across days. Same effort, very different memory a week later.',
        diagram: {
          kind: 'compare',
          left: { title: 'Crammed', items: ['6 reviews tonight', 'All inside one hour', 'Most forgotten by Friday'] },
          right: { title: 'Spaced', items: ['6 reviews over 2 weeks', 'One per sitting', 'Still there on Friday'] },
        },
      },
      concepts: [
        {
          id: 'sr-spacing.spacing-effect',
          title: 'Massed versus distributed',
          key: 'The same number of reviews, spread out, beats massed practice.',
          script:
            'Ten reviews in one hour is massed practice. Ten reviews spread across two weeks is distributed practice. Give both groups the same total study minutes and test them a week later. The distributed group remembers far more. The spacing effect is one of the most reliable findings in learning research.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Massed', detail: 'All reviews in one block' },
              { label: 'Distributed', detail: 'Reviews across days' },
              { label: 'One week later', detail: 'Distributed wins' },
            ],
          },
        },
        {
          id: 'sr-spacing.desirable-difficulty',
          title: 'The right amount of hard',
          key: 'Aim for reviews that feel effortful but mostly succeed.',
          script:
            'A review works when recall is effortful but succeeds. If you remember instantly, you reviewed too soon and little is gained. If you draw a blank, the gap was too wide and you are relearning. Around eighty-five percent success is a useful target: hard enough to strengthen memory, easy enough to keep going.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Too easy', detail: 'Instant recall — little strengthening' },
              { label: 'Sweet spot', detail: 'Effortful, about 85% success' },
              { label: 'Too hard', detail: 'Blank — you are relearning from scratch' },
            ],
          },
        },
        {
          id: 'sr-spacing.expanding',
          title: 'Stretch the gaps',
          key: 'Stretch the interval after a success; shorten it after a miss.',
          script:
            'Each successful recall buys you more time. Start small: the same day, then one day, then three, a week, sixteen days, thirty-five. After each success, stretch the gap. After a miss, shorten it. The interval is a price you pay with evidence, not a number you pick once.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Same day', detail: 'First recall' },
              { label: '1 day', detail: 'Still easy' },
              { label: '3 days', detail: 'Getting effortful' },
              { label: '7 days', detail: 'A stretch' },
              { label: '16 days', detail: 'Solid' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: a three-week review plan',
        key: 'Two minutes to learn it; sixty seconds to keep it.',
        script:
          'Suppose you learn the rule of seventy-two today. You review it tonight for one minute, then in two days, then in five, then in twelve. Each review takes under a minute. Miss the day five review and you move it to the next day rather than abandoning the plan. By three weeks it is no longer a fact you studied. It is a fact you know.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Day 0', detail: 'Learn' },
            { label: 'Day 2', detail: 'Recall, 1 min' },
            { label: 'Day 5', detail: 'Recall, 1 min' },
            { label: 'Day 12', detail: 'Recall, 1 min' },
            { label: 'Day 21', detail: 'Known' },
          ],
        },
      },
      questions: [
        {
          id: 'sr-spacing.q1',
          type: 'multiple_choice',
          stem: 'You recall a fact instantly and with no effort. What does the lesson suggest about your next review?',
          options: [
            'Review it again immediately',
            'The gap is too short — stretch the interval',
            'The gap is too long — shorten the interval',
            'Stop reviewing this fact forever',
          ],
          answer: 1,
          explanation:
            'Instant recall means the review is too easy to strengthen memory much. A slightly longer gap makes the next recall effortful but achievable.',
          hint: 'Look back at the "sweet spot" layer.',
        },
        {
          id: 'sr-spacing.q2',
          type: 'short_answer',
          stem: 'After a successful recall, what should you do to the interval before the next review?',
          answer: 'stretch it',
          accept: ['stretch', 'lengthen', 'increase', 'extend', 'make it longer', 'stretch it out'],
          explanation: 'A success buys more time, so the gap grows (for example 1 day → 3 days → 7 days). A miss shortens it.',
        },
      ],
      sources: [
        { label: 'Cepeda et al. (2006), Distributed practice meta-analysis', note: 'Spacing effect across 254 studies.' },
        { label: 'Wilson et al. (2019), The 85% rule', note: 'Optimal error rate for learning.' },
      ],
    },
    {
      id: 'sr-interleaving',
      title: 'Interleaving',
      outcome: 'Distinguish blocked from interleaved practice and decide when to mix topics.',
      description: 'Why mixing problem types beats running them in blocks — after the basics land.',
      difficulty: 'developing',
      prereqs: ['sr-spacing'],
      hook: {
        title: 'Never labeled',
        key: 'Blocked practice feels easier; interleaving tests better.',
        script:
          'Blocked practice runs one kind of problem ten times in a row. Interleaving mixes them. Blocked feels easier and works faster in the moment. Interleaving tests better, because real problems never arrive with a label saying which method to use.',
        diagram: {
          kind: 'compare',
          left: { title: 'Blocked', items: ['AAA · BBB · CCC', 'Feels fluent quickly', 'Fades on a mixed test'] },
          right: { title: 'Interleaved', items: ['A C B · A C B', 'Feels harder', 'Holds up on a mixed test'] },
        },
      },
      concepts: [
        {
          id: 'sr-interleaving.blocked',
          title: 'Blocked practice',
          key: 'Blocked practice builds fast fluency, then fades.',
          script:
            'Blocked practice runs A, A, A, then B, B, B, then C, C, C. You get fluent quickly, partly because you never have to decide what kind of problem you are looking at. That fluency is real. It just does not survive a test where the problems are shuffled.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'AAA', detail: 'Method A only' },
              { label: 'BBB', detail: 'Method B only' },
              { label: 'CCC', detail: 'Method C only' },
            ],
          },
        },
        {
          id: 'sr-interleaving.interleaved',
          title: 'Interleaved practice',
          key: 'Interleaving trains you to choose the right method, not just run it.',
          script:
            'Interleaving mixes them: A, C, B, A, C, B. Every switch forces a step that blocked practice hides. You have to ask: what kind of problem is this, and which method fits? That extra step is exactly what a test, or a real situation, is testing.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Identify', detail: 'What kind of problem is this?' },
              { label: 'Select', detail: 'Which method fits?' },
              { label: 'Execute', detail: 'Run it' },
            ],
          },
        },
        {
          id: 'sr-interleaving.when',
          title: 'When not to interleave',
          key: 'Learn it blocked, then mix it early.',
          script:
            'Interleaving is for skills you already understand one at a time. When you are first learning a new procedure, a short blocked run lets the steps take hold. Then mix straight away. The goal is not to execute a method perfectly. It is to know, on sight, which method is called for.',
          diagram: {
            kind: 'compare',
            left: { title: 'Brand new skill', items: ['Short blocked runs', 'Get the steps right'] },
            right: { title: 'Once it runs', items: ['Interleave early', 'Learn to choose'] },
          },
        },
      ],
      example: {
        title: 'Worked example: a maths homework page',
        key: 'Shuffle once the method is learned.',
        script:
          'A textbook chapter gives twenty problems on one formula. Do the first four until the steps are reliable. Then take five problems from the previous chapter and mix them in. You will get more wrong. You will also learn the thing the chapter test asks: which formula, here, and why.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Chapter formula', detail: '4 problems to get fluent' },
            { label: 'Mix in old ones', detail: '5 shuffled problems' },
            { label: 'Review errors', detail: 'Wrong ones teach selection' },
          ],
        },
      },
      questions: [
        {
          id: 'sr-interleaving.q1',
          type: 'multiple_choice',
          stem: 'Which practice best prepares you to choose the right method when problems are not labelled?',
          options: ['Blocked practice, repeated until fluent', 'Interleaved practice, mixing problem types', 'Rereading the worked examples', 'Doing only the easiest problems first'],
          answer: 1,
          explanation: 'Interleaving forces you to identify the problem type before applying a method — the step blocked practice skips.',
        },
        {
          id: 'sr-interleaving.q2',
          type: 'short_answer',
          stem: 'What extra decision does interleaving force that blocked practice does not?',
          answer: 'identifying which kind of problem it is',
          accept: ['which kind of problem', 'what kind of problem', 'identify the problem type', 'which method', 'choosing a method', 'selecting a method', 'which strategy'],
          explanation: 'With types mixed, you must decide what kind of problem you are looking at and which approach fits — before executing it.',
        },
      ],
      sources: [
        { label: 'Rohrer & Taylor (2007), interleaved mathematics practice', note: 'Mixed practice improved later test performance.' },
        { label: 'Kornell & Bjork (2008), learning painting styles', note: 'Interleaving in category learning.' },
      ],
    },
    {
      id: 'sr-habit',
      title: 'Building a Review Habit',
      outcome: 'Design a lightweight review loop that survives a busy week.',
      description: 'Set a floor, anchor to a cue, and decide what to do when you miss.',
      difficulty: 'beginner',
      prereqs: ['sr-spacing'],
      hook: {
        title: 'A schedule you actually keep',
        key: 'Reviews only work if they happen when you are tired and late.',
        script:
          'A schedule you do not follow is a wish. Reviews only help if they happen on the days you are tired, busy and running late. So the design problem is not the perfect plan. It is the plan that survives a bad week.',
        diagram: {
          kind: 'compare',
          left: { title: 'The perfect plan', items: ['40 minutes daily', 'Skipped once, then twice', 'Abandoned'] },
          right: { title: 'The floor', items: ['5 minutes daily', 'Done on bad days too', 'Still running in March'] },
        },
      },
      concepts: [
        {
          id: 'sr-habit.minimum-dose',
          title: 'Set a floor, not a goal',
          key: 'Make the smallest useful review your default, not your exception.',
          script:
            'A ten-minute session you actually do beats a forty-minute one you skip. Pick a floor so small it feels almost silly: three questions, two minutes. Treat it as the minimum, not the ceiling. Consistency is the active ingredient. The intervals do the rest, even if some days are small.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Good day', detail: 'A new sub-topic' },
              { label: 'Normal day', detail: 'Ten minutes of reviews' },
              { label: 'Floor', detail: 'Three questions, two minutes' },
            ],
          },
        },
        {
          id: 'sr-habit.cue',
          title: 'Anchor it to something you already do',
          key: 'Attach the review to an existing cue, not to motivation.',
          script:
            'Reviews stick when they are attached to a cue you already meet: after you pour the morning coffee, on the train, right before you close the laptop. Choose one context and keep it. The aim is not to feel motivated. It is to let the cue do the remembering for you.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Existing cue', detail: 'Coffee, commute, closing the laptop' },
              { label: 'Open the review', detail: 'Same place every time' },
              { label: 'Three questions', detail: 'Then stop' },
            ],
          },
        },
        {
          id: 'sr-habit.missed-day',
          title: 'Plan for the miss',
          key: 'Decide the return rule before you need it.',
          script:
            'You will miss days. The habit that survives is not the perfect streak. It is the return rule. Decide now: a miss is followed by the next scheduled review, never a catch-up marathon. Missing once is an event. Missing twice starts to feel like the new normal.',
          diagram: {
            kind: 'compare',
            left: { title: 'Return rule', items: ['Miss a day', 'Next review is small and on time'] },
            right: { title: 'Catch-up rule', items: ['Miss a day', '"I will do double tomorrow"', 'Double never happens'] },
          },
        },
      ],
      example: {
        title: 'Worked example: the five-minute commute',
        key: 'Same cue, same short session, every weekday.',
        script:
          'A learner picks one cue: the walk to the station. Every weekday she opens the app there and answers the questions that are due, for four or five minutes. On a good day she adds a new sub-topic at lunch. When she misses a Friday, she does not double up on Monday. She just answers what is due.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Cue', detail: 'Walk to the station' },
            { label: 'Due questions', detail: '4-5 minutes' },
            { label: 'Optional', detail: 'New sub-topic on a good day' },
            { label: 'Missed Friday', detail: 'Monday: normal load' },
          ],
        },
      },
      questions: [
        {
          id: 'sr-habit.q1',
          type: 'multiple_choice',
          stem: 'Why does the lesson recommend a tiny "minimum dose" rather than an ambitious daily goal?',
          options: [
            'Short sessions teach more per minute than long ones',
            'A floor small enough to do on bad days keeps the schedule alive',
            'Long sessions make the forgetting curve steeper',
            'Interleaving only works in short sessions',
          ],
          answer: 1,
          explanation:
            'The floor keeps the habit running when motivation and time are low. Reviews still arrive on schedule, and spacing does the learning work.',
        },
        {
          id: 'sr-habit.q2',
          type: 'short_answer',
          stem: 'What should follow a missed review day, according to the lesson?',
          answer: 'the next scheduled review',
          accept: ['next scheduled', 'next review', 'normal', 'nothing special', 'no catch', 'return to the schedule', 'just the next'],
          explanation: 'A miss is followed by the next scheduled review, not a catch-up marathon. A return rule beats a streak.',
        },
      ],
      sources: [
        { label: 'Wood & Neal (2007), habit and context cues', note: 'Context cues drive habitual behaviour.' },
        { label: 'Lally et al. (2010), habit formation in daily life', note: 'Consistency matters more than session size.' },
      ],
    },
  ],
}
