// Each document opens in light mode, independently of saved or system preferences.
(() => {
  const root = document.documentElement;
  function setTheme(dark) {
    root.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#141413" : "#f8f7f3";
    for (const button of document.querySelectorAll(".theme-switch")) {
      button.setAttribute("aria-checked", String(dark));
      button.title = document.documentElement.lang === "de"
        ? (dark ? "Hellen Modus aktivieren" : "Dunklen Modus aktivieren")
        : (dark ? "Switch to light mode" : "Switch to dark mode");
      button.hidden = false;
    }
  }
  setTheme(false);
  document.addEventListener("DOMContentLoaded", () => setTheme(root.dataset.theme === "dark"));
  let reveal, requested = false;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  reduced.addEventListener("change", () => reveal?.skipTransition());
  document.addEventListener("click", event => {
    const button = event.target.closest(".theme-switch");
    if (!button) return;
    requested = !requested;
    if (!document.startViewTransition || reduced.matches || reveal) {
      reveal?.skipTransition();
      setTheme(requested);
      return;
    }
    const box = button.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth-x), Math.max(y, innerHeight-y));
    root.style.setProperty("--switch-origin", x + "px " + y + "px");
    root.style.setProperty("--switch-radius", Math.ceil(radius) + "px");
    root.classList.add("theme-change");
    reveal = document.startViewTransition(() => setTheme(requested));
    // Skipping a transition before the snapshot is ready rejects ready,
    // even though the theme update still runs.
    reveal.ready.catch(error => {
      if (error.name !== "AbortError" && error.name !== "InvalidStateError") console.warn(error);
    });
    reveal.finished.finally(() => {
      root.classList.remove("theme-change");
      root.style.removeProperty("--switch-origin");
      root.style.removeProperty("--switch-radius");
      reveal = null;
    });
  });
})();
