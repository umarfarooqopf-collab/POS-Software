import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession, homeFor, isManager, canPay, canManageStaff, canManageUsers } from './lib/session';
import { startSync, syncNow } from './lib/sync';
import type { Role } from './lib/db';
import { Layout } from './components/Layout';
import { Toasts } from './components/ui';
import { LoginPage } from './pages/Login';
import { ChangeCredentialsPage } from './pages/ChangeCredentials';
import { PosPage } from './pages/Pos';
import { KitchenPage } from './pages/Kitchen';
import { OrdersPage } from './pages/Orders';
import { ShiftPage } from './pages/Shift';
import { DebugPage } from './pages/Debug';
import { SyncPage } from './pages/Sync';
import { MenuAdmin } from './pages/admin/Menu';
import { TablesAdmin } from './pages/admin/Tables';
import { StockAdmin } from './pages/admin/Stock';
import { ReportsPage } from './pages/admin/Reports';
import { UsersAdmin } from './pages/admin/Users';
import { SettingsAdmin } from './pages/admin/Settings';
import { AuditPage } from './pages/admin/Audit';
import { DevicesAdmin } from './pages/admin/Devices';
import { OwnerApp } from './pages/owner/OwnerApp';

function Guard({ allow, children }: { allow: (r: Role) => boolean; children: ReactNode }) {
  const user = useSession();
  if (!user) return <Navigate to="/login" replace />;
  if (!allow(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

const any = () => true;
const notKitchen = (r: Role) => r !== 'kitchen';

export function App() {
  const user = useSession();
  const isOwner = user?.role === 'owner';
  useEffect(() => {
    // The owner's phone is read-only and online-only: no local copy of the shop's data.
    // On every login the local copy (menu, tables, staff, settings, recent orders) is refreshed from the server at once.
    if (user && !isOwner && !user.must_change) { startSync(); syncNow(); }
  }, [user?.id, isOwner, user?.must_change]);

  // A temporary PIN/password must be replaced before anything else.
  if (user?.must_change) return <><ChangeCredentialsPage /><Toasts /></>;

  if (isOwner) {
    return (
      <>
        <Routes>
          <Route path="/owner/*" element={<OwnerApp />} />
          <Route path="/debug" element={<DebugPage />} />
          <Route path="*" element={<Navigate to="/owner" replace />} />
        </Routes>
        <Toasts />
      </>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/login" element={user ? <Navigate to={homeFor(user.role)} replace /> : <LoginPage />} />
        <Route path="/debug" element={<DebugPage />} />
        <Route element={<Guard allow={any}><Layout /></Guard>}>
          <Route path="/pos" element={<Guard allow={notKitchen}><PosPage /></Guard>} />
          <Route path="/orders" element={<Guard allow={notKitchen}><OrdersPage /></Guard>} />
          <Route path="/kitchen" element={<KitchenPage />} />
          <Route path="/sync" element={<SyncPage />} />
          <Route path="/shift" element={<Guard allow={canPay}><ShiftPage /></Guard>} />
          <Route path="/admin/menu" element={<Guard allow={isManager}><MenuAdmin /></Guard>} />
          <Route path="/admin/tables" element={<Guard allow={isManager}><TablesAdmin /></Guard>} />
          <Route path="/admin/stock" element={<Guard allow={isManager}><StockAdmin /></Guard>} />
          <Route path="/admin/reports" element={<Guard allow={isManager}><ReportsPage /></Guard>} />
          <Route path="/admin/devices" element={<Guard allow={isManager}><DevicesAdmin /></Guard>} />
          <Route path="/admin/users" element={<Guard allow={canManageUsers}><UsersAdmin /></Guard>} />
          <Route path="/admin/settings" element={<Guard allow={canManageStaff}><SettingsAdmin /></Guard>} />
          <Route path="/admin/audit" element={<Guard allow={canManageStaff}><AuditPage /></Guard>} />
        </Route>
        <Route path="*" element={<Navigate to={user ? homeFor(user.role) : '/login'} replace />} />
      </Routes>
      <Toasts />
    </>
  );
}
