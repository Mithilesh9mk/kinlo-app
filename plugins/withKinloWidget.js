/**
 * Android home-screen widget: a launcher card that adapts to its size.
 *
 *   Split  -> kinlo://expense/amount        (friend or circle expense)
 *   Scan   -> kinlo://finance?action=scan   (personal: pick a screenshot to scan)
 *   Manual -> kinlo://finance?action=manual (personal: type it in)
 *   Budget -> kinlo://budget                (tall layout only, see below)
 *
 * Four layouts (RemoteViews XML), chosen by size:
 *   mini  < 180dp wide (any height): three icon-only buttons
 *   row   180-320dp:    icon over label
 *   wide  >= 320dp:     icon beside label
 *   tall  >= 180dp wide and >= 110dp high: budget left this month, then one row
 *         of Split (with label), Scan and Manual (icons)
 * The thresholds live in KinloWidgetProvider.layoutFor() below and are mirrored,
 * with tests, in lib/widgetLayout.ts. Keep the two in step.
 *
 * It is deliberately a plain native AppWidgetProvider (RemoteViews + deep
 * links) rather than a JS-rendered widget: there is no headless JS to keep
 * alive. The only data is the budget line on the tall layout, which JS pushes
 * through modules/kinlo-widget (SharedPreferences "kinlo_widget"/"budget") each
 * time the numbers change. Every button opens the app through the existing
 * `kinlo` scheme, so all auth/onboarding gating stays in app/_layout.tsx.
 *
 * Adding this changes native code, so it ships only with a new build, not as
 * an OTA.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withAndroidManifest, withStringsXml, AndroidConfig } = require('@expo/config-plugins');

const WIDGET_CLASS = 'KinloWidgetProvider';

const NS = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const xml = (s) => `<?xml version="1.0" encoding="utf-8"?>\n${s}`;

// Every layout root is the system "background" view (Android 12 launch
// animation) with the rounded bg drawable.
const root = (orientation, padding, children) => xml(`<LinearLayout ${NS}
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="${orientation}"
    ${padding}
    android:background="@drawable/kinlo_widget_bg">
${children}</LinearLayout>
`);

const LABEL_COMMON = `            android:maxLines="1"
            android:ellipsize="end"
            android:textColor="#FFFFFF"
            android:textStyle="bold"`;

// Icon over label (row) or icon only (mini, label omitted). Weighted across the
// row, at least 44dp tall.
const stackedCell = (id, icon, label, showLabel, iconSize) => `
    <LinearLayout
        android:id="@+id/kinlo_widget_${id}"
        android:layout_width="0dp"
        android:layout_height="match_parent"
        android:minHeight="44dp"
        android:layout_weight="1"
        android:layout_marginStart="3dp"
        android:layout_marginEnd="3dp"
        android:orientation="vertical"
        android:gravity="center"
        android:contentDescription="@string/kinlo_widget_cd_${id}"
        android:background="@drawable/kinlo_widget_cell">
        <ImageView
            android:layout_width="${iconSize}dp"
            android:layout_height="${iconSize}dp"
            android:importantForAccessibility="no"
            android:src="@drawable/${icon}" />${
  showLabel
    ? `
        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="2dp"
            android:text="@string/kinlo_widget_${label}"
${LABEL_COMMON}
            android:textSize="12sp" />`
    : ''
}
    </LinearLayout>
`;

// Icon left of label.
const inlineCell = (id, icon, label, opts = {}) => {
  const { weight = true, weightValue = 1, filled = false, size = 24, textSize = 13, height = 'match_parent', padH = 8, iconGap = 8, extra = '' } = opts;
  const color = filled ? '#004C22' : '#FFFFFF';
  return `
    <LinearLayout
        android:id="@+id/kinlo_widget_${id}"
        android:layout_width="${weight ? '0dp' : 'match_parent'}"
        android:layout_height="${height}"
        android:minHeight="44dp"${weight ? `\n        android:layout_weight="${weightValue}"` : ''}${extra}
        android:orientation="horizontal"
        android:gravity="center"
        android:paddingStart="${padH}dp"
        android:paddingEnd="${padH}dp"
        android:contentDescription="@string/kinlo_widget_cd_${id}"
        android:background="@drawable/${filled ? 'kinlo_widget_cell_filled' : 'kinlo_widget_cell'}">
        <ImageView
            android:layout_width="${size}dp"
            android:layout_height="${size}dp"
            android:importantForAccessibility="no"${filled ? '\n            android:tint="#004C22"' : ''}
            android:src="@drawable/${icon}" />
        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginStart="${iconGap}dp"
            android:text="@string/kinlo_widget_${label}"
            android:maxLines="1"
            android:ellipsize="end"
            android:textColor="${color}"
            android:textStyle="bold"
            android:textSize="${textSize}sp" />
    </LinearLayout>
`;
};

// Vertical padding is 3dp so a 50dp-tall widget still leaves 44dp for the buttons.
const SHORT_PAD = 'android:paddingTop="3dp"\n    android:paddingBottom="3dp"\n    android:paddingStart="3dp"\n    android:paddingEnd="3dp"';

const LAYOUT_MINI = root(
  'horizontal',
  SHORT_PAD,
  stackedCell('split', 'kinlo_widget_ic_split', 'split', false, 28) +
    stackedCell('scan', 'kinlo_widget_ic_scan', 'scan', false, 28) +
    stackedCell('manual', 'kinlo_widget_ic_manual', 'manual', false, 28)
);

const LAYOUT_ROW = root(
  'horizontal',
  SHORT_PAD,
  stackedCell('split', 'kinlo_widget_ic_split', 'split', true, 24) +
    stackedCell('scan', 'kinlo_widget_ic_scan', 'scan', true, 24) +
    stackedCell('manual', 'kinlo_widget_ic_manual', 'manual', true, 24)
);

const LAYOUT_WIDE = root(
  'horizontal',
  SHORT_PAD,
  ['split', 'scan', 'manual']
    .map((id) =>
      inlineCell(id, `kinlo_widget_ic_${id}`, id, {
        padH: 4,
        iconGap: 6,
        size: 22,
        extra: '\n        android:layout_marginStart="2dp"\n        android:layout_marginEnd="2dp"',
      })
    )
    .join('')
);

// Tall: budget area on top, then ONE 44dp row of buttons. Arithmetic at 110dp:
// 6 + 6 padding + 4 gap + 44 buttons = 60dp fixed, leaving 50dp for the budget text
// (18sp line ~24dp + 12sp line ~16dp = 40dp). The widget is at least 180dp wide, so
// Split (weight 2) keeps its label and Scan and Manual (weight 1) are icon only;
// their contentDescription still names them.
const LAYOUT_TALL = root(
  'vertical',
  'android:padding="6dp"',
  `
    <LinearLayout
        android:id="@+id/kinlo_widget_budget"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:minHeight="40dp"
        android:orientation="vertical"
        android:gravity="center_vertical"
        android:paddingStart="8dp"
        android:paddingEnd="8dp">
        <TextView
            android:id="@+id/kinlo_widget_budget_main"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:maxLines="1"
            android:ellipsize="end"
            android:textColor="#FFFFFF"
            android:textStyle="bold"
            android:textSize="18sp" />
        <TextView
            android:id="@+id/kinlo_widget_budget_sub"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:maxLines="1"
            android:ellipsize="end"
            android:textColor="#CCA6F4B5"
            android:textSize="12sp" />
    </LinearLayout>
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="44dp"
        android:layout_marginTop="4dp"
        android:orientation="horizontal">` +
    inlineCell('split', 'kinlo_widget_ic_split', 'split', {
      weightValue: 2,
      filled: true,
      size: 20,
      textSize: 14,
      padH: 6,
      iconGap: 6,
      extra: '\n        android:layout_marginEnd="3dp"',
    }) +
    stackedCell('scan', 'kinlo_widget_ic_scan', 'scan', false, 24) +
    stackedCell('manual', 'kinlo_widget_ic_manual', 'manual', false, 24) +
    `    </LinearLayout>
`
);

const INFO = xml(`<appwidget-provider ${NS}
    android:minWidth="250dp"
    android:minHeight="70dp"
    android:minResizeWidth="110dp"
    android:minResizeHeight="50dp"
    android:maxResizeHeight="220dp"
    android:targetCellWidth="4"
    android:targetCellHeight="1"
    android:updatePeriodMillis="0"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen"
    android:initialLayout="@layout/kinlo_widget_row"
    android:previewLayout="@layout/kinlo_widget_row"
    android:description="@string/kinlo_widget_description" />
`);

const shape = (color, radius) => xml(`<shape ${NS} android:shape="rectangle">
    <solid android:color="${color}" />
    <corners android:radius="${radius}" />
</shape>
`);

// Fallback radii 24dp / 18dp; Android 12+ uses the launcher's own radii.
const BG = shape('#004C22', '24dp');
const BG_V31 = shape('#004C22', '@android:dimen/system_app_widget_background_radius');
const CELL = shape('#26FFFFFF', '18dp');
const CELL_V31 = shape('#26FFFFFF', '@android:dimen/system_app_widget_inner_radius');
const CELL_FILLED = shape('#A6F4B5', '18dp');
const CELL_FILLED_V31 = shape('#A6F4B5', '@android:dimen/system_app_widget_inner_radius');

const icon = (pathData, evenOdd) => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#A6F4B5"${evenOdd ? '\n        android:fillType="evenOdd"' : ''}
        android:pathData="${pathData}" />
</vector>
`;

// Material "group", "photo_camera" and "edit" glyphs.
const IC_SPLIT = icon(
  'M16,11c1.66,0 2.99,-1.34 2.99,-3S17.66,5 16,5c-1.66,0 -3,1.34 -3,3s1.34,3 3,3zM8,11c1.66,0 2.99,-1.34 2.99,-3S9.66,5 8,5C6.34,5 5,6.34 5,8s1.34,3 3,3zM8,13c-2.33,0 -7,1.17 -7,3.5V19h14v-2.5c0,-2.33 -4.67,-3.5 -7,-3.5zM16,13c-0.29,0 -0.62,0.02 -0.97,0.05 1.16,0.84 1.97,1.97 1.97,3.45V19h6v-2.5c0,-2.33 -4.67,-3.5 -7,-3.5z'
);
const IC_SCAN = icon(
  'M9,2L7.17,4H4c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2V6c0,-1.1 -0.9,-2 -2,-2h-3.17L15,2H9zM12,17c-2.76,0 -5,-2.24 -5,-5s2.24,-5 5,-5 5,2.24 5,5 -2.24,5 -5,5zM12,9a3,3 0 1,0 0.001,0z',
  true
);
const IC_MANUAL = icon(
  'M3,17.25V21h3.75L17.81,9.94l-3.75,-3.75L3,17.25zM20.71,7.04c0.39,-0.39 0.39,-1.02 0,-1.41l-2.34,-2.34c-0.39,-0.39 -1.02,-0.39 -1.41,0l-1.83,1.83 3.75,3.75 1.83,-1.83z'
);

const provider = (pkg) => `package ${pkg}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.res.Configuration
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * Home-screen launcher card (see plugins/withKinloWidget.js). Each button fires
 * a kinlo:// deep link at the app (handled by expo-router).
 *
 * LAYOUT CHOICE. The buckets are chosen in layoutFor(). The same thresholds are
 * mirrored, with tests, in lib/widgetLayout.ts (widgetLayoutFor): change both.
 *
 * Android 12+ (API 31): we hand the system a map of SizeF to RemoteViews and it
 * picks the entry that fits the widget's current size (the largest entry, by
 * area, whose width and height are both no bigger than the widget's). The key
 * is therefore the MINIMUM size a layout needs: mini (110,50), row (180,50),
 * wide (320,50), tall (180,110).
 * Android 8 to 11: onUpdate and onAppWidgetOptionsChanged read the size and call
 * layoutFor().
 *
 * BUDGET. The tall layout's top area reads the JSON that modules/kinlo-widget
 * stores in SharedPreferences "kinlo_widget" / "budget" (shape: lib/widgetPayload.ts).
 */
class ${WIDGET_CLASS} : AppWidgetProvider() {
    enum class Kind { MINI, ROW, WIDE, TALL }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            update(context, appWidgetManager, appWidgetId, appWidgetManager.getAppWidgetOptions(appWidgetId))
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        // Android 12+ resizes by itself from the responsive map; older versions need a redraw.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            update(context, appWidgetManager, appWidgetId, newOptions)
        }
    }

    private fun update(context: Context, manager: AppWidgetManager, appWidgetId: Int, options: Bundle?) {
        val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Mirrors layoutFor(): the key is the minimum size a layout needs.
            // The system takes the largest-area entry that fits, e.g. 340x120
            // gets tall (19800) over wide (16000), 250x110 gets tall over row.
            RemoteViews(
                mapOf(
                    SizeF(110f, 50f) to build(context, Kind.MINI),
                    SizeF(180f, 50f) to build(context, Kind.ROW),
                    SizeF(320f, 50f) to build(context, Kind.WIDE),
                    SizeF(180f, 110f) to build(context, Kind.TALL)
                )
            )
        } else {
            // Portrait: the widget is MIN_WIDTH wide and MAX_HEIGHT tall.
            // Landscape: MAX_WIDTH wide and MIN_HEIGHT tall.
            val portrait = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
            val widthKey = if (portrait) AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH
            val heightKey = if (portrait) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
            val width = options?.getInt(widthKey, 250) ?: 250
            val height = options?.getInt(heightKey, 70) ?: 70
            build(context, layoutFor(width, height))
        }
        manager.updateAppWidget(appWidgetId, views)
    }

    private fun build(context: Context, kind: Kind): RemoteViews {
        val layout = when (kind) {
            Kind.MINI -> R.layout.kinlo_widget_mini
            Kind.ROW -> R.layout.kinlo_widget_row
            Kind.WIDE -> R.layout.kinlo_widget_wide
            Kind.TALL -> R.layout.kinlo_widget_tall
        }
        val views = RemoteViews(context.packageName, layout)
        // Every layout has these three ids (the budget ids exist in tall only and are
        // bound only for it). Request codes are unique per action: 1 to 3 buttons, 4 budget, 5 setup.
        views.setOnClickPendingIntent(R.id.kinlo_widget_split, link(context, 1, "kinlo://expense/amount"))
        views.setOnClickPendingIntent(R.id.kinlo_widget_scan, link(context, 2, "kinlo://finance?action=scan"))
        views.setOnClickPendingIntent(R.id.kinlo_widget_manual, link(context, 3, "kinlo://finance?action=manual"))
        if (kind == Kind.TALL) bindBudget(context, views)
        return views
    }

    private fun link(context: Context, requestCode: Int, uri: String): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
            setPackage(context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    // ---- Budget area (tall layout only) -------------------------------------

    private class BudgetLine(val main: String, val mainSp: Float, val sub: String?, val uri: String, val setup: Boolean = false)

    private fun bindBudget(context: Context, views: RemoteViews) {
        val line = budgetLine(context)
        views.setTextViewText(R.id.kinlo_widget_budget_main, line.main)
        views.setTextViewTextSize(R.id.kinlo_widget_budget_main, TypedValue.COMPLEX_UNIT_SP, line.mainSp)
        if (line.sub == null) {
            views.setViewVisibility(R.id.kinlo_widget_budget_sub, View.GONE)
        } else {
            views.setViewVisibility(R.id.kinlo_widget_budget_sub, View.VISIBLE)
            views.setTextViewText(R.id.kinlo_widget_budget_sub, line.sub)
        }
        views.setContentDescription(
            R.id.kinlo_widget_budget,
            if (line.sub == null) line.main else line.main + ". " + line.sub
        )
        views.setOnClickPendingIntent(R.id.kinlo_widget_budget, link(context, if (line.setup) 5 else 4, line.uri))
    }

    private fun budgetLine(context: Context): BudgetLine {
        val setup = BudgetLine("Set a monthly budget", 16f, "See what's left at a glance", "kinlo://budget/setup", true)
        val stored: String? = try {
            context.getSharedPreferences("kinlo_widget", Context.MODE_PRIVATE).getString("budget", null)
        } catch (e: Exception) {
            null
        }
        val json = stored ?: return setup
        return try {
            val o = JSONObject(json)
            when (o.optString("state")) {
                "ok", "over" -> {
                    // Same IST day number as istDayNumber() in lib/budget.ts.
                    val today = istDay(System.currentTimeMillis())
                    val writtenDay = istDay(o.optLong("writtenAt", 0L))
                    if (today > o.optLong("periodEndDay", 0L)) {
                        BudgetLine("Open Kinlo to update your budget", 14f, null, "kinlo://budget")
                    } else if (o.optString("state") == "over") {
                        BudgetLine(rupees(o.optLong("overBy")) + " over this month", 18f, if (writtenDay != today) "Open Kinlo for today's amount" else "Resets next period", "kinlo://budget")
                    } else {
                        // The daily figure is only true on the day it was written.
                        val sub = if (writtenDay != today) "Open Kinlo for today's amount"
                        else if (o.optBoolean("todayDone")) "Today's done"
                        else rupees(o.optLong("leftToday")) + " left today"
                        BudgetLine(rupees(o.optLong("leftMonth")) + " left this month", 18f, sub, "kinlo://budget")
                    }
                }
                else -> setup
            }
        } catch (e: Exception) {
            setup
        }
    }

    private fun istDay(millis: Long): Long = Math.floorDiv(millis + 19_800_000L, 86_400_000L)

    // Indian grouping, whole rupees: 1234567 -> "₹12,34,567". Mirrors formatINR(n, { decimals: 0 }).
    private fun rupees(amount: Long): String {
        val digits = Math.abs(amount).toString()
        if (digits.length <= 3) return "₹" + digits
        val head = digits.substring(0, digits.length - 3).reversed().chunked(2).joinToString(",").reversed()
        return "₹" + head + "," + digits.substring(digits.length - 3)
    }

    companion object {
        // Keep in step with lib/widgetLayout.ts. Sizes in dp.
        private const val TALL_MIN_HEIGHT_DP = 110
        private const val TALL_MIN_WIDTH_DP = 180
        private const val ROW_MIN_WIDTH_DP = 180
        private const val WIDE_MIN_WIDTH_DP = 320

        fun layoutFor(widthDp: Int, heightDp: Int): Kind = when {
            heightDp >= TALL_MIN_HEIGHT_DP && widthDp >= TALL_MIN_WIDTH_DP -> Kind.TALL
            widthDp < ROW_MIN_WIDTH_DP -> Kind.MINI
            widthDp < WIDE_MIN_WIDTH_DP -> Kind.ROW
            else -> Kind.WIDE
        }
    }
}
`;

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

module.exports = function withKinloWidget(config) {
  const pkg = config.android && config.android.package;
  if (!pkg) throw new Error('withKinloWidget: expo.android.package must be set');

  config = withDangerousMod(config, [
    'android',
    (cfg) => {
      const main = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main');
      const layouts = { mini: LAYOUT_MINI, row: LAYOUT_ROW, wide: LAYOUT_WIDE, tall: LAYOUT_TALL };
      for (const [name, contents] of Object.entries(layouts)) {
        write(path.join(main, 'res', 'layout', `kinlo_widget_${name}.xml`), contents);
      }
      write(path.join(main, 'res', 'xml', 'kinlo_widget_info.xml'), INFO);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_bg.xml'), BG);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_cell.xml'), CELL);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_cell_filled.xml'), CELL_FILLED);
      write(path.join(main, 'res', 'drawable-v31', 'kinlo_widget_bg.xml'), BG_V31);
      write(path.join(main, 'res', 'drawable-v31', 'kinlo_widget_cell.xml'), CELL_V31);
      write(path.join(main, 'res', 'drawable-v31', 'kinlo_widget_cell_filled.xml'), CELL_FILLED_V31);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_ic_split.xml'), IC_SPLIT);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_ic_scan.xml'), IC_SCAN);
      write(path.join(main, 'res', 'drawable', 'kinlo_widget_ic_manual.xml'), IC_MANUAL);
      write(path.join(main, 'java', ...pkg.split('.'), `${WIDGET_CLASS}.kt`), provider(pkg));
      return cfg;
    },
  ]);

  config = withStringsXml(config, (cfg) => {
    const items = {
      kinlo_widget_label: 'Kinlo quick add',
      kinlo_widget_description: 'Add a split or personal expense in one tap.',
      kinlo_widget_split: 'Split',
      kinlo_widget_scan: 'Scan',
      kinlo_widget_manual: 'Manual',
      kinlo_widget_cd_split: 'Split an expense',
      kinlo_widget_cd_scan: 'Scan a screenshot',
      kinlo_widget_cd_manual: 'Add manually',
    };
    for (const [name, value] of Object.entries(items)) {
      cfg.modResults = AndroidConfig.Strings.setStringItem(
        [{ $: { name }, _: value }],
        cfg.modResults
      );
    }
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.receiver = app.receiver || [];
    const name = `.${WIDGET_CLASS}`;
    if (!app.receiver.some((r) => r.$['android:name'] === name)) {
      app.receiver.push({
        $: {
          'android:name': name,
          'android:exported': 'false',
          'android:label': '@string/kinlo_widget_label',
        },
        'intent-filter': [
          { action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.appwidget.provider',
              'android:resource': '@xml/kinlo_widget_info',
            },
          },
        ],
      });
    }
    return cfg;
  });

  return config;
};
