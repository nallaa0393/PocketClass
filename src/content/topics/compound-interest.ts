import type { TopicSeed } from '../types'

export const compoundInterest: TopicSeed = {
  id: 'compound-interest',
  title: 'Compound Interest',
  tagline: 'The rule of 72, and why time beats rate',
  description:
    'Understand how growth compounds, estimate doubling time in your head, and see why small differences in rate and time become large differences in outcome. Educational only — not financial advice.',
  category: 'Money & maths',
  level: 'beginner',
  risk: 'moderate',
  tags: ['finance', 'maths', 'growth', 'percentages'],
  outcomes: [
    'Explain why compounding is exponential rather than linear',
    'Estimate doubling time with the rule of 72',
    'Compare the effect of rate versus time on a final balance',
  ],
  mark: '％',
  hue: 32,
  featured: 2,
  disclaimer: 'General mathematics. Not financial or investment advice.',
  subtopics: [
    {
      id: 'ci-growth',
      title: 'Exponential Growth',
      outcome: 'Explain why money that earns interest on its interest grows faster than linear growth.',
      description: 'Interest on interest: the difference between a straight line and a curve.',
      difficulty: 'beginner',
      prereqs: [],
      hook: {
        title: 'The snowball',
        key: 'Interest earns interest — so growth accelerates instead of staying flat.',
        script:
          'If a hundred pounds earns ten percent a year, the first year gives you ten. The second year gives you eleven. Not because the rate changed, but because last year\'s ten is now earning too. That small shift is the whole idea.',
        diagram: {
          kind: 'compare',
          left: { title: 'Simple interest', items: ['£100 → £10 every year', 'Straight line'] },
          right: { title: 'Compound interest', items: ['£100 → £10, then £11', 'A curve'] },
        },
      },
      concepts: [
        {
          id: 'ci-growth.interest-on-interest',
          title: 'Interest on interest',
          key: 'Each period\'s interest joins the balance and earns alongside it.',
          script:
            'Compounding means that each period, the interest is added to the balance. In the next period, the whole new balance earns interest. So your growth is the rate applied to a bigger and bigger number. The gap between simple and compound growth starts small and widens every single year.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: 'Start', detail: '£100' },
              { label: 'Year 1', detail: '+£10 → £110' },
              { label: 'Year 2', detail: '+£11 → £121' },
              { label: 'Year 3', detail: '+£12.10 → £133.10' },
            ],
          },
        },
        {
          id: 'ci-growth.exponential',
          title: 'Why it curves upward',
          key: 'Exponential growth multiplies; the steepness comes from the compounding base.',
          script:
            'Linear growth adds the same amount each year. Exponential growth multiplies by a factor slightly above one. Multiplying repeatedly is why the curve bends upward: at first it looks flat, then it seems to explode. It is not exploding. It is just the same multiplier, applied to an ever larger base.',
          diagram: {
            kind: 'compare',
            left: { title: 'Linear', items: ['+£10 a year', 'Adds a constant'] },
            right: { title: 'Exponential', items: ['×1.10 a year', 'Multiplies by a constant'] },
          },
        },
        {
          id: 'ci-growth.compounding-frequency',
          title: 'How often it compounds',
          key: 'More frequent compounding raises the effective rate — with diminishing returns.',
          script:
            'Compounding annually, monthly or daily changes the result. More frequent compounding gives a slightly higher effective annual rate. But the returns shrink fast: daily compounding is only a little ahead of monthly. Frequency matters, but the rate and the time matter far more.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Annual', detail: 'Effective rate ≈ stated rate' },
              { label: 'Monthly', detail: 'A little higher' },
              { label: 'Daily', detail: 'A little higher again' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: £1,000 for 10 years at 7%',
        key: 'Ten years of compounding turns £1,000 into about £1,967.',
        script:
          'Put one thousand pounds at seven percent compounded annually. After one year, one thousand and seventy. After ten years, one thousand nine hundred and sixty-seven. Doubling in ten years is the signature of roughly seven percent. Notice: you never added a pound. The growth came entirely from the multiplier.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: 'Year 0', detail: '£1,000' },
            { label: 'Year 5', detail: '£1,403' },
            { label: 'Year 10', detail: '£1,967' },
          ],
        },
      },
      questions: [
        {
          id: 'ci-growth.q1',
          type: 'multiple_choice',
          stem: 'What makes compound growth bend upward over time?',
          options: [
            'The interest rate increases each year',
            'Each period\'s interest is added to the balance, so the base keeps growing',
            'You add the same amount every year',
            'Inflation adds to the balance',
          ],
          answer: 1,
          explanation: 'The rate stays fixed. Growth bends upward because interest is added to the balance, so a larger base earns the next period\'s interest.',
          hint: 'Think about what the ten percent is applied to in year two.',
        },
        {
          id: 'ci-growth.q2',
          type: 'short_answer',
          stem: 'What happens to the balance each period in compounding?',
          answer: 'interest is added to it',
          accept: ['added to the balance', 'interest is added', 'earns interest on interest', 'it grows', 'the interest joins the balance', 'interest on interest'],
          explanation: 'The interest is added to the balance, so it earns interest in later periods — interest on interest.',
        },
      ],
      sources: [
        { label: 'Standard compound-interest formula A = P(1 + r/n)^(nt)', note: 'Used for all worked figures.' },
      ],
    },
    {
      id: 'ci-rule72',
      title: 'The Rule of 72',
      outcome: 'Estimate how long an investment takes to double using the rule of 72.',
      description: 'A one-line mental shortcut for doubling time, and how accurate it is.',
      difficulty: 'beginner',
      prereqs: ['ci-growth'],
      hook: {
        title: 'Double in your head',
        key: 'Divide 72 by the percentage rate to estimate the doubling time.',
        script:
          'Want to know how long money takes to double? Do not reach for a calculator. Divide seventy-two by the annual percentage rate. At six percent, that is twelve years. At nine percent, eight years. The rule of seventy-two is a mental shortcut that gets you close in one division.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: '72', detail: 'The magic numerator' },
            { label: '÷ rate', detail: 'e.g. 72 ÷ 8' },
            { label: '= years', detail: '9 years to double' },
          ],
        },
      },
      concepts: [
        {
          id: 'ci-rule72.formula',
          title: 'The formula',
          key: 'Doubling years ≈ 72 ÷ annual rate (in percent).',
          script:
            'The rule says: doubling time in years is approximately seventy-two divided by the annual rate as a percentage. Six percent gives twelve years. Eight percent gives nine. Twelve percent gives six. It works because logarithms of numbers near one behave almost linearly, and seventy-two is a good constant for the range of rates people usually see.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: '6% → 12 years', detail: '72 ÷ 6' },
              { label: '8% → 9 years', detail: '72 ÷ 8' },
              { label: '12% → 6 years', detail: '72 ÷ 12' },
            ],
          },
        },
        {
          id: 'ci-rule72.accuracy',
          title: 'Where it gets accurate',
          key: 'The rule is most accurate between about 5% and 12%.',
          script:
            'The rule is an approximation. It is most accurate for rates roughly between five and twelve percent. At very low rates it overestimates slightly, and at very high rates it underestimates. The exact doubling time is the logarithm of two divided by the logarithm of one-plus-the-rate. For everyday rates, the shortcut is within a fraction of a year.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Very low rates', detail: 'Slight overestimate' },
              { label: '5% to 12%', detail: 'Closest match' },
              { label: 'Very high rates', detail: 'Slight underestimate' },
            ],
          },
        },
        {
          id: 'ci-rule72.split72',
          title: 'Doubling is only the first question',
          key: 'Each doubling is a fixed span of time — the price of the next doubling never changes.',
          script:
            'The useful thing about doubling time is that it does not change. If an amount doubles every nine years, it doubles again in the next nine years. Every doubling is the same interval. So you can count doublings: one, two, three, and multiply by two each time. That is how compounding quietly becomes dramatic.',
          diagram: {
            kind: 'flow',
            steps: [
              { label: '0 years', detail: '1x' },
              { label: '9 years', detail: '2x' },
              { label: '18 years', detail: '4x' },
              { label: '27 years', detail: '8x' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: 9% for 36 years',
        key: 'Nine percent doubles every eight years — 36 years is four doublings: sixteen times.',
        script:
          'Take nine percent. Seventy-two divided by nine is eight years per doubling. Thirty-six years is four doublings. Two times two times two times two is sixteen. So a thousand pounds becomes sixteen thousand. The rule lets you do that in your head with two divisions and one multiplication.',
        diagram: {
          kind: 'flow',
          steps: [
            { label: '8 yrs', detail: '2x' },
            { label: '16 yrs', detail: '4x' },
            { label: '24 yrs', detail: '8x' },
            { label: '32 yrs', detail: '16x' },
          ],
        },
      },
      questions: [
        {
          id: 'ci-rule72.q1',
          type: 'multiple_choice',
          stem: 'At 6% per year, roughly how long does it take an amount to double?',
          options: ['6 years', '12 years', '18 years', '36 years'],
          answer: 1,
          explanation: 'Rule of 72: 72 ÷ 6 = 12 years. At 6% the exact answer is about 11.9 years.',
        },
        {
          id: 'ci-rule72.q2',
          type: 'short_answer',
          stem: 'For rates between about 5% and 12%, which number do you divide by the rate to estimate doubling time?',
          answer: '72',
          accept: ['72', 'seventy-two', 'seventy two', 'seventytwo'],
          explanation: 'The rule of 72: doubling time ≈ 72 ÷ rate (in percent).',
        },
      ],
      sources: [
        { label: 'Rule of 72 (standard approximation)', note: 'Exact doubling time = ln(2)/ln(1+r).' },
      ],
    },
    {
      id: 'ci-time-vs-rate',
      title: 'Time Beats Rate',
      outcome: 'Compare how rate and time each affect a final balance, and why starting early matters more.',
      description: 'One skill you can change (rate) and one you cannot get back (time).',
      difficulty: 'developing',
      prereqs: ['ci-rule72'],
      hook: {
        title: 'Two levers',
        key: 'Time is the more powerful lever, because it multiplies.',
        script:
          'You have two levers: how much you earn, and how long you wait. One you can negotiate. The other you can only spend. In compounding, time is the lever that pushes the answer furthest, because it acts on the growth itself.',
        diagram: {
          kind: 'compare',
          left: { title: 'Rate', items: ['You can earn a bit more', 'Linear nudge'] },
          right: { title: 'Time', items: ['You cannot get it back', 'Multiplies the growth'] },
        },
      },
      concepts: [
        {
          id: 'ci-time-vs-rate.early',
          title: 'Start early, stop early',
          key: 'An early investor can stop contributing and still beat a late starter.',
          script:
            'Someone who saves from twenty-five to thirty-five and then stops can end up ahead of someone who saves from thirty-five to sixty-five. The early saver had compounding running for thirty-five extra years, even with no new money going in. Early money has more time to double.',
          diagram: {
            kind: 'compare',
            left: { title: 'Start at 25, stop at 35', items: ['10 years of saving', '35 years of compounding'] },
            right: { title: 'Start at 35, save to 65', items: ['30 years of saving', '30 years of compounding'] },
          },
        },
        {
          id: 'ci-time-vs-rate.rate-doubling',
          title: 'A small rate difference compounds',
          key: 'Two percentage points look tiny now and become large over decades.',
          script:
            'Compare six percent and eight percent over forty years. Six percent multiplies money by about ten. Eight percent multiplies by about twenty-one. Two percentage points become more than double the result. Small rates are not small when they are applied to the base every year for decades.',
          diagram: {
            kind: 'compare',
            left: { title: '6% for 40 years', items: ['× about 10'] },
            right: { title: '8% for 40 years', items: ['× about 21'] },
          },
        },
        {
          id: 'ci-time-vs-rate.fees',
          title: 'The drag of fees',
          key: 'Fees compound too — against you.',
          script:
            'Fees compound just like returns, but in the opposite direction. A one percent annual fee sounds negligible. Over thirty years it can take a large bite out of the final balance, because every year the fee is taken from a balance that would otherwise have compounded. Cost is a negative return, and it compounds.',
          diagram: {
            kind: 'stack',
            layers: [
              { label: 'Gross return', detail: 'What the asset earns' },
              { label: 'minus fee', detail: 'Taken every year' },
              { label: 'Net return', detail: 'What you keep — and compound' },
            ],
          },
        },
      ],
      example: {
        title: 'Worked example: £200 a month for 30 years',
        key: 'Same monthly saving, different start date — huge difference at the end.',
        script:
          'Two people each save two hundred pounds a month. One starts at twenty-five, one at twenty-nine. At seven percent, the early starter ends with roughly two hundred and forty thousand pounds. The late starter ends with roughly one hundred and seventy thousand. A four-year delay cost tens of thousands, from the same monthly amount.',
        diagram: {
          kind: 'compare',
          left: { title: 'Start at 25', items: ['£200/month', '≈ £240,000 at 7%'] },
          right: { title: 'Start at 29', items: ['£200/month', '≈ £170,000 at 7%'] },
        },
      },
      questions: [
        {
          id: 'ci-time-vs-rate.q1',
          type: 'multiple_choice',
          stem: 'Why can early money outweigh a larger total of later money?',
          options: [
            'Early money is taxed less',
            'Early money has more time to compound and double',
            'Later money earns a lower rate',
            'Early money is not affected by fees',
          ],
          answer: 1,
          explanation: 'More years of compounding means more doublings. Early money has the longest time to be multiplied again and again.',
        },
        {
          id: 'ci-time-vs-rate.q2',
          type: 'short_answer',
          stem: 'Why do small annual fees matter so much over a long horizon?',
          answer: 'they compound too',
          accept: ['they compound', 'fees compound', 'compounds against you', 'negative return', 'they act as a negative return', 'it reduces the base'],
          explanation: 'A fee is a negative return, and it compounds. Every year it is taken from a balance that would otherwise have grown.',
        },
      ],
      sources: [
        { label: 'Compound-interest comparisons at 6% and 8% over 40 years', note: 'Worked figures in the lesson.' },
      ],
    },
  ],
}
