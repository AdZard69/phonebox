package net.oxog.phonebox.deskpanel

/** Notification listener service without API 21+ RankingMap signatures for API 19 Dalvik compatibility. */
class PhoneNotificationListener : BaseNotificationListener() {
    companion object {
        val connected get() = BaseNotificationListener.connected
        fun seedCalls() = BaseNotificationListener.seedCalls()
        fun seedCallScreen() = BaseNotificationListener.seedCallScreen()
        fun seedBadges() = BaseNotificationListener.seedBadges()
        fun forgetCalls() = BaseNotificationListener.forgetCalls()
        fun clearPending() = BaseNotificationListener.clearPending()
        fun changeComputer(change: () -> Boolean) = BaseNotificationListener.changeComputer(change)
    }
}
