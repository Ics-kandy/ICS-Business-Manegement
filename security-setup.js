const $ = id => document.getElementById(id);
const questions = [
  "What was the name of your first school?",
  "What was your first job?",
  "What is your favourite childhood place?",
  "What is the name of a memorable childhood friend?",
  "What is a memorable family nickname?",
  "What was the make of your first vehicle?"
];
[1,2,3].forEach(i => questions.forEach(q => $("q"+i).add(new Option(q,q))));
$("setupForm").addEventListener("submit", async event => {
  event.preventDefault();
  const initialPassword = $("initialPassword").value;
  const newPassword = $("newPassword").value;
  if (newPassword.length < 10) return $("setupStatus").textContent = "Use at least 10 characters for the new password.";
  if (newPassword !== $("confirmPassword").value) return $("setupStatus").textContent = "The new passwords do not match.";
  const selected = [1,2,3].map(i => ({question:$("q"+i).value, answer:$("a"+i).value}));
  if (selected.some(q => !q.question || !q.answer.trim())) return $("setupStatus").textContent = "Choose three questions and enter all answers.";
  if (new Set(selected.map(q=>q.question)).size !== 3) return $("setupStatus").textContent = "Choose three different questions.";
  const button=$("saveSetup"); button.disabled=true; button.textContent="SAVING...";
  $("setupStatus").textContent="Saving owner security settings...";
  try {
    const response=await fetch("/api/auth/setup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:"Bishara",initialPassword,newPassword,questions:selected})});
    const result=await response.json();
    if(!response.ok) throw new Error(result.error || "Setup failed.");
    $("setupStatus").textContent="Security setup completed. You can now use Forgot Password recovery.";
    $("setupForm").reset();
  } catch(error) { $("setupStatus").textContent=error.message; }
  finally {button.disabled=false;button.textContent="SAVE SECURITY SETTINGS";}
});
