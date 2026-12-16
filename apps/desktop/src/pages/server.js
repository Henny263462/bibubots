(function () {
  var local = window.bibuLocal;
  var form = document.getElementById("form");
  var input = document.getElementById("url");
  var status = document.getElementById("status");
  var connect = document.getElementById("connect");
  var cancel = document.getElementById("cancel");
  var params = new URLSearchParams(location.search);
  var current = params.get("current");

  if (current) {
    input.value = current;
    cancel.hidden = false;
    document.querySelector("h1").textContent = "Server ändern";
  }
  input.select();

  function setStatus(text, kind) {
    status.textContent = text || "";
    status.className = "status" + (kind ? " " + kind : "");
  }

  input.addEventListener("input", function () { setStatus(""); });
  cancel.addEventListener("click", function () { if (local) local.cancelPicker(); });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!local) return;
    var value = input.value.trim();
    if (!value) { setStatus("Bitte eine Adresse eingeben.", "error"); input.focus(); return; }
    connect.disabled = true;
    input.disabled = true;
    connect.textContent = "Prüfe Verbindung …";
    setStatus("");
    local.saveServer(value).then(function (res) {
      if (res && res.ok) {
        setStatus("Verbunden" + (res.version ? " · Version " + res.version : "") + ". Lade …", "ok");
        return;
      }
      setStatus((res && res.error) || "Server nicht erreichbar.", "error");
      connect.disabled = false;
      input.disabled = false;
      connect.textContent = "Verbinden";
      input.focus();
    });
  });
})();
