package net.oxog.phonebox.deskpanel

import java.net.InetAddress
import java.net.Socket
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Android 4.4 (API 19) supports TLS 1.2 in OpenSSL/Conscrypt, but leaves it disabled by default on newly created
 * [SSLSocket]s. Wrapping the pinned [SSLSocketFactory] enables TLSv1.2 (whenever supported by the socket) while
 * keeping any other enabled protocols intact.
 */
internal class Tls12SocketFactory(private val delegate: SSLSocketFactory) : SSLSocketFactory() {

    override fun getDefaultCipherSuites(): Array<String> = delegate.defaultCipherSuites

    override fun getSupportedCipherSuites(): Array<String> = delegate.supportedCipherSuites

    override fun createSocket(): Socket = patch(delegate.createSocket())

    override fun createSocket(s: Socket, host: String, port: Int, autoClose: Boolean): Socket =
        patch(delegate.createSocket(s, host, port, autoClose))

    override fun createSocket(host: String, port: Int): Socket =
        patch(delegate.createSocket(host, port))

    override fun createSocket(host: String, port: Int, localHost: InetAddress, localPort: Int): Socket =
        patch(delegate.createSocket(host, port, localHost, localPort))

    override fun createSocket(host: InetAddress, port: Int): Socket =
        patch(delegate.createSocket(host, port))

    override fun createSocket(address: InetAddress, port: Int, localAddress: InetAddress, localPort: Int): Socket =
        patch(delegate.createSocket(address, port, localAddress, localPort))

    private fun patch(socket: Socket): Socket {
        if (socket is SSLSocket) {
            val supported = socket.supportedProtocols?.toSet() ?: emptySet()
            val current = socket.enabledProtocols?.toMutableList() ?: mutableListOf()
            if ("TLSv1.2" in supported) {
                current.remove("SSLv3")
                if ("TLSv1.2" !in current) current.add("TLSv1.2")
                socket.enabledProtocols = current.toTypedArray()
            }
            val supportedCiphers = socket.supportedCipherSuites ?: emptyArray()
            val currentCiphers = socket.enabledCipherSuites?.toMutableList() ?: mutableListOf()
            var cipherChanged = false
            for (c in supportedCiphers) {
                if ((c.startsWith("TLS_ECDHE_ECDSA_") || c.startsWith("TLS_ECDHE_RSA_")) && c !in currentCiphers) {
                    currentCiphers.add(c)
                    cipherChanged = true
                }
            }
            if (cipherChanged) {
                socket.enabledCipherSuites = currentCiphers.toTypedArray()
            }
        }
        return socket
    }
}
