package ir.rezanemati.neoftp

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class TransferEngine(
    private val sessions: SessionManager,
    private val broadcast: (event: String, payload: Any) -> Unit,
    @Volatile private var maxConcurrent: Int = 4,
) {
    private val items = CopyOnWriteArrayList<TransferItem>()
    private val cancelFlags = ConcurrentHashMap<String, AtomicBoolean>()
    private val activeLock = Any()
    private var runningCount = 0
    private val executor: ExecutorService = Executors.newCachedThreadPool { r ->
        Thread(r, "neoftp-transfer").apply { isDaemon = true }
    }

    fun setMaxConcurrent(n: Int) {
        maxConcurrent = n.coerceIn(1, 6)
        pumpQueue()
    }

    fun shutdown() {
        cancelFlags.values.forEach { it.set(true) }
        executor.shutdownNow()
    }

    fun listJson(): JSONArray = JSONArray().apply { items.forEach { put(it.toJson()) } }

    fun createTrackedTransfer(
        sessionId: String,
        siteName: String,
        direction: String,
        fileName: String,
        localPath: String,
        remotePath: String,
        totalBytes: Long,
        cancelFlag: AtomicBoolean = AtomicBoolean(false),
    ): TrackedTransferHandle {
        val item = TransferItem(
            id = UUID.randomUUID().toString(),
            sessionId = sessionId,
            siteName = siteName,
            direction = direction,
            localPath = localPath,
            remotePath = remotePath,
            fileName = fileName,
            status = "running",
            totalBytes = totalBytes,
            startedAt = System.currentTimeMillis(),
        )
        items.add(0, item)
        cancelFlags[item.id] = cancelFlag
        trimHistory()
        broadcast("transfer", item.toJson())
        return TrackedTransferHandle(item, cancelFlag)
    }

    inner class TrackedTransferHandle(
        private val item: TransferItem,
        val cancelFlag: AtomicBoolean,
    ) {
        private var lastEmit = 0L
        private var lastBytes = 0L

        fun progress(done: Long, total: Long) {
            val now = System.currentTimeMillis()
            item.bytesTransferred = done
            if (total > 0) item.totalBytes = total
            val dt = (now - lastEmit).coerceAtLeast(1)
            if (now - lastEmit >= 120 || done == total) {
                val delta = (done - lastBytes).coerceAtLeast(0)
                item.speedBps = (delta * 1000L) / dt
                item.etaSeconds = if (item.speedBps > 0 && item.totalBytes > done) {
                    ((item.totalBytes - done) / item.speedBps).toInt()
                } else null
                lastEmit = now
                lastBytes = done
                broadcast("transfer", item.toJson())
            }
        }

        fun complete(finalBytes: Long) {
            if (item.status == "cancelled" || item.status == "paused") return
            item.status = "completed"
            item.bytesTransferred = finalBytes
            if (item.totalBytes < finalBytes) item.totalBytes = finalBytes
            item.speedBps = 0
            item.etaSeconds = 0
            item.completedAt = System.currentTimeMillis()
            broadcast("transfer", item.toJson())
            broadcast("transfer:completed", item.toJson())
        }

        fun fail(reason: String) {
            if (item.status == "cancelled" || item.status == "paused") return
            item.status = "failed"
            item.error = reason
            item.speedBps = 0
            item.completedAt = System.currentTimeMillis()
            broadcast("transfer", item.toJson())
        }

        fun status(): String = item.status
    }

    fun enqueue(
        sessionId: String,
        direction: String,
        specs: List<Triple<String, String, Boolean>>, // localPath, remotePath, isDir
    ): List<TransferItem> {
        val sess = sessions.getConnectedSession(sessionId)
        val created = mutableListOf<TransferItem>()

        for ((localPath, remotePath, isDir) in specs) {
            if (!isDir) {
                val item = makeItem(sess, direction, localPath, remotePath, isDir = false)
                if (direction == "upload") {
                    val f = File(localPath)
                    if (f.exists()) item.totalBytes = f.length()
                }
                created.add(item)
            } else {
                val expanded = if (direction == "upload") {
                    expandLocalDir(sess, localPath, remotePath)
                } else {
                    expandRemoteDir(sess, localPath, remotePath)
                }
                created.addAll(expanded)
            }
        }

        if (created.isNotEmpty()) {
            items.addAll(0, created.reversed())
            trimHistory()
            created.forEach { broadcast("transfer", it.toJson()) }
            pumpQueue()
        }
        return created
    }

    private fun makeItem(
        sess: ManagedSession,
        direction: String,
        localPath: String,
        remotePath: String,
        isDir: Boolean,
        total: Long = 0L,
    ) = TransferItem(
        id = UUID.randomUUID().toString(),
        sessionId = sess.id,
        siteName = sess.site.name,
        direction = direction,
        localPath = localPath,
        remotePath = remotePath,
        fileName = if (direction == "upload") File(localPath).name else remoteBasename(remotePath),
        isDirectory = isDir,
        totalBytes = total,
    )

    private fun expandLocalDir(sess: ManagedSession, localRoot: String, remoteRoot: String): List<TransferItem> {
        val out = mutableListOf<TransferItem>()
        val rootFile = File(localRoot)
        fun walk(dir: File, rem: String) {
            runCatching { sess.adapter.mkdir(rem) }
            for (child in dir.listFiles() ?: emptyArray()) {
                val nextRem = joinRemotePath(rem, child.name)
                if (child.isDirectory) {
                    walk(child, nextRem)
                } else {
                    out.add(makeItem(sess, "upload", child.absolutePath, nextRem, false, child.length()))
                }
            }
        }
        if (rootFile.isDirectory) walk(rootFile, remoteRoot)
        return out
    }

    private fun expandRemoteDir(sess: ManagedSession, localRoot: String, remoteRoot: String): List<TransferItem> {
        val out = mutableListOf<TransferItem>()
        fun walk(loc: File, rem: String) {
            loc.mkdirs()
            val entries = runCatching { sess.adapter.list(rem) }.getOrDefault(emptyList())
            for (e in entries) {
                val nextLoc = File(loc, e.name)
                if (e.type == "dir") {
                    walk(nextLoc, e.path)
                } else {
                    out.add(makeItem(sess, "download", nextLoc.absolutePath, e.path, false, e.size))
                }
            }
        }
        walk(File(localRoot), remoteRoot)
        return out
    }

    fun pause(id: String): TransferItem? {
        val item = items.find { it.id == id } ?: return null
        if (item.status == "running" || item.status == "queued") {
            item.status = "paused"
            item.speedBps = 0
            cancelFlags[id]?.set(true)
            broadcast("transfer", item.toJson())
        }
        return item
    }

    fun resume(id: String): TransferItem? {
        val item = items.find { it.id == id } ?: return null
        if (item.status == "paused" || item.status == "failed") {
            item.status = "queued"
            item.error = null
            cancelFlags.remove(id)
            broadcast("transfer", item.toJson())
            pumpQueue()
        }
        return item
    }

    fun cancel(id: String): TransferItem? {
        val item = items.find { it.id == id } ?: return null
        item.status = "cancelled"
        item.speedBps = 0
        item.completedAt = System.currentTimeMillis()
        cancelFlags[id]?.set(true)
        broadcast("transfer", item.toJson())
        return item
    }

    fun pauseAll() {
        items.filter { it.status == "running" || it.status == "queued" }.forEach { pause(it.id) }
    }

    fun resumeAll() {
        items.filter { it.status == "paused" }.forEach { resume(it.id) }
    }

    fun clearFinished() {
        items.removeAll { it.status == "completed" || it.status == "failed" || it.status == "cancelled" }
        broadcast("transfers:reset", listJson())
    }

    private fun pumpQueue() {
        while (true) {
            val next: TransferItem?
            synchronized(activeLock) {
                if (runningCount >= maxConcurrent) return
                next = items.lastOrNull { it.status == "queued" } ?: return
                next.status = "running"
                next.startedAt = next.startedAt ?: System.currentTimeMillis()
                runningCount++
            }
            val flag = AtomicBoolean(false)
            cancelFlags[next!!.id] = flag
            broadcast("transfer", next.toJson())
            executor.submit { executeTransfer(next, flag) }
        }
    }

    private fun executeTransfer(item: TransferItem, flag: AtomicBoolean) {
        var lastEmit = 0L
        var lastBytes = item.bytesTransferred
        try {
            val sess = sessions.getConnectedSession(item.sessionId)
            val resumeAt = item.bytesTransferred
            val cb: (Long, Long) -> Unit = { done, total ->
                val now = System.currentTimeMillis()
                item.bytesTransferred = done
                if (total > 0) item.totalBytes = total
                val dt = (now - lastEmit).coerceAtLeast(1)
                if (now - lastEmit >= 120 || done == total) {
                    val delta = (done - lastBytes).coerceAtLeast(0)
                    item.speedBps = (delta * 1000L) / dt
                    item.etaSeconds = if (item.speedBps > 0 && item.totalBytes > done) {
                        ((item.totalBytes - done) / item.speedBps).toInt()
                    } else null
                    lastEmit = now
                    lastBytes = done
                    broadcast("transfer", item.toJson())
                }
            }
            if (item.direction == "upload") {
                sess.adapter.uploadFile(File(item.localPath), item.remotePath, resumeAt, flag, cb)
            } else {
                sess.adapter.downloadFile(item.remotePath, File(item.localPath), resumeAt, flag, cb)
            }
            if (item.status == "cancelled" || item.status == "paused" || flag.get()) {
                throw TransferAbortException()
            }
            item.status = "completed"
            item.speedBps = 0
            item.etaSeconds = 0
            if (item.totalBytes <= 0) item.totalBytes = item.bytesTransferred
            item.completedAt = System.currentTimeMillis()
            broadcast("transfer", item.toJson())
            broadcast("transfer:completed", item.toJson())
            sessions.log("success", item.siteName, "${if (item.direction == "upload") "Uploaded" else "Downloaded"} ${item.fileName}")
        } catch (_: TransferAbortException) {
            if (item.status == "cancelled" && item.direction == "download") {
                runCatching { File(item.localPath).delete() }
            }
            broadcast("transfer", item.toJson())
        } catch (e: Exception) {
            if (item.status != "cancelled" && item.status != "paused") {
                item.status = "failed"
                item.error = e.message ?: "Transfer error"
                item.speedBps = 0
                item.completedAt = System.currentTimeMillis()
                broadcast("transfer", item.toJson())
                sessions.log("error", item.siteName, "Transfer failed (${item.fileName}): ${item.error}")
            }
        } finally {
            cancelFlags.remove(item.id)
            synchronized(activeLock) { runningCount = (runningCount - 1).coerceAtLeast(0) }
            pumpQueue()
        }
    }

    private fun trimHistory() {
        while (items.size > 250) {
            val tail = items.lastOrNull { it.status == "completed" || it.status == "failed" || it.status == "cancelled" }
                ?: break
            items.remove(tail)
        }
    }
}
