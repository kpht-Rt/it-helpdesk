// ตัวช่วยคัดแยกแบบกฎ/คำสำคัญ (ทำงานในเบราว์เซอร์ ไม่มีค่าใช้จ่าย ไม่ส่งข้อมูลออกไปบริการ AI)
const CATEGORIES = {
  "เครื่องพิมพ์": ["เครื่องพิมพ์","ปริ้น","ปริ๊น","พิมพ์ไม่","พิมพ์งาน","printer","หมึก","กระดาษติด","สแกน"],
  "เครือข่าย/Wi-Fi": ["wifi","wi-fi","ไวไฟ","อินเทอร์เน็ต","อินเตอร์เน็ต","เน็ต","เครือข่าย","สัญญาณ","lan"],
  "รหัสผ่าน/สิทธิ์": ["รหัสผ่าน","password","ลืมรหัส","authen","ล็อกอิน","login","เข้าระบบไม่","สิทธิ์","msu.ac.th"],
  "ประชุมออนไลน์": ["ประชุม","zoom","meet","teams","ไมค์","กล้อง","webex"],
  "คอมพิวเตอร์/อุปกรณ์": ["คอม","โน้ตบุ๊ก","โน๊ตบุ๊ค","notebook","จอ","เมาส์","คีย์บอร์ด","เปิดไม่ติด","ค้าง","ช้า","แบต","โปรเจคเตอร์"],
  "โปรแกรม/ระบบสารสนเทศ": ["โปรแกรม","ระบบสารสนเทศ","office","word","excel","ติดตั้ง","license","ไวรัส","เว็บ"]
};
const PRIORITIES = ["เร่งด่วน","สูง","ปกติ"];
const URGENT = ["ด่วน","ทั้งห้อง","ทั้งศูนย์","ทุกคน","ทุกเครื่อง","ควัน","ไหม้","ไฟช็อต","ข้อมูลหาย","ถูกแฮก","โดนแฮก","ไวรัส"];
const HIGH = ["ใช้งานไม่ได้","เปิดไม่ติด","ทำงานไม่ได้","วันนี้","กำลังประชุม","เข้าระบบไม่"];

function countHits(text, words) {
  return words.filter(w => text.includes(w.toLowerCase())).length;
}

function triage(t) {
  const text = `${t.device} ${t.description}`.toLowerCase();
  let category = "อื่น ๆ", best = 0;
  for (const [name, words] of Object.entries(CATEGORIES)) {
    const n = countHits(text, words);
    if (n > best) { best = n; category = name; }
  }
  const priority = countHits(text, URGENT) ? "เร่งด่วน" : countHits(text, HIGH) ? "สูง" : "ปกติ";
  const missing = [];
  if (!t.device.trim()) missing.push("อุปกรณ์/โปรแกรมใด");
  if (t.description.trim().length < 20) missing.push("อาการอย่างละเอียด");
  if (!t.started_when.trim()) missing.push("เริ่มเป็นเมื่อไร");
  if (!t.location.trim()) missing.push("สถานที่/ห้อง");
  const short = t.description.trim().replace(/\s+/g, " ");
  const summary = `${t.device || "ไม่ระบุอุปกรณ์"}: ${short.length > 90 ? short.slice(0, 90) + "…" : short}`;
  return { category, priority, missing: missing.join(", "), summary };
}

// แนะนำจากบทความที่อนุมัติแล้วเท่านั้น
function suggestArticles(t, articles) {
  const text = `${t.device} ${t.description}`.toLowerCase();
  return articles
    .filter(a => a.approved)
    .map(a => ({ a, score: countHits(text, a.keywords.split(",").map(s => s.trim()).filter(Boolean)) }))
    .filter(x => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, 3)
    .map(x => x.a);
}
