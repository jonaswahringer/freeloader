let activeTab;

document.addEventListener("DOMContentLoaded", async () => {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = validWebURL(activeTab?.url);
  document.querySelector("#title").textContent = activeTab?.title || "Read this page";
  document.querySelector("#site").textContent = url?.hostname.replace(/^www\./, "") || "This page cannot be opened";
  document.querySelector("#reader").disabled = !url;
  document.querySelector("#app").disabled = !url;
});

document.querySelector("#reader").addEventListener("click", () => run("OPEN_READER"));
document.querySelector("#app").addEventListener("click", () => run("OPEN_APP"));

function validWebURL(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch { return null; }
}

async function run(type) {
  const buttons = [...document.querySelectorAll("button")];
  buttons.forEach((button) => { button.disabled = true; });
  document.querySelector("#status").textContent = type === "OPEN_READER" ? "Preparing the page…" : "Opening Freeloader…";

  let response;
  try {
    response = await chrome.runtime.sendMessage({
      type,
      tabId: activeTab.id,
      url: activeTab.url
    });
  } catch (error) {
    response = { ok: false, error: error.message };
  }
  if (response?.ok) {
    window.close();
    return;
  }

  document.querySelector("#status").textContent = response?.error || "That did not work. Try again.";
  buttons.forEach((button) => { button.disabled = false; });
}
