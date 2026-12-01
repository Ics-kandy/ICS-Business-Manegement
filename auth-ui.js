// Shared authenticated-page actions.
document.querySelectorAll(".logout").forEach(button => {
  button.addEventListener("click", async () => {
    button.disabled = true;
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); }
    finally { window.location.replace("/login.html"); }
  });
});
