/* RenterHere: show connection changes without reloading or resubmitting forms. */
(function () {
  "use strict";
  if (window.__rhNetworkStatusInstalled) return;
  window.__rhNetworkStatusInstalled = true;

  var toast = null;
  var hideTimer = null;

  function ensureToast() {
    if (toast && toast.isConnected) return toast;

    if (!document.getElementById("rhNetworkStatusStyles")) {
      var style = document.createElement("style");
      style.id = "rhNetworkStatusStyles";
      style.textContent =
        "#rhNetworkStatusToast{position:fixed;left:50%;bottom:20px;z-index:2147483647;display:flex;align-items:center;gap:10px;box-sizing:border-box;width:max-content;max-width:calc(100vw - 28px);padding:12px 16px;border:1px solid rgba(255,255,255,.16);border-radius:12px;background:#172b4d;color:#fff;box-shadow:0 8px 28px rgba(8,31,73,.24);font:600 14px/1.4 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;opacity:0;visibility:hidden;transform:translate(-50%,12px);transition:opacity .18s ease,transform .18s ease,visibility .18s}" +
        "#rhNetworkStatusToast.rh-network-visible{opacity:1;visibility:visible;transform:translate(-50%,0)}" +
        "#rhNetworkStatusToast:before{content:'';display:block;flex:0 0 9px;width:9px;height:9px;border-radius:50%;background:#ff9a45;box-shadow:0 0 0 3px rgba(255,154,69,.16)}" +
        "#rhNetworkStatusToast[data-state='online']:before{background:#55d69e;box-shadow:0 0 0 3px rgba(85,214,158,.16)}" +
        "@media(max-width:760px){#rhNetworkStatusToast{bottom:calc(88px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px);padding:11px 14px;font-size:13px}}" +
        "@media(prefers-reduced-motion:reduce){#rhNetworkStatusToast{transition:none}}";
      document.head.appendChild(style);
    }

    toast = document.getElementById("rhNetworkStatusToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "rhNetworkStatusToast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      toast.setAttribute("aria-atomic", "true");
      document.body.appendChild(toast);
    }
    return toast;
  }

  function showToast(state, message, duration) {
    var node = ensureToast();
    if (hideTimer) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
    node.dataset.state = state;
    node.textContent = message;
    node.classList.add("rh-network-visible");

    if (duration > 0) {
      hideTimer = window.setTimeout(function () {
        node.classList.remove("rh-network-visible");
        hideTimer = null;
      }, duration);
    }
  }

  function onOffline() {
    showToast("offline", "No internet connection. Check your network.", 0);
  }

  function onOnline() {
    showToast("online", "Internet connection restored. You’re back online.", 3500);
  }

  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);

  if (navigator.onLine === false) {
    onOffline();
  }
})();