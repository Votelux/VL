const message = document.getElementById("message");

function showMessage(text, isError = false) {
  if (!message) return;
  message.textContent = text;
  message.className = "message show" + (isError ? " error" : "");
}

document.querySelectorAll(".show").forEach(button => {
  button.addEventListener("click", () => {
    const field = document.getElementById(button.dataset.for);
    if (!field) return;
    field.type = field.type === "password" ? "text" : "password";
    button.textContent = field.type === "password" ? "Show" : "Hide";
  });
});

const loginForm = document.getElementById("loginForm");
loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Please wait...";
  if (message) message.className = "message";
  try {
    const formData = Object.fromEntries(new FormData(loginForm).entries());
    const response = await fetch("/api/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Sign-in failed.");
    if (result.redirect) {
      window.location.assign(result.redirect);
      return;
    }
    showMessage(result.message || "Done.");
  } catch (error) {
    showMessage(error.message || "Could not connect. Is the server running?", true);
  } finally {
    button.disabled = false;
    button.textContent = "Continue";
  }
});
