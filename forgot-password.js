const $ = id => document.getElementById(id);
let loadedQuestions = false;

function showStatus(message, isError = false) {
  const el = $("recoveryStatus");
  el.textContent = message;
  el.style.color = isError ? "#ffb4a9" : "#f2d58c";
}
async function loadQuestions() {
  const username = $("username").value.trim();
  if (!username) return showStatus("Enter your username first.", true);
  $("loadQuestions").disabled = true;
  showStatus("Loading saved security questions...");
  try {
    const response = await fetch("/api/auth/questions", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({username})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load questions.");
    result.questions.forEach((item, index) => {
      const select = $("q" + (index + 1));
      select.innerHTML = "";
      const option = document.createElement("option");
      option.value = item.question_text;
      option.textContent = item.question_text;
      select.append(option);
      select.disabled = false;
    });
    loadedQuestions = true;
    showStatus("Security questions loaded. Enter all three answers below.");
  } catch (error) {
    loadedQuestions = false;
    showStatus(error.message, true);
  } finally {
    $("loadQuestions").disabled = false;
  }
}
$("loadQuestions").addEventListener("click", loadQuestions);
$("username").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); loadQuestions(); } });

$("recoveryForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!loadedQuestions) return showStatus("Load your security questions first.", true);
  const newPassword = $("newPassword").value;
  if (newPassword.length < 10) return showStatus("New password must contain at least 10 characters.", true);
  if (newPassword !== $("confirmPassword").value) return showStatus("The new passwords do not match.", true);
  const answers = [1,2,3].map(i => $("a" + i).value);
  if (answers.some(a => !a.trim())) return showStatus("Enter all three security answers.", true);

  const button = $("resetPassword");
  button.disabled = true;
  button.textContent = "VERIFYING...";
  showStatus("Verifying answers and updating password...");
  try {
    const response = await fetch("/api/auth/reset", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({username:$("username").value.trim(), answers, newPassword})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Password reset failed.");
    showStatus("Password changed successfully. Returning to Login...");
    $("recoveryForm").reset();
    loadedQuestions = false;
    setTimeout(() => { window.location.href = "login.html"; }, 1800);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "VERIFY & RESET PASSWORD";
  }
});
