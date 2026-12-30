// HRMS 360 sidebar (Figma "HRMS 360 Enterprise"): the HRMS section's tabs
// grouped the way the design's own sidebar groups them. New Figma screens
// carry `hr360: '<screen>'` (rendered by pages/Hr360); the older HRMS tabs
// keep working inside their design group until their phase is built.
import {
  DashboardOutlined,
  ApartmentOutlined,
  LineChartOutlined,
  IdcardOutlined,
  ClusterOutlined,
  SwapOutlined,
  FileProtectOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  UserAddOutlined,
  FieldTimeOutlined,
  WalletOutlined,
  StarOutlined,
  ToolOutlined,
  SolutionOutlined,
  ScheduleOutlined,
  MessageOutlined,
  GlobalOutlined,
  UserSwitchOutlined,
  CalendarOutlined,
  TableOutlined,
  ProjectOutlined,
  CoffeeOutlined,
  BookOutlined,
  DollarOutlined,
  BankOutlined,
  PercentageOutlined,
  ReconciliationOutlined,
  HeartOutlined,
  CarOutlined,
  TrophyOutlined,
  RiseOutlined,
  ReadOutlined,
  SmileOutlined,
  CustomerServiceOutlined,
  HomeOutlined,
  CrownOutlined,
  LaptopOutlined,
  KeyOutlined,
  ShopOutlined,
  FundOutlined,
  NotificationOutlined,
  BuildOutlined,
  ShoppingCartOutlined,
  PhoneOutlined,
  AlertOutlined,
  LogoutOutlined,
  CheckSquareOutlined,
  PartitionOutlined,
  BellOutlined,
  BarChartOutlined,
  AppstoreOutlined,
  RobotOutlined,
  AimOutlined,
  FormOutlined,
  LockOutlined,
  SafetyOutlined,
  AuditOutlined,
  EyeInvisibleOutlined,
  ApiOutlined,
  HistoryOutlined,
  ImportOutlined,
  CloudServerOutlined,
  RocketOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  ControlOutlined,
  AccountBookOutlined,
} from '@ant-design/icons';

const NEW = {
  dashboard: { key: 'dashboard', label: 'Executive overview', Icon: DashboardOutlined, hr360: 'dashboard' },
  workforce: { key: 'workforce', label: 'Workforce planning', Icon: ApartmentOutlined, hr360: 'workforce' },
  analytics: { key: 'analytics', label: 'People analytics', Icon: LineChartOutlined, hr360: 'analytics' },
  employees: { key: 'employees', label: 'Employee directory', Icon: IdcardOutlined, hr360: 'employees' },
  org: { key: 'org', label: 'Organization structure', Icon: ClusterOutlined, hr360: 'org' },
  movements: { key: 'movements', label: 'Employee movements', Icon: SwapOutlined, hr360: 'movements' },
  documents: { key: 'documents', label: 'Document vault', Icon: FileProtectOutlined, hr360: 'documents' },
  quality: { key: 'quality', label: 'Data quality centre', Icon: SafetyCertificateOutlined, hr360: 'quality' },
};

// HRMS.pdf blueprint screens on the record engine (pages/Hr360/RecordScreen.jsx,
// /api/hr360/records, 2026-12-27): add · edit · delete · status · charts · filters
const R = (key, label, Icon) => ({ key, label, Icon, hr360: key });
Object.assign(NEW, {
  recruitment: R('recruitment', 'Recruitment pipeline', SolutionOutlined),
  requisitions: R('requisitions', 'Manpower requisitions', FormOutlined),
  interviews: R('interviews', 'Interviews & assessments', MessageOutlined),
  offers: R('offers', 'Offers & background checks', SafetyOutlined),
  career: R('career', 'Career portal & referrals', GlobalOutlined),
  onboarding: R('onboarding', 'Onboarding & probation', UserSwitchOutlined),
  attendance: R('attendance', 'Attendance console', ScheduleOutlined),
  roster: R('roster', 'Shift roster', TableOutlined),
  punches: R('punches', 'Punches & regularization', FieldTimeOutlined),
  timesheets: R('timesheets', 'Timesheets & projects', ProjectOutlined),
  leave: R('leave', 'Leave management', CoffeeOutlined),
  ledger: R('ledger', 'Leave ledger & holidays', BookOutlined),
  payroll: R('payroll', 'Payroll workbench', DollarOutlined),
  salary: R('salary', 'Compensation & salary', WalletOutlined),
  payments: R('payments', 'Payments & reconciliation', BankOutlined),
  tax: R('tax', 'Tax & statutory', PercentageOutlined),
  settlement: R('settlement', 'Full & final settlement', ReconciliationOutlined),
  benefits: R('benefits', 'Benefits & insurance', HeartOutlined),
  expenses: R('expenses', 'Expenses & reimbursements', AccountBookOutlined),
  travel: R('travel', 'Travel & advances', CarOutlined),
  performance: R('performance', 'Performance & goals', TrophyOutlined),
  succession: R('succession', 'Succession & mobility', RiseOutlined),
  learning: R('learning', 'Learning & development', ReadOutlined),
  engagement: R('engagement', 'Engagement & surveys', SmileOutlined),
  helpdesk: R('helpdesk', 'HR service desk', CustomerServiceOutlined),
  employeehome: R('employeehome', 'Employee self-service', HomeOutlined),
  managerhome: R('managerhome', 'Manager self-service', CrownOutlined),
  assets: R('assets', 'Assets & inventory', LaptopOutlined),
  it: R('it', 'IT & access lifecycle', KeyOutlined),
  facilities: R('facilities', 'Admin & facilities', ShopOutlined),
  sales: R('sales', 'Sales workforce', FundOutlined),
  marketing: R('marketing', 'Marketing staffing', NotificationOutlined),
  operations: R('operations', 'Plant & operations', BuildOutlined),
  procurement: R('procurement', 'Procurement requests', ShoppingCartOutlined),
  support: R('support', 'Customer support staffing', PhoneOutlined),
  safety: R('safety', 'Quality, EHS & safety', AlertOutlined),
  exit: R('exit', 'Separation & alumni', LogoutOutlined),
  approvals: R('approvals', 'Approval inbox', CheckSquareOutlined),
  workflow: R('workflow', 'Workflow studio', PartitionOutlined),
  notifications: R('notifications', 'Notifications & tasks', BellOutlined),
  reports: R('reports', 'Reports & analytics', BarChartOutlined),
  dashbuilder: R('dashbuilder', 'Dashboard studio', AppstoreOutlined),
  ai: R('ai', 'AI intelligence & governance', RobotOutlined),
  metric: R('metric', 'Metric governance', AimOutlined),
  customfields: R('customfields', 'Custom fields & forms', FormOutlined),
  roles: R('roles', 'Roles & permissions', LockOutlined),
  security: R('security', 'Identity & security', SafetyCertificateOutlined),
  compliance: R('compliance', 'Compliance workbench', AuditOutlined),
  privacy: R('privacy', 'Privacy & records', EyeInvisibleOutlined),
  integrations: R('integrations', 'Integration operations', ApiOutlined),
  audit: R('audit', 'Audit & history', HistoryOutlined),
  imports: R('imports', 'Import / export centre', ImportOutlined),
  platform: R('platform', 'Platform administration', CloudServerOutlined),
  release: R('release', 'Release readiness', RocketOutlined),
  master: R('master', 'Policy & master setup', ControlOutlined),
});
export const HR360_RECORD_SCREENS = Object.values(NEW).filter((t) => !['dashboard', 'workforce', 'analytics', 'employees', 'org', 'movements', 'documents', 'quality', 'interviews'].includes(t.key)).map((t) => t.key);

// group key, design label, icon, members (NEW screen ids or old HRMS tab keys)
const GROUPS = [
  ['overview', 'Overview', DashboardOutlined, ['dashboard', 'workforce', 'analytics']],
  ['people', 'People & organization', TeamOutlined, ['employees', 'org', 'movements', 'documents', 'quality', 'users']],
  ['talent-acquisition', 'Talent acquisition', UserAddOutlined, ['recruitment', 'requisitions', 'interviews', 'offers', 'career', 'onboarding', 'aptitude-hiring']],
  ['time', 'Time & attendance', FieldTimeOutlined, ['attendance', 'work-tracker', 'roster', 'punches', 'timesheets', 'leave', 'ledger']],
  ['payroll-finance', 'Payroll & finance', WalletOutlined, ['payroll', 'salary', 'payments', 'tax', 'settlement', 'benefits', 'expenses', 'travel']],
  ['talent', 'Talent & experience', StarOutlined, ['performance', 'succession', 'learning', 'engagement', 'helpdesk', 'employeehome', 'managerhome']],
  ['operations', 'Operations', ToolOutlined, ['assets', 'it', 'facilities', 'sales', 'marketing', 'operations', 'procurement', 'support', 'safety', 'exit']],
  ['automation', 'Automation & insights', ThunderboltOutlined, ['approvals', 'workflow', 'notifications', 'reports', 'dashbuilder', 'ai', 'metric']],
  ['governance', 'Settings & governance', SettingOutlined, ['customfields', 'roles', 'security', 'compliance', 'privacy', 'integrations', 'audit', 'imports', 'platform', 'release', 'master']],
];
// old HRMS tabs replaced by a Figma screen
const REPLACED = {
  overview: 'overview/dashboard',
  employees: 'people/employees',
  documents: 'people/documents',
  // older HRMS tabs whose data now shows (and is edited) in a blueprint screen
  recruitment: 'talent-acquisition/recruitment',
  onboarding: 'talent-acquisition/onboarding',
  attendance: 'time/attendance',
  shifts: 'time/roster',
  timesheets: 'time/timesheets',
  leave: 'time/leave',
  holidays: 'governance/master',
  payroll: 'payroll-finance/payroll',
  expenses: 'payroll-finance/expenses',
  loans: 'payroll-finance/expenses',
  performance: 'talent/performance',
  training: 'talent/learning',
  helpdesk: 'talent/helpdesk',
  announcements: 'talent/engagement',
  recognition: 'talent/engagement',
  assets: 'operations/assets',
  exit: 'operations/exit',
  // Assessment & Hiring renamed Aptitude & Hiring (2026-12-29) — old links land
  'assessment-hiring': 'talent-acquisition/aptitude-hiring',
  'talent-acquisition/assessment-hiring': 'talent-acquisition/aptitude-hiring',
};

export function hr360Tabs(oldTabs) {
  const byKey = Object.fromEntries(oldTabs.map((t) => [t.key, t]));
  const used = new Set(Object.keys(REPLACED));
  const groups = GROUPS.map(([key, label, Icon, members]) => ({
    key,
    label,
    Icon,
    children: members
      .map((m) => {
        if (NEW[m]) {
          used.add(m);
          return NEW[m];
        }
        used.add(m);
        return byKey[m];
      })
      .filter(Boolean),
  }));
  // any old tab not placed above stays reachable under Operations
  const rest = oldTabs.filter((t) => !used.has(t.key));
  if (rest.length) groups[groups.length - 1].children.push(...rest);
  return groups;
}

// /hr/<old tab> → /hr/<group>/<tab>, so old links, bookmarks and header
// notifications (e.g. /hr/work-tracker?erp=leaves) still land.
export function hr360OldPaths(groups) {
  const out = { ...REPLACED };
  for (const g of groups) for (const c of g.children || []) if (!c.hr360) out[c.key] = `${g.key}/${c.key}`;
  return out;
}
