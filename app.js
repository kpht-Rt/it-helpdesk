const db = LIVE ? liveDb() : demoDb();
const STATUS = { new: "รับเรื่องใหม่", in_progress: "กำลังดำเนินการ", resolved: "รอเจ้าหน้าที่ปิดงาน", closed: "ปิดงาน" };
const CHANNEL = { web: "หน้าเว็บ", phone: "โทรศัพท์", line: "ไลน์", walkin: "เดินมาแจ้ง" };
const CATS = [...Object.keys(CATEGORIES), "อื่น ๆ"];
let user = null, view = "report";

// สร้าง element โดยใส่ข้อความแบบ textContent เสมอ (กันการแทรกสคริปต์)
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el[k] = v;
  }
  el.append(...kids.flat().filter(x => x !== null && x !== false && x !== undefined));
  return el;
}
const field = (label, input) => h("label", {}, label, input);
const select = (options, value) => {
  const s = h("select", {}, Object.entries(options).map(([v, t]) => h("option", { value: v }, t)));
  if (value) s.value = value;
  return s;
};
const asOptions = list => Object.fromEntries(list.map(x => [x, x]));
const fmt = d => d ? new Date(d).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "-";
const $main = document.getElementById("main");
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { alert("เกิดข้อผิดพลาด: " + e.message); } };

const VIEWS = {
  report: ["แจ้งปัญหา", ["reporter", "staff", "head"], reportView],
  mine: ["เรื่องของฉัน", ["reporter"], () => ticketsView(false)],
  queue: ["งานทั้งหมด", ["staff", "head"], () => ticketsView(true)],
  kb: ["คลังความรู้", ["reporter", "staff", "head"], kbView],
  assets: ["อุปกรณ์/โปรแกรม", ["staff"], assetsView],
  stats: ["รายงานสรุป", ["staff", "head"], statsView]
};

async function render() {
  user = await db.me();
  const box = document.getElementById("userbox"), nav = document.getElementById("nav");
  box.replaceChildren(); nav.replaceChildren();
  if (!user) return loginView();
  if (!LIVE) {
    const s = select({ reporter: "ผู้แจ้งปัญหา", staff: "เจ้าหน้าที่ไอที", head: "หัวหน้างาน" }, user.role);
    s.onchange = run(async () => { db.setDemoRole(s.value); view = "report"; await render(); });
    box.append("โหมดทดลอง · ดูในฐานะ ", s);
  } else {
    box.append(user.full_name + " ", h("button", { class: "ghost", onclick: run(async () => { await db.signOut(); await render(); }) }, "ออกจากระบบ"));
  }
  if (!VIEWS[view][1].includes(user.role)) view = "report";
  for (const [key, [label, roles]] of Object.entries(VIEWS))
    if (roles.includes(user.role))
      nav.append(h("button", { class: key === view ? "" : "ghost", onclick: run(async () => { view = key; await render(); }) }, label));
  $main.replaceChildren();
  await VIEWS[view][2]();
}

function loginView() {
  const email = h("input", { type: "email", autocomplete: "username" });
  const pass = h("input", { type: "password", autocomplete: "current-password" });
  $main.replaceChildren(h("form", { class: "card", onsubmit: e => { e.preventDefault(); run(async () => { await db.signIn(email.value, pass.value); await render(); })(); } },
    h("h2", {}, "เข้าสู่ระบบ"), field("อีเมล", email), field("รหัสผ่านของระบบ Helpdesk", pass), h("button", {}, "เข้าสู่ระบบ")));
}

async function reportView() {
  const kb = await db.list("kb_articles");
  const assets = await db.list("assets");
  const f = {
    device: h("input", { placeholder: "เช่น เครื่องพิมพ์ห้องธุรการ, Wi-Fi, Zoom" }),
    location: h("input", { placeholder: "อาคาร/ห้อง" }),
    started_when: h("input", { placeholder: "เช่น เช้าวันนี้ 9.00 น." }),
    description: h("textarea", { placeholder: "เกิดอะไรขึ้น มีข้อความเตือนว่าอะไร ลองทำอะไรไปแล้ว" })
  };
  const list = h("datalist", { id: "assetlist" }, assets.map(a => h("option", { value: a.name })));
  f.device.setAttribute("list", "assetlist");
  const staff = user.role === "staff";
  const channel = select(CHANNEL, "phone"), onBehalf = h("input", { placeholder: "ชื่อผู้แจ้ง" });
  const out = h("div");

  const check = () => {
    const t = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
    if (!t.device || !t.description) return alert("กรุณากรอกอุปกรณ์/โปรแกรม และอาการ");
    const r = triage(t), arts = suggestArticles(t, kb);
    let sent = false;
    const send = selfSolved => run(async () => {
      if (sent) return;
      sent = true;
      const row = { ...t, summary: r.summary, suggested_category: r.category, suggested_priority: r.priority, missing_info: r.missing, self_solved: selfSolved };
      if (staff) Object.assign(row, { channel: channel.value, reporter_name: onBehalf.value.trim() || user.full_name });
      if (staff && selfSolved) row.status = "resolved";
      try { await db.insert("tickets", row); } catch (e) { sent = false; throw e; }
      Object.values(f).forEach(el => el.value = ""); onBehalf.value = "";
      out.replaceChildren(h("div", { class: "card" }, "บันทึกเรื่องเรียบร้อยแล้ว"));
    });
    out.replaceChildren(h("div", { class: "card" },
      h("h2", {}, "ผลคัดแยกเบื้องต้น (รอเจ้าหน้าที่ยืนยัน)"),
      h("div", {}, r.summary),
      h("span", { class: "tag" }, "หมวด: " + r.category),
      h("span", { class: "tag" + (r.priority === "เร่งด่วน" ? " urgent" : "") }, "ความเร่งด่วน: " + r.priority),
      r.missing && h("div", { class: "warn" }, "ข้อมูลที่ยังขาด: " + r.missing + " (กรอกเพิ่มแล้วกดตรวจสอบอีกครั้งได้)"),
      h("h3", {}, "วิธีแก้เบื้องต้นจากคลังความรู้"),
      arts.length ? arts.map(a => h("div", { class: "card" }, h("h3", {}, a.title), h("div", { class: "pre" }, a.steps)))
                  : h("div", {}, "ยังไม่มีบทความที่ตรงกับปัญหานี้ กรุณาส่งเรื่องให้เจ้าหน้าที่"),
      h("button", { onclick: send(false) }, "ส่งเรื่องให้เจ้าหน้าที่"),
      arts.length && r.category !== "รหัสผ่าน/สิทธิ์" ? h("button", { class: "ghost", onclick: send(true) }, "แก้ได้เองแล้ว (บันทึกไว้)") : null));
  };

  $main.append(h("div", { class: "card" },
    h("h2", {}, "แจ้งปัญหาไอที"),
    h("div", { class: "warn" }, "ห้ามพิมพ์รหัสผ่านในแบบฟอร์มนี้ เจ้าหน้าที่จะไม่ขอรหัสผ่านของคุณ"),
    staff && h("div", { class: "row" }, field("ช่องทางที่รับแจ้ง", channel), field("บันทึกแทน", onBehalf)),
    field("อุปกรณ์ / โปรแกรม *", f.device), list,
    h("div", { class: "row" }, field("สถานที่", f.location), field("เริ่มเป็นเมื่อไร", f.started_when)),
    field("อาการ *", f.description),
    h("button", { onclick: check }, "ตรวจสอบและดูวิธีแก้")), out);
}

async function ticketsView(all) {
  let rows = await db.list("tickets");
  if (!all && LIVE) rows = rows.filter(t => t.reporter_id === user.id);
  const filter = select({ open: "ยังไม่ปิด", closed: "ปิดแล้ว", all: "ทั้งหมด" }, "open");
  const box = h("div");
  const draw = () => {
    const shown = rows.filter(t => filter.value === "all" || (filter.value === "closed") === (t.status === "closed"));
    box.replaceChildren(...(shown.length ? shown.map(card) : [h("div", { class: "card" }, "ไม่มีรายการ")]));
  };
  const card = t => {
    const el = h("div", { class: "card" },
      h("h3", {}, t.summary),
      h("span", { class: "tag" }, STATUS[t.status]),
      h("span", { class: "tag" }, t.category || t.suggested_category + " (เสนอ)"),
      h("span", { class: "tag" + ((t.priority || t.suggested_priority) === "เร่งด่วน" ? " urgent" : "") }, t.priority || t.suggested_priority + " (เสนอ)"),
      t.self_solved && h("span", { class: "tag" }, "ผู้ใช้แก้เอง"),
      h("div", {}, `ผู้แจ้ง: ${t.reporter_name} · ${CHANNEL[t.channel]} · ${fmt(t.created_at)}`),
      h("div", {}, `สถานที่: ${t.location || "-"} · เริ่มเป็น: ${t.started_when || "-"}`),
      h("div", { class: "pre" }, t.description),
      t.missing_info && h("div", { class: "warn" }, "ข้อมูลที่ยังขาด: " + t.missing_info),
      t.resolution && h("div", { class: "pre" }, "วิธีแก้ไข: " + t.resolution));
    if (user.role === "staff") {
      const cat = select(asOptions(CATS), t.category || t.suggested_category);
      const pri = select(asOptions(PRIORITIES), t.priority || t.suggested_priority);
      const st = select(STATUS, t.status);
      const res = h("textarea", { value: t.resolution });
      el.append(h("div", { class: "row" }, field("หมวดหมู่", cat), field("ความเร่งด่วน", pri), field("สถานะ", st)),
        field("บันทึกการแก้ไข", res),
        h("button", { onclick: run(async () => { await db.update("tickets", t.id, { category: cat.value, priority: pri.value, status: st.value, resolution: res.value }); await render(); }) }, "ยืนยันและบันทึก"));
    }
    return el;
  };
  filter.onchange = draw;
  $main.append(h("div", { class: "card" }, field("แสดง", filter)), box);
  draw();
}

async function kbView() {
  const rows = await db.list("kb_articles");
  const staff = user.role === "staff";
  const editor = a => {
    const title = h("input", { value: a.title || "" });
    const cat = select(asOptions(CATS), a.category);
    const keys = h("input", { value: a.keywords || "", placeholder: "คั่นด้วยจุลภาค เช่น ปริ้น,printer" });
    const steps = h("textarea", { value: a.steps || "" });
    const save = approved => run(async () => {
      if (!title.value.trim() || !steps.value.trim()) return alert("กรุณากรอกชื่อเรื่องและขั้นตอน");
      const row = { title: title.value.trim(), category: cat.value, keywords: keys.value, steps: steps.value, approved };
      a.id ? await db.update("kb_articles", a.id, row) : await db.insert("kb_articles", row);
      await render();
    });
    return h("details", { class: "card" },
      h("summary", {}, a.id ? `${a.approved ? "✔ อนุมัติแล้ว" : "ฉบับร่าง"} : ${a.title}` : "+ เพิ่มบทความใหม่"),
      field("ชื่อเรื่อง", title), field("หมวดหมู่", cat), field("คำสำคัญ", keys), field("ขั้นตอนการแก้", steps),
      h("button", { onclick: save(true) }, "บันทึกและอนุมัติ"),
      h("button", { class: "ghost", onclick: save(false) }, "บันทึกเป็นฉบับร่าง"));
  };
  if (staff) $main.append(editor({}), ...rows.map(editor));
  else {
    const ok = rows.filter(a => a.approved);
    $main.append(...(ok.length ? ok.map(a => h("div", { class: "card" }, h("h3", {}, a.title), h("span", { class: "tag" }, a.category), h("div", { class: "pre" }, a.steps)))
                              : [h("div", { class: "card" }, "ยังไม่มีบทความที่อนุมัติ")]));
  }
}

async function assetsView() {
  const rows = await db.list("assets");
  const name = h("input"), kind = select(asOptions(["อุปกรณ์", "โปรแกรม"])), loc = h("input");
  $main.append(h("div", { class: "card" }, h("div", { class: "row" }, field("ชื่อ", name), field("ประเภท", kind), field("สถานที่", loc)),
    h("button", { onclick: run(async () => { if (!name.value.trim()) return; await db.insert("assets", { name: name.value.trim(), kind: kind.value, location: loc.value }); await render(); }) }, "เพิ่ม")),
    h("div", { class: "card" }, h("table", {}, h("tr", {}, ["ชื่อ", "ประเภท", "สถานที่"].map(x => h("th", {}, x))),
      rows.map(a => h("tr", {}, h("td", {}, a.name), h("td", {}, a.kind), h("td", {}, a.location))))));
}

async function statsView() {
  const rows = await db.list("tickets");
  const now = new Date();
  const month = h("input", { type: "month", value: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}` });
  const out = h("div");
  let current = [];
  const draw = () => {
    current = rows.filter(t => {
      const d = new Date(t.created_at);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === month.value;
    });
    const confirmed = current.filter(t => t.category);
    const timed = confirmed.filter(t => t.confirmed_at);
    const avg = timed.length ? (timed.reduce((s, t) => s + (new Date(t.confirmed_at) - new Date(t.created_at)), 0) / timed.length / 60000).toFixed(1) + " นาที" : "-";
    const pct = (a, b) => b ? Math.round(a * 100 / b) + "%" : "-";
    const stat = (label, value) => h("div", { class: "card" }, label, h("div", { class: "stat" }, String(value)));
    const group = (title, key) => {
      const m = {};
      current.forEach(t => { const k = key(t); m[k] = (m[k] || 0) + 1; });
      return h("div", { class: "card" }, h("h3", {}, title), h("table", {}, Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => h("tr", {}, h("td", {}, k), h("td", {}, String(n))))));
    };
    out.replaceChildren(
      h("div", { class: "row" },
        stat("เรื่องทั้งหมด", current.length),
        stat("ปิดงานแล้ว", current.filter(t => t.status === "closed").length),
        stat("ผู้ใช้แก้เองได้", pct(current.filter(t => t.self_solved).length, current.length)),
        stat("คัดหมวดตรงกับเจ้าหน้าที่", pct(confirmed.filter(t => t.category === t.suggested_category).length, confirmed.length)),
        stat("เวลาเฉลี่ยจนยืนยันเรื่อง", avg)),
      group("แยกตามหมวดหมู่", t => t.category || t.suggested_category),
      group("แยกตามความเร่งด่วน", t => t.priority || t.suggested_priority),
      group("แยกตามช่องทาง", t => CHANNEL[t.channel]));
  };
  const csv = () => {
    const cols = ["id", "created_at", "reporter_name", "channel", "device", "location", "description", "suggested_category", "category", "priority", "status", "self_solved", "resolution", "confirmed_at", "closed_at"];
    // ใส่ ' นำหน้าค่าที่ Excel อาจตีความเป็นสูตร
    const cell = v => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const text = [cols.join(","), ...current.map(t => cols.map(c => cell(t[c])).join(","))].join("\r\n");
    h("a", { href: URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" })), download: `helpdesk-${month.value}.csv` }).click();
  };
  month.onchange = draw;
  $main.append(h("div", { class: "card" }, h("h2", {}, "รายงานประจำเดือน"), field("เดือน", month),
    h("button", { onclick: () => window.print() }, "พิมพ์ / บันทึก PDF"), h("button", { class: "ghost", onclick: csv }, "ดาวน์โหลด CSV")), out);
  draw();
}

run(render)();
