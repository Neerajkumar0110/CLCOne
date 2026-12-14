// Project blueprint reader (user ask 2026-12-14): a project document such as
// "500 PROJECTS — Python to Machine Learning" holds many project briefs:
//
//   PART 01 | CRM-Based Intelligent Systems
//   P01-001 — Education & Training Lead Qualification and Priority Scoring
//   Domain: Education & Training  |  Type: CRM-Based Intelligent Systems
//   Project overview / Mandatory requirements / End-to-end workflow /
//   Curriculum topics to demonstrate / Learner submission package /
//   Qualification checklist — all mandatory / Final decision: …
//
// parse(text) splits the read text into the cover + intro sections, the
// parts, the evaluation rubric and one record per project, so the screen can
// show every project as its own formatted brief (and staff can turn one into
// a Project allocation brief). A document without project codes gives
// projects: [] and is shown as plain text, as before.

const PROJECT_RX = /^([A-Z]{1,4}\d{1,3}-\d{2,4})\s*[—–-]{1,2}\s*(.+)$/;
const PART_RX = /^PART\s+(\d{1,3})\s*[|:—–-]\s*(.+)$/i;
const META_RX = /^Domain\s*:\s*(.+?)\s*\|\s*Type\s*:\s*(.+)$/i;
const RANGE_RX = /^Project range\s*:/i;
const RULE_RX = /^[─━—_=\-\s]{8,}$/;
const DECISION_RX = /^Final decision\s*:/i;

// project section headings, in the order they usually come
const SECTIONS = [
  ['overview', /^Project overview$/i, 'text'],
  ['requirements', /^Mandatory requirements$/i, 'list'],
  ['workflow', /^End-to-end workflow$/i, 'list'],
  ['topics', /^Curriculum topics( to demonstrate)?$/i, 'topics'],
  ['submission', /^Learner submission package$/i, 'list'],
  ['checklist', /^Qualification checklist/i, 'list'],
  ['deliverables', /^Deliverables$/i, 'list'],
  ['dataset', /^(Sample )?data(set)?$/i, 'list'],
];
// a short heading-looking line inside the intro (no full stop, title-ish)
const looksHeading = (l, next) =>
  l.length >= 4 && l.length <= 60 && !/[.:;,]$/.test(l) && /^[A-Z0-9]/.test(l) && !/^\d+$/.test(l) && next && next.length > l.length;

function sectionOf(line) {
  for (const [key, rx, kind] of SECTIONS) if (rx.test(line)) return { key, kind };
  return null;
}

function splitTopics(s) {
  return String(s || '')
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// "Evaluation area / Weight / Evidence expected" table flattened to lines
function readRubric(lines) {
  const i = lines.findIndex((l) => /^Evaluation area$/i.test(l));
  if (i < 0) return [];
  const out = [];
  let j = i + 1;
  while (j < lines.length && !/^\d+$/.test(lines[j]) && j < i + 4) j += 1; // skip the header cells
  j -= 1;
  for (; j + 2 < lines.length; j += 3) {
    const [a, w, e] = [lines[j], lines[j + 1], lines[j + 2]];
    if (!/^\d{1,3}$/.test(w)) break;
    out.push({ criterion: a, weight: Number(w), evidence: e });
  }
  return out;
}

// "Part / Category / Project count" table
function readCatalogue(lines) {
  const i = lines.findIndex((l) => /^Project count$/i.test(l));
  if (i < 0) return [];
  const out = [];
  for (let j = i + 1; j + 2 < lines.length; j += 3) {
    if (!/^\d{1,3}$/.test(lines[j]) || !/^\d{1,4}$/.test(lines[j + 2])) break;
    out.push({ no: lines[j], title: lines[j + 1], count: Number(lines[j + 2]) });
  }
  return out;
}

function parse(text) {
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !RULE_RX.test(l));

  const firstProject = lines.findIndex((l) => PROJECT_RX.test(l));
  if (firstProject < 0) return { projects: [], parts: [], intro: [], cover: [], rubric: [], passScore: null };
  const firstPart = lines.findIndex((l) => PART_RX.test(l));
  const introEnd = firstPart >= 0 && firstPart < firstProject ? firstPart : firstProject;
  const head = lines.slice(0, introEnd);

  // cover = the lines before the first intro heading we recognise
  const KNOWN_INTRO = /^(Document Purpose|Curriculum Boundary|How to Use|Five-Part|Project Catalogue|Recommended Qualification|Common Submission|Introduction|Scope|Evaluation)/i;
  let coverEnd = head.findIndex((l) => KNOWN_INTRO.test(l));
  if (coverEnd < 0) coverEnd = Math.min(head.length, 12);
  const cover = head.slice(0, coverEnd);

  const rubric = readRubric(head);
  const catalogue = readCatalogue(head);
  const passM = head.join(' ').match(/pass(?:ing)? (?:threshold|mark|score)\s*:?\s*(\d{1,3})\s*\/\s*100/i);

  // intro sections (tables are shown from rubric / catalogue, not as text)
  const intro = [];
  const tableCells = new Set();
  // header cells + 3-cell rows while the row's number column is a number
  const markTable = (lastHeaderRx, numCol) => {
    const i = head.findIndex((l) => lastHeaderRx.test(l));
    if (i < 0) return;
    for (let k = i - 2; k <= i; k += 1) if (k >= 0) tableCells.add(k);
    for (let k = i + 1; k + 2 < head.length + 1 && head[k + numCol] && /^\d{1,4}$/.test(head[k + numCol]); k += 3) {
      tableCells.add(k);
      tableCells.add(k + 1);
      tableCells.add(k + 2);
    }
  };
  markTable(/^Project count$/i, 2);
  markTable(/^Evidence expected$/i, 1);
  let cur = null;
  for (let i = coverEnd; i < head.length; i += 1) {
    if (tableCells.has(i)) continue;
    const l = head[i];
    if (KNOWN_INTRO.test(l) || looksHeading(l, head[i + 1])) {
      cur = { heading: l, items: [] };
      intro.push(cur);
    } else if (cur) cur.items.push(l);
  }

  // parts + projects
  const parts = [];
  const projects = [];
  let part = null;
  let p = null;
  let sec = null;
  const close = () => {
    if (p) projects.push(p);
    p = null;
    sec = null;
  };
  for (let i = introEnd; i < lines.length; i += 1) {
    const l = lines[i];
    const pm = l.match(PART_RX);
    if (pm) {
      close();
      part = { no: pm[1].padStart(2, '0'), title: pm[2].trim(), blurb: '', range: '', count: 0 };
      parts.push(part);
      continue;
    }
    const prj = l.match(PROJECT_RX);
    if (prj) {
      close();
      p = {
        code: prj[1],
        title: prj[2].trim(),
        domain: '',
        type: '',
        part: part ? part.no : '',
        partTitle: part ? part.title : '',
        overview: '',
        sections: [],
        topics: [],
        decision: '',
      };
      if (part) part.count += 1;
      continue;
    }
    if (!p) {
      // the lines under a PART heading, before its first project
      if (part && RANGE_RX.test(l)) part.range = l.replace(RANGE_RX, '').trim();
      else if (part) part.blurb = `${part.blurb} ${l}`.trim();
      continue;
    }
    const mm = l.match(META_RX);
    if (mm && !p.domain) {
      p.domain = mm[1].trim();
      p.type = mm[2].trim();
      continue;
    }
    if (DECISION_RX.test(l)) {
      p.decision = l;
      sec = null;
      continue;
    }
    const s = sectionOf(l);
    if (s) {
      sec = { key: s.key, heading: l, kind: s.kind, items: [] };
      if (s.kind !== 'text' && s.kind !== 'topics') p.sections.push(sec);
      continue;
    }
    if (!sec) {
      p.overview = `${p.overview} ${l}`.trim();
      continue;
    }
    if (sec.kind === 'text') p.overview = `${p.overview} ${l}`.trim();
    else if (sec.kind === 'topics') p.topics.push(...splitTopics(l));
    else sec.items.push(l);
  }
  close();

  const passScore = passM ? Number(passM[1]) : null;
  // fill part counts from the catalogue when a part has no project rows
  catalogue.forEach((c) => {
    const pt = parts.find((x) => Number(x.no) === Number(c.no));
    if (pt && !pt.title) pt.title = c.title;
  });
  return { cover, intro, catalogue, rubric, passScore, parts, projects };
}

// a Project allocation brief (LmsProjectBrief) from one project
function toBrief(prj, bp) {
  const sec = (k) => (prj.sections.find((s) => s.key === k) || { items: [] }).items;
  const md = [
    `${prj.code} — ${prj.title}`,
    prj.domain || prj.type ? `Domain: ${prj.domain || '—'} | Type: ${prj.type || '—'}` : '',
    '',
    'PROJECT OVERVIEW',
    prj.overview,
    ...prj.sections.flatMap((s) => ['', s.heading.toUpperCase(), ...s.items.map((x) => `• ${x}`)]),
    prj.topics.length ? `\nCURRICULUM TOPICS\n${prj.topics.join('; ')}` : '',
    prj.decision ? `\n${prj.decision}` : '',
  ]
    .filter((x) => x !== null && x !== undefined)
    .join('\n')
    .trim();
  const rubric = (bp && bp.rubric && bp.rubric.length ? bp.rubric : []).map((r) => ({ criterion: r.criterion, lookFor: r.evidence || '', max: r.weight }));
  return {
    title: `${prj.code} — ${prj.title}`.slice(0, 200),
    description: md.slice(0, 20000),
    track: prj.partTitle || prj.type || '',
    stack: prj.topics.slice(0, 20),
    deliverables: [...sec('submission'), ...sec('deliverables')].slice(0, 25),
    rubric: rubric.length && rubric.reduce((a, r) => a + (Number(r.max) || 0), 0) === 100 ? rubric : undefined,
    passScore: bp && bp.passScore ? bp.passScore : undefined,
  };
}

module.exports = { parse, toBrief };
