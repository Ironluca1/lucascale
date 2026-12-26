(() => {
  const statusEl = document.getElementById("mail-status");
  const sheet = document.getElementById("mail-sheet");
  const subjectEl = document.getElementById("mail-subject");
  const fromEl = document.getElementById("mail-from");
  const toEl = document.getElementById("mail-to");
  const dateEl = document.getElementById("mail-date");
  const jobIdEl = document.getElementById("mail-job-id");
  const statusSelect = document.getElementById("mail-job-status");
  const statusSave = document.getElementById("mail-status-save");
  const statusNote = document.getElementById("mail-status-note");
  const htmlFrame = document.getElementById("mail-html");
  const textEl = document.getElementById("mail-text");
  const attachmentsWrap = document.getElementById("mail-attachments");
  const attachmentList = document.getElementById("mail-attachment-list");

  const jobsMatch = location.pathname.match(
    /^\/emails\/jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i,
  );
  const mailId = (jobsMatch?.[1] || "").toLowerCase();
  const viewerPath = `/emails/jobs/${mailId}`;
  const apiBase = `/api/emails/jobs/${mailId}`;

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function loginRedirect() {
    location.replace(`/business/?next=${encodeURIComponent(viewerPath)}`);
  }

  function projectRef(supabaseUrl) {
    try {
      return new URL(supabaseUrl).hostname.split(".")[0] || "";
    } catch {
      return "";
    }
  }

  function readAccessToken(supabaseUrl) {
    const ref = projectRef(supabaseUrl);
    if (!ref) return "";
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return "";
    try {
      const parsed = JSON.parse(raw);
      return (
        parsed.access_token ||
        parsed.currentSession?.access_token ||
        parsed.session?.access_token ||
        ""
      );
    } catch {
      return "";
    }
  }

  function formatBytes(size) {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value || "";
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }

  async function api(path, token) {
    return fetch(path, {
      headers: { authorization: `Bearer ${token}` },
    });
  }

  function rewriteCids(html, cidMap) {
    return html.replace(/\bcid:([^"'>\s]+)/gi, (full, cid) => {
      const key = decodeURIComponent(cid).replace(/^<|>$/g, "");
      return cidMap.get(key) || cidMap.get(cid) || full;
    });
  }

  async function downloadAttachment(token, attachment) {
    const response = await api(
      `${apiBase}/attachments/${attachment.index}`,
      token,
    );
    if (!response.ok) throw new Error("download failed");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  async function render() {
    if (!mailId) {
      setStatus("This jobs mail link is not valid");
      return;
    }

    const configRes = await fetch("/api/public-config");
    const config = await configRes.json();
    const token = readAccessToken(config.supabaseUrl || "");
    if (!token) {
      loginRedirect();
      return;
    }

    const mailRes = await api(apiBase, token);
    if (mailRes.status === 401) {
      loginRedirect();
      return;
    }
    if (mailRes.status === 403) {
      setStatus("Only the owner can open this message");
      return;
    }
    if (mailRes.status === 404) {
      setStatus("This jobs mail is no longer available");
      return;
    }
    if (!mailRes.ok) {
      setStatus("The message could not be loaded");
      return;
    }

    const mail = await mailRes.json();
    document.title = `${mail.subject || "Jobs mail"} | LucaScale`;
    if (subjectEl) subjectEl.textContent = mail.subject || "(no subject)";
    if (fromEl) fromEl.textContent = mail.fromHeader || mail.fromEnvelope || "";
    if (toEl) toEl.textContent = mail.to || "jobs@lucascale.xyz";
    if (dateEl) dateEl.textContent = formatDate(mail.date);
    if (jobIdEl) jobIdEl.textContent = mail.id || mailId;
    const currentStatus = mail.status === "in_review" || mail.status === "closed" ? mail.status : "received";
    if (statusSelect) statusSelect.value = currentStatus;
    if (statusSave && statusSelect) {
      statusSave.onclick = () => {
        statusSave.disabled = true;
        if (statusNote) statusNote.textContent = "Saving";
        void fetch(`/api/emails/jobs/${mailId}`, {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ status: statusSelect.value }),
        })
          .then(async (response) => {
            if (!response.ok) throw new Error("save failed");
            if (statusNote) statusNote.textContent = "Status saved";
          })
          .catch(() => {
            if (statusNote) statusNote.textContent = "The status could not be saved";
          })
          .finally(() => {
            statusSave.disabled = false;
          });
      };
    }

    const cidMap = new Map();
    const attachments = Array.isArray(mail.attachments) ? mail.attachments : [];
    if (attachmentList && attachmentsWrap && attachments.length) {
      attachmentsWrap.hidden = false;
      for (const attachment of attachments) {
        const item = document.createElement("li");
        const row = document.createElement("div");
        row.className = "mail-file";
        const name = document.createElement("strong");
        name.textContent = attachment.filename;
        const size = document.createElement("span");
        size.textContent = formatBytes(attachment.size || 0);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Download";
        button.addEventListener("click", () => {
          void downloadAttachment(token, attachment).catch(() => {
            setStatus("The attachment could not be downloaded");
          });
        });
        row.append(name, size, button);
        item.append(row);

        const fileRes = await api(
          `${apiBase}/attachments/${attachment.index}`,
          token,
        );
        if (fileRes.ok) {
          const blob = await fileRes.blob();
          const url = URL.createObjectURL(blob);
          if (attachment.contentId) cidMap.set(attachment.contentId, url);
          const preview = document.createElement("div");
          preview.className = "mail-preview";
          if ((attachment.mimeType || "").startsWith("image/")) {
            const img = document.createElement("img");
            img.src = url;
            img.alt = attachment.filename;
            preview.append(img);
            item.append(preview);
          } else if (attachment.mimeType === "application/pdf") {
            const frame = document.createElement("iframe");
            frame.src = url;
            frame.title = attachment.filename;
            preview.append(frame);
            item.append(preview);
          }
        }
        attachmentList.append(item);
      }
    }

    if (mail.html && htmlFrame) {
      htmlFrame.hidden = false;
      htmlFrame.srcdoc = rewriteCids(mail.html, cidMap);
    } else if (textEl) {
      textEl.hidden = false;
      textEl.textContent = mail.text || "(empty body)";
    }

    if (statusEl) statusEl.hidden = true;
    if (sheet) sheet.hidden = false;
  }

  void render().catch(() => {
    setStatus("The message could not be loaded");
  });
})();
