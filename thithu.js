/* =========================================================
   thithu.js - THI THỬ TỔNG HỢP 60 CÂU
   Vị trí: thư mục gốc (cùng cấp index.html, script.js)
   Dữ liệu: chỉ ĐỌC chuong1.json ... chuong6.json
   Gắn vào index.html, ngay SAU script.js:
     <script src="thithu.js"></script>
   Không phụ thuộc và không thay đổi script.js.
   ========================================================= */
(function () {
  "use strict";

  var TOTAL_CHAPTERS = 6;
  var EXAM_SIZE = 60;
  var EXAM_SECONDS = 60 * 60;
  var LETTERS = ["A", "B", "C", "D"];
  // Câu hỏi nhắc tới hình/bảng: nếu dữ liệu không có image/table thì không đưa vào đề
  var NEEDS_FIGURE = /hình vẽ|hình sau|hình dưới|sơ đồ dưới|sơ đồ sau|bảng dưới|bảng sau/i;

  var pool = null;   // ngân hàng câu hỏi đã tải
  var exam = null;   // lượt thi hiện tại
  var timerId = null;
  var loading = false;
  var root, homeView, startButton, homeMessage;

  /* ---------- Tiện ích ---------- */
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // Cùng quy ước với script.js: ^{...} là số mũ, _{...} là chỉ số dưới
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

  function byId(id) { return document.getElementById(id); }

  /* ---------- Tải và kiểm tra dữ liệu ---------- */
  function isValid(q) {
    return !!q && q.id != null && typeof q.question === "string" && q.question.trim() !== "" &&
      !!q.answers && LETTERS.every(function (k) { return typeof q.answers[k] === "string"; }) &&
      LETTERS.indexOf(q.correctAnswer) !== -1;
  }

  function loadChapter(n) {
    var file = "chuong" + n + ".json";
    return fetch(file, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("Không tải được " + file + " (mã " + res.status + ")");
      return res.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data.questions)) {
        throw new Error(file + " không có danh sách \"questions\"");
      }
      return { chapter: n, questions: data.questions };
    }).catch(function (err) {
      if (err instanceof SyntaxError) throw new Error(file + " sai cú pháp JSON");
      throw err;
    });
  }

  // Gộp 6 chương, bỏ câu lỗi, câu thiếu hình và câu trùng hoàn toàn
  function buildPool(chapters) {
    var result = { list: [], invalid: [], noFigure: [], duplicate: [] };
    var seen = Object.create(null);
    chapters.forEach(function (c) {
      c.questions.forEach(function (q) {
        var code = c.chapter + "." + (q && q.id);
        if (!isValid(q)) { result.invalid.push(code); return; }
        if (!q.image && !q.table && NEEDS_FIGURE.test(q.question)) { result.noFigure.push(code); return; }
        var key = JSON.stringify([
          q.question.trim().toLowerCase(),
          LETTERS.map(function (k) { return q.answers[k].trim().toLowerCase(); }).sort(),
          q.image || "", q.table || "", q.context || ""
        ]);
        if (seen[key] || seen[code]) { result.duplicate.push(code); return; }
        seen[key] = seen[code] = true;
        result.list.push({ chapter: c.chapter, code: code, data: q });
      });
    });
    return result;
  }

  function loadPool() {
    if (pool) return Promise.resolve(pool);
    var jobs = [];
    for (var n = 1; n <= TOTAL_CHAPTERS; n++) jobs.push(loadChapter(n));
    return Promise.all(jobs).then(function (chapters) {
      var result = buildPool(chapters);
      if (result.invalid.length) console.warn("Câu không hợp lệ, đã bỏ qua:", result.invalid);
      if (result.noFigure.length) console.warn("Câu thiếu hình, đã bỏ qua:", result.noFigure);
      pool = result;
      return pool;
    });
  }

  // Mỗi chương có ít nhất 1 câu, phần còn lại lấy ngẫu nhiên từ toàn bộ ngân hàng
  function pickQuestions(list) {
    var mixed = shuffle(list);
    var taken = {};
    var first = [], rest = [];
    mixed.forEach(function (q) {
      if (!taken[q.chapter]) { taken[q.chapter] = true; first.push(q); }
      else rest.push(q);
    });
    return shuffle(first.concat(rest.slice(0, EXAM_SIZE - first.length)));
  }

  /* ---------- Bắt đầu / kết thúc ---------- */
  function showMessage(text) {
    homeMessage.textContent = text || "";
    homeMessage.classList.toggle("hidden", !text);
  }

  function start() {
    if (loading) return;
    loading = true;
    startButton.disabled = true;
    startButton.textContent = "Đang tạo đề...";
    showMessage("");
    loadPool().then(function (p) {
      if (p.list.length < EXAM_SIZE) {
        var detail = "Không đủ câu hỏi để tạo đề: cần " + EXAM_SIZE + " câu nhưng chỉ có " +
          p.list.length + " câu dùng được (bỏ qua " + p.invalid.length + " câu lỗi, " +
          p.noFigure.length + " câu thiếu hình, " + p.duplicate.length + " câu trùng).";
        goHome();
        showMessage(detail);
        return;
      }
      newExam();
    }).catch(function (err) {
      goHome();
      showMessage("Không tạo được đề thi. " + err.message + ". Hãy kiểm tra kết nối và thử lại.");
    }).then(function () {
      loading = false;
      startButton.disabled = false;
      startButton.textContent = "BẮT ĐẦU THI";
    });
  }

  function newExam() {
    stopTimer();
    exam = {
      questions: pickQuestions(pool.list),
      chosen: {},      // vị trí câu -> "A" | "B" | "C" | "D"
      index: 0,
      deadline: Date.now() + EXAM_SECONDS * 1000,
      submitted: false,
      timeUp: false,
      filter: "all"
    };
    homeView.classList.add("hidden");
    root.classList.remove("hidden");
    renderExam();
    timerId = window.setInterval(tick, 500);
    window.scrollTo(0, 0);
  }

  function stopTimer() {
    if (timerId !== null) window.clearInterval(timerId);
    timerId = null;
  }

  function secondsLeft() {
    return Math.max(0, Math.ceil((exam.deadline - Date.now()) / 1000));
  }

  function clock(seconds) {
    var m = Math.floor(seconds / 60), s = seconds % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  // Tính theo mốc giờ kết thúc nên không bị lệch khi chuyển tab hoặc khóa màn hình
  function tick() {
    if (!exam || exam.submitted) return;
    var left = secondsLeft();
    var el = byId("ex-timer");
    el.textContent = "⏱ " + clock(left);
    el.classList.toggle("ex-urgent", left <= 300);
    if (!left) finish(true);
  }

  function finish(timeUp) {
    if (!exam || exam.submitted) return;
    // Hết giờ trong lúc hộp xác nhận đang mở
    exam.timeUp = timeUp || secondsLeft() === 0;
    exam.used = EXAM_SECONDS - secondsLeft();
    exam.submitted = true;
    stopTimer();
    renderResult();
    window.scrollTo(0, 0);
  }

  function submit() {
    var blank = exam.questions.length - Object.keys(exam.chosen).length;
    var text = blank
      ? "Bạn còn " + blank + " câu chưa trả lời. Vẫn nộp bài?"
      : "Bạn chắc chắn muốn nộp bài?";
    if (window.confirm(text)) finish(false);
  }

  function goHome() {
    stopTimer();
    exam = null;
    root.classList.add("hidden");
    root.innerHTML = "";
    homeView.classList.remove("hidden");
    window.scrollTo(0, 0);
  }

  function leave() {
    if (exam && !exam.submitted &&
        !window.confirm("Bài thi đang làm sẽ bị hủy. Về trang chủ?")) return;
    goHome();
  }

  /* ---------- Giao diện làm bài ---------- */
  // Ảnh trong JSON ghi "data/...": nếu không có thì thử cùng tên ở thư mục gốc
  function extrasHtml(q) {
    var html = "";
    if (q.context) html += '<pre class="q-context">' + format(q.context) + "</pre>";
    if (q.image) {
      html += '<img class="q-image" data-ex-image src="' + escapeHtml(q.image) +
        '" alt="Hình minh họa của câu hỏi">';
    }
    if (q.table) {
      var row = function (cells, tag) {
        return "<tr>" + cells.map(function (c) {
          return "<" + tag + ">" + format(c) + "</" + tag + ">";
        }).join("") + "</tr>";
      };
      html += '<div class="ex-table-wrap"><table class="ex-table"><thead>' +
        row(q.table.headers, "th") + "</thead><tbody>" +
        q.table.rows.map(function (r) { return row(r, "td"); }).join("") +
        "</tbody></table></div>";
    }
    return html;
  }

  function onImageError(e) {
    var img = e.target;
    if (!img.hasAttribute || !img.hasAttribute("data-ex-image")) return;
    var src = img.getAttribute("src");
    var base = src.split("/").pop();
    if (base !== src) img.setAttribute("src", base);
    else img.alt = "Không tải được hình " + base;
  }

  function paletteHtml() {
    return exam.questions.map(function (item, i) {
      return '<button type="button" class="pal-btn" data-ex-goto="' + i + '">' + (i + 1) + "</button>";
    }).join("");
  }

  function renderExam() {
    root.innerHTML =
      '<header class="topbar">' +
        '<button type="button" class="btn btn-ghost" data-ex="home">← Trang chủ</button>' +
        '<div class="topbar-title"><span>Thi thử tổng hợp</span></div>' +
        '<span id="ex-timer" class="ex-timer" role="timer">⏱ ' + clock(EXAM_SECONDS) + "</span>" +
        '<div class="topbar-progress"><div class="progress-text">' +
          '<span id="ex-progress-text"></span><b id="ex-progress-pct"></b></div>' +
          '<div class="progress"><div id="ex-progress-bar" class="progress-bar"></div></div></div>' +
      "</header>" +
      '<div class="quiz-layout">' +
        '<main class="quiz-main">' +
          '<article id="ex-card" class="card question-card"></article>' +
          '<div class="nav-buttons">' +
            '<button type="button" id="ex-prev" class="btn" data-ex="prev">← Câu trước</button>' +
            '<span class="hint">Phím tắt: A–D hoặc 1–4 để chọn, ← → để chuyển câu</span>' +
            '<button type="button" id="ex-next" class="btn btn-primary" data-ex="next">Câu tiếp theo →</button>' +
          "</div>" +
        "</main>" +
        '<aside class="quiz-side">' +
          '<section class="card"><h3 class="side-title">Danh sách câu hỏi</h3>' +
            '<div class="palette">' + paletteHtml() + "</div>" +
            '<ul class="legend"><li><i class="dot ex-dot-done"></i>Đã chọn</li>' +
              '<li><i class="dot s-todo"></i>Chưa làm</li></ul></section>' +
          '<section class="card"><button type="button" class="btn btn-primary btn-block" data-ex="submit">NỘP BÀI</button></section>' +
        "</aside>" +
      "</div>";
    renderQuestion();
    tick();
  }

  function renderQuestion() {
    var i = exam.index;
    var item = exam.questions[i];
    var q = item.data;
    byId("ex-card").innerHTML =
      '<div class="q-head"><span class="q-number">Câu ' + (i + 1) + "/" + exam.questions.length + "</span>" +
        '<span class="q-id">Chương ' + item.chapter + " · câu " + escapeHtml(item.code) + "</span></div>" +
      '<h2 class="q-text">' + format(q.question) + "</h2>" + extrasHtml(q) +
      '<div class="options">' + LETTERS.map(function (k) {
        var on = exam.chosen[i] === k;
        return '<button type="button" class="option' + (on ? " is-chosen" : "") + '" data-ex-answer="' + k +
          '" aria-pressed="' + on + '"><span class="opt-letter">' + k + '</span><span class="opt-text">' +
          format(q.answers[k]) + "</span></button>";
      }).join("") + "</div>";
    byId("ex-prev").disabled = i === 0;
    byId("ex-next").disabled = i === exam.questions.length - 1;
    updateProgress();
  }

  function updateProgress() {
    var done = Object.keys(exam.chosen).length;
    var total = exam.questions.length;
    var pct = Math.round((done / total) * 100);
    byId("ex-progress-text").textContent = "Đã làm " + done + "/" + total + " câu";
    byId("ex-progress-pct").textContent = pct + "%";
    byId("ex-progress-bar").style.width = pct + "%";
    Array.prototype.forEach.call(root.querySelectorAll("[data-ex-goto]"), function (b, i) {
      var answered = !!exam.chosen[i];
      b.classList.toggle("ex-done", answered);
      b.classList.toggle("current", i === exam.index);
      b.setAttribute("aria-label", "Câu " + (i + 1) + (answered ? ", đã chọn" : ", chưa làm"));
    });
  }

  function goTo(i) {
    if (i < 0 || i >= exam.questions.length) return;
    exam.index = i;
    renderQuestion();
  }

  function choose(key) {
    if (secondsLeft() === 0) return finish(true);
    exam.chosen[exam.index] = key; // được đổi đáp án cho đến khi nộp bài
    renderQuestion();
    var button = root.querySelector('[data-ex-answer="' + key + '"]');
    if (button) button.focus({ preventScroll: true });
  }

  /* ---------- Kết quả và xem lại ---------- */
  function stateOf(i) {
    var c = exam.chosen[i];
    if (!c) return "todo";
    return c === exam.questions[i].data.correctAnswer ? "correct" : "wrong";
  }

  function countStates() {
    var r = { correct: 0, wrong: 0, todo: 0 };
    exam.questions.forEach(function (_, i) { r[stateOf(i)]++; });
    return r;
  }

  function reviewItemHtml(item, i) {
    var q = item.data;
    var state = stateOf(i);
    var cls = state === "todo" ? "" : "s-" + state;
    var label = state === "correct" ? "Đúng" : state === "wrong" ? "Sai" : "Chưa trả lời";
    var picked = exam.chosen[i];
    var options = LETTERS.map(function (k) {
      var c = "rv-opt", tag = "";
      if (k === q.correctAnswer) { c += " is-answer"; tag = k === picked ? "✓ Bạn chọn đúng" : "✓ Đáp án đúng"; }
      else if (k === picked) { c += " is-picked-wrong"; tag = "✗ Bạn chọn"; }
      return '<div class="' + c + '"><b>' + k + ".</b><span>" + format(q.answers[k]) + "</span>" +
        (tag ? '<span class="rv-tag">' + tag + "</span>" : "") + "</div>";
    }).join("");
    return '<article id="ex-review-' + i + '" class="card review-item ' + cls + '" data-state="' + state + '">' +
      '<div class="rv-head"><b>Câu ' + (i + 1) + "</b><span>Chương " + item.chapter + " · câu " +
        escapeHtml(item.code) + '</span><span class="chip ' + cls + '">' + label + "</span></div>" +
      '<p class="rv-q">' + format(q.question) + "</p>" + extrasHtml(q) + options +
      (q.explanation ? '<p class="muted"><strong>Giải thích:</strong> ' + format(q.explanation) + "</p>" : "") +
      (q.reviewNote ? '<p class="flag"><strong>Cần kiểm tra:</strong> ' + format(q.reviewNote) + "</p>" : "") +
      "</article>";
  }

  function renderResult() {
    var r = countStates();
    var total = exam.questions.length;
    var score = (r.correct / EXAM_SIZE * 10).toFixed(2).replace(".", ",");
    var box = function (value, label, cls) {
      return '<div class="rg ' + cls + '"><b>' + value + "</b><span>" + label + "</span></div>";
    };
    var actions =
      '<div class="modal-actions">' +
        '<button type="button" class="btn" data-ex="home">VỀ TRANG CHỦ</button>' +
        '<button type="button" class="btn btn-primary" data-ex="new">LÀM ĐỀ MỚI</button></div>';

    root.innerHTML =
      '<div class="review-list">' +
        '<section class="card">' +
          "<h2>Kết quả thi thử tổng hợp</h2>" +
          (exam.timeUp ? '<p class="notice">Đã hết 60 phút, bài thi được nộp tự động.</p>' : "") +
          '<p class="ex-score"><b>' + score + "</b> / 10 điểm</p>" +
          '<p class="muted">Điểm = ' + r.correct + " / " + EXAM_SIZE + " × 10 · Thời gian làm bài " +
            clock(exam.used) + "</p>" +
          '<div class="result-grid">' +
            box(total, "Tổng số câu", "") +
            box(r.correct, "Câu đúng", "rg-correct") +
            box(r.wrong, "Câu sai", "rg-wrong") +
            box(r.todo, "Chưa trả lời", "rg-todo") +
          "</div>" + actions +
        "</section>" +
        '<section class="card"><h3 class="side-title">Bấm vào số câu để xem lại</h3>' +
          '<div class="palette ex-result-palette">' + exam.questions.map(function (_, i) {
            var s = stateOf(i);
            return '<button type="button" class="pal-btn' + (s === "todo" ? "" : " s-" + s) +
              '" data-ex-jump="' + i + '" aria-label="Câu ' + (i + 1) + '">' + (i + 1) + "</button>";
          }).join("") + "</div>" +
          '<ul class="legend"><li><i class="dot s-correct"></i>Đúng</li><li><i class="dot s-wrong"></i>Sai</li>' +
            '<li><i class="dot s-todo"></i>Chưa trả lời</li></ul></section>' +
        '<label class="filter">Hiển thị <select id="ex-filter">' +
          '<option value="all">Tất cả câu</option><option value="wrong">Câu sai</option>' +
          '<option value="correct">Câu đúng</option><option value="todo">Chưa trả lời</option></select></label>' +
        '<p id="ex-empty" class="muted empty hidden">Không có câu nào trong mục này.</p>' +
        exam.questions.map(reviewItemHtml).join("") + actions +
      "</div>";
  }

  function applyFilter(value) {
    var shown = 0;
    exam.filter = value;
    Array.prototype.forEach.call(root.querySelectorAll("[data-state]"), function (el) {
      var visible = value === "all" || el.getAttribute("data-state") === value;
      el.classList.toggle("hidden", !visible);
      if (visible) shown++;
    });
    byId("ex-empty").classList.toggle("hidden", shown > 0);
  }

  function jumpTo(i) {
    var el = byId("ex-review-" + i);
    if (el.classList.contains("hidden")) {
      byId("ex-filter").value = "all";
      applyFilter("all");
    }
    el.scrollIntoView({ block: "start" });
  }

  /* ---------- Sự kiện ---------- */
  function onClick(e) {
    var el = e.target.closest("button");
    if (!el || el.disabled || !exam) return;
    if (el.hasAttribute("data-ex-answer")) return choose(el.getAttribute("data-ex-answer"));
    if (el.hasAttribute("data-ex-goto")) return goTo(Number(el.getAttribute("data-ex-goto")));
    if (el.hasAttribute("data-ex-jump")) return jumpTo(Number(el.getAttribute("data-ex-jump")));
    var action = el.getAttribute("data-ex");
    if (action === "prev") goTo(exam.index - 1);
    else if (action === "next") goTo(exam.index + 1);
    else if (action === "submit") submit();
    else if (action === "home") leave();
    else if (action === "new") newExam();
  }

  function onKey(e) {
    if (!exam || exam.submitted || e.ctrlKey || e.metaKey || e.altKey) return;
    var key = e.key.toUpperCase();
    var number = "1234".indexOf(key);
    if (key === "ARROWLEFT") { e.preventDefault(); goTo(exam.index - 1); }
    else if (key === "ARROWRIGHT") { e.preventDefault(); goTo(exam.index + 1); }
    else if (LETTERS.indexOf(key) !== -1) choose(key);
    else if (key.length === 1 && number !== -1) choose(LETTERS[number]);
  }

  /* ---------- Khởi tạo ---------- */
  // Chỉ bổ sung kiểu cho phần mới; mọi tên class riêng đều bắt đầu bằng "ex-"
  function addStyles() {
    var style = document.createElement("style");
    style.textContent = [
      ".ex-home{margin-top:28px}",
      ".ex-home h3{min-height:0}",
      ".ex-home .btn{align-self:flex-start}",
      ".ex-home .notice{margin:12px 0 0}",
      ".ex-timer{font-family:var(--mono);font-size:20px;font-weight:600;color:var(--teal);white-space:nowrap}",
      ".ex-timer.ex-urgent{color:var(--bad)}",
      ".pal-btn.ex-done{background:var(--teal);color:#fff}",
      ".pal-btn.ex-done.current{outline-color:var(--amber)}",
      ".dot.ex-dot-done{background:var(--teal)}",
      ".ex-table-wrap{overflow-x:auto;margin:0 0 18px}",
      ".ex-table{border-collapse:collapse;font-family:var(--mono);font-size:14px}",
      ".ex-table th,.ex-table td{border:1px solid var(--line);padding:5px 12px;text-align:center}",
      ".ex-score{margin:8px 0 0;font-size:20px}",
      ".ex-score b{font-family:var(--mono);font-size:52px;color:var(--teal)}",
      ".ex-result-palette{grid-template-columns:repeat(auto-fill,minmax(40px,1fr))}",
      "#exam-view .review-item{scroll-margin-top:12px;overflow-wrap:anywhere}",
      "#exam-view .opt-text{min-width:0;overflow-wrap:anywhere}"
    ].join("\n");
    document.head.appendChild(style);
  }

  function init() {
    homeView = byId("home-view");
    var container = homeView && homeView.querySelector("main");
    if (!container) return console.error("thithu.js: không tìm thấy #home-view trong index.html");
    addStyles();

    var card = document.createElement("section");
    card.className = "chapter-card ready ex-home";
    card.innerHTML =
      '<div class="chapter-no">60</div><h3>THI THỬ TỔNG HỢP</h3>' +
      '<p class="chapter-meta">60 câu ngẫu nhiên từ cả 6 chương · Thời gian 60 phút · Thang điểm 10</p>' +
      '<button type="button" class="btn btn-primary">BẮT ĐẦU THI</button>' +
      '<p class="notice hidden" role="alert"></p>';
    // Đặt cạnh danh sách chương để script.js tự ẩn mục này khi đang làm bài từng chương
    container.appendChild(card);
    startButton = card.querySelector("button");
    homeMessage = card.querySelector(".notice");
    startButton.addEventListener("click", start);

    root = document.createElement("section");
    root.id = "exam-view";
    root.className = "view hidden";
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    root.addEventListener("change", function (e) {
      if (e.target.id === "ex-filter") applyFilter(e.target.value);
    });
    root.addEventListener("error", onImageError, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", function (e) {
      if (exam && !exam.submitted) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  // script.js tạo #app ở DOMContentLoaded; file này nạp sau nên chạy sau
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
