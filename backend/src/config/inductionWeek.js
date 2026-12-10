// The fixed 5-day induction every new batch starts with, before any
// curriculum module begins.
//
// These five classes are the same for every batch and deliberately do NOT
// deliver syllabus: they are orientation, environment setup and a conceptual
// tour of the whole programme. recurrence.js stamps the first five generated
// sessions with these titles and sets countsTowardSyllabus:false on them, so
//
//   - the curriculum mapping (services/lms/chapterProgress.js) skips them
//     entirely and starts handing out chapter hours at class 6, which is
//     where "S1 — Python Setup & Environment" actually belongs;
//   - each recording is named for the induction day it really is, instead of
//     borrowing the next curriculum topic.
//
// Before this existed, a batch doing orientation still consumed five
// curriculum slots, so its recordings were labelled with Python topics
// nobody had taught yet and every later class was five slots out of step.
//
// Only applies to batches generated from here on. Existing batches keep the
// schedule they already have — changing them would renumber classes that
// have already been taught and recorded.
// Curriculum v2 (2026-12-09): the week IS 'Unit 00 — Pre-Course Basic Preparation &
// Orientation' of the Intern X-AI PDF (P1–P5) — titles and content come from
// scripts/data/internxCurriculumV2.js so the induction classes and the
// curriculum's Unit 00 always read the same.
const { FOUNDATION_V2 } = require('../../scripts/data/internxCurriculumV2');

const INDUCTION_WEEK = FOUNDATION_V2.find((u) => u.kind === 'orientation').chapters.map((c, i) => ({
  day: i + 1,
  title: `Day ${i + 1} — ${c.title}`,
  description: c.points.join('\n\n'),
}));

const INDUCTION_DAYS = INDUCTION_WEEK.length;

// The induction entry for a 1-based class index, or null once the induction
// week is over and the curriculum takes over.
function inductionForIndex(index) {
  return INDUCTION_WEEK[index - 1] || null;
}

module.exports = { INDUCTION_WEEK, INDUCTION_DAYS, inductionForIndex };
