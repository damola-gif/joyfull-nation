/* Same-origin API only. Never fall back to browser-stored credentials or fake payments. */
(function () {
  "use strict";
  function call(method, path, body) {
    return fetch(path, {
      method: method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      credentials: "same-origin",
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).catch(function () { throw new Error("Connection lost. Your changes were not saved. Please reconnect and try again."); })
      .then(function (res) {
        return res.json().catch(function () { throw new Error("The server returned an invalid response. Please try again."); }).then(function (data) {
          if (!res.ok) { var e = new Error(data.error || "Request failed (" + res.status + ")"); e.status = res.status; throw e; }
          return data;
        });
      });
  }
  function download(path, fallbackName) {
    return fetch(path, { credentials: "same-origin" }).then(function (res) {
      if (!res.ok) return res.json().then(function (data) { throw new Error(data.error || "Download failed."); });
      var disposition = res.headers.get("Content-Disposition") || "";
      var match = disposition.match(/filename="([^"]+)"/);
      return res.blob().then(function (blob) {
        var a = document.createElement("a"), url = URL.createObjectURL(blob);
        a.href = url; a.download = match ? match[1] : fallbackName; a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      });
    });
  }
  var methods = {
    bootstrap: function () { return call("GET", "/api/bootstrap"); },
    register: function (b) { return call("POST", "/api/auth/register", b); },
    login: function (b) { return call("POST", "/api/auth/login", b); },
    logout: function () { return call("POST", "/api/auth/logout", {}); },
    me: function () { return call("GET", "/api/me"); },
    forgot: function (b) { return call("POST", "/api/auth/forgot", b); },
    verifyEmail: function (token) { return call("POST", "/api/auth/verify-email", { token: token }); },
    resendVerification: function () { return call("POST", "/api/account/resend-verification", {}); },
    resetPassword: function (b) { return call("POST", "/api/auth/reset", b); },
    profile: function (b) { return call("POST", "/api/account/profile", b); },
    changePassword: function (b) { return call("POST", "/api/account/password", b); },
    activity: function () { return call("GET", "/api/account/activity"); },
    completeLesson: function (day) { return call("POST", "/api/lessons/complete", { day: day }); },
    enrollConfirm: function () { return call("POST", "/api/enroll/confirm", {}); },
    paymentConfig: function () { return call("GET", "/api/payments/config"); },
    paymentInit: function () { return call("POST", "/api/payments/initialize", {}); },
    paymentVerify: function (reference) { return call("POST", "/api/payments/verify", { reference: reference }); },
    prayerLog: function (minutes) { return call("POST", "/api/prayer-log", { minutes: minutes }); },
    prayerProgress: function () { return call("GET", "/api/prayer-progress"); },
    soulSubmit: function (b) { return call("POST", "/api/soulwinning", b); },
    adminLogout: function () { return call("POST", "/api/admin/logout", {}); },
    adminData: function () { return call("GET", "/api/admin/data"); },
    adminRole: function (b) { return call("POST", "/api/admin/roles", b); },
    adminStatus: function (b) { return call("POST", "/api/admin/status", b); },
    adminAudit: function () { return call("GET", "/api/admin/audit"); },
    adminReadiness: function () { return call("GET", "/api/admin/readiness"); },
    adminSaveAnnouncement: function (b) { return call("POST", "/api/admin/announcement", b); },
    adminDelAnnouncement: function (id) { return call("DELETE", "/api/admin/announcement/" + encodeURIComponent(id)); },
    adminSaveDevotional: function (b) { return call("POST", "/api/admin/devotional", b); },
    adminDelDevotional: function (id) { return call("DELETE", "/api/admin/devotional/" + encodeURIComponent(id)); },
    adminSavePrayer: function (b) { return call("POST", "/api/admin/prayer", b); },
    adminDelPrayer: function (id) { return call("DELETE", "/api/admin/prayer/" + encodeURIComponent(id)); },
    adminSaveLesson: function (b) { return call("POST", "/api/admin/lesson", b); },
    adminDelLesson: function (day) { return call("DELETE", "/api/admin/lesson/" + day); },
    adminToggleEnroll: function (id) { return call("POST", "/api/admin/member/toggle-enroll", { id: id }); },
    adminDelMember: function (id) { return call("DELETE", "/api/admin/member/" + encodeURIComponent(id)); },
    adminDelSoul: function (id) { return call("DELETE", "/api/admin/soul/" + encodeURIComponent(id)); },
    adminExport: function () { return download("/api/admin/export", "jni-backup.tar.gz"); },
    lessonFile: function (day) { return download("/api/lessons/" + day + "/file", "Day-" + day); }
  };
  window.JNIApi = {
    isOffline: function () { return false; },
    method: function (name) {
      if (!methods[name]) return Promise.reject(new Error("Unknown API operation."));
      return methods[name].apply(null, Array.prototype.slice.call(arguments, 1));
    }
  };
})();
