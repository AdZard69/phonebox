package net.oxog.phonebox.deskpanel

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Localhost-only HTTP proxy for Android 4.4 (API 19), where [android.webkit.WebViewClient.shouldInterceptRequest]
 * only provides the URL string without HTTP method, request headers, or custom response status/headers.
 *
 * Binds only to `127.0.0.1` on an ephemeral port and guards every route with a per-launch random path secret,
 * strict `Origin` checks against [panelOrigin], and the same [MainActivity.PANEL_HEADER] / [MainActivity.READ_ONLY_IMAGES]
 * policy used on API 21+.
 */
internal class KitkatAgentProxy(
    private val panelOrigin: String,
    private val readOnlyImages: Set<String>,
    private val passedHeaders: Set<String>,
    private val forward: (method: String, pathAndQuery: String, timeoutMs: Int, body: ByteArray?, contentType: String?) -> AgentLink.Reply,
) : Closeable {

    val secret: String = UUID.randomUUID().toString().replace("-", "")
    private val server: ServerSocket = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
    val port: Int = server.localPort
    val baseUrl: String = "http://127.0.0.1:$port/$secret"

    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "kitkat-agent-proxy").apply { isDaemon = true }
    }

    @Volatile private var closed = false

    private val acceptor = Thread({
        while (!closed) {
            val client = try { server.accept() } catch (_: Exception) { break }
            try {
                pool.execute { handle(client) }
            } catch (_: Exception) {
                runCatching { client.close() }
            }
        }
    }, "kitkat-agent-accept").apply {
        isDaemon = true
        start()
    }

    private fun handle(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 30_000
            val input = BufferedInputStream(s.getInputStream())
            val out = BufferedOutputStream(s.getOutputStream())
            val req = readRequest(input) ?: run {
                writeEmpty(out, 400, "Bad Request", allowOrigin = false)
                return
            }

            val origin = req.headers["origin"]
            val originAllowed = origin == null || origin == panelOrigin
            if (!originAllowed) {
                writeEmpty(out, 403, "Forbidden", allowOrigin = false)
                return
            }

            val prefix = "/$secret/agent/"
            if (!req.target.startsWith(prefix)) {
                writeEmpty(out, 403, "Forbidden", allowOrigin = false)
                return
            }

            if (req.method == "OPTIONS") {
                if (origin != panelOrigin) {
                    writeEmpty(out, 403, "Forbidden", allowOrigin = false)
                    return
                }
                writePreflight(out)
                return
            }

            val pathAndQuery = "/" + req.target.removePrefix(prefix)
            val agentPath = "/agent" + pathAndQuery.substringBefore('?')
            val hasPanelHeader = req.headers.containsKey(MainActivity.PANEL_HEADER.lowercase())
            val isAllowedImage = req.method == "GET" && agentPath in readOnlyImages
            if (!hasPanelHeader && !isAllowedImage) {
                writeEmpty(out, 403, "Forbidden", allowOrigin = false)
                return
            }

            val wait = req.headers[MainActivity.TIMEOUT_HEADER.lowercase()]
            val timeoutMs = AgentLink.panelReadTimeout(wait, pathAndQuery)
            val reply = try {
                forward(req.method, pathAndQuery, timeoutMs, req.body, req.headers["content-type"])
            } catch (_: Exception) {
                writeEmpty(out, 502, "Bad Gateway", allowOrigin = true)
                return
            }

            val status = if (reply.code in 100..599 && reply.code !in 300..399) reply.code else 502
            val reason = if (status < 400) "OK" else "Error"
            val headers = LinkedHashMap<String, String>()
            headers["Cache-Control"] = "no-store"
            headers["Connection"] = "close"
            headers["Access-Control-Allow-Origin"] = panelOrigin
            headers["Vary"] = "Origin"
            reply.contentType?.let { headers["Content-Type"] = it }
            reply.headers.forEach { (name, value) ->
                if (name.lowercase() in passedHeaders) headers[name] = value
            }
            if (agentPath in readOnlyImages) {
                if (headers.keys.none { it.equals("Content-Security-Policy", ignoreCase = true) }) {
                    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
                }
                if (headers.keys.none { it.equals("X-Content-Type-Options", ignoreCase = true) }) {
                    headers["X-Content-Type-Options"] = "nosniff"
                }
            }

            reply.body.use { body ->
                val head = buildString {
                    append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
                    headers.forEach { (k, v) -> append(k).append(": ").append(v).append("\r\n") }
                    append("\r\n")
                }.toByteArray(Charsets.US_ASCII)
                out.write(head)
                val buf = ByteArray(8192)
                while (true) {
                    val n = body.read(buf)
                    if (n < 0) break
                    if (n > 0) out.write(buf, 0, n)
                }
                out.flush()
            }
        }
    }

    private fun writePreflight(out: BufferedOutputStream) {
        val head = buildString {
            append("HTTP/1.1 204 No Content\r\n")
            append("Access-Control-Allow-Origin: ").append(panelOrigin).append("\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: ")
                .append(MainActivity.PANEL_HEADER).append(", ")
                .append(MainActivity.TIMEOUT_HEADER).append(", Content-Type\r\n")
            append("Access-Control-Max-Age: 600\r\n")
            append("Vary: Origin\r\n")
            append("Connection: close\r\n\r\n")
        }.toByteArray(Charsets.US_ASCII)
        out.write(head)
        out.flush()
    }

    private fun writeEmpty(out: BufferedOutputStream, code: Int, reason: String, allowOrigin: Boolean) {
        val head = buildString {
            append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n")
            append("Cache-Control: no-store\r\n")
            append("Content-Length: 0\r\n")
            if (allowOrigin) {
                append("Access-Control-Allow-Origin: ").append(panelOrigin).append("\r\n")
                append("Vary: Origin\r\n")
            }
            append("Connection: close\r\n\r\n")
        }.toByteArray(Charsets.US_ASCII)
        out.write(head)
        out.flush()
    }

    private class ParsedRequest(
        val method: String,
        val target: String,
        val headers: Map<String, String>,
        val body: ByteArray?,
    )

    private fun readRequest(input: InputStream): ParsedRequest? {
        val line = readAsciiLine(input) ?: return null
        val parts = line.split(' ')
        if (parts.size < 2) return null
        val method = parts[0].uppercase()
        val target = parts[1]
        val headers = HashMap<String, String>()
        var count = 0
        while (count++ < 64) {
            val h = readAsciiLine(input) ?: return null
            if (h.isEmpty()) break
            val idx = h.indexOf(':')
            if (idx > 0) {
                val name = h.substring(0, idx).trim().lowercase()
                val value = h.substring(idx + 1).trim()
                headers[name] = value
            }
        }
        val len = headers["content-length"]?.toIntOrNull() ?: 0
        if (len < 0 || len > MAX_BODY_BYTES) return null
        val body = if (len > 0) readExact(input, len) ?: return null else null
        return ParsedRequest(method, target, headers, body)
    }

    private fun readAsciiLine(input: InputStream): String? {
        val sb = StringBuilder()
        while (sb.length < MAX_LINE_BYTES) {
            val b = input.read()
            if (b < 0) return if (sb.isEmpty()) null else sb.toString()
            if (b == '\n'.code) {
                if (sb.isNotEmpty() && sb[sb.length - 1] == '\r') sb.setLength(sb.length - 1)
                return sb.toString()
            }
            sb.append(b.toChar())
        }
        return null
    }

    private fun readExact(input: InputStream, len: Int): ByteArray? {
        val buf = ByteArray(len)
        var off = 0
        while (off < len) {
            val n = try { input.read(buf, off, len - off) } catch (_: EOFException) { -1 }
            if (n < 0) return null
            off += n
        }
        return buf
    }

    override fun close() {
        closed = true
        runCatching { server.close() }
        pool.shutdownNow()
        acceptor.interrupt()
    }

    companion object {
        private const val MAX_LINE_BYTES = 8192
        private const val MAX_BODY_BYTES = 4 * 1024 * 1024
    }
}
