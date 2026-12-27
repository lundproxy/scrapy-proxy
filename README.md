# Scrapy Proxy Setup in Python

<a href="#get-started"><img src="assets/scrapy-banner.svg" width="100%" alt="LundProxy — Crawl with Scrapy. Get started."></a>

<a href="#get-started"><img src="assets/get-started.png" width="131" alt="Get started"></a>
<a href="https://www.lundproxy.com/developers/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=scrapy_proxy&amp;utm_content=documentation"><img src="assets/documentation.png" width="160" alt="Documentation"></a>
<a href="https://www.lundproxy.com/app/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=scrapy_proxy&amp;utm_content=dashboard"><img src="assets/dashboard.png" width="128" alt="Dashboard"></a>
<a href="https://lundproxy.github.io/unlimited-residential-proxies/"><img src="assets/cost-calculator.svg" width="160" alt="Cost calculator"></a>
<a href="https://t.me/lundproxy?text=I%27d%20like%20help%20with%20Scrapy%20proxy%20setup."><img src="assets/telegram.png" width="117" alt="Telegram"></a>

A Scrapy spider can scrape every book and still miss its proxy on page two. This example follows three pages, extracts nine titles and prices, and shows which local server received each request. Compare **request metadata** with **downloader middleware** using the same Python spider.

[**Open the spider lab**](https://lundproxy.github.io/scrapy-proxy/) · [Get started](#get-started) · [Proxy setup](#two-ways-to-set-a-scrapy-proxy) · [Connect LundProxy](#connect-lundproxy) · [FAQ](#frequently-asked-questions)

## Get started

**In the browser:** choose **Start only** in the [spider lab](https://lundproxy.github.io/scrapy-proxy/), then select **Replay crawl**. Watch the route on page two. Select **Apply fix** and compare the results. The browser replays recorded Scrapy runs; the downloaded Python program makes the actual requests.

**In Python:** use Python 3.11+ in a fresh virtual environment. From the repository root, run:

```sh
python -m pip install -r requirements.txt
python examples/books.py --routing first
```

This first run deliberately sets the proxy on the start request only. All three pages return HTTP 200:

```text
200 /books/1 via proxy
200 /books/2 via direct
200 /books/3 via direct
```

Change just the routing policy and run again:

```sh
python examples/books.py --routing explicit
python examples/books.py --routing middleware
```

| Spider setting | First page | Second page | Third page | Books |
| --- | --- | --- | --- | ---: |
| `first` — start only | Proxy | Direct | Direct | 9 |
| `explicit` — pass on follow | Proxy | Proxy | Proxy | 9 |
| `middleware` — set before download | Proxy | Proxy | Proxy | 9 |

The repository example defaults to `explicit`. **Save .py** in the lab makes your current selection the default instead. Run that download with `python books.py` in the folder where you saved it, after installing `Scrapy==2.20.0`.

### What the spider measures

The script starts two short-lived HTTP servers on `127.0.0.1`. The shop accepts paths such as `/books/1`. The proxy fixture accepts the absolute URL of that same local page. Each serves identical HTML and marks its own responses with an `X-Lab-Route` header. The spider reads that header rather than inferring the route from the setting it requested.

Neither server forwards traffic. A local guard rejects other destinations and prevents system proxy settings from changing the experiment. No account or credentials are required. The experiment checks **request routing**, not exit IP rotation, HTTPS tunneling or proxy speed.

## Two ways to set a Scrapy proxy

### Pass the proxy on each request

Use this when only some requests need the proxy. The following excerpt assumes `self.shop` and `self.gateway` are already set, as they are in the example.

```python
async def start(self):
    yield scrapy.Request(self.shop + "/books/1", meta={"proxy": self.gateway})

def parse(self, response):
    # Extract the books here.
    next_page = response.css('a[rel="next"]::attr(href)').get()
    if next_page:
        yield response.follow(next_page, meta={"proxy": self.gateway})
```

With the default metadata settings in this project, `response.follow()` creates a new request without copying the previous proxy. Pass just the setting you need. Copying all of `response.meta` can carry internal state such as retry counts to unrelated requests. See [Scrapy request metadata](https://docs.scrapy.org/en/latest/topics/request-response.html#scrapy.http.Request.meta).

### Use downloader middleware

If every request in a spider should take the same route, set it in one place. The example registers `BookProxy` at priority 740, before Scrapy’s built-in `HttpProxyMiddleware` at 750. The parser can then use `yield response.follow(next_page)` with no proxy logic.

```python
class BookProxy:
    @classmethod
    def from_crawler(cls, crawler):
        instance = cls()
        instance.gateway = crawler.spider.gateway
        return instance

    def process_request(self, request):
        request.meta["proxy"] = self.gateway

# For a spider with its own configured gateway:
DOWNLOADER_MIDDLEWARES = {BookProxy: 740}
```

Register this middleware only for spiders with an appropriate scope. In the demo, a separate local guard limits requests to the three fixture URLs. See [Scrapy downloader middleware](https://docs.scrapy.org/en/latest/topics/downloader-middleware.html#httpproxymiddleware).

## Export JSON and CSV

The spider writes route notes to standard error and the selected output to standard output. Save either the books or the full route trace:

```sh
python examples/books.py --format json > books.json
python examples/books.py --format csv > books.csv
python examples/books.py --routing first --format trace > trace.json
```

```csv
sku,title,price_usd
BK-01,Tidal Atlas,24.00
BK-02,The Long Trail,18.50
BK-03,After Sunset,16.00
```

The price stays a decimal string so `24.00` keeps both decimal places. For arithmetic, use `Decimal(item["price_usd"])` from Python’s `decimal` module.

## Connect LundProxy

Keep the practice spider local. In **your own spider**, for a site you have permission to crawl, choose the [entry gateway in the lab](https://lundproxy.github.io/scrapy-proxy/#gateway) and use your assigned port and full proxy username from the [dashboard](https://www.lundproxy.com/app/?utm_source=github&utm_medium=referral&utm_campaign=scrapy_proxy&utm_content=proxy_setup). Replace the placeholders only in a private copy.

```python
from urllib.parse import quote

user = quote("your-full-proxy-username", safe="")
password = quote("your-proxy-password", safe="")
gateway = f"http://{user}:{password}@eu.proxy.lundproxy.com:12345"

# Inside the spider callback, for an authorized next_page:
# yield response.follow(next_page, meta={"proxy": gateway})
```

| Product | United States | Europe | Asia |
| --- | --- | --- | --- |
| Rotating Proxies | `us.proxy.lundproxy.com` | `eu.proxy.lundproxy.com` | `as.proxy.lundproxy.com` |
| Premium Residential | `us.residential.lundproxy.com` | `eu.residential.lundproxy.com` | `as.residential.lundproxy.com` |

For dedicated ports, use the exact host and port on your order. The gateway is the entry point, not your exit country. For a sticky session, use the complete generated username from a compatible plan. Keep credentials out of Git and logs. Respect site rules and rate limits. [Request a developer trial through Telegram support](https://t.me/lundproxy?text=I%27d%20like%20to%20request%20a%20Scrapy%20developer%20trial.).

## Frequently asked questions

<details>
<summary>Why did all nine books arrive when two requests missed the proxy?</summary>

The two listeners serve the same catalog. Data quality and route verification are separate checks. Inspect the trace rather than using the record count as proof of the route.

</details>

<details>
<summary>Does setting a proxy on every request rotate the IP?</summary>

No. It selects a proxy endpoint. Connection pooling, session settings and the provider’s rotation policy affect the exit IP. Compare connection reuse in the [Python rotation lab](https://lundproxy.github.io/rotating-proxies-with-python/).

</details>

<details>
<summary>Can I use the practice proxy for another site?</summary>

No. The fixture accepts only the three local catalog URLs and stops when the spider finishes. It cannot forward arbitrary requests or open HTTPS tunnels.

</details>

<details>
<summary>What should I check if my own spider gets HTTP 407?</summary>

Check the assigned port, proxy password and full generated username. Quote the credentials separately, not the entire URL. If your order uses an IP allowlist, confirm the worker’s source address is authorized. See [LundProxy CLI diagnostics](https://github.com/lundproxy/cli).

</details>

## Tests and local preview

With the Python requirements installed, run the checks below. Only the browser tests and portable preview require Node.js 20+ (24 recommended).

```sh
python -m unittest discover -s test -v
python scripts/build.py --check
npm ci
npx playwright install chromium --only-shell
npm run preview
npm test
```

After editing the spider, run `python scripts/build.py` to refresh `docs/recordings.js`. Then rebuild the preview. Open `preview/index.html` for the README or `preview/explorer.html` for the lab. Each file works offline.

[Playwright tutorial](https://github.com/lundproxy/playwright-web-scraping) · [Python rotation](https://github.com/lundproxy/rotating-proxies-with-python) · [Python SDK](https://github.com/lundproxy/python-sdk) · [CLI](https://github.com/lundproxy/cli) · [MCP](https://github.com/lundproxy/mcp) · [Agent Skills](https://github.com/lundproxy/agent-skills)
