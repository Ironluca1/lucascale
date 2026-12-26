// Presentation only. The existing business app owns all form and session state.
(() => {
  const de = document.documentElement.lang === "de";
  const root = document.getElementById("root");
  if (!root) return;

  function decorate() {
    const gate = root.querySelector(".gate");
    const bar = gate?.querySelector(".gate-bar");
    if (!bar || bar.querySelector(".theme-switch")) return;

    const toggle = document.createElement("button");
    const dark = document.documentElement.dataset.theme === "dark";
    toggle.className = "theme-switch";
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", (de ? "Dunkler Modus" : "Dark mode"));
    toggle.setAttribute("aria-checked", String(dark));
    toggle.title = dark ? (de ? "Hellen Modus aktivieren" : "Switch to light mode") : (de ? "Dunklen Modus aktivieren" : "Switch to dark mode");
    toggle.innerHTML = `
      <svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/></svg>
      <svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>`;
    bar.append(toggle);

    if (gate.querySelector(".ls-business")) return;
    const panel = document.createElement("aside");
    panel.className = "ls-business";
    panel.setAttribute("aria-label", (de ? "Geschäftskonto" : "Business account"));
    panel.innerHTML = `
      <div class="ls-bend" aria-hidden="true"></div>
      <div class="ls-caption">
        <p class="ls-title">LucaScale Business</p>
        <p class="ls-copy">Update your profile and reply to messages.</p>
      </div>`;
    if (de) panel.querySelector(".ls-copy").textContent = "Verwalte dein Profil und antworte auf Nachrichten.";
    const bend = panel.querySelector(".ls-bend");
    for (let i = 0; i < 11; i++) {
      const rail = document.createElement("i");
      rail.style.setProperty("--i", i);
      bend.append(rail);
    }
    gate.append(panel);

    const back = document.createElement("a");
    back.className = "ls-back";
    back.href = bar.querySelector(".gate-brand")?.href || "/";
    back.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg>' + (de ? 'Zur Website' : 'Back to website');
    const links = document.createElement("div");
    links.className = "ls-navigation";
    const legal = document.createElement("a");
    legal.className = "ls-imprint";
    legal.textContent = "Impressum";
    legal.href = document.body.classList.contains("ls-preview") ? (de ? "impressum-de.html" : "impressum.html") : "/impressum";
    links.append(back, legal);
    gate.append(links);
  }
  decorate();
  // The actual app mounts the gate after checking the current session.
  new MutationObserver(decorate).observe(root, {childList:true});
})();