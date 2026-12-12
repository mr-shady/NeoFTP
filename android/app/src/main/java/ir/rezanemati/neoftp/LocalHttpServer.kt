package ir.rezanemati.neoftp

import android.content.res.AssetManager
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class LocalHttpServer(
    private val appVersion: String,
    private val assets: AssetManager,
    private val cacheDir: File,
    private val vault: VaultStore,
    private val knownHosts: KnownHostsStore,
    private val localFiles: LocalFiles,
) {
    val uiToken: String = ByteArray(24).also { SecureRandom().nextBytes(it) }
        .joinToString("") { "%02x".format(it) }

    @Volatile
    var port: Int = 0
        private set

    private var serverSocket: ServerSocket? = null
    private val running = AtomicBoolean(false)
    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "neoftp-http").apply { isDaemon = true }
    }
    private val wsClients = CopyOnWriteArrayList<WsConnection>()

    val sessions = SessionManager(vault, knownHosts) { ev, payload -> broadcast(ev, payload) }
    val transfers = TransferEngine(
        sessions,
        { ev, payload -> broadcast(ev, payload) },
        vault.getSettings().optInt("maxConcurrentTransfers", 4),
    )

    fun start(): Int {
        val ss = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        serverSocket = ss
        port = ss.localPort
        running.set(true)
        Thread({
            while (running.get() && !ss.isClosed) {
                try {
                    val sock = ss.accept()
                    pool.submit { handleClient(sock) }
                } catch (_: Exception) {
                    if (!running.get()) break
                }
            }
        }, "neoftp-accept").apply { isDaemon = true; start() }
        sessions.log("info", "NeoFTP", "Android engine listening on http://127.0.0.1:$port (Android Keystore AES-256-GCM)")
        return port
    }

    fun stop() {
        running.set(false)
        wsClients.forEach { it.close() }
        wsClients.clear()
        transfers.shutdown()
        sessions.shutdown()
        runCatching { serverSocket?.close() }
        pool.shutdownNow()
    }

    fun broadcast(event: String, payload: Any) {
        if (wsClients.isEmpty()) return
        val msg = JSONObject().apply {
            put("event", event)
            put("payload", payload)
        }.toString()
        for (client in wsClients) {
            if (!client.sendText(msg)) {
                wsClients.remove(client)
            }
        }
    }

    private fun handleClient(sock: Socket) {
        try {
            sock.soTimeout = 300_000
            val inp = BufferedInputStream(sock.getInputStream(), 32 * 1024)
            val out = sock.getOutputStream()

            val headerBytes = readUntilHeadersEnd(inp) ?: run { sock.close(); return }
            val headerText = String(headerBytes, Charsets.ISO_8859_1)
            val lines = headerText.split("\r\n")
            if (lines.isEmpty()) { sock.close(); return }
            val reqParts = lines[0].split(' ', limit = 3)
            if (reqParts.size < 2) { sock.close(); return }
            val method = reqParts[0].uppercase()
            val rawTarget = reqParts[1]

            val headers = linkedMapOf<String, String>()
            for (i in 1 until lines.size) {
                val idx = lines[i].indexOf(':')
                if (idx > 0) {
                    headers[lines[i].substring(0, idx).trim().lowercase()] = lines[i].substring(idx + 1).trim()
                }
            }

            if (!isAllowedHostOrigin(headers)) {
                sendJson(out, 403, JSONObject().put("error", "Forbidden host or origin"))
                sock.close()
                return
            }

            val qIdx = rawTarget.indexOf('?')
            val pathOnly = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
            val queryParams = parseQuery(if (qIdx >= 0) rawTarget.substring(qIdx + 1) else "")

            if (headers["upgrade"]?.equals("websocket", true) == true && pathOnly == "/ws") {
                val tok = queryParams["token"] ?: headers["x-neoftp-token"]
                if (tok != uiToken) {
                    sendJson(out, 401, JSONObject().put("error", "Unauthorized WebSocket"))
                    sock.close()
                    return
                }
                handleWebSocket(sock, inp, out, headers)
                return
            }

            if (method == "OPTIONS") {
                writeResponse(out, 204, "text/plain", ByteArray(0))
                sock.close()
                return
            }

            if (pathOnly.startsWith("/api/")) {
                handleApi(method, pathOnly, queryParams, headers, inp, out)
            } else {
                serveStaticAsset(pathOnly, out)
            }
            sock.close()
        } catch (_: Exception) {
            runCatching { sock.close() }
        }
    }

    private fun isAllowedHostOrigin(headers: Map<String, String>): Boolean {
        val host = headers["host"]?.substringBefore(':')?.lowercase() ?: return false
        if (host != "127.0.0.1" && host != "localhost") return false
        val origin = headers["origin"]?.lowercase()
        if (!origin.isNullOrBlank() && origin != "null") {
            if (!origin.startsWith("http://127.0.0.1:") && !origin.startsWith("http://localhost:") &&
                origin != "http://127.0.0.1" && origin != "http://localhost"
            ) return false
        }
        return true
    }

    private fun resolveRole(headers: Map<String, String>, query: Map<String, String>): String? {
        val uiHdr = headers["x-neoftp-token"] ?: query["token"]
        if (uiHdr == uiToken) return "ui"
        val auth = headers["authorization"]
        if (auth != null && auth.startsWith("Bearer ", ignoreCase = true)) {
            val bearer = auth.substring(7).trim()
            if (bearer == vault.getAiToken()) return "ai"
        }
        return null
    }

    private fun handleApi(
        method: String,
        path: String,
        query: Map<String, String>,
        headers: Map<String, String>,
        inp: BufferedInputStream,
        out: OutputStream,
    ) {
        val role = resolveRole(headers, query)
        if (role == null) {
            sendJson(out, 401, JSONObject().put("error", "Missing or invalid authentication token"))
            return
        }
        val settings = vault.getSettings()
        val aiPolicy = settings.optJSONObject("aiPolicy") ?: JSONObject()

        fun enforceAiPolicy(isWrite: Boolean, desc: String) {
            if (role != "ai") return
            val mode = aiPolicy.optString("mode", "readonly")
            if (mode == "disabled") throw HttpException(403, "AI Bridge is disabled in NeoFTP settings.")
            if (isWrite && mode != "readwrite") throw HttpException(403, "AI Bridge is in Read-Only mode.")
            sessions.log("ai", "AI Bridge", desc)
        }

        fun requireUi() {
            if (role != "ui") throw HttpException(403, "UI-only endpoint")
        }

        fun requireAiSession(id: String): ManagedSession {
            val s = sessions.getConnectedSession(id)
            if (role == "ai" && !s.site.aiAllowed) {
                throw HttpException(403, "Site \"${s.site.name}\" does not allow AI access.")
            }
            return s
        }

        try {
            // Upload raw stream avoids buffering up to 250MB in RAM
            val uploadRawMatch = Regex("^/api/sessions/([^/]+)/upload-raw$").find(path)
            if (method == "POST" && uploadRawMatch != null) {
                requireUi()
                val sid = decodeUri(uploadRawMatch.groupValues[1])
                val sess = sessions.getConnectedSession(sid)
                val remoteDir = normalizeRemotePath(query["remoteDir"] ?: sess.cwd)
                val rawName = File(query["fileName"] ?: "upload.bin").name
                val contentLen = headers["content-length"]?.toLongOrNull() ?: 0L
                val remoteFile = joinRemotePath(remoteDir, rawName)
                val tracker = transfers.createTrackedTransfer(
                    sid, sess.site.name, "upload", rawName, "Phone Upload", remoteFile, contentLen
                )
                val tmp = File.createTempFile("neoftp-up-", ".bin", cacheDir)
                var received = 0L
                try {
                    FileOutputStream(tmp).use { fos ->
                        val buf = ByteArray(64 * 1024)
                        var rem = contentLen
                        while (rem > 0) {
                            if (tracker.cancelFlag.get()) throw TransferAbortException()
                            val n = inp.read(buf, 0, minOf(buf.size.toLong(), rem).toInt())
                            if (n < 0) break
                            fos.write(buf, 0, n)
                            rem -= n
                            received += n
                            tracker.progress((received * 4) / 10, maxOf(contentLen, received))
                        }
                    }
                    sess.adapter.uploadFile(tmp, remoteFile, 0L, tracker.cancelFlag) { sent, tot ->
                        val t = if (tot > 0) tot else received
                        tracker.progress((t * 4) / 10 + (sent * 6) / 10, t)
                    }
                    tracker.complete(received)
                    sendJson(out, 200, JSONObject().put("remotePath", remoteFile).put("bytes", received))
                } catch (e: Exception) {
                    tracker.fail(e.message ?: "Upload failed")
                    if (tracker.status() == "cancelled" || tracker.status() == "paused") {
                        sendJson(out, 200, JSONObject().put("aborted", true).put("status", tracker.status()))
                    } else {
                        throw e
                    }
                } finally {
                    tmp.delete()
                }
                return
            }

            // Read body JSON for all regular API requests
            val contentLen = headers["content-length"]?.toIntOrNull()?.coerceIn(0, 16 * 1024 * 1024) ?: 0
            val bodyBytes = if (contentLen > 0) readExactBytes(inp, contentLen) else ByteArray(0)
            fun jsonBody(): JSONObject = if (bodyBytes.isEmpty()) JSONObject()
            else JSONObject(String(bodyBytes, Charsets.UTF_8))

            // 1. Health & Bootstrap
            if (method == "GET" && path == "/api/health") {
                sendJson(out, 200, JSONObject().apply {
                    put("ok", true)
                    put("name", "NeoFTP")
                    put("version", appVersion)
                    put("role", role)
                    put("aiMode", aiPolicy.optString("mode", "readonly"))
                })
                return
            }

            if (method == "GET" && path == "/api/bootstrap") {
                requireUi()
                val sitesArr = JSONArray().apply {
                    vault.listSites().forEach { put(it.toJson(includeSecrets = false)) }
                }
                val khArr = JSONArray().apply { knownHosts.list().forEach { put(it.toJson()) } }
                val editorsArr = JSONArray().put(JSONObject().apply {
                    put("id", "builtin")
                    put("name", "Built-in Editor")
                    put("executable", "builtin")
                })
                sendJson(out, 200, JSONObject().apply {
                    put("version", appVersion)
                    put("sites", sitesArr)
                    put("sessions", sessions.listSessionsJson())
                    put("transfers", transfers.listJson())
                    put("logs", sessions.getLogs())
                    put("settings", vault.getPublicSettings())
                    put("knownHosts", khArr)
                    put("localHome", localFiles.homeDir())
                    put("localRoots", localFiles.listRoots())
                    put("editors", editorsArr)
                    put("security", buildSecurityJson())
                })
                return
            }

            if (method == "GET" && path == "/api/system/editors") {
                requireUi()
                sendJson(out, 200, JSONObject().put("editors", JSONArray().put(JSONObject().apply {
                    put("id", "builtin")
                    put("name", "Built-in Editor")
                    put("executable", "builtin")
                })))
                return
            }

            if (method == "GET" && path == "/api/system/check-update") {
                requireUi()
                sendJson(out, 200, NetHelpers.checkGitHubUpdate(appVersion))
                return
            }

            // 2. Settings & Security
            if (method == "PATCH" && path == "/api/settings") {
                requireUi()
                val updated = vault.updateSettings(jsonBody())
                transfers.setMaxConcurrent(updated.optInt("maxConcurrentTransfers", 4))
                sendJson(out, 200, JSONObject().put("settings", updated))
                return
            }

            if (method == "POST" && path == "/api/security/rotate-ai-token") {
                requireUi()
                val tok = vault.rotateAiToken()
                sessions.log("warn", "Security", "Rotated AI Bridge API token.")
                sendJson(out, 200, JSONObject().apply {
                    put("aiToken", tok)
                    put("mcpConfig", buildSecurityJson().getJSONObject("mcpConfig"))
                })
                return
            }

            if (method == "GET" && path == "/api/security/known-hosts") {
                requireUi()
                sendJson(out, 200, JSONObject().put("knownHosts", JSONArray().apply {
                    knownHosts.list().forEach { put(it.toJson()) }
                }))
                return
            }

            if (method == "POST" && path == "/api/security/known-hosts/trust") {
                requireUi()
                val b = jsonBody()
                val host = b.optString("host")
                val fp = b.optString("fingerprint")
                if (host.isBlank() || fp.isBlank()) throw HttpException(400, "host and fingerprint are required")
                val rec = knownHosts.trust(host, b.optInt("port", 22), fp)
                sendJson(out, 200, JSONObject().apply {
                    put("record", rec.toJson())
                    put("knownHosts", JSONArray().apply { knownHosts.list().forEach { put(it.toJson()) } })
                })
                return
            }

            val khDel = Regex("^/api/security/known-hosts/(.+)$").find(path)
            if (method == "DELETE" && khDel != null) {
                requireUi()
                knownHosts.remove(decodeUri(khDel.groupValues[1]))
                sendJson(out, 200, JSONObject().put("knownHosts", JSONArray().apply {
                    knownHosts.list().forEach { put(it.toJson()) }
                }))
                return
            }

            // 3. Sites CRUD & Importers
            if (method == "GET" && path == "/api/sites") {
                enforceAiPolicy(false, "Listed sites")
                val all = vault.listSites().let { list ->
                    if (role == "ai") list.filter { it.aiAllowed } else list
                }
                sendJson(out, 200, JSONObject().put("sites", JSONArray().apply {
                    all.forEach { put(it.toJson(false)) }
                }))
                return
            }

            if (method == "POST" && path == "/api/sites") {
                requireUi()
                val b = jsonBody()
                if (b.optString("host").isBlank() || b.optString("protocol").isBlank()) {
                    throw HttpException(400, "host and protocol are required")
                }
                val saved = vault.upsertSite(b)
                sendJson(out, 201, JSONObject().put("site", saved.toJson(false)))
                return
            }

            if (method == "POST" && path == "/api/sites/reorder") {
                requireUi()
                val (sites, order) = vault.reorderSites(jsonBody())
                sendJson(out, 200, JSONObject().apply {
                    put("sites", JSONArray().apply { sites.forEach { put(it.toJson(false)) } })
                    put("siteGroupOrder", order)
                })
                return
            }

            if (method == "POST" && path == "/api/sites/import") {
                requireUi()
                val b = jsonBody()
                val format = b.optString("format")
                val content = b.optString("content")
                if (format.isBlank() || content.isBlank()) throw HttpException(400, "format and content are required")
                val imported = vault.importSites(format, content)
                val pwCount = imported.count { !it.password.isNullOrBlank() }
                sendJson(out, 200, JSONObject().apply {
                    put("importedCount", imported.size)
                    put("passwordsRecovered", pwCount)
                    put("sites", JSONArray().apply { vault.listSites().forEach { put(it.toJson(false)) } })
                })
                return
            }

            if (method == "POST" && path == "/api/sites/import-ssh-config") {
                requireUi()
                val content = jsonBody().optString("content")
                val imported = if (content.isNotBlank()) vault.importSites("ssh-config", content) else emptyList()
                sendJson(out, 200, JSONObject().apply {
                    put("importedCount", imported.size)
                    put("sites", JSONArray().apply { vault.listSites().forEach { put(it.toJson(false)) } })
                })
                return
            }

            if (method == "GET" && path == "/api/sites/export") {
                requireUi()
                sendJson(out, 200, JSONObject().apply {
                    put("exportedAt", java.time.Instant.now().toString())
                    put("note", "Secrets (passwords, private keys, passphrases) omitted for safety.")
                    put("sites", JSONArray().apply { vault.listSites().forEach { put(it.toJson(false)) } })
                })
                return
            }

            if (method == "POST" && path == "/api/sites/fetch-favicon") {
                requireUi()
                sendJson(out, 200, NetHelpers.fetchFavicon(jsonBody().optString("url")))
                return
            }

            if (method == "POST" && path == "/api/sites/ai-allow-bulk") {
                requireUi()
                val b = jsonBody()
                val updated = vault.bulkSetSiteAi(b.optBoolean("aiAllowed"), b.optJSONArray("siteIds"))
                sendJson(out, 200, JSONObject().put("sites", JSONArray().apply {
                    updated.forEach { put(it.toJson(false)) }
                }))
                return
            }

            if (method == "POST" && path == "/api/sites/rename-group") {
                requireUi()
                val b = jsonBody()
                val (sites, pubSettings) = vault.renameSiteGroup(
                    b.optString("oldName"),
                    b.optString("newName"),
                    b.optString("icon", "").ifBlank { null },
                )
                sendJson(out, 200, JSONObject().apply {
                    put("sites", JSONArray().apply { sites.forEach { put(it.toJson(false)) } })
                    put("settings", pubSettings)
                })
                return
            }

            if (method == "POST" && path == "/api/sites/test") {
                requireUi()
                val b = jsonBody()
                val site = if (b.has("siteId")) {
                    vault.getSite(b.optString("siteId")) ?: throw HttpException(404, "Site not found")
                } else {
                    SiteRecord.fromJson(b)
                }
                sendJson(out, 200, sessions.testConnection(site))
                return
            }

            val siteById = Regex("^/api/sites/([^/]+)$").find(path)
            if (siteById != null) {
                requireUi()
                val id = decodeUri(siteById.groupValues[1])
                if (method == "PUT" || method == "PATCH") {
                    val existing = vault.getSite(id) ?: throw HttpException(404, "Site not found")
                    val b = jsonBody()
                    val saved = vault.upsertSite(b, forceId = existing.id)
                    sessions.syncSiteUpdate(saved)
                    sendJson(out, 200, JSONObject().put("site", saved.toJson(false)))
                    return
                }
                if (method == "DELETE") {
                    if (!vault.deleteSite(id)) throw HttpException(404, "Site not found")
                    sendJson(out, 200, JSONObject().put("deleted", true))
                    return
                }
            }

            // 4. Sessions & Remote FS
            if (method == "GET" && path == "/api/sessions") {
                enforceAiPolicy(false, "Listed active sessions")
                sendJson(out, 200, JSONObject().put("sessions", sessions.listSessionsJson()))
                return
            }

            if (method == "POST" && path == "/api/sessions/connect") {
                enforceAiPolicy(false, "Connected session")
                val b = jsonBody()
                val acceptHostKey = b.optBoolean("acceptHostKey", false)
                val site = if (b.has("siteId") && b.optString("siteId").isNotBlank()) {
                    vault.getSite(b.optString("siteId")) ?: throw HttpException(404, "Saved site not found")
                } else {
                    if (role == "ai") throw HttpException(403, "AI Bridge can only connect to saved AI-allowed sites")
                    SiteRecord.fromJson(b).copy(id = "")
                }
                if (role == "ai" && !site.aiAllowed) {
                    throw HttpException(403, "Site \"${site.name}\" does not allow AI access.")
                }
                val sess = try {
                    sessions.connect(site)
                } catch (hk: HostKeyConflictException) {
                    if (acceptHostKey && hk.code == "HOST_KEY_UNTRUSTED") {
                        knownHosts.trust(hk.host, hk.port, hk.fingerprint)
                        sessions.connect(site)
                    } else {
                        throw hk
                    }
                }
                sendJson(out, 200, JSONObject().put("session", sess.toSummaryJson()))
                return
            }

            val sessRoot = Regex("^/api/sessions/([^/]+)$").find(path)
            if (method == "DELETE" && sessRoot != null) {
                val sid = decodeUri(sessRoot.groupValues[1])
                requireAiSession(sid)
                sessions.disconnect(sid)
                sendJson(out, 200, JSONObject().put("disconnected", true))
                return
            }

            val sessAction = Regex("^/api/sessions/([^/]+)/([^/]+)$").find(path)
            if (sessAction != null) {
                val sid = decodeUri(sessAction.groupValues[1])
                val action = sessAction.groupValues[2]

                if (method == "POST" && action == "reconnect") {
                    requireUi()
                    val b = jsonBody()
                    val acceptHostKey = b.optBoolean("acceptHostKey", false)
                    val s = try {
                        sessions.reconnect(sid)
                    } catch (hk: HostKeyConflictException) {
                        if (acceptHostKey && hk.code == "HOST_KEY_UNTRUSTED") {
                            knownHosts.trust(hk.host, hk.port, hk.fingerprint)
                            sessions.reconnect(sid)
                        } else throw hk
                    }
                    sendJson(out, 200, JSONObject().put("session", s.toSummaryJson()))
                    return
                }

                if (method == "PATCH" && action == "auto-reconnect") {
                    requireUi()
                    val enabled = jsonBody().optBoolean("autoReconnect", false)
                    sessions.setAutoReconnect(sid, enabled)
                    sendJson(out, 200, JSONObject().apply {
                        put("session", sessions.getSession(sid).toSummaryJson())
                        put("sites", JSONArray().apply { vault.listSites().forEach { put(it.toJson(false)) } })
                    })
                    return
                }

                val sess = requireAiSession(sid)

                if (method == "GET" && action == "list") {
                    val target = normalizeRemotePath(query["path"] ?: sess.cwd)
                    enforceAiPolicy(false, "Listed remote dir ${sess.site.name}:$target")
                    val entries = sess.adapter.list(target)
                    sessions.setCwd(sid, target)
                    sendJson(out, 200, JSONObject().apply {
                        put("cwd", target)
                        put("entries", JSONArray().apply { entries.forEach { put(it.toJson()) } })
                    })
                    return
                }

                if (method == "GET" && action == "read") {
                    val target = query["path"] ?: throw HttpException(400, "path query param required")
                    enforceAiPolicy(false, "Read remote file ${sess.site.name}:$target")
                    val maxBytes = if (role == "ai") aiPolicy.optInt("maxReadBytes", 2 * 1024 * 1024)
                    else maxOf(aiPolicy.optInt("maxReadBytes", 2 * 1024 * 1024), 5 * 1024 * 1024)
                    val norm = normalizeRemotePath(target)
                    val track = role == "ui" && query["track"] != "0"
                    val tracker = if (track) transfers.createTrackedTransfer(
                        sid, sess.site.name, "download", remoteBasename(norm), "Built-in Editor (Preview)", norm, 0L
                    ) else null
                    try {
                        val (sz, isBin, text) = sess.adapter.readText(norm, maxBytes)
                        tracker?.complete(sz)
                        sendJson(out, 200, JSONObject().apply {
                            put("path", norm)
                            put("size", sz)
                            put("isBinary", isBin)
                            put("content", text)
                        })
                    } catch (e: Exception) {
                        tracker?.fail(e.message ?: "Read failed")
                        throw e
                    }
                    return
                }

                if (method == "GET" && action == "media") {
                    requireUi()
                    val target = normalizeRemotePath(query["path"] ?: throw HttpException(400, "path required"))
                    val maxBytes = settings.optInt("maxPreviewMb", 15) * 1024 * 1024
                    val bytes = sess.adapter.readBinary(target, maxBytes)
                    writeResponse(out, 200, mediaMimeForPath(target), bytes, cacheControl = "private, max-age=120")
                    return
                }

                if (method == "GET" && action == "download-raw") {
                    requireUi()
                    val target = normalizeRemotePath(query["path"] ?: throw HttpException(400, "path required"))
                    val tmp = File.createTempFile("neoftp-dl-", ".bin", cacheDir)
                    try {
                        sess.adapter.downloadFile(target, tmp, 0L, AtomicBoolean(false)) { _, _ -> }
                        val safeName = remoteBasename(target).replace(Regex("[\"\r\n]"), "_")
                        streamFileResponse(out, tmp, safeName)
                    } finally {
                        tmp.delete()
                    }
                    return
                }

                if (method == "POST" && action == "write") {
                    val b = jsonBody()
                    val target = normalizeRemotePath(b.optString("path").ifBlank { throw HttpException(400, "path required") })
                    val content = b.getString("content")
                    enforceAiPolicy(true, "Wrote remote file ${sess.site.name}:$target")
                    val bytesLen = content.toByteArray(Charsets.UTF_8).size.toLong()
                    val tracker = if (role == "ui") transfers.createTrackedTransfer(
                        sid, sess.site.name, "upload", remoteBasename(target), "Built-in Editor (Save)", target, bytesLen
                    ) else null
                    try {
                        val written = sess.adapter.writeText(target, content)
                        tracker?.complete(written)
                        sendJson(out, 200, JSONObject().put("path", target).put("size", written))
                    } catch (e: Exception) {
                        tracker?.fail(e.message ?: "Write failed")
                        throw e
                    }
                    return
                }

                if (method == "POST" && action == "mkdir") {
                    val target = normalizeRemotePath(jsonBody().optString("path").ifBlank { throw HttpException(400, "path required") })
                    enforceAiPolicy(true, "Created dir ${sess.site.name}:$target")
                    sess.adapter.mkdir(target)
                    sendJson(out, 200, JSONObject().put("ok", true))
                    return
                }

                if (method == "POST" && action == "rename") {
                    val b = jsonBody()
                    val oldPath = b.optString("oldPath")
                    val newPath = b.optString("newPath")
                    if (oldPath.isBlank() || newPath.isBlank()) throw HttpException(400, "oldPath and newPath required")
                    enforceAiPolicy(true, "Renamed ${sess.site.name}:$oldPath -> $newPath")
                    sess.adapter.rename(oldPath, newPath)
                    sendJson(out, 200, JSONObject().put("ok", true))
                    return
                }

                if (method == "POST" && action == "copy") {
                    val b = jsonBody()
                    val src = b.optString("sourcePath")
                    val dst = b.optString("destPath")
                    if (src.isBlank() || dst.isBlank()) throw HttpException(400, "sourcePath and destPath required")
                    enforceAiPolicy(true, "Copied ${sess.site.name}:$src -> $dst")
                    sess.adapter.copy(src, dst)
                    sendJson(out, 200, JSONObject().put("ok", true))
                    return
                }

                if (method == "POST" && action == "delete") {
                    val b = jsonBody()
                    val target = b.optString("path")
                    if (target.isBlank()) throw HttpException(400, "path required")
                    enforceAiPolicy(true, "Deleted ${sess.site.name}:$target")
                    sess.adapter.delete(target, b.optBoolean("isDir", false))
                    sendJson(out, 200, JSONObject().put("ok", true))
                    return
                }

                if (method == "POST" && action == "chmod") {
                    val b = jsonBody()
                    val target = b.optString("path")
                    if (target.isBlank() || !b.has("mode")) throw HttpException(400, "path and mode required")
                    val modeInt = when (val raw = b.get("mode")) {
                        is String -> raw.toInt(8)
                        is Number -> raw.toInt()
                        else -> throw HttpException(400, "Invalid mode")
                    }
                    enforceAiPolicy(true, "Chmod $target -> ${modeInt.toString(8)}")
                    sess.adapter.chmod(target, modeInt)
                    sendJson(out, 200, JSONObject().put("ok", true))
                    return
                }

                if (method == "POST" && action == "exec") {
                    val cmd = jsonBody().optString("command").trim()
                    if (cmd.isEmpty()) throw HttpException(400, "command required")
                    enforceAiPolicy(true, "Exec ${sess.site.name}: $cmd")
                    sessions.log("command", sess.site.name, "$ $cmd")
                    if (sess.site.protocol.startsWith("ftp")) {
                        val outStr = sess.adapter.rawFtpCommand(cmd)
                        sendJson(out, 200, JSONObject().put("code", 0).put("stdout", outStr).put("stderr", ""))
                    } else {
                        val (code, output) = sess.adapter.exec(cmd)
                        sendJson(out, 200, JSONObject().put("code", code).put("stdout", output).put("stderr", ""))
                    }
                    return
                }

                if (method == "POST" && action == "edit-external") {
                    requireUi()
                    sendJson(out, 200, JSONObject().put("useBuiltin", true).put("editorName", "Built-in Editor"))
                    return
                }

                if (method == "GET" && action == "search") {
                    val baseDir = normalizeRemotePath(query["path"] ?: sess.cwd)
                    val q = (query["query"] ?: "").trim().lowercase()
                    if (q.isEmpty()) {
                        sendJson(out, 200, JSONObject().put("results", JSONArray()))
                        return
                    }
                    enforceAiPolicy(false, "Searched \"$q\" on ${sess.site.name}:$baseDir")
                    val results = JSONArray()
                    fun walk(dir: String, depth: Int) {
                        if (depth > 4 || results.length() >= 200) return
                        val items = runCatching { sess.adapter.list(dir) }.getOrDefault(emptyList())
                        for (e in items) {
                            if (results.length() >= 200) break
                            if (e.name.lowercase().contains(q)) {
                                results.put(e.toJson())
                            }
                            if (e.type == "dir" && depth < 4) walk(e.path, depth + 1)
                        }
                    }
                    walk(baseDir, 0)
                    sendJson(out, 200, JSONObject().put("results", results))
                    return
                }

                if (method == "POST" && action == "checksum") {
                    val target = normalizeRemotePath(jsonBody().optString("path").ifBlank { throw HttpException(400, "path required") })
                    enforceAiPolicy(false, "Checksum ${sess.site.name}:$target")
                    val bytes = sess.adapter.readBinary(target, 50 * 1024 * 1024)
                    val sha = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
                    val md5 = MessageDigest.getInstance("MD5").digest(bytes).joinToString("") { "%02x".format(it) }
                    sendJson(out, 200, JSONObject().apply {
                        put("path", target)
                        put("size", bytes.size)
                        put("sha256", sha)
                        put("md5", md5)
                    })
                    return
                }
            }

            // 5. Local Filesystem
            if (method == "GET" && path == "/api/local/roots") {
                enforceAiPolicy(false, "Listed local roots")
                sendJson(out, 200, JSONObject().put("home", localFiles.homeDir()).put("roots", localFiles.listRoots()))
                return
            }

            if (method == "GET" && path == "/api/local/list") {
                val target = query["path"]
                enforceAiPolicy(false, "Listed local dir ${target ?: "home"}")
                sendJson(out, 200, localFiles.listDir(target))
                return
            }

            if (method == "GET" && path == "/api/local/read") {
                val target = query["path"] ?: throw HttpException(400, "path required")
                enforceAiPolicy(false, "Read local file $target")
                val maxBytes = aiPolicy.optInt("maxReadBytes", 2 * 1024 * 1024).coerceAtLeast(5 * 1024 * 1024)
                sendJson(out, 200, localFiles.readFile(target, maxBytes))
                return
            }

            if (method == "GET" && path == "/api/local/media") {
                requireUi()
                val target = query["path"] ?: throw HttpException(400, "path required")
                val (bytes, mime) = localFiles.readMedia(target, settings.optInt("maxPreviewMb", 15) * 1024 * 1024)
                writeResponse(out, 200, mime, bytes, cacheControl = "private, max-age=120")
                return
            }

            if (method == "POST" && path == "/api/local/write") {
                val b = jsonBody()
                val target = b.optString("path").ifBlank { throw HttpException(400, "path required") }
                val written = localFiles.writeFile(target, b.getString("content"))
                sendJson(out, 200, JSONObject().put("path", target).put("size", written))
                return
            }

            if (method == "POST" && path == "/api/local/mkdir") {
                localFiles.mkdir(jsonBody().optString("path").ifBlank { throw HttpException(400, "path required") })
                sendJson(out, 200, JSONObject().put("ok", true))
                return
            }

            if (method == "POST" && path == "/api/local/rename") {
                val b = jsonBody()
                localFiles.rename(b.optString("oldPath"), b.optString("newPath"))
                sendJson(out, 200, JSONObject().put("ok", true))
                return
            }

            if (method == "POST" && path == "/api/local/copy") {
                val b = jsonBody()
                localFiles.copy(b.optString("sourcePath"), b.optString("destPath"))
                sendJson(out, 200, JSONObject().put("ok", true))
                return
            }

            if (method == "POST" && path == "/api/local/delete") {
                localFiles.delete(listOf(jsonBody().optString("path")))
                sendJson(out, 200, JSONObject().put("ok", true))
                return
            }

            if (method == "POST" && path == "/api/local/edit-external") {
                requireUi()
                sendJson(out, 200, JSONObject().put("useBuiltin", true).put("editorName", "Built-in Editor"))
                return
            }

            // 6. Transfers, Sync & Logs
            if (method == "GET" && path == "/api/transfers") {
                enforceAiPolicy(false, "Listed transfers")
                sendJson(out, 200, JSONObject().put("transfers", transfers.listJson()))
                return
            }

            if (method == "POST" && path == "/api/transfers/upload") {
                val b = jsonBody()
                val sid = b.optString("sessionId")
                requireAiSession(sid)
                val remDir = b.optString("remoteDir")
                val arr = b.optJSONArray("localPaths") ?: JSONArray().apply {
                    b.optString("localPath").takeIf { it.isNotBlank() }?.let { put(it) }
                }
                val specs = (0 until arr.length()).map { i ->
                    val lp = File(arr.getString(i))
                    Triple(lp.absolutePath, joinRemotePath(remDir, lp.name), lp.isDirectory)
                }
                enforceAiPolicy(true, "Queued ${specs.size} upload(s)")
                val created = transfers.enqueue(sid, "upload", specs)
                sendJson(out, 200, JSONObject().put("transfers", JSONArray().apply { created.forEach { put(it.toJson()) } }))
                return
            }

            if (method == "POST" && path == "/api/transfers/download") {
                val b = jsonBody()
                val sid = b.optString("sessionId")
                requireAiSession(sid)
                val locDir = b.optString("localDir")
                val arr = b.optJSONArray("remoteItems") ?: JSONArray().apply {
                    b.optString("remotePath").takeIf { it.isNotBlank() }?.let {
                        put(JSONObject().put("path", it).put("isDir", false))
                    }
                }
                val specs = (0 until arr.length()).map { i ->
                    val obj = arr.getJSONObject(i)
                    val rp = obj.getString("path")
                    val isDir = obj.optBoolean("isDir", false)
                    Triple(File(locDir, remoteBasename(rp)).absolutePath, rp, isDir)
                }
                enforceAiPolicy(true, "Queued ${specs.size} download(s)")
                val created = transfers.enqueue(sid, "download", specs)
                sendJson(out, 200, JSONObject().put("transfers", JSONArray().apply { created.forEach { put(it.toJson()) } }))
                return
            }

            if (method == "POST" && path == "/api/transfers/pause-all") {
                requireUi(); transfers.pauseAll(); sendJson(out, 200, JSONObject().put("ok", true)); return
            }
            if (method == "POST" && path == "/api/transfers/resume-all") {
                requireUi(); transfers.resumeAll(); sendJson(out, 200, JSONObject().put("ok", true)); return
            }
            if (method == "POST" && path == "/api/transfers/clear") {
                requireUi(); transfers.clearFinished(); sendJson(out, 200, JSONObject().put("ok", true)); return
            }

            val trAction = Regex("^/api/transfers/([^/]+)/(pause|resume|cancel)$").find(path)
            if (method == "POST" && trAction != null) {
                requireUi()
                val tid = decodeUri(trAction.groupValues[1])
                when (trAction.groupValues[2]) {
                    "pause" -> transfers.pause(tid)
                    "resume" -> transfers.resume(tid)
                    "cancel" -> transfers.cancel(tid)
                }
                sendJson(out, 200, JSONObject().put("ok", true))
                return
            }

            if (method == "POST" && path == "/api/sync/compare") {
                val b = jsonBody()
                val diffs = sessions.compareDirectories(b.getString("sessionId"), b.getString("localDir"), b.getString("remoteDir"))
                sendJson(out, 200, JSONObject().put("entries", diffs))
                return
            }

            if (method == "POST" && path == "/api/sync/apply") {
                val b = jsonBody()
                val sid = b.getString("sessionId")
                val dirMode = b.optString("direction", "both")
                val diffs = sessions.compareDirectories(sid, b.getString("localDir"), b.getString("remoteDir"))
                val uploads = mutableListOf<Triple<String, String, Boolean>>()
                val downloads = mutableListOf<Triple<String, String, Boolean>>()
                for (i in 0 until diffs.length()) {
                    val d = diffs.getJSONObject(i)
                    val st = d.getString("status")
                    val lp = d.getString("localPath")
                    val rp = d.getString("remotePath")
                    if ((st == "local-only" || st == "newer-local") && (dirMode == "local-to-remote" || dirMode == "both")) {
                        uploads.add(Triple(lp, rp, false))
                    } else if ((st == "remote-only" || st == "newer-remote") && (dirMode == "remote-to-local" || dirMode == "both")) {
                        downloads.add(Triple(lp, rp, false))
                    }
                }
                if (uploads.isNotEmpty()) transfers.enqueue(sid, "upload", uploads)
                if (downloads.isNotEmpty()) transfers.enqueue(sid, "download", downloads)
                sendJson(out, 200, JSONObject().put("queued", uploads.size + downloads.size))
                return
            }

            if (method == "POST" && path == "/api/logs/clear") {
                requireUi(); sessions.clearLogs(); sendJson(out, 200, JSONObject().put("ok", true)); return
            }

            sendJson(out, 404, JSONObject().put("error", "Not found: $method $path"))
        } catch (hk: HostKeyConflictException) {
            sendJson(out, 409, hk.toJson())
        } catch (he: HttpException) {
            val payload = JSONObject().put("error", he.message)
            he.extra?.let { ext ->
                val keys = ext.keys()
                while (keys.hasNext()) { val k = keys.next(); payload.put(k, ext.get(k)) }
            }
            sendJson(out, he.status, payload)
        } catch (e: Exception) {
            sendJson(out, 500, JSONObject().put("error", e.message ?: e.javaClass.simpleName))
        }
    }

    private fun buildSecurityJson(): JSONObject = JSONObject().apply {
        put("keyProtection", vault.keyProtection)
        put("dataDir", vault.dataDirectory)
        put("aiToken", vault.getAiToken())
        put("apiBaseUrl", "http://127.0.0.1:$port")
        put("mcpConfig", JSONObject().put("neoftp-android-api", JSONObject().apply {
            put("url", "http://127.0.0.1:$port")
            put("bearerToken", vault.getAiToken())
        }))
    }

    private fun serveStaticAsset(reqPath: String, out: OutputStream) {
        val clean = if (reqPath == "/" || reqPath.isEmpty()) "index.html"
        else reqPath.trimStart('/').replace("..", "")
        val assetPath = "web/$clean"

        val stream = runCatching { assets.open(assetPath) }.getOrNull()
            ?: runCatching { assets.open("web/index.html") }.getOrNull()
        if (stream == null) {
            writeResponse(out, 404, "text/plain", "Web assets missing".toByteArray())
            return
        }
        val bytes = stream.use { it.readBytes() }
        if (clean == "index.html" || (!clean.contains('.') && !clean.startsWith("assets/"))) {
            val html = String(bytes, Charsets.UTF_8)
            val inject = "<script>" +
                "window.__NEOFTP_TOKEN__=${JSONObject.quote(uiToken)};" +
                "window.neoftpAndroid={isAndroid:true,platform:'android'," +
                "openExternal:function(u){if(window.neoftpAndroidBridge)window.neoftpAndroidBridge.openExternal(String(u));}," +
                "requestAllFilesAccess:function(){if(window.neoftpAndroidBridge)window.neoftpAndroidBridge.requestAllFilesAccess();}" +
                "};" +
                "</script>"
            val patched = if (html.contains("</head>")) {
                html.replaceFirst("</head>", "$inject</head>")
            } else inject + html
            writeResponse(out, 200, "text/html; charset=utf-8", patched.toByteArray(Charsets.UTF_8))
        } else {
            val mime = when (clean.substringAfterLast('.', "").lowercase()) {
                "js", "mjs" -> "application/javascript; charset=utf-8"
                "css" -> "text/css; charset=utf-8"
                "html" -> "text/html; charset=utf-8"
                "json" -> "application/json; charset=utf-8"
                "svg" -> "image/svg+xml"
                "png" -> "image/png"
                "jpg", "jpeg" -> "image/jpeg"
                "webp" -> "image/webp"
                "woff2" -> "font/woff2"
                "woff" -> "font/woff"
                "ttf" -> "font/ttf"
                else -> "application/octet-stream"
            }
            writeResponse(out, 200, mime, bytes, cacheControl = "public, max-age=86400")
        }
    }

    private inner class WsConnection(
        private val sock: Socket,
        private val out: OutputStream,
    ) {
        private val writeLock = Any()
        private val shells = ConcurrentHashMap<String, TerminalShellHandle>()

        fun sendText(text: String): Boolean = synchronized(writeLock) {
            if (sock.isClosed) return false
            return runCatching {
                val payload = text.toByteArray(Charsets.UTF_8)
                out.write(0x81) // FIN + text frame
                when {
                    payload.size < 126 -> out.write(payload.size)
                    payload.size <= 65535 -> {
                        out.write(126)
                        out.write((payload.size ushr 8) and 0xff)
                        out.write(payload.size and 0xff)
                    }
                    else -> {
                        out.write(127)
                        val len = payload.size.toLong()
                        for (shift in 56 downTo 0 step 8) out.write(((len ushr shift) and 0xff).toInt())
                    }
                }
                out.write(payload)
                out.flush()
                true
            }.getOrDefault(false)
        }

        fun sendPong(payload: ByteArray) = synchronized(writeLock) {
            runCatching {
                out.write(0x8A)
                out.write(payload.size and 0x7f)
                out.write(payload)
                out.flush()
            }
        }

        fun handleMessage(raw: String) {
            val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return
            val op = msg.optString("op")
            val channelId = msg.optString("channelId")
            when (op) {
                "term:open" -> {
                    val sessionId = msg.optString("sessionId")
                    val cols = msg.optInt("cols", 80)
                    val rows = msg.optInt("rows", 24)
                    pool.submit {
                        try {
                            val sess = sessions.getConnectedSession(sessionId)
                            val handle = sess.adapter.openShell(
                                cols,
                                rows,
                                onOutput = { bytes ->
                                    sendText(JSONObject().apply {
                                        put("event", "term:data")
                                        put("payload", JSONObject().apply {
                                            put("channelId", channelId)
                                            put("data", String(bytes, Charsets.UTF_8))
                                        })
                                    }.toString())
                                },
                                onClose = {
                                    shells.remove(channelId)
                                    sendText(JSONObject().apply {
                                        put("event", "term:closed")
                                        put("payload", JSONObject().put("channelId", channelId))
                                    }.toString())
                                },
                            )
                            shells[channelId] = handle
                            sendText(JSONObject().apply {
                                put("event", "term:ready")
                                put("payload", JSONObject().put("channelId", channelId))
                            }.toString())
                        } catch (e: Exception) {
                            sendText(JSONObject().apply {
                                put("event", "term:error")
                                put("payload", JSONObject().apply {
                                    put("channelId", channelId)
                                    put("error", e.message ?: "Failed to open SSH shell")
                                })
                            }.toString())
                        }
                    }
                }
                "term:input" -> {
                    shells[channelId]?.write(msg.optString("data").toByteArray(Charsets.UTF_8))
                }
                "term:resize" -> {
                    shells[channelId]?.resize(msg.optInt("cols", 80), msg.optInt("rows", 24))
                }
                "term:close" -> {
                    shells.remove(channelId)?.close()
                }
            }
        }

        fun close() {
            shells.values.forEach { it.close() }
            shells.clear()
            runCatching { sock.close() }
        }
    }

    private fun handleWebSocket(
        sock: Socket,
        inp: BufferedInputStream,
        out: OutputStream,
        headers: Map<String, String>,
    ) {
        val key = headers["sec-websocket-key"] ?: run { sock.close(); return }
        val acceptBytes = MessageDigest.getInstance("SHA-1")
            .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray(Charsets.US_ASCII))
        val accept = Base64.encodeToString(acceptBytes, Base64.NO_WRAP)
        val resp = "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: $accept\r\n\r\n"
        out.write(resp.toByteArray(Charsets.US_ASCII))
        out.flush()

        val conn = WsConnection(sock, out)
        wsClients.add(conn)
        val dis = DataInputStream(inp)
        val fragBuffer = ByteArrayOutputStream()

        try {
            while (!sock.isClosed && running.get()) {
                val b0 = dis.readUnsignedByte()
                val fin = (b0 and 0x80) != 0
                val opcode = b0 and 0x0f
                val b1 = dis.readUnsignedByte()
                val masked = (b1 and 0x80) != 0
                var len = (b1 and 0x7f).toLong()
                if (len == 126L) len = dis.readUnsignedShort().toLong()
                else if (len == 127L) len = dis.readLong()

                val mask = if (masked) ByteArray(4).also { dis.readFully(it) } else null
                if (len > 8 * 1024 * 1024) break
                val payload = ByteArray(len.toInt()).also { dis.readFully(it) }
                if (mask != null) {
                    for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
                }
                when (opcode) {
                    0x8 -> break // close
                    0x9 -> conn.sendPong(payload)
                    0x1, 0x0 -> {
                        fragBuffer.write(payload)
                        if (fin) {
                            conn.handleMessage(String(fragBuffer.toByteArray(), Charsets.UTF_8))
                            fragBuffer.reset()
                        }
                    }
                }
            }
        } catch (_: EOFException) {
        } catch (_: Exception) {
        } finally {
            wsClients.remove(conn)
            conn.close()
        }
    }

    private fun readUntilHeadersEnd(inp: InputStream): ByteArray? {
        val baos = ByteArrayOutputStream()
        var state = 0
        while (baos.size() < 65536) {
            val b = inp.read()
            if (b < 0) return if (baos.size() == 0) null else baos.toByteArray()
            baos.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> return baos.toByteArray()
                b == '\r'.code -> 1
                else -> 0
            }
        }
        return null
    }

    private fun readExactBytes(inp: InputStream, count: Int): ByteArray {
        val out = ByteArray(count)
        var read = 0
        while (read < count) {
            val n = inp.read(out, read, count - read)
            if (n < 0) break
            read += n
        }
        return if (read == count) out else out.copyOf(read)
    }

    private fun sendJson(out: OutputStream, status: Int, obj: JSONObject) {
        writeResponse(out, status, "application/json; charset=utf-8", obj.toString().toByteArray(Charsets.UTF_8))
    }

    private fun writeResponse(
        out: OutputStream,
        status: Int,
        contentType: String,
        body: ByteArray,
        cacheControl: String = "no-store",
    ) {
        val reason = when (status) {
            200 -> "OK"; 201 -> "Created"; 204 -> "No Content"; 400 -> "Bad Request"
            401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"
            409 -> "Conflict"; 410 -> "Gone"; 413 -> "Payload Too Large"
            502 -> "Bad Gateway"; else -> "Internal Server Error"
        }
        val hdr = "HTTP/1.1 $status $reason\r\n" +
            "Content-Type: $contentType\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Cache-Control: $cacheControl\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "Connection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        if (body.isNotEmpty()) out.write(body)
        out.flush()
    }

    private fun streamFileResponse(out: OutputStream, file: File, downloadName: String) {
        val hdr = "HTTP/1.1 200 OK\r\n" +
            "Content-Type: application/octet-stream\r\n" +
            "Content-Length: ${file.length()}\r\n" +
            "Content-Disposition: attachment; filename=\"$downloadName\"\r\n" +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        FileInputStream(file).use { fis ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = fis.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
            }
        }
        out.flush()
    }

    private fun parseQuery(qs: String): Map<String, String> {
        if (qs.isBlank()) return emptyMap()
        val map = linkedMapOf<String, String>()
        for (pair in qs.split('&')) {
            val eq = pair.indexOf('=')
            if (eq > 0) {
                map[decodeUri(pair.substring(0, eq))] = decodeUri(pair.substring(eq + 1))
            } else if (pair.isNotEmpty()) {
                map[decodeUri(pair)] = ""
            }
        }
        return map
    }

    private fun decodeUri(s: String): String =
        runCatching { URLDecoder.decode(s, "UTF-8") }.getOrDefault(s)
}
