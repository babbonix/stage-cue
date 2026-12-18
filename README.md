# Stage Cue

Stage Cue is a local web app for running consecutive lesson timers while keeping
stage-by-stage notes visible. Lessons can be created and edited in the browser and are stored
on disk under `lessons/`.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer
- A modern browser

There are no third-party npm dependencies, so there is nothing to install after cloning the
project.

## Setup and run

```bash
npm start
```

Then open <http://localhost:4173> in your browser.

To use a different port:

```bash
PORT=8080 npm start
```

The app must be served by the local server rather than opened directly as a file, because it
reads and writes lessons through the server API. If you change `server.js`, restart `npm start`.

### Storage layout

Personal lesson data is ignored by Git and is created automatically when you save a lesson:

```text
lessons/
  my-lesson-title/
    lesson.json      # lesson title and stage timings
    1.txt            # notes for stage 1
    2.txt            # notes for stage 2
    ...
```

`lesson.json` stores the lesson title and each stage's title, duration, and note filename.
Notes are plain text, so line breaks and blank lines are preserved.

## Using the web app

### Timer page

- Use the **Lesson** dropdown in the header to choose which lesson to view. The app remembers
  the last lesson you viewed and selects it automatically next time.
- **Start lesson** begins the countdown. Use **Pause** / **Resume** as needed.
- **Reset** asks for confirmation before returning every timer to its full duration and going
  back to the first stage.
- Click a stage header to collapse or expand its notes.
- **Edit lesson** opens the current lesson in the builder with its title, stages, timings,
  and notes prefilled.
- **Create new lesson** opens a blank builder for a new lesson.

### Lesson builder

- Enter a **Lesson title**. Titles are required and must be unique; the app shows an error and
  does not save if the title is missing or already used by another lesson.
- Press **+ Add stage** below the stage list to add a stage.
- For each stage, fill in:
  - **Stage name**
  - **Minutes**
  - **Seconds** (defaults to `0`)
  - **Notes** in the large multi-line textarea
- The header shows the current number of stages and the total minutes as you edit.
- Use **Remove** on a stage to delete it.
- **Save lesson** stays disabled until you make a change. Clicking it opens a confirmation
  dialog; the lesson is only written to disk after you confirm.
- After saving, the lesson is immediately available in the lesson dropdown on the timer page.

## Project files

- `index.html`, `app.js`, `styles.css` – timer page
- `editor.html`, `editor.js`, `editor.css` – lesson builder
- `server.js` – static file server plus lesson read/write API (`/api/lessons`)
- `lessons/` – local lesson and notes storage (Git-ignored except for `.gitkeep`)
