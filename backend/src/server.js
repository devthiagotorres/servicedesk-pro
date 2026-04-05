import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pkg from "pg";

const { Pool } = pkg;

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3355);
const JWT_SECRET = process.env.JWT_SECRET || "change_me_in_production";
const DATABASE_URL = process.env.DATABASE_URL;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5175";

if (!DATABASE_URL) {
  throw new Error("DATABASE_URL não definido no ambiente.");
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
});

app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(express.json());

function generateToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
}

function sanitizeUser(userRow) {
  return {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    createdAt: userRow.created_at,
  };
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateClientInput({ name, email, phone }) {
  if (!name || !name.trim()) return "Nome do cliente é obrigatório.";
  if (email && !validateEmail(email)) return "Email do cliente inválido.";
  if (phone && String(phone).trim().length < 8) return "Telefone do cliente inválido.";
  return null;
}

function validateOrderInput({ clientId, title, status, priority }) {
  const allowedStatus = ["Aberta", "Em andamento", "Concluída", "Cancelada"];
  const allowedPriority = ["Alta", "Média", "Baixa"];

  if (!Number.isInteger(Number(clientId))) return "Cliente inválido.";
  if (!title || !title.trim()) return "Título da ordem é obrigatório.";
  if (status && !allowedStatus.includes(status)) return "Status inválido.";
  if (priority && !allowedPriority.includes(priority)) return "Prioridade inválida.";
  return null;
}

async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(160) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(160),
      phone VARCHAR(40),
      company VARCHAR(120) DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS service_orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      title VARCHAR(180) NOT NULL,
      description TEXT DEFAULT '',
      status VARCHAR(30) NOT NULL DEFAULT 'Aberta',
      priority VARCHAR(20) NOT NULL DEFAULT 'Média',
      amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      due_date DATE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
}

async function seedDataForUser(userId) {
  const existingClient = await pool.query("SELECT id FROM clients WHERE user_id = $1 LIMIT 1", [userId]);
  if (existingClient.rowCount > 0) return;

  const clientRows = [
    [userId, "Mercado Central", "contato@mercadocentral.com", "81999990001", "Mercado Central Ltda"],
    [userId, "Auto Peças Lima", "suporte@aplimas.com", "81999990002", "Auto Peças Lima"],
    [userId, "Studio Prime", "admin@studioprime.com", "81999990003", "Studio Prime"],
  ];

  const clientIds = [];

  for (const row of clientRows) {
    const inserted = await pool.query(
      `INSERT INTO clients (user_id, name, email, phone, company)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id`,
      row
    );
    clientIds.push(inserted.rows[0].id);
  }

  const orderRows = [
    [userId, clientIds[0], "Instalação de terminal", "Configuração inicial do sistema de atendimento.", "Em andamento", "Alta", 1800, "2026-04-10"],
    [userId, clientIds[1], "Manutenção preventiva", "Verificação completa dos equipamentos.", "Aberta", "Média", 950, "2026-04-12"],
    [userId, clientIds[2], "Atualização de sistema", "Atualização da versão principal e testes.", "Concluída", "Alta", 2400, "2026-04-01"],
  ];

  for (const row of orderRows) {
    await pool.query(
      `INSERT INTO service_orders (user_id, client_id, title, description, status, priority, amount, due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      row
    );
  }
}

async function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Token não enviado." });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    const result = await pool.query("SELECT id, name, email, created_at FROM users WHERE id = $1", [decoded.id]);

    if (result.rowCount === 0) return res.status(401).json({ message: "Usuário não encontrado." });

    req.user = sanitizeUser(result.rows[0]);
    next();
  } catch (_error) {
    return res.status(401).json({ message: "Token inválido ou expirado." });
  }
}

app.get("/api/health", async (_req, res) => {
  const db = await pool.query("SELECT NOW() AS now");
  res.json({ status: "ok", service: "servicedesk-pro-backend", databaseTime: db.rows[0].now });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ message: "Nome é obrigatório." });
    if (!email || !validateEmail(email)) return res.status(400).json({ message: "Email inválido." });
    if (!password || password.length < 6) return res.status(400).json({ message: "A senha deve ter no mínimo 6 caracteres." });

    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email.toLowerCase()]);
    if (existing.rowCount > 0) return res.status(409).json({ message: "Este email já está em uso." });

    const passwordHash = await bcrypt.hash(password, 10);
    const inserted = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name.trim(), email.toLowerCase(), passwordHash]
    );

    const user = sanitizeUser(inserted.rows[0]);
    await seedDataForUser(user.id);
    const token = generateToken(user);
    return res.status(201).json({ user, token });
  } catch (error) {
    console.error("register error", error);
    return res.status(500).json({ message: "Erro interno ao criar usuário." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: "Email e senha são obrigatórios." });

    const result = await pool.query("SELECT * FROM users WHERE email = $1", [email.toLowerCase()]);
    if (result.rowCount === 0) return res.status(401).json({ message: "Credenciais inválidas." });

    const ok = await bcrypt.compare(password, result.rows[0].password_hash);
    if (!ok) return res.status(401).json({ message: "Credenciais inválidas." });

    await seedDataForUser(result.rows[0].id);
    const user = sanitizeUser(result.rows[0]);
    const token = generateToken(user);
    return res.json({ user, token });
  } catch (error) {
    console.error("login error", error);
    return res.status(500).json({ message: "Erro interno ao autenticar usuário." });
  }
});

app.get("/api/auth/me", authMiddleware, async (req, res) => {
  return res.json({ user: req.user });
});

app.get("/api/clients", authMiddleware, async (req, res) => {
  try {
    const { search } = req.query;
    const values = [req.user.id];
    const filters = ["user_id = $1"];

    if (search) {
      values.push(`%${String(search).trim()}%`);
      filters.push(`(name ILIKE $${values.length} OR company ILIKE $${values.length})`);
    }

    const result = await pool.query(
      `SELECT id, name, email, phone, company, created_at, updated_at
       FROM clients
       WHERE ${filters.join(" AND ")}
       ORDER BY created_at DESC`,
      values
    );

    return res.json({ clients: result.rows });
  } catch (error) {
    console.error("list clients error", error);
    return res.status(500).json({ message: "Erro interno ao listar clientes." });
  }
});

app.post("/api/clients", authMiddleware, async (req, res) => {
  try {
    const { name, email = "", phone = "", company = "" } = req.body;
    const validationError = validateClientInput({ name, email, phone });
    if (validationError) return res.status(400).json({ message: validationError });

    const inserted = await pool.query(
      `INSERT INTO clients (user_id, name, email, phone, company)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, email, phone, company, created_at, updated_at`,
      [req.user.id, name.trim(), email.trim(), phone.trim(), company.trim()]
    );

    return res.status(201).json({ client: inserted.rows[0] });
  } catch (error) {
    console.error("create client error", error);
    return res.status(500).json({ message: "Erro interno ao criar cliente." });
  }
});

app.put("/api/clients/:id", authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, email = "", phone = "", company = "" } = req.body;
    if (!Number.isInteger(id)) return res.status(400).json({ message: "ID inválido." });
    const validationError = validateClientInput({ name, email, phone });
    if (validationError) return res.status(400).json({ message: validationError });

    const result = await pool.query(
      `UPDATE clients
       SET name = $1, email = $2, phone = $3, company = $4, updated_at = NOW()
       WHERE id = $5 AND user_id = $6
       RETURNING id, name, email, phone, company, created_at, updated_at`,
      [name.trim(), email.trim(), phone.trim(), company.trim(), id, req.user.id]
    );

    if (result.rowCount === 0) return res.status(404).json({ message: "Cliente não encontrado." });
    return res.json({ client: result.rows[0] });
  } catch (error) {
    console.error("update client error", error);
    return res.status(500).json({ message: "Erro interno ao atualizar cliente." });
  }
});

app.delete("/api/clients/:id", authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "ID inválido." });

    const result = await pool.query("DELETE FROM clients WHERE id = $1 AND user_id = $2 RETURNING id", [id, req.user.id]);
    if (result.rowCount === 0) return res.status(404).json({ message: "Cliente não encontrado." });
    return res.status(204).send();
  } catch (error) {
    console.error("delete client error", error);
    return res.status(500).json({ message: "Erro interno ao excluir cliente." });
  }
});

app.get("/api/orders/summary", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        COUNT(*)::int AS total_orders,
        COUNT(*) FILTER (WHERE status = 'Aberta')::int AS open_orders,
        COUNT(*) FILTER (WHERE status = 'Em andamento')::int AS in_progress_orders,
        COUNT(*) FILTER (WHERE status = 'Concluída')::int AS completed_orders,
        COALESCE(SUM(amount), 0) AS total_amount
       FROM service_orders
       WHERE user_id = $1`,
      [req.user.id]
    );

    return res.json({ summary: result.rows[0] });
  } catch (error) {
    console.error("summary orders error", error);
    return res.status(500).json({ message: "Erro interno ao carregar resumo." });
  }
});

app.get("/api/orders", authMiddleware, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(20, Math.max(1, Number(req.query.limit || 5)));
    const offset = (page - 1) * limit;
    const { status, search, priority } = req.query;

    const values = [req.user.id];
    const filters = ["so.user_id = $1"];

    if (status) {
      values.push(String(status));
      filters.push(`so.status = $${values.length}`);
    }

    if (priority) {
      values.push(String(priority));
      filters.push(`so.priority = $${values.length}`);
    }

    if (search) {
      values.push(`%${String(search).trim()}%`);
      filters.push(`(so.title ILIKE $${values.length} OR c.name ILIKE $${values.length})`);
    }

    const whereClause = filters.join(" AND ");
    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM service_orders so
       JOIN clients c ON c.id = so.client_id
       WHERE ${whereClause}`,
      values
    );

    values.push(limit);
    values.push(offset);

    const result = await pool.query(
      `SELECT so.id, so.client_id, so.title, so.description, so.status, so.priority, so.amount, so.due_date, so.created_at, so.updated_at,
              c.name AS client_name, c.company AS client_company
       FROM service_orders so
       JOIN clients c ON c.id = so.client_id
       WHERE ${whereClause}
       ORDER BY so.created_at DESC, so.id DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    return res.json({
      orders: result.rows,
      pagination: {
        page,
        limit,
        total: countResult.rows[0].total,
        totalPages: Math.max(1, Math.ceil(countResult.rows[0].total / limit)),
      },
    });
  } catch (error) {
    console.error("list orders error", error);
    return res.status(500).json({ message: "Erro interno ao listar ordens." });
  }
});

app.post("/api/orders", authMiddleware, async (req, res) => {
  try {
    const {
      clientId,
      title,
      description = "",
      status = "Aberta",
      priority = "Média",
      amount = 0,
      dueDate = null,
    } = req.body;

    const validationError = validateOrderInput({ clientId, title, status, priority });
    if (validationError) return res.status(400).json({ message: validationError });

    const clientCheck = await pool.query("SELECT id FROM clients WHERE id = $1 AND user_id = $2", [clientId, req.user.id]);
    if (clientCheck.rowCount === 0) return res.status(404).json({ message: "Cliente não encontrado." });

    const inserted = await pool.query(
      `INSERT INTO service_orders (user_id, client_id, title, description, status, priority, amount, due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, client_id, title, description, status, priority, amount, due_date, created_at, updated_at`,
      [req.user.id, Number(clientId), title.trim(), description.trim(), status, priority, amount, dueDate]
    );

    return res.status(201).json({ order: inserted.rows[0] });
  } catch (error) {
    console.error("create order error", error);
    return res.status(500).json({ message: "Erro interno ao criar ordem." });
  }
});

app.put("/api/orders/:id", authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const {
      clientId,
      title,
      description = "",
      status = "Aberta",
      priority = "Média",
      amount = 0,
      dueDate = null,
    } = req.body;

    if (!Number.isInteger(id)) return res.status(400).json({ message: "ID inválido." });
    const validationError = validateOrderInput({ clientId, title, status, priority });
    if (validationError) return res.status(400).json({ message: validationError });

    const clientCheck = await pool.query("SELECT id FROM clients WHERE id = $1 AND user_id = $2", [clientId, req.user.id]);
    if (clientCheck.rowCount === 0) return res.status(404).json({ message: "Cliente não encontrado." });

    const result = await pool.query(
      `UPDATE service_orders
       SET client_id = $1, title = $2, description = $3, status = $4, priority = $5, amount = $6, due_date = $7, updated_at = NOW()
       WHERE id = $8 AND user_id = $9
       RETURNING id, client_id, title, description, status, priority, amount, due_date, created_at, updated_at`,
      [Number(clientId), title.trim(), description.trim(), status, priority, amount, dueDate, id, req.user.id]
    );

    if (result.rowCount === 0) return res.status(404).json({ message: "Ordem não encontrada." });
    return res.json({ order: result.rows[0] });
  } catch (error) {
    console.error("update order error", error);
    return res.status(500).json({ message: "Erro interno ao atualizar ordem." });
  }
});

app.patch("/api/orders/:id/status", authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
    const allowedStatus = ["Aberta", "Em andamento", "Concluída", "Cancelada"];
    if (!Number.isInteger(id)) return res.status(400).json({ message: "ID inválido." });
    if (!allowedStatus.includes(status)) return res.status(400).json({ message: "Status inválido." });

    const result = await pool.query(
      `UPDATE service_orders
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3
       RETURNING id, client_id, title, description, status, priority, amount, due_date, created_at, updated_at`,
      [status, id, req.user.id]
    );

    if (result.rowCount === 0) return res.status(404).json({ message: "Ordem não encontrada." });
    return res.json({ order: result.rows[0] });
  } catch (error) {
    console.error("patch order status error", error);
    return res.status(500).json({ message: "Erro interno ao atualizar status da ordem." });
  }
});

app.delete("/api/orders/:id", authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "ID inválido." });

    const result = await pool.query("DELETE FROM service_orders WHERE id = $1 AND user_id = $2 RETURNING id", [id, req.user.id]);
    if (result.rowCount === 0) return res.status(404).json({ message: "Ordem não encontrada." });
    return res.status(204).send();
  } catch (error) {
    console.error("delete order error", error);
    return res.status(500).json({ message: "Erro interno ao excluir ordem." });
  }
});

async function startServer() {
  try {
    await initSchema();
    app.listen(PORT, () => {
      console.log(`ServiceDesk Pro backend rodando em http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("startup error", error);
    process.exit(1);
  }
}

startServer();