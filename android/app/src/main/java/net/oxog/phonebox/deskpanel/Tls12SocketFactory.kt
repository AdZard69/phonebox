package net.oxog.phonebox.deskpanel

import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.Socket
import java.net.SocketAddress
import java.nio.channels.SocketChannel
import javax.net.ssl.HandshakeCompletedListener
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSession
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Android 4.4 (API 19) supports TLS 1.2 in OpenSSL/Conscrypt, but leaves it disabled by default on newly created
 * [SSLSocket]s, and its bundled OkHttp `Connection.upgradeToTls` can overwrite `enabledProtocols` back to `SSLv3` /
 * `TLSv1` after socket creation. Wrapping both the [SSLSocketFactory] and the returned [SSLSocket] keeps `TLSv1.2`
 * (and supported `TLS_ECDHE_*` suites) enabled all the way through [SSLSocket.startHandshake].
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
        if (socket !is SSLSocket) return socket
        enforceTls12(socket, socket.enabledProtocols)
        enableEcdheCiphers(socket)
        return Tls12SSLSocket(socket)
    }

    private companion object {
        fun enforceTls12(socket: SSLSocket, requested: Array<String>?): Array<String> {
            val supported = socket.supportedProtocols?.toSet() ?: emptySet()
            if ("TLSv1.2" !in supported) {
                val keep = requested ?: socket.enabledProtocols ?: emptyArray()
                socket.enabledProtocols = keep
                return keep
            }
            val next = (requested ?: emptyArray())
                .filter { it != "SSLv3" }
                .toMutableList()
            // OpenSSL 1.0.1e (Android 4.4 Conscrypt) silently falls back to TLS 1.0 when TLSv1 and TLSv1.2
            // are enabled without TLSv1.1 in between; keep protocols contiguous up through TLSv1.2.
            if ("TLSv1" in next && "TLSv1.1" in supported && "TLSv1.1" !in next) {
                next.add("TLSv1.1")
            }
            if ("TLSv1.2" !in next) next.add("TLSv1.2")
            val ordered = next.sortedBy { PROTOCOL_ORDER.indexOf(it).let { idx -> if (idx < 0) Int.MAX_VALUE else idx } }
            val arr = ordered.toTypedArray()
            socket.enabledProtocols = arr
            return arr
        }

        private val PROTOCOL_ORDER = listOf("TLSv1", "TLSv1.1", "TLSv1.2", "TLSv1.3")

        fun enableEcdheCiphers(socket: SSLSocket) {
            val supportedCiphers = socket.supportedCipherSuites ?: emptyArray()
            val preferred = supportedCiphers.filter {
                (it.startsWith("TLS_ECDHE_ECDSA_") || it.startsWith("TLS_ECDHE_RSA_")) &&
                    !it.contains("_NULL_") && !it.contains("_RC4_") && !it.contains("_EXPORT_")
            }
            val currentCiphers = socket.enabledCipherSuites?.toList() ?: emptyList()
            val merged = (preferred + currentCiphers).distinct()
            if (merged != currentCiphers) socket.enabledCipherSuites = merged.toTypedArray()
        }
    }

    private class Tls12SSLSocket(private val base: SSLSocket) : SSLSocket() {
        override fun getSupportedCipherSuites(): Array<String> = base.supportedCipherSuites
        override fun getEnabledCipherSuites(): Array<String> = base.enabledCipherSuites
        override fun setEnabledCipherSuites(suites: Array<String>?) {
            if (suites != null) base.enabledCipherSuites = suites
        }
        override fun getSupportedProtocols(): Array<String> = base.supportedProtocols
        override fun getEnabledProtocols(): Array<String> = base.enabledProtocols
        override fun setEnabledProtocols(protocols: Array<String>?) {
            enforceTls12(base, protocols)
        }
        override fun getSession(): SSLSession = base.session
        override fun addHandshakeCompletedListener(listener: HandshakeCompletedListener?) {
            if (listener != null) base.addHandshakeCompletedListener(listener)
        }
        override fun removeHandshakeCompletedListener(listener: HandshakeCompletedListener?) {
            if (listener != null) base.removeHandshakeCompletedListener(listener)
        }
        override fun startHandshake() {
            enforceTls12(base, base.enabledProtocols)
            base.startHandshake()
        }
        override fun setUseClientMode(mode: Boolean) { base.useClientMode = mode }
        override fun getUseClientMode(): Boolean = base.useClientMode
        override fun setNeedClientAuth(need: Boolean) { base.needClientAuth = need }
        override fun getNeedClientAuth(): Boolean = base.needClientAuth
        override fun setWantClientAuth(want: Boolean) { base.wantClientAuth = want }
        override fun getWantClientAuth(): Boolean = base.wantClientAuth
        override fun setEnableSessionCreation(flag: Boolean) { base.enableSessionCreation = flag }
        override fun getEnableSessionCreation(): Boolean = base.enableSessionCreation
        override fun getSSLParameters(): SSLParameters = base.sslParameters
        override fun setSSLParameters(params: SSLParameters?) {
            base.sslParameters = params
            enforceTls12(base, base.enabledProtocols)
        }

        override fun connect(endpoint: SocketAddress?) = base.connect(endpoint)
        override fun connect(endpoint: SocketAddress?, timeout: Int) = base.connect(endpoint, timeout)
        override fun bind(bindpoint: SocketAddress?) = base.bind(bindpoint)
        override fun getInetAddress(): InetAddress? = base.inetAddress
        override fun getLocalAddress(): InetAddress = base.localAddress
        override fun getPort(): Int = base.port
        override fun getLocalPort(): Int = base.localPort
        override fun getRemoteSocketAddress(): SocketAddress? = base.remoteSocketAddress
        override fun getLocalSocketAddress(): SocketAddress? = base.localSocketAddress
        override fun getChannel(): SocketChannel? = base.channel
        override fun getInputStream(): InputStream = base.inputStream
        override fun getOutputStream(): OutputStream = base.outputStream
        override fun setTcpNoDelay(on: Boolean) { base.tcpNoDelay = on }
        override fun getTcpNoDelay(): Boolean = base.tcpNoDelay
        override fun setSoLinger(on: Boolean, linger: Int) = base.setSoLinger(on, linger)
        override fun getSoLinger(): Int = base.soLinger
        override fun sendUrgentData(data: Int) = base.sendUrgentData(data)
        override fun setOOBInline(on: Boolean) { base.oobInline = on }
        override fun getOOBInline(): Boolean = base.oobInline
        override fun setSoTimeout(timeout: Int) { base.soTimeout = timeout }
        override fun getSoTimeout(): Int = base.soTimeout
        override fun setSendBufferSize(size: Int) { base.sendBufferSize = size }
        override fun getSendBufferSize(): Int = base.sendBufferSize
        override fun setReceiveBufferSize(size: Int) { base.receiveBufferSize = size }
        override fun getReceiveBufferSize(): Int = base.receiveBufferSize
        override fun setKeepAlive(on: Boolean) { base.keepAlive = on }
        override fun getKeepAlive(): Boolean = base.keepAlive
        override fun setTrafficClass(tc: Int) { base.trafficClass = tc }
        override fun getTrafficClass(): Int = base.trafficClass
        override fun setReuseAddress(on: Boolean) { base.reuseAddress = on }
        override fun getReuseAddress(): Boolean = base.reuseAddress
        override fun close() = base.close()
        override fun shutdownInput() = base.shutdownInput()
        override fun shutdownOutput() = base.shutdownOutput()
        override fun toString(): String = base.toString()
        override fun isConnected(): Boolean = base.isConnected
        override fun isBound(): Boolean = base.isBound
        override fun isClosed(): Boolean = base.isClosed
        override fun isInputShutdown(): Boolean = base.isInputShutdown
        override fun isOutputShutdown(): Boolean = base.isOutputShutdown
        override fun setPerformancePreferences(connectionTime: Int, latency: Int, bandwidth: Int) =
            base.setPerformancePreferences(connectionTime, latency, bandwidth)
    }
}
