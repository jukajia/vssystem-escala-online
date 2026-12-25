import {
  BarChart3,
  CreditCard,
  CalendarDays,
  CalendarOff,
  Clock3,
  Home,
  LogOut,
  Settings,
  ShieldCheck,
  UsersRound,
  UserCog,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { api } from '../lib/api';
import type { User } from '../types';

export type PageKey =
  | 'dashboard'
  | 'schedule'
  | 'employees'
  | 'absences'
  | 'hours'
  | 'cashier'
  | 'users'
  | 'settings'
  | 'profile'
  | 'billing';

export default function Sidebar({
  user,
  page,
  setPage,
  onLogout,
}: {
  user: User;
  page: PageKey;
  setPage: (p: PageKey) => void;
  onLogout: () => void;
}) {
  const training = api.mode.includes('Treino');
  const canUsers = user.role === 'admin' || user.role === 'rh';
  const canCashier =
    canUsers ||
    user.role === 'gerente' ||
    (user.role === 'encarregado' && (user.department_name ?? '').toLowerCase().includes('frente de caixa'));
  const items: { key: PageKey; label: string; icon: LucideIcon; show?: boolean }[] = [
    { key: 'dashboard', label: 'Início', icon: Home },
    { key: 'schedule', label: 'Escalas', icon: CalendarDays },
    { key: 'employees', label: 'Colaboradores', icon: UsersRound },
    { key: 'absences', label: 'Férias e ausências', icon: CalendarOff },
    {
      key: 'settings',
      label:
        user.role === 'admin'
          ? 'Configurações'
          : user.role === 'encarregado'
            ? 'Feriados e movimento'
            : 'Feriados',
      icon: Settings,
    },
    { key: 'hours', label: 'Simular jornada', icon: Clock3 },
    { key: 'cashier', label: 'Análise de caixas', icon: BarChart3, show: canCashier && !training },
    { key: 'users', label: 'Usuários', icon: UserCog, show: canUsers },
    { key: 'billing', label: 'Assinatura', icon: CreditCard, show: !!user.company_admin },
    { key: 'profile', label: 'Meu perfil', icon: UserRound },
  ];
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <img src={import.meta.env.BASE_URL+'vssystem.svg'} alt="VSSystem" />
        <span>
          Escala Automática <small>v0.3.1</small>
        </span>
      </div>
      <nav aria-label="Menu principal">
        {items
          .filter((i) => i.show !== false)
          .map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              aria-current={page === key ? 'page' : undefined}
              className={(page === key ? 'active ' : '') + (key === 'hours' ? 'secondary-start' : '')}
              onClick={() => setPage(key)}
            >
              <Icon size={19} />
              <span>{label}</span>
            </button>
          ))}
      </nav>
      <div className="sidebar-profile">
        <div className="role">
          <ShieldCheck size={16} />
          {user.company_admin ? 'ADMIN GERAL' : user.role==='admin' ? 'ADMIN DA LOJA' : user.role.toUpperCase()}
        </div>
        <strong>{user.responsible_name || user.username}</strong>
        {user.department_name && <small>{user.department_name}</small>}
        <button onClick={onLogout}>
          <LogOut size={17} />
          {training ? 'Recomeçar treino' : 'Sair'}
        </button>
      </div>
    </aside>
  );
}
