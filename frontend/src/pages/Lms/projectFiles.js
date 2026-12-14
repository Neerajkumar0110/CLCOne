// Files a learner may upload as project work (LMS gaps PDF 2026-12-13 #04 / #15).
// Mirrors backend/src/config/projectFiles.js.
export const PROJECT_EXTS = ['.zip', '.rar', '.7z', '.pdf', '.ipynb', '.py', '.js', '.ts', '.sql', '.json', '.md', '.txt', '.csv', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.dwg', '.dxf', '.step', '.stp', '.stl'];
export const PROJECT_ACCEPT = PROJECT_EXTS.join(',');
export const PROJECT_FILES_LABEL = 'ZIP, PDF, notebook, code, Word, PowerPoint, Excel, images, CAD (DWG/DXF/STEP/STL)';
