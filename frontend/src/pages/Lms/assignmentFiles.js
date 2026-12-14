// Mirrors backend/src/config/assignmentFiles.js (LMS gaps PDF 2026-12-13 #05):
// the admin's "Submission type" decides which files the learner can upload.
export const TYPE_EXTS = {
  pdf: ['.pdf'],
  doc: ['.doc', '.docx'],
  image: ['.png', '.jpg', '.jpeg', '.webp'],
  file: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.zip', '.rar', '.ipynb', '.py', '.png', '.jpg', '.jpeg'],
  link: [],
  text: [],
};
export const extsFor = (type) => TYPE_EXTS[type] || TYPE_EXTS.file;
export const TYPE_HELP = {
  pdf: 'Upload a PDF (or paste a link)',
  doc: 'Upload a Word file — .doc / .docx (or paste a link)',
  image: 'Upload an image — PNG / JPG (or paste a link)',
  file: 'Upload PDF, Word, PowerPoint, Excel, ZIP, notebook… (or paste a link)',
  link: 'Paste a link (Google Drive, GitHub …)',
  text: 'Write your answer',
};
