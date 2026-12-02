/* Remote app ad placement editor. No ad tags are executed in this console. */
(function (root, factory) {
  const library = factory();
  if (typeof module === "object" && module.exports) module.exports = library;
  if (root) root.MerokdamAdPlacements = library;
})(typeof window === "undefined" ? null : window, function () {
  "use strict";
  const UNIT = /^\/[0-9]{1,20}(?:\/[A-Za-z0-9_.-]+)+$/;
  const VERSION =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const LABELS = { video: "영상용", native: "네이티브", banner: "배너" };
  const PLACEMENTS = { generating: "일기 작성 화면", feed: "피드" };
  const object = (value) =>
    value && typeof value === "object" && !Array.isArray(value);
  function allowKeys(value, keys) {
    if (Object.keys(value).some((key) => !keys.includes(key))) {
      throw new Error("광고 설정 항목을 확인해 주세요.");
    }
  }
  function parseConfig(value) {
    if (!object(value) || value.schema_version !== 1) {
      throw new Error("지원하지 않는 광고 설정입니다.");
    }
    allowKeys(value, ["schema_version", "revision", "generating", "feed"]);
    if (
      value.revision !== undefined &&
      (typeof value.revision !== "string" || !VERSION.test(value.revision))
    ) throw new Error("설정 변경번호를 확인해 주세요.");
    const placement = (raw) => {
      if (!object(raw)) throw new Error("지면 설정을 확인해 주세요.");
      allowKeys(raw, ["enabled", "passback", "steps"]);
      if (
        typeof raw.enabled !== "boolean" || typeof raw.passback !== "boolean" ||
        !Array.isArray(raw.steps) || raw.steps.length > 3 ||
        raw.enabled && !raw.steps.length
      ) throw new Error("활성 지면에는 호출 단계를 1~3개 설정해 주세요.");
      const steps = raw.steps.map((step) => {
        if (!object(step)) throw new Error("호출 단계를 확인해 주세요.");
        allowKeys(step, ["format", "ad_units", "timeout_ms"]);
        if (
          !Object.hasOwn(LABELS, step.format) || typeof step.format !== "string"
        ) throw new Error("지원하는 광고 형식을 선택해 주세요.");
        if (
          !Array.isArray(step.ad_units) || !step.ad_units.length ||
          step.ad_units.length > 50 || step.ad_units.some((unit) =>
            typeof unit !== "string" || unit.length > 240 || !UNIT.test(unit)
          )
        ) {
          throw new Error(
            "광고 단위는 /네트워크/경로 형식으로 1~50개 입력해 주세요.",
          );
        }
        if (
          !Number.isInteger(step.timeout_ms) || step.timeout_ms < 1000 ||
          step.timeout_ms > 12000
        ) {
          throw new Error("단계별 대기시간은 1~12초로 설정해 주세요.");
        }
        return {
          format: step.format,
          ad_units: [...step.ad_units],
          timeout_ms: step.timeout_ms,
        };
      });
      if (steps.reduce((sum, step) => sum + step.timeout_ms, 0) > 12000) {
        throw new Error("지면별 전체 대기시간은 12초 이내로 설정해 주세요.");
      }
      return { enabled: raw.enabled, passback: raw.passback, steps };
    };
    const namedPlacement = (key) => {
      try { return placement(value[key]); }
      catch (error) {
        error.placement = key;
        error.message = PLACEMENTS[key] + " · " + error.message;
        throw error;
      }
    };
    return {
      schema_version: 1,
      ...(value.revision === undefined ? {} : { revision: value.revision }),
      generating: namedPlacement("generating"),
      feed: namedPlacement("feed"),
    };
  }
  // Avoid binary floating point drift when a valid 1001ms setting is edited.
  function millisFromSeconds(value) {
    const parts = /^([0-9]+)(?:\.([0-9]{1,3}))?$/.exec(value.trim());
    return parts
      ? Number(parts[1]) * 1000 + Number((parts[2] || "").padEnd(3, "0"))
      : NaN;
  }
  function mount(root, options) {
    if (!root) throw new Error("광고 편집기 영역이 없습니다.");
    const doc = root.ownerDocument;
    let loaded = false,
      busy = false,
      dirty = false,
      disposed = false,
      revision = null;
    let selected = "generating";
    const edited = new Set();
    root.innerHTML = `
      <div class="placement-switch" role="group" aria-label="광고 지면 선택">
        <button type="button" data-select-placement="generating" aria-pressed="true">일기 작성 화면</button>
        <button type="button" data-select-placement="feed" aria-pressed="false">피드</button>
      </div>
      <div class="card placement-card">
        <div data-fields></div>
        <details class="placement-details"><summary>적용 시점 · 변경번호 · 초기화</summary>
          <p>지원 앱이 설정을 다시 읽은 뒤 다음 광고 요청부터 적용됩니다. 영상용 형식의 재고·소재·가격은 GAM 설정과 수요에 따라 달라집니다.</p>
          <p data-version class="mono"></p>
          <button type="button" class="danger" data-reset>두 지면을 기존 단위로 초기화</button>
        </details>
      </div>
      <div class="placement-savebar">
        <div><strong data-save-scope>두 지면 함께 저장</strong>
          <p data-status role="status" aria-live="polite">광고 설정 조회 대기 중</p></div>
        <div class="placement-actions"><button type="button" class="ghost" data-reload>다시 불러오기</button>
          <button type="button" class="pri" data-save>변경 저장</button></div>
      </div>`;
    const fields = root.querySelector("[data-fields]"),
      status = root.querySelector("[data-status]"),
      versionLabel = root.querySelector("[data-version]");
    const element = (tag, text, className) => {
      const node = doc.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const state = (text, bad = false) => {
      if (disposed) return;
      status.textContent = text;
      status.setAttribute("role", bad ? "alert" : "status");
    };
    function controls() {
      root.querySelectorAll("button,input,select,textarea").forEach((node) =>
        node.disabled = busy || !loaded
      );
      root.querySelector("[data-reload]").disabled = busy;
      root.querySelector("[data-save]").disabled = busy || !loaded || !dirty;
      for (const group of fields.querySelectorAll("[data-placement]")) {
        const rows = group.querySelectorAll("[data-step]");
        group.querySelector("[data-add]").disabled = busy || rows.length >= 3;
        rows.forEach((row, i) => {
          row.querySelector("[data-up]").disabled = busy || i === 0;
          row.querySelector("[data-down]").disabled = busy ||
            i === rows.length - 1;
        });
      }
    }
    function collect() {
      const result = { schema_version: 1 };
      for (const key of Object.keys(PLACEMENTS)) {
        const group = fields.querySelector('[data-placement="' + key + '"]');
        result[key] = {
          enabled: group.querySelector("[data-enabled]").checked,
          passback: group.querySelector("[data-passback]").checked,
          steps: [...group.querySelectorAll("[data-step]")].map((row) => ({
            format: row.querySelector("[data-format]").value,
            ad_units: row.querySelector("[data-units]").value.split(/\r?\n/)
              .map((s) => s.trim()).filter(Boolean),
            timeout_ms: millisFromSeconds(
              row.querySelector("[data-timeout]").value,
            ),
          })),
        };
      }
      return result;
    }
    function preview() {
      if (!loaded) return;
      const config = collect();
      for (const key of Object.keys(PLACEMENTS)) {
        const panel = fields.querySelector('[data-placement="' + key + '"]');
        const group = config[key];
        const visible = key === selected;
        panel.hidden = !visible;
        const tab = root.querySelector('[data-select-placement="' + key + '"]');
        tab.setAttribute("aria-pressed", String(visible));
        tab.classList.toggle("edited", edited.has(key));
        const summary = panel.querySelector("[data-preview]");
        const waits = group.steps.map(s => s.timeout_ms);
        const total = waits.reduce((sum, ms) => sum + ms, 0);
        panel.querySelector("[data-total]").textContent = Number.isFinite(total)
          ? "설정한 대기시간 합계 " + total / 1000 + "초 / 12초" : "대기시간을 확인해 주세요.";
        const calls = group.passback ? group.steps : group.steps.slice(0, 1);
        const order = !group.enabled ? "광고 사용 꺼짐" : calls.length ? calls.map((s, i) =>
          (i + 1) + "순위 " + LABELS[s.format] + " · " +
          (Number.isFinite(s.timeout_ms) ? s.timeout_ms / 1000 + "초" : "시간 확인")
        ).join(" → ") : "호출 단계 없음";
        summary.textContent = order + (group.enabled && !group.passback ? " · 첫 단계만 호출" : "");
      }
      root.querySelector("[data-save-scope]").textContent = edited.size
        ? "미저장 · " + [...edited].map(k => PLACEMENTS[k]).join(", ") + " (두 지면 함께 저장)"
        : "두 지면 함께 저장";
    }
    function changed(event) {
      if (busy || !loaded) return;
      const group = event.target.closest("[data-placement]");
      if (!group) return;
      edited.add(group.dataset.placement);
      if (!dirty) doc.defaultView.addEventListener("beforeunload", beforeUnload);
      dirty = true;
      preview();
      controls();
      state("아직 저장하지 않은 변경이 있습니다.");
    }
    function labelled(text, input, checkbox = false) {
      const label = element("label", undefined, checkbox ? "placement-check" : "placement-field");
      if (checkbox) label.append(input, element("span", text));
      else label.append(element("span", text), input);
      return label;
    }
    function check(kind, text, value) {
      const input = element("input");
      input.type = "checkbox";
      input.dataset[kind] = "";
      input.checked = value;
      return labelled(text, input, true);
    }
    function createStep(step) {
      const row = element("div", undefined, "placement-step");
      row.dataset.step = "";
      const header = element("div", undefined, "placement-step-head");
      header.append(element("strong"));
      const actions = element("div", undefined, "placement-actions");
      for (const [name, text] of [["up","위로"], ["down","아래로"], ["remove","삭제"]]) {
        const button = element("button", text, name === "remove" ? "danger" : "ghost");
        button.type = "button";
        button.dataset[name] = "";
        actions.append(button);
      }
      header.append(actions);
      row.append(header);
      const format = element("select");
      format.dataset.format = "";
      for (const [value, text] of Object.entries(LABELS)) {
        const option = element("option", text);
        option.value = value;
        option.selected = value === step.format;
        format.append(option);
      }
      const timeout = element("input");
      timeout.dataset.timeout = "";
      timeout.type = "number";
      timeout.min = "1";
      timeout.max = "12";
      timeout.step = "0.001";
      timeout.value = String(step.timeout_ms / 1000);
      const units = element("textarea");
      units.dataset.units = "";
      units.rows = 2;
      units.value = step.ad_units.join("\n");
      row.append(labelled("광고 형식", format), labelled("최대 대기시간 (초)", timeout),
        labelled("GAM 광고 단위 · 한 줄에 하나씩 순서대로", units));
      return row;
    }
    function numberSteps(group) {
      group.querySelectorAll("[data-step]").forEach((row, index) => {
        row.dataset.step = String(index);
        const rank = (index + 1) + "순위";
        row.querySelector("strong").textContent = rank;
        for (const button of row.querySelectorAll("button")) {
          button.setAttribute("aria-label", PLACEMENTS[group.dataset.placement] + " " + rank + " " + button.textContent);
        }
      });
    }
    function render(config) {
      fields.replaceChildren();
      for (const [key, name] of Object.entries(PLACEMENTS)) {
        const group = element("section");
        group.dataset.placement = key;
        group.setAttribute("aria-label", name + " 호출 설정");
        const head = element("div", undefined, "placement-head");
        head.append(element("h2", name), check("enabled", "광고 사용", config[key].enabled));
        const summary = element("div", undefined, "placement-chain");
        summary.append(element("strong", "호출 순서"));
        const order = element("span");
        order.dataset.preview = "";
        summary.append(order);
        group.append(head, summary, check("passback", "광고 없음·오류·시간 초과 시 다음 단계로 넘기기", config[key].passback));
        config[key].steps.forEach(step => group.append(createStep(step)));
        const footer = element("div", undefined, "placement-foot");
        const add = element("button", "+ 호출 단계 추가", "ghost");
        add.type = "button";
        add.dataset.add = "";
        const total = element("span", undefined, "muted");
        total.dataset.total = "";
        footer.append(add, total);
        group.append(footer);
        fields.append(group);
        numberSteps(group);
      }
      preview();
      controls();
    }
    function adopt(response) {
      const config = parseConfig(response.config ?? response.defaults);
      if (response.config && !config.revision) {
        throw new Error("설정 변경번호를 확인해 주세요.");
      }
      revision = response.config ? config.revision : null;
      loaded = true;
      dirty = false;
      doc.defaultView.removeEventListener("beforeunload", beforeUnload);
      edited.clear();
      versionLabel.textContent = revision
        ? "저장된 변경번호 " + revision +
          (response.updated_by ? " · " + String(response.updated_by) : "")
        : "새 호출 정책 미설정 · 현재 기존 광고 단위를 불러왔습니다.";
      render(config);
    }
    async function load(force = false) {
      if (disposed || busy || loaded && !force) return;
      if (
        dirty && options.confirm &&
        !options.confirm(
          "저장하지 않은 입력을 버리고 서버 설정을 다시 불러올까요?",
        )
      ) return;
      busy = true;
      controls();
      state("설정을 불러오는 중입니다.");
      try {
        const result = await options.request("ads.placements.get", {});
        if (disposed) return;
        adopt(result);
        state("불러왔습니다. 변경한 뒤 저장해 주세요.");
      } catch (_) {
        state(
          "설정을 불러오지 못했습니다. 임의의 기본값은 저장하지 않습니다. 다시 불러와 주세요.",
          true,
        );
      } finally {
        if (!disposed) {
          busy = false;
          controls();
        }
      }
    }
    function failure(error) {
      if (String(error?.message) === "version_conflict") {
        state(
          "다른 화면에서 설정이 변경됐습니다. 현재 입력은 유지했습니다. 필요한 내용을 보관한 뒤 다시 불러와 주세요.",
          true,
        );
      } else {state(
          "저장 결과를 확인하지 못했습니다. 입력은 유지했습니다. 다시 불러와 서버 값을 확인해 주세요.",
          true,
        );}
    }
    async function save(reset = false) {
      if (disposed || busy || !loaded) return;
      let config;
      if (reset) {
        if (
          options.confirm &&
          !options.confirm(
            "두 지면을 현재 기존 광고 단위의 단일 호출 단계로 초기화할까요? 기존 단위값 자체는 바뀌지 않습니다.",
          )
        ) return;
      } else {try {
          config = parseConfig(collect());
        } catch (error) {
          if (error.placement) {
            selected = error.placement;
            preview();
            root.querySelector('[data-select-placement="' + selected + '"]').focus();
          }
          state(error.message, true);
          return;
        }}
      busy = true;
      controls();
      state("저장 중입니다.");
      try {
        const result = await options.request(
          reset ? "ads.placements.reset" : "ads.placements.save",
          { expected_revision: revision, ...(reset ? {} : { config }) },
        );
        if (disposed) return;
        if (!result?.config) throw new Error("unconfirmed_save");
        adopt(result);
        state(
          "저장 완료. 설정을 새로 읽은 앱의 다음 광고 요청부터 적용됩니다.",
        );
      } catch (error) {
        failure(error);
      } finally {
        if (!disposed) {
          busy = false;
          controls();
        }
      }
    }
    function action(event) {
      if (busy || disposed) return;
      const button = event.target.closest("button");
      if (!button || !root.contains(button)) return;
      if (button.hasAttribute("data-save")) {
        void save();
        return;
      }
      if (button.hasAttribute("data-reset")) {
        void save(true);
        return;
      }
      if (button.hasAttribute("data-reload")) {
        void load(true);
        return;
      }
      if (button.hasAttribute("data-select-placement")) {
        selected = button.dataset.selectPlacement;
        preview();
        return;
      }
      const group = button.closest("[data-placement]");
      if (!group || !loaded) return;
      const row = button.closest("[data-step]");
      const steps = [...group.querySelectorAll("[data-step]")];
      const index = steps.indexOf(row);
      let focus = row;
      if (button.hasAttribute("data-add") && steps.length < 3) {
        focus = createStep({format: "native", ad_units: [], timeout_ms: 1000});
        group.querySelector(".placement-foot").before(focus);
      } else if (button.hasAttribute("data-remove")) {
        focus = steps[index + 1] || steps[index - 1];
        row.remove();
      } else if (button.hasAttribute("data-up") && index > 0) steps[index - 1].before(row);
      else if (button.hasAttribute("data-down") && index < steps.length - 1) steps[index + 1].after(row);
      else return;
      numberSteps(group);
      changed({target: group});
      (focus?.querySelector("[data-format]") || group.querySelector("[data-add]")).focus();
    }
    function beforeUnload(event) {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    root.addEventListener("click", action);
    root.addEventListener("input", changed);
    root.addEventListener("change", changed);
    controls();
    return {
      loadIfNeeded: () => load(),
      destroy() {
        disposed = true;
        doc.defaultView.removeEventListener("beforeunload", beforeUnload);
        root.removeEventListener("click", action);
        root.removeEventListener("input", changed);
        root.removeEventListener("change", changed);
        root.replaceChildren();
      },
    };
  }
  return { parseConfig, mount };
});
