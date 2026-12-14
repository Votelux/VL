const grid = document.getElementById("contestants");
const voteState = document.getElementById("voteState");
const resultsBox = document.getElementById("results");
const modal = document.getElementById("modal");
const toast = document.getElementById("toast");
let chosenId = null;
let myVote = null;

function notify(text) {
 toast.textContent = text;
 toast.classList.add("show");
 setTimeout(() => toast.classList.remove("show"), 3200);
}
async function api(url, options = {}) {
 const response = await fetch(url, {
  credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  ...options
 });
 const data = await response.json();
 if (!response.ok) {
  if (response.status === 401) window.location.href = "/";
  throw new Error(data.message || "Something went wrong.");
 }
 return data;
}
async function load() {
 try {
  const me = await api("/api/me");
  document.getElementById("welcome").textContent = `Hello, ${me.username}`;
  const data = await api("/api/contestants");
  myVote = data.myVote;
  renderContestants(data.contestants);
  await loadResults();
  voteState.textContent = myVote ? "Your vote has been recorded" : "You have 1 vote available";
 } catch (error) {
  notify(error.message);
 }
}
function renderContestants(contestants) {
 grid.innerHTML = "";
 contestants.forEach(person => {
  const card = document.createElement("article");
  card.className = "contestant" + (myVote === person.id ? " selected" : "");
  const top = document.createElement("div");
  top.className = "card-top";
  const initials = document.createElement("div");
  initials.className = "initials";
  initials.textContent = person.initials;
  const id = document.createElement("span");
  id.className = "contestant-id";
  id.textContent = person.id;
  top.append(initials, id);
  const name = document.createElement("h3");
  name.textContent = person.name;
  const category = document.createElement("div");
  category.className = "category";
  category.textContent = person.category;
  const button = document.createElement("button");
  button.className = "vote-button";
  button.textContent = myVote === person.id ? "Your choice ✓" : (myVote ? "Voting closed" : "Vote for nominee");
  button.disabled = Boolean(myVote);
  button.addEventListener("click", () => {
   chosenId = person.id;
   document.getElementById("confirmName").textContent = person.name;
   modal.hidden = false;
  });
  card.append(top, name, category, button);
  grid.append(card);
 });
}
async function loadResults() {
 const data = await api("/api/results");
 document.getElementById("totalVotes").textContent = data.total;
 resultsBox.innerHTML = "";
 data.results.forEach(person => {
  const row = document.createElement("div");
  row.className = "result-row";
  const name = document.createElement("span");
  name.className = "result-name";
  name.textContent = person.name;
  const bar = document.createElement("div");
  bar.className = "bar";
  const fill = document.createElement("span");
  fill.style.width = (data.total ? (person.votes / data.total * 100) : 0) + "%";
  bar.append(fill);
  const count = document.createElement("span");
  count.className = "result-count";
  count.textContent = person.votes;
  row.append(name, bar, count);
  resultsBox.append(row);
 });
}
document.getElementById("confirmVote").addEventListener("click", async () => {
 if (!chosenId) return;
 const button = document.getElementById("confirmVote");
 button.disabled = true;
 button.textContent = "Submitting…";
 try {
  const result = await api("/api/vote", { method: "POST", body: JSON.stringify({ contestantId: chosenId }) });
  myVote = chosenId;
  modal.hidden = true;
  notify(result.message);
  await load();
 } catch (error) {
  notify(error.message);
 } finally {
  button.disabled = false;
  button.textContent = "Confirm vote";
  chosenId = null;
 }
});
document.getElementById("closeModal").addEventListener("click", () => { modal.hidden = true; chosenId = null; });
modal.addEventListener("click", event => { if (event.target === modal) modal.hidden = true; });
document.getElementById("logout").addEventListener("click", async () => {
 try {
  await api("/api/logout", { method: "POST", body: "{}" });
  window.location.href = "/";
 } catch (error) { notify(error.message); }
});
load();
