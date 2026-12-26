(() => {
  const form = document.getElementById("careers-form");
  const input = document.getElementById("job-id");
  const submit = document.getElementById("careers-submit");
  const errorEl = document.getElementById("careers-error");
  const result = document.getElementById("careers-result");
  const statusEl = document.getElementById("careers-status");
  const copyEl = document.getElementById("careers-status-copy");
  const again = document.getElementById("careers-again");
  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  const labels = {
    received: "Received",
    in_review: "In review",
    closed: "Closed",
  };
  const copies = {
    received: "We have your application. We will review it and update this status.",
    in_review: "Your application is being reviewed.",
    closed: "This application is closed.",
  };

  function showError(message) {
    if (!errorEl) return;
    errorEl.hidden = false;
    errorEl.textContent = message;
  }

  function clearError() {
    if (!errorEl) return;
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function showForm() {
    if (form) form.hidden = false;
    if (result) result.hidden = true;
    if (input) {
      input.value = "";
      input.focus();
    }
  }

  function showStatus(status) {
    const label = labels[status];
    if (!label || !result || !statusEl || !copyEl || !form) {
      showError("That job ID was not found.");
      return;
    }
    form.hidden = true;
    result.hidden = false;
    statusEl.textContent = label;
    copyEl.textContent = copies[status] || "";
    result.focus?.();
  }

  if (form && input) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      clearError();
      const id = input.value.trim();
      if (!id) {
        showError("Enter the job ID from your confirmation email.");
        return;
      }
      if (submit) submit.disabled = true;
      void fetch("/api/careers/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      })
        .then(async (response) => {
          const body = await response.json().catch(() => ({}));
          if (!response.ok) {
            showError(body.error || "That job ID was not found.");
            return;
          }
          showStatus(body.status);
        })
        .catch(() => {
          showError("The status could not be loaded. Try again.");
        })
        .finally(() => {
          if (submit) submit.disabled = false;
        });
    });
  }

  if (again) {
    again.addEventListener("click", () => {
      clearError();
      showForm();
    });
  }
})();
