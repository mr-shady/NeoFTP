package ir.rezanemati.neoftp

import android.os.Environment
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

class LocalFiles(private val appFilesDir: File) {

    fun homeDir(): String {
        val ext = Environment.getExternalStorageDirectory()
        if (ext != null && ext.exists() && ext.canRead()) {
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (downloads != null && downloads.exists() && downloads.canRead()) {
                return downloads.absolutePath
            }
            return ext.absolutePath
        }
        return appFilesDir.absolutePath
    }

    fun listRoots(): JSONArray {
        val roots = linkedSetOf<String>()
        val ext = Environment.getExternalStorageDirectory()
        if (ext != null && ext.exists() && ext.canRead()) {
            roots.add(ext.absolutePath)
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (downloads != null && downloads.exists()) roots.add(downloads.absolutePath)
            val docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
            if (docs != null && docs.exists()) roots.add(docs.absolutePath)
        }
        roots.add(appFilesDir.absolutePath)
        return JSONArray(roots.toList())
    }

    private fun resolveDir(target: String?): File {
        val raw = target?.takeIf { it.isNotBlank() } ?: homeDir()
        return File(raw)
    }

    fun listDir(target: String?): JSONObject {
        val dir = resolveDir(target)
        if (!dir.exists() || !dir.isDirectory) {
            throw HttpException(400, "Local directory does not exist: ${dir.absolutePath}")
        }
        val children = dir.listFiles()
            ?: throw HttpException(403, "Storage permission required to read: ${dir.absolutePath}")
        val entries = children.map { f ->
            FileEntry(
                name = f.name,
                path = f.absolutePath,
                type = if (f.isDirectory) "dir" else "file",
                size = if (f.isDirectory) 0L else f.length(),
                modifiedAt = f.lastModified(),
                permissions = buildString {
                    append(if (f.canRead()) 'r' else '-')
                    append(if (f.canWrite()) 'w' else '-')
                    append(if (f.canExecute()) 'x' else '-')
                }
            )
        }.sortedWith(compareBy<FileEntry> { it.type != "dir" }.thenBy { it.name.lowercase() })

        return JSONObject().apply {
            put("cwd", dir.absolutePath)
            put("entries", JSONArray().apply { entries.forEach { put(it.toJson()) } })
        }
    }

    fun readFile(filePath: String, maxBytes: Int): JSONObject {
        val file = File(filePath)
        if (!file.exists() || file.isDirectory) throw HttpException(404, "File not found: $filePath")
        if (file.length() > maxBytes) {
            throw HttpException(413, "File too large (${file.length()} bytes > limit $maxBytes)")
        }
        val bytes = file.readBytes()
        val isBinary = isLikelyBinary(bytes)
        return JSONObject().apply {
            put("path", file.absolutePath)
            put("size", bytes.size)
            put("isBinary", isBinary)
            put("content", if (isBinary) "" else String(bytes, Charsets.UTF_8))
        }
    }

    fun readMedia(filePath: String, maxBytes: Int): Pair<ByteArray, String> {
        val file = File(filePath)
        if (!file.exists() || file.isDirectory) throw HttpException(404, "File not found: $filePath")
        if (file.length() > maxBytes) throw HttpException(413, "Media exceeds preview size limit")
        return Pair(file.readBytes(), mediaMimeForPath(file.absolutePath))
    }

    fun writeFile(filePath: String, content: String): Long {
        val file = File(filePath)
        file.parentFile?.mkdirs()
        val bytes = content.toByteArray(Charsets.UTF_8)
        file.writeBytes(bytes)
        return bytes.size.toLong()
    }

    fun mkdir(dirPath: String) {
        val dir = File(dirPath)
        if (!dir.mkdirs() && !dir.exists()) {
            throw HttpException(500, "Failed to create directory: $dirPath")
        }
    }

    fun rename(oldPath: String, newPath: String) {
        val src = File(oldPath)
        val dst = File(newPath)
        if (!src.exists()) throw HttpException(404, "Source not found: $oldPath")
        dst.parentFile?.mkdirs()
        if (!src.renameTo(dst)) throw HttpException(500, "Rename failed")
    }

    fun copy(sourcePath: String, destPath: String): String {
        val src = File(sourcePath)
        if (!src.exists()) throw HttpException(404, "Source not found: $sourcePath")
        val target = File(destPath)
        target.parentFile?.mkdirs()
        src.copyRecursively(target, overwrite = true)
        return target.absolutePath
    }

    fun delete(paths: List<String>) {
        for (p in paths) {
            val f = File(p)
            if (f.exists()) f.deleteRecursively()
        }
    }

    fun savePickedUploadTemp(name: String, stream: java.io.InputStream): File {
        val dir = File(appFilesDir, ".neoftp-tmp").apply { mkdirs() }
        val safe = File(name).name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val out = File(dir, "${System.currentTimeMillis()}-$safe")
        FileOutputStream(out).use { fos -> stream.copyTo(fos) }
        return out
    }

    companion object {
        fun isLikelyBinary(bytes: ByteArray): Boolean {
            val sample = bytes.size.coerceAtMost(4096)
            for (i in 0 until sample) {
                if (bytes[i].toInt() == 0) return true
            }
            return false
        }
    }
}
