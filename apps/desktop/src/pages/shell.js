// Shared bootstrap for the bundled pages: platform class, title bar buttons, no native context menu.
(function () {
  var desktop = window.bibuDesktop;
  if (desktop && desktop.platform === "darwin") document.body.classList.add("mac");
  var bind = function (id, fn) {
    var el = document.getElementById(id);
    if (el && desktop) el.addEventListener("click", fn);
  };
  bind("tb-min", function () { desktop.window.minimize(); });
  bind("tb-max", function () { desktop.window.toggleMaximize(); });
  bind("tb-close", function () { desktop.window.close(); });
  document.addEventListener("contextmenu", function (e) {
    var t = e.target;
    if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) e.preventDefault();
  });
  document.addEventListener("dragstart", function (e) { e.preventDefault(); });
})();
