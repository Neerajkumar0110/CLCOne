const mongoose = require('mongoose');

// LMS AI coding assistant (LMS Pending Implementation PDF 2026-12-05 #17):
// explain code, find a bug, suggest an optimisation, or answer a question,
// with the course / topic as context. Calls Claude through the official
// Anthropic SDK from the server only — the API key (ANTHROPIC_API_KEY) never
// reaches the browser.
//
// Settings (LmsAdminConfig 'ai-assistant', Management):
//   enabled        OFF until Management approves the provider + data handling
//   dailyLimit     requests per learner per day (staff are not limited)
//   maxChars       longest code + question accepted (no silent truncation —
//                  a longer request is refused with a message)
//   effort         Claude's effort (low | medium | high)
//   storeContent   keep the question text in the usage log (default OFF)
// Every request is logged (AiUsage: tokens, outcome). During an assessment
// attempt the assistant is closed for that learner.
//
// Data note for Management: the code / question a learner sends goes to
// Anthropic's API to be answered.

const M = (n) => mongoose.model(n);
const KEY = 'ai-assistant';
const MODEL = 'claude-opus-5-5';
const DEFAULTS = { enabled: false, dailyLimit: 30, maxChars: 12000, effort: 'medium', storeContent: false };
const MODES = {
  explain: 'Explain what this code does, step by step, in simple words. Point out the key concepts it uses.',
  debug: 'Find the bug(s) in this code. Explain the cause first, then show the smallest fix. If an error message is given, start from it.',
  optimize: 'Suggest how to make this code clearer, faster or more idiomatic. Explain each change and why it helps; keep the behaviour the same.',
  ask: 'Answer the learner’s question.',
};

const SYSTEM = [
  'You are the coding mentor inside an internship LMS for learners of AI, Python, SQL, NLP and LLM programs.',
  'Teach, do not just hand over answers: explain the reasoning, use short examples, and keep code changes minimal.',
  'Answer in clear, simple English (the learner may write in Hinglish — understand it, reply in English unless they ask otherwise).',
  'Use Markdown with fenced code blocks. Keep answers focused; no long preambles.',
  'If the request is a graded assignment or test question asking for a full solution, guide with hints and the approach instead of writing the complete solution.',
].join('\n');

const istDay = (d = new Date()) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);

async function getSettings() {
  const row = await M('LmsAdminConfig').findOne({ key: KEY }).lean();
  const v = { ...DEFAULTS, ...((row && row.value) || {}) };
  v.dailyLimit = Math.min(Math.max(Number(v.dailyLimit) || 30, 1), 500);
  v.maxChars = Math.min(Math.max(Number(v.maxChars) || 12000, 1000), 60000);
  v.effort = ['low', 'medium', 'high'].includes(v.effort) ? v.effort : 'medium';
  v.enabled = !!v.enabled;
  v.storeContent = !!v.storeContent;
  return v;
}

async function saveSettings(patch, admin) {
  const cur = await getSettings();
  const next = { ...cur };
  ['enabled', 'storeContent'].forEach((k) => {
    if (patch[k] !== undefined) next[k] = !!patch[k];
  });
  ['dailyLimit', 'maxChars'].forEach((k) => {
    if (patch[k] !== undefined) next[k] = Number(patch[k]);
  });
  if (patch.effort !== undefined) next.effort = String(patch.effort);
  await M('LmsAdminConfig').findOneAndUpdate({ key: KEY }, { $set: { value: next, updatedBy: admin && admin._id, updated: new Date() }, $push: { history: { $each: [{ at: new Date(), byName: admin && admin.name, note: JSON.stringify(next), value: next }], $slice: -30 } } }, { upsert: true });
  return getSettings();
}

const configured = () => !!process.env.ANTHROPIC_API_KEY;

let client = null;
function getClient() {
  if (!client) {
    const mod = require('@anthropic-ai/sdk');
    const Anthropic = mod.default || mod;
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120000 });
  }
  return client;
}

async function status(admin) {
  const S = await getSettings();
  const staff = admin.role !== 'Student';
  const used = await M('AiUsage').countDocuments({ user: admin._id, day: istDay(), ok: true });
  return { enabled: S.enabled && configured(), configured: configured(), dailyLimit: staff ? null : S.dailyLimit, used, remaining: staff ? null : Math.max(0, S.dailyLimit - used), maxChars: S.maxChars };
}

// Ask the assistant. Returns { answer, usage, remaining } or throws Error(message) with .status.
async function assist(admin, { mode = 'ask', code = '', question = '', language = '', topic = '', error = '' }) {
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const S = await getSettings();
  if (!configured()) throw fail(503, 'The AI assistant is not set up on the server yet.');
  if (!S.enabled) throw fail(403, 'The AI assistant is turned off.');
  const m = MODES[mode] ? mode : 'ask';
  const total = String(code).length + String(question).length + String(error).length;
  if (!String(code).trim() && !String(question).trim()) throw fail(400, 'Paste your code or type a question.');
  if (total > S.maxChars) throw fail(413, `That is ${total} characters — the limit is ${S.maxChars}. Send the part that matters (the function or the error), not the whole file.`);
  if (admin.role === 'Student') {
    if (await M('AssessmentAttempt').exists({ candidate: admin._id, status: 'IN_PROGRESS' })) throw fail(423, 'The AI assistant is closed while you are taking a test.');
    const used = await M('AiUsage').countDocuments({ user: admin._id, day: istDay(), ok: true });
    if (used >= S.dailyLimit) throw fail(429, `You have used today’s ${S.dailyLimit} AI requests. It resets at midnight.`);
  }
  const parts = [
    `Task: ${MODES[m]}`,
    topic ? `Course / topic: ${String(topic).slice(0, 200)}` : '',
    language ? `Language: ${String(language).slice(0, 40)}` : '',
    String(question).trim() ? `Learner's question:\n${question}` : '',
    String(error).trim() ? `Error message:\n${error}` : '',
    String(code).trim() ? `Code:\n\`\`\`${String(language || '').toLowerCase()}\n${code}\n\`\`\`` : '',
  ].filter(Boolean);
  const log = { user: admin._id, userName: [admin.name, admin.surname].filter(Boolean).join(' '), role: admin.role, day: istDay(), mode: m, language: String(language || '').slice(0, 40), model: MODEL, chars: total, text: S.storeContent ? parts.join('\n\n').slice(0, 20000) : undefined };
  let response;
  try {
    response = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      thinking: { type: 'adaptive' },
      output_config: { effort: S.effort },
      // a policy decline is re-run on the fallback model inside the same call
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content: parts.join('\n\n') }],
    });
  } catch (e) {
    const mod = require('@anthropic-ai/sdk');
    const Anthropic = mod.default || mod;
    let msg = 'The AI assistant could not answer right now — try again in a minute.';
    if (e instanceof Anthropic.RateLimitError) msg = 'The AI assistant is busy — try again in a minute.';
    else if (e instanceof Anthropic.AuthenticationError) msg = 'The AI assistant is not set up correctly (key). Support has been told.';
    else if (e instanceof Anthropic.BadRequestError) msg = 'The AI assistant could not read that request.';
    await M('AiUsage').create({ ...log, ok: false, error: `${e.status || ''} ${e.message}`.slice(0, 300) }).catch(() => {});
    throw fail(502, msg);
  }
  const usage = { input: (response.usage && response.usage.input_tokens) || 0, output: (response.usage && response.usage.output_tokens) || 0 };
  if (response.stop_reason === 'refusal') {
    await M('AiUsage').create({ ...log, ok: false, stopReason: 'refusal', inputTokens: usage.input, outputTokens: usage.output }).catch(() => {});
    throw fail(422, 'The assistant cannot help with that request. Rephrase it as a coding question.');
  }
  const answer = (response.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim();
  await M('AiUsage').create({ ...log, ok: true, stopReason: response.stop_reason, inputTokens: usage.input, outputTokens: usage.output });
  return { answer: answer + (response.stop_reason === 'max_tokens' ? '\n\n_(The answer was cut short — ask about one part at a time.)_' : ''), usage, remaining: (await status(admin)).remaining };
}

// Management report: last N days, per learner + totals.
async function usageReport(days = 7) {
  const since = new Date(Date.now() - days * 86400000);
  const rows = await M('AiUsage').aggregate([
    { $match: { created: { $gte: since } } },
    { $group: { _id: '$user', name: { $first: '$userName' }, role: { $first: '$role' }, requests: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, input: { $sum: '$inputTokens' }, output: { $sum: '$outputTokens' }, last: { $max: '$created' } } },
    { $sort: { requests: -1 } },
    { $limit: 300 },
  ]);
  const totals = rows.reduce((t, r) => ({ requests: t.requests + r.requests, input: t.input + r.input, output: t.output + r.output }), { requests: 0, input: 0, output: 0 });
  return { days, model: MODEL, totals, rows: rows.map((r) => ({ id: String(r._id), name: r.name, role: r.role, requests: r.requests, ok: r.ok, input: r.input, output: r.output, last: r.last })) };
}

module.exports = { getSettings, saveSettings, status, assist, usageReport, MODEL };
