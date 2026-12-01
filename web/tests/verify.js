/**
 * verify.js — 用 Python 生成的 tests/golden.json 校验 JS 引擎。
 *
 * 用法: node verify.js
 * 通过标准: 118 条用例的 8 个数值字段 + 明细文本 sha256 全部一致。
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Calc = require("../calc.js");

const GOLDEN = path.join(__dirname, "..", "..", "tests", "golden.json");
const golden = JSON.parse(fs.readFileSync(GOLDEN, "utf8"));

// 与 tests/golden.py 完全相同的用例生成逻辑
const PITCHES = Calc.PITCHES;
const MATS = Calc.MATERIAL_KEYS;
const DIMS = [[300.0, 1.0, 5.0], [500.0, 2.0, 8.0], [800.0, 3.0, 10.0], [650.0, 1.5, 6.0]];
const ACC = [
  {},
  { side: { height: 50.0, thickness: 2.0 } },
  { cross: { length: 100.0, height: 50.0, thickness: 2.0, interval: 200.0 } },
  { ball_rows: 2 },
  { wheel_rows: 1 },
  { punch: true, punch_manual: 1.2 },
  {
    side: { height: 60.0, thickness: 2.0 },
    cross: { length: 120.0, height: 60.0, thickness: 2.0, interval: 200.0 },
    ball_rows: 1, wheel_rows: 1, punch: true, punch_manual: 1.5
  }
];

function pyStr(v) { return Number.isInteger(v) ? v.toFixed(1) : String(v); }

function cases() {
  const out = [];
  for (const pitch of PITCHES)
    for (const mat of MATS)
      for (const [w, t, d] of DIMS)
        out.push(["pitch=" + pitch + ",mat=" + mat + ",w=" + pyStr(w) + ",t=" + pyStr(t) + ",d=" + pyStr(d),
          { pitch, plate_mat: mat, chain_mat: mat, pin_mat: mat, width: w, thickness: t, pin_d: d }]);

  ACC.forEach((acc, i) => {
    const p = { pitch: "50.8", plate_mat: "201", chain_mat: "201", pin_mat: "201",
      width: 500.0, thickness: 2.0, pin_d: 8.0 };
    Object.assign(p, acc);
    out.push(["acc#" + i, p]);
  });

  for (const pitch of PITCHES)
    out.push(["mixed=" + pitch,
      { pitch, plate_mat: "304", chain_mat: "201", pin_mat: "carbon",
        width: 600.0, thickness: 2.0, pin_d: 8.0 }]);

  for (const t of [1.0, 1.2, 1.3, 1.5, 2.0, 2.5, 3.0])
    for (const w of [400.0, 600.0, 601.0, 700.0, 701.0, 1000.0])
      out.push(["band t=" + pyStr(t) + ",w=" + pyStr(w),
        { pitch: "50.8", plate_mat: "201", chain_mat: "201", pin_mat: "201",
          width: w, thickness: t, pin_d: 8.0 }]);

  for (const d of [6.0, 8.0, 8.1, 10.0])
    out.push(["pin d=" + pyStr(d),
      { pitch: "50.8", plate_mat: "201", chain_mat: "201", pin_mat: "201",
        width: 500.0, thickness: 2.0, pin_d: d }]);

  return out;
}

// Python 的 round(x, 6)（银行家舍入）
function pyRound(x, nd) {
  if (!isFinite(x)) return x;
  const neg = x < 0;
  const absStr = Math.abs(x).toFixed(Math.max(nd + 18, 20));
  const parts = absStr.split(".");
  const ip = parts[0];
  let fp = (parts[1] || "");
  while (fp.length < nd) fp += "0";
  let keep = fp.slice(0, nd);
  const rest = fp.slice(nd);
  let digits = ip + keep;
  let up = false;
  if (rest.length) {
    const first = rest[0];
    if (first > "5") up = true;
    else if (first === "5") {
      if (/[1-9]/.test(rest.slice(1))) up = true;
      else up = (Number(digits[digits.length - 1]) % 2) === 1;
    }
  }
  if (up) digits = (BigInt(digits) + 1n).toString().padStart(ip.length + nd, "0");
  else digits = digits.padStart(ip.length + nd, "0");
  const outIp = (digits.slice(0, digits.length - nd) || "0").replace(/^0+(?=\d)/, "");
  const outFp = nd > 0 ? digits.slice(digits.length - nd) : "";
  const v = parseFloat(nd > 0 ? outIp + "." + outFp : outIp);
  return neg ? -v : v;
}

function sha16(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

function snapshot() {
  const s = Calc.withFormulas(Calc.defaultSettings());
  const data = {};
  for (const [name, params] of cases()) {
    const r = Calc.compute(Object.assign({}, params), s);
    data[name] = {
      total_per_meter: pyRound(r.total_per_meter, 6),
      per_meter: pyRound(r.per_meter, 6),
      plate_total: pyRound(r.plate.total, 6),
      plate_material: pyRound(r.plate.material, 6),
      plate_cut: pyRound(r.plate.cut, 6),
      plate_punch: pyRound(r.plate.punch, 6),
      plate_weld: pyRound(r.plate.weld, 6),
      pin_total: pyRound(r.pin.total, 6),
      chain_unit: pyRound(r.chain.unit, 6),
      side: r.side ? pyRound(r.side.total, 6) : null,
      cross: r.cross ? pyRound(r.cross.total, 6) : null,
      cross_count: r.cross ? r.cross.count : null,
      punch: r.punch ? pyRound(r.punch.price, 6) : null,
      ball: r.ball ? pyRound(r.ball.total, 6) : null,
      wheel: r.wheel ? pyRound(r.wheel.total, 6) : null,
      text_sha: sha16(Calc.formatResult(r))
    };
  }
  return data;
}

const got = snapshot();
const keys = Object.keys(golden);
let bad = [];
for (const k of keys) {
  if (!got[k]) { bad.push([k, "missing in JS", null]); continue; }
  for (const field of Object.keys(golden[k])) {
    const a = golden[k][field];
    const b = got[k][field];
    if (a !== b) bad.push([k, field, a + " -> " + b]);
  }
}

console.log("比对用例: " + keys.length + " 条, JS 产出: " + Object.keys(got).length + " 条");
if (bad.length === 0) {
  console.log("PASS: 数值与明细文本全部与 Python 一致 (" + keys.length + " 条)");
  process.exit(0);
}
console.log("FAIL: " + bad.length + " 处不一致");
bad.slice(0, 15).forEach(([k, f, d]) => console.log("  " + k + " / " + f + ": " + d));
process.exit(1);
