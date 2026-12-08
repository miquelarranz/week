# Voice input on the add-task box

The backlog's "New task" box (and the first-run box) has a mic button next to it. Tap it, speak, and the text appears in the box; check it, then tap Add. Nothing is saved until you tap Add. The button is hidden in browsers without speech recognition. If the mic is denied or nothing is heard, a message says so and no task is created. The dictation language (English or Español) is under Settings; it is stored on the device and defaults to the browser language. `/capture` uses the same setting.

## One-tap dictation on a phone

On a phone, a round mic button sits above the "+" button on every view. Tap it, speak, tap it again (or just stop talking): the words are saved straight away as a new backlog task (default quadrant, no planned day), with no sheet to open. While it listens, the button becomes a stop square and a line above it shows "Listening…" with the words so far. A short "Added: ..." message with an Undo button follows for five seconds; Undo removes the task again.

It saves through the same path as `/capture`, so it works offline too: the task is kept on the device ("Saved on this device"), syncs later without duplicates, and Undo discards it if it has not synced yet.

If something goes wrong nothing is lost:

- Microphone denied or no speech recognition in the browser: a message says so; the "+" sheet still works.
- Nothing heard: nothing is saved and it says "Didn't catch that."
- Recognition breaks half way: the capture sheet opens with what was heard.
- The save fails: the capture sheet opens with the text and the error.
- Leaving the page or hiding the app stops the microphone. Transcripts are cut at 200 characters.

It uses the dictation language from Settings. Desktop is unchanged.

## Spaces

A voice capture goes through the same queue as the add-task box, so it carries the space it was captured in. If that space was archived before an offline capture synced, the task lands in the default space and the sync status line says so. See [offline capture](offline-capture.md#spaces).
