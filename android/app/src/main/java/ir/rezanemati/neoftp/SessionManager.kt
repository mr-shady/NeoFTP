package ir.rezanemati.neoftp

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class ManagedSession(
    val id: String,
    @Volatile var site: SiteRecord,
    @Volatile var adapter: RemoteAdapter,
    @Volatile var cwd: String,
    val connectedAt: Long = System.currentTimeMillis(),
    @Volatile var status: String = "connected", // connected | reconnecting | disconnected
    @Volatile var disconnectReason: String? = null,
    @Volatile var autoReconnect: Boolean = site.autoReconnect,
) {
    fun toSummaryJson(): JSONObject = JSONObject().apply {
        put("id", id)
        if (site.id.isNotBlank()) put("siteId", site.id)
        put("name", site.name)
        put("protocol", site.protocol)
        put("host", site.host)
        put("port", site.port)
        put("username", site.username)
        put("color", site.color)
        if (!site.iconUrl.isNullOrBlank()) put("iconUrl", site.iconUrl)
        put("cwd", cwd)
        put("connectedAt", connectedAt)
        put("status", status)
        if (!disconnectReason.isNullOrBlank()) put("disconnectReason", disconnectReason)
        put("autoReconnect", autoReconnect)
        put("aiAllowed", site.aiAllowed)
        if (!site.defaultLocalDir.isNullOrBlank()) put("defaultLocalDir", site.defaultLocalDir)
        if (!site.defaultViewMode.isNullOrBlank()) put("defaultViewMode", site.defaultViewMode)
        put("supportsExec", adapter.supportsExec)
        put("supportsTerminal", adapter.supportsTerminal)
        put("filesAvailable", adapter.filesAvailable)
        if (site.proxy != null && site.proxy?.type != "none") {
            put("proxyType", site.proxy?.type)
        }
    }
}

class SessionManager(
    private val vault: VaultStore,
    private val knownHosts: KnownHostsStore,
    private val broadcast: (event: String, payload: Any) -> Unit,
) {
    private val sessions = ConcurrentHashMap<String, ManagedSession>()
    private val logs = CopyOnWriteArrayList<LogEntry>()
    private val scheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "neoftp-keepalive").apply { isDaemon = true }
    }
    private val stopped = AtomicBoolean(false)

    init {
        scheduler.scheduleWithFixedDelay({ monitorConnections() }, 25, 25, TimeUnit.SECONDS)
    }

    fun shutdown() {
        stopped.set(true)
        scheduler.shutdownNow()
        for (s in sessions.values) {
            runCatching { s.adapter.close() }
        }
        sessions.clear()
    }

    fun log(level: String, source: String, message: String) {
        val entry = LogEntry(
            id = UUID.randomUUID().toString(),
            timestamp = System.currentTimeMillis(),
            level = level,
            source = source,
            message = message,
        )
        logs.add(entry)
        while (logs.size > 400) logs.removeAt(0)
        broadcast("log", entry.toJson())
    }

    fun getLogs(): JSONArray = JSONArray().apply { logs.forEach { put(it.toJson()) } }

    fun clearLogs() {
        logs.clear()
        broadcast("logs:cleared", JSONObject())
    }

    fun listSessionsJson(): JSONArray = JSONArray().apply {
        sessions.values.sortedBy { it.connectedAt }.forEach { put(it.toSummaryJson()) }
    }

    fun getSession(sessionId: String): ManagedSession {
        return sessions[sessionId] ?: throw HttpException(404, "Session not found or closed")
    }

    fun getConnectedSession(sessionId: String): ManagedSession {
        val s = getSession(sessionId)
        if (s.status != "connected" || !s.adapter.isConnected()) {
            val extra = JSONObject().apply {
                put("code", "SESSION_DISCONNECTED")
                put("sessionId", s.id)
                put("siteName", s.site.name)
                put("reason", s.disconnectReason ?: "Connection lost")
            }
            throw HttpException(410, "Session \"${s.site.name}\" is disconnected.", extra)
        }
        return s
    }

    fun createAdapter(site: SiteRecord): RemoteAdapter {
        val settings = vault.getSettings()
        return when (site.protocol) {
            "sftp", "ssh", "scp" -> SshFtpAdapter(site, settings, knownHosts)
            "ftp", "ftps-explicit", "ftps-implicit" -> FtpAdapter(site)
            "webdav", "webdavs" -> WebDavAdapter(site)
            "s3" -> S3Adapter(site)
            else -> throw HttpException(400, "Unsupported protocol: ${site.protocol}")
        }
    }

    fun connect(site: SiteRecord): ManagedSession {
        log("info", site.name, "Connecting via ${site.protocol.uppercase()} to ${site.host}:${site.port}...")
        val adapter = createAdapter(site)
        try {
            adapter.connect()
        } catch (hk: HostKeyConflictException) {
            throw hk
        } catch (e: Exception) {
            log("error", site.name, "Connection failed: ${e.message ?: e.javaClass.simpleName}")
            throw e
        }
        val cwd = adapter.initialCwd()
        val sess = ManagedSession(
            id = UUID.randomUUID().toString(),
            site = site,
            adapter = adapter,
            cwd = cwd,
        )
        sessions[sess.id] = sess
        if (site.id.isNotBlank() && vault.getSite(site.id) != null) {
            vault.markSiteConnected(site.id)
        }
        saveOpenSiteIds()
        broadcastSessions()
        log("success", site.name, "Connected to ${site.host}:${site.port} ($cwd)")
        return sess
    }

    fun disconnect(sessionId: String) {
        val sess = sessions.remove(sessionId) ?: return
        runCatching { sess.adapter.close() }
        saveOpenSiteIds()
        broadcastSessions()
        log("info", sess.site.name, "Disconnected.")
    }

    fun reconnect(sessionId: String): ManagedSession {
        val old = getSession(sessionId)
        val latestSite = vault.getSite(old.site.id) ?: old.site
        old.status = "reconnecting"
        broadcastSessions()
        runCatching { old.adapter.close() }

        val freshAdapter = createAdapter(latestSite)
        return try {
            freshAdapter.connect()
            old.site = latestSite
            old.adapter = freshAdapter
            old.status = "connected"
            old.disconnectReason = null
            if (old.cwd.isBlank()) old.cwd = freshAdapter.initialCwd()
            broadcastSessions()
            log("success", latestSite.name, "Reconnected cleanly to ${latestSite.host}:${latestSite.port}")
            old
        } catch (e: Exception) {
            old.status = "disconnected"
            old.disconnectReason = e.message ?: "Reconnect failed"
            broadcastSessions()
            throw e
        }
    }

    fun setCwd(sessionId: String, cwd: String) {
        sessions[sessionId]?.cwd = cwd
    }

    fun setAutoReconnect(sessionId: String, enabled: Boolean) {
        val sess = getSession(sessionId)
        sess.autoReconnect = enabled
        sess.site = sess.site.copy(autoReconnect = enabled)
        if (sess.site.id.isNotBlank() && vault.getSite(sess.site.id) != null) {
            vault.upsertSite(JSONObject().apply { put("autoReconnect", enabled) }, forceId = sess.site.id)
        }
        broadcastSessions()
    }

    fun syncSiteUpdate(site: SiteRecord) {
        for (sess in sessions.values) {
            if (sess.site.id == site.id) {
                sess.site = site
                sess.autoReconnect = site.autoReconnect
            }
        }
        broadcastSessions()
    }

    fun testConnection(site: SiteRecord): JSONObject {
        val adapter = createAdapter(site)
        return try {
            adapter.connect()
            adapter.close()
            JSONObject().apply { put("ok", true); put("message", "Connected cleanly (${site.protocol.uppercase()})") }
        } catch (hk: HostKeyConflictException) {
            throw hk
        } catch (e: Exception) {
            JSONObject().apply { put("ok", false); put("message", e.message ?: "Connection failed") }
        }
    }

    fun broadcastSessions() {
        broadcast("sessions", listSessionsJson())
    }

    private fun saveOpenSiteIds() {
        val ids = sessions.values.mapNotNull { s -> s.site.id.takeIf { it.isNotBlank() } }
        vault.setLastSessionSiteIds(ids)
    }

    private fun monitorConnections() {
        if (stopped.get()) return
        for (s in sessions.values) {
            if (s.status != "connected") continue
            val alive = runCatching { s.adapter.ping() }.getOrDefault(false)
            if (!alive) {
                if (s.autoReconnect) {
                    runCatching { reconnect(s.id) }
                } else {
                    s.status = "disconnected"
                    s.disconnectReason = "Connection timed out or dropped by server"
                    broadcastSessions()
                    log("warn", s.site.name, "Session disconnected: ${s.disconnectReason}")
                }
            }
        }
    }

    fun compareDirectories(sessionId: String, localDir: String, remoteDir: String): JSONArray {
        val sess = getConnectedSession(sessionId)
        val localFiles = (File(localDir).listFiles() ?: emptyArray())
            .filter { it.isFile }
            .associateBy { it.name }
        val remoteFiles = sess.adapter.list(remoteDir)
            .filter { it.type == "file" }
            .associateBy { it.name }

        val allNames = (localFiles.keys + remoteFiles.keys).sorted()
        val diffs = JSONArray()
        for (name in allNames) {
            val lf = localFiles[name]
            val rf = remoteFiles[name]
            val status = when {
                lf != null && rf == null -> "local-only"
                lf == null && rf != null -> "remote-only"
                lf != null && rf != null && lf.length() != rf.size ->
                    if (lf.lastModified() > rf.modifiedAt) "newer-local" else "newer-remote"
                else -> "same"
            }
            if (status != "same") {
                diffs.put(JSONObject().apply {
                    put("name", name)
                    put("status", status)
                    put("localPath", File(localDir, name).absolutePath)
                    put("remotePath", joinRemotePath(remoteDir, name))
                    if (lf != null) put("localSize", lf.length())
                    if (rf != null) put("remoteSize", rf.size)
                    if (lf != null) put("localMtime", lf.lastModified())
                    if (rf != null) put("remoteMtime", rf.modifiedAt)
                })
            }
        }
        return diffs
    }
}
