/* ============================================================
   KHAH-RAH — Joyful Nation International
   Frontend logic — wired to the live backend via assets/js/api.js
   All account and payment operations require the live backend.
   ============================================================ */
(function () {
  "use strict";

  var SCHOOL_DAYS = 120, SCHOOL_FEE = "₦8,000", SOUL_GOAL = 1000000;
  var API = function (name) { return window.JNIApi.method.apply(window.JNIApi, arguments); };

  /* ---------------- Helpers ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nl2br(s) { return esc(s).replace(/\n/g, "<br>"); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  function latestForToday(list) {
    var t = todayISO();
    var sorted = (list || []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    for (var i = 0; i < sorted.length; i++) if ((sorted[i].date || "") <= t) return sorted[i];
    return sorted[0] || null;
  }
  window.JNI = { esc: esc, nl2br: nl2br, todayISO: todayISO, fmtDate: fmtDate, latestForToday: latestForToday };

  /* Exact customer artwork: never redraw, filter, crop or rotate the logo. */
  function brandLogo(size, mini) {
    return '<img class="brand-logo' + (mini ? ' brand-logo-compact' : '') + '" src="assets/images/khah-rah-original.png" width="675" height="676" alt="KHAH-RAH — Joyful Nation International" decoding="async">';
  }

  /* ---------------- Chrome (header/footer) ---------------- */
  var PAGES = [
    ["index.html", "Home"], ["about.html", "About JNI"], ["school.html", "Online School"],
    ["devotional.html", "Devotional"], ["prayer.html", "Prayer Altar"], ["soulwinning.html", "Soul Winning"]
  ];
  function mountChrome(me) {
    var here = (location.pathname.split("/").pop() || "index.html");
    var header = document.querySelector("[data-header]");
    if (header) {
      var links = PAGES.map(function (p) {
        return '<a href="' + p[0] + '"' + (p[0] === here ? ' class="active"' : '') + '>' + p[1] + '</a>';
      }).join("");
      header.className = "site-header";
      header.innerHTML =
        '<div class="nav-inner container">' +
          '<a class="brand" href="index.html">' + brandLogo(76, true) + '</a>' +
          '<button class="nav-toggle" aria-label="Toggle navigation" aria-expanded="false">☰</button>' +
          '<nav class="nav-links">' + links +
            (me
              ? (["owner", "admin", "editor"].indexOf(me.role) !== -1 ? '<a href="admin.html"' + (here === "admin.html" ? ' class="active"' : '') + '>Dashboard</a>' : "") + '<a href="member.html" class="nav-cta' + (here === "member.html" ? ' active' : '') + '">Member Area</a>'
              : '<a href="login.html" class="nav-cta' + (here === "login.html" ? ' active' : '') + '">Sign In</a>') +
          '</nav>' +
        '</div>';
      header.querySelector(".nav-toggle").addEventListener("click", function () {
        var opened = header.querySelector(".nav-links").classList.toggle("open");
        this.setAttribute("aria-expanded", String(opened));
      });
    }
    var footer = document.querySelector("[data-footer]");
    if (footer) {
      footer.className = "site-footer";
      footer.innerHTML =
        '<div class="container">' +
          '<div class="footer-grid">' +
            '<div class="footer-brand">' +
              '<a class="brand" href="index.html">' + brandLogo(160, false) + '</a>' +
              '<p>A Spirit-led movement raising a people who are conscious and joyful in the life they have in Christ, and who celebrate His soon return.</p>' +
            '</div>' +
            '<div><h4>Platform</h4>' +
              '<a href="school.html">Online School of Mentorship</a>' +
              '<a href="devotional.html">The GOD-LIFE Devotional</a>' +
              '<a href="prayer.html">Prayer Altar</a>' +
              '<a href="soulwinning.html">Soul Winning</a>' +
            '</div>' +
            '<div><h4>Ministry</h4>' +
              '<a href="about.html">About JNI</a>' +
              '<a href="member.html">Member Area</a>' +
              '<a href="login.html">Sign In / Register</a>' +
              '<a href="admin.html">Admin</a>' +
            '</div>' +
          '</div>' +
          '<div class="footer-bottom">' +
            '<p class="verse">\u201CEvery place that the sole of your foot shall tread upon, that have I given unto you.\u201D</p>' +
            '<p>Joshua 1:3 · © ' + new Date().getFullYear() + ' Joyful Nation International — <span style="white-space:nowrap">KHAH-RAH</span>. All rights reserved.</p>' +
          '</div>' +
        '</div>';
    }
  }

  /* ---------------- Devotional renderer ---------------- */
  function devotionalHTML(d) {
    if (!d) return '<p class="lead center">No devotional has been published yet. Please check back soon.</p>';
    return '<article class="devo">' +
      '<div class="devo-date">' + esc(fmtDate(d.date)) + '</div>' +
      '<h2>' + esc(d.topic) + '</h2>' +
      '<div class="devo-scripture">' + nl2br(d.scripture) + '</div>' +
      '<div class="devo-block"><h4>Teaching</h4><p>' + nl2br(d.teaching) + '</p></div>' +
      '<div class="devo-affirm"><h4>Today\u2019s Affirmation</h4><p>' + nl2br(d.affirmation) + '</p></div>' +
      '<div class="devo-block"><h4>Understanding the Affirmation</h4><p>' + nl2br(d.understanding) + '</p></div>' +
      '<div class="devo-prayer"><h4>Prayer / Declaration</h4><p>' + nl2br(d.prayer) + '</p></div>' +
    '</article>';
  }
  window.JNIDevotionalHTML = devotionalHTML;

  function soulsBar(n, countEl, barEl) {
    if (countEl) countEl.textContent = n.toLocaleString("en-US");
    if (barEl) barEl.style.width = Math.max(0.4, (n / SOUL_GOAL) * 100) + "%";
  }

  /* ---------------- Page: Home ---------------- */
  function initHome(data) {
    var el = document.getElementById("hero-emblem");
    if (el) el.innerHTML = '<div class="hero-monolith">' + brandLogo(420, false) + '<span class="hero-monolith-tag">Est. 2024 · Royal Priesthood</span></div>';
    var ann = document.getElementById("announcements");
    if (ann) {
      ann.innerHTML = (data.announcements || []).slice(0, 2).map(function (a) {
        return '<div class="announce-bar"><span>' + esc(a.text) + '</span></div>';
      }).join("");
    }
    var dv = document.getElementById("home-devotional");
    if (dv) {
      var d = latestForToday(data.devotionals);
      if (d) dv.innerHTML =
        '<span class="pill">' + esc(fmtDate(d.date)) + '</span>' +
        '<h3 class="mt-20">' + esc(d.topic) + '</h3>' +
        '<p>' + esc((d.affirmation || "").slice(0, 160)) + (d.affirmation && d.affirmation.length > 160 ? "…" : "") + '</p>' +
        '<a class="card-link" href="devotional.html">Read today\u2019s devotional →</a>';
    }
    var pr = document.getElementById("home-prayer");
    if (pr) {
      var p = latestForToday(data.prayers);
      if (p) pr.innerHTML =
        '<span class="pill">' + esc(fmtDate(p.date)) + '</span>' +
        '<h3 class="mt-20">' + esc(p.title) + '</h3>' +
        '<p>' + esc((p.points && p.points[0]) || "") + '</p>' +
        '<a class="card-link" href="prayer.html">Enter the Prayer Altar →</a>';
    }
    soulsBar(data.souls.reached, document.getElementById("soul-count"), document.getElementById("soul-bar"));
  }

  /* ---------------- Page: Devotional ---------------- */
  function initDevotional(data) {
    var list = data.devotionals || [];
    var params = new URLSearchParams(location.search);
    var sel = params.get("id");
    var d = sel ? list.filter(function (x) { return x.id === sel; })[0] : latestForToday(list);
    document.getElementById("devo-today").innerHTML = devotionalHTML(d);
    document.getElementById("devo-archive").innerHTML = list.map(function (x) {
      var current = d && x.id === d.id;
      return '<a class="archive-item' + (current ? ' is-current' : '') + '" href="devotional.html?id=' + encodeURIComponent(x.id) + '">' +
        '<span class="a-topic">' + esc(x.topic) + '</span>' +
        '<span class="a-date">' + (current ? 'Current · ' : '') + esc(fmtDate(x.date)) + '<span class="a-arrow">→</span></span></a>';
    }).join("") || '<p class="lead">No devotionals yet.</p>';
  }

  /* ---------------- Page: Prayer Altar ---------------- */
  function initPrayer(data) {
    var p = latestForToday(data.prayers);
    var box = document.getElementById("prayer-today");
    if (!p) {
      box.innerHTML = '<p class="lead center">Today\u2019s prayer guide will appear here once published.</p>';
    } else {
      box.innerHTML =
        '<div class="center mb-30"><span class="pill">' + esc(fmtDate(p.date)) + '</span>' +
        '<h2 class="mt-20">' + esc(p.title) + '</h2></div>' +
        '<div class="devo-block"><h4>Prayer Instructions</h4>' +
        '<p class="body-copy">' + nl2br(p.instructions) + '</p></div>' +
        '<h3 class="mt-30 mb-20">Today\u2019s Prayer Points</h3>' +
        '<ol class="prayer-points">' + (p.points || []).map(function (pt) { return '<li>' + nl2br(pt) + '</li>'; }).join("") + '</ol>' +
        ((p.sessions && p.sessions.length) ?
          '<h3 class="mt-30 mb-20">Recommended Prayer Sessions</h3><div class="session-list">' +
          p.sessions.map(function (s) { return '<span class="session-tag">' + esc(s) + '</span>'; }).join("") + '</div>' : "") +
        ((p.links && p.links.length) ?
          '<div class="mt-30">' + p.links.map(function (l) {
            return '<a class="btn btn-outline btn-sm" style="margin:0 10px 10px 0" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + ' ↗</a>';
          }).join("") + '</div>' : "");
    }

    // Prayer timer
    var t0 = null, int = null;
    var disp = document.getElementById("timer-display");
    var btnStart = document.getElementById("timer-start");
    var btnStop = document.getElementById("timer-stop");
    btnStart.addEventListener("click", function () {
      t0 = Date.now();
      btnStart.classList.add("hidden"); btnStop.classList.remove("hidden");
      int = setInterval(function () {
        var s = Math.floor((Date.now() - t0) / 1000);
        disp.textContent = String(Math.floor(s / 3600)).padStart(2, "0") + ":" +
          String(Math.floor((s % 3600) / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
      }, 500);
    });
    btnStop.addEventListener("click", function () {
      clearInterval(int);
      var mins = Math.max(1, Math.round((Date.now() - t0) / 60000));
      btnStop.classList.add("hidden"); btnStart.classList.remove("hidden");
      disp.textContent = "00:00:00";
      if (!data.me) { alert("Well done! You prayed for " + mins + " minute(s). Sign in to save future sessions to your account."); return; }
      API("prayerLog", mins).then(function (r) {
        renderProgress();
        alert("Well done! " + mins + " minute(s) of prayer logged" + (r.guest ? " (sign in to keep your streak across devices)" : "") + ".");
      }).catch(function (e) { alert(e.message); });
    });
    function renderProgress() {
      API("prayerProgress").then(function (pr2) {
        var el = document.getElementById("prayer-progress");
        var me = data.me;
        if (el) el.innerHTML =
          '<div class="stat-row">' +
            '<div class="stat"><div class="num">' + pr2.streak + '</div><div class="lbl">Day streak</div></div>' +
            '<div class="stat"><div class="num">' + pr2.total + '</div><div class="lbl">Minutes prayed</div></div>' +
            '<div class="stat"><div class="num">' + pr2.days + '</div><div class="lbl">Days at the altar</div></div>' +
          '</div>' + (me ? "" : '<p class="progress-note">You are praying as a guest — <a href="login.html">sign in</a> to save your progress to your member account.</p>');
      });
    }
    renderProgress();
  }

  /* ---------------- Page: Online School ---------------- */
  function initSchool(data) {
    var me = data.me;
    var completedDays = [];
    if (me) API("activity").then(function (activity) { completedDays = activity.completed.map(function (c) { return c.day; }); }).catch(function () {});
    var cta = document.getElementById("school-cta");
    if (!me) {
      cta.innerHTML =
        '<a class="btn btn-gold" href="login.html?mode=register">Register &amp; Enroll — ' + SCHOOL_FEE + '</a>' +
        '<a class="btn btn-ghost" href="login.html">Already registered? Sign in</a>';
    } else if (me.enrolled) {
      cta.innerHTML =
        '<p class="lead">You are enrolled — today is <strong class="gold">Day ' + me.currentDay + '</strong> of your 120-day mentorship. Keep going!</p>' +
        '<a class="btn btn-gold mt-20" href="member.html">Go to today\u2019s material</a>';
    } else {
      renderEnroll(me);
    }

    function renderEnroll(m) {
      cta.innerHTML = '<div class="enroll-box"><h4>Enrollment — ' + SCHOOL_FEE + '</h4><p>One enrollment. A 120-day journey of growth. Your materials unlock one day at a time after payment is verified.</p></div>' +
        (m.paymentNote ? '<p class="status-note">Your transfer is awaiting administrator verification. You do not need to pay again.</p>' :
          (data.onlinePayments ? '<button class="btn btn-gold" id="pay-online">Pay ' + SCHOOL_FEE + ' securely with Paystack</button>' : '<p class="status-note">Online card payments are not available yet.</p>') +
          (data.bank ? '<div class="card mt-20"><h3>Pay by bank transfer</h3><p>' + esc(data.bank.name) + ' · <strong>' + esc(data.bank.number) + '</strong><br>' + esc(data.bank.account) + '</p><button class="btn btn-outline btn-sm mt-20" id="confirm-pay">I have paid — request verification</button></div>' : '<p class="form-note">Contact the ministry for enrollment assistance. Payment options will appear here when configured.</p>'));
      var po = document.getElementById("pay-online");
      if (po) po.addEventListener("click", function () { startPayment(m); });
      var cp = document.getElementById("confirm-pay");
      if (cp) cp.addEventListener("click", function () {
        API("enrollConfirm").then(function () { location.reload(); })
          .catch(function (e) { alert(e.message); });
      });
    }

    function startPayment(m) {
      var btn = document.getElementById("pay-online");
      btn.disabled = true; btn.textContent = "Contacting Paystack…";
      API("paymentInit").then(function (init) {
        if (init.mock || !init.publicKey) throw new Error("Live payment is not available. No charge was made.");
        if (typeof PaystackPop === "undefined") {
          alert("Payment popup failed to load. Check your connection and try again.");
          btn.disabled = false; btn.textContent = "Pay " + SCHOOL_FEE + " securely with Paystack";
          return;
        }
        var handler = PaystackPop.setup({
          key: init.publicKey,
          email: init.email,
          amount: init.amountKobo,
          currency: init.currency,
          ref: init.reference,
          metadata: { custom_fields: [{ display_name: "Program", variable_name: "program", value: "JNI Online School of Mentorship (120 days)" }] },
          callback: function (response) {
            btn.disabled = true; btn.textContent = "Verifying payment…";
            API("paymentVerify", response.reference).then(function (r) {
              alert("Payment confirmed! Welcome to the JNI Online School of Mentorship — Day 1 is now unlocked.");
              location.reload();
            }).catch(function (err) {
              alert(err.message + "\n\nReference: " + response.reference);
              btn.disabled = false; btn.textContent = "Pay " + SCHOOL_FEE + " securely with Paystack";
            });
          },
          onClose: function () {
            btn.disabled = false; btn.textContent = "Pay " + SCHOOL_FEE + " securely with Paystack";
          }
        });
        handler.openIframe();
      }).catch(function (e) {
        alert(e.message);
        btn.disabled = false; btn.textContent = "Pay " + SCHOOL_FEE + " securely with Paystack";
      });
    }

    // Day grid grouped into 30-day phases (30 per view -> balanced 6x5 grid, zero orphans)
    var grid = document.getElementById("day-grid");
    var phaseSize = 30;
    var phases = Math.ceil(data.schoolDays / phaseSize);
    var activePhase = (me && me.enrolled) ? Math.min(phases, Math.ceil(me.currentDay / phaseSize)) : 1;
    var tabsWrap = document.createElement("div");
    tabsWrap.className = "phase-tabs";
    for (var ph = 1; ph <= phases; ph++) {
      var startD = (ph - 1) * phaseSize + 1;
      var endD = Math.min(data.schoolDays, ph * phaseSize);
      tabsWrap.innerHTML += '<button type="button" class="phase-tab' + (ph === activePhase ? ' active' : '') + '" data-phase="' + ph + '">Days ' + startD + '–' + endD + '</button>';
    }
    tabsWrap.innerHTML += '<button type="button" class="phase-tab" data-phase="all">All ' + data.schoolDays + '</button>';
    grid.parentNode.insertBefore(tabsWrap, grid);

    var html = "";
    for (var i = 1; i <= data.schoolDays; i++) {
      var lesson = (data.lessons || []).filter(function (l) { return l.day === i; })[0];
      var unlocked = me && me.enrolled && i <= me.currentDay;
      var phaseIdx = Math.ceil(i / phaseSize);
      html += '<div class="day-cell ' + (unlocked ? "unlocked" : "locked") + (lesson ? " has-lesson" : "") + (me && i === me.currentDay && unlocked ? " today" : "") + (phaseIdx !== activePhase ? " hidden" : "") + '" data-day="' + i + '" data-phase="' + phaseIdx + '" data-open="' + (unlocked ? 1 : 0) + '">' +
        '<span class="d-num">' + i + '</span>' +
        '<span class="d-title">' + esc(lesson ? lesson.title : "Coming soon") + '</span></div>';
    }
    grid.innerHTML = html;
    tabsWrap.addEventListener("click", function (e) {
      var btn = e.target.closest(".phase-tab");
      if (!btn) return;
      var chosen = btn.dataset.phase;
      tabsWrap.querySelectorAll(".phase-tab").forEach(function (b) { b.classList.toggle("active", b === btn); });
      grid.querySelectorAll(".day-cell").forEach(function (c) {
        c.classList.toggle("hidden", chosen !== "all" && c.dataset.phase !== chosen);
      });
    });
    var detail = document.getElementById("day-detail");
    grid.addEventListener("click", function (e) {
      var cell = e.target.closest(".day-cell");
      if (!cell) return;
      var day = parseInt(cell.dataset.day, 10);
      if (cell.dataset.open !== "1") {
        detail.innerHTML = '<div class="devo"><h3>Day ' + day + ' is locked</h3><p style="color:var(--muted)">Materials are released day by day, in sequence. ' +
          (!me ? "Register and enroll to begin your 120-day journey." : (!me.enrolled ? "Complete your enrollment to unlock the materials." : "This day unlocks as you progress.")) + '</p></div>';
        return;
      }
      var lesson2 = (data.lessons || []).filter(function (x) { return x.day === day; })[0];
      if (!lesson2) {
        detail.innerHTML = '<div class="devo"><h3>Day ' + day + '</h3><p style="color:var(--muted)">Today\u2019s material will be uploaded shortly. Please check back.</p></div>';
        return;
      }
      detail.innerHTML = '<article class="devo"><div class="devo-date">Day ' + lesson2.day + ' of ' + data.schoolDays + '</div><h2>' + esc(lesson2.title) + '</h2>' +
        '<p class="body-copy">' + nl2br(lesson2.desc) + '</p>' +
        (lesson2.hasFile ? '<button class="btn btn-gold mt-20" id="dl-lesson">Download material' + (lesson2.fileName ? " (" + esc(lesson2.fileName) + ")" : "") + '</button>'
          : '<p class="form-note" style="text-align:left">No downloadable file attached to this day yet.</p>') +
        '<button class="btn btn-outline btn-sm mt-20" id="complete-lesson">' + (completedDays.indexOf(day) !== -1 ? 'Completed' : 'Mark as completed') + '</button></article>';
      var completion = document.getElementById("complete-lesson");
      completion.disabled = completedDays.indexOf(day) !== -1;
      completion.addEventListener("click", function () {
        completion.disabled = true;
        API("completeLesson", day).then(function () { completedDays.push(day); completion.textContent = "Completed"; }).catch(function (err) { completion.disabled = false; alert(err.message); });
      });
      var dl = document.getElementById("dl-lesson");
      if (dl) dl.addEventListener("click", function () {
        dl.disabled = true; dl.textContent = "Preparing download…";
        API("lessonFile", lesson2.day).catch(function (err) { alert(err.message); });
        setTimeout(function () { dl.disabled = false; dl.textContent = "Download material"; }, 1500);
      });
      detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  /* ---------------- Page: Soul Winning ---------------- */
  function initSoul(data) {
    soulsBar(data.souls.reached, document.getElementById("sw-count"), document.getElementById("sw-bar"));
    if (data.me) {
      var reportForm = document.getElementById("sw-form");
      reportForm.elements.name.value = data.me.name; reportForm.email.value = data.me.email;
      reportForm.elements.name.readOnly = true; reportForm.email.readOnly = true;
      reportForm.phone.value = data.me.phone || "";
    }
    var success = document.getElementById("sw-success");
    var btn = document.getElementById("sw-submit");
    document.getElementById("sw-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      btn.disabled = true; btn.textContent = "Submitting…";
      success.style.display = "none";
      API("soulSubmit", {
        name: f.elements.name.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(),
        city: f.city.value.trim(), involvement: f.involvement.value,
        peopleReached: parseInt(f.peopleReached.value, 10) || 0,
        salvations: parseInt(f.salvations.value, 10) || 0,
        followUps: parseInt(f.followUps.value, 10) || 0,
        testimony: f.testimony.value.trim()
      }).then(function (r) {
        f.reset();
        success.style.display = "block";
        btn.disabled = false; btn.textContent = "Submit to the Joyful Nation";
        soulsBar(r.souls.reached, document.getElementById("sw-count"), document.getElementById("sw-bar"));
        success.scrollIntoView({ behavior: "smooth", block: "center" });
      }).catch(function (err) {
        btn.disabled = false; btn.textContent = "Submit to the Joyful Nation";
        alert(err.message);
      });
    });
  }

  /* ---------------- Page: Login / Register ---------------- */
  function bindLoginShell() {
    var tabL = document.getElementById("tab-login");
    var tabR = document.getElementById("tab-register");
    var fL = document.getElementById("form-login");
    var fR = document.getElementById("form-register");
    var fForgot = document.getElementById("form-forgot");
    var fReset = document.getElementById("form-reset");
    if (!tabL || !tabR || !fL || !fR) return null;

    function show(m) {
      tabL.classList.toggle("active", m === "login");
      tabR.classList.toggle("active", m === "register");
      fL.classList.toggle("hidden", m !== "login");
      if (fForgot) fForgot.classList.add("hidden");
      if (fReset) fReset.classList.add("hidden");
      fR.classList.toggle("hidden", m !== "register");
    }
    tabL.addEventListener("click", function () { show("login"); });
    tabR.addEventListener("click", function () { show("register"); });
    var params = new URLSearchParams(location.search);
    show(params.get("mode") === "register" ? "register" : "login");

    var forgotLink = document.getElementById("forgot-link");
    if (forgotLink && fForgot) {
      forgotLink.addEventListener("click", function () {
        fL.classList.add("hidden"); fR.classList.add("hidden");
        fForgot.classList.remove("hidden");
      });
    }
    var hashParams = new URLSearchParams(location.hash.slice(1));
    var resetToken = hashParams.get("reset");
    if (resetToken && fReset) {
      fL.classList.add("hidden"); fR.classList.add("hidden");
      fReset.classList.remove("hidden");
    }
    return { show: show, fL: fL, fR: fR, hashParams: hashParams };
  }

  function initLogin(data, shell) {
    var fL = shell ? shell.fL : document.getElementById("form-login");
    var fR = shell ? shell.fR : document.getElementById("form-register");
    var show = shell ? shell.show : function () {};
    function err(id, msg) {
      var el = document.getElementById(id);
      el.textContent = msg; el.style.display = "block";
    }
    var hashParams = shell ? shell.hashParams : new URLSearchParams(location.hash.slice(1));
    var verifyToken = hashParams.get("verify");
    if (verifyToken) {
      history.replaceState(null, "", location.pathname);
      API("verifyEmail", verifyToken).then(function () { err("login-error", "Email verified. You can sign in or continue to your member area."); }).catch(function (ex) { err("login-error", ex.message); });
    }
    var token = hashParams.get("reset");
    if (token) {
      history.replaceState(null, "", location.pathname);
    }
    document.getElementById("form-forgot").addEventListener("submit", function (e) {
      e.preventDefault();
      API("forgot", { email: e.target.email.value }).then(function (r) { err("forgot-message", r.message); }).catch(function (ex) { err("forgot-message", ex.message); });
    });
    document.getElementById("form-reset").addEventListener("submit", function (e) {
      e.preventDefault();
      var form = e.target;
      if (form.password.value !== form.confirmPassword.value) return err("reset-error", "Your passwords do not match.");
      API("resetPassword", { token: token, password: form.password.value }).then(function () { show("login"); err("login-error", "Password reset. You can now sign in with your new password."); }).catch(function (ex) { err("reset-error", ex.message); });
    });
    if (data.me) {
      document.getElementById("signed-in-note").innerHTML = 'Already signed in as ' + esc(data.me.email) + '. <a href="member.html">Go to your member area</a>.';
    }
    fL.addEventListener("submit", function (e) {
      e.preventDefault();
      API("login", { email: fL.email.value, password: fL.password.value })
        .then(function (r) { location.href = ["owner", "admin", "editor"].indexOf(r.me.role) !== -1 ? "admin.html" : "member.html"; })
        .catch(function (ex) { err("login-error", ex.message); });
    });
    fR.addEventListener("submit", function (e) {
      e.preventDefault();
      if (fR.password.value.length < 12) return err("reg-error", "Use a password of at least 12 characters.");
      if (fR.password.value !== fR.confirmPassword.value) return err("reg-error", "Your passwords do not match.");
      API("register", { name: fR.elements.name.value, email: fR.email.value, phone: fR.phone.value, password: fR.password.value })
        .then(function () { location.href = "member.html"; })
        .catch(function (ex) { err("reg-error", ex.message); });
    });
  }

  /* ---------------- Page: Member Area ---------------- */
  function initMember(data) {
    var me = data.me;
    if (!me) { location.href = "login.html"; return; }
    document.getElementById("member-name").textContent = me.name.split(" ")[0];
    document.getElementById("logout").addEventListener("click", function (e) {
      e.preventDefault();
      API("logout").then(function () { location.href = "index.html"; });
    });

    document.getElementById("member-role").textContent = me.role;
    if (!me.emailVerified) {
      document.getElementById("verification-banner").classList.remove("hidden");
      document.getElementById("verification-text").textContent = data.emailRecovery ? "Verify your email address. Check your inbox for a verification link before making an enrollment payment." : "Email verification is not yet available in this preview. The ministry must configure an email provider before production launch.";
    }
    document.getElementById("resend-verification").addEventListener("click", function () {
      API("resendVerification").then(function (r) { document.getElementById("verification-text").textContent = r.message; }).catch(function (err) { document.getElementById("verification-text").textContent = err.message; });
    });
    var staffLink = document.getElementById("staff-link");
    if (["owner", "admin", "editor"].indexOf(me.role) !== -1) staffLink.classList.remove("hidden");
    var profile = document.getElementById("profile-form");
    profile.elements.name.value = me.name; profile.phone.value = me.phone || "";
    document.getElementById("profile-email").textContent = me.email;
    function message(id, text) { var el = document.getElementById(id); el.textContent = text; el.classList.remove("hidden"); }
    profile.addEventListener("submit", function (e) {
      e.preventDefault();
      API("profile", { name: profile.elements.name.value, phone: profile.phone.value }).then(function (r) { document.getElementById("member-name").textContent = r.me.name.split(" ")[0]; message("profile-message", "Your profile has been saved."); }).catch(function (err) { message("profile-message", err.message); });
    });
    document.getElementById("password-form").addEventListener("submit", function (e) {
      e.preventDefault(); var form = e.target;
      if (form.password.value !== form.confirmPassword.value) return message("password-message", "Your passwords do not match.");
      API("changePassword", { currentPassword: form.currentPassword.value, password: form.password.value }).then(function () { form.reset(); message("password-message", "Password updated. Other sessions have been signed out."); }).catch(function (err) { message("password-message", err.message); });
    });
    API("activity").then(function (a) {
      document.getElementById("m-completed").textContent = a.completed.length;
      document.getElementById("my-payments").innerHTML = a.payments.map(function (p) { return '<div class="list-row"><div><strong>₦' + esc((p.amount / 100).toLocaleString()) + '</strong><p class="form-note">' + esc(p.reference) + '</p></div><span class="badge ' + (p.status === "success" ? 'badge-on' : 'badge-off') + '">' + esc(p.status) + '</span></div>'; }).join("") || '<p class="form-note">No online payments yet. Your receipts will appear here.</p>';
      document.getElementById("my-reports").innerHTML = a.reports.map(function (r) { return '<div class="list-row"><div><strong>' + esc(fmtDate(r.date)) + '</strong><p>' + r.people_reached + ' reached · ' + r.salvations + ' salvations · ' + r.follow_ups + ' follow-ups</p></div></div>'; }).join("") || '<p class="form-note">Your signed-in soul-winning reports will appear here. <a href="soulwinning.html">Submit a report</a>.</p>';
    }).catch(function (err) { message("account-message", err.message); });
    var d = latestForToday(data.devotionals);
    var p = latestForToday(data.prayers);

    function snippet(text, max) {
      var s = String(text || "");
      if (s.length <= max) return s;
      return s.slice(0, max).replace(/[\s.,;:!?]+$/, "") + "…";
    }
    document.getElementById("m-devo").innerHTML = d
      ? '<div class="tc-k">Today\u2019s Devotional</div><h3>' + esc(d.topic) + '</h3><p>' + esc(snippet(d.affirmation, 110)) + '</p><a class="btn btn-outline btn-sm" href="devotional.html">Read now</a>'
      : '<div class="tc-k">Today\u2019s Devotional</div><p>Not yet published.</p>';
    document.getElementById("m-prayer").innerHTML = p
      ? '<div class="tc-k">Today\u2019s Prayer</div><h3>' + esc(p.title) + '</h3><p>' + esc((p.points && p.points[0]) || "") + '</p><a class="btn btn-outline btn-sm" href="prayer.html">Enter the altar</a>'
      : '<div class="tc-k">Today\u2019s Prayer</div><p>Not yet published.</p>';

    var mat = document.getElementById("m-material");
    if (me.enrolled) {
      var l = (data.lessons || []).filter(function (x) { return x.day === me.currentDay; })[0];
      mat.innerHTML = '<div class="tc-k">Today\u2019s Material — Day ' + me.currentDay + '</div>' +
        (l ? '<h3>' + esc(l.title) + '</h3><p>' + esc((l.desc || "").slice(0, 110)) + '</p>' : '<h3>Day ' + me.currentDay + '</h3><p>Material coming soon.</p>') +
        '<a class="btn btn-outline btn-sm" href="school.html">Open school</a>';
    } else {
      mat.innerHTML = '<div class="tc-k">Online School</div><h3>Not enrolled yet</h3><p>Enroll in the 120-day Online School of Mentorship — ' + SCHOOL_FEE + '.</p><a class="btn btn-gold btn-sm" href="school.html">Enroll now</a>';
    }

    API("prayerProgress").then(function (pr2) {
      document.getElementById("m-progress").innerHTML =
        '<div class="stat-row">' +
          '<div class="stat"><div class="num' + (me.enrolled ? '' : ' num--status') + '">' + (me.enrolled ? me.currentDay : "Not enrolled") + '</div><div class="lbl">School day / ' + data.schoolDays + '</div></div>' +
          '<div class="stat"><div class="num">' + pr2.total + '</div><div class="lbl">Minutes prayed</div></div>' +
          '<div class="stat"><div class="num' + (me.enrolled ? '' : ' num--status') + '">' + (me.enrolled ? "Active" : "Pending") + '</div><div class="lbl">Enrollment</div></div>' +
        '</div>';
    });
  }

  /* ---------------- Router ---------------- */
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll(".field").forEach(function (field, i) {
      var label = field.querySelector("label"), input = field.querySelector("input,textarea,select");
      if (label && input) { if (!input.id) input.id = "field-" + i; label.htmlFor = input.id; }
    });
    document.addEventListener("submit", function (event) {
      var button = event.target.querySelector("button[type=submit]");
      if (button) { button.disabled = true; setTimeout(function () { button.disabled = false; }, 1800); }
    });
    mountChrome(null);
    var loginShell = document.body.dataset.page === "login" ? bindLoginShell() : null;
    API("bootstrap").then(function (data) {
      SCHOOL_FEE = "₦" + data.feeNaira.toLocaleString("en-NG");
      mountChrome(data.me);
      var page = document.body.dataset.page;
      if (page === "home") initHome(data);
      else if (page === "devotional") initDevotional(data);
      else if (page === "prayer") initPrayer(data);
      else if (page === "school") initSchool(data);
      else if (page === "soulwinning") initSoul(data);
      else if (page === "login") initLogin(data, loginShell);
      else if (page === "member") initMember(data);
    }).catch(function (e) {
      var banner = document.createElement("div");
      banner.className = "status-note container"; banner.setAttribute("role", "alert");
      banner.textContent = "Could not load the platform. " + e.message;
      document.querySelector("header").after(banner);
    });
  });
})();
