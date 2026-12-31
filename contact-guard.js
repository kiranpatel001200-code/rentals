window.hasContactInfo = function(text){
  var t = String(text || "").toLowerCase();
  return [
    /[a-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9-]+\s*(\.|\(dot\)|\[dot\]| dot )\s*[a-z]{2,}/,
    /(gmail|yahoo|outlook|hotmail|icloud)\s*(\.|\(dot\)|\[dot\]| dot )\s*com/,
    /(^|[^0-9])(\+?1[ .()-]*)?\(?[2-9][0-9]{2}\)?[ .()-]*[0-9]{3}[ .-]*[0-9]{4}([^0-9]|$)/,
    /\+[0-9]([ .()-]*[0-9]){8,}/,
    /([0-9][ .-]){9,}[0-9]/,
    /(https?:\/\/|www\.|wa\.me\/|t\.me\/)/
  ].some(function(re){ return re.test(t); });
};
