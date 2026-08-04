const MENU_OPEN_APP = "open-in-freeloader";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_OPEN_APP,
      title: "Open in Freeloader",
      contexts: ["page", "link", "selection"],
      documentUrlPatterns: ["http://*/*", "https://*/*"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_OPEN_APP) {
    openInFreeloader(info.linkUrl || info.pageUrl || tab?.url, tab?.id);
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "open-reader") return;
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (tab?.id) openReader(tab.id);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "OPEN_APP") {
    openInFreeloader(message.url, message.tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "OPEN_READER") {
    openReader(message.tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

function webURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

async function openInFreeloader(value, tabId) {
  const source = webURL(value);
  if (!source) throw new Error("This page is not an http or https page.");

  const route = `freeloader://open?url=${encodeURIComponent(source.href)}`;
  // Opening a short-lived tab preserves the page the reader came from. Chrome
  // owns the one-time confirmation before it launches the external app.
  await chrome.tabs.create({ url: route, openerTabId: tabId });
}

async function openReader(tabId) {
  const [{ result: article }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: extractReadablePage
  });

  if (!article || article.textLength < 180) {
    throw new Error("Freeloader could not find enough article text on this page.");
  }

  const key = crypto.randomUUID();
  await chrome.storage.session.set({ [key]: article });
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`reader.html?id=${encodeURIComponent(key)}`),
    openerTabId: tabId
  });
}

// This function is serialized into the active page. Keep it self-contained.
function extractReadablePage() {
  const absolute = (value, base = document.baseURI) => {
    try { return new URL(value, base).href; } catch { return ""; }
  };

  const candidates = [
    ...document.querySelectorAll("article, main, [role='main'], .post-content, .article-content, .entry-content")
  ];
  if (!candidates.length) candidates.push(document.body);

  const score = (element) => {
    const text = element.innerText || "";
    const paragraphs = element.querySelectorAll("p").length;
    const links = element.querySelectorAll("a").length;
    return text.length + paragraphs * 120 - links * 20;
  };
  const source = candidates.sort((a, b) => score(b) - score(a))[0];
  const root = source.cloneNode(true);

  root.querySelectorAll([
    "script", "style", "noscript", "template", "nav", "header", "footer",
    "aside", "form", "button", "input", "select", "textarea", "iframe",
    "canvas", "svg", "video", "audio", ".advertisement", ".advert",
    ".promo", ".newsletter", ".social-share", ".comments"
  ].join(",")).forEach((node) => node.remove());

  root.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || ["style", "srcset", "integrity", "nonce"].includes(name)) {
        element.removeAttribute(attribute.name);
      }
    }
    if (element.hasAttribute("href")) {
      const href = absolute(element.getAttribute("href"));
      if (href.startsWith("http://") || href.startsWith("https://")) element.setAttribute("href", href);
      else element.removeAttribute("href");
    }
    if (element.hasAttribute("src")) {
      const src = absolute(element.getAttribute("src"));
      if (src.startsWith("http://") || src.startsWith("https://")) element.setAttribute("src", src);
      else element.removeAttribute("src");
    }
  });

  const heading = document.querySelector("article h1, main h1, h1")?.textContent?.trim();
  const title = heading || document.title || new URL(location.href).hostname;
  const canonical = document.querySelector("link[rel='canonical']")?.href;
  const byline = document.querySelector("[rel='author'], .byline, .author, [class*='byline']")?.textContent?.trim() || "";
  const text = root.textContent?.replace(/\s+/g, " ").trim() || "";

  return {
    title,
    byline: byline.slice(0, 180),
    site: location.hostname.replace(/^www\./, ""),
    url: absolute(canonical || location.href),
    html: root.innerHTML,
    textLength: text.length
  };
}
