// Which files a learner may upload for each assignment submission type
// (LMS gaps PDF 2026-12-13 #05). The admin's "Submission type" decides it, so
// what the admin configures is exactly what the learner can send. Links
// (Google Drive etc.) are accepted for every type except "text".
// Mirrored in frontend/src/pages/Lms/assignmentFiles.js.
const TYPE_EXTS = {
  pdf: ['.pdf'],
  doc: ['.doc', '.docx'],
  image: ['.png', '.jpg', '.jpeg', '.webp'],
  file: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.zip', '.rar', '.ipynb', '.py', '.png', '.jpg', '.jpeg'],
  link: [],
  text: [],
};
const ALL_EXTS = [...new Set(Object.values(TYPE_EXTS).flat())];
const extsFor = (type) => TYPE_EXTS[type] || TYPE_EXTS.file;
module.exports = { TYPE_EXTS, ALL_EXTS, extsFor };
