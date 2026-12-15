/* Curriculum v2 (Intern X-AI PDF with Orientation & GitHub, 2026-12-09) — ADD ONLY.
 *
 * Adds Unit 00 (orientation), Unit 01A (GitHub & Deployment) and a Revision
 * Week after every unit to both InternX-AI courses (Course → CourseModule →
 * Chapter → Lesson, the curriculum the Calendar / recordings / learner
 * "Full curriculum" read), and the same sessions to the teacher "Full
 * tracker" (AssessmentCurriculumSession, FOUNDATION + ELITE tracks).
 * Existing units, chapters and lessons are NOT touched.
 *
 * Idempotent (upsert by title). Every id it creates is written to
 * --log <file> so --remove <file> can take exactly those back out.
 *
 * Usage (from backend/):
 *   node scripts/addCurriculumV2.cjs --dry
 *   node scripts/addCurriculumV2.cjs --log ../../curriculum-v2-created.json
 *   node scripts/addCurriculumV2.cjs --remove ../../curriculum-v2-created.json
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });

const { FOUNDATION_V2, ELITE_V2_EXTRA } = require('./data/internxCurriculumV2');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const opt = (f) => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : null);
const LOG = opt('--log');
const REMOVE = opt('--remove');

const COURSES = [
  { title: 'InternX-AI — Foundation Plan (6 Month)', units: FOUNDATION_V2, track: 'FOUNDATION' },
  { title: 'InternX-AI — Elite Plan (12 Month)', units: [...FOUNDATION_V2, ...ELITE_V2_EXTRA], track: 'ELITE' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bulletsToHtml = (points) => (points && points.length ? `<ul>${points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '');
const unitNo = (s) => {
  const m = String(s || '').match(/Unit\s*0*(\d+)(A)?/i);
  return m ? `${Number(m[1])}${m[2] ? 'A' : ''}` : null;
};

(async () => {
  await mongoose.connect(process.env.DATABASE);
  require('../src/config/multiDb').installMultiDbRouting();
  for (const f of ['Course', 'CourseModule', 'Chapter', 'Lesson', 'assessments/AssessmentCurriculumSession']) require(`../src/models/appModels/lms/${f}`);
  const Course = mongoose.model('Course');
  const CourseModule = mongoose.model('CourseModule');
  const Chapter = mongoose.model('Chapter');
  const Lesson = mongoose.model('Lesson');
  const ACS = mongoose.model('AssessmentCurriculumSession');

  if (REMOVE) {
    const log = JSON.parse(fs.readFileSync(REMOVE, 'utf8'));
    const r1 = await Lesson.deleteMany({ _id: { $in: log.lessons } });
    const r2 = await Chapter.deleteMany({ _id: { $in: log.chapters } });
    const r3 = await CourseModule.deleteMany({ _id: { $in: log.modules } });
    const r4 = await ACS.deleteMany({ _id: { $in: log.tracker } });
    for (const [id, order] of Object.entries(log.trackerOrderBefore || {})) await ACS.updateOne({ _id: id }, { $set: { order } });
    console.log(`removed lessons ${r1.deletedCount}, chapters ${r2.deletedCount}, modules ${r3.deletedCount}, tracker ${r4.deletedCount}; tracker order restored`);
    await mongoose.disconnect();
    return;
  }

  const created = { modules: [], chapters: [], lessons: [], tracker: [], trackerOrderBefore: {} };
  const track = (bucket, doc, isNew) => { if (isNew) created[bucket].push(String(doc._id)); };

  for (const c of COURSES) {
    const course = await Course.findOne({ title: c.title, removed: false }).lean();
    if (!course) throw new Error(`Course not found: ${c.title}`);
    console.log(`\n${DRY ? 'DRY' : 'ADD'} — ${course.title}`);

    // existing units are tagged 'unit' explicitly (default anyway)
    if (!DRY) await CourseModule.updateMany({ course: course._id, removed: false, kind: { $exists: false } }, { $set: { kind: 'unit' } });

    for (const u of c.units) {
      const hours = u.chapters.reduce((a, b) => a + (b.hours || 0), 0);
      const description = `[${u.kind === 'revision' ? 'Revision week' : u.kind === 'orientation' ? 'Orientation · Week 0' : 'Unit'} · Week ${u.weeks} · ${u.chapters.length} sessions · ${hours} hr]\n${u.overview}`;
      console.log(`  [${u.order}] ${u.title} (${u.kind}) — ${u.chapters.length} sessions${u.assessment ? ' + assessment' : ''}`);
      if (DRY) continue;
      const had = await CourseModule.findOne({ course: course._id, title: u.title, removed: false }).select('_id').lean();
      const mod = await CourseModule.findOneAndUpdate(
        { course: course._id, title: u.title, removed: false },
        { $set: { description, hours, order: u.order, kind: u.kind, updated: new Date() }, $setOnInsert: { course: course._id, created: new Date() } },
        { upsert: true, new: true }
      );
      track('modules', mod, !had);
      const list = [...u.chapters, ...(u.assessment ? [{ sessionLabel: 'Assessment', title: u.assessment.title, hours: null, points: u.assessment.brief }] : [])];
      let order = 10;
      for (const ch of list) {
        const hadCh = await Chapter.findOne({ module: mod._id, title: ch.title, removed: false }).select('_id').lean();
        const chapter = await Chapter.findOneAndUpdate(
          { module: mod._id, title: ch.title, removed: false },
          {
            $set: { description: `Session ${ch.sessionLabel}${ch.hours ? ` · ${ch.hours} hr` : ''}`, sessionLabel: ch.sessionLabel, hours: ch.hours, order, updated: new Date() },
            $setOnInsert: { course: course._id, module: mod._id, created: new Date() },
          },
          { upsert: true, new: true }
        );
        track('chapters', chapter, !hadCh);
        const lesson = await Lesson.findOne({ chapter: chapter._id, removed: false });
        if (lesson) {
          lesson.title = ch.title;
          lesson.content = bulletsToHtml(ch.points);
          lesson.updated = new Date();
          await lesson.save();
        } else {
          const l = await Lesson.create({ course: course._id, module: mod._id, chapter: chapter._id, title: ch.title, type: 'text', content: bulletsToHtml(ch.points), order: 0, published: true });
          track('lessons', l, true);
        }
        order += 10;
      }
    }
    if (!DRY) {
      const modCount = await CourseModule.countDocuments({ course: course._id, removed: false });
      const chCount = await Chapter.countDocuments({ course: course._id, removed: false });
      await Course.updateOne({ _id: course._id }, { $set: { modules: modCount, lessons: chCount, updated: new Date() } });
      console.log(`  → ${modCount} modules, ${chCount} chapters`);
    }
  }

  // ── teacher "Full tracker" (AssessmentCurriculumSession) ──────────────────
  // FOUNDATION track: Unit 00 … Revision 07 woven in after each unit.
  // ELITE track holds only Units 8–13 → their revision weeks go after each.
  for (const [trackName, units] of [['FOUNDATION', FOUNDATION_V2], ['ELITE', ELITE_V2_EXTRA]]) {
    const rows = await ACS.find({ track: trackName }).sort({ order: 1 }).lean();
    const base = rows.length ? rows[0].order : 1;
    const known = new Set(rows.map((r) => r.title));
    const lastIndexOfUnit = (n) => {
      let at = -1;
      rows.forEach((r, i) => { if (unitNo(r.unit) === n) at = i; });
      return at;
    };
    // place each v2 unit after the unit it follows (00 → first; 01A after 1; rev N after N; rev 1A after 01A)
    const inserts = []; // { afterIdx, unitLabel, items }
    for (const u of units) {
      const items = u.chapters.filter((x) => !known.has(x.title));
      if (!items.length) continue;
      const n = unitNo(u.title.replace(/^Revision Week — /, ''));
      const unitLabel = `${u.title.replace(/ — .*$/, '').replace(/^Revision Week/, `Revision Week (Unit ${n})`)}: ${u.title.split(' — ').slice(1).join(' — ') || u.title}`;
      let afterIdx;
      if (u.kind === 'orientation') afterIdx = -1;
      else if (u.kind === 'unit') afterIdx = lastIndexOfUnit(n.replace('A', '')); // 01A after Unit 1 (+ its revision, handled by ordering below)
      else afterIdx = lastIndexOfUnit(n.replace('A', ''));
      inserts.push({ afterIdx, rank: u.order, unitLabel, items });
    }
    if (!inserts.length) { console.log(`\ntracker ${trackName}: nothing new`); continue; }
    // build the new sequence
    const seq = [];
    const byAfter = new Map();
    inserts.sort((a, b) => a.rank - b.rank).forEach((ins) => {
      if (!byAfter.has(ins.afterIdx)) byAfter.set(ins.afterIdx, []);
      byAfter.get(ins.afterIdx).push(ins);
    });
    const pushIns = (k) => (byAfter.get(k) || []).forEach((ins) => ins.items.forEach((it) => seq.push({ newRow: true, unit: ins.unitLabel, it })));
    pushIns(-1);
    rows.forEach((r, i) => { seq.push({ row: r }); pushIns(i); });
    console.log(`\ntracker ${trackName}: ${rows.length} → ${seq.length} sessions`);
    if (DRY) continue;
    let order = base;
    for (const s of seq) {
      if (s.row) {
        if (s.row.order !== order) { created.trackerOrderBefore[s.row._id] = s.row.order; await ACS.updateOne({ _id: s.row._id }, { $set: { order } }); }
      } else {
        const id = crypto.randomUUID();
        await ACS.create({ _id: id, code: s.it.sessionLabel, unit: s.unit, title: s.it.title, hours: s.it.hours || 1.5, order, track: trackName });
        created.tracker.push(id);
      }
      order += 1;
    }
  }

  if (!DRY && LOG) {
    fs.writeFileSync(LOG, JSON.stringify(created, null, 2));
    console.log(`\ncreated ids → ${LOG}`);
  }
  console.log(`\nmodules +${created.modules.length}, chapters +${created.chapters.length}, lessons +${created.lessons.length}, tracker +${created.tracker.length}`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
