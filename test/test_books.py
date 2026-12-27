"""Exercise the actual Scrapy subprocess and both fixture boundaries."""

import csv
from io import StringIO
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
from http.client import HTTPConnection

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "examples"))
from books import listener  # noqa: E402


def run(routing, fmt):
    # An unreachable environment proxy must not be used, even on direct pages.
    env = {**os.environ, "http_proxy": "http://127.0.0.1:1", "no_proxy": ""}
    result = subprocess.run(
        [sys.executable, "examples/books.py", "--routing", routing, "--format", fmt],
        cwd=ROOT, env=env, text=True, capture_output=True, timeout=40,
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout


class BookTests(unittest.TestCase):
    def test_connections_and_items(self):
        for mode, routes in (
            ("first", ["proxy", "direct", "direct"]),
            ("explicit", ["proxy"] * 3),
            ("middleware", ["proxy"] * 3),
        ):
            with self.subTest(mode=mode):
                pages = json.loads(run(mode, "trace"))
                self.assertEqual([page["path"] for page in pages],
                                 ["/books/1", "/books/2", "/books/3"])
                self.assertEqual([page["route"] for page in pages], routes)
                self.assertEqual([page["status"] for page in pages], [200] * 3)
                books = [item for page in pages for item in page["books"]]
                self.assertEqual([b["sku"] for b in books],
                                 [f"BK-{n:02}" for n in range(1, 10)])
                self.assertEqual(books[4], {"sku": "BK-05", "title": "Form & Field",
                                           "price_usd": "32.50"})

    def test_csv_and_json_match(self):
        items = list(csv.DictReader(StringIO(run("first", "csv"))))
        self.assertEqual(len(items), 9)
        self.assertEqual(items, json.loads(run("middleware", "json")))

    def test_no_forwarding(self):
        with listener() as shop, listener(shop) as gateway:
            for endpoint, target, status in (
                (shop, "/books/1", 200),
                (gateway, shop + "/books/1", 200),
                (gateway, "/books/1", 404),
                (gateway, "http://example.invalid/books/1", 404),
                (gateway, shop + "/books/4", 404),
                (shop, shop + "/books/1", 404),
            ):
                with self.subTest(target=target):
                    conn = HTTPConnection(endpoint.split("://")[1], timeout=3)
                    try:
                        conn.request("GET", target)
                        self.assertEqual(conn.getresponse().status, status)
                    finally:
                        conn.close()


if __name__ == "__main__":
    unittest.main()
