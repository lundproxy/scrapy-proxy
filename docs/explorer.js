"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const mode = () => $("mode").querySelector('[aria-pressed="true"]').value;
  const trace = () => recordings.runs[mode()];
  const items = () => trace().flatMap(page => page.books);
  const elem = (name, cls, value) => {
    const node = document.createElement(name);
    node.className = cls;
    if (value !== undefined) node.textContent = value;
    return node;
  };

  const notes = {
    first: ["Two requests missed the proxy.", "The start request sets the route, but each follow creates a new request without that setting."],
    explicit: ["All three pages used the proxy.", "Each follow passes a fresh proxy setting. The spider gets the same nine books without a direct request."],
    middleware: ["All three pages used the proxy.", "BookProxy sets the route before Scrapy handles each request, so the parser only needs to follow the link."]
  };
  const perRequest = [
    "# First page",
    "yield scrapy.Request(",
    '    self.shop + "/books/1",',
    '    meta={"proxy": self.gateway},',
    ")",
    "",
    "# Next pages"
  ];
  const excerpts = {
    first: [...perRequest, "yield response.follow(next_page)"],
    explicit: [...perRequest, "yield response.follow(",
      '    next_page, meta={"proxy": self.gateway}', ")"],
    middleware: [
      "# BookProxy, priority 740",
      "def process_request(self, request):",
      "    request.meta[\"proxy\"] = self.gateway",
      "",
      "# BookSpider.parse",
      "yield response.follow(next_page)"
    ]
  };

  function showCode() {
    const code = $("source");
    const text = excerpts[mode()].join("\n");
    code.replaceChildren();
    const pattern = /(#.*)|("[^"\n]*")|\b(def|yield)\b|(\b\w+)(?=\()/g;
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
      const cls = ["comment", "str", "kw", "fn"][match.slice(1).findIndex(Boolean)];
      code.append(text.slice(offset, match.index), elem("span", cls, match[0]));
      offset = match.index + match[0].length;
    }
    code.append(text.slice(offset));
    $("command").textContent = "python -m pip install " + recordings.requirements +
      "\npython books.py --routing " + mode() + " --format json";
    $("fallback").hidden = true;
    $("copy").lastChild.textContent = "Copy";
  }

  function showGateway() {
    const product = $("product").value === "rotating" ? "proxy" : "residential";
    const host = $("region").value + "." + product + ".lundproxy.com";
    $("connection").textContent = [
      "from urllib.parse import quote",
      "",
      'user = quote("your-full-proxy-username", safe="")',
      'password = quote("your-proxy-password", safe="")',
      'gateway = f"http://{user}:{password}@' + host + ':12345"'
    ].join("\n");
  }

  function pageCard(page) {
    const card = elem("li", "path " + page.route);
    const head = elem("div", "page-head");
    head.append(elem("span", "get", "GET"), elem("code", "", page.path),
                elem("span", "status", page.status));
    const shelf = elem("div", "shelf");
    // All titles and prices are also available as text in the results table.
    shelf.setAttribute("aria-hidden", "true");
    for (const book of page.books) {
      const cover = elem("div", "book");
      cover.dataset.sku = book.sku;
      cover.append(elem("span", "book-title", book.title), elem("i", "art"));
      shelf.append(cover);
    }
    const route = elem("span", "route");
    route.append(elem("i", "route-line"),
                 page.route === "proxy" ? "Via proxy" : "Direct");
    card.append(head, shelf, route);
    return card;
  }

  function showResults() {
    $("items").replaceChildren(...items().map(book => {
      const row = elem("tr", "");
      row.append(elem("td", "sku", book.sku), elem("td", "", book.title),
                 elem("td", "", "$" + book.price_usd));
      return row;
    }));
  }

  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  function showProgress(count) {
    const pages = trace().slice(0, count);
    const proxied = pages.filter(page => page.route === "proxy").length;
    const bookCount = pages.flatMap(page => page.books).length;
    $("summary").textContent = plural(count, "page") + "  /  " +
      plural(bookCount, "book") + "  /  " + proxied + " of " + count + " proxied";
    Array.from($("track").children).forEach((card, index) => {
      card.classList.toggle("pending", index >= count);
      card.classList.toggle("active", index === count - 1 && count < trace().length);
    });
    Array.from($("items").rows).forEach((row, i) => row.classList.toggle("pending", i >= bookCount));
  }

  let timer;
  function finish() {
    clearInterval(timer);
    timer = undefined;
    $("run").querySelector("span").textContent = "Replay crawl";
    showProgress(trace().length);
  }

  function render() {
    $("track").replaceChildren(...trace().map(pageCard));
    const [title, reason] = notes[mode()];
    $("reason").replaceChildren(elem("strong", "", title), " " + reason);
    $("fix").hidden = mode() !== "first";
    showCode();
    showResults();
    finish();
  }

  function select(value) {
    for (const button of $("mode").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.value === value));
    }
    render();
  }

  $("mode").onclick = event => {
    const option = event.target.closest("button");
    if (option) select(option.value);
  };
  $("fix").onclick = () => {
    select("explicit");
    $("mode").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  };
  $("run").onclick = () => {
    if (timer !== undefined) return finish();
    let count = 1;
    $("run").querySelector("span").textContent = "Finish";
    showProgress(count);
    timer = setInterval(() => {
      if (++count >= trace().length) finish();
      else showProgress(count);
    }, 850);
  };

  function download(name, text, mime = "text/plain") {
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(new Blob([text], {type:mime + ";charset=utf-8"}));
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 15000);
  }

  function script() {
    return recordings.source.replace('DEFAULT_ROUTING = "explicit"', 'DEFAULT_ROUTING = "' + mode() + '"');
  }

  function csv(books) {
    const fields = Object.keys(books[0]);
    const escape = value => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
    return [fields.join(","), ...books.map(b => fields.map(f => escape(b[f])).join(","))].join("\n") + "\n";
  }

  $("region").onchange = $("product").onchange = showGateway;
  $("download").onclick = () => download("books.py", script());
  $("json").onclick = () => download("books.json", JSON.stringify(items(), null, 2) + "\n", "application/json");
  $("csv").onclick = () => download("books.csv", csv(items()), "text/csv");
  $("export").onclick = () => download("trace.json", JSON.stringify(trace(), null, 2) + "\n", "application/json");

  let copyTimeout;
  $("copy").onclick = async () => {
    const source = script();
    try {
      await navigator.clipboard.writeText(source);
      if (source !== script()) return;
      $("copy").lastChild.textContent = "Copied";
      clearTimeout(copyTimeout);
      copyTimeout = setTimeout(() => { $("copy").lastChild.textContent = "Copy"; }, 1800);
    } catch {
      if (source !== script()) return;
      $("fallback").hidden = false;
      $("selected").value = source;
      $("selected").select();
    }
  };

  render();
  showGateway();
})();
