(() => {
  const tr = (en, de) => document.documentElement.lang === "de" ? de : en;
  const $ = selector => document.querySelector(selector);
  $("#year").textContent = new Date().getFullYear();
  const menu = $(".menu");
  const nav = $("#navigation");
  const mobile = matchMedia("(max-width: 900px)");

  function toggle(open) {
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? tr("Close menu","Menü schließen") : tr("Open menu","Menü öffnen"));
    nav.classList.toggle("open", open);
  }
  menu.hidden = false;
  document.documentElement.classList.add("enhanced");
  menu.addEventListener("click", () => {
    const open = !nav.classList.contains("open");
    toggle(open);
    if (open) nav.querySelector("a").focus({preventScroll:true});
  });
  document.addEventListener("click", e => {
    if (!menu.contains(e.target)) toggle(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && nav.classList.contains("open")) {
      toggle(false);
      menu.focus();
    }
  });
  document.addEventListener("focusin", e => {
    if (!nav.contains(e.target) && !menu.contains(e.target)) toggle(false);
  });
  mobile.addEventListener("change", () => toggle(false));

  // Match a narrow reading line below the header. ResizeObserver also catches
  // font loading and changes to the height of expanded answers.
  const sections = [...nav.querySelectorAll('a[href^="#"]')].map(link => ({
    link, block: link.hash === "#services" ? $(".work") : $(link.hash)
  }));
  function markSection() {
    const line = $(".site-header").offsetHeight + Math.min(innerHeight * .2, 160);
    let active;
    for (const {link, block} of sections) {
      const bounds = block.getBoundingClientRect();
      if (bounds.top <= line && bounds.bottom > line) active = link;
    }
    for (const {link} of sections) {
      if (link === active && !link.hasAttribute("aria-current")) link.setAttribute("aria-current", "location");
      if (link !== active && link.hasAttribute("aria-current")) link.removeAttribute("aria-current");
    }
    if (mobile.matches) return;
    const target = nav.querySelector('a[href^="#"]:focus-visible') || nav.querySelector('a[href^="#"]:hover') || active;
    if (!target) {
      nav.classList.remove("marked");
      return;
    }
    const box = target.getBoundingClientRect();
    const x = (box.left - nav.getBoundingClientRect().left) + "px";
    if (nav.style.getPropertyValue("--marker-x") !== x) nav.style.setProperty("--marker-x", x);
    if (nav.style.getPropertyValue("--marker-width") !== String(box.width)) nav.style.setProperty("--marker-width", String(box.width));
    nav.classList.add("marked");
  }
  let pendingFrame;
  function scheduleMarker() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => { pendingFrame = 0; markSection(); });
  }
  for (const event of ["pointerover","pointerout","focusin","focusout"]) {
    nav.addEventListener(event, scheduleMarker);
  }
  window.addEventListener("scroll", scheduleMarker, {passive:true});
  window.addEventListener("resize", scheduleMarker);
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(scheduleMarker);
    for (const {block,link} of sections) {
      observer.observe(block);
      observer.observe(link);
    }
  }
  scheduleMarker();

  const form = $("#contact-form");
  const status = $("#form-status");
  const submit = $("button[type=submit]");
  const label = $("#submit-label");
  const copy = $(".copy");
  const service = form.elements.service;
  const timing = form.elements.timing;
  const prompts = {
    Ads: tr("What are you advertising? Include your budget if you know it.", "Was möchtest du bewerben? Falls du dein Budget schon kennst, schreib es dazu."),
    Verification: tr("Which profile do you want to verify?", "Welches Profil möchtest du verifizieren lassen?"),
    Management: tr("Which accounts should we manage and how often do you post?", "Welche Profile sollen wir betreuen und wie oft postest du bisher?"),
    Campaign: tr("Tell us about the launch, your audience and any fixed dates.", "Was planst du, wen willst du erreichen und gibt es einen festen Termin?")
  };
  const recipient = $(".contact-copy a").href;
  // The Worker serves /api/contact on every HTTP origin, including local and preview URLs.
  const live = location.protocol === "http:" || location.protocol === "https:";
  if ("IntersectionObserver" in window && matchMedia("(prefers-reduced-motion:no-preference)").matches) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("motion-in");
        observer.unobserve(entry.target);
      }
    }, {threshold:.08});
    document.querySelectorAll("#process ol,#process li,.partner,.contact-copy").forEach(el => observer.observe(el));
  }
  const project = $("#project"), person = $("#person"), sent = $("#sent");
  const note = form.elements.message, manual = $("#manual-copy");
  const defaultPrompt = note.placeholder;
  const boxes = [...form.querySelectorAll('[name="platform"]')];
  const options = {Ads:["Instagram","Facebook"], Verification:["Instagram","TikTok"],
    Management:["Instagram","TikTok","X","Discord"]};
  const localHelp = tr("Your email app will open with a draft. Review it there before sending, or copy your enquiry.",
    "Dein E-Mail-Programm öffnet einen Entwurf. Dort kannst du ihn prüfen und senden. Alternativ kannst du die Anfrage kopieren.");
  const show = (text, state = "") => {
    status.dataset.state = state;
    status.textContent = text;
  };
  function update() {
    const allowed = options[service.value];
    note.placeholder = prompts[service.value] || defaultPrompt;
    for (const box of boxes) {
      box.parentElement.hidden = !!allowed && !allowed.includes(box.value);
    }
    const selected = boxes.filter(box => !box.parentElement.hidden && box.checked).map(box => box.value);
    const description = [service.value && service.selectedOptions[0].text,selected.join(", "), timing.value && "Start: " + timing.selectedOptions[0].text].filter(Boolean).join(" · ");
    $("#selection").textContent = description || service.selectedOptions[0].text;
    const prefix = description ? description + "\n\n" : "";
    note.maxLength = 2000 - prefix.length;
    $("#message-count").textContent = note.value ? note.value.length + " / " + note.maxLength : "";
    const extra = note.value.length - note.maxLength;
    note.setCustomValidity(extra > 0 ? tr("Please remove " + extra + " characters.", "Bitte kürze die Nachricht um " + extra + " Zeichen.") : "");
    return prefix;
  }
  function step(second, focus = true) {
    form.classList.toggle("stepping", focus);
    project.hidden = second;
    person.hidden = !second;
    sent.hidden = manual.hidden = true;
    show(live ? "" : localHelp);
    update();
    if (focus) {
      const title = (second ? person : project).querySelector("h3");
      title.focus({preventScroll:true});
      const rect = form.getBoundingClientRect();
      if (rect.top < $(".site-header").offsetHeight || rect.bottom > innerHeight) form.scrollIntoView({block:"start"});
    }
  }
  function validateProject() {
    update();
    if (!note.value.trim()) note.setCustomValidity(tr("Tell us a little about your project.","Beschreibe kurz dein Projekt."));
    return note.reportValidity();
  }
  function advance() { if (validateProject()) step(true); }
  $("#next").hidden = false;
  $("#next").addEventListener("click", advance);
  $("#edit").addEventListener("click", () => step(false));
  document.querySelectorAll("[data-service]").forEach(link => {
    link.addEventListener("click", () => {
      if (submit.disabled) return;
      service.value = link.dataset.service;
      step(false, false);
    });
  });
  form.addEventListener("input", e => {
    manual.hidden = sent.hidden = true;
    e.target.setCustomValidity("");
    update();
    if (status.dataset.state) show(live ? "" : localHelp);
  });
  service.addEventListener("change",update);
  timing.addEventListener("change",update);
  form.noValidate = true;
  step(false, false);
  function enquiry() {
    const prefix = update();
    if (!note.value.trim() || !note.validity.valid) {
      step(false);
      validateProject();
      return;
    }
    for (const field of person.querySelectorAll("[required]")) {
      field.setCustomValidity(!field.value.trim() ? tr("Please fill in this field.","Bitte fülle dieses Feld aus.") : "");
      if (field.validity.typeMismatch) field.setCustomValidity(tr("Enter a valid email address.","Gib eine gültige E-Mail-Adresse ein."));
      if (!field.reportValidity()) return;
    }
    const data = new FormData(form);
    const get = name => String(data.get(name) || "").trim();
    return {
      name: get("name"), business: get("business"), email: get("email"),
      handle: get("handle"), message: prefix + get("message"), website: get("website")
    };
  }
  function draft(data) {
    return [data.name + " · " + data.business, data.email, data.handle, "", data.message].join("\n");
  }
  if (!live) {
    label.textContent = tr("Open email draft","E-Mail-Entwurf öffnen");
    copy.hidden = false;
    show(localHelp);
  }
  copy.addEventListener("click", async () => {
    const data = enquiry();
    if (!data) return;
    try {
      await navigator.clipboard.writeText(draft(data));
      show(tr("Enquiry copied. Paste it into an email to ","Anfrage kopiert. Füge sie in eine E-Mail ein an ") + recipient.slice(7) + ".", "success");
    } catch {
      manual.hidden = false;
      const text = manual.querySelector("textarea");
      text.value = draft(data);
      text.focus();
      text.select();
      show(tr("Copy the selected text and email it to ","Kopiere den markierten Text und schicke ihn an ") + recipient.slice(7) + ".");
    }
  });
  submit.disabled = false;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (submit.disabled) return;
    if (!project.hidden) return advance();
    const data = enquiry();
    if (!data) return;
    if (!live) {
      const subject = tr("LucaScale enquiry from ","LucaScale-Anfrage von ") + data.business;
      location.href = recipient + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(draft(data));
      show(tr("Send the draft in your email app. If it didn’t open, copy your enquiry and email ","Sende den Entwurf in deinem E-Mail-Programm. Falls es sich nicht öffnet, kopiere die Anfrage und schreibe an ") + recipient.slice(7) + ".");
      return;
    }
    submit.disabled = true;
    for (const field of form.querySelectorAll("input,textarea,select,#edit")) field.disabled = true;
    label.textContent = tr("Sending…","Wird gesendet…");
    show("");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data),
        signal: controller.signal
      });
      const type = response.headers.get("content-type") || "";
      const result = type.includes("application/json") ? await response.json() : null;
      if (!response.ok || response.redirected || type.includes("text/html") ||
          result?.error || result?.ok === false || result?.success === false) {
        show(tr("We couldn’t send your message. Check your details and retry or email us directly.","Versand fehlgeschlagen. Prüfe deine Angaben und versuche es erneut oder schreibe uns per E-Mail."), "error");
        return;
      }
      form.reset();
      step(false, false);
      sent.hidden = false;
      form.prepend(sent);
      sent.focus();
    } catch {
      show(tr("We couldn’t confirm delivery. Check your connection or contact us by email.","Der Versand konnte nicht bestätigt werden. Prüfe deine Verbindung oder schreibe uns per E-Mail."), "error");
    } finally {
      clearTimeout(timeout);
      for (const field of form.querySelectorAll("input,textarea,select,#edit")) field.disabled = false;
      submit.disabled = false;
      label.textContent = tr("Send message","Anfrage senden");
    }
  });
})();