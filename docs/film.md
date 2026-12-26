# Film: your logs as a short animated story

`film` turns the logs of one project into an animated page. One set of dots carries the whole story from the first picture to the last. Everything runs on your machine: no model is asked and nothing is sent.

## Make one

```
npx tracemill@beta film my-project
npx tracemill@beta film --demo
```

The command prints the full path of the page. Open it in a browser. From a clone, `bun cli/main.ts film ...` does the same. `--demo` uses made-up data, and the film says "Sample data".

| Option | What it does |
|---|---|
| `--about detours` | work that went off, until your correction put it back on plan. This is the default, and the one made for sharing |
| `--about mistakes` | steps that failed in 2 or more tasks, and what the failed steps took. More for yourself than for sharing. Used when there are no detours |
| `--about tokens` | how much of what the model wrote is traced to a proven result, how much has no proof, and how much is known to be waste |
| `--since 2026-12-01`, `--until 2026-12-31` | only these days, both included |
| `--captions off` | leaves out every text taken from what you typed |
| `--out film.html` | where the page goes |

A scene with nothing measured is left out. It is never drawn as 0. When there is too little for a film, the command says so and names what would work.

All films count tasks the same way: tasks in which the agent did something, with the copied start of a resumed session counted once. So this number can be lower than on other pages of the report.

In a film about detours, the line under the work is the **context**: how much text the model reads again at each step, which grows as a session goes on and falls when it is cut.

## What counts as a detour

A detour starts at the request that was being worked on. It goes on past your correction, such as "no, the button goes on the left" or "you didn't use the saved colours", until work is back on plan: your next prompt that is not a correction, or the end of that task when none follows. So it has two parts, the work before the correction and the repair after it. Several corrections in a row are one detour.

- Time leaves out waiting for you, and silences over 5 minutes.
- Only corrections in English, in common words, are found. The real number can be higher.
- When your correction also asked for something new, that work is in the repair part too. The log does not keep them apart.
- When the repair only starts after you say "go", that work is not in the detour.
- Now and then a "no" that only answers a question is counted. Look at the captions, and take a wrong one out with `--init`.
- Not all work inside a detour was wasted.
- Money is not measured.

## Before you share it

Captions are your own words from the log. Known key shapes are removed and the text is cut short, but names and private topics can still be in there. The command tells you how many such texts the film shows. Read them, or use `--captions off`.

A saved story lists your words in `logText`. With `--captions off`, every caption goes, and so does each field in which 3 or more words in a row are from that list, in capitals or not. Such a field gets a neutral text, and the command names it. A field that shares fewer words stays, and the command names it too: read it.

Do not empty `logText`. Without it the command cannot tell which texts are yours, so only the captions and what repeats them are taken out, and it says so. Words that you type into a story yourself are not in the list either. The list is never written to the page, but it is in the story file, so do not share that file.

In a film about tokens, a goal has the name you gave it, or the name of its branch. Any other goal is "Goal 1", "Goal 2". The command shows the first words of the prompt it started with, so that you can name it in the story file.

## Change the story

```
npx tracemill@beta film my-project --init story.json
npx tracemill@beta film --story story.json
```

`--init` writes the story and never replaces a file that is there. Edit the headings, take out scenes or change their order, then play it. When something is wrong in the file, or a field is misspelt, the message names it. A mistake in the JSON is named with its line and column.

To take a detour out, change four things, so that the film still agrees with itself:

1. In the `path` scene, delete its entry in `rows`.
2. In the `count` scene, delete its number from `sizes`, take 1 off `total`, and change `figure`.
3. In the `grid` scene, take its minutes off `amount`, and change `figure`.
4. In the `field` scene, set `part` to the same minutes, and change `figure`. The tokens scene still holds the tokens of that detour: change it or delete it.

When the numbers no longer agree, the command says where. The film plays all the same.

## Make one about anything

A story is a plain file, so it can be about something other than logs. Set `source` to `own`. This is a full small story:

```json
{
  "v": 1,
  "title": "A week of tea",
  "source": "own",
  "covers": "Monday to Sunday, counted by hand.",
  "period": "One week in May",
  "colors": { "accent": "#8a5a2b" },
  "scenes": [
    {
      "kind": "count",
      "heading": "Seven days of tea",
      "unit": "1 circle = 1 day, 1 dot = 1 cup",
      "total": 7,
      "sizes": [4, 3, 5, 2, 6],
      "figure": { "value": "20 cups", "sub": "on 5 days, 2 not counted" }
    },
    {
      "kind": "split",
      "heading": "What was in them",
      "parts": [
        { "label": "Black", "percent": 60, "tone": "neutral" },
        { "label": "Green", "percent": 40, "tone": "good" }
      ]
    },
    {
      "kind": "field",
      "heading": "Tea inside all drinks",
      "part": { "low": 20 },
      "whole": 48,
      "noun": "cups"
    }
  ]
}
```

| Scene | Shows | Needs |
|---|---|---|
| `path` | lines of work that leave the line and come back | `rows`, each with `label`, `minutes`, `context` (a list of sizes, or `[]`), `from` and `to` (0 to 1) |
| `count` | one circle for each case; those with a size are filled | `total`, `sizes` |
| `grid` | a square of dots | `amount`, `noun` |
| `split` | 100 dots in named shares | `parts` that add up to 100 |
| `columns` | amounts side by side | `columns`, each with `label`, `amount`, `text`; a `noun` says what they are, such as "cups" |
| `field` | a part inside its whole | `part`, `whole`, `noun` |

An amount is `{ "low": 20 }`, or `{ "low": 20, "high": 30 }` when 20 is known and 30 is possible; what lies between is drawn as not known. Every scene needs a `heading`, and can have a `unit`, one `figure` and a `hold` in seconds. Without `hold`, a finished scene stays 1.5 to 4 seconds, longer when it has more words, and a film of up to six scenes is kept to about 45 seconds. A share in `split` needs a `tone`, and a column can have one: `good` (green), `bad` (red), `accent` (blue) or `neutral` (sand). In a story of your own, what has no tone is drawn in the accent colour. `colors` changes a colour for the whole film. 
- `covers` stands under the player on the page, never on the film.
- `period` is one line, such as "15 to 23 December, 68 tasks". With it, the film opens with the title and this line, and ends with them.
- `opening`, in a `path` scene, gives the headings while the first line is told slowly: `start`, `marker`, `leave`, `away`, `drop` and `back`, each with a `heading`. Leave out any you do not need.

Compare like with like: a part and its whole should cover the same days and the same kind of work.

## Save the video

The page has a **Save video** button. To save it from the terminal, you need Chrome and ffmpeg:

```
npx tracemill@beta film my-project --video film.mp4
npx tracemill@beta film --story story.json --video film.mp4 --gif
```

Saving takes about a minute, longer with a GIF, and shows how far it is. Ctrl+C stops it and leaves no half video behind; the page stays.

`--gif` also writes a GIF next to the video. When Chrome or ffmpeg is missing, the command says so, and the page is still written.
