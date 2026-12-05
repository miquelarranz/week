# Capture shortcut on the Pixel

`/capture` is a page with a large mic button (browser speech recognition) and a text field as fallback. Each task is created with the defaults: quadrant Do, no date, so it lands in the backlog.

1. In Chrome on the Pixel, open the production URL over HTTPS and sign in.
2. Menu, "Install app" (or "Add to Home screen").
3. Long-press the installed Week icon and drag the "Capture" shortcut to the home screen. It opens `/capture` directly.
4. Tap the shortcut, tap the mic, speak. The task is saved when you stop talking.

If the microphone is denied, allow it under Chrome's site settings. Without speech support or a connection for it, type in the field. If the API is unreachable the text stays in the field so you can retry.

For a home-screen widget that records speech and posts it to the API with a capture-only token, see [Android widget voice capture](android-widget-voice-capture.md).
