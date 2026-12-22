package ly.com.wasl.ordercard

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
class OrderCardTest {
  private val context: Context get() = RuntimeEnvironment.getApplication()

  /** As expo-notifications builds it: big text, dismissed by a tap. */
  private fun plain(): Notification {
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("orders_quiet", "x", NotificationManager.IMPORTANCE_LOW))
    return Notification.Builder(context, "orders_quiet")
      .setSmallIcon(R.drawable.wasly_card_scooter)
      .setContentTitle("يصل الزبون حوالي 14:35")
      .setContentText("WS-1042 في الطريق.")
      .setStyle(Notification.BigTextStyle().bigText("WS-1042 في الطريق."))
      .setAutoCancel(true)
      .build()
  }
  private val onTheWay = JSONObject("""{"stage":"on_the_way","progress":0.62,"arrivesAt":"2026-12-22T12:35:00.000Z"}""")
  private val Notification.ongoing get() = flags and Notification.FLAG_ONGOING_EVENT != 0

  @Test
  @Config(sdk = [36])
  fun pinsTheCardOnAndroid16() {
    val n = OrderCard.draw(context, plain(), onTheWay)
    assertTrue(n.ongoing)
    assertEquals(0, n.flags and Notification.FLAG_AUTO_CANCEL)
    assertTrue(n.extras.getString(Notification.EXTRA_TEMPLATE)!!.endsWith("ProgressStyle"))
    assertEquals(75, n.extras.getInt(Notification.EXTRA_PROGRESS))
    assertTrue(n.extras.getBoolean("android.requestPromotedOngoing"))
    assertEquals("14:35", n.shortCriticalText)
    assertEquals("يصل الزبون حوالي 14:35", n.extras.getString(Notification.EXTRA_TITLE))
    // The rest of Android's published conditions for a Live Update. hasPromotableCharacteristics() is not used:
    // Robolectric has the first Android 16, whose check still asked for the coloured background that is now refused.
    assertFalse(n.extras.getBoolean(Notification.EXTRA_COLORIZED))
    assertNull(n.contentView)
    assertNull(n.bigContentView)
    assertNull(n.headsUpContentView)
    assertEquals(0, n.flags and Notification.FLAG_GROUP_SUMMARY)
    val asked = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions.orEmpty()
    assertTrue("android.permission.POST_PROMOTED_NOTIFICATIONS" in asked)
  }

  @Test
  @Config(sdk = [34])
  fun showsAProgressBarOnOlderPhones() {
    val n = OrderCard.draw(context, plain(), onTheWay)
    assertTrue(n.ongoing)
    assertEquals(75, n.extras.getInt(Notification.EXTRA_PROGRESS))
    assertEquals(100, n.extras.getInt(Notification.EXTRA_PROGRESS_MAX))
  }

  @Test
  @Config(sdk = [34, 36])
  fun worksWithoutProgressOrTime() {
    val n = OrderCard.draw(context, plain(), JSONObject("""{"stage":"to_pickup","progress":null,"arrivesAt":null}"""))
    assertEquals(12, n.extras.getInt(Notification.EXTRA_PROGRESS))
    assertNull(OrderCard.clock(JSONObject("""{"arrivesAt":null}""")))
  }

  @Test
  @Config(sdk = [36])
  fun endsAsANormalNotification() {
    for (stage in listOf("delivered", "not_delivered", "cancelled", "returned", "finding_driver")) {
      val p = plain()
      val n = OrderCard.draw(context, p, JSONObject("""{"stage":"$stage","progress":1,"arrivesAt":null}"""))
      assertSame(p, n)
      assertFalse(n.ongoing)
    }
  }
}
