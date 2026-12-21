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

// group key, design label, icon, members (NEW screen ids or old HRMS tab keys)
const GROUPS = [
  ['overview', 'Overview', DashboardOutlined, ['dashboard', 'workforce', 'analytics']],
  ['people', 'People & organization', TeamOutlined, ['employees', 'org', 'movements', 'documents', 'quality', 'users']],
  ['talent-acquisition', 'Talent acquisition', UserAddOutlined, ['recruitment', 'onboarding', 'assessment-hiring']],
  ['time', 'Time & attendance', FieldTimeOutlined, ['attendance', 'work-tracker', 'shifts', 'timesheets', 'leave', 'holidays']],
  ['payroll-finance', 'Payroll & finance', WalletOutlined, ['payroll', 'expenses', 'loans']],
  ['talent', 'Talent & experience', StarOutlined, ['performance', 'training', 'helpdesk', 'announcements', 'recognition']],
  ['operations', 'Operations', ToolOutlined, ['assets', 'exit']],
];
// old HRMS tabs replaced by a Figma screen
const REPLACED = { overview: 'overview/dashboard', employees: 'people/employees', documents: 'people/documents' };

export function hr360Tabs(oldTabs) {
  const byKey = Object.fromEntries(oldTabs.map((t) => [t.key, t]));
  const used = new Set(Object.keys(REPLACED));
  const groups = GROUPS.map(([key, label, Icon, members]) => ({
    key,
    label,
    Icon,
    children: members
      .map((m) => {
        if (NEW[m]) return NEW[m];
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
