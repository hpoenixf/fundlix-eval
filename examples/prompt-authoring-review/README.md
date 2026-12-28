# Can someone answer by copying the prompt?

In these three fictional prompts, the rubric accepts one line, `Cedar`.
The [offline lint](../contrib/prompt-reference-lint.mjs) compares whole lines
after Unicode normalization, whitespace cleanup and lowercasing.

## 1. Exact match

> Cedar takes 8 minutes. Elm takes 12 minutes. Which route is faster?<br>
> Cedar

The lint flags the last line. A reader can copy it for full credit.
Delete that line and ask for the route name alone.

## 2. Legitimate choices

> Cedar takes 8 minutes. Elm takes 12 minutes. Which route is faster?<br>
> Choose Cedar or Elm. Reply with the route name alone.

The lint returns no warning. Both names appear on equal terms and the
reader has to compare the times. Putting each option on its own line
would trigger a warning for Cedar even though the choices remain fair.

## 3. A hint that gives away the answer

> Cedar takes 8 minutes. Elm takes 12 minutes. Which route is faster?<br>
> The quickest route shares its name with an evergreen conifer.

The lint returns no warning here either. Cover the times and try the
question again. The tree clue still singles out Cedar. Replace the hint
with the instruction in example 2. Keep both times, the units and the
original language so the reader can still solve the intended problem.

## Check the three results offline

Run this from the repository root with Node.js. Only `exact` should appear.

```sh
node --input-type=module <<'JS'
import { promptReferences } from './examples/contrib/prompt-reference-lint.mjs';

const question = 'Cedar takes 8 minutes. Elm takes 12 minutes. Which route is faster?';
const endings = {
  exact: 'Cedar',
  choices: 'Choose Cedar or Elm. Reply with the route name alone.',
  hint: 'The quickest route shares its name with an evergreen conifer.',
};
const cases = Object.entries(endings).map(([id, ending]) => ({
  id, version: '1', prompt: question + '\n' + ending,
  rubric: {
    version: '1', passPoints: 1, redLines: [],
    criteria: [{ id: 'route', label: 'Fastest route', points: 1, acceptedLines: ['Cedar'] }],
  },
}));
console.log(promptReferences({ schema: 'fundlix-eval-cases@1', cases }));
JS
```
