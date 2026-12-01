/* ============================================================
   KHAH-RAH — JNI Admin Dashboard logic (live API edition)
   ============================================================ */
(function () {
  "use strict";
  var API = function (name) { return window.JNIApi.method.apply(window.JNIApi, arguments); };
  var db = null;

  document.addEventListener("DOMContentLoaded", function () {
    var gate = document.getElementById("admin-gate");
    var app = document.getElementById("admin-app");
    if (!gate) return;

    // The server verifies the staff session on every data request.
    renderAll();
    var memberPage = 1;
    var roleTarget = null;
    document.getElementById("member-search").addEventListener("input", function () { memberPage = 1; renderMembers(); });
    document.getElementById("members-prev").addEventListener("click", function () { memberPage--; renderMembers(); });
    document.getElementById("members-next").addEventListener("click", function () { memberPage++; renderMembers(); });
    document.getElementById("role-cancel").addEventListener("click", function () { document.getElementById("role-dialog").close(); });
    document.getElementById("role-form").addEventListener("submit", function (e) {
      e.preventDefault(); var form = e.target;
      API("adminRole", { id: roleTarget, role: form.elements.role.value, currentPassword: form.currentPassword.value }).then(function () {
        form.reset(); document.getElementById("role-dialog").close(); renderAll();
      }).catch(function (err) { var el = document.getElementById("role-error"); el.textContent = err.message; el.classList.remove("hidden"); });
    });

    /* ---------- Panel switching ---------- */
    document.querySelectorAll(".admin-side button").forEach(function (b) {
      b.addEventListener("click", function () {
        document.querySelectorAll(".admin-side button").forEach(function (x) { x.classList.remove("active"); });
        document.querySelectorAll(".panel").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        document.getElementById("panel-" + b.dataset.panel).classList.add("active");
      });
    });

    /* ---------- Helpers ---------- */
    function esc(s) { return JNI.esc(s); }
    function fmt(iso) { return JNI.fmtDate(iso); }
    function today() { return JNI.todayISO(); }
    function busy(btn, text) { var t = btn.textContent; btn.disabled = true; btn.textContent = text || "Saving…"; return function () { btn.disabled = false; btn.textContent = t; }; }
    function fail(btn, e) { if (btn) btn.disabled = false; alert(e.message); }

    /* ---------- Overview ---------- */
    function renderOverview() {
      var s = db.stats;
      document.getElementById("ov-stats").innerHTML =
        '<div class="stat"><div class="num">' + s.members + '</div><div class="lbl">Members</div></div>' +
        '<div class="stat"><div class="num">' + s.enrolled + '</div><div class="lbl">Enrolled</div></div>' +
        '<div class="stat"><div class="num">' + db.devotionals.length + '</div><div class="lbl">Devotionals</div></div>' +
        '<div class="stat"><div class="num">' + db.lessons.length + '</div><div class="lbl">Materials</div></div>' +
        '<div class="stat"><div class="num">' + (db.souls.reached || 0).toLocaleString() + '</div><div class="lbl">Reached</div></div>' +
        '<div class="stat"><div class="num">' + (db.souls.saved || 0).toLocaleString() + '</div><div class="lbl">Saved</div></div>';
    }

    /* ---------- Announcements ---------- */
    document.getElementById("f-ann").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector("button[type=submit]");
      var done = busy(btn, "Publishing…");
      API("adminSaveAnnouncement", { id: f.elements.id.value || undefined, date: f.date.value || today(), text: f.text.value.trim() })
        .then(function () { f.reset(); renderAll(); alert("Announcement published."); done(); })
        .catch(function (err) { fail(btn, err); done(); });
    });
    function renderAnn() {
      document.getElementById("list-ann").innerHTML = (db.announcements || []).map(function (a) {
        return '<div class="list-row"><div><div class="lr-title">' + esc((a.text || "").slice(0, 90)) + ((a.text || "").length > 90 ? "…" : "") + '</div>' +
          '<div class="lr-meta">' + esc(fmt(a.date)) + '</div></div>' +
          '<button class="icon-btn edit" data-edit-ann="' + esc(a.id) + '">Edit</button><button class="icon-btn" data-del-ann="' + esc(a.id) + '">Delete</button></div>';
      }).join("") || '<p class="form-note">No announcements yet.</p>';
    }

    /* ---------- Devotionals ---------- */
    document.getElementById("f-devo").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector("button[type=submit]");
      var done = busy(btn, "Publishing…");
      API("adminSaveDevotional", {
        date: f.date.value, topic: f.topic.value, scripture: f.scripture.value,
        teaching: f.teaching.value, affirmation: f.affirmation.value,
        understanding: f.understanding.value, prayer: f.prayer.value
      }).then(function () { f.reset(); renderAll(); alert("Devotional published."); done(); })
        .catch(function (err) { fail(btn, err); done(); });
    });
    function renderDevo() {
      var list = (db.devotionals || []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      document.getElementById("list-devo").innerHTML = list.map(function (d) {
        return '<div class="list-row"><div><div class="lr-title">' + esc(d.topic) + '</div>' +
          '<div class="lr-meta">' + esc(fmt(d.date)) + '</div></div>' +
          '<button class="icon-btn edit" data-edit-devo="' + esc(d.id) + '">Edit</button><button class="icon-btn" data-del-devo="' + esc(d.id) + '">Delete</button></div>';
      }).join("") || '<p class="form-note">No devotionals yet.</p>';
    }

    /* ---------- Prayers ---------- */
    document.getElementById("f-prayer").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector("button[type=submit]");
      var done = busy(btn, "Publishing…");
      API("adminSavePrayer", {
        date: f.date.value, title: f.elements.title.value, instructions: f.instructions.value,
        points: f.points.value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
        sessions: f.sessions.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean),
        links: f.links.value.split("\n").map(function (l) {
          var parts = l.split("|");
          return parts.length === 2 ? { label: parts[0].trim(), url: parts[1].trim() } : null;
        }).filter(Boolean)
      }).then(function () { f.reset(); renderAll(); alert("Prayer guide published."); done(); })
        .catch(function (err) { fail(btn, err); done(); });
    });
    function renderPrayer() {
      var list = (db.prayers || []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      document.getElementById("list-prayer").innerHTML = list.map(function (p) {
        return '<div class="list-row"><div><div class="lr-title">' + esc(p.title) + '</div>' +
          '<div class="lr-meta">' + esc(fmt(p.date)) + ' · ' + (p.points || []).length + ' prayer points</div></div>' +
          '<button class="icon-btn edit" data-edit-prayer="' + esc(p.id) + '">Edit</button><button class="icon-btn" data-del-prayer="' + esc(p.id) + '">Delete</button></div>';
      }).join("") || '<p class="form-note">No prayer guides yet.</p>';
    }

    /* ---------- Lessons ---------- */
    var daySel = document.getElementById("lesson-day");
    for (var i = 1; i <= 120; i++) {
      var o = document.createElement("option");
      o.value = i; o.textContent = "Day " + i;
      daySel.appendChild(o);
    }
    document.getElementById("f-lesson").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector("button[type=submit]");
      var done = busy(btn, "Uploading…");
      var file = f.file.files[0];
      function commit(fileData, fileName) {
        API("adminSaveLesson", { day: parseInt(f.day.value, 10), title: f.elements.title.value, desc: f.desc.value, fileData: fileData, fileName: fileName })
          .then(function () { f.reset(); renderAll(); alert("Material saved."); done(); })
          .catch(function (err) { fail(btn, err); done(); });
      }
      if (file) {
        if (file.size > 5 * 1024 * 1024) { alert("File too large (max ~5 MB). For larger files, hosting will need a dedicated file store."); done(); return; }
        var r = new FileReader();
        r.onload = function () { commit(r.result, file.name); };
        r.readAsDataURL(file);
      } else commit(undefined, undefined); // keep existing file
    });
    function renderLessons() {
      var list = (db.lessons || []).slice().sort(function (a, b) { return a.day - b.day; });
      document.getElementById("list-lesson").innerHTML = list.map(function (l) {
        return '<div class="list-row"><div><div class="lr-title">Day ' + l.day + " — " + esc(l.title) + '</div>' +
          '<div class="lr-meta">' + (l.hasFile ? "Attached: " + esc(l.fileName || "file attached") : "No file attached") + '</div></div>' +
          '<button class="icon-btn edit" data-edit-lesson="' + l.day + '">Edit</button><button class="icon-btn" data-del-lesson="' + l.day + '">Delete</button></div>';
      }).join("") || '<p class="form-note">No materials uploaded yet.</p>';
    }

    /* ---------- Members ---------- */
    function renderMembers() {
      if (!db) return;
      var query = document.getElementById("member-search").value.trim().toLowerCase();
      var filtered = (db.members || []).filter(function (m) { return (m.name + " " + m.email + " " + m.role).toLowerCase().indexOf(query) !== -1; });
      var pages = Math.max(1, Math.ceil(filtered.length / 20));
      memberPage = Math.max(1, Math.min(pages, memberPage || 1));
      document.getElementById("member-count").textContent = filtered.length + " members found";
      document.getElementById("members-page").textContent = memberPage + " / " + pages;
      document.getElementById("members-prev").disabled = memberPage <= 1;
      document.getElementById("members-next").disabled = memberPage >= pages;
      document.getElementById("list-members").innerHTML = filtered.slice((memberPage - 1) * 20, memberPage * 20).map(function (m) {
        var owner = db.me.role === "owner";
        var canManage = m.role !== "owner" && m.id !== db.me.id && (owner || m.role === "member");
        return '<tr><td><strong>' + esc(m.name) + '</strong><br><span class="badge badge-off">' + esc(m.role) + (m.disabled ? ' · suspended' : '') + '</span></td><td>' + esc(m.email) + '</td><td>' + esc(m.phone || "—") + '</td>' +
          '<td>' + esc(m.joined) + '</td>' +
          '<td>' + (m.enrolled ? '<span class="badge badge-on">Enrolled · Day ' + m.currentDay + '</span>' : (m.paymentNote ? '<span class="badge badge-off">Payment claimed</span>' : '<span class="badge badge-off">Not enrolled</span>')) + '</td>' +
          '<td>' + (canManage ? '<button class="icon-btn edit" data-enroll="' + esc(m.id) + '">' + (m.enrolled ? 'Unenroll' : 'Enroll') + '</button> ' +
          (owner ? '<button class="icon-btn edit" data-role="' + esc(m.id) + '">Role</button><button class="icon-btn" data-status="' + esc(m.id) + '">' + (m.disabled ? 'Restore access' : 'Suspend') + '</button>' : '') +
          '<button class="icon-btn" data-del-member="' + esc(m.id) + '">Delete</button>' : 'Protected account') + '</td></tr>';
      }).join("") || '<tr><td colspan="6">No matching members.</td></tr>';
    }

    /* ---------- Payments ---------- */
    function renderPayments() {
      var list = db.payments || [];
      var success = list.filter(function (p) { return p.status === "success"; });
      var revenue = success.reduce(function (s, p) { return s + p.amount; }, 0);
      document.getElementById("pay-stats").innerHTML =
        '<div class="stat"><div class="num">₦' + (revenue / 100).toLocaleString() + '</div><div class="lbl">Total received</div></div>' +
        '<div class="stat"><div class="num">' + success.length + '</div><div class="lbl">Successful</div></div>' +
        '<div class="stat"><div class="num">' + list.filter(function (p) { return p.status !== "success"; }).length + '</div><div class="lbl">Pending</div></div>';
      document.getElementById("list-payments").innerHTML = list.map(function (p) {
        var d = new Date(p.paid_at || p.created);
        return '<tr><td>' + d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ' ' + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + '</td>' +
          '<td>' + esc(p.member_name || "—") + '<br><small style="color:var(--muted)">' + esc(p.email) + '</small></td>' +
          '<td>₦' + (p.amount / 100).toLocaleString() + '</td><td>' + esc(p.channel || "—") + '</td>' +
          '<td><small style="color:var(--muted)">' + esc(p.reference) + '</small></td>' +
          '<td>' + (p.status === "success" ? '<span class="badge badge-on">Paid</span>' : '<span class="badge badge-off">Pending</span>') + '</td></tr>';
      }).join("") || '<tr><td colspan="6">No payments yet.</td></tr>';
    }

    /* ---------- Soul winning ---------- */
    function renderSouls() {
      var s = db.souls;
      document.getElementById("souls-stats").innerHTML =
        '<div class="stat"><div class="num">' + (s.reached || 0).toLocaleString() + '</div><div class="lbl">People reached</div></div>' +
        '<div class="stat"><div class="num">' + (s.saved || 0).toLocaleString() + '</div><div class="lbl">Salvations</div></div>' +
        '<div class="stat"><div class="num">' + (s.reports || []).length + '</div><div class="lbl">Reports</div></div>';
      document.getElementById("list-souls").innerHTML = (s.reports || []).map(function (r) {
        return '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.name) + '<br><small style="color:var(--muted)">' + esc(r.email) + (r.city ? " · " + esc(r.city) : "") + '</small></td>' +
          '<td>' + esc(r.involvement) + '</td><td>' + (r.peopleReached || 0) + '</td><td>' + (r.salvations || 0) + '</td><td>' + (r.followUps || 0) + '</td>' +
          '<td><button class="icon-btn" data-del-soul="' + esc(r.id) + '">Delete</button></td></tr>';
      }).join("") || '<tr><td colspan="7">No reports yet.</td></tr>';
    }

    /* ---------- Row actions (delegated) ---------- */
    app.addEventListener("click", function (e) {
      var t = e.target, id;
      if ((id = t.dataset.role)) {
        var target = db.members.filter(function (m) { return m.id === id; })[0];
        roleTarget = id;
        document.getElementById("role-target").textContent = target.name + " · " + target.email;
        document.getElementById("role-choice").value = target.role;
        document.getElementById("role-password").value = "";
        document.getElementById("role-error").classList.add("hidden");
        document.getElementById("role-dialog").showModal();
      } else if ((id = t.dataset.status)) {
        var member = db.members.filter(function (m) { return m.id === id; })[0];
        if (!confirm((member.disabled ? "Restore access for " : "Suspend access for ") + member.email + "?")) return;
        API("adminStatus", { id: id, disabled: !member.disabled }).then(renderAll).catch(function (err) { alert(err.message); });
      } else if ((id = t.dataset.editAnn)) {
        var a = db.announcements.filter(function (x) { return x.id === id; })[0];
        var af = document.getElementById("f-ann"); af.elements.id.value = a.id; af.date.value = a.date; af.text.value = a.text; af.scrollIntoView({ behavior: "smooth" });
      } else if ((id = t.dataset.editDevo)) {
        var d = db.devotionals.filter(function (x) { return x.id === id; })[0];
        var df = document.getElementById("f-devo");
        ["date", "topic", "scripture", "teaching", "affirmation", "understanding", "prayer"].forEach(function (key) { df.elements[key].value = d[key]; });
        df.scrollIntoView({ behavior: "smooth" });
      } else if ((id = t.dataset.editPrayer)) {
        var p = db.prayers.filter(function (x) { return x.id === id; })[0];
        var pf = document.getElementById("f-prayer");
        pf.date.value = p.date; pf.elements.title.value = p.title; pf.instructions.value = p.instructions;
        pf.points.value = p.points.join("\n"); pf.sessions.value = p.sessions.join(", "); pf.links.value = p.links.map(function (l) { return l.label + " | " + l.url; }).join("\n");
        pf.scrollIntoView({ behavior: "smooth" });
      } else if ((id = t.dataset.editLesson)) {
        var lesson = db.lessons.filter(function (l) { return l.day === Number(id); })[0];
        var lf = document.getElementById("f-lesson"); lf.day.value = lesson.day; lf.elements.title.value = lesson.title; lf.desc.value = lesson.desc;
        lf.scrollIntoView({ behavior: "smooth" });
      } else if ((id = t.dataset.delAnn)) {
        if (!confirm("Delete this announcement?")) return;
        API("adminDelAnnouncement", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.delDevo)) {
        if (!confirm("Delete this devotional?")) return;
        API("adminDelDevotional", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.delPrayer)) {
        if (!confirm("Delete this prayer guide?")) return;
        API("adminDelPrayer", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.delLesson)) {
        if (!confirm("Delete Day " + id + " material?")) return;
        API("adminDelLesson", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.delMember)) {
        if (!confirm("Delete this member?")) return;
        API("adminDelMember", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.delSoul)) {
        if (!confirm("Delete this report?")) return;
        API("adminDelSoul", id).then(renderAll).catch(function (er) { alert(er.message); });
      } else if ((id = t.dataset.enroll)) {
        if (!confirm("Change this member's enrollment? Only activate after verifying a payment or approving a scholarship.")) return;
        API("adminToggleEnroll", id).then(renderAll).catch(function (er) { alert(er.message); });
      }
    });

    /* ---------- Settings ---------- */
    document.getElementById("btn-export").addEventListener("click", function () {
      var button = this; var done = busy(button, "Preparing backup…");
      API("adminExport").catch(function (e) { alert(e.message); }).finally(done);
    });
    document.getElementById("btn-admin-logout").addEventListener("click", function () {
      API("adminLogout").then(function () {
        location.reload();
      });
    });

    function loadOwnerData() {
      API("adminAudit").then(function (a) {
        document.getElementById("audit-list").innerHTML = a.entries.map(function (entry) { return '<tr><td>' + esc(new Date(entry.created).toLocaleString()) + '</td><td>' + esc(entry.actor_email || 'System') + '</td><td>' + esc(entry.action) + '</td><td>' + esc(entry.detail) + '</td></tr>'; }).join("") || '<tr><td colspan="4">No staff activity yet.</td></tr>';
      }).catch(function (err) { document.getElementById("audit-list").textContent = err.message; });
      API("adminReadiness").then(function (r) {
        var checks = [["Production environment", r.production], ["Secure cookies / HTTPS", r.https], ["Live Paystack keys", r.payments], ["Recovery email provider", r.email], ["Bank transfer details", r.bank], ["Public application origin", !!r.origin]];
        document.getElementById("readiness-list").innerHTML = checks.map(function (check) { return '<div class="list-row"><span>' + esc(check[0]) + '</span><span class="badge ' + (check[1] ? 'badge-on' : 'badge-off') + '">' + (check[1] ? 'Configured' : 'Not configured') + '</span></div>'; }).join("") + '<p class="form-note">' + esc(r.storage) + '</p>';
        document.getElementById("notification-list").innerHTML = r.notifications.map(function (n) { return '<div class="card mt-20"><strong>' + esc(n.subject) + '</strong><p>' + esc(n.body) + '</p><small>' + esc(new Date(n.created).toLocaleString()) + '</small></div>'; }).join("") || '<p class="form-note">No notifications yet.</p>';
      }).catch(function (err) { document.getElementById("readiness-list").textContent = err.message; });
    }
    function renderAll() {
      API("adminData").then(function (data) {
        db = data;
        gate.classList.add("hidden"); app.classList.remove("hidden");
        document.getElementById("staff-identity").textContent = db.me.name + " · " + db.me.role;
        document.querySelectorAll("[data-access]").forEach(function (el) {
          el.classList.toggle("hidden", el.dataset.access === "owner" ? db.me.role !== "owner" : db.me.role === "editor");
        });
        if (db.me.role === "owner") loadOwnerData();
        renderOverview(); renderAnn(); renderDevo(); renderPrayer(); renderLessons(); renderMembers(); renderPayments(); renderSouls();
      }).catch(function (e) {
        gate.classList.remove("hidden"); app.classList.add("hidden");
        var error = document.getElementById("gate-error");
        error.textContent = e.message; error.style.display = "block";
      });
    }
  });
})();
