(function () {
  var local = window.bibuLocal;
  var params = new URLSearchParams(location.search);
  var server = params.get("server") || "";
  var delay = Math.max(1, parseInt(params.get("delay") || "5", 10) || 5);
  var status = document.getElementById("status");
  var retryBtn = document.getElementById("retry");
  document.getElementById("server").textContent = server.replace(/^https?:\/\//, "");

  var remaining = delay;
  var timer = null;

  function render() {
    status.innerHTML = "";
    var dot = document.createElement("span");
    dot.className = "dot";
    status.appendChild(dot);
    status.appendChild(document.createTextNode("Neuer Versuch in " + remaining + " s"));
  }

  function retry() {
    if (timer) clearInterval(timer);
    timer = null;
    retryBtn.disabled = true;
    status.innerHTML = "";
    var dot = document.createElement("span");
    dot.className = "dot live";
    status.appendChild(dot);
    status.appendChild(document.createTextNode("Verbinde …"));
    if (local) local.retry();
  }

  timer = setInterval(function () {
    remaining -= 1;
    if (remaining <= 0) retry();
    else render();
  }, 1000);
  render();

  retryBtn.addEventListener("click", retry);
  document.getElementById("change").addEventListener("click", function () {
    if (timer) clearInterval(timer);
    if (local) local.changeServer();
  });
  window.addEventListener("online", retry);
})();
