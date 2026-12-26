(() => {
  const roster = document.querySelector("#team-roster");
  const year = document.querySelector("#year");
  if (year) year.textContent = new Date().getFullYear();
  if (!roster) return;

  const fallback = [
    { name: "Luca Bottin", avatarUrl: null, working: false },
    { name: "Luca Träbing", avatarUrl: null, working: false }
  ];

  function renderTeam(members, state = "ready") {
    roster.dataset.state = state;
    const rows = members.length ? members : fallback;
    roster.innerHTML = rows.map(member => {
      const working = !!member.working;
      const status = working ? "Working" : "Away";
      const stateAttr = working ? "working" : "away";
      const avatar = member.avatarUrl
        ? `<img src="${String(member.avatarUrl).replace(/"/g, "")}" alt="" width="72" height="72" loading="lazy">`
        : "";
      const name = String(member.name || "Team")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<li class="team-member">${avatar}<div class="team-copy"><h2>${name}</h2><p class="team-status" data-state="${stateAttr}">${status}</p></div></li>`;
    }).join("");
  }

  async function refreshTeam() {
    try {
      const response = await fetch("/api/team", { headers: { accept: "application/json" } });
      const type = response.headers.get("content-type") || "";
      const body = type.includes("application/json") ? await response.json() : null;
      if (!response.ok || !Array.isArray(body?.members)) throw new Error("bad team");
      renderTeam(body.members);
    } catch {
      if (roster.dataset.state === "loading") renderTeam(fallback, "error");
    }
  }

  refreshTeam();
  setInterval(refreshTeam, 30000);
})();
