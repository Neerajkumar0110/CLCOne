// GENERATED from the HRMS 360 Figma design data (HRMS_360_Fixed_Import code.js, 2026-12-20).
// Exact on-screen words of every module screen. Do not hand-edit; regenerate.
const SPEC = {
 "dashboard": {
  "id": "dashboard",
  "group": "Overview",
  "crumb": "OVERVIEW",
  "title": "Executive overview",
  "subtitle": "People intelligence, workforce cost and hiring trends",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Active headcount",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Attendance rate",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Monthly payroll",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open positions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Workforce growth",
    "rows": [
     "Present",
     "On leave",
     "Absent",
     "Remote"
    ]
   },
   {
    "title": "Workforce distribution",
    "rows": [
     "Sales",
     "Engineering",
     "Operations",
     "People & HR",
     "Finance"
    ]
   },
   {
    "title": "Attendance this month",
    "rows": [
     "Present",
     "On leave",
     "Absent",
     "Remote"
    ]
   },
   {
    "title": "Needs your attention",
    "rows": []
   }
  ]
 },
 "workforce": {
  "id": "workforce",
  "group": "Overview",
  "crumb": "OVERVIEW",
  "title": "Workforce planning",
  "subtitle": "Manage sanctioned positions, demand and workforce mix",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Budgeted positions",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Actual headcount",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Vacancies",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Budget utilization",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Current period",
     "Previous period",
     "Target"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All workforce planning records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department",
    "Location"
   ],
   "columns": [
    "Position",
    "Department",
    "Location",
    "Budgeted",
    "Filled",
    "Vacancies",
    "Status"
   ],
   "avatar": false
  }
 },
 "analytics": {
  "id": "analytics",
  "group": "Overview",
  "crumb": "OVERVIEW",
  "title": "People analytics",
  "subtitle": "Governed trends, period comparisons and drill-down",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Attrition",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Retention",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Headcount growth",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Cost per employee",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Current period",
     "Previous period",
     "Target"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All people analytics records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department",
    "Location"
   ],
   "columns": [
    "Metric",
    "Current",
    "Previous",
    "Change",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "employees": {
  "id": "employees",
  "group": "People & organization",
  "crumb": "PEOPLE & ORGANIZATION",
  "title": "Employee directory",
  "subtitle": "Manage your workforce, records and lifecycle changes",
  "primary": "+ Add employee",
  "kpis": [
   {
    "label": "Total employees",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Active employees",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "On probation",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Notice period",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All employee records",
   "tabs": [
    "All",
    "Active",
    "Probation",
    "Notice period",
    "On leave"
   ],
   "filters": [
    "Company",
    "Department",
    "Location"
   ],
   "columns": [
    "Employee",
    "Employee ID",
    "Department",
    "Designation",
    "Location",
    "Employment type",
    "Attendance",
    "Status"
   ],
   "avatar": true
  }
 },
 "org": {
  "id": "org",
  "group": "People & organization",
  "crumb": "PEOPLE & ORGANIZATION",
  "title": "Organization structure",
  "subtitle": "Legal entities, business units, departments and reporting hierarchy",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Legal entities",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Departments",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Open positions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Cost centres",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Reporting hierarchy",
    "steps": [
     {
      "label": "CLC Group",
      "state": "done"
     },
     {
      "label": "Legal entity",
      "state": "done"
     },
     {
      "label": "Business unit",
      "state": "done"
     },
     {
      "label": "Division",
      "state": "current"
     },
     {
      "label": "Department",
      "state": "todo"
     },
     {
      "label": "Team",
      "state": "todo"
     }
    ]
   }
  ],
  "records": {
   "title": "All organization structure records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Legal entity",
    "Department"
   ],
   "columns": [
    "Organization unit",
    "Parent unit",
    "Department head",
    "Location",
    "Headcount",
    "Cost centre",
    "Status"
   ],
   "avatar": false
  }
 },
 "lifecycle": {
  "id": "lifecycle",
  "group": "People & organization",
  "crumb": "PEOPLE & ORGANIZATION",
  "title": "Employee movements",
  "subtitle": "Effective-dated transfers, promotions, contracts and confirmation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Pending movements",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Transfers",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Promotions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Contract renewals",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All employee movements records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department",
    "Movement type"
   ],
   "columns": [
    "Employee",
    "Movement type",
    "Current assignment",
    "New assignment",
    "Effective date",
    "Approver",
    "Status"
   ],
   "avatar": true
  }
 },
 "documents": {
  "id": "documents",
  "group": "People & organization",
  "crumb": "PEOPLE & ORGANIZATION",
  "title": "Document vault",
  "subtitle": "Secure documents, verification, letters, versions and retention",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Documents",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending verification",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Expiring soon",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Missing documents",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All document vault records",
   "tabs": [
    "All",
    "Verified",
    "Pending",
    "Missing",
    "Expiring soon"
   ],
   "filters": [
    "Employee",
    "Department",
    "Document type"
   ],
   "columns": [
    "Employee",
    "Document",
    "Category",
    "Version",
    "Expiry date",
    "Verifier",
    "Status"
   ],
   "avatar": true
  }
 },
 "quality": {
  "id": "quality",
  "group": "People & organization",
  "crumb": "PEOPLE & ORGANIZATION",
  "title": "Data quality centre",
  "subtitle": "Correct incomplete records, duplicate identities and invalid mappings",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Completeness",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Duplicate records",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Missing documents",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open corrections",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All data quality centre records",
   "tabs": [
    "All",
    "Ready",
    "In progress",
    "Overdue",
    "Pending review"
   ],
   "filters": [
    "Company",
    "Department",
    "Field"
   ],
   "columns": [
    "Employee",
    "Issue",
    "Field",
    "Severity",
    "Owner",
    "Last updated",
    "Status"
   ],
   "avatar": true
  }
 },
 "recruitment": {
  "id": "recruitment",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Recruitment pipeline",
  "subtitle": "Requisitions, job postings, candidates, interviews and offers",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open requisitions",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Applicants",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Interviews",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Offer acceptance",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Applied",
     "Screened",
     "Interviewed"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All recruitment pipeline records",
   "tabs": [
    "All",
    "Applied",
    "Screening",
    "Interview",
    "Offer"
   ],
   "filters": [
    "Department",
    "Job",
    "Recruiter"
   ],
   "columns": [
    "Candidate",
    "Job",
    "Source",
    "Recruiter",
    "Interview date",
    "Stage",
    "Status"
   ],
   "avatar": true
  }
 },
 "requisitions": {
  "id": "requisitions",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Manpower requisitions",
  "subtitle": "Budget checks, role descriptions, approvals and job openings",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open requisitions",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending approval",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Open roles",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Filled roles",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All manpower requisitions records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department"
   ],
   "columns": [
    "Requisition",
    "Job title",
    "Department",
    "Hiring manager",
    "Positions",
    "Budget",
    "Status"
   ],
   "avatar": false
  }
 },
 "interviews": {
  "id": "interviews",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Interviews & assessments",
  "subtitle": "Schedule panels, collect feedback and scorecards",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Scheduled",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Completed",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Feedback pending",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Assessments",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All interviews & assessments records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Job",
    "Recruiter",
    "Interviewer"
   ],
   "columns": [
    "Candidate",
    "Role",
    "Panel",
    "Interview date",
    "Assessment",
    "Scorecard",
    "Status"
   ],
   "avatar": true
  }
 },
 "offers": {
  "id": "offers",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Offers & background checks",
  "subtitle": "Compensation approval, e-sign and verification",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Offers released",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Accepted",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "BGV pending",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Joining soon",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All offers & background checks records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Job",
    "Recruiter",
    "Offer status"
   ],
   "columns": [
    "Candidate",
    "Role",
    "Proposed CTC",
    "Offer date",
    "Joining date",
    "BGV",
    "Status"
   ],
   "avatar": true
  }
 },
 "career": {
  "id": "career",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Career portal & referrals",
  "subtitle": "Internal jobs, career site, referrals and source tracking",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Live jobs",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Referrals",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Applications",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Talent pool",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All career portal & referrals records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Job",
    "Source"
   ],
   "columns": [
    "Job",
    "Department",
    "Location",
    "Applications",
    "Source",
    "Closing date",
    "Status"
   ],
   "avatar": false
  }
 },
 "onboarding": {
  "id": "onboarding",
  "group": "Talent acquisition",
  "crumb": "TALENT ACQUISITION",
  "title": "Onboarding & probation",
  "subtitle": "Pre-boarding, documents, Day-1 readiness and 30/60/90 reviews",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "New joiners",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Day-1 ready",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending tasks",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Probation due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Day-1 readiness",
    "steps": [
     {
      "label": "Pre-boarding",
      "state": "done"
     },
     {
      "label": "Documents",
      "state": "done"
     },
     {
      "label": "Day 1",
      "state": "done"
     },
     {
      "label": "IT setup",
      "state": "current"
     },
     {
      "label": "Assets",
      "state": "todo"
     },
     {
      "label": "Induction",
      "state": "todo"
     },
     {
      "label": "Probation",
      "state": "todo"
     }
    ]
   }
  ],
  "records": {
   "title": "All onboarding & probation records",
   "tabs": [
    "All",
    "Pre-boarding",
    "In progress",
    "Day-1 ready",
    "Probation"
   ],
   "filters": [
    "Department",
    "Joining date",
    "HR owner"
   ],
   "columns": [
    "Employee",
    "Joining date",
    "Checklist",
    "IT setup",
    "Assets",
    "Probation end",
    "Status"
   ],
   "avatar": true
  }
 },
 "attendance": {
  "id": "attendance",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Attendance console",
  "subtitle": "Daily attendance, working hours and punch exceptions",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Present",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Absent",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Late arrivals",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Missing punches",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Current period",
     "Previous period",
     "Target"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All attendance console records",
   "tabs": [
    "All",
    "Present",
    "Absent",
    "Late arrival",
    "Missing punch"
   ],
   "filters": [
    "Company",
    "Department",
    "Location"
   ],
   "columns": [
    "Employee",
    "Shift",
    "Scheduled in",
    "Actual in",
    "Actual out",
    "Break",
    "Working hours",
    "Status"
   ],
   "avatar": true
  }
 },
 "roster": {
  "id": "roster",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Shift roster",
  "subtitle": "Plan shifts, coverage, cross-midnight schedules and swaps",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Shift coverage",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Unassigned shifts",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Swap requests",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Overtime hours",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All shift roster records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Location",
    "Shift"
   ],
   "columns": [
    "Employee",
    "Shift",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Status"
   ],
   "avatar": true
  }
 },
 "punches": {
  "id": "punches",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Punches & regularization",
  "subtitle": "Mobile, web and device events, corrections and reconciliation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Punches today",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Missing punches",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Correction requests",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Sync failures",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All punches & regularization records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Employee",
    "Shift",
    "Device"
   ],
   "columns": [
    "Employee",
    "Punch date",
    "In/out",
    "Source",
    "Device",
    "Exception",
    "Status"
   ],
   "avatar": true
  }
 },
 "timesheets": {
  "id": "timesheets",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Timesheets & projects",
  "subtitle": "Project, client and task allocation with billable hours",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Logged hours",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Billable hours",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Utilization",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Pending approval",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All timesheets & projects records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Project",
    "Employee"
   ],
   "columns": [
    "Employee",
    "Project",
    "Task",
    "Date",
    "Billable hours",
    "Non-billable hours",
    "Status"
   ],
   "avatar": true
  }
 },
 "leave": {
  "id": "leave",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Leave management",
  "subtitle": "Requests, balances, policies and absence trends",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "On leave today",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending approval",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Leave utilization",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Comp-off balance",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All leave management records",
   "tabs": [
    "All",
    "Pending",
    "Approved",
    "Rejected",
    "Cancelled"
   ],
   "filters": [
    "Department",
    "Employee",
    "Leave type"
   ],
   "columns": [
    "Employee",
    "Leave type",
    "Start date",
    "End date",
    "Days",
    "Balance",
    "Approver",
    "Status"
   ],
   "avatar": true
  }
 },
 "ledger": {
  "id": "ledger",
  "group": "Time & attendance",
  "crumb": "TIME & ATTENDANCE",
  "title": "Leave ledger & holidays",
  "subtitle": "Accrual, carry-forward, encashment and holiday calendars",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Opening balance",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Accrued days",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Consumed days",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Closing balance",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All leave ledger & holidays records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Location",
    "Leave type"
   ],
   "columns": [
    "Employee",
    "Leave type",
    "Opening",
    "Accrued",
    "Used",
    "Adjustment",
    "Closing",
    "Status"
   ],
   "avatar": true
  }
 },
 "payroll": {
  "id": "payroll",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Payroll workbench",
  "subtitle": "Review inputs, variances, approvals and payment reconciliation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Gross pay",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Net pay",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Employer cost",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Exceptions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "December payroll processing",
    "steps": [
     {
      "label": "Inputs",
      "state": "done"
     },
     {
      "label": "Validation",
      "state": "done"
     },
     {
      "label": "Calculation",
      "state": "done"
     },
     {
      "label": "Variance",
      "state": "current"
     },
     {
      "label": "Approval",
      "state": "todo"
     },
     {
      "label": "Bank file",
      "state": "todo"
     },
     {
      "label": "Payslips",
      "state": "todo"
     }
    ]
   }
  ],
  "records": {
   "title": "All payroll workbench records",
   "tabs": [
    "All",
    "Draft",
    "Validation failed",
    "Ready for review",
    "Approved"
   ],
   "filters": [
    "Company",
    "Pay group",
    "Department"
   ],
   "columns": [
    "Employee",
    "Pay group",
    "Payable days",
    "Gross pay",
    "Deductions",
    "Net pay",
    "Variance",
    "Status"
   ],
   "avatar": true
  }
 },
 "salary": {
  "id": "salary",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Compensation & salary",
  "subtitle": "CTC, pay components, bands and effective-dated revisions",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Annual CTC",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Salary structures",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending revisions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Pay groups",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All compensation & salary records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department",
    "Grade"
   ],
   "columns": [
    "Employee",
    "Pay group",
    "Salary structure",
    "Monthly CTC",
    "Annual CTC",
    "Effective date",
    "Status"
   ],
   "avatar": true
  }
 },
 "payments": {
  "id": "payments",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Payments & reconciliation",
  "subtitle": "Bank files, payroll funding, payment retries and GL journals",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Payments due",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Paid",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Failed transactions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Unreconciled",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All payments & reconciliation records",
   "tabs": [
    "All",
    "Paid",
    "Pending",
    "Failed",
    "Reconciled"
   ],
   "filters": [
    "Company",
    "Bank"
   ],
   "columns": [
    "Payment ID",
    "Employee",
    "Bank reference",
    "Net pay",
    "Payment date",
    "Reconciliation",
    "Status"
   ],
   "avatar": false
  }
 },
 "tax": {
  "id": "tax",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Tax & statutory contributions",
  "subtitle": "Tax declarations, PF, ESI, PT, LWF and statutory exports",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Declarations",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending proofs",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Statutory obligations",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open reconciliation",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All tax & statutory contributions records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Legal entity",
    "State",
    "Tax regime"
   ],
   "columns": [
    "Employee",
    "Tax regime",
    "Proofs",
    "PF eligibility",
    "ESI eligibility",
    "TDS",
    "Status"
   ],
   "avatar": true
  }
 },
 "settlement": {
  "id": "settlement",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Full & final settlement",
  "subtitle": "Notice pay, leave encashment, recoveries and final payment",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open cases",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Due settlements",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Completed",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Exceptions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All full & final settlement records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Employee",
    "Department",
    "Exit date"
   ],
   "columns": [
    "Employee",
    "Last working day",
    "Salary dues",
    "Leave encashment",
    "Recoveries",
    "Net settlement",
    "Status"
   ],
   "avatar": true
  }
 },
 "benefits": {
  "id": "benefits",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Benefits & insurance",
  "subtitle": "Enrolment, nominations, claims and eligible plans",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Employees enrolled",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Open enrolments",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Claims",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Renewals due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All benefits & insurance records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Plan",
    "Department"
   ],
   "columns": [
    "Employee",
    "Benefit plan",
    "Coverage",
    "Nominee",
    "Enrollment date",
    "Renewal date",
    "Status"
   ],
   "avatar": true
  }
 },
 "expenses": {
  "id": "expenses",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Expense & reimbursements",
  "subtitle": "Receipt verification, split allocations and cost-centre reconciliation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Total claims",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending approvals",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Reimbursed",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Policy exceptions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All expense & reimbursements records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Employee",
    "Department",
    "Expense type"
   ],
   "columns": [
    "Claim ID",
    "Employee",
    "Category",
    "Amount",
    "Receipt",
    "Approver",
    "Status"
   ],
   "avatar": false
  }
 },
 "travel": {
  "id": "travel",
  "group": "Payroll & finance",
  "crumb": "PAYROLL & FINANCE",
  "title": "Travel & advances",
  "subtitle": "Itineraries, advances, booking references and settlement",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open trips",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Travel advances",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending approval",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Unsettled",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All travel & advances records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Employee",
    "Department",
    "Destination"
   ],
   "columns": [
    "Request",
    "Employee",
    "Destination",
    "Travel dates",
    "Advance",
    "Approver",
    "Status"
   ],
   "avatar": false
  }
 },
 "performance": {
  "id": "performance",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Performance & goals",
  "subtitle": "Review cycles, OKRs, calibration, feedback and development",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Goal completion",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Review completion",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Reviews due",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Development plans",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All performance & goals records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Employee",
    "Review cycle"
   ],
   "columns": [
    "Employee",
    "Goal / review",
    "Target",
    "Progress",
    "Due date",
    "Reviewer",
    "Status"
   ],
   "avatar": true
  }
 },
 "succession": {
  "id": "succession",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Succession & mobility",
  "subtitle": "Critical roles, talent reviews, career paths and mobility",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Critical roles",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Successor coverage",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Internal moves",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open reviews",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All succession & mobility records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Position",
    "Grade"
   ],
   "columns": [
    "Position",
    "Department",
    "Incumbent",
    "Successor pool",
    "Readiness",
    "Review date",
    "Status"
   ],
   "avatar": false
  }
 },
 "learning": {
  "id": "learning",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Learning & development",
  "subtitle": "Courses, assignments, assessments, certifications and skills",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Training completion",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Mandatory training due",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Learning hours",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Certificates expiring",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All learning & development records",
   "tabs": [
    "All",
    "Assigned",
    "In progress",
    "Completed",
    "Overdue"
   ],
   "filters": [
    "Department",
    "Course",
    "Trainer"
   ],
   "columns": [
    "Course",
    "Category",
    "Trainer",
    "Enrolled",
    "Completion",
    "Certification expiry",
    "Status"
   ],
   "avatar": false
  }
 },
 "engagement": {
  "id": "engagement",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Engagement & surveys",
  "subtitle": "Announcements, anonymous surveys, recognition and action plans",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Participation",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Engagement score",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Open surveys",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Recognitions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All engagement & surveys records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Company",
    "Department",
    "Survey"
   ],
   "columns": [
    "Survey / announcement",
    "Audience",
    "Owner",
    "Responses",
    "Close date",
    "Actions due",
    "Status"
   ],
   "avatar": false
  }
 },
 "helpdesk": {
  "id": "helpdesk",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "HR service desk",
  "subtitle": "Knowledge base, case routing, service SLA and confidential escalation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open tickets",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "SLA compliance",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Overdue",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Resolved",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All hr service desk records",
   "tabs": [
    "All",
    "Open",
    "In progress",
    "Overdue",
    "Resolved"
   ],
   "filters": [
    "Department",
    "Category",
    "Priority"
   ],
   "columns": [
    "Ticket ID",
    "Subject",
    "Requester",
    "Category",
    "Priority",
    "SLA due",
    "Status"
   ],
   "avatar": false
  }
 },
 "employeehome": {
  "id": "employeehome",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Employee self-service",
  "subtitle": "My attendance, leave, payslips, documents, requests and learning",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "My leave balance",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Working hours",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending requests",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Assigned courses",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Current period",
     "Previous period",
     "Target"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All employee self-service records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Date",
    "Request type",
    "Status"
   ],
   "columns": [
    "Request",
    "Type",
    "Submitted",
    "Approver",
    "Due date",
    "Status"
   ],
   "avatar": false
  }
 },
 "managerhome": {
  "id": "managerhome",
  "group": "Talent & experience",
  "crumb": "TALENT & EXPERIENCE",
  "title": "Manager self-service",
  "subtitle": "Team attendance, approvals, performance and allocation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "My team",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Present today",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending approvals",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Probation due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Operational breakdown",
    "rows": [
     "Current period",
     "Previous period",
     "Target"
    ]
   },
   {
    "title": "Performance indicators",
    "rows": [
     "Completed",
     "In progress",
     "Pending"
    ]
   }
  ],
  "records": {
   "title": "All manager self-service records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Team",
    "Employee",
    "Location"
   ],
   "columns": [
    "Employee",
    "Shift",
    "Attendance",
    "Pending requests",
    "Goal progress",
    "Status"
   ],
   "avatar": true
  }
 },
 "assets": {
  "id": "assets",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Assets & inventory",
  "subtitle": "Assignment, maintenance, custody, return and stock audit",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Total assets",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Assigned",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Available",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Return due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All assets & inventory records",
   "tabs": [
    "All",
    "Assigned",
    "Available",
    "Maintenance",
    "Return due"
   ],
   "filters": [
    "Asset type",
    "Department",
    "Location"
   ],
   "columns": [
    "Asset ID",
    "Asset",
    "Serial number",
    "Assignee",
    "Condition",
    "Warranty expiry",
    "Status"
   ],
   "avatar": false
  }
 },
 "it": {
  "id": "it",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "IT & access lifecycle",
  "subtitle": "Account provisioning, review, SSO, access revocation and security",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Access requests",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Provisioned",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Reviews due",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Leaver closures",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All it & access lifecycle records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Application",
    "Employee",
    "Access role"
   ],
   "columns": [
    "Employee",
    "Application",
    "Access role",
    "Owner",
    "Expiry date",
    "Access review",
    "Status"
   ],
   "avatar": true
  }
 },
 "facilities": {
  "id": "facilities",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Admin & facilities",
  "subtitle": "Desk, access card, parking, transport, cafeteria and visitor requests",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open requests",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Allocated desks",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Access cards",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Overdue tasks",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All admin & facilities records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Location",
    "Employee",
    "Facility"
   ],
   "columns": [
    "Request",
    "Employee",
    "Facility",
    "Location",
    "Owner",
    "Due date",
    "Status"
   ],
   "avatar": false
  }
 },
 "sales": {
  "id": "sales",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Sales workforce",
  "subtitle": "Territory, targets, field attendance and approved incentives",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Sales headcount",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Target achievement",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Field attendance",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Incentives",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All sales workforce records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Territory",
    "Team",
    "Manager"
   ],
   "columns": [
    "Employee",
    "Territory",
    "Target",
    "Achievement",
    "Incentive",
    "Attendance",
    "Status"
   ],
   "avatar": true
  }
 },
 "marketing": {
  "id": "marketing",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Marketing staffing",
  "subtitle": "Campaign/project resource assignment and vendor expenses",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Campaign staffing",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Allocated employees",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Expense claims",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Training due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All marketing staffing records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Campaign",
    "Team",
    "Project"
   ],
   "columns": [
    "Campaign",
    "Project",
    "Employee",
    "Allocation",
    "Cost",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "operations": {
  "id": "operations",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Plant & operations",
  "subtitle": "Manpower, shift coverage, contract workforce and safety readiness",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Shift coverage",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Workforce available",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Overtime",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Skills ready",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All plant & operations records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Plant",
    "Location",
    "Shift"
   ],
   "columns": [
    "Team",
    "Plant",
    "Shift",
    "Required",
    "Available",
    "Skill readiness",
    "Status"
   ],
   "avatar": false
  }
 },
 "procurement": {
  "id": "procurement",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Procurement requests",
  "subtitle": "Equipment purchase requisition, vendor and PO reference",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Purchase requests",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Pending budget",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "PO issued",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Goods received",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All procurement requests records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Department",
    "Vendor",
    "Category"
   ],
   "columns": [
    "Request ID",
    "Equipment",
    "Requester",
    "Vendor",
    "Budget",
    "PO reference",
    "Status"
   ],
   "avatar": false
  }
 },
 "support": {
  "id": "support",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Customer support staffing",
  "subtitle": "Queue certification, schedule adherence and SLA staffing",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Coverage",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Adherence",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Certified agents",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Training due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All customer support staffing records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Queue",
    "Team",
    "Shift"
   ],
   "columns": [
    "Employee",
    "Queue",
    "Shift",
    "Skill",
    "Adherence",
    "Training",
    "Status"
   ],
   "avatar": true
  }
 },
 "safety": {
  "id": "safety",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Quality, EHS & safety",
  "subtitle": "Safety induction, PPE, incidents and corrective action",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Mandatory training",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "PPE issued",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Open incidents",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Actions due",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All quality, ehs & safety records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Plant",
    "Incident type",
    "Certification"
   ],
   "columns": [
    "Case",
    "Location",
    "Category",
    "Owner",
    "Priority",
    "Due date",
    "Status"
   ],
   "avatar": false
  }
 },
 "exit": {
  "id": "exit",
  "group": "Operations",
  "crumb": "OPERATIONS",
  "title": "Separation & alumni",
  "subtitle": "Handover, clearance, access closure, F&F and letters",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Notice period",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Open clearances",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Settlement due",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Exited",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Exit clearance progress",
    "steps": [
     {
      "label": "HR review",
      "state": "done"
     },
     {
      "label": "Notice",
      "state": "done"
     },
     {
      "label": "Handover",
      "state": "done"
     },
     {
      "label": "Asset return",
      "state": "current"
     },
     {
      "label": "IT closure",
      "state": "todo"
     },
     {
      "label": "F&F",
      "state": "todo"
     },
     {
      "label": "Letters",
      "state": "todo"
     }
    ]
   }
  ],
  "records": {
   "title": "All separation & alumni records",
   "tabs": [
    "All",
    "Notice period",
    "Handover",
    "Clearance",
    "Settlement"
   ],
   "filters": [
    "Employee",
    "Department",
    "Exit type"
   ],
   "columns": [
    "Employee",
    "Exit reason",
    "Last working day",
    "Handover",
    "Asset return",
    "IT closure",
    "Status"
   ],
   "avatar": true
  }
 },
 "approvals": {
  "id": "approvals",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Approval inbox",
  "subtitle": "Review current and proposed values, evidence, policy and SLA",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Pending approval",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Assigned to me",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Overdue",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Completed",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All approval inbox records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Request type",
    "Department",
    "Approver"
   ],
   "columns": [
    "Request ID",
    "Request type",
    "Employee",
    "Submitted",
    "Approver",
    "SLA due",
    "Status"
   ],
   "avatar": false
  }
 },
 "workflow": {
  "id": "workflow",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Workflow studio",
  "subtitle": "Versioned triggers, conditional approvals, retries and escalation",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Active workflows",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Running instances",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Failed steps",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "SLA breaches",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "mid": [
   {
    "title": "Workflow canvas · v2.1",
    "steps": [
     {
      "label": "Trigger",
      "state": "done"
     },
     {
      "label": "Conditions",
      "state": "done"
     },
     {
      "label": "HR approval",
      "state": "done"
     },
     {
      "label": "Task creation",
      "state": "current"
     },
     {
      "label": "Escalation",
      "state": "todo"
     },
     {
      "label": "Completion",
      "state": "todo"
     }
    ]
   }
  ],
  "records": {
   "title": "All workflow studio records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Trigger",
    "Owner",
    "Version"
   ],
   "columns": [
    "Workflow",
    "Trigger",
    "Version",
    "Owner",
    "Last run",
    "Failed steps",
    "Status"
   ],
   "avatar": false
  }
 },
 "notifications": {
  "id": "notifications",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Notifications & tasks",
  "subtitle": "Reminder schedules, delivery logs, tasks and exceptions",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Unread",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Action required",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Overdue",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Delivered",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All notifications & tasks records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Category",
    "Channel",
    "Owner"
   ],
   "columns": [
    "Notification / task",
    "Module",
    "Recipient",
    "Channel",
    "Due date",
    "Priority",
    "Status"
   ],
   "avatar": false
  }
 },
 "reports": {
  "id": "reports",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Reports & analytics",
  "subtitle": "Custom reports, saved views, export and scheduled delivery",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Saved reports",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Scheduled reports",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Exports",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Delivery failures",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All reports & analytics records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Data source",
    "Owner",
    "Format"
   ],
   "columns": [
    "Report",
    "Data source",
    "Owner",
    "Schedule",
    "Format",
    "Last run",
    "Status"
   ],
   "avatar": false
  }
 },
 "dashbuilder": {
  "id": "dashbuilder",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Dashboard studio",
  "subtitle": "Role-specific widgets, metrics, comparisons and drill-down",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Dashboards",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Shared views",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Available widgets",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Draft dashboards",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All dashboard studio records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Data source",
    "Owner",
    "Role"
   ],
   "columns": [
    "Dashboard",
    "Owner",
    "Audience",
    "Widgets",
    "Updated",
    "Visibility",
    "Status"
   ],
   "avatar": false
  }
 },
 "ai": {
  "id": "ai",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "AI intelligence & governance",
  "subtitle": "Grounded policy assistant, reviewed recommendations and model controls",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Active use cases",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Human reviews",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Evaluation score",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open incidents",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All ai intelligence & governance records",
   "tabs": [
    "All",
    "Approved",
    "Review required",
    "Testing",
    "Disabled"
   ],
   "filters": [
    "Use case",
    "Model",
    "Risk level"
   ],
   "columns": [
    "Use case",
    "Model version",
    "Risk",
    "Owner",
    "Evaluation",
    "Human review",
    "Status"
   ],
   "avatar": false
  }
 },
 "metric": {
  "id": "metric",
  "group": "Automation & insights",
  "crumb": "AUTOMATION & INSIGHTS",
  "title": "Metric governance & adoption",
  "subtitle": "Metric lineage, versioned formulas, warehouse and adoption",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Governed metrics",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Reconciled datasets",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Active users",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Task completion",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All metric governance & adoption records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Data source",
    "Metric",
    "Owner"
   ],
   "columns": [
    "Metric",
    "Definition",
    "Source",
    "Owner",
    "Version",
    "Quality",
    "Status"
   ],
   "avatar": false
  }
 },
 "customfields": {
  "id": "customfields",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Custom fields & forms",
  "subtitle": "Create field types, validation, visibility, and form versions",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Custom fields",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Published forms",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Draft forms",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Pending changes",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All custom fields & forms records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Module",
    "Field type",
    "Company"
   ],
   "columns": [
    "Field / form",
    "Module",
    "Type",
    "Required",
    "Filterable",
    "Version",
    "Status"
   ],
   "avatar": false
  }
 },
 "roles": {
  "id": "roles",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Roles & permissions",
  "subtitle": "Tenant, legal entity, row and field access, maker-checker",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Active roles",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Users",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Access reviews",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Privileged sessions",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All roles & permissions records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Role",
    "Company",
    "Scope"
   ],
   "columns": [
    "Role",
    "Scope",
    "View",
    "Edit",
    "Approve",
    "Export",
    "Status"
   ],
   "avatar": false
  }
 },
 "security": {
  "id": "security",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Identity & security",
  "subtitle": "SSO, MFA, SCIM, sessions, access reviews and incident evidence",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "MFA enabled",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Active sessions",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Access reviews",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Open incidents",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All identity & security records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Role",
    "Device"
   ],
   "columns": [
    "Event / user",
    "Type",
    "Provider",
    "Last activity",
    "Risk",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "compliance": {
  "id": "compliance",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Compliance workbench",
  "subtitle": "Jurisdiction-aware obligations, statutory rules, receipts and evidence",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Upcoming obligations",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Overdue",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Rule versions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Reconciled",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All compliance workbench records",
   "tabs": [
    "All",
    "Ready",
    "In progress",
    "Overdue",
    "Pending review"
   ],
   "filters": [
    "Legal entity",
    "State",
    "Obligation"
   ],
   "columns": [
    "Obligation",
    "Jurisdiction",
    "Period",
    "Due date",
    "Owner",
    "Evidence",
    "Status"
   ],
   "avatar": false
  }
 },
 "privacy": {
  "id": "privacy",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Privacy & records",
  "subtitle": "Processing register, rights requests, retention, legal holds and incidents",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Open rights requests",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Retention actions",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Legal holds",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Incidents",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All privacy & records records",
   "tabs": [
    "All",
    "Ready",
    "In progress",
    "Overdue",
    "Pending review"
   ],
   "filters": [
    "Data category",
    "Purpose",
    "Request type"
   ],
   "columns": [
    "Request / record",
    "Purpose",
    "Data category",
    "Owner",
    "SLA due",
    "Retention",
    "Status"
   ],
   "avatar": false
  }
 },
 "integrations": {
  "id": "integrations",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Integration operations",
  "subtitle": "Biometric, bank, ERP, LMS, SSO, webhooks and retry queue",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Connected services",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Success rate",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Queue depth",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Failed events",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All integration operations records",
   "tabs": [
    "All",
    "Connected",
    "Syncing",
    "Retrying",
    "Failed"
   ],
   "filters": [
    "Provider",
    "Severity"
   ],
   "columns": [
    "Integration",
    "System",
    "Last sync",
    "Success rate",
    "Queue depth",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "audit": {
  "id": "audit",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Audit & history",
  "subtitle": "Tamper-resistant event view, actor, changes, approval evidence",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Events today",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Sensitive changes",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Exports",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Permission changes",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All audit & history records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Module",
    "Actor",
    "Action"
   ],
   "columns": [
    "Event ID",
    "Actor",
    "Module",
    "Action",
    "Record",
    "Timestamp",
    "Status"
   ],
   "avatar": false
  }
 },
 "imports": {
  "id": "imports",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Import / export centre",
  "subtitle": "Templates, mapping, validation, approval, reconciliation and download",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Imports",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Valid records",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Failed rows",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Exports",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All import / export centre records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Module",
    "Operation",
    "Owner"
   ],
   "columns": [
    "Job ID",
    "File",
    "Operation",
    "Records",
    "Valid / invalid",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "platform": {
  "id": "platform",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Platform administration",
  "subtitle": "Tenants, subscriptions, support access, backup and system health",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Tenants",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Active users",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Service health",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Backup status",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All platform administration records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Tenant",
    "Plan",
    "Environment"
   ],
   "columns": [
    "Tenant / service",
    "Plan",
    "Region",
    "Usage",
    "Health",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 },
 "release": {
  "id": "release",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Release readiness",
  "subtitle": "Discovery, traceability, migration, UAT and sign-off controls",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "P0 gates",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Testing passed",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Open risks",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Approvals",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All release readiness records",
   "tabs": [
    "All",
    "Ready",
    "In progress",
    "Overdue",
    "Pending review"
   ],
   "filters": [
    "Phase",
    "Owner",
    "Priority"
   ],
   "columns": [
    "Gate",
    "Phase",
    "Owner",
    "Evidence",
    "Due date",
    "Approval",
    "Status"
   ],
   "avatar": false
  }
 },
 "master": {
  "id": "master",
  "group": "Settings & governance",
  "crumb": "SETTINGS & GOVERNANCE",
  "title": "Policy & master setup",
  "subtitle": "Policy groups, pay rules, templates, numbering and localization",
  "primary": "+ New record",
  "kpis": [
   {
    "label": "Published policies",
    "icon": "✦",
    "tone": "#5046E5"
   },
   {
    "label": "Masters",
    "icon": "↗",
    "tone": "#087E66"
   },
   {
    "label": "Pending versions",
    "icon": "▥",
    "tone": "#2777A7"
   },
   {
    "label": "Active templates",
    "icon": "◷",
    "tone": "#A35E0B"
   }
  ],
  "records": {
   "title": "All policy & master setup records",
   "tabs": [
    "All",
    "Active",
    "Pending",
    "Approved",
    "In progress"
   ],
   "filters": [
    "Module",
    "Company",
    "Policy type"
   ],
   "columns": [
    "Policy / master",
    "Module",
    "Company",
    "Version",
    "Effective date",
    "Owner",
    "Status"
   ],
   "avatar": false
  }
 }
};
export default SPEC;
