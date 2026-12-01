/* ui.js — 界面逻辑（无框架，classic script，双击 index.html 也能跑） */
(function () {
  "use strict";
  var C = window.Calc;
  var LS_S = "chainplate.settings.v1";
  var LS_P = "chainplate.params.v1";

  // ---------------- 小工具 ----------------
  function $(s) { return document.querySelector(s); }
  function h(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function num(v, dflt) {
    var n = parseFloat(String(v).replace(/[^\d.\-]/g, ""));
    return isFinite(n) ? n : dflt;
  }
  function g(v) { var s = C.fmt(v, 2, 0); return s.replace(/\.?0+$/, ''); }
  function getPath(o, p) {    return p.split(".").reduce(function (a, k) { return a == null ? undefined : a[k]; }, o);
  }
  function setPath(o, p, v) {
    var ks = p.split(".");
    var cur = o;
    for (var i = 0; i < ks.length - 1; i++) {
      if (typeof cur[ks[i]] !== "object" || cur[ks[i]] === null) cur[ks[i]] = {};
      cur = cur[ks[i]];
    }
    cur[ks[ks.length - 1]] = v;
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1800);
  }

  // ---------------- 状态 ----------------
  function defaultParams() {
    return {
      pitch: "50.8",
      plate_mat: "201", chain_mat: "201", pin_mat: "201",
      chain_same: true, pin_same: true,
      width: 445, thickness: 1, pin_d: 8,
      acc: {
        cross: { on: false, length: 100, height: 50, thickness: 2, interval: 200 },
        side: { on: false, height: 50, thickness: 2 },
        ball: { on: false, rows: 2 },
        wheel: { on: false, rows: 1 },
        punch: { on: false, manual: 1.2 }
      }
    };
  }

  var settings = loadSettings();
  var params = loadParams();

  function loadSettings() {
    var base = C.withFormulas(C.defaultSettings());
    try {
      var raw = localStorage.getItem(LS_S);
      if (raw) return C.withFormulas(C.deepMerge(base, JSON.parse(raw)));
    } catch (e) { /* 忽略损坏的本地数据 */ }
    return base;
  }
  // 只持久化"与默认值不同的部分"，避免把 formulas 重复存一遍
  function toRaw(s) {
    var out = {};
    ["sheet_price", "chain_price", "chain_width", "const", "cut", "punch",
      "weld", "punch_hole", "accessory", "formulas"].forEach(function (k) {
        if (s[k] !== undefined) out[k] = s[k];
      });
    return out;
  }
  function loadParams() {
    var p = defaultParams();
    try {
      var raw = localStorage.getItem(LS_P);
      if (raw) {
        var saved = JSON.parse(raw);
        Object.keys(p).forEach(function (k) {
          if (k !== "acc" && saved[k] !== undefined) p[k] = saved[k];
        });
        if (saved.acc) {
          Object.keys(p.acc).forEach(function (k) {
            if (saved.acc[k]) Object.assign(p.acc[k], saved.acc[k]);
          });
        }
      }
    } catch (e) { }
    return p;
  }
  function saveParams() {
    try { localStorage.setItem(LS_P, JSON.stringify(params)); } catch (e) { }
  }

  // ---------------- 计算 ----------------
  function buildParams() {
    var p = {
      pitch: params.pitch,
      plate_mat: params.plate_mat,
      chain_mat: params.chain_same ? params.plate_mat : params.chain_mat,
      pin_mat: params.pin_same ? params.plate_mat : params.pin_mat,
      width: num(params.width, NaN),
      thickness: num(params.thickness, NaN),
      pin_d: num(params.pin_d, NaN)
    };
    var a = params.acc;
    if (a.cross.on) {
      p.cross = {
        length: num(a.cross.length, 0), height: num(a.cross.height, 0),
        thickness: num(a.cross.thickness, 0), interval: num(a.cross.interval, 0)
      };
    }
    if (a.side.on) {
      p.side = { height: num(a.side.height, 0), thickness: num(a.side.thickness, 0) };
    }
    if (a.ball.on) p.ball_rows = Math.max(0, Math.round(num(a.ball.rows, 0)));
    if (a.wheel.on) p.wheel_rows = Math.max(0, Math.round(num(a.wheel.rows, 0)));
    if (a.punch.on) {
      p.punch = true;
      p.punch_manual = num(a.punch.manual, 0);
    }
    return p;
  }
  function validate(p) {
    if (!(p.width > 0)) return "请填写有效宽度";
    if (!(p.thickness > 0)) return "请填写板厚";
    if (!(p.pin_d > 0)) return "请填写穿杆直径";
    if (p.cross && !(p.cross.interval > 0)) return "横挡板间隔要大于 0";
    return null;
  }
  function computeNow() {
    var p = buildParams();
    var err = validate(p);
    if (err) return { error: err };
    try {
      return { result: C.compute(p, settings), params: p };
    } catch (e) {
      return { error: e.message };
    }
  }

  // ---------------- 主界面 ----------------
  var MATE_OPTS = C.MATERIAL_KEYS.map(function (k) { return [k, C.MATERIAL_NAMES[k]]; });

  function selectBox(value, opts, onChange, disabled) {
    var s = h("select");
    opts.forEach(function (o) {
      var op = h("option", null, o[1]);
      op.value = o[0];
      s.appendChild(op);
    });
    s.value = value;
    s.disabled = !!disabled;
    if (disabled) s.style.opacity = ".5";
    s.addEventListener("change", function () { onChange(s.value); });
    return s;
  }

  function toggle(on, onChange) {
    var b = h("div", "switch" + (on ? " on" : ""));
    b.addEventListener("click", function () { onChange(!b.classList.contains("on")); });
    return b;
  }

  function renderMaterialCard() {
    var card = $("#card-material");
    card.innerHTML = "";
    card.appendChild(h("div", "card"));
    var c = card.firstChild;

    var head = h("div", "card-head");
    head.appendChild(h("span", "bar"));
    head.appendChild(h("h2", null, "材质与节距"));
    var meta = h("span", "meta", "3 项已定");
    head.appendChild(meta);
    c.appendChild(head);

    var body = h("div", "card-body");
    c.appendChild(body);

    // 板材质
    var r1 = h("div", "row");
    r1.appendChild(h("span", "label", "板材质"));
    r1.appendChild(selectBox(params.plate_mat, MATE_OPTS, function (v) {
      params.plate_mat = v; saveParams(); renderAll();
    }));
    body.appendChild(r1);

    // 链条材质
    var r2 = h("div", "row");
    r2.appendChild(h("span", "label", "链条材质"));
    r2.appendChild(toggle(params.chain_same, function (on) {
      params.chain_same = on; saveParams(); renderAll();
    }));
    r2.appendChild(h("span", "unit", "同板"));
    r2.appendChild(selectBox(params.chain_mat, MATE_OPTS, function (v) {
      params.chain_mat = v; saveParams(); renderAll();
    }, params.chain_same));
    body.appendChild(r2);

    // 穿杆材质
    var r3 = h("div", "row");
    r3.appendChild(h("span", "label", "穿杆材质"));
    r3.appendChild(toggle(params.pin_same, function (on) {
      params.pin_same = on; saveParams(); renderAll();
    }));
    r3.appendChild(h("span", "unit", "同板"));
    r3.appendChild(selectBox(params.pin_mat, MATE_OPTS, function (v) {
      params.pin_mat = v; saveParams(); renderAll();
    }, params.pin_same));
    body.appendChild(r3);

    // 节距
    var r4 = h("div", "row");
    r4.appendChild(h("span", "label", "节距"));
    var pw = h("span", "unit");
    pw.id = "pitch-meta";
    r4.appendChild(pw);
    body.appendChild(r4);

    var chips = h("div", "chips");
    C.PITCHES.forEach(function (p) {
      var b = h("div", "chip" + (params.pitch === p ? " on" : ""), p);
      b.addEventListener("click", function () {
        params.pitch = p; saveParams(); renderAll();
      });
      chips.appendChild(b);
    });
    body.appendChild(chips);

    // 元信息条
    var r5 = h("div", "row");
    r5.style.marginTop = "8px";
    var left = h("span", "unit");
    left.id = "info-chain";
    var right = h("span", "unit");
    right.id = "info-price";
    right.style.marginLeft = "auto";
    r5.appendChild(left);
    r5.appendChild(right);
    body.appendChild(r5);
  }

  function renderSizeCard() {
    var card = $("#card-size");
    card.innerHTML = "";
    var c = h("div", "card");
    var head = h("div", "card-head");
    head.appendChild(h("span", "bar"));
    head.appendChild(h("h2", null, "基础尺寸"));
    var meta = h("span", "meta", "单位 mm");
    head.appendChild(meta);
    c.appendChild(head);

    var body = h("div", "card-body");
    var grid = h("div", "dims");
    [["有效宽度", "width", 1], ["板厚", "thickness", 0.1], ["穿杆直径", "pin_d", 1]].forEach(function (f) {
      var box = h("div", "dim");
      box.appendChild(h("div", "t", f[0]));
      var inp = h("input");
      inp.type = "number";
      inp.step = String(f[2]);
      inp.inputMode = "decimal";
      inp.value = params[f[1]];
      inp.addEventListener("input", function () {
        params[f[1]] = inp.value;
        saveParams();
        updatePreview();
      });
      box.appendChild(inp);
      grid.appendChild(box);
    });
    body.appendChild(grid);
    c.appendChild(body);
    card.appendChild(c);
  }

  var ACC_DEF = [
    { key: "cross", icon: "▤", name: "横挡板", desc: "长 / 高 / 厚 / 间隔 4 项 · 工费计入",
      fields: [["length", "长度 mm"], ["height", "高度 mm"], ["thickness", "厚度 mm"], ["interval", "间隔 mm"]] },
    { key: "side", icon: "▥", name: "侧挡板", desc: "高度 / 厚度 2 项 · 工费计入",
      fields: [["height", "高度 mm"], ["thickness", "厚度 mm"]] },
    { key: "ball", icon: "●", name: "辅助载重滚珠", desc: "元/个 · 按排数计",
      fields: [["rows", "排数"]] },
    { key: "wheel", icon: "◎", name: "辅助载重支轮", desc: "元/个 · 按排数计",
      fields: [["rows", "排数"]] },
    { key: "punch", icon: "✷", name: "冲孔", desc: "板厚 < 1.2 自动 · 否则填手动价",
      fields: [["manual", "手动单价 元/片"]] }
  ];

  function renderAccCard() {
    var card = $("#card-acc");
    card.innerHTML = "";
    var c = h("div", "card");
    var head = h("div", "card-head");
    head.appendChild(h("span", "bar"));
    head.appendChild(h("h2", null, "选配件"));
    var n = 0;
    Object.keys(params.acc).forEach(function (k) { if (params.acc[k].on) n++; });
    var meta = h("span", "meta", "已选 " + n + " / 5");
    head.appendChild(meta);
    c.appendChild(head);

    var body = h("div", "card-body");
    body.style.padding = "0 16px";
    ACC_DEF.forEach(function (def) {
      var st = params.acc[def.key];
      var wrap = h("div", "acc");
      var hd = h("div", "acc-head");
      hd.appendChild(h("div", "acc-ico", def.icon));
      var txt = h("div", "acc-txt");
      txt.appendChild(h("div", "n", def.name));
      txt.appendChild(h("div", "d", def.desc));
      hd.appendChild(txt);
      hd.appendChild(toggle(st.on, function (on) {
        st.on = on; saveParams(); renderAccCard(); updatePreview();
      }));
      wrap.appendChild(hd);

      var bd = h("div", "acc-body" + (st.on ? " open" : ""));
      var fields = h("div", "acc-fields");
      def.fields.forEach(function (f) {
        var box = h("div", "field");
        box.appendChild(h("div", "t", f[1]));
        var inp = h("input");
        inp.type = "number";
        inp.step = "any";
        inp.inputMode = "decimal";
        inp.value = st[f[0]];
        inp.addEventListener("input", function () {
          st[f[0]] = inp.value; saveParams(); updatePreview();
        });
        box.appendChild(inp);
        fields.appendChild(box);
      });
      bd.appendChild(fields);
      wrap.appendChild(bd);
      body.appendChild(wrap);
    });
    c.appendChild(body);
    card.appendChild(c);
  }

  function updatePreview() {
    var meta = computeNow();
    var el = $("#preview");
    if (meta.error) {
      el.innerHTML = '<span class="small">' + meta.error + "</span>";
    } else {
      el.innerHTML = "¥" + C.f2(meta.result.total_per_meter) +
        '<span class="small">元/米</span>';
    }
    // 节距/链宽/板价 元信息
    var pm = $("#pitch-meta");
    if (pm) pm.textContent = C.PITCH_VALUE[params.pitch] + " mm";
    var ic = $("#info-chain"), ip = $("#info-price");
    if (ic) {
      var cw = C.chainWidthOf(params.pitch, settings);
      ic.textContent = "节距 " + params.pitch + " · 链宽 " + C.fmt(cw, 0, 0) + " mm";
    }
    if (ip) {
      var sp = settings.sheet_price[params.plate_mat];
      ip.textContent = "板价 " + g(sp) + " 元/kg";
    }
  }

  function renderAll() {
    renderMaterialCard();
    renderSizeCard();
    renderAccCard();
    updatePreview();
  }

  // ---------------- 结果页 ----------------
  var lastResult = null;

  function money(v) { return C.f2(v); }

  function renderResult(res, p) {
    lastResult = res;
    window.__lastResult = res; // 供 tests/e2e.html 取用
    var body = $("#result-body");
    body.innerHTML = "";
    $("#result-sub").textContent =
      "节距 " + res.pitch_key + " · " + C.MATERIAL_NAMES[res.plate_mat] +
      " · 宽 " + C.fmt(p.width, 0, 0) + " 厚 " + C.fmt(p.thickness, 1, 0);

    // 总价
    var box = h("div", "total-box");
    box.appendChild(h("div", "k", "每米总价"));
    var v = h("div", "v");
    v.innerHTML = "¥" + money(res.total_per_meter) + '<span class="u">元/米</span>';
    box.appendChild(v);
    box.appendChild(h("div", "sub",
      "每片 " + money(res.plate.total) + " 元 · 每米 " + C.fmt(res.per_meter, 2, 0) + " 片"));
    body.appendChild(box);

    // 成本结构
    var parts = [
      ["板", res.plate.total * res.per_meter, "#ffa62b"],
      ["穿杆", res.pin.total * res.per_meter, "#5ac8fa"],
      ["链条", res.chain.total, "#3ddc97"],
      ["侧挡板", res.side ? res.side.total : 0, "#b18cff"],
      ["横挡板", res.cross ? res.cross.total : 0, "#ff7a93"],
      ["冲孔", res.punch ? res.punch.price * res.per_meter : 0, "#ffd166"],
      ["滚珠", res.ball ? res.ball.total : 0, "#7ee0c8"],
      ["支轮", res.wheel ? res.wheel.total : 0, "#9aa7ff"],
      ["人工", res.labor * res.per_meter, "#8494a8"]
    ].filter(function (x) { return x[1] > 0.0000001; });
    var sum = parts.reduce(function (a, x) { return a + x[1]; }, 0) || 1;

    var card = h("div", "card");
    var hd = h("div", "card-head");
    hd.appendChild(h("span", "bar"));
    hd.appendChild(h("h2", null, "成本结构"));
    hd.appendChild(h("span", "meta", "按每米"));
    card.appendChild(hd);
    var cb = h("div", "card-body");
    var stack = h("div", "bar-stack");
    var legend = h("div", "legend");
    parts.forEach(function (x) {
      var seg = h("i");
      seg.style.width = (x[1] / sum * 100) + "%";
      seg.style.background = x[2];
      stack.appendChild(seg);

      var row = h("div");
      var dot = h("span", "dot");
      dot.style.background = x[2];
      row.appendChild(dot);
      row.appendChild(h("span", null, x[0]));
      row.appendChild(h("span", "pct", (x[1] / sum * 100).toFixed(1) + "%"));
      legend.appendChild(row);
    });
    cb.appendChild(stack);
    cb.appendChild(legend);
    card.appendChild(cb);
    body.appendChild(card);

    // 明细
    var dc = h("div", "card");
    var dh = h("div", "card-head");
    dh.appendChild(h("span", "bar"));
    dh.appendChild(h("h2", null, "明细"));
    dc.appendChild(dh);
    var db = h("div", "card-body detail");
    db.appendChild(h("div", "sec", "每片 / 每件"));
    db.appendChild(line("板价格（含切割/冲床/焊接）", money(res.plate.total) + " 元"));
    db.appendChild(line("　材料 " + money(res.plate.material) +
      " · 切割 " + money(res.plate.cut) + " · 冲床 " + money(res.plate.punch) +
      " · 焊接 " + money(res.plate.weld), "", true));
    db.appendChild(line("穿杆价格", money(res.pin.total) + " 元/根"));
    db.appendChild(line("链条价格", money(res.chain.unit) + " 元/米"));
    if (res.cross) db.appendChild(line("横挡板 " + money(res.cross.price) + " × " + res.cross.count + " 件", money(res.cross.total) + " 元"));
    if (res.side) db.appendChild(line("侧挡板 " + money(res.side.price) + " 元/件", money(res.side.total) + " 元"));
    if (res.punch) db.appendChild(line("冲孔（" + (res.punch.auto ? "自动" : "手动") + "）", money(res.punch.price) + " 元/片"));
    if (res.ball) db.appendChild(line("辅助载重滚珠 " + money(res.ball.unit) + " × " + res.ball.rows + " 排", money(res.ball.total) + " 元"));
    if (res.wheel) db.appendChild(line("辅助载重支轮 " + money(res.wheel.unit) + " × " + res.wheel.rows + " 排", money(res.wheel.total) + " 元"));

    db.appendChild(h("div", "sec", "每米合计"));
    db.appendChild(line("板", money(res.plate.total * res.per_meter) + " 元"));
    db.appendChild(line("穿杆", money(res.pin.total * res.per_meter) + " 元"));
    db.appendChild(line("链条（2 根）", money(res.chain.total) + " 元"));
    if (res.side) db.appendChild(line("侧挡板", money(res.side.total) + " 元"));
    if (res.cross) db.appendChild(line("横挡板", money(res.cross.total) + " 元"));
    if (res.punch) db.appendChild(line("冲孔", money(res.punch.price * res.per_meter) + " 元"));
    if (res.ball) db.appendChild(line("滚珠", money(res.ball.total) + " 元"));
    if (res.wheel) db.appendChild(line("支轮", money(res.wheel.total) + " 元"));
    if (res.labor) db.appendChild(line("人工", money(res.labor * res.per_meter) + " 元"));
    dc.appendChild(db);
    body.appendChild(dc);
  }

  function line(label, value, sub) {
    var d = h("div", "l");
    d.appendChild(h("span", null, label));
    if (value) d.appendChild(h("b", null, value));
    if (sub) d.style.color = "#6e7a88";
    return d;
  }

  // ---------------- 设置页 ----------------
  var TABS = ["板材", "链条", "链宽", "常数", "加工", "冲孔", "配件", "公式"];
  var activeTab = "板材";

  function fld(label, path, step, unit) {
    return { label: label, path: path, step: step, unit: unit };
  }

  function settingsSpec() {
    var s = [];
    s.push({
      tab: "板材", title: "板材价格（元/kg）", fields: [
        fld("201 不锈钢", "sheet_price.201", 0.1),
        fld("304 不锈钢", "sheet_price.304", 0.1),
        fld("碳钢", "sheet_price.carbon", 0.1)
      ]
    });
    C.MATERIAL_KEYS.forEach(function (m) {
      s.push({
        tab: "链条", title: C.MATERIAL_NAMES[m] + "（元/米）",
        fields: C.PITCHES.map(function (p) { return fld("节距 " + p, "chain_price." + m + "." + p, 0.5); })
      });
    });
    s.push({
      tab: "链宽", title: "链条宽度（mm，按节距）",
      fields: C.PITCHES.map(function (p) { return fld("节距 " + p, "chain_width." + p, 0.5); })
    });
    s.push({
      tab: "常数", title: "公式常数", fields: [
        fld("密度系数", "const.density", 0.00001),
        fld("穿杆 π 系数", "const.pin_pi", 0.01),
        fld("穿杆重量系数", "const.pin_coef", 0.00001),
        fld("穿杆工费 元", "const.pin_fee", 0.05),
        fld("挡板高度加值", "const.flight_margin", 1),
        fld("人工成本 元/片", "const.labor", 0.1)
      ]
    });
    s.push({
      tab: "加工", title: "切割分档 · 薄板（厚 ≤ max_t）", fields: [
        fld("max_t 厚度上限", "cut.band1.max_t", 0.1),
        fld("flat_w 平费宽度", "cut.band1.flat_w", 10),
        fld("flat_fee 平费", "cut.band1.flat_fee", 0.05)
      ]
    });
    s.push({
      tab: "加工", title: "切割分档 · 中板", fields: [
        fld("min_t 厚度下限", "cut.band2.min_t", 0.1),
        fld("max_t 厚度上限", "cut.band2.max_t", 0.1),
        fld("flat_w 平费宽度", "cut.band2.flat_w", 10),
        fld("formula_w 公式宽度", "cut.band2.formula_w", 10),
        fld("flat_fee 平费", "cut.band2.flat_fee", 0.05),
        fld("formula_extra 超宽加价", "cut.band2.formula_extra", 0.05)
      ]
    });
    s.push({
      tab: "加工", title: "切割分档 · 厚板", fields: [
        fld("min_t 厚度下限", "cut.band3.min_t", 0.1),
        fld("flat_w 平费宽度", "cut.band3.flat_w", 10),
        fld("flat_fee 平费", "cut.band3.flat_fee", 0.05),
        fld("formula_extra 超宽加价", "cut.band3.formula_extra", 0.05)
      ]
    });
    s.push({
      tab: "加工", title: "冲床与焊接", fields: [
        fld("冲床手动费（关闭=用切割费）", "punch.manual_fee", 0.05),
        fld("焊接分档直径 max_d", "weld.max_d", 0.5),
        fld("小直径焊接费", "weld.fee_small", 0.05),
        fld("大直径焊接费", "weld.fee_large", 0.05)
      ]
    });
    s.push({
      tab: "冲孔", title: "冲孔（选配件）", fields: [
        fld("自动上限板厚", "punch_hole.auto_max_t", 0.1),
        fld("自动平费宽度", "punch_hole.auto_flat_w", 10),
        fld("自动平费金额", "punch_hole.auto_flat_fee", 0.05),
        fld("需手动的起始板厚", "punch_hole.manual_min_t", 0.1)
      ]
    });
    s.push({
      tab: "配件", title: "选配件工费", fields: [
        fld("横挡板工费 元", "accessory.cross_fee", 0.1),
        fld("侧挡板工费 元", "accessory.side_fee", 0.05),
        fld("滚珠 元/个", "accessory.ball", 0.1),
        fld("支轮 元/个", "accessory.wheel", 0.1)
      ]
    });
    return s;
  }

  var FORMULA_SLOTS = [
    ["plate", "板价格（元/片）"],
    ["pin", "穿杆价格（元/根）"],
    ["cross", "横挡板（元/件）"],
    ["side", "侧挡板（元/件）"],
    ["cut_b1_flat", "切割 · 薄板平费"],
    ["cut_b1_wide", "切割 · 薄板超宽"],
    ["cut_b2_flat", "切割 · 中板平费"],
    ["cut_b2_wide", "切割 · 中板超宽"],
    ["cut_b3_flat", "切割 · 厚板平费"],
    ["cut_b3_wide", "切割 · 厚板超宽"],
    ["weld_small", "焊接 · 小直径"],
    ["weld_large", "焊接 · 大直径"],
    ["punch_auto_flat", "冲孔 · 自动平费"],
    ["punch_auto_wide", "冲孔 · 自动超宽"],
    ["total", "每米总价"]
  ];

  function renderSettings() {
    var tabs = $("#settings-tabs");
    tabs.innerHTML = "";
    TABS.forEach(function (t) {
      var b = h("div", "tab" + (t === activeTab ? " on" : ""), t);
      b.addEventListener("click", function () { activeTab = t; renderSettings(); });
      tabs.appendChild(b);
    });

    var body = $("#settings-body");
    body.innerHTML = "";

    if (activeTab === "公式") {
      var card = h("div", "card");
      var hd = h("div", "card-head");
      hd.appendChild(h("span", "bar"));
      hd.appendChild(h("h2", null, "公式（可改，改完点保存）"));
      card.appendChild(hd);
      var cb = h("div", "card-body");
      FORMULA_SLOTS.forEach(function (slot) {
        var key = slot[0];
        var box = h("div", "formula-box");
        box.style.marginBottom = "12px";
        box.appendChild(h("div", "sec-title", slot[1]));
        var ta = h("textarea");
        ta.value = (settings.formulas || {})[key] || C.DEFAULT_FORMULAS[key];
        ta.spellcheck = false;
        ta.addEventListener("input", function () {
          settings.formulas[key] = ta.value;
          renderVarHint(box, ta.value);
        });
        box.appendChild(ta);
        var hint = h("div", "vars");
        box.appendChild(hint);
        var chk = h("button", "text-btn", "校验");
        chk.style.padding = "2px 8px";
        chk.addEventListener("click", function () {
          var env = C.SAMPLE_ENV;
          try {
            var v = C.evalExpr(ta.value, env);
            box.querySelector(".ok,.err");
            var old = box.querySelector(".res");
            if (old) old.remove();
            var r = h("div", "ok res", "示例值 = " + v);
            box.appendChild(r);
          } catch (e) {
            var old2 = box.querySelector(".res");
            if (old2) old2.remove();
            box.appendChild(h("div", "err res", e.message));
          }
        });
        box.appendChild(chk);
        renderVarHint(box, ta.value);
        cb.appendChild(box);
      });
      card.appendChild(cb);
      body.appendChild(card);
      return;
    }

    settingsSpec().filter(function (g) { return g.tab === activeTab; }).forEach(function (g) {
      var card = h("div", "card");
      var hd = h("div", "card-head");
      hd.appendChild(h("span", "bar"));
      hd.appendChild(h("h2", null, g.title));
      card.appendChild(hd);
      var cb = h("div", "card-body");
      g.fields.forEach(function (f) {
        var row = h("div", "row");
        row.appendChild(h("span", "label", f.label));
        var inp = h("input");
        inp.type = "number";
        inp.step = String(f.step);
        inp.style.maxWidth = "128px";
        inp.style.textAlign = "right";
        inp.value = getPath(settings, f.path);
        inp.addEventListener("change", function () {
          var v = parseFloat(inp.value);
          if (!isFinite(v)) { inp.value = getPath(settings, f.path); toast("请输入数字"); return; }
          setPath(settings, f.path, v);
        });
        inp.addEventListener("input", function () { inp.dataset.dirty = "1"; });
        row.appendChild(inp);
        cb.appendChild(row);
      });
      card.appendChild(cb);
      body.appendChild(card);
    });
  }

  function renderVarHint(box, expr) {
    var el = box.querySelector(".vars");
    if (!el) return;
    var vars = C.formulaVars(expr);
    var names = vars.map(function (v) {
      var n = C.VAR_NAMES[v];
      return n ? v + "=" + n[0] : v + "=?"
    });
    el.textContent = names.length ? "变量: " + names.join("  ") : "变量: 无";
  }

  // ---------------- 路由 ----------------
  function show(id) {
    ["main", "result", "settings"].forEach(function (k) {
      $("#screen-" + k).classList.toggle("active", "screen-" + k === "screen-" + id);
    });
    if (id === "main") { renderAll(); }
  }

  // ---------------- 绑定 ----------------
  function bind() {
    $("#btn-settings").addEventListener("click", function () {
      activeTab = "板材"; renderSettings(); show("settings");
    });
    $("#btn-settings-back").addEventListener("click", function () { show("main"); });
    $("#btn-save").addEventListener("click", function () { doSave(true); });
    $("#btn-save2").addEventListener("click", function () { doSave(true); show("main"); });
    $("#btn-reset").addEventListener("click", function () {
      if (!confirm("把设置恢复成出厂默认值？")) return;
      settings = C.withFormulas(C.defaultSettings());
      try { localStorage.removeItem(LS_S); } catch (e) { }
      renderSettings();
      toast("已恢复默认");
    });

    $("#btn-calc").addEventListener("click", function () {
      var m = computeNow();
      if (m.error) { toast(m.error); return; }
      renderResult(m.result, m.params);
      show("result");
    });
    $("#btn-result-back").addEventListener("click", function () { show("main"); });
    $("#btn-result-back2").addEventListener("click", function () { show("main"); });
    $("#btn-copy").addEventListener("click", function () {
      if (!lastResult) return;
      var text = C.formatResult(lastResult);
      copyText(text);
    });
  }

  function doSave(quiet) {
    try {
      localStorage.setItem(LS_S, JSON.stringify(toRaw(settings)));
      if (quiet) toast("已保存");
    } catch (e) { toast("保存失败：" + e.message); }
    updatePreview();
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { }
      document.body.removeChild(ta);
      toast(ok ? "明细已复制" : "复制失败，请长按选择文字");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast("明细已复制");
      }, fallback);
    } else fallback();
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") show("main");
  });

  // 启动
  bind();
  renderAll();
})();
