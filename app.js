const db = LIVE ? liveDb() : demoDb();
const STATUS = { new: "รอเจ้าหน้าที่รับเรื่อง", in_progress: "กำลังแก้ไข", resolved: "แก้ได้แล้ว รอปิดเรื่อง", closed: "เสร็จเรียบร้อย" };
const CHANNEL = { web: "หน้าเว็บ", phone: "โทรศัพท์", line: "ไลน์", walkin: "เดินมาแจ้ง" };
const CATS = [...Object.keys(CATEGORIES), "อื่น ๆ"];
let user = null, view = "report";

// สร้าง element โดยใส่ข้อความแบบ textContent เสมอ (กันการแทรกสคริปต์)
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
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
const seenKey = () => "seen-" + user.id;
const getSeen = () => { try { return JSON.parse(localStorage.getItem(seenKey())) || []; } catch { return []; } };
const setSeen = ids => { try { localStorage.setItem(seenKey(), JSON.stringify(ids)); } catch {} };
const isDone = t => !t.self_solved && (t.status === "resolved" || t.status === "closed");
async function shrink(file) {
  if (!file.type.startsWith("image/")) throw new Error("แนบได้เฉพาะไฟล์รูปภาพ");
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("อ่านรูปนี้ไม่ได้ ลองใช้รูปแบบ JPG หรือ PNG"); }
  const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("ย่อรูปไม่สำเร็จ")), "image/jpeg", 0.8));
}
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { alert("เกิดข้อผิดพลาด: " + e.message); } };

const VIEWS = {
  report: ["แจ้งปัญหา", ["reporter", "staff", "head"], reportView],
  mine: ["ติดตามเรื่องของฉัน", ["reporter"], () => ticketsView(false)],
  queue: ["เรื่องที่แจ้งเข้ามา", ["staff", "head"], () => ticketsView(true)],
  kb: ["วิธีแก้ปัญหาเบื้องต้น", ["reporter", "staff", "head"], kbView],
  assets: ["รายการอุปกรณ์", ["staff"], assetsView],
  stats: ["สรุปประจำเดือน", ["staff", "head"], statsView],
  password: ["เปลี่ยนรหัสผ่าน", ["reporter", "staff", "head"], passwordView]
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
    box.append(user.full_name + " ", h("button", { class: "ghost", onclick: run(async () => { view = "password"; await render(); }) }, "เปลี่ยนรหัสผ่าน"), " ", h("button", { class: "ghost", onclick: run(async () => { await db.signOut(); await render(); }) }, "ออกจากระบบ"));
  }
  if (!VIEWS[view][1].includes(user.role)) view = "report";
  let news = 0;
  if (user.role === "reporter") {
    const seen = getSeen();
    news = (await db.list("tickets")).filter(t => (!LIVE || t.reporter_id === user.id) && isDone(t) && !seen.includes(t.id)).length;
  }
  for (const [key, [label, roles]] of Object.entries(VIEWS))
    if (key !== "password" && roles.includes(user.role))
      nav.append(h("button", { class: key === view ? "" : "ghost", onclick: run(async () => { view = key; editingAsset = null; await render(); }) },
        key === "mine" && news ? `${label} (${news} เรื่องมีความคืบหน้า)` : label));
  $main.replaceChildren();
  await VIEWS[view][2]();
}

function loginView() {
  const email = h("input", { type: "email", autocomplete: "username" });
  const pass = h("input", { type: "password", autocomplete: "current-password" });
  $main.replaceChildren(h("form", { class: "card", onsubmit: e => { e.preventDefault(); run(async () => { await db.signIn(email.value, pass.value); await render(); })(); } },
    h("h2", {}, "เข้าสู่ระบบ"), field("อีเมล", email), field("รหัสผ่าน (ของระบบแจ้งปัญหานี้)", pass), h("button", {}, "เข้าสู่ระบบ")));
}

async function reportView() {
  const kb = await db.list("kb_articles");
  const assets = await db.list("assets");
  const f = {
    device: h("input", { placeholder: "เช่น เครื่องพิมพ์ห้องธุรการ, Wi-Fi, Zoom" }),
    location: h("input", { placeholder: "เช่น ชั้น 2 ห้องธุรการ" }),
    started_when: h("input", { placeholder: "เช่น เช้าวันนี้ 9.00 น." }),
    description: h("textarea", { placeholder: "เช่น สั่งพิมพ์แล้วไม่ออก มีไฟสีแดงกะพริบ ลองปิดเปิดเครื่องแล้ว" })
  };
  const list = h("datalist", { id: "assetlist" }, assets.map(a => h("option", { value: a.name })));
  f.device.setAttribute("list", "assetlist");
  const staff = user.role === "staff";
  const channel = select(CHANNEL, "web"), onBehalf = h("input", { placeholder: "ชื่อผู้แจ้ง" });
  const out = h("div");
  const photo = h("input", { type: "file", accept: "image/*" });

  const check = () => {
    const t = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
    if (!t.device || !t.description) return alert("กรุณาบอกว่าอะไรเสีย และเกิดปัญหาอย่างไร");
    const r = triage(t), arts = suggestArticles(t, kb);
    let sent = false;
    const send = selfSolved => run(async () => {
      if (sent) return;
      sent = true;
      const row = { ...t, summary: r.summary, suggested_category: r.category, suggested_priority: r.priority, missing_info: r.missing, self_solved: selfSolved };
      if (staff) Object.assign(row, { channel: channel.value, reporter_name: onBehalf.value.trim() || user.full_name });
      if (staff && selfSolved) row.status = "resolved";
      try {
        if (photo.files[0]) row.image_path = await db.uploadImage(await shrink(photo.files[0]));
        await db.insert("tickets", row);
      } catch (e) { sent = false; throw e; }
      Object.values(f).forEach(el => el.value = ""); onBehalf.value = ""; photo.value = "";
      out.replaceChildren(h("div", { class: "card" }, selfSolved ? "ดีใจที่แก้ได้แล้ว ระบบจดบันทึกไว้เรียบร้อย" : "ส่งเรื่องแล้ว เจ้าหน้าที่จะตรวจสอบให้"));
    });
    out.replaceChildren(h("div", { class: "card" },
      h("h2", {}, "ตรวจสอบข้อมูลก่อนส่ง"),
      h("div", {}, r.summary),
      h("span", { class: "tag" }, "ประเภทปัญหา: " + r.category),
      h("span", { class: "tag" + (r.priority === "เร่งด่วน" ? " urgent" : "") }, "ความเร่งด่วน: " + r.priority),
      r.missing && h("div", { class: "warn" }, "ถ้าบอกเพิ่มได้จะช่วยให้แก้เร็วขึ้น: " + r.missing + " (กรอกเพิ่มแล้วกดปุ่มดูวิธีแก้อีกครั้ง)"),
      h("h3", {}, "ลองแก้ด้วยตัวเองก่อน"),
      arts.length ? arts.map(a => h("div", { class: "card" }, h("h3", {}, a.title), h("div", { class: "pre" }, a.steps)))
                  : h("div", {}, "ยังไม่มีวิธีแก้สำหรับปัญหานี้ กดส่งเรื่องให้เจ้าหน้าที่ได้เลย"),
      h("button", { onclick: send(false) }, "ส่งเรื่องให้เจ้าหน้าที่"),
      arts.length && r.category !== "รหัสผ่าน/สิทธิ์" ? h("button", { class: "ghost", onclick: send(true) }, "ลองแล้วหาย ไม่ต้องให้เจ้าหน้าที่ช่วย") : null));
  };

  $main.append(h("div", { class: "card" },
    h("h2", {}, "แจ้งปัญหาคอมพิวเตอร์และอินเทอร์เน็ต"),
    h("div", {}, "ทำ 3 ขั้น: 1) กรอกข้อมูล  2) กดปุ่มดูวิธีแก้  3) กดส่งเรื่อง (เรื่องจะยังไม่ถูกส่งจนกว่าจะกดส่ง) ช่องที่มี * ต้องกรอก"),
    h("div", { class: "warn" }, "ห้ามพิมพ์รหัสผ่านในแบบฟอร์มนี้ เจ้าหน้าที่จะไม่ขอรหัสผ่านของคุณ"),
    staff && h("div", { class: "row" }, field("รับแจ้งมาทางไหน", channel), field("ชื่อคนที่แจ้ง (กรณีกรอกแทน)", onBehalf)),
    field("อะไรมีปัญหา *", f.device), list,
    h("div", { class: "row" }, field("อยู่ที่ไหน", f.location), field("เป็นตั้งแต่เมื่อไร", f.started_when)),
    field("เกิดปัญหาอย่างไร *", f.description),
    field("แนบรูป เช่น ภาพหน้าจอที่ขึ้นข้อความผิดพลาด (ไม่บังคับ)", photo),
    h("div", { class: "muted" }, "อย่าถ่ายให้เห็นรหัสผ่านหรือข้อมูลส่วนตัว ระบบย่อรูปให้อัตโนมัติ"),
    h("button", { onclick: check }, "ดูวิธีแก้")), out);
}

async function ticketsView(all) {
  let rows = await db.list("tickets");
  if (!all && LIVE) rows = rows.filter(t => t.reporter_id === user.id);
  const seenBefore = !all ? getSeen() : [];
  if (!all) setSeen(rows.filter(isDone).map(t => t.id));
  const filter = select({ open: "ยังไม่เสร็จ", closed: "เสร็จแล้ว", all: "ทั้งหมด" }, all ? "open" : "all");
  const search = h("input", { type: "search", placeholder: "พิมพ์ชื่อผู้แจ้ง อุปกรณ์ สถานที่ หรืออาการ" });
  const box = h("div");
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = rows.filter(t => (filter.value === "all" || (filter.value === "closed") === (t.status === "closed"))
      && (!q || [t.reporter_name, t.device, t.location, t.description].join(" ").toLowerCase().includes(q)));
    box.replaceChildren(...(shown.length ? shown.map(card) : [h("div", { class: "card" }, "ยังไม่มีเรื่องในรายการนี้")]));
  };
  const card = t => {
    const el = h("div", { class: "card" },
      h("h3", {}, t.summary),
      h("span", { class: "tag" }, STATUS[t.status]),
      h("span", { class: "tag" }, t.category || t.suggested_category + " (ระบบเดา)"),
      h("span", { class: "tag" + ((t.priority || t.suggested_priority) === "เร่งด่วน" ? " urgent" : "") }, t.priority || t.suggested_priority + " (ระบบเดา)"),
      t.self_solved && h("span", { class: "tag" }, "ผู้แจ้งแก้เองได้"),
      h("div", {}, `ผู้แจ้ง: ${t.reporter_name} · ${CHANNEL[t.channel]} · ${fmt(t.created_at)}`),
      h("div", {}, `ที่ไหน: ${t.location || "-"} · เป็นตั้งแต่: ${t.started_when || "-"}`),
      h("div", { class: "pre" }, t.description),
      t.missing_info && h("div", { class: "warn" }, "ควรถามเพิ่ม: " + t.missing_info),
      t.resolution && h("div", { class: "pre" }, "เจ้าหน้าที่แก้ไขโดย: " + t.resolution));
    if (t.image_path) {
      const img = h("img", { class: "attach", hidden: true, alt: "รูปที่แนบ" });
      el.append(h("button", { class: "ghost", onclick: run(async () => { img.src = await db.imageUrl(t.image_path); img.hidden = false; }) }, "ดูรูปที่แนบ"), img);
    }
    if (!all && isDone(t)) {
      el.append(h("div", { class: "ok" }, (seenBefore.includes(t.id) ? "" : "ใหม่: ") + (t.status === "closed" ? "เจ้าหน้าที่แก้ไขและปิดเรื่องนี้แล้ว" : "เจ้าหน้าที่แก้ไขแล้ว รอยืนยันปิดเรื่อง")),
        h("button", { class: "ghost", onclick: run(async () => {
          if (!confirm("แจ้งว่ายังไม่หาย ให้เจ้าหน้าที่ตรวจสอบอีกครั้ง?")) return;
          await db.reopen(t.id); await render();
        }) }, "ยังไม่หาย ขอให้ตรวจอีกครั้ง"));
    }
    if (user.role === "staff") {
      const cat = select(asOptions(CATS), t.category || t.suggested_category);
      const pri = select(asOptions(PRIORITIES), t.priority || t.suggested_priority);
      const st = select(STATUS, t.status);
      const res = h("textarea", { value: t.resolution });
      el.append(h("div", { class: "row" }, field("ประเภทปัญหา", cat), field("ด่วนแค่ไหน", pri), field("ตอนนี้ถึงขั้นไหน", st)),
        field("แก้ไขอย่างไร", res),
        h("button", { onclick: run(async () => { await db.update("tickets", t.id, { category: cat.value, priority: pri.value, status: st.value, resolution: res.value }); await render(); }) }, "บันทึก"));
    }
    return el;
  };
  filter.onchange = draw;
  search.oninput = draw;
  $main.append(h("div", { class: "card" }, h("div", { class: "row" }, field("แสดง", filter), field("ค้นหา", search))), box);
  draw();
}

async function kbView() {
  const rows = await db.list("kb_articles");
  const staff = user.role === "staff";
  const editor = a => {
    const title = h("input", { value: a.title || "" });
    const cat = select(asOptions(CATS), a.category);
    const keys = h("input", { value: a.keywords || "", placeholder: "คำที่ผู้ใช้น่าจะพิมพ์ คั่นด้วย , เช่น ปริ้น,printer" });
    const steps = h("textarea", { value: a.steps || "" });
    const save = approved => run(async () => {
      if (!title.value.trim() || !steps.value.trim()) return alert("กรุณากรอกชื่อปัญหาและวิธีแก้");
      const row = { title: title.value.trim(), category: cat.value, keywords: keys.value, steps: steps.value, approved };
      a.id ? await db.update("kb_articles", a.id, row) : await db.insert("kb_articles", row);
      await render();
    });
    return h("details", { class: "card" },
      h("summary", {}, a.id ? `${a.approved ? "✔ ผู้ใช้เห็นแล้ว" : "ผู้ใช้ยังไม่เห็น"} : ${a.title}` : "+ เพิ่มวิธีแก้ใหม่"),
      field("ชื่อปัญหา", title), field("ประเภทปัญหา", cat), field("คำค้นหา", keys), field("วิธีแก้ทีละขั้น", steps),
      h("button", { onclick: save(true) }, "บันทึกและให้ผู้ใช้เห็น"),
      h("button", { class: "ghost", onclick: save(false) }, "บันทึกไว้ก่อน (ผู้ใช้ยังไม่เห็น)"),
      a.id && h("button", { class: "ghost", onclick: run(async () => {
        if (!confirm(`ลบวิธีแก้ "${a.title}" ?\n(ลบแล้วกู้คืนไม่ได้)`)) return;
        await db.remove("kb_articles", a.id); await render();
      }) }, "ลบวิธีแก้นี้"));
  };
  if (staff) $main.append(editor({}), ...rows.map(editor));
  else {
    const ok = rows.filter(a => a.approved);
    $main.append(...(ok.length ? ok.map(a => h("div", { class: "card" }, h("h3", {}, a.title), h("span", { class: "tag" }, a.category), h("div", { class: "pre" }, a.steps)))
                              : [h("div", { class: "card" }, "ยังไม่มีวิธีแก้ปัญหาให้อ่าน")]));
  }
}

let editingAsset = null;
async function assetsView() {
  const rows = await db.list("assets");
  const name = h("input"), kind = select(asOptions(["อุปกรณ์", "โปรแกรม"])), loc = h("input");
  const rowView = a => {
    if (editingAsset !== a.id) {
      return h("tr", {}, h("td", {}, a.name), h("td", {}, a.kind), h("td", {}, a.location || ""),
        h("td", { class: "actions" },
          h("button", { class: "ghost", onclick: () => { editingAsset = a.id; render(); } }, "แก้ไข"),
          h("button", { class: "ghost", onclick: run(async () => {
            if (!confirm(`ลบ "${a.name}" ออกจากรายการ?\n(เรื่องที่แจ้งไปแล้วไม่ถูกลบ)`)) return;
            await db.remove("assets", a.id); await render();
          }) }, "ลบ")));
    }
    const n = h("input", { value: a.name }), k = select(asOptions(["อุปกรณ์", "โปรแกรม"]), a.kind), l = h("input", { value: a.location || "" });
    return h("tr", {}, h("td", {}, n), h("td", {}, k), h("td", {}, l),
      h("td", { class: "actions" },
        h("button", { onclick: run(async () => {
          if (!n.value.trim()) return alert("กรุณากรอกชื่อ");
          await db.update("assets", a.id, { name: n.value.trim(), kind: k.value, location: l.value.trim() });
          editingAsset = null; await render();
        }) }, "บันทึก"),
        h("button", { class: "ghost", onclick: () => { editingAsset = null; render(); } }, "ยกเลิก")));
  };
  $main.append(h("div", { class: "card" }, h("div", { class: "row" }, field("ชื่อ", name), field("ประเภท", kind), field("สถานที่", loc)),
    h("button", { onclick: run(async () => { if (!name.value.trim()) return; await db.insert("assets", { name: name.value.trim(), kind: kind.value, location: loc.value.trim() }); await render(); }) }, "เพิ่ม")),
    h("div", { class: "card" }, h("table", {}, h("tr", {}, ["ชื่อ", "ประเภท", "สถานที่", ""].map(x => h("th", {}, x))),
      rows.map(rowView))));
}

async function passwordView() {
  const p1 = h("input", { type: "password", autocomplete: "new-password" }), p2 = h("input", { type: "password", autocomplete: "new-password" });
  $main.append(h("div", { class: "card", style: "max-width:460px;margin:0 auto" },
    h("h3", {}, "เปลี่ยนรหัสผ่าน"),
    h("p", { class: "muted" }, "ตั้งรหัสผ่านใหม่ที่จำง่ายสำหรับคุณ ยาวอย่างน้อย 8 ตัวอักษร และไม่ซ้ำกับรหัสที่ใช้ที่อื่น"),
    field("รหัสผ่านใหม่", p1), field("พิมพ์รหัสผ่านใหม่อีกครั้ง", p2),
    h("button", { onclick: run(async () => {
      if (p1.value.length < 8) return alert("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร");
      if (p1.value !== p2.value) return alert("รหัสผ่านสองช่องไม่ตรงกัน");
      await db.changePassword(p1.value);
      alert("เปลี่ยนรหัสผ่านเรียบร้อย ครั้งหน้าให้เข้าสู่ระบบด้วยรหัสใหม่");
      view = "report"; await render();
    }) }, "บันทึกรหัสผ่านใหม่"),
    h("button", { class: "ghost", onclick: run(async () => { view = "report"; await render(); }) }, "ยกเลิก")));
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
      return h("div", { class: "card" }, h("h3", {}, title), Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => h("div", { class: "bar" },
        h("span", {}, k), h("span", { class: "track" }, h("span", { class: "fill", style: `width:${n * 100 / Math.max(...Object.values(m))}%` })), h("b", {}, String(n)))),
        current.length ? null : h("div", {}, "ยังไม่มีข้อมูลในเดือนนี้"));
    };
    out.replaceChildren(
      h("div", { class: "row" },
        stat("เรื่องที่แจ้งทั้งหมด", current.length),
        stat("เสร็จเรียบร้อยแล้ว", current.filter(t => t.status === "closed").length),
        stat("ผู้แจ้งแก้เองได้", pct(current.filter(t => t.self_solved).length, current.length)),
        stat("ระบบคัดประเภทปัญหาได้ถูกต้อง", pct(confirmed.filter(t => t.category === t.suggested_category).length, confirmed.length)),
        stat("เฉลี่ยรอเจ้าหน้าที่รับเรื่อง", avg)),
      group("ประเภทปัญหาที่พบ", t => t.category || t.suggested_category),
      group("ความด่วนของเรื่อง", t => t.priority || t.suggested_priority),
      group("แจ้งเข้ามาทางไหน", t => CHANNEL[t.channel]));
  };
  const csv = () => {
    const cols = ["id", "created_at", "reporter_name", "channel", "device", "location", "description", "suggested_category", "category", "priority", "status", "self_solved", "resolution", "confirmed_at", "closed_at"];
    // ใส่ ' นำหน้าค่าที่ Excel อาจตีความเป็นสูตร
    const cell = v => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const text = [cols.join(","), ...current.map(t => cols.map(c => cell(t[c])).join(","))].join("\r\n");
    h("a", { href: URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" })), download: `helpdesk-${month.value}.csv` }).click();
  };
  month.onchange = draw;
  $main.append(h("div", { class: "card" }, h("h2", {}, "สรุปประจำเดือน"), field("เดือน", month),
    h("button", { onclick: () => window.print() }, "พิมพ์ หรือบันทึกเป็น PDF"), h("button", { class: "ghost", onclick: csv }, "ดาวน์โหลดเป็นไฟล์ตาราง (Excel)")), out);
  draw();
}

run(render)();
