"""Run a Scrapy spider against a three-page, loopback-only bookshop.

Two temporary HTTP listeners serve the same catalog. One handles normal
requests, the other only accepts proxy-style requests for this exact shop.
Neither handler opens outbound connections. No account or proxy needed.
"""

import argparse
from contextlib import contextmanager
import csv
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import sys
from threading import Thread

import scrapy
from scrapy.crawler import AsyncCrawlerProcess
from scrapy.exceptions import IgnoreRequest


DEFAULT_ROUTING = "explicit"
DEFAULT_FORMAT = "json"
ROUTING = ("first", "explicit", "middleware")
CATALOG = (
    (("BK-01", "Tidal Atlas", "24.00"), ("BK-02", "The Long Trail", "18.50"),
     ("BK-03", "After Sunset", "16.00")),
    (("BK-04", "Quiet Cities", "22.00"), ("BK-05", "Form & Field", "32.50"),
     ("BK-06", "Open Studio", "19.00")),
    (("BK-07", "Night Orbits", "27.00"), ("BK-08", "Solar Notes", "12.50"),
     ("BK-09", "Lunar Maps", "34.00")),
)


class BookSpider(scrapy.Spider):
    name = "books"

    async def start(self):
        meta = {} if self.routing == "middleware" else {"proxy": self.gateway}
        yield scrapy.Request(self.shop + "/books/1", meta=meta)

    def parse(self, response):
        books = []
        for card in response.css("article[data-sku]"):
            item = {
                "sku": card.attrib["data-sku"],
                "title": card.css("h2::text").get(),
                "price_usd": card.css(".price::text").get().removeprefix("$"),
            }
            books.append(item)
            yield item

        # The listener that actually received the GET supplies this header.
        self.trace.append({
            "path": response.url.removeprefix(self.shop),
            "route": response.headers[b"X-Lab-Route"].decode("ascii"),
            "status": response.status,
            "books": books,
        })
        next_page = response.css('a[rel="next"]::attr(href)').get()
        if next_page:
            if self.routing == "explicit":
                yield response.follow(next_page, meta={"proxy": self.gateway})
            else:
                yield response.follow(next_page)


class BookProxy:
    """Assign the proxy before Scrapy's built-in HttpProxyMiddleware (750)."""

    @classmethod
    def from_crawler(cls, crawler):
        instance = cls()
        instance.gateway = crawler.spider.gateway
        return instance

    def process_request(self, request):
        request.meta["proxy"] = self.gateway


class LocalOnly:
    """Fixture guard shared by all three modes. Never use a system proxy."""

    @classmethod
    def from_crawler(cls, crawler):
        instance = cls()
        instance.shop = crawler.spider.shop
        instance.gateway = crawler.spider.gateway
        return instance

    def process_request(self, request):
        paths = {f"{self.shop}/books/{n}" for n in range(1, len(CATALOG) + 1)}
        if request.url not in paths:
            raise IgnoreRequest("Only the local shop is allowed")
        # Explicit None suppresses http_proxy if this request has no route.
        if request.meta.setdefault("proxy", None) not in (None, self.gateway):
            raise IgnoreRequest("Only the local proxy is allowed")


def page_html(number):
    cards = "".join(
        f'<article data-sku="{sku}"><h2>{escape(title)}</h2>'
        f'<span class="price">${price}</span></article>'
        for sku, title, price in CATALOG[number - 1]
    )
    if number < len(CATALOG):
        cards += f'<a rel="next" href="/books/{number + 1}">Next</a>'
    return f'<!doctype html><meta charset="utf-8"><main>{cards}</main>'.encode()


@contextmanager
def listener(shop=None):
    """Serve origin-form paths directly or absolute-form URLs at the proxy."""
    pages = {
        f"{shop or ''}/books/{n}": page_html(n)
        for n in range(1, len(CATALOG) + 1)
    }

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in pages:
                self.send_error(404)
                return
            body = pages[self.path]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Lab-Route", "proxy" if shop else "direct")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def crawl(routing):
    middleware = {LocalOnly: 745}
    if routing == "middleware":
        middleware[BookProxy] = 740
    process = AsyncCrawlerProcess(settings={
        "DOWNLOADER_MIDDLEWARES": middleware,
        "CONCURRENT_REQUESTS_PER_DOMAIN": 1,
        "TELNETCONSOLE_ENABLED": False,
        "LOG_LEVEL": "ERROR",
        "DOWNLOAD_TIMEOUT": 5,
        "REDIRECT_ENABLED": False,
        "RETRY_ENABLED": False,
    })
    trace = []
    with listener() as shop, listener(shop) as gateway:
        crawler = process.create_crawler(BookSpider)
        task = process.crawl(crawler, shop=shop, gateway=gateway,
                             routing=routing, trace=trace)
        process.start()
        task.result()

    expected = sum(map(len, CATALOG))
    if (len(trace) != len(CATALOG)
            or crawler.stats.get_value("item_scraped_count") != expected
            or crawler.stats.get_value("finish_reason") != "finished"):
        raise RuntimeError("Incomplete crawl; check the Scrapy errors above.")
    return trace


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--routing", choices=ROUTING, default=DEFAULT_ROUTING,
                        help="Set the proxy only at start, on every follow, or in middleware")
    parser.add_argument("--format", choices=["json", "csv", "trace"], default=DEFAULT_FORMAT,
                        help="Export items as JSON or CSV, or a full route trace as JSON")
    args = parser.parse_args()
    pages = crawl(args.routing)
    books = [item for page in pages for item in page["books"]]
    for page in pages:
        print(f'{page["status"]} {page["path"]} via {page["route"]}', file=sys.stderr)
    if args.format == "csv":
        writer = csv.DictWriter(sys.stdout, fieldnames=books[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(books)
    else:
        print(json.dumps(pages if args.format == "trace" else books, indent=2))


if __name__ == "__main__":
    main()
