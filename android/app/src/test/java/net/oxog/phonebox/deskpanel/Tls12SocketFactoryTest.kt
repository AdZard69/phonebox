package net.oxog.phonebox.deskpanel

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.Socket
import javax.net.ssl.HandshakeCompletedListener
import javax.net.ssl.SSLSession
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

class Tls12SocketFactoryTest {

    private class FakeSSLSocket(
        private val supported: Array<String>,
        private var enabled: Array<String>,
        private val supportedCiphers: Array<String> = emptyArray(),
        private var enabledCiphers: Array<String> = emptyArray(),
    ) : SSLSocket() {
        override fun getSupportedProtocols(): Array<String> = supported
        override fun getEnabledProtocols(): Array<String> = enabled
        override fun setEnabledProtocols(protocols: Array<String>) { enabled = protocols }
        override fun getSupportedCipherSuites(): Array<String> = supportedCiphers
        override fun getEnabledCipherSuites(): Array<String> = enabledCiphers
        override fun setEnabledCipherSuites(suites: Array<String>) { enabledCiphers = suites }
        override fun getSession(): SSLSession = throw UnsupportedOperationException()
        override fun addHandshakeCompletedListener(listener: HandshakeCompletedListener) {}
        override fun removeHandshakeCompletedListener(listener: HandshakeCompletedListener) {}
        override fun startHandshake() {}
        override fun setUseClientMode(mode: Boolean) {}
        override fun getUseClientMode(): Boolean = true
        override fun setNeedClientAuth(need: Boolean) {}
        override fun getNeedClientAuth(): Boolean = false
        override fun setWantClientAuth(want: Boolean) {}
        override fun getWantClientAuth(): Boolean = false
        override fun setEnableSessionCreation(flag: Boolean) {}
        override fun getEnableSessionCreation(): Boolean = true
    }

    private fun factoryFor(socket: Socket): Tls12SocketFactory {
        val delegate = object : SSLSocketFactory() {
            override fun getDefaultCipherSuites(): Array<String> = arrayOf("CIPHER_A")
            override fun getSupportedCipherSuites(): Array<String> = arrayOf("CIPHER_A", "CIPHER_B")
            override fun createSocket(): Socket = socket
            override fun createSocket(s: Socket, host: String, port: Int, autoClose: Boolean): Socket = socket
            override fun createSocket(host: String, port: Int): Socket = socket
            override fun createSocket(host: String, port: Int, localHost: InetAddress, localPort: Int): Socket = socket
            override fun createSocket(host: InetAddress, port: Int): Socket = socket
            override fun createSocket(address: InetAddress, port: Int, localAddress: InetAddress, localPort: Int): Socket = socket
        }
        return Tls12SocketFactory(delegate)
    }

    @Test
    fun enablesTls12WhenSupportedAndInitiallyDisabled() {
        val fake = FakeSSLSocket(
            supported = arrayOf("TLSv1", "TLSv1.1", "TLSv1.2"),
            enabled = arrayOf("TLSv1"),
        )
        val wrapped = factoryFor(fake)

        val created = wrapped.createSocket() as SSLSocket
        assertTrue("TLSv1.2" in created.enabledProtocols)
        assertArrayEquals(arrayOf("TLSv1", "TLSv1.1", "TLSv1.2"), created.enabledProtocols)
    }

    @Test
    fun leavesUnsupportedOrAlreadyEnabledProtocolsUnchanged() {
        val already = FakeSSLSocket(
            supported = arrayOf("TLSv1.2", "TLSv1.3"),
            enabled = arrayOf("TLSv1.2", "TLSv1.3"),
        )
        assertArrayEquals(arrayOf("TLSv1.2", "TLSv1.3"), (factoryFor(already).createSocket("127.0.0.1", 8765) as SSLSocket).enabledProtocols)

        val unsupported = FakeSSLSocket(
            supported = arrayOf("TLSv1"),
            enabled = arrayOf("TLSv1"),
        )
        assertArrayEquals(arrayOf("TLSv1"), (factoryFor(unsupported).createSocket() as SSLSocket).enabledProtocols)
    }

    @Test
    fun preservesTls12EvenWhenCallerAttemptsDowngradeToSsl3OrTls1() {
        val fake = FakeSSLSocket(
            supported = arrayOf("SSLv3", "TLSv1", "TLSv1.1", "TLSv1.2"),
            enabled = arrayOf("SSLv3", "TLSv1"),
        )
        val created = factoryFor(fake).createSocket() as SSLSocket
        assertArrayEquals(arrayOf("TLSv1", "TLSv1.1", "TLSv1.2"), created.enabledProtocols)
        created.enabledProtocols = arrayOf("SSLv3", "TLSv1")
        assertArrayEquals(arrayOf("TLSv1", "TLSv1.1", "TLSv1.2"), created.enabledProtocols)
    }

    @Test
    fun dropsSsl3AndEnablesSupportedEcdheCiphersWhenTls12Enabled() {
        val fake = FakeSSLSocket(
            supported = arrayOf("SSLv3", "TLSv1", "TLSv1.1", "TLSv1.2"),
            enabled = arrayOf("SSLv3", "TLSv1"),
            supportedCiphers = arrayOf(
                "TLS_RSA_WITH_AES_128_CBC_SHA",
                "TLS_ECDHE_ECDSA_WITH_NULL_SHA",
                "TLS_ECDHE_ECDSA_WITH_RC4_128_SHA",
                "TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA",
            ),
            enabledCiphers = arrayOf("TLS_RSA_WITH_AES_128_CBC_SHA"),
        )
        val created = factoryFor(fake).createSocket() as SSLSocket
        assertArrayEquals(arrayOf("TLSv1", "TLSv1.1", "TLSv1.2"), created.enabledProtocols)
        assertTrue("TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA" in created.enabledCipherSuites)
        assertTrue("TLS_ECDHE_ECDSA_WITH_NULL_SHA" !in created.enabledCipherSuites)
        assertTrue("TLS_ECDHE_ECDSA_WITH_RC4_128_SHA" !in created.enabledCipherSuites)
    }
}
