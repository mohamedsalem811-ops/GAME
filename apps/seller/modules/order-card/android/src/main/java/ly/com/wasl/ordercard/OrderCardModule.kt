package ly.com.wasl.ordercard

import android.app.NotificationManager
import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Its presence tells the app that this build draws live cards. */
class OrderCardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WaslyOrderCard")

    /** Android 16's pinned card is allowed for this app; false on older phones, which get a progress bar. */
    Function("canPin") {
      val manager = appContext.reactContext?.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      Build.VERSION.SDK_INT >= 36 && manager?.canPostPromotedNotifications() == true
    }
  }
}
