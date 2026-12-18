// Node refuses any header value with a character outside Latin-1 / a control
// character ("Invalid character in header content") and the request dies
// with a 500. Download file names are built from real data (an enrollment id
// like "I—FP100" with an em-dash, a course title, a learner name …) — QA
// BUG-003: GET /api/lms/my/fees/receipt failed for 65 of 67 learners.
//
// This middleware rewrites every Content-Disposition before it is set:
//   filename="<ASCII copy>"; filename*=UTF-8''<the real name, encoded>
// so browsers still save the file under its real (Unicode) name.
function safeValue(v) {
  const s = String(v).replace(/[\r\n]+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (!/[^\x20-\x7e]/.test(s)) return s;
  const m = s.match(/^\s*([a-z-]+)\s*(?:;|$)/i);
  const type = m ? m[1] : 'attachment';
  const fm = s.match(/filename\s*=\s*"([^"]*)"/i) || s.match(/filename\s*=\s*([^;]+)/i);
  const name = fm ? fm[1].trim() : 'download';
  const ascii =
    name
      .normalize('NFKD')
      .replace(/[\u2010-\u2015]/g, '-')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/["\\]/g, '')
      .trim() || 'download';
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function safeContentDisposition(req, res, next) {
  const orig = res.setHeader;
  res.setHeader = function setHeader(name, value) {
    if (String(name).toLowerCase() === 'content-disposition' && typeof value === 'string') value = safeValue(value);
    return orig.call(this, name, value);
  };
  next();
}

module.exports = { safeContentDisposition, safeValue };
