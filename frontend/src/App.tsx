import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Building2, LogOut, Pencil, Search, Trash2, UserPlus, Wrench } from "lucide-react";

const API_BASE_URL = "http://localhost:3355/api";

async function apiRequest(path: string, options: any = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    method: options.method || "GET",
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Erro na requisição.");
  return data;
}

type User = {
  id: number;
  name: string;
  email: string;
};

type Client = {
  id: number;
  name: string;
  email: string;
  phone: string;
  company: string;
};

type Order = {
  id: number;
  client_id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  amount: number;
  due_date: string;
  client_name: string;
  client_company: string;
};

type AuthContextType = {
  token: string;
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState(() => localStorage.getItem("servicedesk_token") || "");
  const [user, setUser] = useState<User | null>(() => {
    const stored = localStorage.getItem("servicedesk_user");
    return stored ? JSON.parse(stored) : null;
  });
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    apiRequest("/auth/me", { token })
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        localStorage.setItem("servicedesk_user", JSON.stringify(data.user));
      })
      .catch(() => {
        if (cancelled) return;
        setToken("");
        setUser(null);
        localStorage.removeItem("servicedesk_token");
        localStorage.removeItem("servicedesk_user");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const login = async (email: string, password: string) => {
    const data = await apiRequest("/auth/login", { method: "POST", body: { email, password } });
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem("servicedesk_token", data.token);
    localStorage.setItem("servicedesk_user", JSON.stringify(data.user));
  };

  const register = async (name: string, email: string, password: string) => {
    const data = await apiRequest("/auth/register", { method: "POST", body: { name, email, password } });
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem("servicedesk_token", data.token);
    localStorage.setItem("servicedesk_user", JSON.stringify(data.user));
  };

  const logout = () => {
    setToken("");
    setUser(null);
    localStorage.removeItem("servicedesk_token");
    localStorage.removeItem("servicedesk_user");
  };

  const value = useMemo(
    () => ({ token, user, loading, login, register, logout, isAuthenticated: Boolean(token && user) }),
    [token, user, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return context;
}

function Pill({ children }: { children: React.ReactNode }) {
  return <span className="pill">{children}</span>;
}

function AuthScreen() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(name, email, password);
    } catch (err: any) {
      setError(err.message || "Erro ao autenticar.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page">
      <div className="auth-layout">
        <div>
          <p className="badge-main green">ServiceDesk Pro • Projeto comercial</p>
          <h1>Sistema comercial com clientes e ordens de serviço</h1>
          <p className="subtitle">
            Projeto focado em operação real, com clientes, ordens, status, resumo e rotina de software comercial.
          </p>
        </div>

        <form className="card form-card" onSubmit={handleSubmit}>
          <div className="row-between">
            <h2>{mode === "login" ? "Entrar" : "Criar conta"}</h2>
            <button type="button" className="secondary-btn" onClick={() => setMode((p) => (p === "login" ? "register" : "login"))}>
              {mode === "login" ? "Criar conta" : "Entrar"}
            </button>
          </div>

          {mode === "register" && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" />}
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Seu email" type="email" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Sua senha" type="password" />

          {error && <p className="error-text">{error}</p>}

          <button type="submit" className="primary-btn green-btn" disabled={submitting}>
            {submitting ? "Enviando..." : mode === "login" ? "Entrar no sistema" : "Criar conta"}
          </button>
        </form>
      </div>
    </div>
  );
}

function ClientEditor({
  initialData,
  onSubmit,
  submitting,
  onCancel,
}: {
  initialData?: Client | null;
  onSubmit: (payload: any) => Promise<void>;
  submitting: boolean;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initialData?.name || "");
  const [email, setEmail] = useState(initialData?.email || "");
  const [phone, setPhone] = useState(initialData?.phone || "");
  const [company, setCompany] = useState(initialData?.company || "");

  useEffect(() => {
    setName(initialData?.name || "");
    setEmail(initialData?.email || "");
    setPhone(initialData?.phone || "");
    setCompany(initialData?.company || "");
  }, [initialData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({ name, email, phone, company });
  };

  return (
    <form onSubmit={handleSubmit} className="stack">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do cliente" />
      <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Empresa" />
      <div className="grid-2">
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefone" />
      </div>
      <div className="actions">
        <button type="submit" className="primary-btn green-btn" disabled={submitting}>
          {submitting ? "Salvando..." : initialData ? "Atualizar cliente" : "Criar cliente"}
        </button>
        {initialData && (
          <button type="button" className="secondary-btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

function OrderEditor({
  clients,
  initialData,
  onSubmit,
  submitting,
  onCancel,
}: {
  clients: Client[];
  initialData?: Order | null;
  onSubmit: (payload: any) => Promise<void>;
  submitting: boolean;
  onCancel?: () => void;
}) {
  const [clientId, setClientId] = useState<number | string>(initialData?.client_id || clients[0]?.id || "");
  const [title, setTitle] = useState(initialData?.title || "");
  const [description, setDescription] = useState(initialData?.description || "");
  const [status, setStatus] = useState(initialData?.status || "Aberta");
  const [priority, setPriority] = useState(initialData?.priority || "Média");
  const [amount, setAmount] = useState<number | string>(initialData?.amount || 0);
  const [dueDate, setDueDate] = useState(initialData?.due_date?.slice(0, 10) || "");

  useEffect(() => {
    setClientId(initialData?.client_id || clients[0]?.id || "");
    setTitle(initialData?.title || "");
    setDescription(initialData?.description || "");
    setStatus(initialData?.status || "Aberta");
    setPriority(initialData?.priority || "Média");
    setAmount(initialData?.amount || 0);
    setDueDate(initialData?.due_date?.slice(0, 10) || "");
  }, [initialData, clients]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      clientId: Number(clientId),
      title,
      description,
      status,
      priority,
      amount: Number(amount),
      dueDate: dueDate || null,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="stack">
      <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
        {clients.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título da ordem" />
      <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descrição" />
      <div className="grid-2">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option>Aberta</option>
          <option>Em andamento</option>
          <option>Concluída</option>
          <option>Cancelada</option>
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option>Alta</option>
          <option>Média</option>
          <option>Baixa</option>
        </select>
      </div>
      <div className="grid-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" placeholder="Valor" />
        <input value={dueDate} onChange={(e) => setDueDate(e.target.value)} type="date" />
      </div>
      <div className="actions">
        <button type="submit" className="primary-btn green-btn" disabled={submitting}>
          {submitting ? "Salvando..." : initialData ? "Atualizar ordem" : "Criar ordem"}
        </button>
        {initialData && (
          <button type="button" className="secondary-btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

function Dashboard() {
  const { token, user, logout } = useAuth();
  const [summary, setSummary] = useState<any>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [clientSearch, setClientSearch] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [priorityFilter, setPriorityFilter] = useState("Todos");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 5, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const loadSummary = async () => {
    const data = await apiRequest("/orders/summary", { token });
    setSummary(data.summary);
  };

  const loadClients = async () => {
    const query = clientSearch.trim() ? `?search=${encodeURIComponent(clientSearch.trim())}` : "";
    const data = await apiRequest(`/clients${query}`, { token });
    setClients(data.clients || []);
  };

  const loadOrders = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "5");
      if (statusFilter !== "Todos") params.set("status", statusFilter);
      if (priorityFilter !== "Todos") params.set("priority", priorityFilter);
      if (orderSearch.trim()) params.set("search", orderSearch.trim());

      const data = await apiRequest(`/orders?${params.toString()}`, { token });
      setOrders(data.orders || []);
      setPagination(data.pagination);
    } catch (err: any) {
      setError(err.message || "Erro ao carregar ordens.");
    } finally {
      setLoading(false);
    }
  };

  const refreshAll = async () => {
    await Promise.all([loadSummary(), loadClients(), loadOrders()]);
  };

  useEffect(() => {
    refreshAll();
  }, [page, statusFilter, priorityFilter, clientSearch, orderSearch]);

  const createClient = async (payload: any) => {
    setSubmitting(true);
    try {
      await apiRequest("/clients", { method: "POST", body: payload, token });
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao criar cliente.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateClient = async (payload: any) => {
    if (!editingClient) return;
    setSubmitting(true);
    try {
      await apiRequest(`/clients/${editingClient.id}`, { method: "PUT", body: payload, token });
      setEditingClient(null);
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao atualizar cliente.");
    } finally {
      setSubmitting(false);
    }
  };

  const deleteClient = async (id: number) => {
    try {
      await apiRequest(`/clients/${id}`, { method: "DELETE", token });
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao excluir cliente.");
    }
  };

  const createOrder = async (payload: any) => {
    setSubmitting(true);
    try {
      await apiRequest("/orders", { method: "POST", body: payload, token });
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao criar ordem.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateOrder = async (payload: any) => {
    if (!editingOrder) return;
    setSubmitting(true);
    try {
      await apiRequest(`/orders/${editingOrder.id}`, { method: "PUT", body: payload, token });
      setEditingOrder(null);
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao atualizar ordem.");
    } finally {
      setSubmitting(false);
    }
  };

  const deleteOrder = async (id: number) => {
    try {
      await apiRequest(`/orders/${id}`, { method: "DELETE", token });
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao excluir ordem.");
    }
  };

  const advanceOrderStatus = async (order: Order) => {
    const nextStatus =
      order.status === "Aberta"
        ? "Em andamento"
        : order.status === "Em andamento"
        ? "Concluída"
        : order.status === "Concluída"
        ? "Cancelada"
        : "Aberta";

    try {
      await apiRequest(`/orders/${order.id}/status`, { method: "PATCH", body: { status: nextStatus }, token });
      await refreshAll();
    } catch (err: any) {
      setError(err.message || "Erro ao atualizar status.");
    }
  };

  return (
    <div className="page">
      <div className="dashboard">
        <div className="row-between wrap">
          <div>
            <h1>ServiceDesk Pro</h1>
            <p className="subtitle">Bem-vindo, {user?.name}. Seu sistema comercial está conectado ao backend real.</p>
          </div>

          <div className="actions">
            <button className="secondary-btn" onClick={refreshAll}>Atualizar</button>
            <button className="secondary-btn" onClick={logout}>
              <LogOut size={16} />
              Sair
            </button>
          </div>
        </div>

        <div className="stats-grid five">
          <div className="card stat-card"><p>Ordens totais</p><strong>{summary?.total_orders || 0}</strong></div>
          <div className="card stat-card"><p>Abertas</p><strong>{summary?.open_orders || 0}</strong></div>
          <div className="card stat-card"><p>Em andamento</p><strong>{summary?.in_progress_orders || 0}</strong></div>
          <div className="card stat-card"><p>Concluídas</p><strong>{summary?.completed_orders || 0}</strong></div>
          <div className="card stat-card"><p>Valor total</p><strong>R$ {Number(summary?.total_amount || 0).toLocaleString("pt-BR")}</strong></div>
        </div>

        <div className="main-grid">
          <div className="card">
            <div className="row-between">
              <h2><UserPlus size={18} /> {editingClient ? "Editar cliente" : "Novo cliente"}</h2>
            </div>

            <ClientEditor
              initialData={editingClient}
              onSubmit={editingClient ? updateClient : createClient}
              onCancel={() => setEditingClient(null)}
              submitting={submitting}
            />
          </div>

          <div className="card">
            <div className="row-between">
              <h2><Wrench size={18} /> {editingOrder ? "Editar ordem" : "Nova ordem"}</h2>
            </div>

            <OrderEditor
              clients={clients}
              initialData={editingOrder}
              onSubmit={editingOrder ? updateOrder : createOrder}
              onCancel={() => setEditingOrder(null)}
              submitting={submitting}
            />

            {error && <p className="error-text">{error}</p>}
          </div>
        </div>

        <div className="main-grid service-layout">
          <div className="card">
            <div className="row-between">
              <h2><Building2 size={18} /> Clientes</h2>
            </div>

            <div className="search-wrap service-search">
              <Search className="search-icon" size={16} />
              <input value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder="Buscar cliente" className="search-input" />
            </div>

            <div className="list-box">
              {clients.length === 0 ? (
                <p className="muted">Nenhum cliente encontrado.</p>
              ) : (
                clients.map((client) => (
                  <div key={client.id} className="client-item">
                    <div>
                      <p className="task-title">{client.name}</p>
                      <p className="task-desc">{client.company || "Sem empresa"}</p>
                      <p className="muted small">{client.email || "Sem email"} • {client.phone || "Sem telefone"}</p>
                    </div>
                    <div className="actions">
                      <button className="icon-btn" onClick={() => setEditingClient(client)}>
                        <Pencil size={16} />
                      </button>
                      <button className="icon-btn danger-icon" onClick={() => deleteClient(client.id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <div className="row-between wrap">
              <h2>Ordens de serviço</h2>
              <Pill>{loading ? "Carregando" : `${pagination.total} registros`}</Pill>
            </div>

            <div className="filters-grid">
              <div className="search-wrap">
                <Search className="search-icon" size={16} />
                <input
                  value={orderSearch}
                  onChange={(e) => {
                    setOrderSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar ordem ou cliente"
                  className="search-input"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option>Todos</option>
                <option>Aberta</option>
                <option>Em andamento</option>
                <option>Concluída</option>
                <option>Cancelada</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option>Todos</option>
                <option>Alta</option>
                <option>Média</option>
                <option>Baixa</option>
              </select>
            </div>

            <div className="list-box">
              {loading ? (
                <p className="muted">Carregando ordens...</p>
              ) : orders.length === 0 ? (
                <p className="muted">Nenhuma ordem encontrada.</p>
              ) : (
                orders.map((order) => (
                  <div key={order.id} className="task-item">
                    <div>
                      <p className="task-title">{order.title}</p>
                      <p className="task-desc">{order.client_name} • {order.client_company || "Sem empresa"}</p>
                      <p className="muted small">{order.description || "Sem descrição"}</p>
                      <div className="task-badges">
                        <Pill>{order.status}</Pill>
                        <Pill>{order.priority}</Pill>
                        <Pill>R$ {Number(order.amount).toLocaleString("pt-BR")}</Pill>
                      </div>
                    </div>

                    <div className="actions wrap">
                      <button className="secondary-btn" onClick={() => advanceOrderStatus(order)}>Avançar status</button>
                      <button className="secondary-btn" onClick={() => setEditingOrder(order)}>Editar</button>
                      <button className="icon-btn danger-icon" onClick={() => deleteOrder(order.id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="row-between">
              <span className="muted">Página {pagination.page} de {pagination.totalPages}</span>
              <div className="actions">
                <button className="secondary-btn" onClick={() => setPage((prev) => Math.max(1, prev - 1))}>Anterior</button>
                <button className="secondary-btn" onClick={() => setPage((prev) => Math.min(pagination.totalPages, prev + 1))}>Próxima</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AppShell() {
  const { loading, isAuthenticated } = useAuth();

  if (loading) {
    return (
      <div className="page center">
        <div className="card">Carregando ServiceDesk Pro...</div>
      </div>
    );
  }

  return isAuthenticated ? <Dashboard /> : <AuthScreen />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}