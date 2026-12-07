import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import { ConnectionError } from '../../lib/api/connection-error';
import { useAuth } from '../../lib/auth';

function fmt(val: string | number | null | undefined, currency = true) {
  const n = Number(val ?? 0);
  if (currency) return `${n.toLocaleString('en-US', { maximumFractionDigits: 0 })} FCFA`;
  return n.toLocaleString();
}

interface EmployeeDashboardProps {
  targetUser?: any;
  marketer?: boolean;
}

import { OrganizationHeaderCard } from '../../components/OrganizationHeaderCard';
import { WorkplaceStatCards } from '../../components/WorkplaceStatCards';

export function EmployeeDashboard({ targetUser, marketer = false }: EmployeeDashboardProps) {
  const { user: authUser } = useAuth();
  const user = targetUser || authUser;

  const [tasks, setTasks] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [goals, setGoals] = useState<any[]>([]);
  const [meals, setMeals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setConnectionError(null);
    let active = true;
    const fallback = <T,>(value: T) => (error: unknown): T => {
      if (error instanceof ConnectionError) throw error;
      return value;
    };

    Promise.all([
      api.tasks().catch(fallback([])),
      api.expenses().catch(fallback({ items: [], totals: [] })),
      api.goals().catch(fallback([])),
      api.meals().catch(fallback({ items: [], totals: {} })),
    ])
      .then(([allTasks, allExpenses, allGoals, allMeals]) => {
        if (!active) return;
        // The API uses assignee/assigneeId and owner/ownerId. Keep the legacy
        // aliases too so historical cached responses remain readable.
        const myTasks = Array.isArray(allTasks)
          ? allTasks.filter((t: any) =>
              t.assigneeId === user.id || t.assignee?.id === user.id ||
              t.assignedToId === user.id || t.assignedTo?.id === user.id,
            )
          : [];
        const expItems = allExpenses?.items || (Array.isArray(allExpenses) ? allExpenses : []);
        const myExpenses = expItems.filter((e: any) => e.submittedById === user.id || e.submittedBy?.id === user.id);
        const myGoals = Array.isArray(allGoals)
          ? allGoals.filter((g: any) =>
              g.ownerId === user.id || g.owner?.id === user.id ||
              g.employeeId === user.id || g.employee?.id === user.id,
            )
          : [];
        const mealItems = allMeals?.items || (Array.isArray(allMeals) ? allMeals : []);
        const myMeals = mealItems.filter((m: any) => m.employeeId === user.id || m.employee?.id === user.id);

        setTasks(myTasks);
        setExpenses(myExpenses);
        setGoals(myGoals);
        setMeals(myMeals);
      })
      .catch(error => {
        if (!active) return;
        if (error instanceof ConnectionError) setConnectionError(error.message);
        else console.error(error);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user?.id, loadAttempt]);

  if (loading) return <div className="text-slate-500 text-xs font-bold uppercase tracking-wider py-8">Loading Operative Workspace...</div>;
  if (connectionError) return (
    <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <p>{connectionError}</p>
      <button type="button" className="mt-2 font-semibold underline" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Try again</button>
    </div>
  );

  const completedTasks = tasks.filter(t => t.status === 'DONE' || t.status === 'COMPLETED').length;
  const pendingTasks = tasks.length - completedTasks;

  const approvedExpTotal = expenses.filter(e => e.status === 'APPROVED').reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const pendingExpTotal = expenses.filter(e => e.status === 'PENDING').reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const activeGoalsCount = goals.filter(g => g.status !== 'COMPLETED').length;
  const eatenMealsCount = meals.filter(m => m.status === 'ATE').length;
  const mealCostTotal = eatenMealsCount * 1500;
  const isMarketer = marketer || /field marketer|field marketing/i.test(`${user?.title || ''} ${(user as any)?.responsibilities || ''}`);
  const marketerWeights: Record<string, number> = {
    'prospecting': 10,
    'verified akawo account activations': 30,
    'landbanking accounts with first payment': 15,
    'customer follow-up within 48 hours': 10,
    'customer retention: second payment within 30 days': 15,
    'daily field reports and office check-ins': 10,
    'conduct and attendance': 10,
  };
  const monthlyScore = Math.round(goals.reduce((score, goal) => {
    const weight = marketerWeights[goal.title?.trim().toLowerCase()] || 0;
    const target = Number(goal.targetValue || 0);
    const progress = target > 0 ? Math.min(Number(goal.currentValue || 0) / target, 1) : 0;
    return score + (weight * progress);
  }, 0));
  const scoreRating = monthlyScore >= 80 ? 'Excellent' : monthlyScore >= 65 ? 'Good' : monthlyScore >= 50 ? 'Needs improvement' : 'Unsatisfactory';

  return (
    <div className="space-y-6 font-sans">
      {/* ── 1. ORGANIZATION SUMMARY CARD ── */}
      <OrganizationHeaderCard subtitle={`${user?.fullName || 'Staff Member'} • ${user?.department?.name || user?.department || 'Operations'}`} />

      {isMarketer && (
        <div className="bg-[#001f5b] text-white rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div>
            <p className="text-[10px] font-bold tracking-[0.18em] text-slate-300 uppercase">Field Marketer Monthly KPI Score</p>
            <h2 className="text-xl font-bold mt-1">{monthlyScore} / 100 <span className="text-sm font-medium text-slate-300">• {scoreRating}</span></h2>
            <p className="text-xs text-slate-300 mt-1">Verified activity and payments only. Retention is assessed after 30 days.</p>
          </div>
          <div className="text-xs text-slate-200 font-medium">{goals.length} of 7 monthly KPI measures assigned</div>
        </div>
      )}

      {/* ── 2. TOP METRIC CARDS WITH COLORED BOTTOM ACCENT ── */}
      <WorkplaceStatCards
        card1Label={isMarketer ? "FIELD ACTIVITIES" : "ASSIGNED TASKS"}
        domainsCount={tasks.length}
        card2Label={isMarketer ? "COMPLETED ACTIVITIES" : "COMPLETED TASKS"}
        usersCount={completedTasks}
        card3Label="PENDING CLAIMS"
        groupsCount={fmt(pendingExpTotal)}
        card4Label="STAFF MEALS"
        licensesCount={eatenMealsCount}
      />


      {/* Main Grid: Tasks & Expense Claims */}
      <div className="grid grid-cols-12 gap-6">

        {/* Assigned Tasks List */}
        <div className="col-span-12 lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="font-display text-base font-bold text-slate-900 uppercase tracking-wider">
              Assigned Tasks ({tasks.length})
            </h3>
            <span className="text-xs font-bold text-slate-500">{completedTasks} of {tasks.length} Completed</span>
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {tasks.length > 0 ? (
              tasks.map(t => (
                <div key={t.id} className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between gap-4 hover:bg-slate-100 transition-colors">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900">{t.title}</span>
                      <span className={cn(
                        'px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border',
                        t.priority === 'HIGH' || t.priority === 'URGENT' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-700 border-slate-200'
                      )}>
                        {t.priority || 'NORMAL'}
                      </span>
                    </div>
                    {t.description && <p className="text-xs text-slate-500 line-clamp-1">{t.description}</p>}
                    {t.dueDate && <p className="text-[10px] text-slate-400 font-mono">Due: {new Date(t.dueDate).toLocaleDateString()}</p>}
                  </div>

                  <span className={cn(
                    'px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border shrink-0',
                    t.status === 'DONE' || t.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                  )}>
                    {t.status || 'PENDING'}
                  </span>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">No tasks currently assigned to this operative.</div>
            )}
          </div>
        </div>

        {/* Expense Reimbursements List */}
        <div className="col-span-12 lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="font-display text-base font-bold text-slate-900 uppercase tracking-wider">
              Expense Claims ({expenses.length})
            </h3>
            <span className="text-xs font-mono font-bold text-slate-900">{fmt(approvedExpTotal + pendingExpTotal)}</span>
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {expenses.length > 0 ? (
              expenses.map(e => (
                <div key={e.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-xs text-slate-900">{e.description}</p>
                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">{e.category} &bull; {new Date(e.createdAt).toLocaleDateString()}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-bold text-xs text-slate-900">{fmt(e.amount)}</p>
                    <span className={cn(
                      'px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border inline-block mt-1',
                      e.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      e.status === 'REJECTED' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                      'bg-amber-50 text-amber-700 border-amber-200'
                    )}>
                      {e.status}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">No expense reimbursement claims recorded.</div>
            )}
          </div>
        </div>

      </div>

      {/* Secondary Grid: Staff Meals Log & Goals Tracking */}
      <div className="grid grid-cols-12 gap-6">

        {/* Goals & Performance Targets */}
        <div className="col-span-12 lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="font-display text-base font-bold text-slate-900 uppercase tracking-wider">
              {isMarketer ? 'Monthly Field Marketer KPIs' : 'Assigned Performance Goals'} ({goals.length})
            </h3>
          </div>

          <div className="space-y-3">
            {goals.length > 0 ? (
              goals.map(g => {
                const current = Number(g.currentValue || 0);
                const target = Number(g.targetValue || 100);
                const pct = Math.min(100, Math.round((current / target) * 100));

                return (
                  <div key={g.id} className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-bold text-xs text-slate-900">{g.title}</p>
                        {g.description && <p className="text-xs text-slate-500 mt-0.5">{g.description}</p>}
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-900">{current} / {g.targetLabel || `${target} ${g.unit || ''}`}</span>
                    </div>

                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                      <div className="bg-slate-900 h-full rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                    </div>

                    <div className="flex justify-between text-[10px] text-slate-500 font-medium">
                      <span>Progress: {pct}%</span>
                      {isMarketer && Number(g.kpiWeight ?? marketerWeights[g.title?.trim().toLowerCase()] ?? 0) > 0 && <span>Weight: {Number(g.kpiWeight ?? marketerWeights[g.title.trim().toLowerCase()] ?? 0)} points</span>}
                      {g.dueDate && <span>Target Date: {new Date(g.dueDate).toLocaleDateString()}</span>}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">No active performance goals assigned to this operative.</div>
            )}
          </div>
        </div>

        {/* Staff Meal Usage Log */}
        <div className="col-span-12 lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="font-display text-base font-bold text-slate-900 uppercase tracking-wider">
              Staff Meal Log
            </h3>
            <span className="text-xs font-bold text-slate-900">{eatenMealsCount} Meals Recorded</span>
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {meals.length > 0 ? (
              meals.map(m => (
                <div key={m.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{m.mealName || 'Standard Staff Meal'}</p>
                    <p className="text-[10px] text-slate-500">{new Date(m.date).toLocaleDateString()} &bull; {m.mealTime || 'Lunch'}</p>
                  </div>
                  <span className={cn(
                    'px-2 py-0.5 rounded text-[9px] font-bold uppercase border',
                    m.status === 'ATE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'
                  )}>
                    {m.status}
                  </span>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">No staff meal logs found.</div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}
