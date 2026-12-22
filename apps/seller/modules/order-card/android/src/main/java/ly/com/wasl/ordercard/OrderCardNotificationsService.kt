package ly.com.wasl.ordercard

import android.content.Context
import android.util.Log
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import expo.modules.notifications.service.interfaces.PresentationDelegate

/** expo-notifications' receiver, with one change: a notification that carries `live` is drawn as the order card. */
class OrderCardNotificationsService : NotificationsService() {
  override fun getPresentationDelegate(context: Context): PresentationDelegate = OrderCardPresentationDelegate(context)
}

class OrderCardPresentationDelegate(context: Context) : ExpoPresentationDelegate(context) {
  override suspend fun createNotification(notification: Notification, notificationBehavior: NotificationBehaviorRecord?): android.app.Notification {
    // Tap, icon, sound and replacing the older card all stay as expo-notifications made them.
    val plain = super.createNotification(notification, notificationBehavior)
    val live = notification.notificationRequest.content.body?.optJSONObject("live") ?: return plain
    return runCatching { OrderCard.draw(context, plain, live) }
      .onFailure { Log.w("WaslyOrderCard", "Shown as a normal notification", it) }
      .getOrDefault(plain)
  }
}
