package ir.rezanemati.neoftp

import android.util.Base64
import com.jcraft.jsch.ChannelExec
import com.jcraft.jsch.ChannelSftp
import com.jcraft.jsch.ChannelShell
import com.jcraft.jsch.HostKey
import com.jcraft.jsch.HostKeyRepository
import com.jcraft.jsch.JSch
import com.jcraft.jsch.ProxyHTTP
import com.jcraft.jsch.ProxySOCKS4
import com.jcraft.jsch.ProxySOCKS5
import com.jcraft.jsch.Session
import com.jcraft.jsch.SftpException
import com.jcraft.jsch.SftpProgressMonitor
import com.jcraft.jsch.UserInfo
import org.apache.commons.net.ftp.FTP
import org.apache.commons.net.ftp.FTPClient
import org.apache.commons.net.ftp.FTPReply
import org.apache.commons.net.ftp.FTPSClient
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.Properties
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.SSLContext

class SshFtpAdapter(
    private val site: SiteRecord,
    private val settings: JSONObject,
    private val knownHosts: KnownHostsStore,
) : RemoteAdapter {

    override val supportsExec: Boolean = true
    override val supportsTerminal: Boolean = true
    override val filesAvailable: Boolean = true

    private var jumpSession: Session? = null
    private var sshSession: Session? = null
    private var sftpChannel: ChannelSftp? = null
    private val sftpLock = Any()

    override fun connect() {
        val jsch = JSch()
        val keyPath = site.privateKeyPath?.trim()
        if (!keyPath.isNullOrEmpty()) {
            val f = File(keyPath)
            if (f.exists()) {
                val pass = site.passphrase?.takeIf { it.isNotEmpty() }?.toByteArray(Charsets.UTF_8)
                jsch.addIdentity(f.absolutePath, pass)
            }
        }

        val jump = site.jumpHost
        var connectHost = site.host
        var connectPort = site.port

        if (jump != null && jump.enabled && !jump.host.isNullOrBlank()) {
            val jPort = jump.port ?: 22
            val jSess = jsch.getSession(jump.username ?: site.username, jump.host, jPort)
            if (!jump.password.isNullOrEmpty()) jSess.setPassword(jump.password)
            configureSession(jSess, jump.host!!, jPort, verify = false)
            jSess.connect(15_000)
            jumpSession = jSess
            connectPort = jSess.setPortForwardingL(0, site.host, site.port)
            connectHost = "127.0.0.1"
        }

        val hostConflict = AtomicReference<HostKeyConflictException?>(null)
        val verify = settings.optBoolean("verifyHostKeys", true)
        val session = jsch.getSession(site.username.ifBlank { "root" }, connectHost, connectPort)
        if (!site.password.isNullOrEmpty()) {
            session.setPassword(site.password)
        }
        applyProxy(session)
        configureSession(session, site.host, site.port, verify, hostConflict)

        try {
            session.connect(15_000)
        } catch (e: Exception) {
            hostConflict.get()?.let { throw it }
            close()
            throw e
        }

        sshSession = session
        session.setServerAliveInterval(15_000)
        session.setServerAliveCountMax(3)

        // Open SFTP channel for browsing (works on SFTP, SCP-compatible hosts, and SSH)
        runCatching {
            val ch = session.openChannel("sftp") as ChannelSftp
            ch.connect(12_000)
            sftpChannel = ch
        }.onFailure { err ->
            if (site.protocol == "sftp") throw err
        }
    }

    private fun configureSession(
        session: Session,
        logicalHost: String,
        logicalPort: Int,
        verify: Boolean,
        conflictRef: AtomicReference<HostKeyConflictException?>? = null,
    ) {
        val cfg = Properties().apply {
            put("StrictHostKeyChecking", if (verify) "ask" else "no")
            put("PreferredAuthentications", "publickey,keyboard-interactive,password")
        }
        session.setConfig(cfg)
        session.userInfo = object : UserInfo {
            override fun getPassphrase(): String? = site.passphrase
            override fun getPassword(): String? = site.password
            override fun promptPassword(message: String?): Boolean = !site.password.isNullOrEmpty()
            override fun promptPassphrase(message: String?): Boolean = !site.passphrase.isNullOrEmpty()
            override fun promptYesNo(message: String?): Boolean = !verify
            override fun showMessage(message: String?) = Unit
        }
        if (verify && conflictRef != null) {
            session.hostKeyRepository = object : HostKeyRepository {
                override fun check(host: String?, key: ByteArray): Int {
                    val digest = MessageDigest.getInstance("SHA-256").digest(key)
                    val fp = "SHA256:${Base64.encodeToString(digest, Base64.NO_WRAP or Base64.NO_PADDING)}"
                    return try {
                        knownHosts.checkOrThrow(logicalHost, logicalPort, fp)
                        HostKeyRepository.OK
                    } catch (c: HostKeyConflictException) {
                        conflictRef.set(c)
                        HostKeyRepository.NOT_INCLUDED
                    }
                }

                override fun add(hostkey: HostKey?, ui: UserInfo?) = Unit
                override fun remove(host: String?, type: String?) = Unit
                override fun remove(host: String?, type: String?, key: ByteArray?) = Unit
                override fun getKnownHostsRepositoryID(): String = "neoftp"
                override fun getHostKey(): Array<HostKey> = emptyArray()
                override fun getHostKey(host: String?, type: String?): Array<HostKey> = emptyArray()
            }
        }
    }

    private fun applyProxy(session: Session) {
        val p = resolveEffectiveProxy(site, settings) ?: return
        val host = p.host ?: return
        val port = p.port ?: return
        val user = p.username
        val pass = p.password
        when (p.type) {
            "socks5" -> session.setProxy(ProxySOCKS5(host, port).apply {
                if (!user.isNullOrEmpty()) setUserPasswd(user, pass ?: "")
            })
            "socks4" -> session.setProxy(ProxySOCKS4(host, port).apply {
                if (!user.isNullOrEmpty()) setUserPasswd(user, pass ?: "")
            })
            "http" -> session.setProxy(ProxyHTTP(host, port).apply {
                if (!user.isNullOrEmpty()) setUserPasswd(user, pass ?: "")
            })
        }
    }

    private fun ensureSftp(): ChannelSftp = synchronized(sftpLock) {
        val cur = sftpChannel
        if (cur != null && cur.isConnected) return cur
        val sess = sshSession ?: throw HttpException(410, "SSH session disconnected")
        if (!sess.isConnected) throw HttpException(410, "SSH session disconnected")
        val ch = sess.openChannel("sftp") as ChannelSftp
        ch.connect(12_000)
        sftpChannel = ch
        return ch
    }

    override fun close() {
        runCatching { sftpChannel?.disconnect() }
        sftpChannel = null
        runCatching { sshSession?.disconnect() }
        sshSession = null
        runCatching { jumpSession?.disconnect() }
        jumpSession = null
    }

    override fun isConnected(): Boolean = sshSession?.isConnected == true

    override fun ping(): Boolean = runCatching {
        val sess = sshSession ?: return false
        if (!sess.isConnected) return false
        sess.sendKeepAliveMsg()
        true
    }.getOrDefault(false)

    override fun initialCwd(): String {
        val pref = site.defaultRemoteDir?.trim()
        if (!pref.isNullOrEmpty()) return normalizeRemotePath(pref)
        return runCatching { ensureSftp().pwd() }.getOrElse { "/" }
    }

    override fun list(remotePath: String): List<FileEntry> = synchronized(sftpLock) {
        val norm = normalizeRemotePath(remotePath)
        val ch = ensureSftp()
        val vec = ch.ls(norm)
        val out = mutableListOf<FileEntry>()
        for (item in vec) {
            val e = item as ChannelSftp.LsEntry
            val name = e.filename
            if (name == "." || name == "..") continue
            val attrs = e.attrs
            val type = when {
                attrs.isDir -> "dir"
                attrs.isLink -> "symlink"
                else -> "file"
            }
            out.add(
                FileEntry(
                    name = name,
                    path = joinRemotePath(norm, name),
                    type = type,
                    size = attrs.size,
                    modifiedAt = attrs.mTime.toLong() * 1000L,
                    permissions = formatPermissions(attrs.permissions),
                )
            )
        }
        out
    }

    override fun statSize(remotePath: String): Long? = synchronized(sftpLock) {
        runCatching { ensureSftp().stat(normalizeRemotePath(remotePath)).size }.getOrNull()
    }

    override fun readText(remotePath: String, maxBytes: Int): Triple<Long, Boolean, String> {
        val bytes = readBinary(remotePath, maxBytes)
        val bin = LocalFiles.isLikelyBinary(bytes)
        return Triple(bytes.size.toLong(), bin, if (bin) "" else String(bytes, Charsets.UTF_8))
    }

    override fun readBinary(remotePath: String, maxBytes: Int): ByteArray = synchronized(sftpLock) {
        val ch = ensureSftp()
        val norm = normalizeRemotePath(remotePath)
        val sz = runCatching { ch.stat(norm).size }.getOrNull()
        if (sz != null && sz > maxBytes) {
            throw HttpException(413, "File exceeds limit ($sz > $maxBytes)")
        }
        ch.get(norm).use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(32 * 1024)
            var total = 0
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBytes) throw HttpException(413, "File exceeds limit ($maxBytes bytes)")
                out.write(buf, 0, n)
            }
            out.toByteArray()
        }
    }

    override fun writeText(remotePath: String, content: String): Long = synchronized(sftpLock) {
        val bytes = content.toByteArray(Charsets.UTF_8)
        ensureSftp().put(ByteArrayInputStream(bytes), normalizeRemotePath(remotePath), ChannelSftp.OVERWRITE)
        bytes.size.toLong()
    }

    override fun mkdir(remotePath: String) = synchronized(sftpLock) {
        val ch = ensureSftp()
        val parts = normalizeRemotePath(remotePath).split('/').filter { it.isNotEmpty() }
        var cur = ""
        for (p in parts) {
            cur += "/$p"
            try {
                ch.stat(cur)
            } catch (_: SftpException) {
                ch.mkdir(cur)
            }
        }
    }

    override fun rename(oldPath: String, newPath: String) = synchronized(sftpLock) {
        ensureSftp().rename(normalizeRemotePath(oldPath), normalizeRemotePath(newPath))
    }

    override fun copy(sourcePath: String, destPath: String): String {
        val normSrc = normalizeRemotePath(sourcePath)
        val normDst = normalizeRemotePath(destPath)
        val (code, out) = exec("cp -r ${shellQuote(normSrc)} ${shellQuote(normDst)}")
        if (code != 0) throw HttpException(500, "Remote copy failed: $out")
        return normDst
    }

    override fun delete(remotePath: String, isDir: Boolean) = synchronized(sftpLock) {
        val ch = ensureSftp()
        val norm = normalizeRemotePath(remotePath)
        if (!isDir) {
            ch.rm(norm)
            return
        }
        fun deleteRecursive(dir: String) {
            for (item in ch.ls(dir)) {
                val e = item as ChannelSftp.LsEntry
                if (e.filename == "." || e.filename == "..") continue
                val child = joinRemotePath(dir, e.filename)
                if (e.attrs.isDir) deleteRecursive(child) else ch.rm(child)
            }
            ch.rmdir(dir)
        }
        deleteRecursive(norm)
    }

    override fun chmod(remotePath: String, mode: Int) = synchronized(sftpLock) {
        ensureSftp().chmod(mode, normalizeRemotePath(remotePath))
    }

    override fun uploadFile(
        localFile: File,
        remotePath: String,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val sess = sshSession ?: throw HttpException(410, "SSH session disconnected")
        val ch = sess.openChannel("sftp") as ChannelSftp
        ch.connect(12_000)
        try {
            val total = localFile.length()
            val norm = normalizeRemotePath(remotePath)
            val mode = if (resumeOffset > 0) ChannelSftp.RESUME else ChannelSftp.OVERWRITE
            FileInputStream(localFile).use { fis ->
                ch.put(
                    fis,
                    norm,
                    progressMonitor(total, resumeOffset.coerceIn(0, total), cancelFlag) { onProgress(it, total) },
                    mode,
                )
            }
            if (cancelFlag.get()) throw TransferAbortException()
        } finally {
            runCatching { ch.disconnect() }
        }
    }

    override fun downloadFile(
        remotePath: String,
        localFile: File,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val sess = sshSession ?: throw HttpException(410, "SSH session disconnected")
        val ch = sess.openChannel("sftp") as ChannelSftp
        ch.connect(12_000)
        try {
            val norm = normalizeRemotePath(remotePath)
            val total = runCatching { ch.stat(norm).size }.getOrDefault(0L)
            localFile.parentFile?.mkdirs()
            val offset = if (resumeOffset > 0 && localFile.exists()) localFile.length() else 0L
            val mode = if (offset > 0) ChannelSftp.RESUME else ChannelSftp.OVERWRITE
            ch.get(norm, localFile.absolutePath, progressMonitor(total, offset, cancelFlag) { done ->
                onProgress(done, total)
            }, mode)
            if (cancelFlag.get()) throw TransferAbortException()
        } finally {
            runCatching { ch.disconnect() }
        }
    }

    private fun progressMonitor(
        total: Long,
        initial: Long,
        cancelFlag: AtomicBoolean,
        cb: (Long) -> Unit,
    ) = object : SftpProgressMonitor {
        var acc = initial
        override fun init(op: Int, src: String?, dest: String?, max: Long) {
            cb(acc)
        }
        override fun count(count: Long): Boolean {
            if (cancelFlag.get()) return false
            acc += count
            cb(acc)
            return true
        }
        override fun end() = cb(acc)
    }

    override fun exec(command: String): Pair<Int, String> {
        val sess = sshSession ?: throw HttpException(410, "SSH session disconnected")
        val ch = sess.openChannel("exec") as ChannelExec
        ch.setCommand(command)
        val out = ByteArrayOutputStream()
        ch.inputStream = null
        val stdout = ch.inputStream
        val stderr = ch.errStream
        ch.connect(10_000)
        val buf = ByteArray(8192)
        while (true) {
            while (stdout.available() > 0) {
                val n = stdout.read(buf)
                if (n <= 0) break
                out.write(buf, 0, n)
            }
            while (stderr.available() > 0) {
                val n = stderr.read(buf)
                if (n <= 0) break
                out.write(buf, 0, n)
            }
            if (ch.isClosed && stdout.available() == 0 && stderr.available() == 0) break
            Thread.sleep(25)
        }
        val code = ch.exitStatus
        ch.disconnect()
        return Pair(code, String(out.toByteArray(), Charsets.UTF_8))
    }

    override fun openShell(
        cols: Int,
        rows: Int,
        onOutput: (ByteArray) -> Unit,
        onClose: () -> Unit,
    ): TerminalShellHandle {
        val sess = sshSession ?: throw HttpException(410, "SSH session disconnected")
        val ch = sess.openChannel("shell") as ChannelShell
        ch.setPtyType("xterm-256color", cols.coerceAtLeast(20), rows.coerceAtLeast(5), 0, 0)
        val stdin = ch.outputStream
        val stdout = ch.inputStream
        ch.connect(12_000)

        Thread({
            val buf = ByteArray(4096)
            try {
                while (true) {
                    val n = stdout.read(buf)
                    if (n < 0) break
                    if (n > 0) onOutput(buf.copyOf(n))
                }
            } catch (_: Exception) {
            } finally {
                onClose()
            }
        }, "neoftp-ssh-pty").apply { isDaemon = true; start() }

        return object : TerminalShellHandle {
            override fun write(data: ByteArray) {
                runCatching {
                    stdin.write(data)
                    stdin.flush()
                }
            }
            override fun resize(cols: Int, rows: Int) {
                runCatching { ch.setPtySize(cols.coerceAtLeast(20), rows.coerceAtLeast(5), 0, 0) }
            }
            override fun close() {
                runCatching { ch.disconnect() }
            }
        }
    }

    companion object {
        fun shellQuote(s: String): String = "'${s.replace("'", "'\\''")}'"
    }
}

class FtpAdapter(private val site: SiteRecord) : RemoteAdapter {
    override val supportsExec: Boolean = true
    override val supportsTerminal: Boolean = false
    override val filesAvailable: Boolean = true

    private var client: FTPClient? = null
    private val lock = Any()

    private fun openRawClient(): FTPClient {
        val ftp: FTPClient = when (site.protocol) {
            "ftps-implicit" -> FTPSClient("TLS", true)
            "ftps-explicit" -> FTPSClient("TLS", false)
            else -> FTPClient()
        }
        ftp.controlEncoding = "UTF-8"
        ftp.connectTimeout = 15_000
        ftp.defaultTimeout = 30_000
        ftp.connect(site.host, site.port)
        if (!FTPReply.isPositiveCompletion(ftp.replyCode)) {
            val reply = ftp.replyString
            ftp.disconnect()
            throw HttpException(502, "FTP connect refused: $reply")
        }
        if (ftp is FTPSClient) {
            ftp.execPBSZ(0)
            ftp.execPROT("P")
        }
        val user = if (site.authType == "anonymous" || site.username.isBlank()) "anonymous" else site.username
        val pass = if (site.authType == "anonymous") "anonymous@neoftp" else (site.password ?: "")
        if (!ftp.login(user, pass)) {
            val reply = ftp.replyString
            ftp.disconnect()
            throw HttpException(401, "FTP login failed: $reply")
        }
        ftp.setFileType(FTP.BINARY_FILE_TYPE)
        if (site.ftpPassive) ftp.enterLocalPassiveMode() else ftp.enterLocalActiveMode()
        return ftp
    }

    override fun connect() = synchronized(lock) {
        client = openRawClient()
    }

    override fun close() = synchronized(lock) {
        runCatching {
            client?.let {
                if (it.isConnected) {
                    runCatching { it.logout() }
                    runCatching { it.disconnect() }
                }
            }
        }
        client = null
    }

    override fun isConnected(): Boolean = synchronized(lock) { client?.isConnected == true }

    override fun ping(): Boolean = synchronized(lock) {
        runCatching { client?.sendNoOp() == true }.getOrDefault(false)
    }

    override fun initialCwd(): String = synchronized(lock) {
        val pref = site.defaultRemoteDir?.trim()
        if (!pref.isNullOrEmpty()) return@synchronized normalizeRemotePath(pref)
        runCatching { client?.printWorkingDirectory() }.getOrNull()?.takeIf { it.isNotBlank() } ?: "/"
    }

    private fun ftp(): FTPClient = client?.takeIf { it.isConnected }
        ?: throw HttpException(410, "FTP connection closed")

    override fun list(remotePath: String): List<FileEntry> = synchronized(lock) {
        val norm = normalizeRemotePath(remotePath)
        val c = ftp()
        if (site.ftpPassive) c.enterLocalPassiveMode()
        val files = c.listFiles(norm)
        files.mapNotNull { f ->
            val name = f.name ?: return@mapNotNull null
            if (name == "." || name == "..") return@mapNotNull null
            val type = when {
                f.isDirectory -> "dir"
                f.isSymbolicLink -> "symlink"
                else -> "file"
            }
            val permStr = f.rawListing?.take(10)?.drop(1)
            FileEntry(
                name = name,
                path = joinRemotePath(norm, name),
                type = type,
                size = f.size.coerceAtLeast(0L),
                modifiedAt = f.timestamp?.timeInMillis ?: System.currentTimeMillis(),
                permissions = permStr,
            )
        }
    }

    override fun statSize(remotePath: String): Long? = synchronized(lock) {
        runCatching {
            val reply = ftp().getSize(normalizeRemotePath(remotePath))
            reply?.toLongOrNull()
        }.getOrNull()
    }

    override fun readText(remotePath: String, maxBytes: Int): Triple<Long, Boolean, String> {
        val bytes = readBinary(remotePath, maxBytes)
        val bin = LocalFiles.isLikelyBinary(bytes)
        return Triple(bytes.size.toLong(), bin, if (bin) "" else String(bytes, Charsets.UTF_8))
    }

    override fun readBinary(remotePath: String, maxBytes: Int): ByteArray = synchronized(lock) {
        val c = ftp()
        val norm = normalizeRemotePath(remotePath)
        val sz = c.getSize(norm)?.toLongOrNull()
        if (sz != null && sz > maxBytes) throw HttpException(413, "File exceeds limit ($sz > $maxBytes)")
        val out = ByteArrayOutputStream()
        val input = c.retrieveFileStream(norm) ?: throw HttpException(500, c.replyString ?: "FTP read failed")
        input.use { stream ->
            val buf = ByteArray(32 * 1024)
            var total = 0
            while (true) {
                val n = stream.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBytes) throw HttpException(413, "File exceeds limit ($maxBytes)")
                out.write(buf, 0, n)
            }
        }
        c.completePendingCommand()
        out.toByteArray()
    }

    override fun writeText(remotePath: String, content: String): Long = synchronized(lock) {
        val bytes = content.toByteArray(Charsets.UTF_8)
        val c = ftp()
        val ok = c.storeFile(normalizeRemotePath(remotePath), ByteArrayInputStream(bytes))
        if (!ok) throw HttpException(500, "FTP write failed: ${c.replyString}")
        bytes.size.toLong()
    }

    override fun mkdir(remotePath: String) = synchronized(lock) {
        val c = ftp()
        val parts = normalizeRemotePath(remotePath).split('/').filter { it.isNotEmpty() }
        var cur = ""
        for (p in parts) {
            cur += "/$p"
            c.makeDirectory(cur)
        }
    }

    override fun rename(oldPath: String, newPath: String) = synchronized(lock) {
        val c = ftp()
        if (!c.rename(normalizeRemotePath(oldPath), normalizeRemotePath(newPath))) {
            throw HttpException(500, "FTP rename failed: ${c.replyString}")
        }
    }

    override fun copy(sourcePath: String, destPath: String): String {
        val norm = normalizeRemotePath(sourcePath)
        val dst = normalizeRemotePath(destPath)
        val tmp = File.createTempFile("neoftp-ftp-cp-", ".bin")
        try {
            downloadFile(norm, tmp, 0L, AtomicBoolean(false)) { _, _ -> }
            uploadFile(tmp, dst, 0L, AtomicBoolean(false)) { _, _ -> }
            return dst
        } finally {
            tmp.delete()
        }
    }

    override fun delete(remotePath: String, isDir: Boolean) = synchronized(lock) {
        val c = ftp()
        val norm = normalizeRemotePath(remotePath)
        if (!isDir) {
            if (!c.deleteFile(norm)) throw HttpException(500, "FTP delete failed: ${c.replyString}")
            return
        }
        fun deleteRecursive(dir: String) {
            for (f in c.listFiles(dir)) {
                val n = f.name ?: continue
                if (n == "." || n == "..") continue
                val child = joinRemotePath(dir, n)
                if (f.isDirectory) deleteRecursive(child) else c.deleteFile(child)
            }
            if (!c.removeDirectory(dir)) throw HttpException(500, "FTP rmdir failed: ${c.replyString}")
        }
        deleteRecursive(norm)
    }

    override fun chmod(remotePath: String, mode: Int) = synchronized(lock) {
        val oct = mode.toString(8).padStart(3, '0')
        ftp().sendSiteCommand("CHMOD $oct ${normalizeRemotePath(remotePath)}")
        Unit
    }

    override fun uploadFile(
        localFile: File,
        remotePath: String,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        // Dedicated transfer connection avoids blocking directory browsing
        val tc = openRawClient()
        try {
            val total = localFile.length()
            val norm = normalizeRemotePath(remotePath)
            val startAt = resumeOffset.coerceIn(0, total)
            if (startAt > 0) tc.restartOffset = startAt
            val out = (if (startAt > 0) tc.appendFileStream(norm) else tc.storeFileStream(norm))
                ?: throw HttpException(500, "FTP upload failed: ${tc.replyString}")

            var sent = startAt
            onProgress(sent, total)
            RandomAccessFile(localFile, "r").use { raf ->
                if (startAt > 0) raf.seek(startAt)
                val buf = ByteArray(64 * 1024)
                out.use { stream ->
                    while (true) {
                        if (cancelFlag.get()) {
                            runCatching { tc.abort() }
                            throw TransferAbortException()
                        }
                        val n = raf.read(buf)
                        if (n < 0) break
                        stream.write(buf, 0, n)
                        sent += n
                        onProgress(sent, total)
                    }
                    stream.flush()
                }
            }
            if (!tc.completePendingCommand() && !cancelFlag.get()) {
                throw HttpException(500, "FTP store incomplete: ${tc.replyString}")
            }
        } finally {
            runCatching { tc.logout() }
            runCatching { tc.disconnect() }
        }
    }

    override fun downloadFile(
        remotePath: String,
        localFile: File,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (Long, Long) -> Unit,
    ) {
        val tc = openRawClient()
        try {
            val norm = normalizeRemotePath(remotePath)
            val total = tc.getSize(norm)?.toLongOrNull() ?: 0L
            localFile.parentFile?.mkdirs()
            val append = resumeOffset > 0 && localFile.exists()
            var received = if (append) localFile.length() else 0L
            if (received > 0) tc.restartOffset = received

            val input = tc.retrieveFileStream(norm)
                ?: throw HttpException(500, "FTP download failed: ${tc.replyString}")
            onProgress(received, total)
            FileOutputStream(localFile, append).use { fos ->
                input.use { stream ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelFlag.get()) {
                            runCatching { tc.abort() }
                            throw TransferAbortException()
                        }
                        val n = stream.read(buf)
                        if (n < 0) break
                        fos.write(buf, 0, n)
                        received += n
                        onProgress(received, total)
                    }
                }
            }
            if (!tc.completePendingCommand() && !cancelFlag.get()) {
                throw HttpException(500, "FTP retrieve incomplete: ${tc.replyString}")
            }
        } finally {
            runCatching { tc.logout() }
            runCatching { tc.disconnect() }
        }
    }

    override fun rawFtpCommand(command: String): String = synchronized(lock) {
        val c = ftp()
        c.sendCommand(command)
        c.replyString ?: "OK"
    }
}

fun resolveEffectiveProxy(site: SiteRecord, settings: JSONObject): ProxyConfig? {
    val sp = site.proxy
    if (sp == null || sp.type == "none") return null
    if (sp.type == "global") {
        val gp = ProxyConfig.fromJson(settings.optJSONObject("globalProxy"))
        return if (gp == null || gp.type == "none") null else gp
    }
    return sp
}
