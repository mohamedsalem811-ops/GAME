# Order card (Android)

Draws the order notification as a live card: progress from the shop to the customer, pinned on the
lock screen while a driver is on the way. On Android 16 it is a Live Update (`ProgressStyle`, promoted);
on older phones it is the same notification with a progress bar.

It adds nothing to how notifications arrive. `expo-notifications` lets an app put its own receiver in
front of its default one; this one only changes how a notification that carries `data.live` is drawn.
The server sends `live` to phones that registered with `orderCard: 'live'`, which the app does when
this module is in the build.
