import type { TopicSeed } from '../types'

export const cognitiveLoad: TopicSeed = {
  id: 'cognitive-load',
  title: 'Cognitive Load',
  tagline: 'Why good explanations feel light',
  description:
    'Working memory is small. Cognitive load theory explains why some lessons slide in and others bounce off — and what to do about it when you are the one learning.',
  category: 'Learning science',
  level: 'beginner',
  risk: 'low',
  tags: ['memory', 'attention', 'instruction', 'design'],
  outcomes: [
    'Describe the limits of working memory',
    'Separate intrinsic load from extraneous load',
    'Apply chunking and worked examples to reduce load',
  ],
  mark: '◐',
  hue: 268,
  featured: 3,
  subtopics: [
    {
      id: 'cl-working-memory',
      title: 'Working Memory Is Small',
      outcome: 'Explain why working memory limits how much a lesson can teach at once.',
      description: 'A narrow bottleneck between everything you notice and what you keep.',
      difficulty: 'beginner',
      prereqs: [],
      hook: {
        title: 'The bottleneck',
        key: 'Working memory holds only a few things at once.',
        script:
          'Right now you are holding this sentence in mind. And maybe the one before it. And a shopping list. There is a limit, and it is small. Everything you learn has to pass through that narrow gap. Cognitive load theory is about what fits through it.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'World', detail: 'Endless input' },
            { label: 'Working memory', detail: 'A few items, briefly' },
            { label: 'Long-term memory', detail: 'Nearly unlimited' },
          ],
        },
      },
      concepts: [
        {
          id: 'cl-working-memory.limit',
          title: 'About four chunks',
          key: 'Working memory holds roughly four items at once, and only for seconds.',
          script:
            'Classic studies suggested we can hold around seven items. Modern estimates are lower: about four chunks, without rehearsal. And it fades in seconds unless you keep refreshing it. That is the whole workspace: four items, a few seconds. Everything you understand has to be assembled there.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Capacity', detail: 'About 4 chunks' },
              { label: 'Duration', detail: 'Seconds without rehearsal' },
              { label: 'Bottleneck', detail: 'All learning passes through here' },
            ],
          },
        },
        {
          id: 'cl-working-memory.chunk',
          title: 'Chunks shrink the problem',
          key: 'A chunk is a pattern you already know — one slot in memory.',
          script:
            'A chess master does not see thirty-two pieces. She sees openings, threats, and structures. Each of those is one chunk. Chunking is how experts fit more into the same four slots: not by having a bigger memory, but by having bigger units. Learning is largely building chunks.',
          diagram: {
            kind: 'compare',
            left: { title: 'Novice', items: ['Sees individual pieces', 'A position is 20 things'] },
            right: { title: 'Expert', items: ['Sees structures', 'A position is 2 chunks'] },
          },
        },
        {
          id: 'cl-working-memory.ltm',
          title: 'Long-term memory as the partner',
          key: 'Knowledge in long-term memory bypasses the bottleneck.',
          script:
            'The common belief is that long-term memory just stores. But it also helps you think: a fact you already hold is a chunk that costs almost no working-memory space. That is why experts can reason about complex problems fluently. Knowing more makes it easier to learn more.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'New input', detail: 'Enters working memory' },
              { label: 'Known chunk', detail: 'Links to long-term memory' },
              { label: 'Freed slots', detail: 'Room for the next idea' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: the phone number',
        key: 'Ten digits is too many; three groups of three or four is easy.',
        script:
          'Try to hold ten random digits in your head: seven, four, nine, two, eight, one, six, three, five, zero. Hard. Now group them: seven-four-nine, two-eight-one, six-three-five, zero. Three chunks instead of ten. The same information is now within the four-slot limit. Grouping is the cheapest memory upgrade there is.',
        diagram: {
          kind: 'compare',
          left: { title: 'Digit by digit', items: ['10 items', 'Over the limit'] },
          right: { title: 'Grouped', items: ['3 chunks', 'Fits easily'] },
        },
      },
      questions: [
        {
          id: 'cl-working-memory.q1',
          type: 'multiple_choice',
          stem: 'Modern estimates put working memory capacity at roughly how many chunks?',
          options: ['One', 'About four', 'About twelve', 'Unlimited'],
          answer: 1,
          explanation: 'Modern research estimates about four chunks without rehearsal, holding for only seconds.',
        },
        {
          id: 'cl-working-memory.q2',
          type: 'short_answer',
          stem: 'What is a single unit of information in working memory called?',
          answer: 'a chunk',
          accept: ['chunk', 'a chunk', 'chunks'],
          explanation: 'A chunk. Experts fit more into working memory by having larger, more familiar chunks, not more slots.',
        },
      ],
      sources: [
        { label: 'Miller (1956), The Magical Number Seven', note: 'Classic capacity estimate.' },
        { label: 'Cowan (2001), capacity of working memory', note: 'Revision to about four chunks.' },
      ],
    },
    {
      id: 'cl-three-loads',
      title: 'Three Kinds of Load',
      outcome: 'Distinguish intrinsic, extraneous and germane load and identify what to cut.',
      description: 'Not all load is bad — some is the learning itself.',
      difficulty: 'developing',
      prereqs: ['cl-working-memory'],
      hook: {
        title: 'Load is not one thing',
        key: 'Some load is the work of learning; some is just friction.',
        script:
          'Not all mental effort is equal. Some of it is the material being genuinely hard. Some is the slide deck getting in the way. And some is exactly the effort that builds understanding. Separate them, and you know what to cut.',
        diagram: {
          kind: 'stack',
          layers: [
            { label: 'Intrinsic', detail: 'The material\'s own difficulty' },
            { label: 'Extraneous', detail: 'Friction from the presentation' },
            { label: 'Germane', detail: 'Effort that builds schemas' },
          ],
        },
      },
      concepts: [
        {
          id: 'cl-three-loads.intrinsic',
          title: 'Intrinsic load',
          key: 'Intrinsic load comes from how many elements interact — it is set by the content.',
          script:
            'Intrinsic load is the difficulty that belongs to the material. Adding two numbers has low element interactivity. Solving a system of equations has high: the steps depend on each other and must be held together. Intrinsic load cannot be removed, only managed by sequencing and chunking.',
          diagram: {
            kind: 'compare',
            left: { title: 'Low interactivity', items: ['Recall a date', 'One element at a time'] },
            right: { title: 'High interactivity', items: ['Solve an equation', 'Elements depend on each other'] },
          },
        },
        {
          id: 'cl-three-loads.extraneous',
          title: 'Extraneous load',
          key: 'Extraneous load is friction from presentation — it can and should be cut.',
          script:
            'Extraneous load is the overhead of bad presentation: searching a diagram for a label, reading a paragraph while a voice reads something else, decoding a cluttered slide. It uses the same four slots but teaches nothing. Cutting it is the easiest improvement available.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Split attention', detail: 'Label far from the diagram' },
              { label: 'Redundancy', detail: 'Same words spoken and shown' },
              { label: 'Fix', detail: 'Put labels on the diagram; stop reading slides aloud' },
            ],
          },
        },
        {
          id: 'cl-three-loads.germane',
          title: 'Germane load',
          key: 'Germane load is effort spent organising and connecting — spend your budget here.',
          script:
            'Germane load is the useful kind: comparing examples, explaining a step, connecting a new idea to one you already have. It feels effortful because it builds a schema. So the goal is not to make everything easy. It is to remove extraneous load and point the freed capacity at germane work.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Cut extraneous', detail: 'Free the slots' },
              { label: 'Manage intrinsic', detail: 'Sequence the parts' },
              { label: 'Direct germane', detail: 'Self-explain, connect, compare' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: a geometry lesson',
        key: 'Same theorem, two slides — only one leaves room to think.',
        script:
          'Slide A shows a diagram, with angle labels in a separate table, while a narrator reads the explanation aloud. Learners look back and forth, re-read, and lose the thread. Slide B puts the labels on the diagram, drops the narration to a short caption, and asks learners to label one angle themselves. Same content, same theorem. Slide B produces more learning because the free capacity goes to the proof.',
        diagram: {
          kind: 'compare',
          left: { title: 'Slide A', items: ['Labels in a table', 'Narration reads the text', 'Capacity spent searching'] },
          right: { title: 'Slide B', items: ['Labels on the diagram', 'Short caption', 'Capacity spent on the proof'] },
        },
      },
      questions: [
        {
          id: 'cl-three-loads.q1',
          type: 'multiple_choice',
          stem: 'Which kind of load comes from the number of interacting elements in the material itself?',
          options: ['Extraneous', 'Intrinsic', 'Germane', 'Incidental'],
          answer: 1,
          explanation: 'Intrinsic load is set by the material\'s element interactivity, which is why it can only be managed, not removed.',
        },
        {
          id: 'cl-three-loads.q2',
          type: 'short_answer',
          stem: 'Which kind of load should you remove because it teaches nothing?',
          answer: 'extraneous',
          accept: ['extraneous', 'extraneous load'],
          explanation: 'Extraneous load is friction from presentation. Removing it frees working memory for germane work.',
        },
      ],
      sources: [
        { label: 'Sweller (1988), cognitive load during problem solving', note: 'Origin of load theory.' },
        { label: 'Sweller, van Merriënboer & Paas (2019)', note: 'Intrinsic/extraneous/germane framing.' },
      ],
    },
    {
      id: 'cl-examples',
      title: 'Worked Examples and Chunking',
      outcome: 'Apply worked examples, fading scaffolds and chunking to make hard material learnable.',
      description: 'Three practical moves that respect the bottleneck.',
      difficulty: 'developing',
      prereqs: ['cl-three-loads'],
      hook: {
        title: 'Three moves',
        key: 'Worked examples, then fading, then your own practice.',
        script:
          'If working memory is small, the design question is how to get a complex skill through it. Three moves do most of the work: study a worked example, fade the support, then practise without it. Add chunking and you have the whole toolkit.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Worked example', detail: 'See the whole solution' },
            { label: 'Faded practice', detail: 'Fill in the missing step' },
            { label: 'Independent', detail: 'Solve it alone' },
          ],
        },
      },
      concepts: [
        {
          id: 'cl-examples.worked',
          title: 'Worked examples first',
          key: 'Beginners learn more by studying examples than by solving problems.',
          script:
            'For a brand-new skill, solving problems from scratch overloads working memory: you are searching for a method while holding all the details. Studying a clear worked example lets you see the whole procedure, step by step. For novices, examples beat problem-solving. For experts, the reverse.',
          diagram: {
            kind: 'compare',
            left: { title: 'Novice', items: ['Studying a worked example', 'Content is high load'] },
            right: { title: 'Expert', items: ['Solving the problem', 'Examples become redundant'] },
          },
        },
        {
          id: 'cl-examples.fading',
          title: 'Fade the support',
          key: 'Gradually remove steps from the example until the learner fills them in.',
          script:
            'Do not stay with worked examples. Once a learner can follow one, remove a step and ask them to complete it. Then remove two. Then only the problem statement. Fading gives the support on the early steps and hands over the thinking gradually, so difficulty rises as competence grows.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Full example', detail: 'All steps shown' },
              { label: 'Complete step 3', detail: 'One blank' },
              { label: 'Two blanks', detail: 'More responsibility' },
              { label: 'Solo', detail: 'Problem only' },
            ],
          },
        },
        {
          id: 'cl-examples.chunking',
          title: 'Chunk the procedure',
          key: 'Name the sub-steps so each becomes one item in working memory.',
          script:
            'A long procedure is hard because every step competes for a slot. Group the steps and give each group a name: parents split the expression, simplify each part, recombine. Three named chunks fit easily, where seven unnamed steps do not. Naming is not decoration. It is compression.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: '7 raw steps', detail: 'Each takes a slot' },
              { label: 'Group into 3', detail: 'Named sub-procedures' },
              { label: '3 chunks', detail: 'Fits working memory' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: learning to factor',
        key: 'One worked example, one faded, one solo — a single practice set.',
        script:
          'A student learns to factor a quadratic. First, she reads one fully worked example, checking each line. Next she gets the same problem with the middle step blank and fills it in. Then she does one from scratch while glancing at the model. Three problems, one page, and the difficulty climbed in step with her skill. That is the pattern.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Problem 1', detail: 'Fully worked' },
            { label: 'Problem 2', detail: 'Step 3 blank' },
            { label: 'Problem 3', detail: 'Solo, model nearby' },
          ],
        },
      },
      questions: [
        {
          id: 'cl-examples.q1',
          type: 'multiple_choice',
          stem: 'What does "fading" mean in the sequence worked example → faded practice → independent practice?',
          options: [
            'Making the example harder to read',
            'Gradually removing steps so the learner fills them in',
            'Removing the topic from the curriculum',
            'Repeating the same example until it is memorised',
          ],
          answer: 1,
          explanation: 'Fading removes support step by step: some blanks first, then more, until the learner solves the problem alone.',
        },
        {
          id: 'cl-examples.q2',
          type: 'short_answer',
          stem: 'Why does naming sub-steps of a procedure make it easier to learn?',
          answer: 'each becomes one chunk',
          accept: ['chunk', 'one chunk', 'single chunk', 'compress', 'grouping', 'it becomes one item', 'one item', 'fits working memory'],
          explanation: 'Naming groups the raw steps into chunks, so each group occupies one working-memory slot rather than several.',
        },
      ],
      sources: [
        { label: 'Sweller & Cooper (1985), worked examples', note: 'Examples beat problem-solving for novices.' },
        { label: 'Renkl & Atkinson (2003), fading worked examples', note: 'Fading support improves learning.' },
      ],
    },
  ],
}
