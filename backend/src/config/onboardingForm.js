// CLC Employee Onboarding Form (2026-12-28) — same to same as the Google Form
// "CLC Employee Onboarding Form · Career Lab Consulting Pvt Ltd" the HR team used.
// Single source for: the public /join/:token form, HRMS departments + positions,
// and which CRM login (role) a new joiner gets.
//
// The Google Form had ONE flat designation list; here each department shows its
// own positions (Placement / Freelance had none of their own, so they see all).

const DEPARTMENTS = [
  'Sales/Business Development',
  'Operations & Support',
  'Placement',
  'Academic Instructor',
  'Human Resource',
  'Finance',
  'Marketing',
  'Admin',
  'Information Technology',
  'Freelance',
  'Artificial Intelligence',
];

const ladder = (dept, list) => list.map((x) => x.replace('{d}', dept));
const DESIGNATIONS = {
  'Sales/Business Development': [
    'Intern - Business Developement',
    'Business Development Executive',
    'Senior Business Development Executive',
    'Subject Matter Expert - Sales',
    'Associate Team Lead - Sales',
    'Team Lead - Business Development',
    'Sr. Manager - Sales',
    'Team Manager - Sales',
    'Regional Manager - Sales',
    'Zonal Manager - Sales',
    'National Head - Sales',
    'Director - Sales',
    'Vice President - Sales',
  ],
  'Operations & Support': [
    'Intern - Operations',
    'Executive - Operations',
    'Senior Executive - Operations',
    'Associate Team Lead - Operations',
    'Team Lead - Operations',
    'Assistant Manger - Operations',
    'Team Manager - Operations',
    'Regional Manager - Operations',
    'Zonal Manager - Operations',
    'National Head - Operations',
    'Implementation Manager',
    'Asst. Support Manager',
    'Vice President - Operations',
  ],
  'Human Resource': [
    ...ladder('HR', ['Intern - {d}', 'Executive - {d}', 'Senior Executive - {d}', 'Associate Team Lead - {d}', 'Team Lead - {d}', 'Assistant Manger - {d}', 'Team Manager - {d}', 'Regional Manager - {d}', 'Zonal Manager - {d}', 'National Head - {d}', 'Director - {d}', 'Vice President - {d}']),
  ],
  Finance: [
    'Intern - Finance',
    'Executive - Finance',
    'Senior Executive - Finance',
    'Associate Team Lead - Finance',
    'Team Lead - Finance',
    'Assistant Manger (Tax) - Finance',
    'Assistant Manger (Cost) - Finance',
    'Assistant Manger (General) - Finance',
    'Team Manager - Finance',
    'Regional Manager - Finance',
    'Zonal Manager - Finance',
    'National Head - Finance',
    'Director - Finance',
    'Vice President - Finance',
  ],
  Marketing: [
    'Intern - Marketing',
    'Executive - Marketing',
    'Senior Executive - Marketing',
    'Associate Team Lead - Marketing',
    'Team Lead - Marketing',
    'Assistant Manger - Marketing',
    'Manager - Marketing',
    'Regional Manager - Marketing',
    'Zonal Manager - Marketing',
    'National Head - Marketing',
    'Director - Marketing',
    'Vice President - Marketing',
  ],
  Admin: ['Intern - Admin', 'Executive - Admin', 'Senior Executive - Admin', 'Associate Team Lead - Admin', 'Assistant Manger - Admin', 'Manager - Admin'],
  'Academic Instructor': ['Data Science Trainer', 'Software Development Trainer', 'Digital Marketing Trainer'],
  // 'IT Manager' is not on the Google Form — kept so the owner's title still sits in IT
  'Information Technology': ['Chief Technology Officer', 'IT Manager', 'Full Stack Developer', 'Web Development Intern'],
  'Artificial Intelligence': ['AI Engineer - AI', 'Prompt Engineer - AI', 'Agentic AI - Intern', 'Agentic AI - Developer'],
};
// every position on the Google Form, in its order (Placement / Freelance pick from these)
const ALL_DESIGNATIONS = [
  ...DESIGNATIONS['Sales/Business Development'],
  ...DESIGNATIONS['Operations & Support'],
  ...DESIGNATIONS['Human Resource'],
  ...DESIGNATIONS.Finance,
  ...DESIGNATIONS.Marketing,
  ...DESIGNATIONS.Admin,
  'Chief Technology Officer',
  ...DESIGNATIONS['Academic Instructor'],
  'Full Stack Developer',
  'Digital Marketing Trainer',
  'Web Development Intern',
  ...DESIGNATIONS['Artificial Intelligence'],
].filter((v, i, a) => a.indexOf(v) === i);
DESIGNATIONS.Placement = ALL_DESIGNATIONS;
DESIGNATIONS.Freelance = ALL_DESIGNATIONS;
const designationsOf = (dept) => DESIGNATIONS[dept] || ALL_DESIGNATIONS;

// Older HRMS / CRM department names → the form's names
const DEPT_ALIAS = {
  Sales: 'Sales/Business Development',
  Operations: 'Operations & Support',
  Support: 'Operations & Support',
  HR: 'Human Resource',
  'Software Development': 'Information Technology',
  'Web Development': 'Information Technology',
  Engineering: 'Information Technology',
  IT: 'Information Technology',
  'AI Development': 'Artificial Intelligence',
  Training: 'Academic Instructor',
  Management: 'Admin',
};
const canonDept = (d) => (DEPARTMENTS.includes(d) ? d : DEPT_ALIAS[d] || d || '');

// The CRM login a joiner gets. null role = no automatic login: the department has no
// CRM role (Marketing, Placement, Freelance) or the CRM role would be too powerful
// (the CRM "Admin" role = owner-level access) — HR picks the role on the submission.
const LEAD = /(team lead|team manager|manager|head|director|vice president|implementation)/i;
const INTERN = /intern/i;
function crmRoleFor(dept, designation) {
  const d = canonDept(dept);
  const t = String(designation || '');
  switch (d) {
    case 'Sales/Business Development':
      if (/director|vice president|national head|zonal manager|regional manager/i.test(t)) return { role: 'Sales Manager' };
      if (/sr\. manager|team manager/i.test(t)) return { role: 'Team Manager' };
      if (/^team lead/i.test(t)) return { role: 'Team Leader' };
      if (/associate team lead/i.test(t)) return { role: 'Assistant Team Leader' };
      if (/senior|subject matter expert/i.test(t)) return { role: 'Senior Executive' };
      if (INTERN.test(t)) return { role: 'Sales Intern' };
      return { role: 'Executive' };
    case 'Operations & Support':
      return { role: 'Support', subRole: LEAD.test(t) && !/associate/i.test(t) ? 'Support Manager' : INTERN.test(t) ? 'Support Staff' : 'Support Executive' };
    case 'Human Resource':
      return { role: 'HR', subRole: LEAD.test(t) && !/associate/i.test(t) ? 'HR Manager' : INTERN.test(t) ? 'HR Support' : 'HR Executive' };
    case 'Finance':
      return { role: 'Finance', subRole: LEAD.test(t) && !/associate/i.test(t) ? 'Finance Manager' : INTERN.test(t) ? 'Finance Support' : 'Finance Executive' };
    case 'Academic Instructor':
      // Teacher logins are LMS accounts (password login) — made in LMS › Teachers
      return { role: null, lms: true, why: 'Trainers sign in to the LMS with a password — add the teacher in LMS › Teachers.' };
    case 'Information Technology':
      return { role: 'Web Developer' };
    case 'Artificial Intelligence':
      return { role: 'AI Intern' };
    default:
      return { role: null, why: d === 'Admin' ? 'The CRM Admin role has owner-level access — HR picks the role.' : `There is no CRM role for ${d || 'this department'} yet — HR picks the role.` };
  }
}

// Which department head (services/hr/deptHead.js keys) gets the "new joiner" email
const HEAD_DEPT = {
  'Sales/Business Development': 'Sales',
  'Operations & Support': 'Support',
  Placement: 'Support',
  'Academic Instructor': 'LMS',
  'Human Resource': 'HR',
  Finance: 'Finance',
  'Information Technology': 'IT',
  // one unit with the Academic Instructor (2026-12-31, user ask): its head is the AI Development (LMS) head
  'Artificial Intelligence': 'LMS',
};

// The Google Form's uploads, in order. Aadhar, PAN and the bank proof are required;
// the rest are optional, exactly as on the Google Form (help text: full-time only).
const FT = 'Applicable only for full time employee, skip if you are a freelancer.';
const DOCS = [
  { key: 'aadhaar', label: 'Aadhar', required: true, docType: 'Aadhaar', section: 'identity' },
  { key: 'pan', label: 'PAN', required: true, docType: 'PAN', section: 'identity' },
  { key: 'bankProof', label: 'Bank Statement / Cancelled Cheque', required: true, docType: 'Other', section: 'bank' },
  { key: 'graduation', label: 'Graduation, Post-graduation final year mark sheet & certificate', docType: 'Educational', help: FT, section: 'docs' },
  { key: 'school', label: '10th & 12th standard Mark Sheet', docType: 'Educational', help: FT, section: 'docs' },
  { key: 'photo', label: 'Passport Size Photograph', docType: 'ID Proof', help: FT, section: 'docs' },
  { key: 'fnf', label: 'Copy of full and final settlement from your organization / salary certificate wherein which tax deduction is mentioned', docType: 'Payslip', help: FT, section: 'docs' },
  { key: 'experience', label: 'Copies of previous work exp. Certificates', docType: 'Experience', help: FT, section: 'docs' },
  { key: 'form16', label: 'Form 16/Tax certificate for current financial year', docType: 'Other', help: FT, section: 'docs' },
  { key: 'relieving', label: 'Experience Letter / Relieving Letter from recent employer', docType: 'Relieving Letter', help: FT, section: 'docs' },
  { key: 'salarySlips', label: 'Recent 3 month salary slip', docType: 'Payslip', help: FT, section: 'docs' },
  { key: 'resume', label: 'Resume', docType: 'Other', help: FT, section: 'docs' },
];

module.exports = { DEPARTMENTS, DESIGNATIONS, ALL_DESIGNATIONS, designationsOf, DEPT_ALIAS, canonDept, crmRoleFor, HEAD_DEPT, DOCS };
