package ir.rezanemati.neoftp

import android.util.Base64
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URI
import java.util.concurrent.TimeUnit

object NetHelpers {
    const val GITHUB_REPO = "mr-shady/NeoFTP"

    private val ssrfSafeDns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val addrs = Dns.SYSTEM.lookup(hostname)
            for (addr in addrs) {
                if (isPrivateOrLoopback(addr)) {
                    throw HttpException(400, "Blocked private or loopback address: $hostname")
                }
            }
            return addrs
        }
    }

    private val safeHttpClient = OkHttpClient.Builder()
        .dns(ssrfSafeDns)
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    val publicHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun isPrivateOrLoopback(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress ||
            addr.isLinkLocalAddress || addr.isSiteLocalAddress ||
            addr.isMulticastAddress
        ) return true
        val bytes = addr.address
        if (addr is Inet4Address && bytes.size == 4) {
            val b0 = bytes[0].toInt() and 0xff
            val b1 = bytes[1].toInt() and 0xff
            if (b0 == 0 || b0 == 10 || b0 == 127) return true
            if (b0 == 100 && b1 in 64..127) return true // CGNAT 100.64/10
            if (b0 == 169 && b1 == 254) return true
            if (b0 == 172 && b1 in 16..31) return true
            if (b0 == 192 && b1 == 168) return true
        } else if (bytes.size == 16) {
            val b0 = bytes[0].toInt() and 0xff
            if ((b0 and 0xfe) == 0xfc) return true // ULA fc00::/7
        }
        return false
    }

    fun fetchFavicon(rawUrl: String): JSONObject {
        val clean = rawUrl.trim()
        if (clean.isEmpty()) return JSONObject().apply { put("ok", false); put("error", "URL is required") }
        val normalized = if (clean.startsWith("http://") || clean.startsWith("https://")) clean else "https://$clean"
        val uri = runCatching { URI(normalized) }.getOrNull()
            ?: return JSONObject().apply { put("ok", false); put("error", "Invalid URL") }
        val host = uri.host
            ?: return JSONObject().apply { put("ok", false); put("error", "Invalid hostname") }
        val origin = "${uri.scheme}://$host${if (uri.port > 0) ":${uri.port}" else ""}"

        val candidates = linkedSetOf<String>()
        runCatching {
            val htmlReq = Request.Builder().url(normalized)
                .header("User-Agent", "Mozilla/5.0 NeoFTP/1.0").build()
            safeHttpClient.newCall(htmlReq).execute().use { resp ->
                if (resp.isSuccessful) {
                    val body = resp.body?.string()?.take(200_000).orEmpty()
                    val linkRegex = Regex("<link[^>]+rel=[\"'][^\"']*icon[^\"']*[\"'][^>]*>", RegexOption.IGNORE_CASE)
                    val hrefRegex = Regex("href=[\"']([^\"']+)[\"']", RegexOption.IGNORE_CASE)
                    for (tag in linkRegex.findAll(body)) {
                        val href = hrefRegex.find(tag.value)?.groupValues?.getOrNull(1) ?: continue
                        val abs = runCatching { URI(origin).resolve(href).toString() }.getOrNull()
                        if (abs != null && (abs.startsWith("http://") || abs.startsWith("https://"))) {
                            candidates.add(abs)
                        }
                    }
                }
            }
        }
        candidates.add("$origin/favicon.ico")
        candidates.add("$origin/apple-touch-icon.png")
        candidates.add("https://www.google.com/s2/favicons?sz=64&domain=${java.net.URLEncoder.encode(host, "UTF-8")}")

        for (iconUrl in candidates) {
            val dataUrl = runCatching {
                val req = Request.Builder().url(iconUrl)
                    .header("User-Agent", "Mozilla/5.0 NeoFTP/1.0").build()
                safeHttpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val mime = resp.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                    val bytes = resp.body?.bytes() ?: return@use null
                    if (bytes.isEmpty() || bytes.size > 512 * 1024) return@use null
                    val finalMime = if (mime.startsWith("image/")) mime else "image/png"
                    "data:$finalMime;base64,${Base64.encodeToString(bytes, Base64.NO_WRAP)}"
                }
            }.getOrNull()
            if (dataUrl != null) {
                return JSONObject().apply {
                    put("ok", true)
                    put("iconUrl", dataUrl)
                    put("sourceUrl", iconUrl)
                }
            }
        }
        return JSONObject().apply {
            put("ok", false)
            put("error", "No favicon found at $origin")
        }
    }

    fun checkGitHubUpdate(currentVersion: String): JSONObject {
        val fallbackUrl = "https://github.com/$GITHUB_REPO/releases/latest"
        return try {
            val req = Request.Builder()
                .url("https://api.github.com/repos/$GITHUB_REPO/releases/latest")
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "NeoFTP/$currentVersion Android")
                .build()
            publicHttpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return JSONObject().apply {
                        put("currentVersion", currentVersion)
                        put("latestVersion", currentVersion)
                        put("hasUpdate", false)
                        put("releaseUrl", fallbackUrl)
                        put("error", if (resp.code == 404) "No published release yet" else "GitHub HTTP ${resp.code}")
                    }
                }
                val json = JSONObject(resp.body?.string() ?: "{}")
                val latest = json.optString("tag_name", currentVersion).removePrefix("v").removePrefix("V")
                val assets = json.optJSONArray("assets")
                var apkUrl: String? = null
                var apkName: String? = null
                var apkSize = 0L
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val a = assets.getJSONObject(i)
                        val name = a.optString("name", "")
                        if (name.endsWith(".apk", ignoreCase = true)) {
                            apkUrl = a.optString("browser_download_url", "").ifBlank { null }
                            apkName = name
                            apkSize = a.optLong("size", 0L)
                            break
                        }
                    }
                }
                JSONObject().apply {
                    put("currentVersion", currentVersion)
                    put("latestVersion", latest)
                    put("hasUpdate", compareSemver(latest, currentVersion) > 0)
                    put("releaseUrl", json.optString("html_url", fallbackUrl))
                    if (apkUrl != null) put("downloadUrl", apkUrl) else put("downloadUrl", JSONObject.NULL)
                    if (apkName != null) put("assetName", apkName) else put("assetName", JSONObject.NULL)
                    put("assetSize", apkSize)
                    put("publishedAt", json.optString("published_at", ""))
                    put("releaseNotes", json.optString("body", ""))
                }
            }
        } catch (e: Exception) {
            JSONObject().apply {
                put("currentVersion", currentVersion)
                put("latestVersion", currentVersion)
                put("hasUpdate", false)
                put("releaseUrl", fallbackUrl)
                put("error", e.message ?: "Unable to reach GitHub")
            }
        }
    }

    fun compareSemver(a: String, b: String): Int {
        val pa = a.split('.').map { it.takeWhile { c -> c.isDigit() }.toIntOrNull() ?: 0 }
        val pb = b.split('.').map { it.takeWhile { c -> c.isDigit() }.toIntOrNull() ?: 0 }
        val max = maxOf(pa.size, pb.size)
        for (i in 0 until max) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }
}
