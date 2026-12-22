package ly.com.wasl.ordercard

import android.app.Notification
import android.content.Context
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.Instant
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToInt

/** Turns the finished notification into the order's card. The text is the server's; only the drawing changes. */
object OrderCard {
  /** A card nobody updates any more (a phone long without a signal) goes away by itself. */
  private const val KEEP_MS = 2 * 60 * 60 * 1000L
  private const val BRAND = 0xFF3E5C0A.toInt()
  private const val STEPS = 100
  /** The bar runs from the driver's start, past the shop here, to the customer. */
  private const val SHOP_AT = 35

  /** Where the driver is on the bar; null once nobody is on the way. The server's progress is the trip from the shop. */
  private fun place(live: JSONObject): Int? = when (live.optString("stage")) {
    "to_pickup" -> 12
    "at_shop" -> SHOP_AT
    "on_the_way" -> SHOP_AT + ((if (live.isNull("progress")) 0.0 else live.optDouble("progress", 0.0)).coerceIn(0.0, 1.0) * (STEPS - SHOP_AT)).roundToInt()
    "arrived" -> 97
    else -> null
  }

  fun draw(context: Context, plain: Notification, live: JSONObject): Notification {
    // Delivered, returned, cancelled or without a driver: a normal notification takes the card's place.
    val progress = place(live) ?: return plain

    val builder = Notification.Builder.recoverBuilder(context, plain)
      .setOngoing(true)
      // A tap opens the order and leaves the card where it is.
      .setAutoCancel(false)
      .setCategory(if (Build.VERSION.SDK_INT >= 31) Notification.CATEGORY_NAVIGATION else Notification.CATEGORY_PROGRESS)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
    if (Build.VERSION.SDK_INT >= 26) builder.setTimeoutAfter(KEEP_MS)
    if (Build.VERSION.SDK_INT >= 36) pin(context, builder, progress, live) else builder.setProgress(STEPS, progress, false)
    return builder.build()
  }

  /** Android 16's Live Update: on the lock screen, at the top of the list, and a chip with the arrival time. */
  @RequiresApi(36)
  private fun pin(context: Context, builder: Notification.Builder, progress: Int, live: JSONObject) {
    val style = Notification.ProgressStyle()
      .setStyledByProgress(true)
      .setProgress(progress)
      .setProgressTrackerIcon(Icon.createWithResource(context, R.drawable.wasly_card_scooter))
      .setProgressSegments(
        listOf(
          Notification.ProgressStyle.Segment(SHOP_AT).setColor(BRAND),
          Notification.ProgressStyle.Segment(STEPS - SHOP_AT).setColor(BRAND),
        ),
      )
      .setProgressPoints(listOf(Notification.ProgressStyle.Point(SHOP_AT).setColor(BRAND)))
    builder.setStyle(style)
    // A coloured background would stop Android from pinning it.
    builder.setColorized(false)
    builder.extras.putBoolean(NotificationCompat.EXTRA_REQUEST_PROMOTED_ONGOING, true)
    clock(live)?.let { builder.setShortCriticalText(it) }
  }

  /** The arrival time as Tripoli's clock, e.g. 14:35. */
  internal fun clock(live: JSONObject): String? {
    if (live.isNull("arrivesAt") || Build.VERSION.SDK_INT < 26) return null
    val at = runCatching { Instant.parse(live.getString("arrivesAt")) }.getOrNull() ?: return null
    return SimpleDateFormat("HH:mm", Locale.US).apply { timeZone = TimeZone.getTimeZone("Africa/Tripoli") }.format(Date(at.toEpochMilli()))
  }
}
