

/* =========================================================
   script.js - Xử lý chức năng website ôn thi trắc nghiệm
   Dữ liệu: data/chuong1.json ... data/chuong6.json

   Cách gắn vào index.html:
     <div id="app"></div>
     <script src="script.js"></script>
   Nút chọn chương (nếu index.html đã có sẵn):
     <button data-chapter="2">BẮT ĐẦU LÀM BÀI</button>
   ========================================================= */
(function () {
  "use strict";

  var TOTAL_CHAPTERS = 6;
  var LETTERS = ["A", "B", "C", "D"];
  // Phương án nhắc tới chữ cái khác ("Cả a và b") thì không được đảo vị trí
  var REFERS_TO_LETTER = /cả\s+[a-d]\s+(và|,)\s*[a-d](?![a-zà-ỹ])/i;

  var app;
  var sessions = {};   // lượt làm đầy đủ của từng chương (giữ khi quay về trang chủ)
  var session = null;  // lượt đang hiển thị (đầy đủ hoặc làm lại câu sai)
  var view = "home";   // home | quiz | result | review
  var hidden = [];     // phần tử trang chủ trong index.html đang bị ẩn
  var loadToken = 0;

  /* ---------- Tiện ích ---------- */
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ^{...} -> số mũ, _{...} -> chỉ số dưới
  function format(s) {
    return escapeHtml(s)
      .replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>")
      .replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>");
  }

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // Xáo trộn và đảm bảo thứ tự khác trước (khi có từ 2 phần tử)
  function reshuffle(list) {
    var out = shuffle(list);
    if (list.length > 1 && out.join() === list.join()) out.push(out.shift());
    return out;
  }

  function isLocked(q) {
    return LETTERS.some(function (k) { return REFERS_TO_LETTER.test(q.answers[k]); });
  }

  /* ---------- Lượt làm bài ---------- */
  function createSession(chapter, questions, isRetry) {
    var s = {
      chapter: chapter,
      all: questions,
      isRetry: !!isRetry,
      byId: {},
      order: [],
      options: {},  // id -> thứ tự khóa gốc đang hiển thị
      chosen: {},   // id -> khóa gốc đã chọn
      index: 0
    };
    questions.forEach(function (q) {
      s.byId[q.id] = q;
      s.order.push(q.id);
      s.options[q.id] = LETTERS.slice();
    });
    return s;
  }

  function stats(s) {
    var r = { total: s.order.length, correct: 0, wrong: 0, wrongIds: [] };
    s.order.forEach(function (id) {
      var c = s.chosen[id];
      if (!c) return;
      if (c === s.byId[id].correctAnswer) r.correct++;
      else { r.wrong++; r.wrongIds.push(id); }
    });
    r.done = r.correct + r.wrong;
    r.blank = r.total - r.done;
    r.percent = r.total ? Math.round((r.correct / r.total) * 1000) / 10 : 0;
    return r;
  }

  // Chữ cái đang hiển thị của một khóa gốc
  function shownLetter(s, id, key) {
    return LETTERS[s.options[id].indexOf(key)];
  }

  /* ---------- Tải dữ liệu ---------- */
  function validate(data) {
    if (!data || !Array.isArray(data.questions) || !data.questions.length) {
      throw new Error("File không có danh sách câu hỏi.");
    }
    var seen = {};
    data.questions.forEach(function (q) {
      var ok = q && q.id != null && !seen[q.id] && q.question && q.answers &&
        LETTERS.every(function (k) { return typeof q.answers[k] === "string"; }) &&
        LETTERS.indexOf(q.correctAnswer) !== -1;
      if (!ok) throw new Error("Câu hỏi không hợp lệ hoặc trùng id: " + (q && q.id));
      seen[q.id] = true;
    });
    return data.questions;
  }

  function openChapter(n) {
    var token = ++loadToken;
    hideHomeContent();
    if (sessions[n]) {
      session = sessions[n];
      return go("quiz");
    }
    view = "loading";
    app.innerHTML = '<p class="loading">Đang tải Chương ' + n + "...</p>";
    fetch("chuong" + n + ".json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("Không tìm thấy file data/chuong" + n + ".json");
        return res.json();
      })
      .then(function (data) {
        if (token !== loadToken) return;
        session = sessions[n] = createSession(n, validate(data), false);
        go("quiz");
      })
      .catch(function (err) {
        if (token !== loadToken) return;
        view = "error";
        var hint = location.protocol === "file:"
          ? "<p>Bạn đang mở file trực tiếp. Hãy chạy bằng Live Server (VS Code) hoặc lệnh <code>python -m http.server</code> rồi mở http://localhost:8000</p>"
          : "";
        app.innerHTML = '<div class="error-box"><h2>Không tải được Chương ' + n + "</h2><p>" +
          escapeHtml(err.message) + "</p>" + hint +
          '<button class="btn" data-action="home">Về trang chủ</button></div>';
      });
  }

  /* ---------- Ẩn / hiện trang chủ ---------- */
  function hideHomeContent() {
    if (hidden.length) return;
    // Ẩn mọi khối nằm cạnh #app (và cạnh các khối cha của nó)
    for (var node = app; node && node !== document.body; node = node.parentElement) {
      Array.prototype.forEach.call(node.parentElement.children, function (el) {
        if (el !== node && !/^(SCRIPT|STYLE|LINK|HEADER|FOOTER)$/.test(el.tagName) && !el.hidden) {
          el.hidden = true;
          el.classList.add("quiz-hidden");
          hidden.push(el);
        }
      });
    }
  }

  function showHome() {
    loadToken++;
    view = "home";
    session = null;
    hidden.forEach(function (el) { el.hidden = false; el.classList.remove("quiz-hidden"); });
    hidden = [];
    // Chỉ tự tạo trang chủ khi index.html chưa có nút data-chapter
    var own = Array.prototype.some.call(document.querySelectorAll("[data-chapter]"), function (el) {
      return !app.contains(el);
    });
    if (own) { app.innerHTML = ""; return; }
    var cards = "";
    for (var i = 1; i <= TOTAL_CHAPTERS; i++) {
      cards += '<div class="chapter-card"><h2>Chương ' + i + "</h2>" +
        '<button class="btn btn-primary" data-chapter="' + i + '">BẮT ĐẦU LÀM BÀI</button></div>';
    }
    app.innerHTML = '<div class="chapter-list">' + cards + "</div>";
  }

  /* ---------- Giao diện ---------- */
  function go(next) {
    view = next;
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    if (view === "quiz") renderQuiz();
    else if (view === "result") renderResult();
    else if (view === "review") renderReview();
  }

  function button(action, label, extraClass, disabled) {
    return '<button type="button" class="btn ' + (extraClass || "") + '" data-action="' + action + '"' +
      (disabled ? " disabled" : "") + ">" + label + "</button>";
  }

  function title() {
    return "Chương " + session.chapter + (session.isRetry ? " - Làm lại câu sai" : "");
  }

  function extrasHtml(q) {
    var html = "";
    if (q.image) {
      html += '<figure class="question-image"><img src="' + escapeHtml(q.image) +
        '" alt="Hình minh họa câu ' + escapeHtml(q.id) + '"></figure>';
    }
    if (q.table) {
      var row = function (cells, tag) {
        return "<tr>" + cells.map(function (c) {
          return "<" + tag + ">" + format(c) + "</" + tag + ">";
        }).join("") + "</tr>";
      };
      html += '<div class="table-wrap"><table class="question-table"><thead>' + row(q.table.headers, "th") +
        "</thead><tbody>" + q.table.rows.map(function (r) { return row(r, "td"); }).join("") +
        "</tbody></table></div>";
    }
    return html;
  }

  function noteHtml(q) {
    return q.reviewNote
      ? '<p class="review-note"><strong>Cần kiểm tra:</strong> ' + format(q.reviewNote) + "</p>"
      : "";
  }

  // reveal = true: hiển thị đáp án đúng (dùng cho cả làm bài và xem lại)
  function optionsHtml(q, reveal, clickable) {
    var chosen = session.chosen[q.id];
    return session.options[q.id].map(function (key, i) {
      var cls = "answer";
      if (reveal && key === q.correctAnswer) cls += " correct";
      if (key === chosen) cls += key === q.correctAnswer ? " selected" : " selected wrong";
      var tag = clickable ? "button" : "div";
      var attrs = clickable
        ? ' type="button" data-answer="' + key + '"' + (chosen ? " disabled" : "")
        : "";
      return "<" + tag + ' class="' + cls + '"' + attrs + '><span class="answer-letter">' + LETTERS[i] +
        '</span><span class="answer-text">' + format(q.answers[key]) + "</span></" + tag + ">";
    }).join("");
  }

  function feedbackHtml(q) {
    var chosen = session.chosen[q.id];
    if (!chosen) return "";
    var html;
    if (chosen === q.correctAnswer) {
      html = '<div class="feedback correct"><strong>CHÍNH XÁC</strong>';
    } else {
      html = '<div class="feedback wrong"><strong>CHƯA CHÍNH XÁC</strong><p>Đáp án đúng: <b>' +
        shownLetter(session, q.id, q.correctAnswer) + ". " + format(q.answers[q.correctAnswer]) + "</b></p>";
    }
    if (q.explanation) html += "<p>" + format(q.explanation) + "</p>";
    return html + "</div>";
  }

  function renderQuiz() {
    var s = session;
    var id = s.order[s.index];
    var q = s.byId[id];
    var r = stats(s);
    var progress = Math.round((r.done / r.total) * 100);

    var nav = s.order.map(function (qid, i) {
      var c = s.chosen[qid];
      var state = !c ? "unanswered" : c === s.byId[qid].correctAnswer ? "correct" : "wrong";
      return '<button type="button" class="nav-item ' + state + (i === s.index ? " current" : "") +
        '" data-goto="' + i + '" aria-label="Câu ' + (i + 1) + '">' + (i + 1) + "</button>";
    }).join("");

    app.innerHTML =
      '<div class="quiz">' +
        '<div class="quiz-header"><h2>' + title() + "</h2>" + button("home", "Trang chủ") + "</div>" +
        '<div class="toolbar">' +
          button("shuffle-questions", "Đảo câu hỏi") +
          button("shuffle-answers", "Đảo đáp án") +
          button("reset", "Reset") +
          button("retry-wrong", "Làm lại câu sai (" + r.wrong + ")", "", !r.wrong) +
          button("result", "Xem kết quả") +
          button("review", "Xem lại đáp án") +
          (s.isRetry ? button("back-full", "Về bài đầy đủ") : "") +
        "</div>" +
        '<div class="progress"><div class="progress-bar" style="width:' + progress + '%"></div></div>' +
        '<p class="progress-text">Đã làm ' + r.done + "/" + r.total + " câu · Đúng " + r.correct +
          " · Sai " + r.wrong + "</p>" +
        '<div class="quiz-body">' +
          '<section class="question-card">' +
            '<p class="question-number">Câu ' + (s.index + 1) + "/" + r.total +
              " (câu gốc " + s.chapter + "." + escapeHtml(q.id) + ")</p>" +
            '<h3 class="question-text">' + format(q.question) + "</h3>" +
            extrasHtml(q) +
            '<div class="answers">' + optionsHtml(q, !!s.chosen[id], true) + "</div>" +
            (isLocked(q) ? '<p class="locked-note">Câu này giữ nguyên thứ tự đáp án vì có phương án nhắc đến chữ cái khác.</p>' : "") +
            '<div aria-live="polite">' + feedbackHtml(q) + (s.chosen[id] ? noteHtml(q) : "") + "</div>" +
            '<div class="question-actions">' +
              button("prev", "CÂU TRƯỚC", "", s.index === 0) +
              button("next", "CÂU TIẾP THEO", "btn-primary", s.index === r.total - 1) +
            "</div>" +
          "</section>" +
          '<aside class="navigator"><h4>Danh sách câu hỏi</h4><div class="nav-grid">' + nav + "</div>" +
            '<ul class="legend"><li class="correct">Đúng</li><li class="wrong">Sai</li>' +
            '<li class="unanswered">Chưa làm</li></ul></aside>' +
        "</div>" +
      "</div>";
  }

  function renderResult() {
    var r = stats(session);
    var item = function (label, value, cls) {
      return '<div class="result-item ' + cls + '"><span>' + label + "</span><strong>" + value + "</strong></div>";
    };
    app.innerHTML =
      '<div class="result"><h2>Kết quả ' + title() + "</h2>" +
        '<div class="result-grid">' +
          item("Tổng số câu", r.total, "total") +
          item("Số câu đúng", r.correct, "correct") +
          item("Số câu sai", r.wrong, "wrong") +
          item("Chưa làm", r.blank, "unanswered") +
          item("Tỷ lệ chính xác", String(r.percent).replace(".", ",") + "%", "percent") +
        "</div><p>Tỷ lệ chính xác = số câu đúng / tổng số câu.</p>" +
        '<div class="toolbar">' +
          button("quiz", "Tiếp tục làm bài", "btn-primary") +
          button("review", "Xem lại đáp án") +
          button("retry-wrong", "Làm lại câu sai (" + r.wrong + ")", "", !r.wrong) +
          button("reset", "Reset") +
          (session.isRetry ? button("back-full", "Về bài đầy đủ") : "") +
          button("home", "Trang chủ") +
        "</div></div>";
  }

  function renderReview() {
    var items = session.order.map(function (id, i) {
      var q = session.byId[id];
      var c = session.chosen[id];
      var state = !c ? "unanswered" : c === q.correctAnswer ? "correct" : "wrong";
      var label = !c ? "Chưa làm" : state === "correct" ? "Đúng" : "Sai";
      return '<article class="review-item ' + state + '">' +
        '<p class="question-number">Câu ' + (i + 1) + " (câu gốc " + session.chapter + "." + escapeHtml(id) +
          ") - " + label + "</p>" +
        '<h3 class="question-text">' + format(q.question) + "</h3>" + extrasHtml(q) +
        '<div class="answers">' + optionsHtml(q, true, false) + "</div>" +
        "<p>Đáp án đúng: <strong>" + shownLetter(session, id, q.correctAnswer) + "</strong></p>" +
        (q.explanation ? "<p>" + format(q.explanation) + "</p>" : "") + noteHtml(q) +
        "</article>";
    }).join("");
    app.innerHTML =
      '<div class="review"><div class="quiz-header"><h2>Xem lại đáp án - ' + title() + "</h2>" +
        button("quiz", "Quay lại làm bài", "btn-primary") + "</div>" + items +
        '<div class="toolbar">' + button("quiz", "Quay lại làm bài", "btn-primary") +
        button("home", "Trang chủ") + "</div></div>";
  }

  /* ---------- Chức năng ---------- */
  function choose(key) {
    var id = session.order[session.index];
    if (session.chosen[id]) return; // mỗi câu chỉ chọn một lần
    session.chosen[id] = key;
    render();
  }

  var actions = {
    home: showHome,
    quiz: function () { go("quiz"); },
    result: function () { go("result"); },
    review: function () { go("review"); },
    prev: function () { if (session.index > 0) { session.index--; render(); } },
    next: function () { if (session.index < session.order.length - 1) { session.index++; render(); } },
    "shuffle-questions": function () {
      session.order = reshuffle(session.order);
      session.index = 0;
      render();
    },
    "shuffle-answers": function () {
      session.order.forEach(function (id) {
        if (!isLocked(session.byId[id])) session.options[id] = reshuffle(session.options[id]);
      });
      render();
    },
    reset: function () {
      var r = stats(session);
      if (r.done && !window.confirm("Xóa toàn bộ câu trả lời của lượt này và làm lại từ đầu?")) return;
      session = createSession(session.chapter, session.all, session.isRetry);
      if (!session.isRetry) sessions[session.chapter] = session;
      go("quiz");
    },
    "retry-wrong": function () {
      var ids = stats(session).wrongIds;
      if (!ids.length) return;
      var list = ids.map(function (id) { return session.byId[id]; });
      session = createSession(session.chapter, list, true);
      go("quiz");
    },
    "back-full": function () {
      session = sessions[session.chapter];
      go("quiz");
    }
  };

  function onClick(e) {
    var el = e.target.closest("[data-chapter], [data-action], [data-answer], [data-goto]");
    if (!el || el.disabled) return;
    if (el.hasAttribute("data-chapter")) {
      var n = Number(el.getAttribute("data-chapter"));
      if (n >= 1 && n <= TOTAL_CHAPTERS) { e.preventDefault(); openChapter(n); }
      return;
    }
    if (!app.contains(el)) return;
    if (el.hasAttribute("data-action")) {
      var fn = actions[el.getAttribute("data-action")];
      if (fn) fn();
    } else if (el.hasAttribute("data-answer")) {
      choose(el.getAttribute("data-answer"));
    } else {
      session.index = Number(el.getAttribute("data-goto"));
      render();
    }
  }

  function onKey(e) {
    if (view !== "quiz" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowLeft") actions.prev();
    else if (e.key === "ArrowRight") actions.next();
  }

  // Kiểu tối thiểu, độ ưu tiên bằng 0 nên style.css của bạn luôn ghi đè được
  function addFallbackStyles() {
    var style = document.createElement("style");
    style.textContent = [
      ":where(.quiz-hidden){display:none!important}",
      ":where(.toolbar,.question-actions,.legend){display:flex;flex-wrap:wrap;gap:8px;padding:0;list-style:none}",
      ":where(.quiz-body){display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:20px;align-items:start}",
      ":where(.nav-grid){display:grid;grid-template-columns:repeat(6,1fr);gap:6px}",
      ":where(.progress){height:10px;background:#e5e7eb;border-radius:5px;overflow:hidden}",
      ":where(.progress-bar){height:100%;background:#2563eb}",
      ":where(.answer){display:flex;gap:10px;width:100%;margin:8px 0;padding:12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#111827;text-align:left;font:inherit}",
      ":where(.answer.correct,.feedback.correct,.nav-item.correct,.legend .correct){background:#dcfce7;border-color:#16a34a;color:#14532d}",
      ":where(.answer.wrong,.feedback.wrong,.nav-item.wrong,.legend .wrong){background:#fee2e2;border-color:#dc2626;color:#7f1d1d}",
      ":where(.nav-item.unanswered,.legend .unanswered){background:#f1f5f9;color:#111827}",
      ":where(.nav-item){padding:8px 0;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer}",
      ":where(.nav-item.current){outline:3px solid #2563eb}",
      ":where(.feedback,.legend li){padding:6px 12px;border-radius:8px}",
      ":where(.review-note){background:#fef9c3;color:#713f12;padding:10px;border-radius:8px}",
      ":where(.question-image img){max-width:100%;background:#fff}",
      ":where(.table-wrap){overflow-x:auto}",
      ":where(.question-table){border-collapse:collapse}",
      ":where(.question-table th,.question-table td){border:1px solid #94a3b8;padding:4px 12px;text-align:center}"
    ].join("\n");
    document.head.insertBefore(style, document.head.firstChild);
  }

  function init() {
    app = document.getElementById("app");
    if (!app) {
      app = document.createElement("div");
      app.id = "app";
      (document.querySelector("main") || document.body).appendChild(app);
    }
    addFallbackStyles();
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    showHome();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
