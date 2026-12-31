import { useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown, Layout, Badge, Button } from 'antd';

import { LogoutOutlined, ToolOutlined, UserOutlined, MoonOutlined, SunOutlined, FieldTimeOutlined } from '@ant-design/icons';

import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_PANEL_ROLES } from '@/config/roles';

import { FILE_BASE_URL } from '@/config/serverApiConfig';

import useLanguage from '@/locale/useLanguage';
import { useTheme } from '@/context/themeContext';

import NotificationBell from './NotificationBell';
import ChatChannels from './ChatChannels';
import WhatsAppButton from './WhatsAppButton';
import WorkdayWidget from '@/components/Workday';
import TargetsButton from '@/components/TaskTargets';
import TargetsMenu from '@/components/CallTarget/TargetsMenu';
import EnquiryQueueButton from '@/components/EnquiryQueue';
import AssignedTickets from '@/components/AssignedTickets';
import TeamTasksButton from '@/components/TeamTasksButton';
import RaiseTicketButton from '@/components/RaiseTicketButton';
import PhotoReminder from '@/components/PhotoReminder';
import useFreshName from '@/hooks/useFreshName';

export default function HeaderContent() {
  useFreshName(); // an old login name (e.g. IDURAR Admin) is refreshed from the profile
  const currentAdmin = useSelector(selectCurrentAdmin);
  const { isDark, toggleTheme, palette, setPalette, palettes } = useTheme();
  const { Header } = Layout;

  const translate = useLanguage();

  // account card at the top of the profile menu (redesigned 2026-12-06:
  // dark name / muted email / role chip — readable on the white menu)
  const ProfileDropdown = () => {
    const navigate = useNavigate();
    const fullName = [currentAdmin?.name, currentAdmin?.surname].filter(Boolean).join(' ');
    return (
      <div className="profileDropdown" onClick={() => navigate('/profile')}>
        <Avatar
          size={44}
          className="profileDropdownAvatar"
          src={currentAdmin?.photo ? FILE_BASE_URL + currentAdmin?.photo : undefined}
          style={{ color: '#c2410c', backgroundColor: currentAdmin?.photo ? 'transparent' : '#ffedd5', fontWeight: 800, flex: 'none' }}
        >
          {currentAdmin?.name?.charAt(0)?.toUpperCase()}
        </Avatar>
        <div className="profileDropdownInfo">
          <p className="pd-name" title={fullName}>{fullName || 'My account'}</p>
          <p className="pd-email" title={currentAdmin?.email}>{currentAdmin?.email}</p>
          {currentAdmin?.role ? <span className="pd-role">{currentAdmin.role === 'owner' ? 'Owner' : currentAdmin.roleLabel || currentAdmin.role}</span> : null}
        </div>
      </div>
    );
  };

  const DropdownMenu = ({ text }) => {
    return <span style={{}}>{text}</span>;
  };

  const items = [
    {
      label: <ProfileDropdown className="headerDropDownMenu" />,
      key: 'ProfileDropdown',
    },
    {
      type: 'divider',
    },
    {
      icon: <UserOutlined />,
      key: 'settingProfile',
      label: (
        <Link to={'/profile'}>
          <DropdownMenu text={translate('profile_settings')} />
        </Link>
      ),
    },
    {
      icon: <ToolOutlined />,
      key: 'settingApp',
      label: <Link to={'/settings'}>{translate('app_settings')}</Link>,
    },
    // Attendance ERP — every staff user's own panel (attendance, leaves, hours).
    // Staff only (not the owner / Super Admin / LMS). Non-Sales staff get access
    // once they are sent the ERP login email; the portal says so otherwise.
    ...(!currentAdmin || ['owner', 'Super Admin'].includes(currentAdmin.role) || LMS_PANEL_ROLES.includes(currentAdmin.role)
      ? []
      : [
          {
            icon: <FieldTimeOutlined />,
            key: 'employeePortal',
            label: <Link to={'/employee/dashboard'}>Employee Portal (my attendance &amp; leaves)</Link>,
          },
        ]),

    {
      type: 'divider',
    },

    {
      icon: <LogoutOutlined />,
      key: 'logout',
      danger: true,
      label: <Link to={'/logout'}>{translate('logout')}</Link>,
    },
  ];

  return (
    <Header
      className="app-header"
      style={{
        padding: '0 20px',
        height: 64,
        lineHeight: 'normal',
        display: 'flex',
        flexDirection: 'row-reverse',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: '14px',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        borderBottom: '1px solid var(--nav-border)',
      }}
    >
      <Dropdown
        menu={{
          items,
        }}
        trigger={['click']}
        placement="bottomRight"
        rootClassName="hdr-profile-menu"
      >
        {/* <Badge dot> */}
        <Avatar
          className="last header-avatar-trigger"
          src={currentAdmin?.photo ? FILE_BASE_URL + currentAdmin?.photo : undefined}
          style={{
            color: '#f56a00',
            backgroundColor: currentAdmin?.photo ? 'none' : '#fde3cf',
            boxShadow: 'rgba(150, 190, 238, 0.35) 0px 0px 10px 2px',
            float: 'right',
            cursor: 'pointer',
          }}
          size="large"
        >
          {currentAdmin?.name?.charAt(0)?.toUpperCase()}
        </Avatar>
        {/* </Badge> */}
      </Dropdown>

      {/* no profile photo yet → a small "add your photo" card (2026-12-06) */}
      <PhotoReminder />

      <NotificationBell />

      {/* Messenger / WhatsApp / Instagram chats — owner + Super Admin only */}
      <ChatChannels />

      {/* own WhatsApp (QR to link, then chats) — users allowed in Messenger › WhatsApp */}
      <WhatsAppButton />

      <button
        type="button"
        className={`theme-toggle ${isDark ? 'is-dark' : ''}`}
        onClick={toggleTheme}
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Light mode' : 'Dark mode'}
      >
        <span className="theme-toggle-track">
          <SunOutlined className="tt-icon tt-sun" />
          <MoonOutlined className="tt-icon tt-moon" />
          <span className="theme-toggle-knob" />
        </span>
      </button>

      <select
        className="theme-picker"
        value={palette}
        onChange={(e) => setPalette(e.target.value)}
        aria-label="Colour theme"
        title="Colour theme"
      >
        {(palettes || []).map((p) => (
          <option key={p.key} value={p.key}>
            {p.emoji} {p.label}
          </option>
        ))}
      </select>

      {/* Sales targets set on tasks (2026-12-14) — shows only when the user has one */}
      <TargetsButton />
      {/* today's customer calls vs the daily target (min 1000) — managers / TLs (2026-12-28) */}
      {/* one Targets dropdown (2026-12-29): every Sales person 100 connected a day + min 1000 calls a day */}
      <TargetsMenu />
      {/* enquiry-form leads — Sales Team Leaders call first (2026-12-18) */}
      <EnquiryQueueButton />
      {/* tickets Support gave this person — any department (2026-12-15) */}
      <AssignedTickets />
      {/* the Tasks window stays here; its button is the sidebar "Tasks" tab now (2026-12-31) */}
      <TeamTasksButton headless />
      <RaiseTicketButton />

      {/* Leftmost (the header is row-reverse): Login / breaks / leave. */}
      <WorkdayWidget />

      {/* <AppsButton /> */}
    </Header>
  );
}

//  console.log(
//    '🚀 Welcome to IDURAR ERP CRM! Did you know that we also offer commercial customization services? Contact us at hello@idurarapp.com for more information.'
//  );