# Voice input on the add-task box

On desktop, the backlog's "New task" box (and the first-run box) has a mic button next to it. Tap it, speak, and the text appears in the box; check it, then tap Add. Nothing is saved until you tap Add. The button is hidden in browsers without speech recognition. If the mic is denied or nothing is heard, a message says so and no task is created. The dictation language (English or Español) is under Settings; it is stored on the device and defaults to the browser language. `/capture` uses the same setting.

## On a phone

There is no in-app mic on a phone: the mic in the New task box is hidden and there is no floating mic above "+". Opening the New task sheet puts the cursor in the title field and brings up the keyboard, so the keyboard's own dictation key is one tap away. A web page cannot open the keyboard in dictation mode, so auto-focus is as close as it gets. Phone means a viewport under 768px (`useIsPhone`).

`/capture` and the [Android widget](android-widget-voice-capture.md) are separate flows and are unchanged.

## Spaces

A `/capture` voice capture goes through the same queue as the add-task box, so it carries the space it was captured in. If that space was archived before an offline capture synced, the task lands in the default space and the sync status line says so. See [offline capture](offline-capture.md#spaces).
