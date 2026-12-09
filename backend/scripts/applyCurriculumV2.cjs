/* Curriculum v2 roll-out (user ask 2026-12-09, Surya Supp. Manager's list of
 * what each batch actually taught today):
 *
 *   DEC262330PM  2:00–3:30  Python revisions          → R1.1 (Revision Week — Unit 01)
 *   Aug264530PM  4:00–5:30  Unsupervised learning     → S72  (Clustering Keywords)
 *   Sep266730PM  6:00–7:30  NLP & LLM revisions       → R2.1 (Revision Week — Unit 02)
 *   Jul268930PM  8:00–9:30  ML revisions              → R4.1 (Revision Week — Unit 04)
 *
 * 1. snapshot which assessments each running batch has open by its unit %
 * 2. add the v2 curriculum (scripts/addCurriculumV2.cjs)
 * 3. anchor today's class of each batch above to its chapter; classes BEFORE it
 *    are re-walked on the new curriculum (user chose "naye curriculum se
 *    dobara"); any earlier class past the anchor point becomes "Revision &
 *    Practice" (countsTowardSyllabus:false), as scripts/anchorBatchSyllabus.cjs --fit-before
 * 4. every running batch: recording names + teacher tracker re-derived
 * 5. a test that was open by % and would now close stays open (batch override)
 *
 * Dry run by default. --apply writes. Log of everything changed → --log file.
 * Usage (from backend/): node scripts/applyCurriculumV2.cjs [--apply --log ../../curriculum-v2-apply-log.json]
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const mongoose = require('mongoose');
const { globSync } = require('glob');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const LOG = args.indexOf('--log') >= 0 ? args[args.indexOf('--log') + 1] : path.join(__dirname, '..', '..', '..', 'curriculum-v2-apply-log.json');
const DAY = '2026-12-09';
const ANCHORS = [
  { batch: 'DEC262330PM', label: 'R1.1' },
  { batch: 'Aug264530PM', label: 'S72' },
  { batch: 'Sep266730PM', label: 'R2.1' },
  { batch: 'Jul268930PM', label: 'R4.1' },
];
const REVISION_TITLE = 'Revision & Practice';
const IST_MS = 330 * 60000;
const istDay = (d) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);

(async () => {
  await mongoose.connect(process.env.DATABASE);
  require('../src/config/multiDb').installMultiDbRouting();
  const modelFiles = globSync('src/models/**/*.js', { cwd: path.join(__dirname, '..'), absolute: true });
  // relative require: glob returns 'C:\' while __dirname may be 'c:\' — an absolute
  // require would load a second mongoose instance on Windows
  for (const f of modelFiles) require(`./${path.relative(__dirname, f).split(path.sep).join('/')}`);
  if (!modelFiles.length) throw new Error('no model files found');
  const cp = require('../src/services/lms/chapterProgress');
  const tracker = require('../src/services/lms/curriculumTracker');
  const liveClassService = require('../src/services/lms/liveClassService');
  const Batch = mongoose.model('Batch');
  const Live = mongoose.model('LmsLiveSession');
  const LiveClass = mongoose.model('LiveClass');
  const Override = mongoose.model('AssessmentUnlockOverride');

  const batches = await Batch.find({ removed: false, status: 'Running' }).select('_id name course classDurationMin').lean();
  const log = { at: new Date(), anchors: [], revisionClasses: [], overrides: [], before: {}, after: {} };

  const window = async (b) => {
    const adv = await cp.autoAdvance(b._id).catch(() => null);
    const sess = await Live.find({ removed: false, batch: b._id, status: { $ne: 'cancelled' }, scheduledStart: { $gte: new Date('2026-12-07T18:30:00Z'), $lt: new Date('2026-12-10T18:30:00Z') } })
      .select('scheduledStart title status').sort({ scheduledStart: 1 }).lean();
    return sess.map((s) => `${istDay(s.scheduledStart)} ${s.status.padEnd(19)} ${cp.formatTopic(adv && adv.sessionTopics[String(s._id)]) || s.title}`);
  };

  // 1. before
  const pctBefore = {};
  for (const b of batches) {
    pctBefore[b.name] = await tracker.completionPercentForBatchName(b.name);
    log.before[b.name] = { pct: pctBefore[b.name], window: await window(b) };
  }

  if (!APPLY) {
    console.log('DRY RUN — current state (nothing changed):');
    for (const b of batches) console.log(`\n${b.name}  unit% ${pctBefore[b.name]}\n  ${log.before[b.name].window.join('\n  ')}`);
    console.log('\nRun with --apply to add curriculum v2, anchor today, re-derive every batch.');
    await mongoose.disconnect();
    return;
  }

  // 2. curriculum v2
  const addLog = path.join(path.dirname(LOG), 'curriculum-v2-created.json');
  console.log(execFileSync(process.execPath, [path.join(__dirname, 'addCurriculumV2.cjs'), '--log', addLog], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }));
  log.createdLog = addLog;

  // 3. anchors (+ fit-before)
  for (const a of ANCHORS) {
    const b = batches.find((x) => x.name === a.batch);
    if (!b) { console.log(`skip ${a.batch}: not running`); continue; }
    const course = await cp.resolveCourseForBatch(b);
    const chapters = (await cp.orderedChaptersForCourse(course._id)).filter((c) => c.moduleKind !== 'orientation');
    const chapter = chapters.find((c) => String(c.sessionLabel || '').replace(/\s/g, '') === a.label);
    if (!chapter) throw new Error(`${a.batch}: chapter ${a.label} not found in ${course.title}`);
    const sessions = await Live.find({ batch: b._id, removed: false, status: { $ne: 'cancelled' } }).sort({ scheduledStart: 1 }).lean();
    const target = sessions.find((s) => istDay(s.scheduledStart) === DAY);
    if (!target) throw new Error(`${a.batch}: no class on ${DAY}`);
    // fit-before: earlier classes past the anchor's hour mark spent the time without moving the syllabus on
    const anchorStart = chapters.slice(0, chapters.indexOf(chapter)).reduce((h, c) => h + (c.hours || 0), 0);
    let hours = 0;
    const overflow = [];
    for (const s of sessions) {
      if (s.scheduledStart >= target.scheduledStart) break;
      if (s.countsTowardSyllabus === false) continue;
      if (hours >= anchorStart - 1e-6) overflow.push(s);
      else hours += (s.scheduledDurationMin || b.classDurationMin || 90) / 60;
    }
    for (const s of overflow) {
      log.revisionClasses.push({ id: String(s._id), batch: a.batch, title: s.title, countsTowardSyllabus: s.countsTowardSyllabus });
      await Live.updateOne({ _id: s._id }, { $set: { title: REVISION_TITLE, countsTowardSyllabus: false, updated: new Date() } });
      if (s.liveClass) await LiveClass.updateOne({ _id: s.liveClass }, { $set: { topic: REVISION_TITLE, updated: new Date() } });
    }
    log.anchors.push({ batch: a.batch, session: String(target._id), chapter: String(chapter._id), label: `${chapter.sessionLabel} — ${chapter.title}`, previousAnchor: target.syllabusAnchorChapter || null, overflow: overflow.length });
    await Live.updateOne({ _id: target._id }, { $set: { syllabusAnchorChapter: chapter._id, updated: new Date() } });
    console.log(`anchored ${a.batch} ${DAY} → ${chapter.sessionLabel} — ${chapter.title}; ${overflow.length} earlier class(es) → "${REVISION_TITLE}"`);
  }

  // 4. every running batch: recordings + tracker
  for (const b of batches) {
    const { updated } = await liveClassService.resyncBatchRecordingNames(b._id);
    await tracker.autoAdvance(b._id);
    console.log(`${b.name}: recordings renamed ${updated}`);
  }

  // 5. keep open what was open by %
  const { UNLOCK_THRESHOLD_PCT } = tracker;
  for (const b of batches) {
    const pct = await tracker.completionPercentForBatchName(b.name);
    log.after[b.name] = { pct, window: await window(b) };
    for (const [testType, th] of Object.entries(UNLOCK_THRESHOLD_PCT)) {
      if (th <= 0 || th > 100) continue;
      if (pctBefore[b.name] >= th && pct < th) {
        const o = await Override.create({ testType, scope: 'batch', batch: b.name, note: `Kept open: curriculum v2 (2026-12-09) changed the unit % (${pctBefore[b.name]}% → ${pct}%)`, grantedByName: 'System (curriculum v2)' });
        log.overrides.push({ id: String(o._id), batch: b.name, testType });
        console.log(`${b.name}: ${testType} kept open (override)`);
      }
    }
  }

  fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
  console.log(`\nlog → ${LOG}\n`);
  for (const b of batches) {
    console.log(`${b.name}  unit% ${log.before[b.name].pct} → ${log.after[b.name].pct}`);
    log.before[b.name].window.forEach((l, i) => console.log(`  before ${l}\n  after  ${log.after[b.name].window[i] || ''}`));
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.stack || e.message);
  process.exit(1);
});
