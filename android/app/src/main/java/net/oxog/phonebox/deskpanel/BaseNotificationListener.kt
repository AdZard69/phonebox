package net.oxog.phonebox.deskpanel

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.annotation.RequiresApi
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Shared notification listener logic for [PhoneNotificationListener]. Kept free of API 21+ `RankingMap` signatures
 * so Dalvik on API 19 can verify and run the service cleanly while `modern` subclass keeps `onNotificationRankingUpdate`.
 */
open class BaseNotificationListener : NotificationListenerService() {
    private val filter by lazy { NotificationFilter({ BridgePrefs.allowedApps(applicationContext) }, packageName, { defaultDialer() }, { BridgePrefs.allApps(applicationContext) }) }
    private val callGeneration = AtomicInteger()

    override fun onBind(intent: Intent?): IBinder? {
        val binder = super.onBind(intent)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
            onListenerConnected()
        }
        return binder
    }

    override fun onListenerConnected() {
        connected = true
        bound = this
        PhoneMediaMonitor.sync(applicationContext) // the phone's own music for the Now playing widget, when its switch is on
        if (BridgePrefs.badgesEnabled(this)) AppBadges.seed(this)
        noteRingingCalls() // the calls already ringing are noted, not opened
        seedRunningCalls() // only with the notification switch on: the phone's music alone must not read any notification (PRIVACY.md)
    }

    /**
     * A call that is already ringing or running when the notifications start (the listener connects, or the switch is turned on while
     * the phone's music keeps the listener bound) must not be sent again, as a new call or as a rename of the one the Mac may already
     * show. Reads nothing while the notification switch is off: the phone's music alone must not read any notification (PRIVACY.md).
     */
    private fun seedRunningCalls() {
        if (!BridgePrefs.notificationsEnabled(this)) return
        try {
            val running = activeNotifications?.filter { isLifetimeCall(it.packageName, it.notification) }
                ?.map { sbnKey(it) }.orEmpty()
            onCalls { callLifetimes.seed(running, System.currentTimeMillis()) }
        } catch (_: Exception) {}
    }

    private fun noteRingingCalls() {
        if (!BridgePrefs.callScreenEnabled(this)) return
        CallScreen.seed(this)
    }

    private fun isLifetimeCall(pkg: String, n: Notification?): Boolean =
        n != null && pkg in NotificationFilter.IN_CALL_UIS && notifCategory(n) == "call" &&
            n.extras?.getString(Notification.EXTRA_TEMPLATE) == "android.app.Notification\$CallStyle"

    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        AppBadges.removed(this, sbn) // read or cleared: its badge goes too (only while its switch is on)
        CallScreen.removed(sbn) // the next call under this key opens its screen again
        if (!BridgePrefs.notificationsEnabled(this)) return // nothing is read of a notification for the phone's music alone
        if (sbn.packageName !in NotificationFilter.IN_CALL_UIS) return
        val key = sbnKey(sbn)
        // the call ended: the next one is a new call. On the calls thread, after the updates still waiting there: one handled after
        // this would begin a call that never ends, and the next call under the same key would be taken for a repeat and not sent
        onCalls { callLifetimes.ended(key); contacts.forget() }
    }

    /** The name Android's call notification carries for the caller (a CallStyle's person), when it has one. */
    private fun callPersonName(sbn: StatusBarNotification): String? =
        if (Build.VERSION.SDK_INT >= 28) Api28.callPersonName(sbn) else null

    private fun defaultDialer(): String? =
        if (Build.VERSION.SDK_INT >= 23) Api23.defaultDialer(this) else null

    // Turning the switch off disables this component and Android unbinds it, not always through onListenerDisconnected (and
    // never below Android 7): without this the screen would say "allowed" after the switch comes back but before a rebind
    override fun onDestroy() {
        connected = false
        if (bound === this) bound = null
        PhoneMediaMonitor.stop()
        AppBadges.clear()
        clearCallState() // the call screen keeps its calls: connecting again replaces them with the ones still there
        super.onDestroy()
    }

    override fun onListenerDisconnected() {
        connected = false
        if (bound === this) bound = null
        PhoneMediaMonitor.stop()
        AppBadges.clear() // removals are not heard from here on; connecting again counts anew
        clearCallState()
        // Android may drop the listener; ask to be bound again while a switch that needs it is on
        if (Build.VERSION.SDK_INT >= 24 && (BridgePrefs.notificationsEnabled(this) || BridgePrefs.phoneMediaEnabled(this) || BridgePrefs.badgesEnabled(this) ||
                BridgePrefs.callScreenEnabled(this)))
            Api24.requestRebind(this, javaClass)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val app = applicationContext
        val ranking = if (Build.VERSION.SDK_INT >= 21) Api21.currentRanking(this) else null
        if (BridgePrefs.badgesEnabled(app)) AppBadges.posted(app, sbn, ranking)
        CallScreen.posted(this, sbn, ranking) { defaultDialer() } // only with its option on
        val mark = queue.mark()
        val queuedAt = SystemClock.elapsedRealtime()
        if (!BridgePrefs.notificationsEnabled(app)) return
        val info = describe(sbn) ?: return
        val decision = filter.decide(info)
        // what decided a call (no title or text, only the app and the flags), once for each change: the call rule is the one that
        // differs between makers, and a diagnostic that repeats at every update of a call would fill the log. Off unless asked for
        // (adb shell setprop log.tag.PhoneBoxBridge DEBUG): it names the apps that had a call, listed or not, and the privacy page
        // says nothing about notifications is written to the phone's log
        if ((info.category == "call" || info.category == "missed_call" || info.callStyle) && android.util.Log.isLoggable("PhoneBoxBridge", android.util.Log.DEBUG)) {
            val line = "call notification from ${info.pkg}: category=${info.category} callStyle=${info.callStyle} ongoing=${info.ongoing} " +
                "callType=${sbn.notification?.extras?.getInt("android.callType", 0)} fullScreen=${sbn.notification?.fullScreenIntent != null} " +
                "actions=${sbn.notification?.actions?.size ?: 0} answerIntent=${sbn.notification?.extras?.containsKey("android.answerIntent")} -> $decision"
            if (line != lastDiagnostic) { lastDiagnostic = line; android.util.Log.d("PhoneBoxBridge", line) }
        }
        if (decision == Decision.SKIP) return
        val incomingCall = decision == Decision.SEND && info.category == "call"
        // the in-call UI's call stays posted for the whole call: sent once per notification, and again for the next call
        val lifetimeCall = incomingCall && info.callStyle && info.pkg in NotificationFilter.IN_CALL_UIS
        if (lifetimeCall) {
            val generation = callGeneration.get()
            val person = callPersonName(sbn)
            // off the main thread, where this callback runs: the contacts lookup and the default dialer are calls into other processes.
            // One thread, in order, with the removal and the reconnect: an older update handled after a newer one would rename the call back
            onCalls {
                fun current() = callGeneration.get() == generation &&
                    queue.isCurrent(mark) && BridgePrefs.notificationsEnabled(app)
                if (!current()) return@onCalls
                // the in-call UI first shows only the number: the person's name (from the notification, or the contacts) goes in its place,
                // and a later update that finally carries the name is sent again for the same call (the Mac replaces the first one)
                val named = info.copy(title = CallerName.pick(info.title, person) { contacts.get(it) })
                if (!current()) return@onCalls
                val shown = gatePackage(defaultDialer(), named.pkg)
                val callStart = callLifetimes.begin(named.key, System.currentTimeMillis(), named.title)
                    ?: callLifetimes.renamed(named.key, named.title) ?: return@onCalls
                // the next call from the same person must not look like a repeat to the Mac: its key carries the time this call began.
                // The in-call UI is not on the list and has no launcher icon (so no name or icon the phone may look up): the default
                // dialer stands for it, in what the Mac shows and in the check at send time
                enqueue(app, named, "${named.key}|$callStart", shown, "call", mark, queuedAt, generation)
            }
            return
        }
        // one call is sent once: answering, updating or ending it posts the same notification again
        if ((incomingCall || decision == Decision.SEND_AS_MISSED_CALL) && !callKeys.firstTime(info.key)) return
        val category = when { decision == Decision.SEND_AS_MISSED_CALL -> "missed_call"; incomingCall -> "call"; else -> "message" }
        // only the in-call UI's calls are shown as another app (above): no lookup of the default dialer for every message
        enqueue(app, info, info.key, info.pkg, category, mark, queuedAt)
    }

    private fun enqueue(app: Context, info: NotificationInfo, sendKey: String, shown: String, category: String,
                        mark: Int, queuedAt: Long, generation: Int? = null) {
        // cut here, as the agent does: a long email in a BigText notification must arrive shortened, not be refused whole
        val body = BridgeClip.notificationBody(sendKey, label(shown), shown, BridgeClip.cut(info.title, 200), BridgeClip.cut(info.text, 2000), category, info.time, AppIcons.base64(applicationContext, shown))
        val queued = synchronized(queue) {
            (generation == null || callGeneration.get() == generation) &&
                queue.addIfCurrent(NotificationDelivery.Pending(shown, body), mark, queuedAt)
        }
        if (queued) requestDrain(app)
    }

    private fun clearCallState() {
        synchronized(queue) { callGeneration.incrementAndGet() }
        onCalls { callLifetimes.clear(); contacts.forget() }
    }

    private fun onCalls(work: () -> Unit) {
        // an exception on a thread of our own would end the app's process, not only this notification
        calls.execute { try { work() } catch (_: Exception) {} }
    }

    private val contacts by lazy { LookupOnce { ContactNames.lookup(applicationContext, it) } }

    private fun describe(sbn: StatusBarNotification): NotificationInfo? {
        val n = sbn.notification ?: return null
        val extras = n.extras ?: return null
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
        // CallStyle (Android 12+) says "incoming" itself (type 1); for a dialer without it, an incoming call is the one that
        // brings its own full-screen screen with two or more buttons (answer, decline)
        val callStyleIncoming = extras.getInt("android.callType", 0) == 1
        val answerAction = n.fullScreenIntent != null && (n.actions?.size ?: 0) >= 2
        val baseKey = sbnKey(sbn)
        // dialers post every call under one id and tag, so a call's key includes when it started: without that, only the first
        // call after the process started would ever be sent, here and on the agent (which de-duplicates by key and text)
        val cat = notifCategory(n)
        val callStyle = extras.getString(Notification.EXTRA_TEMPLATE) == "android.app.Notification\$CallStyle"
        val lifetimeCall = callStyle && cat == "call" && sbn.packageName in NotificationFilter.IN_CALL_UIS
        val key = if (!lifetimeCall && (cat == "call" || cat == "missed_call")) "$baseKey|${n.`when`}" else baseKey
        val groupSummary = Build.VERSION.SDK_INT >= 20 && (n.flags and Notification.FLAG_GROUP_SUMMARY != 0)
        return NotificationInfo(
            pkg = sbn.packageName, key = key,
            ongoing = n.flags and Notification.FLAG_ONGOING_EVENT != 0,
            groupSummary = groupSummary,
            category = cat, callStyleIncoming = callStyleIncoming, hasAnswerAction = answerAction,
            title = title, text = text, time = sbn.postTime, callStyle = callStyle,
        )
    }

    private fun sbnKey(sbn: StatusBarNotification): String =
        (if (Build.VERSION.SDK_INT >= 20) sbn.key else null) ?: "${sbn.packageName}|${sbn.id}|${sbn.tag}"

    private fun notifCategory(n: Notification): String? =
        if (Build.VERSION.SDK_INT >= 21) Api21.category(n) else null

    private fun label(pkg: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) { pkg }

    @RequiresApi(21)
    private object Api21 {
        fun category(n: Notification): String? = n.category
        fun currentRanking(listener: NotificationListenerService): Any? =
            try { listener.currentRanking } catch (_: Exception) { null }
    }

    @RequiresApi(23)
    private object Api23 {
        fun defaultDialer(context: Context): String? = try {
            (context.getSystemService(Context.TELECOM_SERVICE) as? android.telecom.TelecomManager)?.defaultDialerPackage
        } catch (_: Exception) { null }
    }

    @RequiresApi(24)
    private object Api24 {
        fun requestRebind(service: NotificationListenerService, cls: Class<*>) {
            NotificationListenerService.requestRebind(ComponentName(service, cls))
        }
    }

    @RequiresApi(28)
    private object Api28 {
        @Suppress("DEPRECATION")
        fun callPersonName(sbn: StatusBarNotification): String? = try {
            (sbn.notification?.extras?.getParcelable<android.app.Person>("android.callPerson"))?.name?.toString()
        } catch (_: Exception) { null }
    }

    companion object {
        /** True while Android has this listener bound (notification access is allowed and the system started it). */
        @Volatile var connected = false

        private val worker = Executors.newSingleThreadExecutor()
        /** The in-call UI's call updates, removals and reconnects, in the order Android posted them (see [onCalls]). */
        private val calls = Executors.newSingleThreadExecutor()
        private val callKeys = CallKeys()
        private val callLifetimes = CallLifetimes()
        @Volatile private var lastDiagnostic = ""
        private val queue = DeliveryQueue<NotificationDelivery.Pending>(clock = SystemClock::elapsedRealtime)
        private val draining = AtomicBoolean(false)
        private val retryPending = AtomicBoolean(false)
        private var cache: Pair<String?, BridgeConfigCache>? = null

        /** The connected listener, for the switch to ask it to look for the calls already in progress. */
        @Volatile private var bound: BaseNotificationListener? = null

        /** The notification switch was turned on while the listener was already bound (for the phone's music): note the calls in progress. */
        fun seedCalls() { bound?.seedRunningCalls() }

        /** The call-screen option was turned on while the listener was already bound: note the calls already ringing. */
        fun seedCallScreen() { bound?.noteRingingCalls() }

        /** The badge switch was turned on while the listener was already bound (for another switch): count what is in the shade. */
        fun seedBadges() { bound?.let { AppBadges.seed(it) } }

        /**
         * Forgets the calls being tracked. With the notification switch off the listener may stay bound (for the phone's music)
         * and then ignores removals, so a call that ends meanwhile would stay in the list and a later call under the same key
         * would be taken for a repeat: the list is emptied when the switch goes off.
         */
        fun forgetCalls() = calls.execute { try { callLifetimes.clear() } catch (_: Exception) {} }

        /** Forgets what waits for the Mac: called when the switch is turned off, so nothing is sent afterwards. */
        fun clearPending() = queue.clear()

        /**
         * Another computer was chosen or one was forgotten in the panel: what waited was meant for the old one, and the
         * cached state of its switch says nothing about the new one (a cached "off" would drop notifications for a minute).
         */
        fun changeComputer(change: () -> Boolean): Boolean = synchronized(queue) {
            if (!change()) return@synchronized false
            cache = null
            queue.clear()
            BridgePrefs.notificationOutcome = NotificationOutcome.NONE
            true
        }

        /**
         * One drain at a time on one thread: a burst of notifications is one pass over the queue, and the queue's two-minute
         * limit applies to everything in it, so a slow or absent Mac cannot build a backlog that is sent late.
         */
        private fun requestDrain(app: Context) {
            if (!draining.compareAndSet(false, true)) return // the running pass picks up the new item
            worker.execute {
                var again: Boolean
                do {
                    val retryLater = try { drainOnce(app) } catch (_: Exception) { false }
                    draining.set(false)
                    if (retryLater) scheduleRetry(app)
                    again = !retryLater && !queue.isEmpty() && draining.compareAndSet(false, true)
                } while (again)
            }
        }

        private fun drainOnce(app: Context): Boolean {
            if (queue.isEmpty()) return false
            val mark = queue.mark()
            val link = AgentLink(app)
            try {
                val target = link.notificationTarget()
                val client = BridgeClient(link)
                val config = synchronized(queue) {
                    if (!queue.isCurrent(mark)) return false
                    cache?.takeIf { it.first == target.identity }?.second
                        ?: BridgeConfigCache(SystemClock::elapsedRealtime).also { cache = target.identity to it }
                }
                return NotificationDelivery(
                    queue,
                    phoneSwitchOn = { BridgePrefs.notificationsEnabled(app) },
                    appAllowed = { appAllowed(BridgePrefs.allApps(app), BridgePrefs.allowedApps(app), it) },
                    macSwitchOn = { config.notificationsOn { client.fetchConfig(target) } },
                    send = { body -> client.sendNotification(target, body) },
                    onOutcome = { BridgePrefs.notificationOutcome = it },
                    markMacOff = config::markOff,
                    markMacOn = config::markOn,
                ).drain(mark)
            } finally { link.close() }
        }

        private fun scheduleRetry(app: Context) {
            if (!retryPending.compareAndSet(false, true)) return
            Handler(Looper.getMainLooper()).postDelayed({
                retryPending.set(false)
                requestDrain(app)
            }, 30_000)
        }
    }
}
