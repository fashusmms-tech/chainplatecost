/*!
 * calc.js — 链板成本计算引擎（浏览器版）
 *
 * 这是 chainplate_calc.py 的逐行移植，目标不是"差不多"，而是**逐字节一致**：
 *   - 所有价格数值与 Python 完全相同
 *   - formatResult() 输出的明细文本与 Python 的 format_result() 完全相同
 *     （tests/golden.json 里为每个用例存了该文本的 sha256 前 16 位，可逐一比对）
 *
 * 无任何依赖，也不依赖 DOM —— 所以既能被 index.html 用 <script> 直接引入，
 * 也能被 Node 的 tests/verify.mjs 引入做回归。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Calc = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------------- 基础表 ----------------
  var PITCHES = ["25.4", "31.75", "38.1", "50.8", "假两寸"];
  var PITCH_VALUE = { "25.4": 25.4, "31.75": 31.75, "38.1": 38.1, "50.8": 50.8, "假两寸": 50.8 };
  var CHAIN_PARAM = { "25.4": "25.4", "31.75": "31.75", "38.1": "38.1", "50.8": "50.8", "假两寸": "38.1" };
  var MATERIAL_KEYS = ["201", "304", "carbon"];
  var MATERIAL_NAMES = { "201": "201不锈钢", "304": "304不锈钢", carbon: "碳钢" };

  var DEFAULT_SETTINGS = {
    sheet_price: { "201": 7.8, "304": 14.5, carbon: 5.0 },
    chain_price: {
      "201": { "25.4": 20.0, "31.75": 19.0, "38.1": 26.0, "50.8": 37.0, "假两寸": 23.0 },
      "304": { "25.4": 20.0, "31.75": 25.5, "38.1": 38.0, "50.8": 54.5, "假两寸": 33.0 },
      carbon: { "25.4": 10.0, "31.75": 11.0, "38.1": 14.0, "50.8": 20.0, "假两寸": 12.0 }
    },
    chain_width: { "25.4": 38.0, "31.75": 41.0, "38.1": 55.0, "50.8": 62.0, "假两寸": 55.0 },
    const: {
      density: 0.00793, pin_pi: 3.14, pin_coef: 0.00623,
      pin_fee: 0.1, flight_margin: 15.0, labor: 0.0
    },
    cut: {
      band1: { max_t: 1.2, flat_w: 600.0, flat_fee: 0.5 },
      band2: { min_t: 1.5, max_t: 2.0, flat_w: 600.0, formula_w: 700.0, flat_fee: 0.7, formula_extra: 0.3 },
      band3: { min_t: 3.0, flat_w: 600.0, flat_fee: 1.0, formula_extra: 0.6 }
    },
    punch: { equals_cut: true, manual_fee: 0.0 },
    weld: { max_d: 8.0, fee_small: 0.8, fee_large: 1.0 },
    punch_hole: { auto_max_t: 1.2, auto_flat_w: 500.0, auto_flat_fee: 0.5, manual_min_t: 1.5 },
    accessory: { cross_fee: 1.5, side_fee: 0.4, ball: 1.0, wheel: 3.5 }
  };

  var DEFAULT_FORMULAS = {
    plate: "(pin_d * pin_pi + pitch + thickness) * width * thickness * density * sheet_price / 1000 + cut_fee + punch_fee + weld_fee",
    pin: "pin_d * pin_d * (width + chain_width) * pin_coef * sheet_price / 1000 + pin_fee",
    cross: "length * (height + flight_margin) * thickness * density * sheet_price / 1000 + cross_fee",
    side: "(pitch + chain_width / 2) * (height + flight_margin) * thickness * density * sheet_price / 1000 + side_fee",
    cut_b1_flat: "flat_fee",
    cut_b1_wide: "width / 1000",
    cut_b2_flat: "flat_fee",
    cut_b2_wide: "width / 1000 + formula_extra",
    cut_b3_flat: "flat_fee",
    cut_b3_wide: "width / 1000 + formula_extra",
    weld_small: "fee_small",
    weld_large: "fee_large",
    punch_auto_flat: "auto_flat_fee",
    punch_auto_wide: "width / 1000",
    total: "per_meter * plate + per_meter * pin + chain_total + side_total + cross_total + per_meter * punch + ball_total + wheel_total + per_meter * labor"
  };

  var SAMPLE_ENV = {
    pin_d: 8.0, pitch: 50.8, thickness: 2.0, width: 500.0,
    sheet_price: 7.8, chain_width: 62.0, length: 100.0, height: 50.0,
    density: 0.00793, pin_pi: 3.14, pin_coef: 0.00623, pin_fee: 0.1,
    flight_margin: 15.0, cross_fee: 1.5, side_fee: 0.4,
    cut_fee: 0.7, punch_fee: 0.7, weld_fee: 0.8,
    flat_fee: 0.7, formula_extra: 0.3,
    fee_small: 0.8, fee_large: 1.0, max_d: 8.0, auto_flat_fee: 0.5,
    per_meter: 19.685, plate: 7.0, pin: 1.8, chain_total: 74.0,
    side_total: 33.0, cross_total: 23.0, punch: 1.0,
    ball_total: 0.0, wheel_total: 0.0, labor: 0.0
  };

  var VAR_NAMES = {
    pin_d: ["穿杆直径", "主界面·基础尺寸"],
    pitch: ["节距", "主界面·节距选择"],
    thickness: ["板厚", "主界面·基础尺寸"],
    width: ["有效宽度", "主界面·基础尺寸"],
    sheet_price: ["板材价格(当前材质)", "设置·板材价格"],
    chain_width: ["链条宽度(当前节距)", "设置·链条宽度"],
    length: ["横挡板长度", "主界面·横挡板"],
    height: ["挡板高度", "主界面·横挡板/侧挡板"],
    density: ["密度系数", "设置·公式常数"],
    pin_pi: ["穿杆直径系数3.14", "设置·公式常数"],
    pin_coef: ["穿杆重量系数0.00623", "设置·公式常数"],
    pin_fee: ["穿杆工费", "设置·公式常数"],
    flight_margin: ["挡板高度加值15", "设置·公式常数"],
    labor: ["人工成本/片", "设置·公式常数"],
    cut_fee: ["切割费", "自动·按板厚/宽度分档"],
    punch_fee: ["冲床费", "自动·=切割费"],
    weld_fee: ["焊接费", "自动·按穿杆直径分档"],
    flat_fee: ["该档平费", "设置·切割费用"],
    formula_extra: ["超宽加价", "设置·切割费用"],
    fee_small: ["小直径焊接费", "设置·焊接"],
    fee_large: ["大直径焊接费", "设置·焊接"],
    max_d: ["焊接分档直径", "设置·焊接"],
    auto_flat_fee: ["冲孔平费", "设置·冲孔"],
    cross_fee: ["横挡板工费", "设置·选配件"],
    side_fee: ["侧挡板工费", "设置·选配件"]
  };

  // ---------------- 数字格式化（对齐 Python 的 format(v, '.Nf')） ----------------
  // Python 用"银行家舍入"(四舍六入五取偶)作用于 double 的精确值；
  // JS 的 toFixed 是"五入"，边界值会差一分钱。这里先展开到精确小数串，再手工舍入。
  function roundHalfEvenDigits(absStr, decimals) {
    var parts = absStr.split(".");
    var ip = parts[0];
    var fp = parts[1] || "";
    var keep = fp.slice(0, decimals);
    while (keep.length < decimals) keep += "0";
    var rest = fp.slice(decimals);
    var digits = ip + keep;
    var up = false;
    if (rest.length > 0) {
      var first = rest.charAt(0);
      if (first > "5") up = true;
      else if (first === "5") {
        if (/[1-9]/.test(rest.slice(1))) up = true;
        else {
          var lastDigit = digits.charAt(digits.length - 1);
          up = (Number(lastDigit) % 2) === 1;
        }
      }
    }
    if (up) {
      var n = BigInt(digits) + 1n;
      digits = n.toString();
      while (digits.length < ip.length + keep.length) digits = "0" + digits;
    } else {
      digits = digits.padStart(ip.length + keep.length, "0");
    }
    var outIp = digits.slice(0, digits.length - decimals) || "0";
    var outFp = decimals > 0 ? digits.slice(digits.length - decimals) : "";
    // 去掉因进位产生的多余前导零（例如 0.999 -> 1.00）
    outIp = outIp.replace(/^0+(?=\d)/, "");
    return decimals > 0 ? outIp + "." + outFp : outIp;
  }

  function fmt(value, decimals, width) {
    var v = Number(value);
    if (!isFinite(v)) return String(value).padStart(width || 0, " ");
    var neg = v < 0 || (v === 0 && 1 / v < 0);
    var absStr = Math.abs(v).toFixed(Math.max(decimals + 18, 20));
    var body = roundHalfEvenDigits(absStr, decimals);
    var text = (neg ? "-" : "") + body;
    if (width) text = text.padStart(width, " ");
    return text;
  }

  function f2(v, width) { return fmt(v, 2, width || 0); }

  // ---------------- 安全表达式求值（对应 eval_expr） ----------------
  function tokenize(src) {
    var toks = [];
    var i = 0;
    var n = src.length;
    while (i < n) {
      var c = src.charAt(i);
      if (c === " " || c === "\t" || c === "\n" || c === "\r") { i++; continue; }
      if ("+-*/%()".indexOf(c) >= 0) { toks.push({ t: c }); i++; continue; }
      if (c === "*" && src.charAt(i + 1) === "*") { toks.push({ t: "**" }); i += 2; continue; }
      if (c === "." || (c >= "0" && c <= "9")) {
        var m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(src.slice(i));
        if (!m) throw new Error("公式语法错误: 数字格式不对");
        toks.push({ t: "num", v: parseFloat(m[0]) });
        i += m[0].length;
        continue;
      }
      if (/[A-Za-z_\u4e00-\u9fa5]/.test(c)) {
        var mm = /^[A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*/.exec(src.slice(i));
        toks.push({ t: "name", v: mm[0] });
        i += mm[0].length;
        continue;
      }
      if (c === ",") { toks.push({ t: "," }); i++; continue; }
      throw new Error("公式含不支持的字符: " + c);
    }
    return toks;
  }

  function pyMod(a, b) {
    // Python 的 % 结果符号跟除数走
    var r = a % b;
    if (r !== 0 && (r < 0) !== (b < 0)) r += b;
    return r;
  }

  function pyRoundHalfEven(x, nd) {
    if (!isFinite(x)) return x;
    var neg = x < 0;
    var absStr = Math.abs(x).toFixed(Math.max((nd || 0) + 18, 20));
    var rounded = roundHalfEvenDigits(absStr, nd || 0);
    var v = parseFloat(rounded);
    return neg ? -v : v;
  }

  function evalExpr(expr, env) {
    var src = String(expr == null ? "" : expr).trim();
    var toks = tokenize(src);
    var pos = 0;

    function peek() { return toks[pos]; }
    function next() { return toks[pos++]; }

    function parseExpr() { return parseAdd(); }

    function parseAdd() {
      var v = parseMul();
      while (peek() && (peek().t === "+" || peek().t === "-")) {
        var op = next().t;
        var r = parseMul();
        v = op === "+" ? v + r : v - r;
      }
      return v;
    }

    function parseMul() {
      var v = parseUnary();
      while (peek() && (peek().t === "*" || peek().t === "/" || peek().t === "%")) {
        var op = next().t;
        var r = parseUnary();
        if (op === "*") v = v * r;
        else if (op === "/") {
          if (r === 0) throw new Error("公式出现除零");
          v = v / r;
        } else {
          if (r === 0) throw new Error("公式出现除零");
          v = pyMod(v, r);
        }
      }
      return v;
    }

    function parseUnary() {
      if (peek() && peek().t === "-") { next(); return -parseUnary(); }
      if (peek() && peek().t === "+") { next(); return parseUnary(); }
      return parsePower();
    }

    function parsePower() {
      var base = parseAtom();
      if (peek() && peek().t === "**") { next(); return Math.pow(base, parseUnary()); }
      return base;
    }

    function parseAtom() {
      var tk = next();
      if (!tk) throw new Error("公式语法错误: 结尾缺少内容");
      if (tk.t === "num") return tk.v;
      if (tk.t === "(") {
        var v = parseExpr();
        var close = next();
        if (!close || close.t !== ")") throw new Error("公式语法错误: 括号不配对");
        return v;
      }
      if (tk.t === "name") {
        if (peek() && peek().t === "(") {
          if (tk.v !== "round") throw new Error("公式含不支持的函数: " + tk.v);
          next();
          var args = [];
          if (!(peek() && peek().t === ")")) {
            args.push(parseExpr());
            while (peek() && peek().t === ",") { next(); args.push(parseExpr()); }
          }
          var close2 = next();
          if (!close2 || close2.t !== ")") throw new Error("公式语法错误: round() 括号不配对");
          if (args.length < 1 || args.length > 2) throw new Error("round() 参数个数不对");
          var nd = args.length === 2 ? args[1] : 0;
          return pyRoundHalfEven(args[0], Math.trunc(nd));
        }
        if (!(tk.v in env)) throw new Error("公式里有未知变量: " + tk.v);
        return env[tk.v];
      }
      throw new Error("公式含不支持的写法: " + tk.t);
    }

    var out = parseExpr();
    if (pos < toks.length) throw new Error("公式语法错误: 多余的内容");
    return out;
  }

  function evalFormula(slot, s, env) {
    var f = (s.formulas || {})[slot] || DEFAULT_FORMULAS[slot];
    try {
      return evalExpr(f, env);
    } catch (e) {
      throw new Error("[" + slot + "] " + e.message);
    }
  }

  function formulaVars(expr) {
    var out = [];
    try {
      var toks = tokenize(String(expr || "").trim());
      for (var i = 0; i < toks.length; i++) {
        var tk = toks[i];
        if (tk.t === "name" && !(toks[i + 1] && toks[i + 1].t === "(") && out.indexOf(tk.v) < 0) {
          out.push(tk.v);
        }
      }
    } catch (e) {
      return [];
    }
    return out;
  }

  // ---------------- 设置 ----------------
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function defaultSettings() { return clone(DEFAULT_SETTINGS); }

  function deepMerge(base, extra) {
    var out = clone(base);
    Object.keys(extra || {}).forEach(function (k) {
      var v = extra[k];
      if (k in out && typeof out[k] === "object" && out[k] && !Array.isArray(out[k]) &&
          typeof v === "object" && v && !Array.isArray(v)) {
        out[k] = deepMerge(out[k], v);
      } else {
        out[k] = clone(v);
      }
    });
    return out;
  }

  // 保证 formulas 存在（默认设置里没有该键，由界面补上）
  function withFormulas(s) {
    var out = deepMerge(DEFAULT_SETTINGS, s || {});
    out.formulas = deepMerge(DEFAULT_FORMULAS, (s && s.formulas) || {});
    return out;
  }

  // ---------------- 公式实现 ----------------
  function cutFee(thickness, width, s) {
    var cut = s.cut, b1 = cut.band1, b2 = cut.band2, b3 = cut.band3;
    if (thickness <= b1.max_t) {
      if (width <= b1.flat_w) return evalFormula("cut_b1_flat", s, { flat_fee: b1.flat_fee, width: width });
      return evalFormula("cut_b1_wide", s, { width: width, flat_fee: b1.flat_fee });
    }
    if (thickness <= b2.max_t) {
      if (width <= b2.flat_w) return evalFormula("cut_b2_flat", s, { flat_fee: b2.flat_fee, width: width });
      if (width <= b2.formula_w) return evalFormula("cut_b2_flat", s, { flat_fee: b2.flat_fee, width: width });
      return evalFormula("cut_b2_wide", s, {
        width: width, formula_extra: b2.formula_extra, flat_fee: b2.flat_fee
      });
    }
    if (width <= b3.flat_w) return evalFormula("cut_b3_flat", s, { flat_fee: b3.flat_fee, width: width });
    return evalFormula("cut_b3_wide", s, {
      width: width, formula_extra: b3.formula_extra, flat_fee: b3.flat_fee
    });
  }

  function punchFee(thickness, width, s) {
    var p = s.punch;
    if (p.equals_cut) return cutFee(thickness, width, s);
    return p.manual_fee == null ? 0.0 : p.manual_fee;
  }

  function weldFee(pin_d, s) {
    var w = s.weld;
    var env = { pin_d: pin_d, max_d: w.max_d, fee_small: w.fee_small, fee_large: w.fee_large };
    if (pin_d <= w.max_d) return evalFormula("weld_small", s, env);
    return evalFormula("weld_large", s, env);
  }

  function platePriceFull(thickness, width, pin_d, pitch_val, sheet_price, s) {
    var c = s["const"];
    var env = {
      pin_d: pin_d, pitch: pitch_val, thickness: thickness, width: width,
      sheet_price: sheet_price, density: c.density, pin_pi: c.pin_pi,
      cut_fee: cutFee(thickness, width, s),
      punch_fee: punchFee(thickness, width, s),
      weld_fee: weldFee(pin_d, s)
    };
    return evalFormula("plate", s, env);
  }

  function pinPrice(pin_d, width, chain_width, sheet_price, s) {
    var c = s["const"];
    var env = {
      pin_d: pin_d, width: width, chain_width: chain_width,
      sheet_price: sheet_price, pin_coef: c.pin_coef, pin_fee: c.pin_fee
    };
    return evalFormula("pin", s, env);
  }

  function chainPrice(material, pitch_key, s) {
    var tbl = s.chain_price[material] || {};
    if (pitch_key in tbl) return tbl[pitch_key];
    return "50.8" in tbl ? tbl["50.8"] : 0.0;
  }

  function chainWidthOf(pitch_key, s) {
    return pitch_key in s.chain_width ? s.chain_width[pitch_key] : 38.0;
  }

  function crossFlightPrice(length, height, thickness, sheet_price, s) {
    var c = s["const"];
    var env = {
      length: length, height: height, thickness: thickness,
      sheet_price: sheet_price, density: c.density,
      flight_margin: c.flight_margin, cross_fee: s.accessory.cross_fee
    };
    return evalFormula("cross", s, env);
  }

  function sideFlightPrice(pitch_val, chain_width, height, thickness, sheet_price, s) {
    var c = s["const"];
    var env = {
      pitch: pitch_val, chain_width: chain_width, height: height,
      thickness: thickness, sheet_price: sheet_price,
      density: c.density, flight_margin: c.flight_margin, side_fee: s.accessory.side_fee
    };
    return evalFormula("side", s, env);
  }

  function crossFlightCount(interval, pitch_val) {
    return Math.trunc(interval / pitch_val + 0.5);
  }

  function punchHolePrice(thickness, width, s, manual) {
    var ph = s.punch_hole;
    if (thickness < ph.auto_max_t) {
      if (width < ph.auto_flat_w) {
        return evalFormula("punch_auto_flat", s, { auto_flat_fee: ph.auto_flat_fee, width: width });
      }
      return evalFormula("punch_auto_wide", s, { width: width, auto_flat_fee: ph.auto_flat_fee });
    }
    return manual == null ? 0.0 : manual;
  }

  // ---------------- 总计算 ----------------
  function compute(params, s) {
    s = s ? withFormulas(s) : withFormulas(defaultSettings());
    var pitch_key = params.pitch;
    var pitch_val = PITCH_VALUE[pitch_key];
    var cw = chainWidthOf(pitch_key, s);
    var per_meter = 1000.0 / pitch_val;

    var sheet_p = s.sheet_price;
    var plate_sp = sheet_p[params.plate_mat];
    var pin_sp = sheet_p[params.pin_mat];

    var width = params.width;
    var thickness = params.thickness;
    var pin_d = params.pin_d;

    var pl = platePriceFull(thickness, width, pin_d, pitch_val, plate_sp, s);
    var pin = pinPrice(pin_d, width, cw, pin_sp, s);
    var ch = chainPrice(params.chain_mat, pitch_key, s);

    var cross = null;
    if (params.cross) {
      var cp = crossFlightPrice(params.cross.length, params.cross.height,
        params.cross.thickness, plate_sp, s);
      var cnt = crossFlightCount(params.cross.interval, pitch_val);
      cross = { price: cp, count: cnt, total: cp * cnt };
    }

    var side = null;
    if (params.side) {
      var sp2 = sideFlightPrice(pitch_val, cw, params.side.height,
        params.side.thickness, plate_sp, s);
      side = { price: sp2, total: sp2 * 2.0 * per_meter };
    }

    var punch = null;
    if (params.punch !== undefined && params.punch !== null) {
      var pv = punchHolePrice(thickness, width, s,
        params.punch_manual == null ? null : params.punch_manual);
      punch = { price: pv, auto: thickness < s.punch_hole.auto_max_t };
    }

    var ball = null;
    if (params.ball_rows) {
      ball = {
        unit: s.accessory.ball, rows: params.ball_rows,
        total: s.accessory.ball * params.ball_rows * per_meter
      };
    }
    var wheel = null;
    if (params.wheel_rows) {
      wheel = {
        unit: s.accessory.wheel, rows: params.wheel_rows,
        total: s.accessory.wheel * params.wheel_rows * per_meter
      };
    }

    var labor = s["const"].labor == null ? 0.0 : s["const"].labor;

    var cut = cutFee(thickness, width, s);
    var punch_f = punchFee(thickness, width, s);
    var weld = weldFee(pin_d, s);
    var pl_material = pl - cut - punch_f - weld;

    var env = {
      per_meter: per_meter, plate: pl, pin: pin,
      chain_total: ch * 2.0,
      side_total: side ? side.total : 0.0,
      cross_total: cross ? cross.total : 0.0,
      punch: punch ? punch.price : 0.0,
      ball_total: ball ? ball.total : 0.0,
      wheel_total: wheel ? wheel.total : 0.0,
      labor: labor
    };
    var total = evalFormula("total", s, env);

    return {
      pitch_key: pitch_key, pitch_val: pitch_val, per_meter: per_meter,
      chain_width: cw, plate_mat: params.plate_mat,
      chain_mat: params.chain_mat, pin_mat: params.pin_mat,
      sheet_price: plate_sp,
      plate: { material: pl_material, cut: cut, punch: punch_f, weld: weld, total: pl },
      pin: { total: pin },
      chain: { unit: ch, total: ch * 2.0 },
      cross: cross, side: side, punch: punch,
      ball: ball, wheel: wheel, labor: labor,
      total_per_meter: total
    };
  }

  // ---------------- 明细文本（必须与 Python 逐字节一致） ----------------
  function formatResult(r) {
    var L = [];
    var bar = new Array(47).join("=");
    L.push(bar);
    L.push("金属链板成本明细  节距 " + r.pitch_key + " mm");
    L.push(bar);
    L.push("材质: 板 " + MATERIAL_NAMES[r.plate_mat] + " | 链条 " + MATERIAL_NAMES[r.chain_mat] +
      " | 穿杆 " + MATERIAL_NAMES[r.pin_mat]);
    L.push("板材价格 " + f2(r.sheet_price) + " 元/kg | 链条宽度 " + fmt(r.chain_width, 0, 0) + " mm");
    L.push("");
    L.push("【每片/每件价格】");
    L.push("  板价格     " + f2(r.plate.total, 8) + " 元/片"
      + " (材料 " + f2(r.plate.material) + " + 切割 " + f2(r.plate.cut)
      + " + 冲床 " + f2(r.plate.punch) + " + 焊接 " + f2(r.plate.weld) + ")");
    L.push("  穿杆价格   " + f2(r.pin.total, 8) + " 元/根");
    L.push("  链条价格   " + f2(r.chain.unit, 8) + " 元/米");
    if (r.side) {
      L.push("  侧挡板价格 " + f2(r.side.price, 8) + " 元/件");
    }
    if (r.cross) {
      L.push("  横挡板价格 " + f2(r.cross.price, 8) + " 元/件 × 数量 " + r.cross.count
        + " (间隔÷节距 四舍五入)");
    }
    if (r.punch) {
      var mode = r.punch.auto ? "自动" : "手动";
      L.push("  冲孔价格   " + f2(r.punch.price, 8) + " 元/片 (" + mode + ")");
    }
    if (r.ball) {
      L.push("  辅助载重滚珠 " + f2(r.ball.unit) + " 元/个 × " + r.ball.rows + " 排");
    }
    if (r.wheel) {
      L.push("  辅助载重支轮 " + f2(r.wheel.unit) + " 元/个 × " + r.wheel.rows + " 排");
    }
    L.push("");
    L.push("【每米总价 (1000÷节距×各项)】");
    L.push("  板     " + f2(r.plate.total * r.per_meter, 9) + " 元");
    L.push("  穿杆   " + f2(r.pin.total * r.per_meter, 9) + " 元");
    L.push("  链条   " + f2(r.chain.total, 9) + " 元 (" + f2(r.chain.unit) + " × 2 根)");
    if (r.side) L.push("  侧挡板 " + f2(r.side.total, 9) + " 元");
    if (r.cross) L.push("  横挡板 " + f2(r.cross.total, 9) + " 元");
    if (r.punch) L.push("  冲孔   " + f2(r.punch.price * r.per_meter, 9) + " 元");
    if (r.ball) L.push("  滚珠   " + f2(r.ball.total, 9) + " 元");
    if (r.wheel) L.push("  支轮   " + f2(r.wheel.total, 9) + " 元");
    if (r.labor) L.push("  人工   " + f2(r.labor * r.per_meter, 9) + " 元");
    L.push(new Array(47).join("-"));
    L.push("  每米总价: " + f2(r.total_per_meter) + " 元/米");
    return L.join("\n");
  }

  return {
    PITCHES: PITCHES, PITCH_VALUE: PITCH_VALUE, CHAIN_PARAM: CHAIN_PARAM,
    MATERIAL_KEYS: MATERIAL_KEYS, MATERIAL_NAMES: MATERIAL_NAMES,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, DEFAULT_FORMULAS: DEFAULT_FORMULAS,
    SAMPLE_ENV: SAMPLE_ENV, VAR_NAMES: VAR_NAMES,
    fmt: fmt, f2: f2,
    evalExpr: evalExpr, evalFormula: evalFormula, formulaVars: formulaVars,
    defaultSettings: defaultSettings, deepMerge: deepMerge, withFormulas: withFormulas,
    cutFee: cutFee, punchFee: punchFee, weldFee: weldFee,
    platePriceFull: platePriceFull, pinPrice: pinPrice, chainPrice: chainPrice,
    chainWidthOf: chainWidthOf, crossFlightPrice: crossFlightPrice,
    sideFlightPrice: sideFlightPrice, crossFlightCount: crossFlightCount,
    punchHolePrice: punchHolePrice,
    compute: compute, formatResult: formatResult
  };
});
