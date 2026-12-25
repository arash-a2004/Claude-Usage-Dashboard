<div dir="rtl">

# داشبورد مصرف Claude Code

مصرف توکن و هزینهٔ تخمینی **Claude Code** را به تفکیک عضو تیم، مدل و بازهٔ زمانی ببینید. داشبورد روی سرور خودتان اجرا می‌شود و برنامهٔ جمع‌آوری آمار روی macOS، لینوکس و ویندوز کار می‌کند.

**نیازی به کلید API شرکت Anthropic نیست.** آمار از فایل‌های محلی خوانده می‌شود. متن گفت‌وگوها و محتوای ابزارها روی دستگاه می‌ماند.

[شروع سریع](#quick-start) · [اتصال اعضای تیم](#connect-a-teammate) · [نحوهٔ جمع‌آوری آمار](#how-collection-works) · [دریافت آمار مصرف](#fetch-usage-data) · [داکر](#docker) · [عیب‌یابی](#troubleshooting)

![نمای کلی مصرف توکن در هفت روز، هزینهٔ تخمینی API، تعداد درخواست‌ها، اعضای فعال و بودجهٔ ماهانه](docs/screenshots/overview.png)

*داده‌های تصاویر ساختگی‌اند. بودجه همیشه مربوط به ماه جاری است، حتی اگر بازهٔ دیگری انتخاب کنید.*

<a name="quick-start"></a>

## شروع سریع

پیش‌نیاز سرور: **Node.js نسخهٔ ۲۲٫۱۸ یا بالاتر** (پیشنهاد: نسخهٔ ۲۶) و npm. نیازی به نصب جداگانهٔ SQLite نیست.

<div dir="ltr">

```sh
git clone https://github.com/arash-a2004/Claude-Usage-Dashboard.git
cd Claude-Usage-Dashboard
npm ci
npm start
```

</div>

دستور `npm start` فایل‌های نصب، پایگاه داده و قیمت‌های اولیه را آماده می‌کند. [داشبورد محلی](http://localhost:8086) را باز کنید.

1. در **Settings**، از بخش **Member access** گزینهٔ **Add member** را بزنید و برای هر عضو نامی یکتا وارد کنید.
2. دستور نصب متناسب با سیستم‌عامل عضو یا توکن شخصی را کپی کنید. توکن **فقط یک بار** نمایش داده می‌شود.
3. نصب را با همان حساب کاربری Claude Code انجام دهید. پس از اولین ارسال، **Last upload** را در **Settings** بررسی و صفحهٔ **Overview** را تازه‌سازی کنید.

> [!IMPORTANT]
> بدون `DASHBOARD_PASSWORD`، **هر کسی که به سرور وصل شود دسترسی مدیریتی دارد**. پیش از دعوت اعضا، [رمز عبور و نشانی HTTPS را تنظیم کنید](#team-deployment). نشانی `localhost` روی دستگاه هر عضو به همان دستگاه اشاره می‌کند.

<a name="try-a-local-preview-without-installing-anything"></a>

### پیش‌نمایش محلی بدون نصب

از پوشهٔ اصلی مخزن اجرا کنید. این دستورها به توکن نیاز ندارند، داده‌ای نمی‌فرستند و وضعیت همگام‌سازی را تغییر نمی‌دهند.

**macOS و لینوکس:**

<div dir="ltr">

```sh
python3 -I collector/posix/collector.py --preview
```

</div>

**ویندوز (PowerShell):**

<div dir="ltr">

```powershell
powershell.exe -NoProfile -File .\collector\windows\collector.ps1 -Preview
```

</div>

اگر هنوز گفت‌وگویی ندارید، داده‌های آزمایشی را با بازهٔ زمانی بزرگ‌تر بررسی کنید:

<div dir="ltr">

```sh
python3 -I collector/posix/collector.py --json --projects-dir test/fixtures/transcripts --days 30000
```

</div>

خروجی مورد انتظار: [دو رکورد](test/fixtures/expected.json) با مجموع **۱۹٬۲۷۵ توکن**.

<a name="explore-the-dashboard"></a>

## آشنایی با داشبورد

**Members** مصرف توکن، درخواست‌ها، نشست‌ها، هزینه و آخرین فعالیت اعضا را مقایسه می‌کند. برای دیدن جزئیات هر عضو روی ردیف مربوط به آن کلیک کنید.

![جدول اعضای تیم با تفکیک نوع توکن، تعداد درخواست‌ها و نشست‌ها، هزینه و آخرین فعالیت](docs/screenshots/members.png)

**Models** سهم هر مدل از توکن‌ها و هزینه را نشان می‌دهد. در این مثال، Sonnet 4.6 با وجود مصرف توکن بیشتر از Opus 4.6، هزینهٔ کمتری دارد.

![مقایسهٔ سهم مصرف توکن و هزینهٔ پنج مدل Claude](docs/screenshots/models.png)

<details>
<summary><strong>جزئیات هر عضو</strong> — مصرف روزانه، سهم مدل‌ها و نقشهٔ حرارتی درخواست‌ها به تفکیک روز هفته و ساعت</summary>

برای نمودار ساعتی **Today** و برای نمودار روزانه **7 days**، **30 days** یا بازهٔ دلخواه تا ۳۶۶ روز را انتخاب کنید. نقشهٔ حرارتی تعداد درخواست‌ها را نشان می‌دهد، نه توکن‌ها.

![نمودار مصرف یک عضو فرضی، تفکیک مصرف بر اساس مدل و نقشهٔ حرارتی ساعتی درخواست‌ها](docs/screenshots/member-activity.png)

</details>

<a name="team-deployment"></a>

## راه‌اندازی برای تیم

در ریشهٔ پروژه، [`.env.example`](.env.example) را با نام `.env` کپی کنید. نشانی سرور و رمزی قوی و منحصربه‌فرد را جایگزین مقادیر نمونه کنید. این مثال برای پراکسی معکوس روی همان میزبان است:

<div dir="ltr">

```dotenv
HOST=127.0.0.1
PORT=8086
DATABASE_PATH=./data/dashboard.sqlite
PUBLIC_URL=https://usage.example.org
DASHBOARD_PASSWORD=replace-with-a-long-random-password
```

</div>

| متغیر | مقدار پیش‌فرض | کاربرد |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | نشانی‌ای که Node.js روی آن به درخواست‌ها گوش می‌دهد. فقط در شبکهٔ محافظت‌شده از `0.0.0.0` استفاده کنید. |
| `PORT` | `8086` | درگاه دریافت درخواست‌های HTTP. |
| `DATABASE_PATH` | `./data/dashboard.sqlite` | مسیر فایل پایگاه داده که سرور و ابزار خط فرمان هر دو از آن استفاده می‌کنند. |
| `PUBLIC_URL` | `http://localhost:<PORT>` | نشانی پایهٔ سرور در دستورهای نصب. نباید شامل مسیر، اطلاعات ورود یا پارامترهای جست‌وجو باشد. |
| `DASHBOARD_PASSWORD` | تعیین نشده | رمز عبور مشترک مدیران داشبورد که از توکن شخصی ارسال آمار هر عضو جداست. |

متغیرهای محیطی بر `.env` اولویت دارند. پس از تغییر تنظیمات، سرور را دوباره راه‌اندازی کنید. `PUBLIC_URL` به‌تنهایی DNS یا TLS را تنظیم نمی‌کند. TLS را روی پراکسی معکوس فعال کنید و درخواست‌ها را به درگاه HTTP سرور بفرستید.

**حتی در شبکهٔ داخلی از HTTPS استفاده کنید.** برنامه HTTP را فقط برای `localhost`، نشانی‌های بازگشتی، IPv4 خصوصی و IPv6 محلی یکتا می‌پذیرد. در HTTP توکن‌ها و فایل‌های دانلودی در معرض شنودند.

<a name="manage-members-from-the-terminal"></a>

### مدیریت اعضا از طریق خط فرمان

برای مدیریت اعضا از نام یا شناسهٔ خروجی `list` استفاده کنید:

<div dir="ltr">

```sh
node src/cli.ts member add "Alex Chen"
node src/cli.ts member list
node src/cli.ts member rename "Alex Chen" "Alex C."
node src/cli.ts member rotate "Alex C."
node src/cli.ts member revoke "Alex C."
```

</div>

**Rotate** توکن را عوض و دسترسی عضو را دوباره فعال می‌کند؛ نصب را با توکن جدید تکرار کنید. **Revoke** ارسال را بدون حذف سوابق یا برنامه متوقف می‌کند. هر دو گزینه در **Settings** هم هستند.

<a name="connect-a-teammate"></a>

## اتصال اعضای تیم

دستور نصب اختصاصی داشبورد را با حساب عادی کاربر اجرا کنید. **دستور را خصوصی بفرستید**؛ توکن شخصی دارد و ممکن است در تاریخچهٔ خط فرمان بماند. برای ورود تعاملی توکن، از روش‌های زیر استفاده کنید.

نشانی نمونه را با نشانی سرور تیم جایگزین کنید. هر دو نصب‌کننده `CLAUDE_USAGE_URL` و `CLAUDE_USAGE_TOKEN` را از محیط می‌خوانند. توکن عضو با رمز داشبورد فرق دارد.

<a name="macos-and-linux"></a>

### نصب روی macOS و لینوکس

پیش‌نیاز: Bash نسخهٔ ۳٫۲ و Python نسخهٔ ۳٫۶ یا بالاتر. فایل نصب را ذخیره کنید و خروجی دانلود را مستقیم به Bash ندهید.

<div dir="ltr">

```sh
export CLAUDE_USAGE_URL=https://usage.example.org
curl -fsS "$CLAUDE_USAGE_URL/download/install.sh" -o install.sh
bash install.sh --no-schedule     # نصب اولیه و دریافت توکن بدون فعال‌سازی زمان‌بندی
bash install.sh --run --preview   # بررسی محلی هشت فیلد ارسالی
bash install.sh --run --full      # ارسال فوری آمار هفت روز گذشته
bash install.sh                   # ورود دوبارهٔ توکن برای فعال‌سازی زمان‌بندی
bash install.sh --status
```

</div>

برای نصب مستقیم پس از دانلود، یک بار `bash install.sh` را اجرا کنید. گزینهٔ `--no-schedule` زمان‌بندی قبلی را غیرفعال نمی‌کند.

| سیستم‌عامل | پوشهٔ نصب | زمان‌بندی اجرا |
| --- | --- | --- |
| macOS | `~/Library/Application Support/ClaudeUsageDashboard/` | عامل `launchd` با نام `com.claude-usage-dashboard.collector` هنگام بارگذاری و سپس هر ۳۰ دقیقه اجرا می‌شود. |
| لینوکس | `~/.local/share/claude-usage-dashboard/` | هر ۳۰ دقیقه با تایمر کاربری `systemd` به نام `claude-usage-dashboard.timer` یا با `cron`. |

بعضی سرویس‌ها فقط هنگام ورود کاربر اجرا می‌شوند. برای حذف برنامه، تنظیمات و زمان‌بندی از `bash install.sh --uninstall` استفاده کنید.

<a name="windows"></a>

### نصب روی ویندوز

پیش‌نیاز: Windows PowerShell نسخهٔ ۵٫۱ و Task Scheduler. نصب، زمان‌بندی را بلافاصله فعال می‌کند. در صورت نیاز ابتدا [پیش‌نمایش محلی](#try-a-local-preview-without-installing-anything) را ببینید.

<div dir="ltr">

```powershell
$env:CLAUDE_USAGE_URL = 'https://usage.example.org'
Invoke-WebRequest "$env:CLAUDE_USAGE_URL/download/install.cmd" -OutFile .\install.cmd -UseBasicParsing -MaximumRedirection 0
.\install.cmd
```

</div>

توکن عضو را هنگام نصب وارد کنید. وظیفهٔ `ClaudeUsageDashboard` حدود یک دقیقه پس از نصب، هنگام ورود و هر ۳۰ دقیقه با حساب کاربر فعلی اجرا می‌شود.

برای پیش‌نمایش، ارسال کامل و بررسی وضعیت زمان‌بندی:

<div dir="ltr">

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard'
powershell.exe -NoProfile -File "$dir\collector.ps1" -Preview
powershell.exe -NoProfile -File "$dir\collector.ps1" -Full
Get-ScheduledTaskInfo -TaskName ClaudeUsageDashboard
```

</div>

<details>
<summary>حذف برنامه از ویندوز</summary>

با حسابی که برنامه را نصب کرده است اجرا کنید:

<div dir="ltr">

```powershell
Unregister-ScheduledTask -TaskName ClaudeUsageDashboard -Confirm:$false
$dir = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard'
'collector.ps1','config.json','state.json' | ForEach-Object { Remove-Item -LiteralPath (Join-Path $dir $_) -ErrorAction SilentlyContinue }
```

</div>

</details>

<a name="how-collection-works"></a>

## نحوهٔ جمع‌آوری آمار

نسخه‌های [پایتون](collector/posix/collector.py) و [پاورشل](collector/windows/collector.ps1) آمار هفت روز گذشته را از `~/.claude/projects/**/*.jsonl` می‌خوانند. برای تغییر مسیر، `CLAUDE_CONFIG_DIR` را روی پوشهٔ والد `projects` تنظیم کنید.

برنامه و سرور برای هر عضو و پیام، اولین زمان ثبت و بیشترین مقدار هر شمارنده را نگه می‌دارند. بنابراین ارسال دوبارهٔ یک پیام، مصرف را دو بار حساب نمی‌کند.

برنامه فقط فایل‌های تغییرکرده را بررسی می‌کند و پس از ارسال موفق همهٔ بسته‌ها، `state.json` را به‌روز می‌کند. اگر این فایل حذف یا خراب شود، بررسی از نو انجام می‌شود.

هر درخواست `POST /api/ingest/samples` با توکن عضو (`Authorization: Bearer <member token>`) بین ۱ تا ۵۰۰ رکورد در قالب `{ "samples": [...] }` می‌فرستد. حداکثر حجم هر درخواست ۲ مِبی‌بایت (MiB) است.

<a name="what-leaves-the-device"></a>

### چه داده‌هایی از دستگاه خارج می‌شوند؟

| فیلد ارسالی | منبع در رکورد Claude Code |
| --- | --- |
| `sampleKey` | هش SHA-256 از `message.id` به‌صورت رشتهٔ هگزادسیمال |
| `sessionKey` | هش SHA-256 از `sessionId` به‌صورت رشتهٔ هگزادسیمال؛ اگر شناسه موجود نباشد، نام فایل بدون پسوند `.jsonl` مبنای هش است. |
| `occurredAt` | زمان `timestamp` بر حسب میلی‌ثانیه و بر مبنای UTC |
| `model` | مقدار `message.model` یا در صورت نبود آن، `unknown` |
| `inputTokens` | `message.usage.input_tokens` |
| `outputTokens` | `message.usage.output_tokens` |
| `cacheReadTokens` | `message.usage.cache_read_input_tokens` |
| `cacheWriteTokens` | `message.usage.cache_creation_input_tokens` |

متن گفت‌وگوها، محتوای ابزارها، مسیر فایل‌ها، نام پروژه‌ها و شناسه‌های خام ارسال نمی‌شوند. **مصرف ناشناس نیست**؛ سرور با توکن عضو، آمار را به نام همان شخص ثبت می‌کند.

سرور هش توکن و دستگاه خود توکن را در فایل خصوصی `config.json` نگه می‌دارد. از این فایل، پایگاه داده و نسخه‌های پشتیبان محافظت کنید. سرآیند احراز هویت و بدنهٔ درخواست‌ها را در گزارش‌ها ثبت نکنید.

<a name="fetch-usage-data"></a>

## دریافت آمار مصرف

توکن عضو فقط برای **ارسال** آمار است و اجازهٔ خواندن آمار تیم را نمی‌دهد.

<a name="local-json-and-manual-backfill"></a>

### دریافت خروجی JSON محلی و ارسال دستی سوابق

در macOS و لینوکس:

<div dir="ltr">

```sh
# خواندن فراداده‌های محلی بدون ارسال یا تغییر وضعیت همگام‌سازی
bash install.sh --run --json --projects-dir "$HOME/.claude/projects"

# ارسال سوابق ۳۰ روز گذشته، شامل فایل‌های بدون تغییر
bash install.sh --run --full --days 30
```

</div>

در ویندوز:

<div dir="ltr">

```powershell
$collector = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard\collector.ps1'
powershell.exe -NoProfile -File $collector -Json -ProjectsDir "$HOME\.claude\projects"
powershell.exe -NoProfile -File $collector -Full -Days 30
```

</div>

گزینه‌های `--full` و `-Full` فایل‌های بدون تغییر را هم بررسی می‌کنند. برای افزایش بازه از `--days N` یا `-Days N` استفاده کنید. فقط سوابق موجود روی دستگاه قابل بازیابی‌اند.

<a name="dashboard-api"></a>

### رابط برنامه‌نویسی داشبورد (API)

نمونهٔ دریافت آمار از سرور محلی بدون رمز عبور:

<div dir="ltr">

```sh
BASE=http://127.0.0.1:8086
curl -fsS "$BASE/api/stats/summary"
curl -fsS "$BASE/api/stats/members"
curl -fsSG "$BASE/api/stats/series" \
  --data-urlencode 'from=2026-12-19T00:00:00Z' \
  --data-urlencode 'to=2026-12-26T00:00:00Z' \
  --data-urlencode 'bucket=day' --data-urlencode 'tz=0' --data-urlencode 'byModel=1'
```

</div>

برای دریافت کل سوابق، `from` و `to` را حذف کنید. روی سرور دارای رمز، ابتدا `POST /api/login` را با بدنهٔ `{ "password": "…" }` بفرستید، کوکی `cud_session` را نگه دارید و در پایان `POST /api/logout` را فراخوانی کنید.

<details>
<summary>نمونهٔ پایتون: دریافت آمار هفت روز گذشته به تفکیک عضو</summary>

ابتدا `CLAUDE_USAGE_URL` را روی نشانی HTTPS سرور مورد اعتماد خود تنظیم کنید. اسکریپت رمز را هنگام اجرا می‌پرسد و کوکی را فقط در حافظه نگه می‌دارد.

<div dir="ltr">

```python
import getpass, http.cookiejar, json, os, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

base = os.environ['CLAUDE_USAGE_URL'].rstrip('/')
client = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def api(path, body=None):
    data = None if body is None else json.dumps(body).encode('utf-8')
    request = urllib.request.Request(base + '/api/' + path, data=data,
                                     headers={'Content-Type': 'application/json'})
    with client.open(request, timeout=15) as response:
        return json.load(response)

api('login', {'password': getpass.getpass('رمز عبور داشبورد: ')})
try:
    now = datetime.now(timezone.utc)
    query = urllib.parse.urlencode({'from': (now - timedelta(days=7)).isoformat(),
                                    'to': now.isoformat()})
    for row in api('stats/members?' + query)['members']:
        print(row['id'], row['name'], row['totalTokens'], row['costUsd'])
finally:
    api('logout', {})
```

</div>

</details>

| مسیر درخواست `GET` | پاسخ | گروه‌بندی یا فیلتر اختیاری |
| --- | --- | --- |
| `/api/stats/summary` | مجموع مصرف، تعداد اعضای فعال و نشست‌های یکتا | کل تیم |
| `/api/stats/members` | آرایهٔ `members[]` شامل اعضای غیرفعال و شناسهٔ اعضا | کل تیم |
| `/api/stats/models` | آرایهٔ `models[]` شامل تعداد توکن‌ها و هزینه‌ها | `memberId` |
| `/api/stats/series` | آرایهٔ `points[]` با برچسب بازه‌ها بر اساس ساعت محلی | `bucket=day` یا `bucket=hour`، `byModel=1`، `memberId`، `tz` |
| `/api/stats/activity` | آرایهٔ `cells[]` شامل روز هفته (یکشنبه = ۰)، ساعت و تعداد درخواست‌ها | `memberId`، `tz` |

زمان‌ها را با قالب ISO و منطقهٔ زمانی وارد کنید. بازه شامل `from` است اما `to` را در بر نمی‌گیرد. پارامتر `tz` اختلاف با UTC بر حسب دقیقه است (مثلاً `210` برای `UTC+03:30`) و فقط روی گروه‌بندی اثر می‌گذارد.

نشست مدیریتی پس از ۱۲ ساعت یا راه‌اندازی مجدد سرور منقضی می‌شود. حساب فقط‌خواندنی وجود ندارد. برای بررسی وضعیت ورود از `GET /api/auth` و برای سلامت سرور از مسیر عمومی `GET /api/health` استفاده کنید.

<a name="interpreting-costs"></a>

## هزینه‌ها چطور محاسبه می‌شوند؟

هزینه بر اساس تعرفهٔ هر مدل برای توکن‌های ورودی، خروجی، خواندن از کش و نوشتن در کش محاسبه می‌شود. **این برآورد معادل هزینهٔ API است، نه صورت‌حساب Pro یا Max یا سهمیهٔ باقی‌مانده.** بودجهٔ ماهانه هم جلوی مصرف بیشتر را نمی‌گیرد.

- درخواست‌های بدون قیمت در مبلغ کل محاسبه نمی‌شوند. پیش از گزارش هزینه، `unpricedRequests` را بررسی کنید.
- قیمت‌ها را در **Settings** بخش **Model prices** ویرایش کنید. تغییرات روی سوابق گذشته هم اعمال می‌شوند.
- [قیمت‌های اولیه](pricing/pricing.json) بر اساس [تعرفه‌های Claude](https://claude.com/pricing) و برآوردهای LiteLLM هستند. نرخ کش یک‌ساعته، متن طولانی، حالت سریع، تخفیف و مالیات ممکن است در برآورد لحاظ نشده باشند.

<a name="docker"></a>

## اجرا با داکر

در فایل `.env` مقادیر `DASHBOARD_PASSWORD` و `PUBLIC_URL` را تنظیم کنید و سپس دستورهای زیر را اجرا کنید:

<div dir="ltr">

```sh
docker compose up -d --build
docker compose exec dashboard node src/cli.ts member list
docker compose logs dashboard
```

</div>

[Compose](compose.yaml) به رمز عبور نیاز دارد. سرویس به‌طور پیش‌فرض روی `127.0.0.1` منتشر می‌شود و داده‌ها در یک volume نام‌دار در `/data` می‌مانند. برای تغییر نشانی میزبان از `BIND_ADDRESS` استفاده کنید. با تغییر `PORT`، مقدار `PUBLIC_URL` را هم به‌روز کنید.

دستور `docker compose down` داده‌ها را حذف نمی‌کند. برای پشتیبان‌گیری از قابلیت آنلاین SQLite استفاده کنید یا پس از توقف سرور، فایل‌های پایگاه داده و WAL را با هم کپی کنید.

<a name="troubleshooting"></a>

## عیب‌یابی

| مشکل | راه بررسی و رفع آن |
| --- | --- |
| خروجی پیش‌نمایش `[]` است. | مطمئن شوید Claude Code با همین حساب کاربری اجرا می‌شود. مقدار `CLAUDE_CONFIG_DIR` را بررسی کنید و بازهٔ زمانی طولانی‌تری را امتحان کنید. گفت‌وگوهای نسخهٔ وب Claude و سایر برنامه‌ها جمع‌آوری نمی‌شوند. |
| پیش‌نمایش داده دارد، اما داشبورد خالی است. | بازهٔ زمانی داشبورد، نشانی پایهٔ سرور و زمان **Last upload** را بررسی کنید. یک همگام‌سازی کامل دستی انجام دهید. وقتی تغییری رخ نداده باشد، برنامه حتی پیام اعلام وضعیت هم نمی‌فرستد. |
| ارسال آمار خطای `401` می‌دهد. | بررسی کنید دسترسی عضو لغو نشده باشد. اگر توکن گم شده، با **Rotate** توکن جدید بسازید و نصب را با دستور جدید تکرار کنید. |
| دریافت آمار خطای `401` می‌دهد. | با رمز عبور داشبورد وارد شوید و کوکی نشست را نگه دارید. توکن شخصی عضو فقط برای ارسال آمار است. |
| یکی از اعضای تیم نمی‌تواند متصل شود. | مطمئن شوید دستور نصب شامل نشانی `PUBLIC_URL` در دسترس تیم است، نه `localhost`. تنظیمات TLS و پاسخ مسیر `/api/health` را بررسی کنید. |
| مجموع مصرف با ابزار دیگری متفاوت است. | منطقهٔ زمانی، تاریخ‌ها، دسته‌بندی توکن‌های کش و قواعد حذف پیام‌های تکراری را در هر دو ابزار یکسان کنید. این داشبورد نمی‌تواند فایل‌های گفت‌وگوی مفقودشده را از Anthropic دریافت کند. |

<a name="development"></a>

## توسعه

<div dir="ltr">

```sh
npm run dev               # راه‌اندازی مجدد پس از تغییر کد سرور
npm run build:collectors  # ساخت دوبارهٔ فایل‌های نصب لینوکس، مک و ویندوز
npm run typecheck
npm test
```

</div>

[اسکریپت ساخت](scripts/build-collectors.mjs) از کدهای [collector/](collector/) دو فایل نصب مستقل می‌سازد. [آزمون‌های CI](.github/workflows/ci.yml) با داده‌های ساختگی روی لینوکس، macOS و ویندوز اجرا می‌شوند.

</div>
