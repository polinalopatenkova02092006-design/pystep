/* ===== PyStep — логика приложения =====
   Навигация, проверка ответов, прогресс и сохранение результатов.
   Содержание заданий хранится отдельно — в файле tasks.js. */

(function () {
  "use strict";

  var STORAGE_KEY = "pystep_progress_v1";

  var progress = loadProgress();
  var state = { view: "home", moduleId: null, taskId: null };

  /* ---------- Сохранение прогресса (localStorage) ---------- */

  function loadProgress() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        return {
          solved: p.solved || {},
          attempts: p.attempts || {},
          seeds: p.seeds || {}
        };
      }
    } catch (e) { /* localStorage недоступен — работаем без сохранения */ }
    return { solved: {}, attempts: {}, seeds: {} };
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch (e) { /* приватный режим браузера — прогресс не сохранится */ }
  }

  /* ---------- Утилиты ---------- */

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* Нормализация текстового ответа: регистр и лишние пробелы не важны */
  function normalizeText(s) {
    return String(s)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/\s*([,:[\]])\s*/g, "$1");
  }

  /* Нормализация кода: пробелы, регистр и вид кавычек не важны */
  function normalizeCode(s) {
    return String(s)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/'/g, '"');
  }

  /* Детерминированный генератор случайных чисел по seed —
     чтобы вариант задания не менялся при перезагрузке страницы.
     ИСПРАВЛЕНО (баг №2): строки смешивания были перепутаны — генератор
     выдавал смещённое распределение чисел при разных seed. Восстановлена
     эталонная реализация mulberry32. */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedFor(taskId) {
    if (!(taskId in progress.seeds)) {
      progress.seeds[taskId] = Math.floor(Math.random() * 1000000000);
      saveProgress();
    }
    return progress.seeds[taskId];
  }

  function newSeed(taskId) {
    progress.seeds[taskId] = Math.floor(Math.random() * 1000000000);
    saveProgress();
  }

  /* Сборка данных задания: статические поля либо генерация по seed.
     ИСПРАВЛЕНО: hint и explanation добавлены в базовый набор полей —
     раньше для статических заданий они терялись, и кнопка «Подсказка»
     показывала undefined. */
  function buildTask(task) {
    var data = {
      prompt: task.prompt,
      code: task.code || "",
      question: task.question,
      answer: task.answer,
      hint: task.hint,
      explanation: task.explanation
    };
    if (task.gen) {
      var rnd = mulberry32(seedFor(task.id));
      Object.assign(data, task.gen(rnd));
    }
    return data;
  }

  function checkAnswer(data, value) {
    var a = data.answer;
    if (a.kind === "choice") return Number(value) === a.correct;
    if (a.kind === "number") {
      /* ИСПРАВЛЕНО (баг №3): раньше parseFloat игнорировал всё после числа,
         и ответ вида "18abc" засчитывался как верный. Теперь весь ввод
         должен быть корректным числом (запятая допустима как разделитель). */
      var cleaned = String(value).trim().replace(",", ".");
      if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return false;
      var v = parseFloat(cleaned);
      return Math.abs(v - a.value) < 1e-9;
    }
    if (a.kind === "code") return normalizeCode(value) === normalizeCode(a.value);
    return normalizeText(value) === normalizeText(a.value);
  }

  /* ---------- Отрисовка ---------- */

  var app = document.getElementById("app");

  var TYPE_LABELS = {
    predict: "Предсказание вывода",
    fix: "Поиск ошибки",
    fill: "Восстановление кода",
    modify: "Изменение программы",
    quiz: "Вопрос с вводом ответа"
  };

  function moduleById(id) {
    return MODULES.filter(function (m) { return m.id === id; })[0];
  }

  function tasksOfModule(id) {
    return TASKS.filter(function (t) { return t.module === id; });
  }

  function isSolved(id) { return !!progress.solved[id]; }

  function render() {
    if (state.view === "home") renderHome();
    else if (state.view === "module") renderModule();
    else renderTask();
    updateHeader();
    window.scrollTo(0, 0);
  }

  function updateHeader() {
    var solved = TASKS.filter(function (t) { return isSolved(t.id); }).length;
    document.getElementById("progressFill").style.width = (solved / TASKS.length * 100) + "%";
    document.getElementById("progressLabel").textContent =
      "Решено " + solved + " из " + TASKS.length;
  }

  function renderHome() {
    var html = "";
    html += '<section class="card">';
    html += "<h2>Как устроен курс</h2>";
    html += "<p>Пять модулей — от переменных до функций — и финальное испытание, где встречаются сразу несколько тем. В каждом задании есть проверка ответа, подсказка и подробное объяснение. Прогресс сохраняется в браузере: закройте страницу и вернитесь позже — всё останется на месте.</p>";
    html += "</section>";
    html += '<div class="grid">';
    MODULES.forEach(function (m) {
      var list = tasksOfModule(m.id);
      var done = list.filter(function (t) { return isSolved(t.id); }).length;
      var pct = Math.round(done / list.length * 100);
      html += '<a class="card module-card" href="#" data-module="' + m.id + '">';
      html += '<div class="module-head"><span class="module-icon">' + m.icon + '</span><h3>' + esc(m.title) + "</h3></div>";
      html += '<p class="muted small">' + esc(m.desc) + "</p>";
      html += '<div class="mini-bar"><span style="width:' + pct + '%"></span></div>';
      html += '<span class="muted small">' + done + " из " + list.length + " заданий</span>";
      html += "</a>";
    });
    html += "</div>";
    app.innerHTML = html;

    Array.prototype.forEach.call(app.querySelectorAll("[data-module]"), function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        state.view = "module";
        state.moduleId = Number(a.getAttribute("data-module"));
        state.taskId = null;
        render();
      });
    });
  }

  function renderModule() {
    var m = moduleById(state.moduleId);
    var list = tasksOfModule(m.id);
    var html = "";
    html += '<nav class="crumbs"><a href="#" id="backHome">← Все модули</a></nav>';
    html += "<h2>" + m.icon + " " + esc(m.title) + "</h2>";
    html += '<p class="muted">' + esc(m.desc) + "</p>";
    html += '<div class="task-list">';
    list.forEach(function (t, i) {
      var solvedMark = isSolved(t.id) ? "✓" : String(i + 1);
      html += '<a class="card task-row' + (isSolved(t.id) ? " solved" : "") + '" href="#" data-task="' + t.id + '">';
      html += '<span class="task-num">' + solvedMark + "</span>";
      html += "<div><strong>" + esc(t.title) + "</strong><br>";
      html += '<span class="badge badge-' + t.type + '">' + TYPE_LABELS[t.type] + "</span>";
      if (t.gen) html += '<span class="badge badge-rand">случайные данные</span>';
      html += "</div></a>";
    });
    html += "</div>";
    app.innerHTML = html;

    document.getElementById("backHome").addEventListener("click", function (e) {
      e.preventDefault();
      state.view = "home";
      state.moduleId = null;
      render();
    });
    Array.prototype.forEach.call(app.querySelectorAll("[data-task]"), function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        state.view = "task";
        state.taskId = Number(a.getAttribute("data-task"));
        render();
      });
    });
  }

  function answerInputHtml(data) {
    var a = data.answer;
    if (a.kind === "choice") {
      var h = '<div class="choices">';
      a.options.forEach(function (opt, i) {
        h += '<label class="choice"><input type="radio" name="answer" value="' + i + '"> <span>' + esc(opt) + "</span></label>";
      });
      return h + "</div>";
    }
    return '<input type="text" id="answerInput" class="answer-input" placeholder="Ваш ответ" autocomplete="off">';
  }

  function renderTask() {
    var task = TASKS.filter(function (t) { return t.id === state.taskId; })[0];
    var data = buildTask(task);
    var m = moduleById(task.module);
    var list = tasksOfModule(task.module);
    var idx = list.indexOf(task);

    var html = "";
    html += '<nav class="crumbs"><a href="#" id="backHome">← Модули</a>';
    html += ' <span class="sep">/</span> <a href="#" id="backModule">' + esc(m.title) + "</a>";
    html += ' <span class="sep">/</span> Задание ' + (idx + 1) + " из " + list.length + "</nav>";
    html += '<article class="card task-card">';
    html += '<div><span class="badge badge-' + task.type + '">' + TYPE_LABELS[task.type] + "</span>";
    if (task.gen) html += '<span class="badge badge-rand">случайные данные</span>';
    html += "</div>";
    html += "<h2>" + esc(task.title) + "</h2>";
    html += '<div class="task-prompt">' + task.prompt + "</div>";
    if (data.code) html += '<pre class="code"><code>' + esc(data.code) + "</code></pre>";
    html += '<div class="question">' + data.question + "</div>";
    html += answerInputHtml(data);
    html += '<div class="btn-row">';
    html += '<button id="checkBtn" class="btn btn-primary">Проверить</button>';
    html += '<button id="hintBtn" class="btn">Подсказка</button>';
    if (task.gen) html += '<button id="regenBtn" class="btn">Другой вариант 🎲</button>';
    html += "</div>";
    html += '<div id="hintBox" class="hint hidden"></div>';
    html += '<div id="feedback" class="feedback hidden"></div>';
    if (isSolved(task.id)) {
      html += '<div class="solved-note">✓ Это задание уже решено. Можно пройти его ещё раз.</div>';
    }
    html += "</article>";
    html += '<div class="task-nav">';
    html += idx > 0
      ? '<a class="btn" href="#" data-goto="' + list[idx - 1].id + '">← Предыдущее</a>'
      : "<span></span>";
    html += idx < list.length - 1
      ? '<a class="btn" href="#" data-goto="' + list[idx + 1].id + '">Следующее →</a>'
      : "<span></span>";
    html += "</div>";

    app.innerHTML = html;
    bindTask(task, data);
  }

  function bindTask(task, data) {
    var feedback = document.getElementById("feedback");
    var hintBox = document.getElementById("hintBox");

    document.getElementById("backHome").addEventListener("click", function (e) {
      e.preventDefault();
      state.view = "home";
      state.moduleId = null;
      state.taskId = null;
      render();
    });
    document.getElementById("backModule").addEventListener("click", function (e) {
      e.preventDefault();
      state.view = "module";
      state.taskId = null;
      render();
    });

    function getValue() {
      if (data.answer.kind === "choice") {
        var r = document.querySelector('input[name="answer"]:checked');
        return r ? r.value : null;
      }
      var inp = document.getElementById("answerInput");
      return inp ? inp.value : "";
    }

    function check() {
      var value = getValue();
      if (value === null || String(value).trim() === "") {
        feedback.className = "feedback err";
        feedback.textContent = "Сначала выберите или введите ответ.";
        return;
      }
      progress.attempts[task.id] = (progress.attempts[task.id] || 0) + 1;
      if (checkAnswer(data, value)) {
        progress.solved[task.id] = true;
        saveProgress();
        feedback.className = "feedback ok";
        feedback.innerHTML = "<strong>Верно! 🎉</strong> " + data.explanation;
        document.getElementById("checkBtn").disabled = true;
        updateHeader();
      } else {
        saveProgress();
        feedback.className = "feedback err";
        feedback.innerHTML = "<strong>Пока неверно.</strong> Попробуйте ещё раз — или откройте подсказку.";
      }
    }

    document.getElementById("checkBtn").addEventListener("click", check);
    var inp = document.getElementById("answerInput");
    if (inp) {
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") check();
      });
    }

    document.getElementById("hintBtn").addEventListener("click", function () {
      hintBox.textContent = "💡 " + data.hint;
      hintBox.classList.remove("hidden");
    });

    var regenBtn = document.getElementById("regenBtn");
    if (regenBtn) {
      regenBtn.addEventListener("click", function () {
        newSeed(task.id);
        renderTask();
      });
    }

    Array.prototype.forEach.call(app.querySelectorAll("[data-goto]"), function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        state.taskId = Number(a.getAttribute("data-goto"));
        render();
      });
    });
  }

  /* ---------- Кнопка сброса и запуск ---------- */

  document.getElementById("resetBtn").addEventListener("click", function () {
    if (window.confirm("Сбросить весь прогресс?")) {
      progress = { solved: {}, attempts: {}, seeds: {} };
      saveProgress();
      state.view = "home";
      state.moduleId = null;
      state.taskId = null;
      render();
    }
  });

  render();
})();
