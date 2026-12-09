/* ==========================================================================
   质数检查器页面交互
   分解计算在 factor.js 中，这里只负责输入校验与结果渲染。
   ========================================================================== */

(function () {
  "use strict";

  const engine = window.PrimeFactor;
  const form = document.getElementById("factor-form");
  const input = document.getElementById("number-input");
  const methodSelect = document.getElementById("method-select");
  const factorButton = document.getElementById("factor-button");
  const cancelButton = document.getElementById("cancel-button");
  const digitCount = document.getElementById("digit-count");
  const methodHint = document.getElementById("method-hint");
  const errorBox = document.getElementById("input-error");
  const factorStatus = document.getElementById("factor-status");
  const factorResult = document.getElementById("factor-result");
  const numberBadge = document.getElementById("number-badge");
  const phiStatus = document.getElementById("phi-status");
  const phiResult = document.getElementById("phi-result");
  const announcer = document.getElementById("live-announcer");
  const exampleButtons = Array.prototype.slice.call(
    document.querySelectorAll(".example")
  );

  if (!engine) {
    factorStatus.textContent = "分解引擎加载失败，请刷新页面。";
    return;
  }

  const METHOD_HINTS = {
    auto: "自动：先小质数试除，再按数值大小依次尝试费马法、SQUFOF、ρ 法和 ECM。",
    trial: "朴素试除法：从 1009 开始逐个试除到 √n，只适合较小或含小因子的数。",
    fermat: "费马法：把 n 写成 a² − b²；两个因子越接近，收敛越快。",
    rho: "波拉德 ρ 法：用伪随机序列寻找因子，适合中小因子。",
    ecm: "椭圆曲线法（ECM）：在 Montgomery 曲线上做第一阶段计算，适合较大的因子。",
    squfof: "SQUFOF：平方形式分解法，只适合 64 位以内（约 20 位十进制）的整数。",
  };

  const state = {
    running: false,
    token: 0,
    startedAt: 0,
    timer: 0,
    controller: null,
  };

  /* ------------------------------------------------------------------------
     输入处理
     ------------------------------------------------------------------------ */

  function compactText(raw) {
    return raw.replace(/[\s,_]/g, "");
  }

  function countedDigits(raw) {
    const digits = compactText(raw).replace(/\D/g, "");
    return digits.replace(/^0+(?=\d)/, "");
  }

  function updateDigitCount() {
    const length = countedDigits(input.value).length;
    digitCount.textContent = length + " / " + engine.MAX_DIGITS + " 位";
    digitCount.classList.toggle("is-over", length > engine.MAX_DIGITS);
  }

  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = "";
    input.removeAttribute("aria-invalid");
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.focus();
    announcer.textContent = message;
  }

  function parseInput() {
    const compact = compactText(input.value);
    if (!compact) {
      return { error: "请输入一个正整数。" };
    }
    if (!/^[0-9]+$/.test(compact)) {
      return { error: "只能输入数字 0–9。" };
    }
    const normalized = compact.replace(/^0+(?=\d)/, "");
    if (normalized.length > engine.MAX_DIGITS) {
      return {
        error:
          "最多只能输入 " +
          engine.MAX_DIGITS +
          " 位数字，当前为 " +
          normalized.length +
          " 位。",
      };
    }
    const n = BigInt(normalized);
    if (n === 0n) {
      return { error: "0 没有质因数，请输入正整数。" };
    }
    return { n: n, text: normalized };
  }

  /* ------------------------------------------------------------------------
     运行状态
     ------------------------------------------------------------------------ */

  function setControlsRunning(running) {
    state.running = running;
    input.disabled = running;
    methodSelect.disabled = running;
    factorButton.disabled = running;
    factorButton.textContent = running ? "计算中…" : "分解";
    cancelButton.hidden = !running;
    cancelButton.disabled = false;
    cancelButton.textContent = "取消";
    for (let i = 0; i < exampleButtons.length; i++) {
      exampleButtons[i].disabled = running;
    }
  }

  function stopTimer() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = 0;
    }
  }

  function startTimer() {
    stopTimer();
    state.timer = setInterval(function () {
      if (!state.running) {
        return;
      }
      const seconds = (performance.now() - state.startedAt) / 1000;
      factorStatus.textContent =
        "正在计算… 已用时 " +
        seconds.toFixed(1) +
        " 秒（上限 " +
        engine.DEFAULT_BUDGET_MS / 1000 +
        " 秒）";
    }, 250);
  }

  function formatDuration(ms) {
    if (ms < 1000) {
      return Math.max(1, Math.round(ms)) + " 毫秒";
    }
    return (ms / 1000).toFixed(2) + " 秒";
  }

  function sourceLabel(via) {
    if (!via) {
      return "";
    }
    if (via === "prime") {
      return "素性检验";
    }
    return engine.METHOD_LABELS[via] || via;
  }

  function collectSources(result) {
    const seen = new Set();
    const names = [];
    for (let i = 0; i < result.factors.length; i++) {
      const via = result.factors[i].via;
      if (!via || via === "prime" || seen.has(via)) {
        continue;
      }
      seen.add(via);
      names.push(sourceLabel(via));
    }
    return names;
  }

  async function startFactorization(n, text) {
    clearError();
    input.value = text;
    updateDigitCount();

    const token = (state.token += 1);
    setControlsRunning(true);
    state.startedAt = performance.now();
    state.controller = new AbortController();

    numberBadge.hidden = true;
    factorResult.hidden = true;
    factorResult.replaceChildren();
    phiResult.hidden = true;
    phiResult.replaceChildren();

    factorStatus.classList.add("is-running");
    factorStatus.textContent =
      "正在计算… 已用时 0.0 秒（上限 " +
      engine.DEFAULT_BUDGET_MS / 1000 +
      " 秒）";
    phiStatus.classList.remove("is-running");
    phiStatus.textContent = "等待分解完成…";
    announcer.textContent = "正在分解 " + text + "。";
    startTimer();

    try {
      const result = await engine.factorize(n, {
        method: methodSelect.value,
        budgetMs: engine.DEFAULT_BUDGET_MS,
        signal: state.controller.signal,
      });
      if (token === state.token) {
        renderResult(result);
      }
    } catch (error) {
      if (token === state.token) {
        renderError(error);
      }
    } finally {
      if (token === state.token) {
        stopTimer();
        state.controller = null;
        setControlsRunning(false);
      }
    }
  }

  /* ------------------------------------------------------------------------
     渲染
     ------------------------------------------------------------------------ */

  function setBadge(text, variant) {
    numberBadge.textContent = text;
    numberBadge.className = "badge " + variant;
    numberBadge.hidden = false;
  }

  function appendText(parent, text) {
    parent.appendChild(document.createTextNode(text));
  }

  function createFactorTerm(factor) {
    const term = document.createElement("span");
    term.className = "factor-term";
    term.title =
      factor.via === "prime"
        ? "素性检验确认是质数"
        : "由" + sourceLabel(factor.via) + "找到";

    const base = document.createElement("span");
    base.className = "factor-base";
    base.textContent = factor.prime.toString();
    term.appendChild(base);

    if (factor.exponent > 1) {
      const sup = document.createElement("sup");
      sup.textContent = String(factor.exponent);
      term.appendChild(sup);
    }
    return term;
  }

  function createTimes() {
    const times = document.createElement("span");
    times.className = "times";
    times.textContent = " × ";
    return times;
  }

  function createEquation(result) {
    const equation = document.createElement("div");
    equation.className = "equation";
    appendText(equation, result.n.toString() + " = ");

    for (let i = 0; i < result.factors.length; i++) {
      if (i > 0) {
        equation.appendChild(createTimes());
      }
      equation.appendChild(createFactorTerm(result.factors[i]));
    }

    if (!result.complete) {
      if (result.factors.length > 0) {
        equation.appendChild(createTimes());
      }
      const unknown = document.createElement("span");
      unknown.className = "unknown-factor";
      unknown.textContent = "剩余合数";
      unknown.title = result.remaining.toString();
      equation.appendChild(unknown);
    }
    return equation;
  }

  function renderFactors(result) {
    factorResult.replaceChildren();

    if (result.n === 1n) {
      factorResult.hidden = false;
      const note = document.createElement("p");
      note.className = "factor-note";
      note.textContent = "1 既不是质数也不是合数，没有质因数。";
      factorResult.appendChild(note);
      return;
    }

    factorResult.hidden = false;

    if (result.isPrime) {
      const equation = document.createElement("div");
      equation.className = "equation";
      equation.appendChild(createFactorTerm(result.factors[0]));
      factorResult.appendChild(equation);

      const note = document.createElement("p");
      note.className = "factor-note";
      note.textContent = "质数无法再分解，质因数就是它本身。";
      factorResult.appendChild(note);
      return;
    }

    if (!result.complete && result.factors.length === 0) {
      const note = document.createElement("p");
      note.className = "factor-note";
      note.textContent = "尚未找到质因子。";
      factorResult.appendChild(note);
    } else {
      factorResult.appendChild(createEquation(result));
    }

    if (!result.complete) {
      const remaining = document.createElement("p");
      remaining.className = "remaining-line";
      appendText(remaining, "剩余合数：");
      const code = document.createElement("code");
      code.textContent = result.remaining.toString();
      remaining.appendChild(code);
      factorResult.appendChild(remaining);
    }

    const hasExponent = result.factors.some(function (factor) {
      return factor.exponent > 1;
    });
    if (hasExponent) {
      const note = document.createElement("p");
      note.className = "factor-note";
      note.textContent = "上标数字表示该质因数的指数。";
      factorResult.appendChild(note);
    }
  }

  function renderPhi(result) {
    phiResult.replaceChildren();
    phiStatus.classList.remove("is-running");

    if (!result.complete) {
      phiResult.hidden = true;
      phiStatus.textContent =
        result.reason === "cancelled"
          ? "已取消，未计算 φ(n)。"
          : "分解未完成，无法计算 φ(n)。";
      return;
    }

    phiResult.hidden = false;
    const n = result.n;

    if (n === 1n) {
      phiStatus.textContent = "按定义 φ(1) = 1。";
      const equation = document.createElement("div");
      equation.className = "phi-equation";
      appendText(equation, "φ(1) = ");
      const value = document.createElement("strong");
      value.textContent = "1";
      equation.appendChild(value);
      phiResult.appendChild(equation);
      return;
    }

    phiStatus.textContent = "φ(n) 是小于 n 且与 n 互质的正整数个数。";

    const equation = document.createElement("div");
    equation.className = "phi-equation";
    appendText(equation, "φ(" + n.toString() + ") = ");
    const value = document.createElement("strong");
    value.textContent = result.phi.toString();
    equation.appendChild(value);
    phiResult.appendChild(equation);

    const formula = document.createElement("p");
    formula.className = "phi-formula";
    if (result.factors.length <= 6 && n.toString().length <= 24) {
      appendText(formula, n.toString() + " × ");
      for (let i = 0; i < result.factors.length; i++) {
        if (i > 0) {
          appendText(formula, " × ");
        }
        appendText(
          formula,
          "(1 − 1/" + result.factors[i].prime.toString() + ")"
        );
      }
    } else {
      appendText(
        formula,
        "φ(n) = n × ∏(1 − 1/p)，其中 p 取 n 的全部不同质因数。"
      );
    }
    phiResult.appendChild(formula);
  }

  function renderResult(result) {
    factorStatus.classList.remove("is-running");
    stopTimer();

    let sources = [];
    if (result.n !== 1n) {
      sources = collectSources(result);
    }

    if (result.complete) {
      if (result.n === 1n) {
        setBadge("1", "");
        factorStatus.textContent =
          "1 既不是质数也不是合数。用时 " +
          formatDuration(result.elapsedMs) +
          "。";
      } else if (result.isPrime) {
        setBadge("质数", "is-prime");
        factorStatus.textContent =
          "素性检验确认这是一个质数。用时 " +
          formatDuration(result.elapsedMs) +
          "。";
      } else {
        setBadge("合数", "is-composite");
        factorStatus.textContent =
          "分解完成。用时 " +
          formatDuration(result.elapsedMs) +
          (sources.length > 0
            ? "；因子来源：" + sources.join("、")
            : "") +
          "。";
      }
    } else {
      setBadge("未完成", "is-incomplete");
      let prefix;
      if (result.reason === "cancelled") {
        prefix = "已取消，分解未完成。";
      } else if (result.reason === "timeout") {
        prefix =
          "计算超时（" +
          engine.DEFAULT_BUDGET_MS / 1000 +
          " 秒），分解未完成。";
      } else {
        prefix =
          result.method === "auto"
            ? "自动策略未能完成分解。"
            : result.methodLabel + "未能完成分解。";
        if (
          result.method === "squfof" &&
          result.n >= (1n << 64n)
        ) {
          prefix += " SQUFOF 适合 64 位以内的整数，可改用自动或其他算法。";
        }
      }
      const elapsed =
        result.reason === "cancelled"
          ? "用时 " + formatDuration(result.elapsedMs) + "。"
          : "";
      const sourceText =
        sources.length > 0 ? " 已找到因子的来源：" + sources.join("、") + "。" : "";
      factorStatus.textContent = prefix + elapsed + sourceText;
    }

    renderFactors(result);
    renderPhi(result);

    announcer.textContent = factorStatus.textContent;
  }

  function renderError(error) {
    stopTimer();
    factorStatus.classList.remove("is-running");
    factorStatus.textContent = "计算出错：" + (error.message || String(error));
    phiStatus.textContent = "—";
    phiResult.hidden = true;
    factorResult.hidden = true;
    numberBadge.hidden = true;
    announcer.textContent = factorStatus.textContent;
    if (window.console && console.error) {
      console.error(error);
    }
  }

  /* ------------------------------------------------------------------------
     事件
     ------------------------------------------------------------------------ */

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (state.running) {
      return;
    }
    const parsed = parseInput();
    if (parsed.error) {
      showError(parsed.error);
      return;
    }
    startFactorization(parsed.n, parsed.text);
  });

  cancelButton.addEventListener("click", function () {
    if (!state.controller || state.controller.signal.aborted) {
      return;
    }
    state.controller.abort();
    stopTimer();
    cancelButton.disabled = true;
    cancelButton.textContent = "正在取消…";
    factorStatus.textContent = "正在取消…";
  });

  input.addEventListener("input", function () {
    updateDigitCount();
    if (!errorBox.hidden) {
      clearError();
    }
  });

  methodSelect.addEventListener("change", function () {
    methodHint.textContent = METHOD_HINTS[methodSelect.value] || "";
  });

  for (let i = 0; i < exampleButtons.length; i++) {
    exampleButtons[i].addEventListener("click", function () {
      if (state.running) {
        return;
      }
      input.value = this.dataset.value || "";
      updateDigitCount();
      form.requestSubmit();
    });
  }

  methodHint.textContent = METHOD_HINTS[methodSelect.value] || "";
  updateDigitCount();
})();
