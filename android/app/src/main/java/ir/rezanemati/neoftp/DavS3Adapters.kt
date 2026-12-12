package ir.rezanemati.neoftp

import okhttp3.Credentials
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import org.w3c.dom.Element
import org.xml.sax.InputSource
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.StringReader
import javax.xml.parsers.DocumentBuilderFactory
import java.net.URI
import java.net.URLEncoder
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class WebDavAdapter(private val site: SiteRecord) : RemoteAdapter {
    override val supportsExec: Boolean = false
    override val supportsTerminal: Boolean = false
    override val filesAvailable: Boolean = true

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val baseUrl: String by lazy {
        val scheme = if (site.protocol == "webdavs") "https" else "http"
        val defaultPort = if (scheme == "https") 443 else 80
        val portPart = if (site.port != defaultPort) ":${site.port}" else ""
        val prefix = site.webdavPath?.trim()?.trim('/')?.let { if (it.isEmpty()) "" else "/$it" } ?: ""
        "$scheme://${site.host}$portPart$prefix"
    }

    private fun authHeader(): String? =
        if (site.username.isNotBlank() || !site.password.isNullOrEmpty()) {
            Credentials.basic(site.username, site.password ?: "")
        } else null

    private fun fullUrl(remotePath: String): String {
        val norm = normalizeRemotePath(remotePath)
        val encoded = norm.split('/').joinToString("/") { seg ->
            if (seg.isEmpty()) "" else URLEncoder.encode(seg, "UTF-8").replace("+", "%20")
        }
        return "$baseUrl$encoded"
    }

    private fun Request.Builder.withAuth(): Request.Builder = apply {
        authHeader()?.let { header("Authorization", it) }
    }

    override fun connect() {
        list("/")
    }

    override fun close() = Unit
    override fun isConnected(): Boolean = true
    override fun ping(): Boolean = runCatching {
        val req = Request.Builder().url("$baseUrl/").method("OPTIONS", null).withAuth().build()
        client.newCall(req).execute().use { it.isSuccessful || it.code == 405 }
    }.getOrDefault(false)

    override fun initialCwd(): String = normalizeRemotePath(site.defaultRemoteDir ?: "/")

    override fun list(remotePath: String): List<FileEntry> {
        val norm = normalizeRemotePath(remotePath)
        val url = fullUrl(norm).let { if (it.endsWith('/')) it else "$it/" }
        val body = """<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><allprop/></propfind>"""
            .toRequestBody("application/xml".toMediaType())
        val req = Request.Builder().url(url).method("PROPFIND", body)
            .header("Depth", "1").withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful && resp.code != 207) {
                throw HttpException(resp.code, "WebDAV PROPFIND failed: HTTP ${resp.code}")
            }
            val xml = resp.body?.string().orEmpty()
            return parsePropfind(xml, norm)
        }
    }

    private fun parsePropfind(xml: String, baseDir: String): List<FileEntry> {
        val out = mutableListOf<FileEntry>()
        val dbf = DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware = true
            setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        }
        val doc = dbf.newDocumentBuilder().parse(InputSource(StringReader(xml)))
        val selfPath = URI(fullUrl(baseDir)).rawPath.trimEnd('/')
        val resps = doc.getElementsByTagNameNS("*", "response")
        for (i in 0 until resps.length) {
            val el = resps.item(i) as? Element ?: continue
            val href = el.getElementsByTagNameNS("*", "href").item(0)?.textContent?.trim().orEmpty()
            val isCol = el.getElementsByTagNameNS("*", "collection").length > 0
            val size = el.getElementsByTagNameNS("*", "getcontentlength").item(0)?.textContent?.trim()?.toLongOrNull() ?: 0L
            val rawPath = runCatching { URI(href).rawPath }.getOrDefault(href).trimEnd('/')
            if (rawPath != selfPath && rawPath.isNotEmpty()) {
                val name = java.net.URLDecoder.decode(rawPath.substringAfterLast('/'), "UTF-8")
                if (name.isNotEmpty()) {
                    out.add(FileEntry(
                        name = name,
                        path = joinRemotePath(baseDir, name),
                        type = if (isCol) "dir" else "file",
                        size = if (isCol) 0L else size,
                        modifiedAt = System.currentTimeMillis(),
                    ))
                }
            }
        }
        return out
    }

    override fun statSize(remotePath: String): Long? = runCatching {
        val req = Request.Builder().url(fullUrl(remotePath)).head().withAuth().build()
        client.newCall(req).execute().use { resp ->
            resp.header("Content-Length")?.toLongOrNull()
        }
    }.getOrNull()

    override fun readText(remotePath: String, maxBytes: Int): Triple<Long, Boolean, String> {
        val bytes = readBinary(remotePath, maxBytes)
        val bin = LocalFiles.isLikelyBinary(bytes)
        return Triple(bytes.size.toLong(), bin, if (bin) "" else String(bytes, Charsets.UTF_8))
    }

    override fun readBinary(remotePath: String, maxBytes: Int): ByteArray {
        val req = Request.Builder().url(fullUrl(remotePath)).get().withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV GET failed: HTTP ${resp.code}")
            val bytes = resp.body?.bytes() ?: ByteArray(0)
            if (bytes.size > maxBytes) throw HttpException(413, "File exceeds preview limit")
            return bytes
        }
    }

    override fun writeText(remotePath: String, content: String): Long {
        val bytes = content.toByteArray(Charsets.UTF_8)
        val req = Request.Builder().url(fullUrl(remotePath))
            .put(bytes.toRequestBody("application/octet-stream".toMediaType()))
            .withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV PUT failed: HTTP ${resp.code}")
        }
        return bytes.size.toLong()
    }

    override fun mkdir(remotePath: String) {
        val req = Request.Builder().url(fullUrl(remotePath)).method("MKCOL", null).withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful && resp.code != 405) throw HttpException(resp.code, "WebDAV MKCOL failed: HTTP ${resp.code}")
        }
    }

    override fun rename(oldPath: String, newPath: String) {
        copyOrMove(oldPath, newPath, move = true)
    }

    override fun copy(sourcePath: String, destPath: String): String {
        val target = normalizeRemotePath(destPath)
        copyOrMove(sourcePath, target, move = false)
        return target
    }

    private fun copyOrMove(src: String, dst: String, move: Boolean) {
        val req = Request.Builder().url(fullUrl(src))
            .method(if (move) "MOVE" else "COPY", null)
            .header("Destination", fullUrl(dst))
            .header("Overwrite", "T")
            .withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV ${if (move) "MOVE" else "COPY"} failed")
        }
    }

    override fun delete(remotePath: String, isDir: Boolean) {
        val req = Request.Builder().url(fullUrl(remotePath)).delete().withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV DELETE failed: HTTP ${resp.code}")
        }
    }

    override fun chmod(remotePath: String, mode: Int) = Unit

    override fun uploadFile(
        localFile: File,
        remotePath: String,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val total = localFile.length()
        val body = object : okhttp3.RequestBody() {
            override fun contentType() = "application/octet-stream".toMediaType()
            override fun contentLength() = total
            override fun writeTo(sink: BufferedSink) {
                var sent = 0L
                onProgress(0L, total)
                FileInputStream(localFile).use { fis ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelFlag.get()) throw TransferAbortException()
                        val n = fis.read(buf)
                        if (n < 0) break
                        sink.write(buf, 0, n)
                        sent += n
                        onProgress(sent, total)
                    }
                }
            }
        }
        val req = Request.Builder().url(fullUrl(remotePath)).put(body).withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV upload failed: HTTP ${resp.code}")
        }
    }

    override fun downloadFile(
        remotePath: String,
        localFile: File,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val req = Request.Builder().url(fullUrl(remotePath)).get().withAuth().build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "WebDAV download failed: HTTP ${resp.code}")
            val body = resp.body ?: throw HttpException(500, "Empty WebDAV body")
            val total = body.contentLength().coerceAtLeast(0L)
            localFile.parentFile?.mkdirs()
            var rec = 0L
            onProgress(0L, total)
            FileOutputStream(localFile).use { fos ->
                body.byteStream().use { ins ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelFlag.get()) throw TransferAbortException()
                        val n = ins.read(buf)
                        if (n < 0) break
                        fos.write(buf, 0, n)
                        rec += n
                        onProgress(rec, total)
                    }
                }
            }
        }
    }
}

class S3Adapter(private val site: SiteRecord) : RemoteAdapter {
    override val supportsExec: Boolean = false
    override val supportsTerminal: Boolean = false
    override val filesAvailable: Boolean = true

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val region = site.region?.ifBlank { null } ?: "us-east-1"
    private val bucket = site.bucket?.ifBlank { null }
        ?: throw HttpException(400, "S3 Bucket name is required")

    private fun baseEndpoint(): String {
        val custom = site.endpoint?.trim()?.trimEnd('/')
        if (!custom.isNullOrEmpty()) {
            return if (custom.startsWith("http://") || custom.startsWith("https://")) custom else "https://$custom"
        }
        val cleanHost = site.host.trim().trimEnd('/')
        if (cleanHost.startsWith("http://") || cleanHost.startsWith("https://")) return cleanHost
        return "https://$cleanHost"
    }

    private fun signedRequest(
        method: String,
        objectKey: String?,
        query: Map<String, String> = emptyMap(),
        payloadBytes: ByteArray = ByteArray(0),
        extraHeaders: Map<String, String> = emptyMap(),
    ): Request {
        val endpoint = baseEndpoint()
        val uri = URI(endpoint)
        val encodedKey = objectKey?.trimStart('/')?.split('/')?.joinToString("/") {
            URLEncoder.encode(it, "UTF-8").replace("+", "%20")
        }.orEmpty()
        val canonicalUri = "/$bucket" + if (encodedKey.isNotEmpty()) "/$encodedKey" else ""
        val canonicalQuery = query.entries.sortedBy { it.key }.joinToString("&") {
            "${URLEncoder.encode(it.key, "UTF-8")}=${URLEncoder.encode(it.value, "UTF-8")}"
        }
        val url = "$endpoint$canonicalUri" + if (canonicalQuery.isNotEmpty()) "?$canonicalQuery" else ""

        val now = Date()
        val amzDate = SimpleDateFormat("yyyyMMdd'T'HHmmss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.format(now)
        val dateStamp = amzDate.substring(0, 8)
        val payloadHash = sha256Hex(payloadBytes)
        val hostHeader = uri.host + if (uri.port > 0) ":${uri.port}" else ""

        val headers = sortedMapOf(
            "host" to hostHeader,
            "x-amz-content-sha256" to payloadHash,
            "x-amz-date" to amzDate,
        )
        for ((k, v) in extraHeaders) headers[k.lowercase()] = v.trim()

        val signedHeaders = headers.keys.joinToString(";")
        val canonicalHeaders = headers.entries.joinToString("\n") { "${it.key}:${it.value}" } + "\n"
        val canonicalRequest = "$method\n$canonicalUri\n$canonicalQuery\n$canonicalHeaders\n$signedHeaders\n$payloadHash"
        val scope = "$dateStamp/$region/s3/aws4_request"
        val stringToSign = "AWS4-HMAC-SHA256\n$amzDate\n$scope\n${sha256Hex(canonicalRequest.toByteArray())}"

        val kSecret = ("AWS4" + (site.password ?: "")).toByteArray(Charsets.UTF_8)
        val kDate = hmacSha256(kSecret, dateStamp)
        val kRegion = hmacSha256(kDate, region)
        val kService = hmacSha256(kRegion, "s3")
        val kSigning = hmacSha256(kService, "aws4_request")
        val sig = hmacSha256(kSigning, stringToSign).joinToString("") { "%02x".format(it) }
        val auth = "AWS4-HMAC-SHA256 Credential=${site.username}/$scope, SignedHeaders=$signedHeaders, Signature=$sig"

        val b = Request.Builder().url(url)
        when (method) {
            "GET" -> b.get()
            "HEAD" -> b.head()
            "DELETE" -> b.delete()
            else -> b.method(method, payloadBytes.toRequestBody("application/octet-stream".toMediaType()))
        }
        b.header("Authorization", auth)
        for ((k, v) in headers) if (k != "host") b.header(k, v)
        return b.build()
    }

    override fun connect() {
        list("/")
    }

    override fun close() = Unit
    override fun isConnected(): Boolean = true
    override fun ping(): Boolean = runCatching { list("/"); true }.getOrDefault(false)
    override fun initialCwd(): String = normalizeRemotePath(site.defaultRemoteDir ?: "/")

    override fun list(remotePath: String): List<FileEntry> {
        val norm = normalizeRemotePath(remotePath)
        val prefix = norm.trimStart('/').let { if (it.isEmpty()) "" else "$it/" }
        val req = signedRequest(
            "GET",
            null,
            query = mapOf("list-type" to "2", "delimiter" to "/", "prefix" to prefix),
        )
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 ListObjectsV2 failed: HTTP ${resp.code}")
            return parseListObjectsXml(resp.body?.string().orEmpty(), norm, prefix)
        }
    }

    private fun parseListObjectsXml(xml: String, baseDir: String, prefix: String): List<FileEntry> {
        val out = mutableListOf<FileEntry>()
        val dbf = DocumentBuilderFactory.newInstance().apply {
            setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        }
        val doc = dbf.newDocumentBuilder().parse(InputSource(StringReader(xml)))
        val prefixes = doc.getElementsByTagName("CommonPrefixes")
        for (i in 0 until prefixes.length) {
            val el = prefixes.item(i) as? Element ?: continue
            val key = el.getElementsByTagName("Prefix").item(0)?.textContent?.trim().orEmpty()
            val rel = key.removePrefix(prefix).trim('/')
            if (rel.isNotEmpty()) {
                out.add(FileEntry(rel, joinRemotePath(baseDir, rel), "dir", 0L, System.currentTimeMillis()))
            }
        }
        val contents = doc.getElementsByTagName("Contents")
        for (i in 0 until contents.length) {
            val el = contents.item(i) as? Element ?: continue
            val key = el.getElementsByTagName("Key").item(0)?.textContent?.trim().orEmpty()
            val size = el.getElementsByTagName("Size").item(0)?.textContent?.trim()?.toLongOrNull() ?: 0L
            val rel = key.removePrefix(prefix).trim('/')
            if (rel.isNotEmpty() && !key.endsWith("/")) {
                out.add(FileEntry(rel, joinRemotePath(baseDir, rel), "file", size, System.currentTimeMillis()))
            }
        }
        return out
    }

    override fun statSize(remotePath: String): Long? = runCatching {
        val req = signedRequest("HEAD", remotePath)
        client.newCall(req).execute().use { it.header("Content-Length")?.toLongOrNull() }
    }.getOrNull()

    override fun readText(remotePath: String, maxBytes: Int): Triple<Long, Boolean, String> {
        val bytes = readBinary(remotePath, maxBytes)
        val bin = LocalFiles.isLikelyBinary(bytes)
        return Triple(bytes.size.toLong(), bin, if (bin) "" else String(bytes, Charsets.UTF_8))
    }

    override fun readBinary(remotePath: String, maxBytes: Int): ByteArray {
        val req = signedRequest("GET", remotePath)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 GET failed: HTTP ${resp.code}")
            val bytes = resp.body?.bytes() ?: ByteArray(0)
            if (bytes.size > maxBytes) throw HttpException(413, "Object exceeds preview limit")
            return bytes
        }
    }

    override fun writeText(remotePath: String, content: String): Long {
        val bytes = content.toByteArray(Charsets.UTF_8)
        val req = signedRequest("PUT", remotePath, payloadBytes = bytes)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 PUT failed: HTTP ${resp.code}")
        }
        return bytes.size.toLong()
    }

    override fun mkdir(remotePath: String) {
        val key = normalizeRemotePath(remotePath).trimStart('/') + "/"
        val req = signedRequest("PUT", key)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 folder marker failed: HTTP ${resp.code}")
        }
    }

    override fun rename(oldPath: String, newPath: String) {
        val cleanOld = normalizeRemotePath(oldPath).trimStart('/')
        val srcHeader = URLEncoder.encode("/$bucket/$cleanOld", "UTF-8").replace("+", "%20")
        val req = signedRequest("PUT", newPath, extraHeaders = mapOf("x-amz-copy-source" to srcHeader))
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 rename/copy failed: HTTP ${resp.code}")
        }
        delete(oldPath, false)
    }

    override fun copy(sourcePath: String, destPath: String): String {
        val dst = normalizeRemotePath(destPath)
        val cleanSrc = normalizeRemotePath(sourcePath).trimStart('/')
        val srcHeader = URLEncoder.encode("/$bucket/$cleanSrc", "UTF-8").replace("+", "%20")
        val req = signedRequest("PUT", dst, extraHeaders = mapOf("x-amz-copy-source" to srcHeader))
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 copy failed: HTTP ${resp.code}")
        }
        return dst
    }

    override fun delete(remotePath: String, isDir: Boolean) {
        val key = if (isDir) normalizeRemotePath(remotePath).trimStart('/') + "/" else remotePath
        val req = signedRequest("DELETE", key)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 DELETE failed: HTTP ${resp.code}")
        }
    }

    override fun chmod(remotePath: String, mode: Int) = Unit

    override fun uploadFile(
        localFile: File,
        remotePath: String,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val bytes = localFile.readBytes()
        onProgress(bytes.size.toLong() / 2, bytes.size.toLong())
        val req = signedRequest("PUT", remotePath, payloadBytes = bytes)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 upload failed: HTTP ${resp.code}")
        }
        onProgress(bytes.size.toLong(), bytes.size.toLong())
    }

    override fun downloadFile(
        remotePath: String,
        localFile: File,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val req = signedRequest("GET", remotePath)
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw HttpException(resp.code, "S3 download failed: HTTP ${resp.code}")
            val body = resp.body ?: throw HttpException(500, "Empty S3 response")
            val total = body.contentLength().coerceAtLeast(0L)
            localFile.parentFile?.mkdirs()
            var rec = 0L
            FileOutputStream(localFile).use { fos ->
                body.byteStream().use { ins ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelFlag.get()) throw TransferAbortException()
                        val n = ins.read(buf)
                        if (n < 0) break
                        fos.write(buf, 0, n)
                        rec += n
                        onProgress(rec, total)
                    }
                }
            }
        }
    }

    companion object {
        private fun sha256Hex(data: ByteArray): String =
            MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

        private fun hmacSha256(key: ByteArray, data: String): ByteArray =
            Mac.getInstance("HmacSHA256").apply {
                init(SecretKeySpec(key, "HmacSHA256"))
            }.doFinal(data.toByteArray(Charsets.UTF_8))
    }
}
