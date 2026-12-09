// ชั้นข้อมูล: Supabase (ใช้งานจริง) หรือ localStorage (โหมดทดลอง)
const LIVE = !!(window.CONFIG.SUPABASE_URL && window.CONFIG.SUPABASE_ANON_KEY);

function demoDb() {
  const KEY = "helpdesk-demo";
  const seed = () => ({
    tickets: [], assets: [],
    kb_articles: [
      { id: 1, title: "เครื่องพิมพ์ไม่พิมพ์งาน", category: "เครื่องพิมพ์", keywords: "เครื่องพิมพ์,ปริ้น,printer,กระดาษติด,หมึก", steps: "1. ตรวจว่าเครื่องเปิดอยู่\n2. ตรวจกระดาษและหมึก\n3. ยกเลิกงานค้างแล้วปิดเปิดใหม่", approved: true },
      { id: 2, title: "เชื่อมต่อ Wi-Fi ไม่ได้", category: "เครือข่าย/Wi-Fi", keywords: "wifi,wi-fi,ไวไฟ,อินเทอร์เน็ต,เน็ต", steps: "1. ปิดเปิด Wi-Fi\n2. Forget network แล้วเชื่อมต่อใหม่\n3. รีสตาร์ตเครื่อง", approved: true }
    ]
  });
  let mem = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || mem || seed(); } catch { return mem || seed(); } };
  const save = d => { mem = d; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };
  let role = "reporter";
  const me = () => ({ id: "demo", full_name: "ผู้ใช้ทดลอง", role });
  return {
    setDemoRole(r) { role = r; },
    async changePassword() {},
    async uploadImage(blob) { return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }); },
    async imageUrl(path) { return path; },
    async reopen(id) {
      const d = load(), r = d.tickets.find(x => x.id === id);
      if (r) { r.status = "new"; r.closed_at = null; r.description += "\n[ผู้แจ้งแจ้งว่ายังไม่หาย]"; save(d); }
    },
    async me() { return me(); },
    async list(table) { return (load()[table] || []).slice().sort((a, b) => b.id - a.id); },
    async insert(table, row) {
      const d = load();
      const base = { id: Date.now(), created_at: new Date().toISOString() };
      if (table === "tickets") Object.assign(base, { reporter_name: me().full_name, channel: "web", category: null, priority: null, resolution: "", status: row.self_solved ? "resolved" : "new", self_solved: false, confirmed_at: null, closed_at: null });
      d[table].push({ ...base, ...row }); save(d);
    },
    async update(table, id, patch) {
      const d = load(), r = d[table].find(x => x.id === id);
      if (table === "tickets") {
        if (patch.category && !r.confirmed_at) r.confirmed_at = new Date().toISOString();
        if (patch.status === "closed" && r.status !== "closed") r.closed_at = new Date().toISOString();
        if (patch.status && patch.status !== "closed") r.closed_at = null;
      }
      Object.assign(r, patch); save(d);
    },
    async remove(table, id) {
      const d = load(); d[table] = d[table].filter(x => x.id !== id); save(d);
    }
  };
}

function liveDb() {
  const sb = window.supabase.createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_ANON_KEY);
  const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async signIn(email, password) { check(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async uploadImage(blob) {
      const { data } = await sb.auth.getSession();
      const path = `${data.session.user.id}/${Date.now()}.jpg`;
      const { error } = await sb.storage.from("ticket-images").upload(path, blob, { contentType: "image/jpeg" });
      if (error) throw new Error("แนบรูปไม่สำเร็จ: " + error.message);
      return path;
    },
    async imageUrl(path) {
      const { data, error } = await sb.storage.from("ticket-images").createSignedUrl(path, 300);
      if (error) throw new Error("เปิดรูปไม่ได้: " + error.message);
      return data.signedUrl;
    },
    async reopen(id) { check(await sb.rpc("reopen_my_ticket", { tid: id })); },
    async changePassword(pw) { check(await sb.auth.updateUser({ password: pw })); },
    async me() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      return check(await sb.from("profiles").select("*").eq("id", data.session.user.id).single());
    },
    async list(table) {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const page = check(await sb.from(table).select("*").order("id", { ascending: false }).range(from, from + 999));
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    },
    async insert(table, row) { check(await sb.from(table).insert(row)); },
    async update(table, id, patch) { check(await sb.from(table).update(patch).eq("id", id).select().single()); },
    async remove(table, id) {
      const r = check(await sb.from(table).delete().eq("id", id).select());
      if (!r || !r.length) throw new Error("ลบไม่สำเร็จ (ไม่มีสิทธิ์หรือไม่พบรายการ)");
    }
  };
}
