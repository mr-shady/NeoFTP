package ir.rezanemati.neoftp

import org.json.JSONArray
import org.json.JSONObject

data class ProxyConfig(
    val type: String = "none",
    val host: String? = null,
    val port: Int? = null,
    val username: String? = null,
    val password: String? = null,
) {
    fun toJson(includeSecrets: Boolean): JSONObject = JSONObject().apply {
        put("type", type)
        if (!host.isNullOrBlank()) put("host", host)
        if (port != null) put("port", port)
        if (!username.isNullOrBlank()) put("username", username)
        if (includeSecrets) {
            if (!password.isNullOrBlank()) put("password", password)
        } else {
            put("hasPassword", !password.isNullOrBlank())
        }
    }

    companion object {
        fun fromJson(obj: JSONObject?, existing: ProxyConfig? = null): ProxyConfig? {
            if (obj == null) return existing
            val pw = when {
                obj.has("password") && !obj.isNull("password") -> {
                    val v = obj.optString("password", "")
                    if (v.isEmpty()) existing?.password else v
                }
                else -> existing?.password
            }
            return ProxyConfig(
                type = obj.optString("type", existing?.type ?: "none"),
                host = obj.optString("host", "").ifBlank { null },
                port = if (obj.has("port") && !obj.isNull("port")) obj.optInt("port") else null,
                username = obj.optString("username", "").ifBlank { null },
                password = pw,
            )
        }
    }
}

data class JumpHostConfig(
    val enabled: Boolean = false,
    val host: String? = null,
    val port: Int? = null,
    val username: String? = null,
    val password: String? = null,
    val privateKeyPath: String? = null,
) {
    fun toJson(includeSecrets: Boolean): JSONObject = JSONObject().apply {
        put("enabled", enabled)
        if (!host.isNullOrBlank()) put("host", host)
        if (port != null) put("port", port)
        if (!username.isNullOrBlank()) put("username", username)
        if (!privateKeyPath.isNullOrBlank()) put("privateKeyPath", privateKeyPath)
        if (includeSecrets) {
            if (!password.isNullOrBlank()) put("password", password)
        } else {
            put("hasPassword", !password.isNullOrBlank())
        }
    }

    companion object {
        fun fromJson(obj: JSONObject?, existing: JumpHostConfig? = null): JumpHostConfig? {
            if (obj == null) return existing
            val pw = when {
                obj.has("password") && !obj.isNull("password") -> {
                    val v = obj.optString("password", "")
                    if (v.isEmpty()) existing?.password else v
                }
                else -> existing?.password
            }
            return JumpHostConfig(
                enabled = obj.optBoolean("enabled", existing?.enabled ?: false),
                host = obj.optString("host", "").ifBlank { null },
                port = if (obj.has("port") && !obj.isNull("port")) obj.optInt("port") else 22,
                username = obj.optString("username", "").ifBlank { null },
                password = pw,
                privateKeyPath = obj.optString("privateKeyPath", "").ifBlank { null },
            )
        }
    }
}

data class SiteRecord(
    val id: String,
    val name: String,
    val group: String? = null,
    val sortOrder: Double = 0.0,
    val color: String = "blue",
    val iconUrl: String? = null,
    val protocol: String = "sftp",
    val host: String = "",
    val port: Int = 22,
    val username: String = "",
    val authType: String = "password",
    val password: String? = null,
    val privateKeyPath: String? = null,
    val passphrase: String? = null,
    val defaultRemoteDir: String? = null,
    val defaultLocalDir: String? = null,
    val defaultViewMode: String? = null,
    val ftpPassive: Boolean = true,
    val webdavPath: String? = null,
    val bucket: String? = null,
    val region: String? = null,
    val endpoint: String? = null,
    val proxy: ProxyConfig? = null,
    val jumpHost: JumpHostConfig? = null,
    val aiAllowed: Boolean = true,
    val autoReconnect: Boolean = false,
    val notes: String? = null,
    val lastConnectedAt: Long? = null,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
) {
    fun toJson(includeSecrets: Boolean): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        if (!group.isNullOrBlank()) put("group", group)
        put("sortOrder", sortOrder)
        put("color", color)
        if (!iconUrl.isNullOrBlank()) put("iconUrl", iconUrl)
        put("protocol", protocol)
        put("host", host)
        put("port", port)
        put("username", username)
        put("authType", authType)
        if (!privateKeyPath.isNullOrBlank()) put("privateKeyPath", privateKeyPath)
        if (!defaultRemoteDir.isNullOrBlank()) put("defaultRemoteDir", defaultRemoteDir)
        if (!defaultLocalDir.isNullOrBlank()) put("defaultLocalDir", defaultLocalDir)
        if (!defaultViewMode.isNullOrBlank()) put("defaultViewMode", defaultViewMode)
        put("ftpPassive", ftpPassive)
        if (!webdavPath.isNullOrBlank()) put("webdavPath", webdavPath)
        if (!bucket.isNullOrBlank()) put("bucket", bucket)
        if (!region.isNullOrBlank()) put("region", region)
        if (!endpoint.isNullOrBlank()) put("endpoint", endpoint)
        if (proxy != null) put("proxy", proxy.toJson(includeSecrets))
        if (jumpHost != null) put("jumpHost", jumpHost.toJson(includeSecrets))
        put("aiAllowed", aiAllowed)
        put("autoReconnect", autoReconnect)
        if (!notes.isNullOrBlank()) put("notes", notes)
        if (lastConnectedAt != null) put("lastConnectedAt", lastConnectedAt)
        put("createdAt", createdAt)
        put("updatedAt", updatedAt)
        if (includeSecrets) {
            if (!password.isNullOrBlank()) put("password", password)
            if (!passphrase.isNullOrBlank()) put("passphrase", passphrase)
        } else {
            put("hasPassword", !password.isNullOrBlank())
            put("hasPassphrase", !passphrase.isNullOrBlank())
        }
    }

    companion object {
        fun fromJson(obj: JSONObject, existing: SiteRecord? = null): SiteRecord {
            val proto = obj.optString("protocol", existing?.protocol ?: "sftp")
            val defPort = defaultPortForProtocol(proto)
            val parsedPort = if (obj.has("port") && !obj.isNull("port")) {
                obj.optInt("port", defPort).takeIf { it > 0 } ?: defPort
            } else {
                existing?.port ?: defPort
            }

            fun resolveSecret(key: String, old: String?): String? {
                if (!obj.has(key) || obj.isNull(key)) return old
                val raw = obj.optString(key, "")
                return if (raw.isEmpty()) old else raw
            }

            return SiteRecord(
                id = obj.optString("id", "").ifBlank {
                    existing?.id ?: java.util.UUID.randomUUID().toString()
                },
                name = obj.optString("name", existing?.name ?: obj.optString("host", "Server")),
                group = if (obj.has("group")) obj.optString("group", "").ifBlank { null } else existing?.group,
                sortOrder = if (obj.has("sortOrder")) obj.optDouble("sortOrder", 0.0) else existing?.sortOrder ?: 0.0,
                color = obj.optString("color", existing?.color ?: "blue"),
                iconUrl = if (obj.has("iconUrl")) obj.optString("iconUrl", "").ifBlank { null } else existing?.iconUrl,
                protocol = proto,
                host = obj.optString("host", existing?.host ?: ""),
                port = parsedPort,
                username = obj.optString("username", existing?.username ?: ""),
                authType = obj.optString("authType", existing?.authType ?: "password"),
                password = resolveSecret("password", existing?.password),
                privateKeyPath = if (obj.has("privateKeyPath")) obj.optString("privateKeyPath", "").ifBlank { null } else existing?.privateKeyPath,
                passphrase = resolveSecret("passphrase", existing?.passphrase),
                defaultRemoteDir = if (obj.has("defaultRemoteDir")) obj.optString("defaultRemoteDir", "").ifBlank { null } else existing?.defaultRemoteDir,
                defaultLocalDir = if (obj.has("defaultLocalDir")) obj.optString("defaultLocalDir", "").ifBlank { null } else existing?.defaultLocalDir,
                defaultViewMode = if (obj.has("defaultViewMode")) obj.optString("defaultViewMode", "").ifBlank { null } else existing?.defaultViewMode,
                ftpPassive = if (obj.has("ftpPassive")) obj.optBoolean("ftpPassive", true) else existing?.ftpPassive ?: true,
                webdavPath = if (obj.has("webdavPath")) obj.optString("webdavPath", "").ifBlank { null } else existing?.webdavPath,
                bucket = if (obj.has("bucket")) obj.optString("bucket", "").ifBlank { null } else existing?.bucket,
                region = if (obj.has("region")) obj.optString("region", "").ifBlank { null } else existing?.region,
                endpoint = if (obj.has("endpoint")) obj.optString("endpoint", "").ifBlank { null } else existing?.endpoint,
                proxy = ProxyConfig.fromJson(obj.optJSONObject("proxy"), existing?.proxy),
                jumpHost = JumpHostConfig.fromJson(obj.optJSONObject("jumpHost"), existing?.jumpHost),
                aiAllowed = if (obj.has("aiAllowed")) obj.optBoolean("aiAllowed", true) else existing?.aiAllowed ?: true,
                autoReconnect = if (obj.has("autoReconnect")) obj.optBoolean("autoReconnect", false) else existing?.autoReconnect ?: false,
                notes = if (obj.has("notes")) obj.optString("notes", "").ifBlank { null } else existing?.notes,
                lastConnectedAt = if (obj.has("lastConnectedAt") && !obj.isNull("lastConnectedAt")) obj.optLong("lastConnectedAt") else existing?.lastConnectedAt,
                createdAt = existing?.createdAt ?: obj.optLong("createdAt", System.currentTimeMillis()),
                updatedAt = System.currentTimeMillis(),
            )
        }
    }
}

data class FileEntry(
    val name: String,
    val path: String,
    val type: String, // file | dir | symlink
    val size: Long,
    val modifiedAt: Long,
    val permissions: String? = null,
    val owner: String? = null,
    val group: String? = null,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", name)
        put("path", path)
        put("type", type)
        put("size", size)
        put("modifiedAt", modifiedAt)
        if (!permissions.isNullOrBlank()) put("permissions", permissions)
        if (!owner.isNullOrBlank()) put("owner", owner)
        if (!group.isNullOrBlank()) put("group", group)
    }
}

data class TransferItem(
    val id: String,
    val sessionId: String,
    val siteName: String,
    val direction: String, // upload | download
    val localPath: String,
    val remotePath: String,
    val fileName: String,
    val isDirectory: Boolean = false,
    @Volatile var status: String = "queued", // queued | running | paused | completed | failed | cancelled
    @Volatile var bytesTransferred: Long = 0,
    @Volatile var totalBytes: Long = 0,
    @Volatile var speedBps: Long = 0,
    @Volatile var etaSeconds: Int? = null,
    @Volatile var error: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
    @Volatile var startedAt: Long? = null,
    @Volatile var completedAt: Long? = null,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("sessionId", sessionId)
        put("siteName", siteName)
        put("direction", direction)
        put("localPath", localPath)
        put("remotePath", remotePath)
        put("fileName", fileName)
        put("isDirectory", isDirectory)
        put("status", status)
        put("bytesTransferred", bytesTransferred)
        put("totalBytes", totalBytes)
        put("speedBps", speedBps)
        if (etaSeconds != null) put("etaSeconds", etaSeconds) else put("etaSeconds", JSONObject.NULL)
        if (!error.isNullOrBlank()) put("error", error)
        put("createdAt", createdAt)
        if (startedAt != null) put("startedAt", startedAt)
        if (completedAt != null) put("completedAt", completedAt)
    }
}

data class HostKeyRecord(
    val hostKeyId: String,
    val host: String,
    val port: Int,
    val fingerprint: String,
    val algorithm: String? = null,
    val firstTrustedAt: Long,
    val lastVerifiedAt: Long,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("hostKeyId", hostKeyId)
        put("host", host)
        put("port", port)
        put("fingerprint", fingerprint)
        if (!algorithm.isNullOrBlank()) put("algorithm", algorithm)
        put("firstTrustedAt", firstTrustedAt)
        put("lastVerifiedAt", lastVerifiedAt)
    }

    companion object {
        fun fromJson(obj: JSONObject) = HostKeyRecord(
            hostKeyId = obj.getString("hostKeyId"),
            host = obj.getString("host"),
            port = obj.optInt("port", 22),
            fingerprint = obj.getString("fingerprint"),
            algorithm = obj.optString("algorithm", "").ifBlank { null },
            firstTrustedAt = obj.optLong("firstTrustedAt", System.currentTimeMillis()),
            lastVerifiedAt = obj.optLong("lastVerifiedAt", System.currentTimeMillis()),
        )
    }
}

data class LogEntry(
    val id: String,
    val timestamp: Long,
    val level: String, // info | success | warn | error | command | ai
    val source: String,
    val message: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("timestamp", timestamp)
        put("level", level)
        put("source", source)
        put("message", message)
    }
}

class HttpException(
    val status: Int,
    override val message: String,
    val extra: JSONObject? = null,
) : RuntimeException(message)

class HostKeyConflictException(
    val code: String, // HOST_KEY_UNTRUSTED | HOST_KEY_MISMATCH
    val hostKeyId: String,
    val host: String,
    val port: Int,
    val fingerprint: String,
    val previousFingerprint: String? = null,
) : RuntimeException(
    if (code == "HOST_KEY_MISMATCH") {
        "WARNING: Remote host key for $hostKeyId has CHANGED! Expected $previousFingerprint, got $fingerprint."
    } else {
        "Host key verification required for $hostKeyId ($fingerprint)"
    }
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("error", message)
        put("hostKey", JSONObject().apply {
            put("code", code)
            put("hostKeyId", hostKeyId)
            put("host", host)
            put("port", port)
            put("fingerprint", fingerprint)
            if (previousFingerprint != null) put("previousFingerprint", previousFingerprint)
        })
    }
}

fun defaultPortForProtocol(protocol: String): Int = when (protocol) {
    "sftp", "ssh", "scp" -> 22
    "ftps-implicit" -> 990
    "webdav" -> 80
    "webdavs", "s3" -> 443
    else -> 21
}

fun normalizeRemotePath(input: String): String {
    val clean = input.replace('\\', '/').trim()
    if (clean.isEmpty() || clean == "/") return "/"
    val stack = mutableListOf<String>()
    for (part in clean.split('/')) {
        when (part) {
            "", "." -> Unit
            ".." -> if (stack.isNotEmpty()) stack.removeAt(stack.lastIndex)
            else -> stack.add(part)
        }
    }
    return "/" + stack.joinToString("/")
}

fun joinRemotePath(base: String, name: String): String {
    val normBase = normalizeRemotePath(base)
    val cleanName = name.replace('\\', '/').trim('/')
    if (cleanName.isEmpty()) return normBase
    return if (normBase == "/") "/$cleanName" else "$normBase/$cleanName"
}

fun remoteBasename(path: String): String {
    val norm = normalizeRemotePath(path)
    if (norm == "/") return "/"
    return norm.substringAfterLast('/')
}

fun remoteParent(path: String): String {
    val norm = normalizeRemotePath(path)
    if (norm == "/") return "/"
    val idx = norm.lastIndexOf('/')
    return if (idx <= 0) "/" else norm.substring(0, idx)
}

fun formatPermissions(mode: Int): String {
    val perms = charArrayOf(
        if ((mode and 256) != 0) 'r' else '-',
        if ((mode and 128) != 0) 'w' else '-',
        if ((mode and 64) != 0) 'x' else '-',
        if ((mode and 32) != 0) 'r' else '-',
        if ((mode and 16) != 0) 'w' else '-',
        if ((mode and 8) != 0) 'x' else '-',
        if ((mode and 4) != 0) 'r' else '-',
        if ((mode and 2) != 0) 'w' else '-',
        if ((mode and 1) != 0) 'x' else '-',
    )
    return String(perms)
}

fun mediaMimeForPath(path: String): String {
    return when (path.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "bmp" -> "image/bmp"
        "ico" -> "image/x-icon"
        "svg" -> "image/svg+xml"
        "avif" -> "image/avif"
        "mp4", "m4v" -> "video/mp4"
        "webm" -> "video/webm"
        "mov" -> "video/quicktime"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        "flac" -> "audio/flac"
        "m4a" -> "audio/mp4"
        "pdf" -> "application/pdf"
        else -> "application/octet-stream"
    }
}

fun defaultSettingsJson(): JSONObject = JSONObject().apply {
    put("theme", "obsidian")
    put("lang", "en")
    put("iconPack", "vscode")
    put("viewMode", "details")
    put("showHiddenFiles", true)
    put("showHiddenFolders", true)
    put("showSiteProtocol", true)
    put("hiddenProtocols", JSONArray())
    put("defaultEditor", "builtin")
    put("customEditorPath", "")
    put("transferMode", "auto")
    put("conflictPolicy", "overwrite")
    put("maxConcurrentTransfers", 4)
    put("preserveTimestamps", true)
    put("verifyHostKeys", true)
    put("doubleClickAction", "edit")
    put("confirmDelete", true)
    put("thumbnailsEnabled", true)
    put("maxPreviewMb", 15)
    put("siteGroupOrder", JSONArray())
    put("siteGroupIcons", JSONObject())
    put("bookmarks", JSONArray())
    put("globalProxy", ProxyConfig().toJson(true))
    put("aiPolicy", JSONObject().apply {
        put("mode", "readonly")
        put("allowLocalFs", false)
        put("allowExec", false)
        put("maxReadBytes", 2 * 1024 * 1024)
    })
}

fun sanitizePublicSettings(settings: JSONObject): JSONObject {
    val copy = JSONObject(settings.toString())
    val proxy = copy.optJSONObject("globalProxy")
    if (proxy != null) {
        val hasPw = proxy.optString("password", "").isNotBlank()
        proxy.remove("password")
        proxy.put("hasPassword", hasPw)
    }
    return copy
}
