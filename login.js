(() => {
  const passwordInput = document.getElementById("password");
  const toggleButton = document.getElementById("togglePassword");
  const icon = document.getElementById("passwordEyeIcon");
  const loginButton = document.querySelector(".login-button");
  const usernameInput = document.getElementById("username");
  const card = document.querySelector(".login-card");

  if (passwordInput && toggleButton) {
    toggleButton.addEventListener("click", () => {
      const showPassword = passwordInput.type === "password";
      passwordInput.type = showPassword ? "text" : "password";
      toggleButton.setAttribute("aria-pressed", String(showPassword));
      toggleButton.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
      toggleButton.setAttribute("title", showPassword ? "Hide password" : "Show password");
      if (icon) icon.textContent = showPassword ? "◎" : "◉";
    });
  }

  if (!loginButton || !usernameInput || !passwordInput || !card) return;
  const message = document.createElement("p");
  message.id = "loginMessage";
  message.setAttribute("role", "alert");
  message.style.cssText = "display:none;margin:16px 0 0;padding:10px 12px;border-radius:9px;font-size:13px;line-height:1.45;background:rgba(130,25,25,.25);border:1px solid rgba(255,150,150,.45);color:#ffe1e1";
  loginButton.insertAdjacentElement("afterend", message);

  async function login() {
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    message.style.display = "none";
    if (!username || !password) {
      message.textContent = "Please enter your username and password.";
      message.style.display = "block";
      return;
    }
    loginButton.disabled = true;
    loginButton.textContent = "SIGNING IN...";
    loginButton.style.cursor = "wait";
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ username, password })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Login failed. Please try again.");
      window.location.replace(result.redirect || "dashboard.html");
    } catch (error) {
      message.textContent = error.message || "Unable to connect. Please try again.";
      message.style.display = "block";
      loginButton.disabled = false;
      loginButton.textContent = "LOGIN";
      loginButton.style.cursor = "pointer";
    }
  }
  loginButton.type = "button";
  loginButton.style.cursor = "pointer";
  loginButton.addEventListener("click", login);
  [usernameInput, passwordInput].forEach(input => input.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); login(); }
  }));
})();
