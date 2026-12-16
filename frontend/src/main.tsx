import { StrictMode, createContext, useContext, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { api, session, type User } from "./api";
import AdminPage from "./pages/AdminPage";
import DashboardPage from "./pages/DashboardPage";
import LoginPage from "./pages/LoginPage";
import VerifyPage from "./pages/VerifyPage";
import "./styles.css";

interface AuthCtx {
  user: User | null;
  setUser: (u: User | null) => void;
}
const AuthContext = createContext<AuthCtx>({ user: null, setUser: () => {} });
export const useAuth = () => useContext(AuthContext);

function Protected({ children, admin }: { children: React.ReactNode; admin?: boolean }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== "admin") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function Shell() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const logout = () => {
    session.clear();
    setUser(null);
    navigate("/");
  };
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Vault Ijazah
        </Link>
        <nav>
          <NavLink to="/" end>
            Verifikasi
          </NavLink>
          {user && <NavLink to="/dashboard">Penerbitan</NavLink>}
          {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          {user ? (
            <button className="link" onClick={logout}>
              Keluar ({user.username})
            </button>
          ) : (
            <NavLink to="/login">Masuk petugas</NavLink>
          )}
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<VerifyPage />} />
          <Route path="/verify/:hash" element={<VerifyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/dashboard"
            element={
              <Protected>
                <DashboardPage />
              </Protected>
            }
          />
          <Route
            path="/admin"
            element={
              <Protected admin>
                <AdminPage />
              </Protected>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!session.token) return setReady(true);
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => session.clear())
      .finally(() => setReady(true));
  }, []);
  if (!ready) return null;
  return (
    <AuthContext.Provider value={{ user, setUser }}>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </AuthContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
