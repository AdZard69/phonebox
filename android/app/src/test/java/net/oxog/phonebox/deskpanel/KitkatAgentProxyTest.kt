package net.oxog.phonebox.deskpanel

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.net.Socket

class KitkatAgentProxyTest {

    private val origin = "http://appassets.androidplatform.net"
    private val images = setOf("/agent/api/art", "/agent/api/wallpaper")
    private val passed = setOf("content-security-policy", "x-content-type-options")

    private data class HttpResp(val code: Int, val headers: Map<String, String>, val body: String)

    private fun rawRequest(
        port: Int,
        method: String,
        target: String,
        headers: Map<String, String> = emptyMap(),
        body: String? = null,
    ): HttpResp {
        Socket("127.0.0.1", port).use { sock ->
            val out = sock.getOutputStream()
            val payload = body?.toByteArray(Charsets.UTF_8)
            val req = buildString {
                append("$method $target HTTP/1.1\r\n")
                append("Host: 127.0.0.1:$port\r\n")
                headers.forEach { (k, v) -> append("$k: $v\r\n") }
                if (payload != null) append("Content-Length: ${payload.size}\r\n")
                append("Connection: close\r\n\r\n")
            }.toByteArray(Charsets.US_ASCII)
            out.write(req)
            if (payload != null) out.write(payload)
            out.flush()

            val raw = sock.getInputStream().readBytes().toString(Charsets.UTF_8)
            val split = raw.indexOf("\r\n\r\n")
            val headText = if (split >= 0) raw.substring(0, split) else raw
            val bodyText = if (split >= 0) raw.substring(split + 4) else ""
            val lines = headText.split("\r\n")
            val code = lines.first().split(' ')[1].toInt()
            val respHeaders = LinkedHashMap<String, String>()
            lines.drop(1).forEach { line ->
                val idx = line.indexOf(':')
                if (idx > 0) respHeaders[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
            }
            return HttpResp(code, respHeaders, bodyText)
        }
    }

    @Test
    fun rejectsMissingSecretOrMissingPanelHeader() {
        val proxy = KitkatAgentProxy(origin, images, passed) { _, _, _, _, _ ->
            AgentLink.Reply(200, "application/json", ByteArrayInputStream("{}".toByteArray()))
        }
        try {
            val wrongSecret = rawRequest(proxy.port, "GET", "/wrong/agent/api/state", mapOf("X-PhoneBox-Panel" to "1"))
            assertEquals(403, wrongSecret.code)

            val noHeader = rawRequest(proxy.port, "GET", "/${proxy.secret}/agent/api/state")
            assertEquals(403, noHeader.code)
        } finally {
            proxy.close()
        }
    }

    @Test
    fun allowsPreflightAndProxiesPostWithPanelOrigin() {
        var seenMethod = ""
        var seenPath = ""
        var seenBody = ""
        val proxy = KitkatAgentProxy(origin, images, passed) { method, pathAndQuery, _, body, _ ->
            seenMethod = method
            seenPath = pathAndQuery
            seenBody = body?.toString(Charsets.UTF_8) ?: ""
            AgentLink.Reply(201, "application/json; charset=utf-8", ByteArrayInputStream("""{"ok":true}""".toByteArray()))
        }
        try {
            val preflight = rawRequest(
                proxy.port,
                "OPTIONS",
                "/${proxy.secret}/agent/api/procs/kill?pid=42",
                mapOf("Origin" to origin),
            )
            assertEquals(204, preflight.code)
            assertEquals(origin, preflight.headers["access-control-allow-origin"])

            val evilPreflight = rawRequest(
                proxy.port,
                "OPTIONS",
                "/${proxy.secret}/agent/api/procs/kill?pid=42",
                mapOf("Origin" to "null"),
            )
            assertEquals(403, evilPreflight.code)
            assertNull(evilPreflight.headers["access-control-allow-origin"])

            val post = rawRequest(
                proxy.port,
                "POST",
                "/${proxy.secret}/agent/api/procs/kill?pid=42",
                mapOf("Origin" to origin, "X-PhoneBox-Panel" to "1", "Content-Type" to "application/json"),
                """{"x":1}""",
            )
            assertEquals(201, post.code)
            assertEquals(origin, post.headers["access-control-allow-origin"])
            assertEquals("""{"ok":true}""", post.body)
            assertEquals("POST", seenMethod)
            assertEquals("/api/procs/kill?pid=42", seenPath)
            assertEquals("""{"x":1}""", seenBody)
        } finally {
            proxy.close()
        }
    }

    @Test
    fun addsImageSandboxHeadersForReadOnlyImageGets() {
        val proxy = KitkatAgentProxy(origin, images, passed) { _, _, _, _, _ ->
            AgentLink.Reply(200, "image/svg+xml", ByteArrayInputStream("<svg/>".toByteArray()))
        }
        try {
            val img = rawRequest(proxy.port, "GET", "/${proxy.secret}/agent/api/art?track=1")
            assertEquals(200, img.code)
            assertTrue(img.headers["content-security-policy"]?.contains("sandbox") == true)
            assertEquals("nosniff", img.headers["x-content-type-options"])
        } finally {
            proxy.close()
        }
    }
}
