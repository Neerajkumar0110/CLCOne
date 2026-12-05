// Code evaluator (LMS Pending Implementation PDF 2026-12-05 #12): for each
// programming answer of an assessment attempt — the test result (the answer's
// output against the expected output, run in the sandbox at submit time),
// static code metrics, and an explainable score.
//
// Score (out of 100) = correctness 60 (test passed) + quality 25 + efficiency
// 15. Quality and efficiency only take marks AWAY for real problems (deep
// nesting, high complexity, very long lines, copy-pasted lines, nested loops,
// no functions in long code) — writing MORE lines never earns marks; the line
// counts are shown as activity / diagnostics only. Staff adjust final marks
// through the existing "Correct attempt" action (reason + audit log).

function metrics(code, language = 'python') {
  const src = String(code || '').replace(/\r/g, '');
  const lines = src.split('\n');
  const py = /python|py/i.test(language) || /\bdef |\bimport |print\(/.test(src);
  const commentRx = py ? /^\s*#/ : /^\s*(\/\/|--|\/\*|\*)/;
  let blank = 0;
  let comment = 0;
  let maxIndent = 0;
  let longLines = 0;
  const codeLines = [];
  for (const l of lines) {
    if (!l.trim()) blank += 1;
    else if (commentRx.test(l)) comment += 1;
    else {
      codeLines.push(l.trim());
      const ind = (l.match(/^\s*/)[0] || '').replace(/\t/g, '    ').length;
      maxIndent = Math.max(maxIndent, py ? Math.floor(ind / 4) : Math.floor(ind / 2));
      if (l.length > 120) longLines += 1;
    }
  }
  const body = codeLines.join('\n');
  const count = (rx) => (body.match(rx) || []).length;
  const functions = py ? count(/^\s*def\s+\w+/gm) : count(/\bfunction\b|=>\s*\{|\b\w+\s*\([^)]*\)\s*\{/g);
  const classes = count(/^\s*class\s+\w+/gm);
  const branches = count(/\b(if|elif|else if|case|except|catch)\b/g) + count(/\b(and|or)\b|&&|\|\|/g);
  const loops = count(/\b(for|while)\b/g);
  // nested loops: a loop line indented under another loop line
  let nestedLoops = 0;
  const stack = [];
  for (const l of lines) {
    if (!l.trim()) continue;
    const ind = (l.match(/^\s*/)[0] || '').length;
    while (stack.length && stack[stack.length - 1] >= ind) stack.pop();
    if (/^\s*(for|while)\b/.test(l)) {
      if (stack.length) nestedLoops = Math.max(nestedLoops, stack.length + 1);
      stack.push(ind);
    }
  }
  const seen = new Map();
  codeLines.filter((l) => l.length > 15).forEach((l) => seen.set(l, (seen.get(l) || 0) + 1));
  const duplicated = [...seen.values()].filter((n) => n > 1).reduce((s, n) => s + n, 0);
  return {
    lines: lines.length,
    codeLines: codeLines.length,
    commentLines: comment,
    blankLines: blank,
    functions,
    classes,
    loops,
    nestedLoops,
    complexity: 1 + branches + loops,
    maxNesting: maxIndent,
    longLines,
    duplicatedLines: duplicated,
  };
}

function score({ passed, m }) {
  const notes = [];
  const correctness = passed ? 60 : 0;
  if (!passed) notes.push('Output did not match the expected output (test failed).');
  let quality = 25;
  if (m.maxNesting > 4) {
    quality -= 6;
    notes.push(`Deep nesting (${m.maxNesting} levels) — split into functions or return early.`);
  }
  if (m.complexity > 12) {
    quality -= 6;
    notes.push(`High complexity (${m.complexity}) — simplify the branching.`);
  }
  if (m.longLines > 2) {
    quality -= 3;
    notes.push(`${m.longLines} very long lines — break them up.`);
  }
  if (m.duplicatedLines > 3) {
    quality -= 5;
    notes.push(`${m.duplicatedLines} repeated lines — reuse a function or loop.`);
  }
  if (m.codeLines > 25 && m.functions === 0) {
    quality -= 5;
    notes.push('Long code with no functions — structure it into functions.');
  }
  let efficiency = 15;
  if (m.nestedLoops >= 3) {
    efficiency -= 8;
    notes.push(`${m.nestedLoops} loops nested — likely O(n^${m.nestedLoops}); look for a faster approach.`);
  } else if (m.nestedLoops === 2) {
    efficiency -= 3;
    notes.push('Two nested loops (O(n²)) — fine for small data, check if a dict / set lookup can replace the inner loop.');
  }
  quality = Math.max(0, quality);
  efficiency = Math.max(0, efficiency);
  if (!passed) {
    // quality / efficiency of a wrong answer count for half
    quality = Math.round(quality / 2);
    efficiency = Math.round(efficiency / 2);
  }
  return { total: correctness + quality + efficiency, correctness, quality, efficiency, notes };
}

// One attempt's report (staff). attemptKey = attempt _id or attemptId.
async function attemptReport(attemptKey) {
  const mongoose = require('mongoose');
  const M = (n) => mongoose.model(n);
  // attempt _id is a UUID string (older rows may carry attemptId)
  const att = (await M('AssessmentAttempt').findOne({ _id: String(attemptKey) }).lean()) || (await M('AssessmentAttempt').findOne({ attemptId: String(attemptKey) }).lean());
  if (!att) return null;
  const keys = [String(att._id), att.attemptId].filter(Boolean);
  const aqs = await M('AssessmentAttemptQuestion').find({ attemptId: { $in: keys }, submittedCode: { $nin: [null, ''] } }).sort({ order: 1 }).lean();
  const qs = await M('AssessmentQuestion').find({ _id: { $in: aqs.map((a) => String(a.questionId)) } }).select('text topic questionType').lean();
  const qBy = new Map(qs.map((q) => [String(q._id), q]));
  const items = aqs.map((a) => {
    const q = qBy.get(String(a.questionId)) || {};
    const m = metrics(a.submittedCode, 'python');
    const s = score({ passed: !!a.isCorrect, m });
    return { order: a.order, question: String(q.text || '').slice(0, 300), topic: q.topic || '', passed: !!a.isCorrect, expectedOutput: a.expectedOutput || '', code: a.submittedCode, metrics: m, score: s };
  });
  const avg = items.length ? Math.round(items.reduce((x, i) => x + i.score.total, 0) / items.length) : null;
  const sum = (k) => items.reduce((x, i) => x + (i.metrics[k] || 0), 0);
  return {
    attempt: { id: String(att._id), learner: att.candidateName, email: att.candidateEmail, testType: att.testType, score: att.score, total: att.totalCount, submittedAt: att.submittedAt, corrected: att.correctedAt ? { by: att.correctedByName, reason: att.correctedReason, at: att.correctedAt } : null },
    programs: items.length,
    passed: items.filter((i) => i.passed).length,
    codeScore: avg,
    activity: { codeLines: sum('codeLines'), commentLines: sum('commentLines'), blankLines: sum('blankLines'), functions: sum('functions') },
    items,
  };
}

module.exports = { metrics, score, attemptReport };
