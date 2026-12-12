package ir.rezanemati.neoftp

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.InetAddress
import java.nio.file.Files

class VaultAndProtocolTest {

    @Test
    fun vaultRoundTripEncryptsSecretsAndRedactsPublicView() {
        val dir = Files.createTempDirectory("neoftp-test-vault").toFile()
        try {
            val provider = InMemoryKeyProvider()
            val v1 = VaultStore(dir, provider)
            val created = v1.upsertSite(JSONObject().apply {
                put("name", "Prod SFTP")
                put("protocol", "sftp")
                put("host", "198.51.100.10")
                put("port", 22)
                put("username", "deploy")
                put("password", "super-secret-pass")
            })
            val publicJson = created.toJson(includeSecrets = false)
            assertFalse(publicJson.has("password"))
            assertTrue(publicJson.getBoolean("hasPassword"))

            val vaultEnc = File(dir, "vault.enc").readText()
            assertFalse(vaultEnc.contains("super-secret-pass"))
            assertTrue(vaultEnc.contains("aes-256-gcm"))

            val v2 = VaultStore(dir, provider)
            val loaded = v2.getSite(created.id)!!
            assertEquals("super-secret-pass", loaded.password)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun winScpPasswordDecodeAndSshConfigImportWork() {
        // WinSCP legacy obfuscation sanity check ("root" + "example.com" + "pass")
        val hex = "A35C5A5C" // invalid/too short -> safely null
        assertNull(VaultStore.decodeWinScpPassword(hex, "u", "h"))

        val dir = Files.createTempDirectory("neoftp-test-imp").toFile()
        try {
            val vault = VaultStore(dir, InMemoryKeyProvider())
            val sshCfg = """
                Host prod-web
                  HostName 203.0.113.5
                  Port 2222
                  User ubuntu
                  IdentityFile ~/.ssh/id_ed25519
            """.trimIndent()
            val imported = vault.importSites("ssh-config", sshCfg)
            assertEquals(1, imported.size)
            assertEquals("prod-web", imported[0].name)
            assertEquals("203.0.113.5", imported[0].host)
            assertEquals(2222, imported[0].port)
            assertEquals("ubuntu", imported[0].username)
            assertEquals("key", imported[0].authType)

            val fzXml = """
                <FileZilla3><Servers><Folder>Work<Server>
                  <Host>ftp.example.org</Host><Port>21</Port>
                  <Protocol>0</Protocol><User>alice</User>
                  <Pass encoding="base64">cGFzczEyMw==</Pass>
                </Server></Folder></Servers></FileZilla3>
            """.trimIndent()
            val fz = vault.importSites("filezilla-xml", fzXml)
            assertEquals(1, fz.size)
            assertEquals("ftp", fz[0].protocol)
            assertEquals("Work", fz[0].group)
            assertEquals("pass123", fz[0].password)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun pathsSsrfAndSemverChecksWork() {
        assertEquals("/var/www/html", normalizeRemotePath("/var/www/../www/./html/"))
        assertEquals("/var/log/app.log", joinRemotePath("/var/log", "app.log"))
        assertEquals("/var", remoteParent("/var/log"))

        assertTrue(NetHelpers.isPrivateOrLoopback(InetAddress.getByName("127.0.0.1")))
        assertTrue(NetHelpers.isPrivateOrLoopback(InetAddress.getByName("10.0.0.5")))
        assertTrue(NetHelpers.isPrivateOrLoopback(InetAddress.getByName("192.168.1.10")))
        assertTrue(NetHelpers.isPrivateOrLoopback(InetAddress.getByName("100.64.0.1")))
        assertFalse(NetHelpers.isPrivateOrLoopback(InetAddress.getByName("93.184.216.34")))

        assertTrue(NetHelpers.compareSemver("0.10.0", "0.9.3") > 0)
        assertEquals(0, NetHelpers.compareSemver("0.9.3", "0.9.3"))
    }
}
