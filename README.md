<p align="center">
  <img src="docs/assets/app_icon.png" width="96" height="96" alt="NeoFTP">
</p>

<h1 align="center">NeoFTP</h1>

<p align="center">
  <b>Modern, high-speed cross-platform SFTP, SSH, FTP, FTPS, WebDAV &amp; S3 client for Windows, macOS, Linux &amp; Android — with full pane control, per-site proxies, live media preview, and native AI / MCP integration.</b><br>
  کلاینت مدرن و پرسرعت مدیریت SFTP / SSH / FTP / FTPS برای ویندوز، مک، لینوکس و اندروید
</p>

<p align="center">
  <a href="https://github.com/mr-shady/NeoFTP/releases/latest"><img alt="Download" src="https://img.shields.io/badge/Download-Win%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-2F6FED?style=for-the-badge"></a>
  <a href="https://mr-shady.github.io/NeoFTP/"><img alt="Website" src="https://img.shields.io/badge/Website-mr--shady.github.io-10141C?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.10.5-2F6FED">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-5B6577">
  <img alt="Protocols" src="https://img.shields.io/badge/protocols-SSH%20%7C%20SFTP%20%7C%20SCP%20%7C%20FTP%20%7C%20WebDAV%20%7C%20S3-5B6577">
  <img alt="Languages" src="https://img.shields.io/badge/languages-English%20%7C%20%D9%81%D8%A7%D8%B1%D8%B3%DB%8C-10B981">
  <img alt="MCP Ready" src="https://img.shields.io/badge/AI%20Bridge-MCP%20%2B%20REST-10B981">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-5B6577">
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#ai--mcp-bridge">AI &amp; MCP Bridge</a> •
  <a href="#download">Download</a> •
  <a href="#run-from-source">Run from source</a> •
  <a href="#راهنمای-فارسی">راهنمای فارسی</a>
</p>

<p align="center">
  <img src="docs/assets/shots/dark.png" alt="NeoFTP dual-pane dark workspace connected over SFTP" width="920">
</p>

---

## Features

- **Expanded protocol engine + Live SSH Terminal** — full interactive ANSI-color **SSH PTY terminal** (xterm.js) side-by-side with files, pipelined `fastPut`/`fastGet` **SFTP**, **SCP** shell fallback, **FTP / FTPS** (Explicit & Implicit), **WebDAV / WebDAVS**, and **Amazon S3 / Cloudflare R2 / MinIO / ArvanCloud** (AWS SigV4), plus **SSH Jump Host (Bastion)**, **SSH Agent**, URI paste auto-fill, and `~/.ssh/config` import.
- **Custom frameless titlebar, Site Favicons, 24 Folder Icons & Resizable Bottom Split** — unified theme-matched window titlebar giving maximum room to multi-server tabs, automatic website favicon fetcher + local icon picker per site, customizable folder icons & names, drag-and-drop reordering of sites, folders, and workspace panes, Keep-Alive & Auto-Reconnect for idle servers, resizable remote directory tree, and draggable Queue/Console split width.
- **Full Transfer Queue visibility + Taskbar Progress** — tracks uploads, downloads, drag-and-drop transfers, inline editor file opens/saves, and VS Code external editor downloads & auto-uploads in real time, with live progress right on the Windows Taskbar icon and clean green Done / red Error states.
- **10 color themes, 5 colorful icon packs & Bilingual EN / فارسی (RTL)** — switch instantaneously between **Obsidian Dark**, **OLED Black**, **Dracula**, **Catppuccin**, **Tokyo Night**, **Nord Frost**, **Emerald Carbon**, **Rosé Pine**, **Studio Light**, and **Sandstone Warm**, pick from **5 icon packs** (*Fluent Vivid*, *Material Dev*, *Aqua Glass*, *Cyber Mono*, *Minimal Duotone*), and toggle **English / Persian (RTL)** anytime.
- **Session Restore, Copy/Cut/Paste & GitHub Auto-Updater** — startup session restore modal reconnects your previous tabs right to their last directories; full `Ctrl+C` / `Ctrl+X` / `Ctrl+V` across local & remote panes; colored initial-letter site avatars with drag-drop placeholders; separate hidden-files & hidden-folders toggles; draggable bookmarks; **About & GitHub Releases auto-update checker**; and 1-click import from **WinSCP.ini (with standard password recovery)**, **FileZilla XML (Base64 passwords)**, **Cyberduck `.duck`**, **MobaXterm `.mxtsessions`**, and **`~/.ssh/config`**.
- **VS Code live editing & Rich media preview** — auto-detects **VS Code** (default), Cursor, Antigravity IDE, Windsurf, Sublime Text, and Notepad++; saving a remote file in VS Code automatically uploads it back to the server! Press `Space` for instant Quick Look on PNG, JPG, WebP, ICO, GIF, SVG, PDF, audio, video, or code.
- **Sites Sidebar + Connect Popup (`Ctrl+O`)** — high-contrast collapsible site folders, green live-connected indicator, Play/Pause connect & disconnect controls with inline loading spinner, right-click Edit/Copy/Delete, multi-tab parallel sessions with instant tab caching, and WinSCP `.ini` import.
- **Complete pane control** — independently toggle and resize all 6 panes (**Sites**, **Local**, **Remote**, **Editor & Preview**, **Transfer Queue**, **Console & Log**) or switch layout presets (*Commander*, *Explorer*, *Code Studio*, *Full Ops*).
- **Advanced Site Manager & per-site proxies** — folder groups, color tags, Password / SSH Private Key auth, bookmarks, connection latency tester, JSON & `WinSCP.ini` import, and dedicated **SOCKS5 / SOCKS4 / HTTP CONNECT proxy** configuration globally or per site.
- **WinSCP-class operations** — visual 3×3 + octal Chmod editor, local↔remote Directory Compare & Synchronize, drag-and-drop between panes or from OS Explorer, remote SSH/FTP command console, and Command Palette (`Ctrl+K`).
- **Native AI / MCP Bridge & Security Center** — connect Claude Desktop, Antigravity, Cursor, or custom AI agents over the built-in stdio MCP server (15 tools + 3 resources) or local REST API with **Disabled / Read-Only / Read & Write** policies, max read size guardrails, searchable per-site allowlists with **Select All / Deselect All**, live AI activity audit logs, bridge health test, and rotatable Bearer tokens.
- **Security by design** — passwords, SSH keys, and proxy credentials are encrypted at rest with **AES-256-GCM** (master key sealed via **Windows DPAPI** on Windows), SFTP host keys are verified via SHA-256 fingerprints (`known_hosts.json`) with mismatch warnings, and the local API binds strictly to `127.0.0.1`.

## Screenshots

| Dark mode (Commander) | Light mode |
| :---: | :---: |
| ![NeoFTP Dark Mode](docs/assets/shots/dark.png) | ![NeoFTP Light Mode](docs/assets/shots/light.png) |
| **Thumbnails & live remote PNG preview** | **Global Settings & SOCKS5/HTTP Proxy** |
| ![Thumbnails and image preview](docs/assets/shots/preview.png) | ![Settings and Proxy](docs/assets/shots/settings.png) |

## AI & MCP Bridge

NeoFTP is built so AI coding agents can safely inspect servers, read logs/configs, compare directories, or deploy changes under your explicit permission:

1. Open **AI Bridge** in the top bar.
2. Select **Read-only** (browse, read, compare) or **Read & Write** (also edit, transfer, mkdir, chmod, exec).
3. Enable **Allow AI Bridge access** only on the specific sites you want AI to reach.
4. Copy the generated `mcpServers` JSON directly into Claude Desktop, Antigravity, Cursor, or Windsurf.

Available MCP tools include `neoftp_list_sites`, `neoftp_connect`, `neoftp_list_dir`, `neoftp_read_file`, `neoftp_write_file`, `neoftp_transfer`, `neoftp_compare_dirs`, `neoftp_chmod`, `neoftp_mkdir`, `neoftp_rename`, `neoftp_delete`, and `neoftp_exec`.

## Download

Grab the native desktop build from **[GitHub Releases](https://github.com/mr-shady/NeoFTP/releases/latest)**:

| Platform | Packages |
| --- | --- |
| **Windows (x64)** | `NeoFTP-Setup-0.10.5.exe` (Installer) · `NeoFTP-0.10.5-Windows-Portable.exe` (Portable) |
| **macOS (Apple Silicon & Intel)** | `NeoFTP-0.10.5-macOS-arm64.dmg` · `NeoFTP-0.10.5-macOS-x64.dmg` |
| **Linux (x64)** | `NeoFTP-0.10.5-Linux-x86_64.AppImage` · `NeoFTP-0.10.5-Linux-amd64.deb` |
| **Android (APK, arm64/x86_64)** | `NeoFTP-0.10.5-android.apk` (~2.4 MB native Kotlin/JVM + Android Keystore vault) |

## Run from source

Requires **Node.js 20+**.

```bash
git clone https://github.com/mr-shady/NeoFTP.git
cd NeoFTP
npm install

# Launch native Electron desktop app
npm run desktop
```

**Package native installers:**

```bash
npm run dist:win      # Windows NSIS installer + Portable .exe
npm run dist:mac      # macOS DMG + ZIP
npm run dist:linux    # Linux AppImage + deb
npm run dist:android  # Android signed APK (requires JDK 17 + Android SDK 35)
```

**Run end-to-end automated self-tests** (vault crypto, real SFTP TOFU + fastPut + PNG media streaming, AI policy isolation, MCP stdio server):

```bash
npm run typecheck
npm test
```

---

## راهنمای فارسی

**NeoFTP** یک برنامه‌ی دسکتاپ رایگان و متن‌باز برای مدیریت **SFTP، FTP و FTPS** روی ویندوز، مک و لینوکس است که با تمرکز بر سرعت بالا، رابط کاربری مدرن (تاریک و روشن)، کنترل کامل پنل‌ها و اتصال امن به هوش مصنوعی (MCP) ساخته شده است.

- **وب‌سایت معرفی:** [mr-shady.github.io/NeoFTP](https://mr-shady.github.io/NeoFTP/)
- **دانلود نسخه‌های دسکتاپ:** [GitHub Releases](https://github.com/mr-shady/NeoFTP/releases/latest)

### قابلیت‌های کلیدی

- **سرعت بالا و صف انتقال موازی:** پشتیبانی کامل از SFTP، FTP و FTPS با انتقال موازی (`1` تا `12` ورکر هم‌زمان)، نمایش سرعت و زمان باقی‌مانده، توقف، ادامه و تلاش مجدد.
- **تجربه کاربری شبیه File Explorer ویندوز:** آدرس‌بار Breadcrumb قابل کلیک (با دابل‌کلیک یا `Ctrl+L` برای ویرایش کل مسیر)، دکمه‌های Back/Forward/Up، بدون هیچ‌گونه جابه‌جایی ردیف‌ها هنگام کلیک، و نوار لودینگ روان هنگام باز شدن هر پوشه.
- **۵ حالت نمایش و پیش‌نمایش زنده تصاویر:** حالت‌های Details، لیست با تامبنیل، آیکن کوچک، تامبنیل متوسط و تامبنیل بزرگ، همراه با پیش‌نمایش واقعی تصاویر (`PNG`, `JPG`, `WEBP`, `ICO`, `SVG` و `PDF`) و ویرایشگر کد داخلی با ذخیره مستقیم روی سرور (`Ctrl+S`).
- **مدیریت کامل پنل‌ها:** فعال یا غیرفعال کردن تک‌تک ۶ پنل برنامه (Sites، Local، Remote، Editor، Queue، Console) و تغییر اندازه با جداکننده‌های روان.
- **پروکسی اختصاصی برای هر سایت:** تنظیم پروکسی **SOCKS5، SOCKS4 یا HTTP CONNECT** هم به صورت سراسری در تنظیمات و هم به شکل مستقل برای هر سایت.
- **طراحی‌شده برای هوش مصنوعی (MCP):** سرور MCP داخلی با کنترل دسترسی دقیق (غیرفعال / فقط‌خواندنی / خواندن و نوشتن) و انتخاب دستی سایت‌های مجاز.
- **امنیت بالا:** رمزنگاری رمزها، کلیدهای SSH و پروکسی با **AES-256-GCM** و قفل کلید با **Windows DPAPI** همراه با تایید اثر انگشت SHA-256 کلید میزبان SFTP.

---

## License

Released under the [MIT License](LICENSE).

<p align="center">Designed &amp; developed by <a href="https://reza-nemati.ir">Reza Nemati</a></p>
