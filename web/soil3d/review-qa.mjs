import { SOURCE_QUESTIONS } from './review-evidence.mjs';
import { calculateReview } from './review-calcs.mjs';
import { resultsMatchReview } from './review-bridge.mjs';

const clean = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const number = value => Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 6 }) : '—';
const unique = values => [...new Set(values)];
const liveSpecs = [
  { id: 'live-geometry', question: 'ความสูง ระยะราบ และความยาวผิวลาดคำนวณอย่างไร?', keywords: ['ความสูงลาด', 'ความยาวผิวลาด', 'ระยะลาด', 'มุมลาด', 'slope geometry', 'ความยาวลาด'], ids: ['geometry-height', 'geometry-run', 'geometry-length', 'geometry-angle'] },
  { id: 'live-rock', question: 'ปริมาตรและน้ำหนักแผ่นหินบนลาดในช่วงทดลองเท่าไร?', keywords: ['ปริมาตรหิน', 'ปริมาตรแผ่นหิน', 'น้ำหนักหิน', 'หินในช่วงทดลอง', 'rock volume'], ids: ['rock-volume', 'rock-weight'] },
  { id: 'live-water', question: 'แรงดันน้ำและแรงลัพธ์บนผิวลาดคำนวณอย่างไร?', keywords: ['แรงดันน้ำ', 'แรงน้ำ', 'แรงลัพธ์น้ำ', 'hydrostatic', 'จุดกระทำแรง', 'water pressure'], ids: ['water-toe-pressure', 'water-horizontal', 'water-vertical', 'water-normal', 'water-centre'] },
  { id: 'live-head', question: 'น้ำในดินกับน้ำแม่น้ำต่างกัน ให้ผลต่างแรงดันเท่าไร?', keywords: ['ผลต่างแรงดัน', 'ผลต่าง head', 'แรงดันสุทธิ', 'head ในดิน', 'pressure difference'], ids: ['water-net-pressure', 'water-net-horizontal'] },
  { id: 'live-load', question: 'Surcharge ที่กำลังใช้แปลงเป็น kPa และแรงรวมเท่าไร?', keywords: ['surcharge', 'แรงรวมโหลด', 'แปลงโหลด', 'แรงกดเพิ่ม', 'ตันต่อตารางเมตร', 'tf/m2', 'tf/m²'], ids: ['load-surcharge', 'load-patch'] },
  { id: 'live-datum', question: 'ระดับน้ำหน้า 16 กับแบบต่างกันเท่าไร แปลง datum เดียวได้ไหม?', keywords: ['datum', 'ระดับอ้างอิง', 'ระดับน้ำต่าง', 'หน้า 16 กับแบบ', '128.16', '124.01', '122.01', 'กระทบยอดระดับ'], ids: ['datum-high', 'datum-survey', 'datum-low'] },
  { id: 'live-unit', question: 'หน่วยน้ำหนักหินในหน้า 1 กับหน้า 16 สอดคล้องกันหรือไม่?', keywords: ['หน่วยน้ำหนักหิน', '2.2', '21.57463', 'g≈10', 'แปลงน้ำหนักจำเพาะ'], ids: ['unit-rock', 'unit-rock-difference'] },
  { id: 'live-fs', question: 'FS เดิมแต่ละกรณีเกินเกณฑ์ในรายการคำนวณเท่าไร?', keywords: ['fs', 'factor of safety', 'แฟกเตอร์', '2.164', '2.588', '3.378', 'เกณฑ์เสถียรภาพ'], ids: ['reported-fs-existing', 'reported-fs-revetment', 'reported-fs-drawdown'] },
  { id: 'live-lab', question: 'ค่า Qu/2 ของ BH-8 ใช้เป็น c′ ได้หรือไม่?', keywords: ['qu/2', 'bh-8', 'bh8', 'undrained', '22.555295'], ids: ['lab-bh8-strength', 'effective-soil'] },
];

function liveQuestions(review, results) {
  const questions = liveSpecs.map(spec => {
    const items = spec.ids.map(id => review.items.find(item => item.id === id)).filter(Boolean);
    const lines = items.map(item => item.status === 'blocked'
      ? `${item.title}: ยังตอบเป็นค่าคำนวณไม่ได้ — ${item.explanation}`
      : `${item.title}: ${item.formula}; ${item.substitution} = ${number(item.value)} ${item.unit}. ${item.explanation}`);
    return {
      id: spec.id, question: spec.question, keywords: spec.keywords,
      answer: 'จากค่าที่ตั้งอยู่ในโปรแกรมขณะนี้ (ช่องค้นไม่เปลี่ยนตัวแปร):\n' + lines.join('\n\n') +
        '\n\nขอบเขต: ' + unique(items.flatMap(item => item.assumptions || [])).join(' · '),
      sourceIds: unique(items.flatMap(item => item.sourceIds || [])), calculationIds: spec.ids,
      status: items.some(item => item.status === 'blocked') ? 'unresolved' : 'qualified',
    };
  });
  const matched = resultsMatchReview(review, results);
  questions.push({
    id: 'live-fem', question: 'ผล 3D ตอนนี้เคลื่อนตัวเท่าไร และบอกว่าเขื่อนปลอดภัยได้ไหม?',
    keywords: ['ผล 3d', 'ผล3d', 'เคลื่อนตัว', 'displacement', 'ทรุดตัว', 'fem', 'ปลอดภัย', 'รับรอง', 'เซ็นแบบ', 'ก่อสร้างได้'],
    sourceIds: ['calc-soils', 'calc-fs-revetment', 'calc-fs-drawdown'], calculationIds: ['global-fs'], status: 'qualified',
    answer: (matched
      ? 'ผลจากการรันที่ตรงกับค่าปัจจุบัน: ' + results.cases.map(c => `${c.label}: max |Δu| = ${number(c.summary.maxDisplacementMm)} mm (relative residual ${c.solver.relativeResidual.toExponential(3)})`).join('; ') + `. Input SHA-256: ${results.projectHash || 'ไม่ได้บันทึก'}.`
      : 'ยังไม่มีผล 3D ที่ลู่เข้าและตรงกับค่าปัจจุบัน กรุณารัน 4 กรณีก่อน ตัวเลขจากการรันเก่าจะไม่ใช้ตอบคำถามนี้.') +
      '\n\nΔu เป็นผลต่างจากสมดุลอ้างอิงในแบบจำลองยืดหยุ่นเชิงเส้นของดินเนื้อเดียว ค่าดิน E, ν, c′, φ′ เป็นค่าทดลอง ไม่ใช่การทรุดตัวสะสมที่ทำนายของ S6006 และไม่ใช่ global FS. ผลนี้จึงไม่ยืนยันว่าก่อสร้างได้หรือรับรองความปลอดภัย ต้องตรวจชั้นดิน/แรงดันน้ำ/ลำดับก่อสร้าง เสถียรภาพรวม การกัดเซาะ และส่วนโครงสร้างที่เกี่ยวข้องโดยวิศวกรผู้ออกแบบ.',
  });
  return questions;
}

function scoreQuestion(query, question) {
  const title = clean(question.question);
  if (title === query) return 1000;
  let score = 0;
  for (const keyword of question.keywords || []) {
    const k = clean(keyword);
    if (query === k) { score += 80; continue; }
    // Short ASCII engineering acronyms must match a word, not an unrelated word.
    const hit = /^[a-z]{1,3}$/.test(k)
      ? new RegExp(`(^|[^a-z])${k}([^a-z]|$)`, 'i').test(query)
      : (k.length >= 2 || k === 'ν') && query.includes(k);
    if (hit) score += Math.min(30, Math.max(10, 5 + k.length));
  }
  if (query.length >= 5 && title.includes(query)) score += 20;
  return score;
}

/** Deterministic evidence retrieval, deliberately not a generative chat service.
 * All returned text is either reviewed source prose or the current pure-calculation
 * output. Unrecognized questions and requested what-if values are never invented.
 */
export function searchQuestions(query, { review = calculateReview(), results = null } = {}) {
  review = calculateReview(review?.inputs ?? {});
  const q = clean(query).slice(0, 1000);
  if (!q) return { kind: 'empty', matches: [], message: 'เลือกคำถามตัวอย่าง หรือพิมพ์หัวข้อที่ต้องการตรวจ เช่น FS, แรงดันน้ำ, BH-8 หรือ datum' };
  const trial = String(query).normalize('NFC').toLowerCase().replace(/(?:หน้า|page|p\.)\s*\d+/gi, '');
  if (/(ถ้า|หาก|เปลี่ยน|กำหนด|สมมติ|\bif\b|\bwhen\b)/i.test(trial) && /\d/.test(trial) &&
      /(น้ำ|ระดับ|ความสูง|ความหนา|ความลาด|surcharge|โหลด|แรงกด|ความยาว|ขนาด|water|load|height|slope)/i.test(trial)) {
    return { kind: 'unresolved', matches: [], message: 'คำถามนี้ระบุค่าทดลองใหม่ กรุณาแก้ตัวแปรในหน้า “รายการคำนวณ” ก่อน แล้วถามผลจากค่าปัจจุบัน ช่องค้นคำตอบไม่ได้เปลี่ยนตัวเลขหรือรันแบบจำลองจากข้อความอัตโนมัติ' };
  }
  const candidates = [...liveQuestions(review, results), ...SOURCE_QUESTIONS];
  const ranked = candidates.map((question, index) => ({ question, index, score: scoreQuestion(q, question) }))
    .filter(item => item.score >= 9).sort((a, b) => b.score - a.score || a.index - b.index);
  if (!ranked.length) return {
    kind: 'unresolved', matches: [],
    message: 'ยังไม่มีคำตอบที่ตรวจทานสำหรับคำถามนี้ จึงไม่สร้างตัวเลขหรือข้อสรุปเพิ่ม กรุณาระบุหัวข้อ/หน้าของรายการคำนวณ หรือนำคำถามนี้ให้ผู้ออกแบบยืนยัน',
  };
  return {
    kind: 'matched', matches: ranked.slice(0, 3).map(item => item.question),
    message: 'ค้นจากคำตอบที่ตรวจทานและสูตรในโปรแกรม ไม่ใช่แชต AI ที่สร้างคำตอบใหม่ คลิกหลักฐานเพื่อเปิดหน้าเอกสาร และตรวจสมมติฐานก่อนตีความผล',
  };
}

export function questionById(id, { review = calculateReview(), results = null } = {}) {
  const current = calculateReview(review?.inputs ?? {});
  return [...liveQuestions(current, results), ...SOURCE_QUESTIONS].find(question => question.id === id) || null;
}

export function questionSuggestions() {
  return [liveSpecs[5].question, liveSpecs[7].question, liveSpecs[2].question, liveSpecs[4].question,
    'ผล 3D ตอนนี้เคลื่อนตัวเท่าไร และบอกว่าเขื่อนปลอดภัยได้ไหม?'];
}
