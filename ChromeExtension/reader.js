const root = document.documentElement;
let article;
let settings = { size: 20, measure: 720, theme: "paper", font: "serif" };

document.addEventListener("DOMContentLoaded", load);
document.querySelector("#smaller").addEventListener("click", () => changeSize(-1));
document.querySelector("#larger").addEventListener("click", () => changeSize(1));
document.querySelector("#width").addEventListener("click", changeWidth);
document.querySelector("#font").addEventListener("click", changeFont);
document.querySelector("#theme").addEventListener("click", changeTheme);
document.querySelector("#open-app").addEventListener("click", openApp);

async function load() {
  const id = new URLSearchParams(location.search).get("id");
  const stored = id ? await chrome.storage.session.get(id) : {};
  article = stored[id];
  if (!article) return fail("This reader page has expired. Open it again from the original tab.");

  const saved = await chrome.storage.local.get("readerSettings");
  settings = { ...settings, ...saved.readerSettings };
  applySettings();
  document.title = `${article.title} — Freeloader Reader`;
  document.querySelector("#title").textContent = article.title;
  document.querySelector("#site").textContent = article.site;
  document.querySelector("#byline").textContent = article.byline;
  document.querySelector("#byline").hidden = !article.byline;
  document.querySelector("#article").innerHTML = article.html;
  document.querySelector("#source").href = article.url;
}

function fail(message) {
  document.querySelector(".page").hidden = true;
  const error = document.querySelector("#error");
  error.textContent = message;
  error.hidden = false;
}

function changeSize(delta) {
  settings.size = Math.max(15, Math.min(30, settings.size + delta));
  saveSettings();
}

function changeWidth() {
  const widths = [620, 720, 840];
  settings.measure = widths[(widths.indexOf(settings.measure) + 1) % widths.length];
  saveSettings();
}

function changeFont() {
  settings.font = settings.font === "serif" ? "sans" : "serif";
  saveSettings();
}

function changeTheme() {
  const themes = ["paper", "light", "dark"];
  settings.theme = themes[(themes.indexOf(settings.theme) + 1) % themes.length];
  saveSettings();
}

async function saveSettings() {
  applySettings();
  await chrome.storage.local.set({ readerSettings: settings });
}

function applySettings() {
  root.style.setProperty("--size", `${settings.size}px`);
  root.style.setProperty("--measure", `${settings.measure}px`);
  root.dataset.theme = settings.theme;
  root.dataset.font = settings.font;
  document.querySelector("#font").textContent = settings.font === "serif" ? "Serif" : "Sans";
}

async function openApp() {
  if (!article) return;
  await chrome.runtime.sendMessage({ type: "OPEN_APP", url: article.url });
}
