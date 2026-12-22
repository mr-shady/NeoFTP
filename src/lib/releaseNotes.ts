export interface ReleaseNoteEntry {
  version: string;
  title: { en: string; fa: string };
  items: { en: string[]; fa: string[] };
}

export interface WhatsNewState {
  fromVersion: string | null;
  toVersion: string;
  entries: ReleaseNoteEntry[];
}

export function compareSemver(a: string, b: string): number {
  const pa = a
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    version: '0.10.5',
    title: {
      en: 'Live AI / MCP Log Badges & Upgraded Android Mobile UI',
      fa: 'نمایش زنده لاگ‌های MCP با بج AI و بازطراحی رابط موبایل اندروید',
    },
    items: {
      en: [
        'MCP / AI Bridge activity now streams live in Console & Log with session scoping, accent highlight, and a clear AI badge (both audit and outcome logs)',
        'Android always stays in MobileWorkspace even in landscape orientation instead of squeezing the 4-pane desktop layout',
        'Upgraded touch targets, bottom navigation indicator, expandable mobile file filter bar, compact Local storage selector, and mobile filter strip in Transfer Queue',
        'Full-screen mobile sheets for Settings (horizontal tabs instead of crushed sidebar), Add/Edit Site (thumb-zone footer), Sites Manager, AI Bridge, and Sync modals',
      ],
      fa: [
        'نمایش زنده فعالیت‌های MCP و AI Bridge در کنسول و لاگ با تفکیک تب، هایلایت رنگی و بج واضح AI (روی لاگ درخواست و نتیجه)',
        'حفظ خودکار رابط موبایل در حالت افقی گوشی به‌جای نمایش فشرده چیدمان ۴پنلی دسکتاپ',
        'ارتقای ابعاد لمسی، نوار پایین با نشانگر فعال، جستجو/فیلتر بازشو در فایل‌منیجر موبایل، کوتاه‌سازی مسیر حافظه Local و نوار فیلتر صف انتقال در موبایل',
        'تمام‌صفحه شدن مودال‌های تنظیمات (تب‌های افقی به‌جای منوی کناری فشرده)، افزودن/ویرایش سایت، مدیریت سایت‌ها، پل هوش مصنوعی و همگام‌سازی',
      ],
    },
  },
  {
    version: '0.10.4',
    title: {
      en: 'Per-Tab Workspace Isolation & Compact Single-Line Queue Rows',
      fa: 'استقلال کامل وضعیت هر تب و ردیف‌های تک‌خطی و فشرده صف انتقال',
    },
    items: {
      en: [
        'Each session tab now preserves its own file filter and deep search results (cleared only when changing folders inside that tab)',
        'Transfer Queue, Activity Log, and Quick Command outputs are isolated per session tab, with session-scoped Pause/Resume/Clear actions',
        'Bottom dock layout (Side by side vs Tabbed) and active Console sub-tab (SSH Terminal / Activity Log / Quick Command) are now independent per tab',
        'Compact single-line Transfer Queue rows (~28px) using the row background itself as the progress fill and colored status icons instead of verbose pills',
      ],
      fa: [
        'حفظ مستقل فیلتر و نتایج جستجوی هر تب هنگام جابه‌جایی بین تب‌ها (پاک‌سازی فقط هنگام تغییر پوشه داخل همان تب)',
        'جداسازی مستقل صف انتقال، لاگ فعالیت و خروجی دستورات سریع برای هر تب همراه با اعمال توقف/ادامه/پاک‌سازی فقط روی تب فعال',
        'استقلال کامل حالت Side by side / Tabbed و تب فعال کنسول (SSH Terminal / Activity Log / Quick Command) برای هر تب',
        'ردیف‌های تک‌خطی و فشرده صف انتقال (۲۸ پیکسل) با نمایش پیشرفت روی پس‌زمینه خود ردیف و آیکن رنگی وضعیت به‌جای برچسب متنی',
      ],
    },
  },
  {
    version: '0.10.3',
    title: {
      en: 'Draggable Session Tabs & Clickable Tab Context Menu',
      fa: 'جابه‌جایی تب‌ها با درگ و رفع مشکل منوی کلیک راست تب',
    },
    items: {
      en: [
        'Added drag-and-drop reordering for open session tabs in the top bar (persisted in session snapshots and preserved across server broadcasts)',
        'Fixed the right-click context menu on open session tabs being unclickable in Electron on Windows (excluded FloatingMenu from window drag region)',
      ],
      fa: [
        'امکان تغییر ترتیب تب‌های باز در نوار بالا با کشیدن و رها کردن (ذخیره در اسنپ‌شات و حفظ ترتیب هنگام دریافت به‌روزرسانی از سرور)',
        'رفع مشکل غیرقابل کلیک بودن گزینه‌های منوی کلیک راست تب‌های باز در نسخه دسکتاپ ویندوز (Electron)',
      ],
    },
  },
  {
    version: '0.10.2',
    title: {
      en: 'Clear Stale Filters & Explicit Empty-Filter State',
      fa: 'پاک‌سازی خودکار فیلتر هنگام تغییر پوشه و تب سرور',
    },
    items: {
      en: [
        'Automatically clears the file filter when changing directories or switching remote server tabs so a leftover search never hides another server’s files',
        'Shows a clear “No files match filter” message with a one-click “Clear filter” button inside subfolders too (previously only shown at root)',
      ],
      fa: [
        'پاک شدن خودکار کادر فیلتر هنگام تغییر پوشه یا جابه‌جایی بین تب سرورها تا فیلتر تب قبلی فایل‌های سرور جدید را مخفی نکند',
        'نمایش پیام واضح «فایلی مطابق فیلتر پیدا نشد» به همراه دکمه «پاک کردن فیلتر» داخل همه زیرپوشه‌ها',
      ],
    },
  },
  {
    version: '0.10.1',
    title: {
      en: 'Cold-Start External Editor Fix & Clearer Edit Transfers',
      fa: 'رفع مشکل اجرای VS Code و نمایش واضح انتقال‌های ویرایش در صف',
    },
    items: {
      en: [
        'Fixed launching VS Code (and other GUI editors) on Windows when the editor is closed (removed SW_HIDE from process spawn)',
        'Transfer Queue now keeps upload/download arrows after completion and labels Edit downloads & Save uploads clearly with the editor name and remote path',
        'Automatically opens the hidden Transfer Queue pane when editing or saving a remote file',
      ],
      fa: [
        'رفع مشکل باز نشدن VS Code و سایر ادیتورهای گرافیکی روی ویندوز وقتی برنامه بسته است',
        'حفظ فلش جهت دانلود/آپلود پس از تکمیل انتقال و نمایش برچسب «دانلود ویرایش» و «آپلود ویرایش» همراه با نام ادیتور و مسیر سرور در صف انتقال',
        'باز کردن خودکار پنل صف انتقال (در صورت مخفی بودن) هنگام ویرایش یا ذخیره فایل‌های ریموت',
      ],
    },
  },
  {
    version: '0.10.0',
    title: {
      en: 'Redesigned Site Editor, What’s New & UI Polish',
      fa: 'بازطراحی فرم سایت، لیست تغییرات آپدیت و بهبود رابط کاربری',
    },
    items: {
      en: [
        'Selectable & creatable Folder / Group dropdown in Add/Edit Site (with folder icons & counts)',
        'Compact categorized Connection Type dropdown (defaulting to FTP) and floating Paste URI popover in the header',
        'Simpler 24-color circular Avatar Color popover and always-visible pinned error / test banner above the footer',
        'Automatic multi-version “What’s New” changelog dialog after updating across one or more releases',
        'Custom themed Transfer Queue Workers selector, clearer Read-Only / Read / Write badges, English label, and improved mobile menu spacing',
      ],
      fa: [
        'انتخابگر کشویی دسته‌بندی (پوشه/گروه) با امکان ساخت مستقیم دسته جدید، نمایش آیکن پوشه و تعداد سایت‌ها',
        'منوی فشرده و دسته‌بندی‌شده نوع اتصال (با پیش‌فرض FTP) و انتقال «وارد کردن URI» به دکمه و پاپ‌آپ در هدر فرم',
        'انتخابگر ساده ۲۴ رنگ آواتار به‌صورت پاپ‌آپ و بنر ثابت و همیشه‌قابل‌مشاهده برای خطاها و تست اتصال بالای فوتر',
        'نمایش خودکار لیست تغییرات همه نسخه‌های میانی پس از نصب آپدیت جدید',
        'منوی اختصاصی و هماهنگ برای انتخاب تعداد Workers در صف انتقال، خواناتر شدن Read-Only و Read / Write، نمایش English و فاصله‌گذاری بهتر منوی موبایل',
      ],
    },
  },
  {
    version: '0.9.5',
    title: {
      en: 'Dynamic Version Sync Across All Builds',
      fa: 'همگام‌سازی خودکار شماره نسخه در تمام بیلدها',
    },
    items: {
      en: [
        'Injected dynamic package version consistently across Desktop (Electron), Vite web UI, and Android builds',
      ],
      fa: [
        'همگام‌سازی خودکار شماره نسخه از package.json در نسخه‌های دسکتاپ، وب و اندروید',
      ],
    },
  },
  {
    version: '0.9.4',
    title: {
      en: 'Live Update Progress & Program Files Installer',
      fa: 'نوار پیشرفت زنده دانلود آپدیت و نصب در Program Files',
    },
    items: {
      en: [
        'Default Windows NSIS installation directory moved to Program Files',
        'Added live download progress bar with speed and percentage when installing updates inside About & Updates',
      ],
      fa: [
        'تغییر مسیر پیش‌فرض نصب ویندوز به Program Files',
        'افزودن نوار پیشرفت زنده همراه با سرعت دانلود هنگام دریافت آپدیت از بخش درباره برنامه',
      ],
    },
  },
  {
    version: '0.9.3',
    title: {
      en: 'Native Android Client & Kotlin Engine',
      fa: 'نسخه بومی اندروید با هسته کاتلین',
    },
    items: {
      en: [
        'Introduced native Android 8.0+ client with all 9 protocols (SSH, SFTP, SCP, FTP/FTPS, WebDAV, S3)',
        'Hardware-backed Android Keystore AES-256-GCM vault and one-handed mobile workspace',
      ],
      fa: [
        'انتشار کلاینت بومی اندروید ۸ به بالا با پشتیبانی از هر ۹ پروتکل اتصال',
        'خزانه رمزنگاری‌شده با Android Keystore و رابط کاربری لمسی مخصوص موبایل',
      ],
    },
  },
  {
    version: '0.9.2',
    title: {
      en: 'Multi-OS Release Automation',
      fa: 'بهبود انتشار خودکار برای همه سیستم‌عامل‌ها',
    },
    items: {
      en: [
        'Improved GitHub Actions release packaging and upload reliability across Windows, macOS, Linux, and Android',
      ],
      fa: [
        'افزایش پایداری ساخت و آپلود بسته‌های نصبی ویندوز، مک، لینوکس و اندروید',
      ],
    },
  },
  {
    version: '0.9.1',
    title: {
      en: 'Dual-Bar Transfer Popup & Large Batch Performance',
      fa: 'پنجره پیشرفت دو‌خطی و بهینه‌سازی صف‌های حجیم',
    },
    items: {
      en: [
        'Added sleek 2-bar Transfer Progress popup (Overall progress + Current file)',
        'Capped Transfer Queue DOM rows to stay smooth during huge folder uploads and downloads',
      ],
      fa: [
        'افزودن پنجره پیشرفت انتقال دوخطی (پیشرفت کل + فایل جاری)',
        'بهینه‌سازی رندر صف انتقال برای جلوگیری از کندی هنگام جابه‌جایی پوشه‌های بسیار حجیم',
      ],
    },
  },
  {
    version: '0.9.0',
    title: {
      en: 'Real FTP/SFTP Pause & Resume + Partial Cleanup',
      fa: 'توقف و ادامه واقعی انتقال‌ها (APPE / REST)',
    },
    items: {
      en: [
        'True FTP/SFTP pause and resume using APPE/REST with automatic cleanup of cancelled partial uploads',
        'Flicker-free transfer queue, background transfer popup, and Windows taskbar progress sync',
      ],
      fa: [
        'توقف و ادامه واقعی آپلود و دانلود در FTP/SFTP با دستورات APPE/REST و پاک‌سازی خودکار فایل‌های ناقص لغوشده',
        'صف انتقال بدون پرش، حالت پس‌زمینه برای پنجره پیشرفت و نمایش وضعیت انتقال روی تسکبار ویندوز',
      ],
    },
  },
  {
    version: '0.8.1',
    title: {
      en: 'Clearer Site Hierarchy & Full Workspace Persistence',
      fa: 'ساختار واضح‌تر سایت‌ها و ذخیره کامل چیدمان',
    },
    items: {
      en: [
        'Improved visual folder/server hierarchy in the Sites list',
        'Persisted pane layout, collapsed folders, and hidden-file preferences inside encrypted vault backups',
      ],
      fa: [
        'ساختار بصری خواناتر برای پوشه‌ها و سرورها در لیست سایت‌ها',
        'ذخیره دائمی چیدمان پنل‌ها، وضعیت پوشه‌ها و تنظیمات فایل‌های مخفی در خزانه',
      ],
    },
  },
  {
    version: '0.8.0',
    title: {
      en: 'Auto Favicons, Pro AI Bridge & Resizable Bottom Split',
      fa: 'دریافت خودکار Favicon و پل حرفه‌ای هوش مصنوعی',
    },
    items: {
      en: [
        'Automatic website favicon fetcher and local custom icon uploader for saved sites',
        'Upgraded AI / MCP Bridge with bulk site allowlist controls and resizable Queue/Console split',
      ],
      fa: [
        'دریافت خودکار آیکن (Favicon) از وب‌سایت و امکان انتخاب آیکن دلخواه برای هر سایت',
        'ارتقای پل هوش مصنوعی (MCP) با انتخاب گروهی سایت‌ها و امکان تغییر عرض صف انتقال و کنسول',
      ],
    },
  },
];

export function getReleaseNotesSince(
  fromVersion: string,
  toVersion: string,
  notes: ReleaseNoteEntry[] = RELEASE_NOTES
): ReleaseNoteEntry[] {
  return notes
    .filter(
      (entry) =>
        compareSemver(entry.version, fromVersion) > 0 &&
        compareSemver(entry.version, toVersion) <= 0
    )
    .sort((a, b) => compareSemver(b.version, a.version));
}

export function resolvePostUpdateNotes(opts: {
  currentVersion: string;
  lastSeenVersion: string | null;
  isExistingUser: boolean;
  notes?: ReleaseNoteEntry[];
}): WhatsNewState | null {
  const list = opts.notes ?? RELEASE_NOTES;
  const current = opts.currentVersion.trim();
  const prev = opts.lastSeenVersion?.trim() || null;

  if (prev) {
    if (compareSemver(current, prev) <= 0) return null;
    const between = getReleaseNotesSince(prev, current, list);
    if (between.length > 0) {
      return { fromVersion: prev, toVersion: current, entries: between };
    }
    const exact = list.filter((e) => compareSemver(e.version, current) === 0);
    return exact.length > 0 ? { fromVersion: prev, toVersion: current, entries: exact } : null;
  }

  // Existing user upgrading from a pre-changelog version (< 0.10.0) without stored lastSeenVersion
  if (opts.isExistingUser) {
    const exact = list.filter((e) => compareSemver(e.version, current) === 0);
    return exact.length > 0 ? { fromVersion: null, toVersion: current, entries: exact } : null;
  }

  return null;
}
