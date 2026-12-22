import React from 'react';
import { Link } from 'react-router-dom';
import { QrCode, ArrowRight } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { CEODashboard } from './dashboards/CeoDashboard';
import { ManagerDashboard } from './dashboards/ManagerDashboard';
import { EmployeeDashboard } from './dashboards/EmployeeDashboard';
import { FinanceDashboard } from './dashboards/FinanceDashboard';
import { BDOfficerDashboard } from './dashboards/BDOfficerDashboard';
import { DigitalDashboard } from './dashboards/DigitalDashboard';
import { AdminDashboard } from './dashboards/AdminDashboard';
import { SupportDashboard } from './dashboards/SupportDashboard';
import { HeadDashboard } from './dashboards/HeadDashboard';
import { EngineeringDashboard } from './dashboards/EngineeringDashboard';
import OutreachOverview from './dashboards/outreach/OutreachOverview';
import { MarketerWorkspace } from './marketer/FieldMarketerPages';
import { isAccountantWorkspace } from '../lib/workspace-access';

export default function Dashboard() {
  const { user } = useAuth();
  const role = user?.role?.toLowerCase() ?? 'employee';
  const dept = (user?.department || user?.department || '').toString().toLowerCase();
  const title = (user?.title || '').toLowerCase();
  const isHead = (user?.ledDepartments?.length ?? 0) > 0;

  const isMarketer =
    title.includes('field marketer') ||
    title.includes('field marketing') ||
    /field marketer|field marketing/i.test((user as any)?.responsibilities || '');

  const activeDepartment = () => {
    if (role === 'ceo') return 'ceo';
    if (role === 'cto') return 'engineering';
    if (isMarketer) return 'marketer';
    if (role === 'manager' || dept.includes('management') || dept.includes('executive') || dept.includes('strategy') || dept.includes('director')) return 'manager';
    if (role === 'outreach_manager') return 'outreach';

    if (role === 'engineering' || dept.includes('engineering') || dept.includes('software') || dept.includes('tech') || dept.includes('developer') || dept.includes('dev')) return 'engineering';
    if (isAccountantWorkspace(user) || role === 'finance' || dept.includes('finance') || dept.includes('account')) return 'finance';
    if (role === 'digital' || dept.includes('digital') || dept.includes('marketing') || dept.includes('media') || dept.includes('communication')) return 'digital';
    if (role === 'bd' || dept.includes('business') || dept.includes('sales') || dept.includes('bd')) return 'bd';
    if (role === 'support' || dept.includes('support') || dept.includes('customer') || dept.includes('help')) return 'support';
    if (role === 'admin' || dept.includes('admin') || dept.includes('hr') || dept.includes('human')) return 'admin';
    if (dept.includes('outreach') || dept.includes('community')) return 'outreach';

    return 'employee';
  };

  const currentDept = activeDepartment();

  return (
    <div className="space-y-6">
      {['cto', 'ceo'].includes(role) && (
        <Link to="/app/devices" className="flex items-center gap-4 rounded-2xl bg-slate-900 px-5 py-4 text-white hover:bg-slate-800">
          <QrCode size={28} />
          <div className="flex-1"><strong>Company Devices</strong>
            <p className="text-sm text-slate-300">{role === 'cto' ? 'Register equipment, manage custody and print QR labels' : 'View equipment, custody history and QR labels'}</p>
          </div>
          <ArrowRight size={20} />
        </Link>
      )}
      {currentDept === 'ceo' && <CEODashboard />}
      {currentDept === 'manager' && <ManagerDashboard />}
      {currentDept === 'engineering' && <EngineeringDashboard />}
      {currentDept === 'finance' && <FinanceDashboard />}
      {currentDept === 'bd' && <BDOfficerDashboard />}
      {currentDept === 'digital' && <DigitalDashboard />}
      {currentDept === 'admin' && <AdminDashboard />}
      {currentDept === 'support' && <SupportDashboard />}
      {currentDept === 'outreach' && <OutreachOverview />}
      {currentDept === 'marketer' && <MarketerWorkspace />}
      {currentDept === 'employee' && isHead && <HeadDashboard />}
      {currentDept === 'employee' && !isHead && <EmployeeDashboard />}
    </div>
  );
}
