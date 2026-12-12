package ir.rezanemati.neoftp

import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

class TransferAbortException(message: String = "Transfer aborted") : RuntimeException(message)

interface TerminalShellHandle {
    fun write(data: ByteArray)
    fun resize(cols: Int, rows: Int)
    fun close()
}

interface RemoteAdapter {
    val supportsExec: Boolean
    val supportsTerminal: Boolean
    val filesAvailable: Boolean

    fun connect()
    fun close()
    fun isConnected(): Boolean
    fun ping(): Boolean
    fun initialCwd(): String

    fun list(remotePath: String): List<FileEntry>
    fun readText(remotePath: String, maxBytes: Int): Triple<Long, Boolean, String>
    fun readBinary(remotePath: String, maxBytes: Int): ByteArray
    fun writeText(remotePath: String, content: String): Long
    fun statSize(remotePath: String): Long?

    fun mkdir(remotePath: String)
    fun rename(oldPath: String, newPath: String)
    fun copy(sourcePath: String, destPath: String): String
    fun delete(remotePath: String, isDir: Boolean)
    fun chmod(remotePath: String, mode: Int)

    fun uploadFile(
        localFile: File,
        remotePath: String,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (bytesTransferred: Long, totalBytes: Long) -> Unit,
    )

    fun downloadFile(
        remotePath: String,
        localFile: File,
        resumeOffset: Long,
        cancelFlag: AtomicBoolean,
        onProgress: (bytesTransferred: Long, totalBytes: Long) -> Unit,
    )

    fun exec(command: String): Pair<Int, String> {
        throw HttpException(400, "Command execution is not supported on this protocol")
    }

    fun openShell(
        cols: Int,
        rows: Int,
        onOutput: (ByteArray) -> Unit,
        onClose: () -> Unit,
    ): TerminalShellHandle {
        throw HttpException(400, "Interactive terminal requires SSH / SFTP")
    }

    fun rawFtpCommand(command: String): String {
        throw HttpException(400, "Raw FTP command only supported on FTP/FTPS")
    }
}
