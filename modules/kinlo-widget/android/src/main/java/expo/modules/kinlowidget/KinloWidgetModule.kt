package expo.modules.kinlowidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Bridge from JavaScript to the home-screen widget (KinloWidgetProvider, written
 * by plugins/withKinloWidget.js). It stores one small JSON string and asks the
 * widget to redraw. The string holds whole-rupee budget numbers only (see
 * lib/widgetPayload.ts). It is never logged and never sent anywhere.
 */
class KinloWidgetModule : Module() {
  private val context get() = appContext.reactContext ?: throw IllegalStateException("No context")

  override fun definition() = ModuleDefinition {
    Name("KinloWidget")

    // json = null removes the stored numbers (sign-out).
    Function("setBudget") { json: String? ->
      val prefs = context.getSharedPreferences("kinlo_widget", Context.MODE_PRIVATE)
      prefs.edit().apply {
        if (json == null) remove("budget") else putString("budget", json)
      }.apply()
      refreshWidgets()
    }
  }

  private fun refreshWidgets() {
    val component = ComponentName(context.packageName, context.packageName + ".KinloWidgetProvider")
    val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(component)
    if (ids.isEmpty()) return
    val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
      this.component = component
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
    }
    context.sendBroadcast(intent)
  }
}
