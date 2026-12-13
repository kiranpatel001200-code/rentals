(function(){
  if (window.renterHerePaymentToast) return;

  window.renterHerePaymentToast = function(title, detail){
    var existing = document.getElementById("renterHerePaymentToast");
    if(existing && typeof existing.__rhClose === "function") existing.__rhClose();

    return new Promise(function(resolve){
      var overlay = document.createElement("div");
      overlay.id = "renterHerePaymentToast";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-labelledby", "rhPaymentSuccessTitle");
      overlay.setAttribute("aria-describedby", "rhPaymentSuccessDetail");
      overlay.style.cssText = "position:fixed;inset:0;z-index:100005;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,20,27,.68);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;animation:rhPaymentOverlayIn .18s ease-out";

      if(!document.getElementById("rhPaymentSuccessStyle")){
        var style = document.createElement("style");
        style.id = "rhPaymentSuccessStyle";
        style.textContent = "@keyframes rhPaymentOverlayIn{from{opacity:0}to{opacity:1}}@keyframes rhPaymentDialogIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}@media(max-width:420px){#rhPaymentSuccessDialog{padding:25px 19px 22px!important;border-radius:18px!important}}";
        document.head.appendChild(style);
      }

      var dialog = document.createElement("div");
      dialog.id = "rhPaymentSuccessDialog";
      dialog.setAttribute("role", "document");
      dialog.style.cssText = "position:relative;box-sizing:border-box;width:min(100%,430px);padding:34px 30px 28px;border:1px solid #d8eee3;border-radius:22px;background:#fff;box-shadow:0 26px 90px rgba(0,0,0,.28);color:#15352e;text-align:center;animation:rhPaymentDialogIn .22s ease-out";

      var close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "Close payment confirmation");
      close.title = "Close";
      close.textContent = "×";
      close.style.cssText = "position:absolute;top:12px;right:12px;width:38px;height:38px;padding:0;border:1px solid #dce9e4;border-radius:50%;background:#f7fbf9;color:#27443d;font-size:27px;line-height:1;cursor:pointer";

      var icon = document.createElement("div");
      icon.textContent = "✓";
      icon.setAttribute("aria-hidden", "true");
      icon.style.cssText = "display:grid;place-items:center;width:66px;height:66px;margin:3px auto 17px;border-radius:50%;background:#e8f7ee;color:#087443;font-size:36px;font-weight:800;box-shadow:inset 0 0 0 1px #c9ead6";

      var heading = document.createElement("h2");
      heading.id = "rhPaymentSuccessTitle";
      heading.textContent = title === "Payment successful" ? "Thank you! Payment successful" : (title || "Thank you! Payment successful");
      heading.style.cssText = "margin:0 34px 9px;color:#103c30;font-size:clamp(20px,4vw,24px);font-weight:800;line-height:1.25";

      var message = document.createElement("p");
      message.id = "rhPaymentSuccessDetail";
      message.textContent = detail || "Your payment has been confirmed and your Premium access is active.";
      message.style.cssText = "margin:0;color:#526963;font-size:15px;line-height:1.6";

      var note = document.createElement("p");
      note.textContent = "You can safely close this message.";
      note.style.cssText = "margin:18px 0 0;color:#71827d;font-size:12px;line-height:1.4";

      dialog.appendChild(close);
      dialog.appendChild(icon);
      dialog.appendChild(heading);
      dialog.appendChild(message);
      dialog.appendChild(note);
      overlay.appendChild(dialog);

      var finished = false;
      function finish(){
        if(finished) return;
        finished = true;
        document.removeEventListener("keydown", onKeyDown);
        overlay.remove();
        resolve(true);
      }
      function onKeyDown(event){
        if(event.key === "Escape"){
          event.preventDefault();
          event.stopPropagation();
          finish();
        }
      }

      close.addEventListener("click", finish);
      overlay.addEventListener("click", function(event){
        if(event.target === overlay) finish();
      });
      overlay.__rhClose = finish;
      document.addEventListener("keydown", onKeyDown);
      document.body.appendChild(overlay);
      close.focus();
    });
  };
})();