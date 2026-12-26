package net.oxog.phonebox.deskpanel

import androidx.annotation.RequiresApi

/** Notification listener service with API 21+ ranking callback for the modern flavor. */
class PhoneNotificationListener : BaseNotificationListener() {
    @RequiresApi(21)
    override fun onNotificationRankingUpdate(rankingMap: RankingMap?) {
        if (BridgePrefs.badgesEnabled(this)) AppBadges.rankingChanged(this)
    }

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
