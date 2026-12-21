import { useEffect } from 'react';
import { ConfigProvider } from 'antd';
import { useTheme } from '@/context/themeContext';
import './hrmsTheme.css';

// HRMS design layer — look only. Every HRMS tab (Overview → Exit & Offboarding)
// renders exactly the same data, fields, buttons and handlers as before; this
// wrapper gives the module one cohesive "liquid glass" look: frosted panes,
// specular edges and aurora light, matching the redesigned Work & Leave Tracker
// and Assessment admin.
function useTokens() {
  let isDark = false;
  let palette = 'blueLight';
  try {
    const t = useTheme();
    isDark = !!t?.isDark;
    palette = t?.palette || 'blueLight';
  } catch (e) {
    isDark = false;
    palette = 'blueLight';
  }
  if (isDark) {
    return {
      token: {
        colorPrimary: '#818cf8',
        colorInfo: '#818cf8',
        colorLink: '#c7d2fe',
        colorBgElevated: '#1a1d33',
        borderRadius: 12,
        borderRadiusLG: 16,
        controlHeight: 40,
        fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
      },
      components: {
        Button: { fontWeight: 600, primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', borderRadius: 12, controlHeight: 40 },
        Modal: { borderRadiusLG: 24, titleFontSize: 17 },
        Select: { borderRadiusLG: 14, optionPadding: '8px 12px' },
        Input: { borderRadius: 12, paddingInline: 12 },
        InputNumber: { borderRadius: 12 },
        DatePicker: { borderRadius: 12 },
        Popconfirm: { borderRadiusLG: 16 },
        Message: { borderRadiusLG: 16 },
      },
    };
  }
  if (palette === 'purpleGradient') {
    return {
      token: {
        colorPrimary: '#7c3aed',
        colorInfo: '#7c3aed',
        colorLink: '#7c3aed',
        colorText: '#21143f',
        colorTextSecondary: '#625774',
        colorBorder: '#d8c8f8',
        colorBorderSecondary: '#ebe3fc',
        colorBgContainer: '#faf7ff',
        colorBgElevated: '#ffffff',
        colorSuccess: '#15803d',
        colorError: '#be123c',
        colorWarning: '#b45309',
        borderRadius: 12,
        borderRadiusLG: 16,
        controlHeight: 40,
        fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
      },
      components: {
        Button: {
          fontWeight: 600,
          primaryShadow: '0 10px 22px -10px rgba(124, 58, 237, 0.65)',
          defaultShadow: 'none',
          dangerShadow: 'none',
          borderRadius: 12,
          controlHeight: 40,
        },
        Modal: { borderRadiusLG: 24, titleFontSize: 17 },
        Select: { borderRadiusLG: 14, optionPadding: '8px 12px' },
        Table: { headerBg: 'rgba(245, 240, 255, 0.72)', headerColor: '#625774', rowHoverBg: 'rgba(124, 58, 237, 0.08)', borderColor: 'rgba(167, 139, 250, 0.32)' },
        Input: { borderRadius: 12, paddingInline: 12 },
        InputNumber: { borderRadius: 12 },
        DatePicker: { borderRadius: 12 },
        Popconfirm: { borderRadiusLG: 16 },
        Message: { borderRadiusLG: 16 },
      },
    };
  }
  return {
    token: {
      colorPrimary: '#4f46e5',
      colorInfo: '#4f46e5',
      colorLink: '#4f46e5',
      colorText: '#171a3a',
      colorTextSecondary: '#5f6b85',
      colorBorder: '#d7ddef',
      colorBorderSecondary: '#e8edf5',
      colorSuccess: '#15803d',
      colorError: '#be123c',
      colorWarning: '#b45309',
      borderRadius: 12,
      borderRadiusLG: 16,
      controlHeight: 40,
      fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    },
    components: {
      Button: {
        fontWeight: 600,
        primaryShadow: '0 10px 22px -10px rgba(79, 70, 229, 0.72)',
        defaultShadow: 'none',
        dangerShadow: 'none',
        borderRadius: 12,
        controlHeight: 40,
      },
      Modal: { borderRadiusLG: 24, titleFontSize: 17 },
      Select: { borderRadiusLG: 14, optionPadding: '8px 12px' },
      Table: { headerBg: 'rgba(255,255,255,0.46)', headerColor: '#5f6b85', rowHoverBg: 'rgba(99,102,241,0.08)', borderColor: 'rgba(148,163,184,0.28)' },
      Input: { borderRadius: 12, paddingInline: 12 },
      InputNumber: { borderRadius: 12 },
      DatePicker: { borderRadius: 12 },
      Popconfirm: { borderRadiusLG: 16 },
      Message: { borderRadiusLG: 16 },
    },
  };
}

export default function HrmsTheme({ children }) {
  const tokens = useTokens();
  useEffect(() => {
    const b = document.body;
    b.dataset.hrmsUi = String(Number(b.dataset.hrmsUi || 0) + 1);
    b.classList.add('hrms-ui-on');
    return () => {
      const n = Number(b.dataset.hrmsUi || 1) - 1;
      b.dataset.hrmsUi = String(n);
      if (n <= 0) b.classList.remove('hrms-ui-on');
    };
  }, []);
  return (
    <ConfigProvider theme={tokens}>
      <div className="hrms-ui">{children}</div>
    </ConfigProvider>
  );
}
