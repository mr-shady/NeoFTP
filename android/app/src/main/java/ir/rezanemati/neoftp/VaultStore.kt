package ir.rezanemati.neoftp

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import org.w3c.dom.Element
import org.xml.sax.InputSource
import java.io.File
import java.io.StringReader
import javax.xml.parsers.DocumentBuilderFactory
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

interface MasterKeyProvider {
    val keyProtectionLabel: String
    fun getOrCreateKey(dataDir: File): ByteArray
}

class AndroidKeyStoreKeyProvider(
    private val alias: String = "neoftp_vault_master_wrap_v1",
) : MasterKeyProvider {
    override val keyProtectionLabel: String = "android-keystore"

    override fun getOrCreateKey(dataDir: File): ByteArray {
        val wrappedFile = File(dataDir, "vault.key")
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val wrapKey = getOrCreateWrapKey(ks)

        if (wrappedFile.exists()) {
            val env = JSONObject(wrappedFile.readText(Charsets.UTF_8))
            val iv = Base64.getDecoder().decode(env.getString("iv"))
            val enc = Base64.getDecoder().decode(env.getString("data"))
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, wrapKey, GCMParameterSpec(128, iv))
            return cipher.doFinal(enc)
        }

        val rawKey = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, wrapKey)
        val encrypted = cipher.doFinal(rawKey)
        val payload = JSONObject().apply {
            put("v", 1)
            put("alg", "android-keystore-aes256gcm")
            put("iv", Base64.getEncoder().encodeToString(cipher.iv))
            put("data", Base64.getEncoder().encodeToString(encrypted))
        }
        dataDir.mkdirs()
        wrappedFile.writeText(payload.toString(2), Charsets.UTF_8)
        return rawKey
    }

    private fun getOrCreateWrapKey(ks: KeyStore): SecretKey {
        val entry = ks.getEntry(alias, null) as? KeyStore.SecretKeyEntry
        if (entry != null) return entry.secretKey
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }
}

class InMemoryKeyProvider(
    private val key: ByteArray = ByteArray(32) { (it + 1).toByte() },
) : MasterKeyProvider {
    override val keyProtectionLabel: String = "local-file"
    override fun getOrCreateKey(dataDir: File): ByteArray = key
}

class VaultStore(
    private val dataDir: File,
    private val keyProvider: MasterKeyProvider = AndroidKeyStoreKeyProvider(),
) {
    private val lock = Any()
    private val vaultFile = File(dataDir, "vault.enc")
    private val random = SecureRandom()
    private val masterKey: SecretKeySpec

    private var sites: MutableList<SiteRecord> = mutableListOf()
    private var settings: JSONObject = defaultSettingsJson()
    private var aiToken: String = newTokenHex()
    private var lastOpenSessionSiteIds: MutableList<String> = mutableListOf()

    init {
        dataDir.mkdirs()
        val keyBytes = keyProvider.getOrCreateKey(dataDir)
        require(keyBytes.size == 32) { "Vault master key must be 32 bytes" }
        masterKey = SecretKeySpec(keyBytes, "AES")
        load()
    }

    val keyProtection: String get() = keyProvider.keyProtectionLabel
    val dataDirectory: String get() = dataDir.absolutePath

    private fun newTokenHex(): String {
        val b = ByteArray(32)
        random.nextBytes(b)
        return b.joinToString("") { "%02x".format(it) }
    }

    private fun load() = synchronized(lock) {
        if (!vaultFile.exists()) {
            persist()
            return
        }
        val env = JSONObject(vaultFile.readText(Charsets.UTF_8))
        val iv = Base64.getDecoder().decode(env.getString("iv"))
        val tag = Base64.getDecoder().decode(env.getString("tag"))
        val data = Base64.getDecoder().decode(env.getString("data"))
        val combined = ByteArray(data.size + tag.size)
        System.arraycopy(data, 0, combined, 0, data.size)
        System.arraycopy(tag, 0, combined, data.size, tag.size)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, masterKey, GCMParameterSpec(128, iv))
        val plain = String(cipher.doFinal(combined), Charsets.UTF_8)
        val root = JSONObject(plain)

        sites = mutableListOf()
        val sArr = root.optJSONArray("sites") ?: JSONArray()
        for (i in 0 until sArr.length()) {
            sites.add(SiteRecord.fromJson(sArr.getJSONObject(i)))
        }
        val def = defaultSettingsJson()
        val savedSettings = root.optJSONObject("settings")
        if (savedSettings != null) {
            mergeJsonInto(def, savedSettings)
        }
        settings = def
        aiToken = root.optString("aiToken", "").ifBlank { newTokenHex() }
        lastOpenSessionSiteIds = mutableListOf()
        val lastArr = root.optJSONArray("lastOpenSessionSiteIds") ?: JSONArray()
        for (i in 0 until lastArr.length()) {
            val id = lastArr.optString(i, "")
            if (id.isNotBlank()) lastOpenSessionSiteIds.add(id)
        }
    }

    private fun persist() = synchronized(lock) {
        val root = JSONObject().apply {
            put("version", 1)
            put("sites", JSONArray().apply { sites.forEach { put(it.toJson(true)) } })
            put("settings", settings)
            put("aiToken", aiToken)
            put("lastOpenSessionSiteIds", JSONArray(lastOpenSessionSiteIds))
        }
        val iv = ByteArray(12).also { random.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, masterKey, GCMParameterSpec(128, iv))
        val encrypted = cipher.doFinal(root.toString().toByteArray(Charsets.UTF_8))
        val dataLen = encrypted.size - 16
        val data = encrypted.copyOfRange(0, dataLen)
        val tag = encrypted.copyOfRange(dataLen, encrypted.size)
        val env = JSONObject().apply {
            put("v", 1)
            put("alg", "aes-256-gcm")
            put("iv", Base64.getEncoder().encodeToString(iv))
            put("tag", Base64.getEncoder().encodeToString(tag))
            put("data", Base64.getEncoder().encodeToString(data))
        }
        val tmp = File(dataDir, "vault.enc.tmp")
        tmp.writeText(env.toString(), Charsets.UTF_8)
        if (vaultFile.exists()) vaultFile.delete()
        tmp.renameTo(vaultFile)
    }

    fun listSites(): List<SiteRecord> = synchronized(lock) {
        sites.sortedWith(compareBy<SiteRecord> { it.sortOrder }.thenBy { it.name.lowercase() })
    }

    fun getSite(id: String): SiteRecord? = synchronized(lock) { sites.find { it.id == id } }

    fun upsertSite(obj: JSONObject, forceId: String? = null): SiteRecord = synchronized(lock) {
        val id = forceId ?: obj.optString("id", "").ifBlank { UUID.randomUUID().toString() }
        val idx = sites.indexOfFirst { it.id == id }
        val existing = if (idx >= 0) sites[idx] else null
        val rec = SiteRecord.fromJson(obj, existing).let {
            if (existing == null && !obj.has("sortOrder")) {
                it.copy(id = id, sortOrder = sites.size.toDouble())
            } else {
                it.copy(id = id)
            }
        }
        if (idx >= 0) sites[idx] = rec else sites.add(rec)
        persist()
        rec
    }

    fun deleteSite(id: String): Boolean = synchronized(lock) {
        val removed = sites.removeAll { it.id == id }
        if (removed) persist()
        removed
    }

    fun markSiteConnected(id: String) = synchronized(lock) {
        val idx = sites.indexOfFirst { it.id == id }
        if (idx >= 0) {
            sites[idx] = sites[idx].copy(lastConnectedAt = System.currentTimeMillis())
            persist()
        }
    }

    fun reorderSites(body: JSONObject): Pair<List<SiteRecord>, JSONArray> = synchronized(lock) {
        val groupOrder = body.optJSONArray("groupOrder")
        if (groupOrder != null) {
            settings.put("siteGroupOrder", groupOrder)
        }
        val updates = body.optJSONArray("sites")
        if (updates != null) {
            for (i in 0 until updates.length()) {
                val u = updates.getJSONObject(i)
                val id = u.optString("id", "")
                val idx = sites.indexOfFirst { it.id == id }
                if (idx >= 0) {
                    sites[idx] = sites[idx].copy(
                        group = if (u.has("group")) u.optString("group", "").ifBlank { null } else sites[idx].group,
                        sortOrder = u.optDouble("sortOrder", sites[idx].sortOrder),
                    )
                }
            }
        }
        persist()
        Pair(listSites(), settings.optJSONArray("siteGroupOrder") ?: JSONArray())
    }

    fun renameSiteGroup(oldName: String, newName: String, icon: String?): Pair<List<SiteRecord>, JSONObject> =
        synchronized(lock) {
            val trimmedNew = newName.trim()
            sites.forEachIndexed { idx, s ->
                if (s.group == oldName) {
                    sites[idx] = s.copy(group = trimmedNew)
                }
            }
            val order = settings.optJSONArray("siteGroupOrder") ?: JSONArray()
            val updatedOrder = JSONArray()
            for (i in 0 until order.length()) {
                val g = order.optString(i)
                updatedOrder.put(if (g == oldName) trimmedNew else g)
            }
            settings.put("siteGroupOrder", updatedOrder)
            val icons = settings.optJSONObject("siteGroupIcons") ?: JSONObject()
            val oldIcon = icons.optString(oldName, "")
            icons.remove(oldName)
            if (!icon.isNullOrBlank()) icons.put(trimmedNew, icon)
            else if (oldIcon.isNotBlank()) icons.put(trimmedNew, oldIcon)
            settings.put("siteGroupIcons", icons)
            persist()
            Pair(listSites(), getPublicSettings())
        }

    fun bulkSetSiteAi(aiAllowed: Boolean, siteIds: JSONArray?): List<SiteRecord> = synchronized(lock) {
        val filterIds = if (siteIds != null) {
            (0 until siteIds.length()).map { siteIds.optString(it) }.toSet()
        } else null
        sites.forEachIndexed { idx, s ->
            if (filterIds == null || filterIds.contains(s.id)) {
                sites[idx] = s.copy(aiAllowed = aiAllowed)
            }
        }
        persist()
        listSites()
    }

    fun getSettings(): JSONObject = synchronized(lock) { JSONObject(settings.toString()) }
    fun getPublicSettings(): JSONObject = synchronized(lock) { sanitizePublicSettings(settings) }

    fun updateSettings(patch: JSONObject): JSONObject = synchronized(lock) {
        val currentProxyPw = settings.optJSONObject("globalProxy")?.optString("password", "")
        mergeJsonInto(settings, patch)
        val proxy = settings.optJSONObject("globalProxy")
        if (proxy != null && proxy.optString("password", "").isBlank() && !currentProxyPw.isNullOrBlank()) {
            proxy.put("password", currentProxyPw)
        }
        persist()
        getPublicSettings()
    }

    fun getAiToken(): String = synchronized(lock) { aiToken }

    fun rotateAiToken(): String = synchronized(lock) {
        aiToken = newTokenHex()
        persist()
        aiToken
    }

    fun getLastSessionSiteIds(): List<String> = synchronized(lock) { lastOpenSessionSiteIds.toList() }

    fun setLastSessionSiteIds(ids: List<String>) = synchronized(lock) {
        val clean = ids.distinct().filter { it.isNotBlank() }
        if (clean != lastOpenSessionSiteIds) {
            lastOpenSessionSiteIds = clean.toMutableList()
            persist()
        }
    }

    fun importSites(format: String, content: String): List<SiteRecord> = synchronized(lock) {
        val parsed = when (format) {
            "json" -> parseJsonSites(content)
            "winscp-ini" -> parseWinScpIni(content)
            "filezilla-xml" -> parseFileZillaXml(content)
            "cyberduck" -> parseCyberduckBookmark(content)
            "mobaxterm" -> parseMobaXtermIni(content)
            "ssh-config" -> parseSshConfig(content)
            else -> throw HttpException(400, "Unsupported import format: $format")
        }
        val imported = mutableListOf<SiteRecord>()
        for (obj in parsed) {
            obj.remove("id")
            imported.add(upsertSite(obj))
        }
        imported
    }

    companion object {
        fun decodeWinScpPassword(hex: String, username: String, hostname: String): String? {
            val clean = hex.trim()
            if (clean.length < 8 || clean.length % 2 != 0 || !clean.matches(Regex("^[0-9a-fA-F]+$"))) {
                return null
            }
            var pos = 0
            fun nextByte(): Int {
                if (pos + 2 > clean.length) return -1
                val v = clean.substring(pos, pos + 2).toInt(16)
                pos += 2
                return (v xor 0xa3).inv() and 0xff
            }
            val flag = nextByte()
            if (flag < 0) return null
            val length = if (flag == 0xff) {
                val ver = nextByte()
                if (ver != 0) return null
                nextByte()
            } else flag
            val skip = nextByte()
            if (length < 0 || skip < 0) return null
            pos += skip * 2
            if (pos + length * 2 > clean.length) return null
            val out = ByteArray(length)
            for (i in 0 until length) {
                val b = nextByte()
                if (b < 0) return null
                out[i] = b.toByte()
            }
            val decoded = String(out, Charsets.UTF_8)
            val key = "$username$hostname"
            return if (flag == 0xff) {
                if (decoded.startsWith(key)) decoded.substring(key.length) else null
            } else decoded
        }

        private fun mergeJsonInto(target: JSONObject, patch: JSONObject) {
            val keys = patch.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = patch.get(k)
                if (v is JSONObject && target.optJSONObject(k) != null) {
                    mergeJsonInto(target.getJSONObject(k), v)
                } else {
                    target.put(k, v)
                }
            }
        }

        private fun parseJsonSites(content: String): List<JSONObject> {
            val trimmed = content.trim()
            val arr = if (trimmed.startsWith("[")) JSONArray(trimmed)
            else JSONObject(trimmed).optJSONArray("sites") ?: return emptyList()
            return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
        }

        private fun parseSshConfig(content: String): List<JSONObject> {
            val out = mutableListOf<JSONObject>()
            var cur: JSONObject? = null
            for (rawLine in content.lines()) {
                val line = rawLine.trim()
                if (line.isEmpty() || line.startsWith("#")) continue
                val parts = line.split(Regex("\\s+"), limit = 2)
                if (parts.size < 2) continue
                val key = parts[0].lowercase()
                val value = parts[1].trim()
                if (key == "host") {
                    if (value != "*" && !value.contains('*')) {
                        val firstAlias = value.split(Regex("\\s+")).first()
                        cur = JSONObject().apply {
                            put("name", firstAlias)
                            put("protocol", "sftp")
                            put("host", firstAlias)
                            put("port", 22)
                            put("group", "SSH Config")
                        }
                        out.add(cur)
                    } else {
                        cur = null
                    }
                } else if (cur != null) {
                    when (key) {
                        "hostname" -> cur.put("host", value)
                        "port" -> cur.put("port", value.toIntOrNull() ?: 22)
                        "user" -> cur.put("username", value)
                        "identityfile" -> cur.apply {
                            put("authType", "key")
                            put("privateKeyPath", value)
                        }
                    }
                }
            }
            return out
        }

        private fun parseWinScpIni(content: String): List<JSONObject> {
            val out = mutableListOf<JSONObject>()
            var section = ""
            val map = linkedMapOf<String, String>()
            fun flushSection() {
                if (!section.startsWith("Sessions\\") || map["HostName"].isNullOrBlank()) return
                val pathPart = section.removePrefix("Sessions\\").replace("%20", " ")
                val segments = pathPart.split('/').filter { it.isNotBlank() }
                val name = segments.lastOrNull() ?: pathPart
                val group = if (segments.size > 1) segments.dropLast(1).joinToString(" / ") else "WinSCP Import"
                val fsProto = map["FSProtocol"]?.toIntOrNull() ?: 0
                val ftps = map["Ftps"]?.toIntOrNull() ?: 0
                val protocol = when (fsProto) {
                    0 -> "sftp"
                    1 -> "scp"
                    2 -> when (ftps) {
                        1 -> "ftps-implicit"
                        2, 3 -> "ftps-explicit"
                        else -> "ftp"
                    }
                    3 -> if (map["WebdavSecure"] == "1") "webdavs" else "webdav"
                    4 -> "s3"
                    else -> "sftp"
                }
                val host = map["HostName"]!!
                val user = map["UserName"] ?: ""
                val pwHex = map["Password"] ?: ""
                val decodedPw = decodeWinScpPassword(pwHex, user, host)
                out.add(JSONObject().apply {
                    put("name", name)
                    put("group", group)
                    put("protocol", protocol)
                    put("host", host)
                    put("port", map["PortNumber"]?.toIntOrNull() ?: defaultPortForProtocol(protocol))
                    put("username", user)
                    if (!decodedPw.isNullOrEmpty()) put("password", decodedPw)
                    put("ftpPassive", map["FtpPasvMode"] != "0")
                    map["RemoteDirectory"]?.let { put("defaultRemoteDir", it) }
                })
            }
            for (raw in content.lines()) {
                val line = raw.trim()
                if (line.startsWith("[") && line.endsWith("]")) {
                    flushSection()
                    section = line.substring(1, line.length - 1)
                    map.clear()
                } else {
                    val eq = line.indexOf('=')
                    if (eq > 0) {
                        map[line.substring(0, eq).trim()] = line.substring(eq + 1).trim()
                    }
                }
            }
            flushSection()
            return out
        }

        private fun parseFileZillaXml(content: String): List<JSONObject> {
            val out = mutableListOf<JSONObject>()
            val dbf = DocumentBuilderFactory.newInstance().apply {
                setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
            }
            val doc = dbf.newDocumentBuilder().parse(InputSource(StringReader(content)))
            val servers = doc.getElementsByTagName("Server")
            for (i in 0 until servers.length) {
                val el = servers.item(i) as? Element ?: continue
                fun tag(name: String): String? =
                    (el.getElementsByTagName(name).item(0)?.textContent)?.trim()?.ifBlank { null }
                val host = tag("Host") ?: continue
                val fzProto = tag("Protocol")?.toIntOrNull() ?: 0
                val proto = when (fzProto) {
                    1 -> "sftp"
                    3 -> "ftps-implicit"
                    4 -> "ftps-explicit"
                    else -> "ftp"
                }
                val rawPass = tag("Pass")
                val pw = if (rawPass != null) {
                    runCatching { String(Base64.getDecoder().decode(rawPass), Charsets.UTF_8) }.getOrNull()
                } else null

                var folderName: String? = null
                var p = el.parentNode
                while (p != null) {
                    if (p.nodeName == "Folder") {
                        val txt = p.firstChild?.nodeValue?.trim()?.ifBlank { null }
                        if (txt != null) { folderName = txt; break }
                    }
                    p = p.parentNode
                }

                out.add(JSONObject().apply {
                    put("name", tag("Name") ?: host)
                    put("group", folderName ?: "FileZilla Import")
                    put("protocol", proto)
                    put("host", host)
                    put("port", tag("Port")?.toIntOrNull() ?: defaultPortForProtocol(proto))
                    put("username", tag("User") ?: "")
                    if (!pw.isNullOrEmpty()) put("password", pw)
                    put("ftpPassive", tag("PasvMode") != "MODE_ACTIVE")
                    tag("RemoteDir")?.let { put("defaultRemoteDir", it) }
                })
            }
            return out
        }

        private fun parseCyberduckBookmark(content: String): List<JSONObject> {
            val map = mutableMapOf<String, String>()
            val regex = Regex("<key>([^<]+)</key>\\s*<string>([^<]*)</string>")
            for (m in regex.findAll(content)) {
                map[m.groupValues[1]] = m.groupValues[2]
            }
            val host = map["Hostname"] ?: return emptyList()
            val proto = when (map["Protocol"]?.lowercase()) {
                "sftp" -> "sftp"
                "ftp" -> "ftp"
                "ftps" -> "ftps-explicit"
                "dav" -> "webdav"
                "davs" -> "webdavs"
                "s3" -> "s3"
                else -> "sftp"
            }
            return listOf(JSONObject().apply {
                put("name", map["Nickname"] ?: host)
                put("group", "Cyberduck Import")
                put("protocol", proto)
                put("host", host)
                put("port", map["Port"]?.toIntOrNull() ?: defaultPortForProtocol(proto))
                put("username", map["Username"] ?: "")
            })
        }

        private fun parseMobaXtermIni(content: String): List<JSONObject> {
            val out = mutableListOf<JSONObject>()
            for (raw in content.lines()) {
                val eq = raw.indexOf('=')
                if (eq <= 0 || !raw.contains('#')) continue
                val name = raw.substring(0, eq).trim()
                val rest = raw.substring(eq + 1)
                val body = rest.substringAfter('#', "")
                val parts = body.split('%')
                if (parts.size < 4) continue
                val typeCode = parts[0].trim()
                val host = parts[1].trim()
                if (host.isBlank()) continue
                val proto = when (typeCode) {
                    "7" -> "ftp"
                    "8" -> "sftp"
                    "0" -> "ssh"
                    else -> continue
                }
                out.add(JSONObject().apply {
                    put("name", name)
                    put("group", "MobaXterm Import")
                    put("protocol", proto)
                    put("host", host)
                    put("port", parts[2].toIntOrNull() ?: defaultPortForProtocol(proto))
                    put("username", parts[3].trim())
                })
            }
            return out
        }
    }
}

class KnownHostsStore(private val dataDir: File) {
    private val lock = Any()
    private val file = File(dataDir, "known_hosts.json")
    private val records = linkedMapOf<String, HostKeyRecord>()

    init {
        dataDir.mkdirs()
        load()
    }

    private fun load(): Unit = synchronized(lock) {
        if (!file.exists()) return
        runCatching {
            val arr = JSONArray(file.readText(Charsets.UTF_8))
            for (i in 0 until arr.length()) {
                val rec = HostKeyRecord.fromJson(arr.getJSONObject(i))
                records[rec.hostKeyId] = rec
            }
        }
    }

    private fun save() = synchronized(lock) {
        val arr = JSONArray().apply { records.values.forEach { put(it.toJson()) } }
        file.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun list(): List<HostKeyRecord> = synchronized(lock) { records.values.toList() }

    fun keyId(host: String, port: Int): String = "${host.trim().lowercase()}:$port"

    fun checkOrThrow(host: String, port: Int, fingerprint: String, algorithm: String? = null) =
        synchronized(lock) {
            val id = keyId(host, port)
            val existing = records[id]
            if (existing == null) {
                throw HostKeyConflictException("HOST_KEY_UNTRUSTED", id, host, port, fingerprint)
            }
            if (existing.fingerprint != fingerprint) {
                throw HostKeyConflictException(
                    "HOST_KEY_MISMATCH",
                    id,
                    host,
                    port,
                    fingerprint,
                    existing.fingerprint,
                )
            }
            records[id] = existing.copy(
                lastVerifiedAt = System.currentTimeMillis(),
                algorithm = algorithm ?: existing.algorithm,
            )
            save()
        }

    fun trust(host: String, port: Int, fingerprint: String, algorithm: String? = null): HostKeyRecord =
        synchronized(lock) {
            val id = keyId(host, port)
            val now = System.currentTimeMillis()
            val prev = records[id]
            val rec = HostKeyRecord(
                hostKeyId = id,
                host = host,
                port = port,
                fingerprint = fingerprint,
                algorithm = algorithm ?: prev?.algorithm,
                firstTrustedAt = prev?.firstTrustedAt ?: now,
                lastVerifiedAt = now,
            )
            records[id] = rec
            save()
            rec
        }

    fun remove(hostKeyId: String) = synchronized(lock) {
        if (records.remove(hostKeyId) != null) save()
    }
}
