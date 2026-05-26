import express from "express";
import path from "path";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import {
  createDataStore,
  type AppCidadaoRecord,
  type LogRecord,
  type OrdemRecord,
  type PontoRecord,
  type RelatorioRecord,
  type UserRecord
} from "./dataStore";

dotenv.config();

const app = express();
const PORT = 3000;
const AUTH_SECRET = process.env.AUTH_SECRET;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const ANDROID_WEBHOOK_TOKEN = process.env.ANDROID_WEBHOOK_TOKEN;

if (!AUTH_SECRET) {
  throw new Error("AUTH_SECRET é obrigatório para iniciar o servidor.");
}

if (!ANDROID_WEBHOOK_TOKEN) {
  throw new Error("ANDROID_WEBHOOK_TOKEN é obrigatório para iniciar o servidor.");
}

// Setup JSON body parsing
app.use(express.json({ limit: "50mb" }));

type UserProfile = "admin" | "operador" | "tecnico";

interface AuthTokenPayload {
  sub: string;
  email: string;
  perfil: UserProfile;
  exp: number;
}

type AuthenticatedRequest = express.Request & {
  authUser?: AuthTokenPayload;
};

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex");
  return `pbkdf2$${salt}$${derived}`;
}

function verifyPassword(password: string, storedPassword: string) {
  if (!storedPassword.startsWith("pbkdf2$")) {
    return password === storedPassword;
  }

  const [, salt, expectedHash] = storedPassword.split("$");
  const derived = crypto.pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex");
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(derived, "hex");

  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function signToken(payload: Omit<AuthTokenPayload, "exp">) {
  const completePayload: AuthTokenPayload = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(completePayload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

function verifyToken(token: string): AuthTokenPayload | null {
  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(encodedPayload)
    .digest("base64url");

  if (expectedSignature.length !== signature.length) {
    return null;
  }

  const expectedBuffer = Buffer.from(expectedSignature);
  const actualBuffer = Buffer.from(signature);
  if (!crypto.timingSafeEqual(expectedBuffer, actualBuffer)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as AuthTokenPayload;
    if (!payload?.sub || !payload?.email || !payload?.perfil || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    nome: user.nome,
    email: user.email,
    perfil: user.perfil,
    ativo: user.ativo,
    ultimo_acesso: user.ultimo_acesso
  };
}

async function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Autenticação obrigatória." });
  }

  const token = authHeader.replace("Bearer ", "");
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ message: "Sessão inválida ou expirada." });
  }

  const user = await store.getUserById(payload.sub);
  if (!user) {
    return res.status(401).json({ message: "Usuário não autorizado." });
  }

  if (user.email !== payload.email || !user.ativo) {
    return res.status(401).json({ message: "UsuÃ¡rio nÃ£o autorizado." });
  }

  req.authUser = payload;
  next();
}

function requireRole(allowedProfiles: UserProfile[]) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    if (!req.authUser || !allowedProfiles.includes(req.authUser.perfil)) {
      return res.status(403).json({ message: "Você não tem permissão para esta operação." });
    }
    next();
  };
}

function requireAndroidWebhook(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader !== `Bearer ${ANDROID_WEBHOOK_TOKEN}`) {
    return res.status(401).json({ message: "Webhook não autorizado." });
  }
  next();
}

// -------------------------------------------------------------------------
// DATABASE & IN-MEMORY STATE (CIPEMAC / MacapáLuz)
// -------------------------------------------------------------------------

// Users Database (Seeded with initial admin user)
const users: UserRecord[] = [
  {
    id: "usr-1",
    nome: "Carlos Alberto",
    email: "admin@macapaluz.local",
    perfil: "admin",
    ativo: true,
    senha: hashPassword("Admin@123"),
    ultimo_acesso: new Date().toISOString()
  },
  {
    id: "usr-2",
    nome: "Ana Ferreira",
    email: "ana.ferreira@macapaluz.ap.gov.br",
    perfil: "operador",
    ativo: true,
    senha: hashPassword("User@123"),
    ultimo_acesso: new Date(Date.now() - 3600000).toISOString()
  },
  {
    id: "usr-3",
    nome: "João Silva",
    email: "joao.silva@macapaluz.ap.gov.br",
    perfil: "tecnico",
    ativo: true,
    senha: hashPassword("User@123"),
    ultimo_acesso: new Date(Date.now() - 43200000).toISOString()
  }
];

// Public Lighting Assets (IPCadastro)
const pontosILP: PontoRecord[] = [
  { et: "ILP-MAC-02164", end: "Avenida FAB, 1572", bairro: "Centro", poste: "Concreto / Duplo T", alt: "11m", lum: "Fechada", braco: "Simples", lamp: "LED" as const, pot: "150W", lat: 0.038488, lng: -51.069421, status: "cadastrado" as const },
  { et: "ILP-MAC-40843", end: "Avenida Primeira, Proximo a entrada", bairro: "Marabaixo I", poste: "Concreto / circular", alt: "9m", lum: "Fechada", braco: "Simples", lamp: "Vapor de Sódio" as const, pot: "150W", lat: 0.035758, lng: -51.126929, status: "cadastrado" as const },
  { et: "ILP-MAC-02443", end: "Rua Cinco, Esquina com Av. 2", bairro: "Marabaixo III", poste: "Metálico", alt: "12m", lum: "Decorativa", braco: "Ornamental", lamp: "Vapor de Sódio" as const, pot: "250W", lat: 0.033525, lng: -51.134284, status: "cadastrado" as const },
  { et: "ILP-MAC-00344", end: "Rodovia Duca Serra, Km 7", bairro: "Marabaixo I", poste: "Metálico", alt: "14m", lum: "Fechada", braco: "Duplo", lamp: "Vapor de Sódio" as const, pot: "250W", lat: 0.036812, lng: -51.128138, status: "cadastrado" as const },
  { et: "ILP-MAC-00890", end: "Av. Coaracy Nunes, 780", bairro: "Centro", poste: "Concreto", alt: "9m", lum: "Fechada", braco: "Simples", lamp: "LED" as const, pot: "100W", lat: 0.038995, lng: -51.072124, status: "cadastrado" as const },
  { et: "ILP-MAC-01200", end: "Av. Padre Júlio Maria Lombaerd, 2100", bairro: "Centro", poste: "Concreto", alt: "11m", lum: "Fechada", braco: "Simples", lamp: "LED" as const, pot: "100W", lat: 0.039521, lng: -51.076840, status: "cadastrado" as const },
  { et: "ILP-MAC-03421", end: "Av. Mendonça Furtado, 1200", bairro: "Centro", poste: "Concreto", alt: "9m", lum: "Fechada", braco: "Simples", lamp: "Vapor de Sódio" as const, pot: "150W", lat: 0.037142, lng: -51.064512, status: "manutencao" as const },
  { et: "ILP-MAC-02156", end: "Av. Azarias Neto, 500", bairro: "Buritizal", poste: "Madeira", alt: "7m", lum: "Aberta", braco: "Simples", lamp: "Vapor de Sódio" as const, pot: "70W", lat: 0.021562, lng: -51.082561, status: "cadastrado" as const },
  { et: "ILP-MAC-05678", end: "Rua do Salvador, s/n", bairro: "Brasil Novo", poste: "Concreto", alt: "9m", lum: "Fechada", braco: "Simples", lamp: "Vapor Metálico" as const, pot: "250W", lat: 0.081240, lng: -51.059430, status: "cadastrado" as const },
  { et: "ILP-MAC-00432", end: "Av. São José, Perpétuo Socorro", bairro: "Perpétuo Socorro", poste: "Concreto", alt: "9m", lum: "Fechada", braco: "Simples", lamp: "Vapor Metálico" as const, pot: "150W", lat: 0.043512, lng: -51.051240, status: "desligado" as const }
];

// Active Work Orders (Ordens de Serviço)
const ordensServico: OrdemRecord[] = [
  { id: "OS-2347", tipo: "Lâmpada Apagada", ponto: "ILP-MAC-03421", end: "Av. Mendonça Furtado, 1200", bairro: "Centro", tec: "João Silva", data: "03/03/2026", prev: "05/03/2026", origem: "Sistema", status: "andamento" as const, prioridade: "Alta" as const, descricao: "Luminária sem acender. Provável falha de relé ou lâmpada queimada." },
  { id: "OS-2346", tipo: "Ponto Piscando", ponto: "ILP-MAC-02156", end: "Av. Azarias Neto, 500", bairro: "Buritizal", tec: "Ana Lima", data: "02/03/2026", prev: "04/03/2026", origem: "App Cidadão", status: "aberta" as const, prioridade: "Normal" as const, descricao: "Morador relata que a lâmpada acende e apaga continuamente durante a noite." },
  { id: "OS-2345", tipo: "Braço Danificado", ponto: "ILP-MAC-00892", end: "Av. FAB, 350", bairro: "Centro", tec: "Carlos Mendes", data: "01/03/2026", prev: "03/03/2026", origem: "Fiscalização", status: "concluida" as const, prioridade: "Urgente" as const, descricao: "Substituição completa do braço de fixação que foi abalroado por caminhão." },
  { id: "OS-2344", tipo: "Lâmpada Apagada", ponto: "ILP-MAC-01200", end: "Av. Padre Júlio, 2100", bairro: "Centro", tec: "João Silva", data: "28/02/2026", prev: "02/03/2026", origem: "Sistema", status: "concluida" as const, prioridade: "Normal" as const, descricao: "Troca de lâmpada Vapor de Sódio antiga por nova luminária LED 100W." }
];

// Materials Inventory
const estoqueMateriais = [
  { cod: "MAT-LED-100W", desc: "Luminária LED 100W IP66", tipo: "Luminária", pot: "100W", qtd: 842, min: 200, sit: "ok" as const },
  { cod: "MAT-LED-70W", desc: "Luminária LED 70W IP66", tipo: "Luminária", pot: "70W", qtd: 124, min: 150, sit: "baixo" as const },
  { cod: "MAT-VS-150W", desc: "Lâmpada Vapor Sódio 150W", tipo: "Lâmpada", pot: "150W", qtd: 380, min: 100, sit: "ok" as const },
  { cod: "MAT-VS-250W", desc: "Lâmpada Vapor Sódio 250W", tipo: "Lâmpada", pot: "250W", qtd: 450, min: 100, sit: "ok" as const },
  { cod: "MAT-BRACO-S", desc: "Braço Simples Galvanizado 1,5m", tipo: "Braço", pot: "-", qtd: 218, min: 100, sit: "ok" as const },
  { cod: "MAT-RELE", desc: "Relé Fotoelétrico 1000W", tipo: "Componente", pot: "-", qtd: 45, min: 80, sit: "baixo" as const }
];

// Warranty tracking
const garantias = [
  { equip: "Luminária LED 100W", serie: "LED-100-00142", ponto: "ILP-MAC-00142", inst: "15/03/2024", fim: "15/03/2029", forn: "Philips Iluminação", status: "ativa" as const },
  { equip: "Luminária LED 70W", serie: "LED-70-00890", ponto: "ILP-MAC-00890", inst: "10/06/2024", fim: "10/06/2029", forn: "Osram Brasil", status: "ativa" as const },
  { equip: "Luminária LED 100W", serie: "LED-100-01200", ponto: "ILP-MAC-01200", inst: "20/01/2025", fim: "20/01/2030", forn: "Philips Iluminação", status: "ativa" as const },
  { equip: "Braço Simples Galvanizado", serie: "BR-S-00344", ponto: "ILP-MAC-00344", inst: "01/08/2023", fim: "01/08/2025", forn: "Metalúrgica Amapá", status: "expirada" as const },
  { equip: "Relé Integrado Pro", serie: "MOD-COM-0512", ponto: "ILP-MAC-02164", inst: "15/11/2024", fim: "15/11/2026", forn: "TechNet Telecom", status: "expirando" as const }
];

// Inventions & Applications
const materiaisAplicados = [
  { os: "OS-2344", mat: "Luminária LED 100W", ponto: "ILP-MAC-01200", end: "Av. Padre Júlio, 2100", tec: "João Silva", data: "28/02/2026", garAtе: "28/02/2031" },
  { os: "OS-2345", mat: "Braço Simples Galvanizado 1,5m", ponto: "ILP-MAC-00892", end: "Av. FAB, 350", tec: "Carlos Mendes", data: "01/03/2026", garAtе: "01/03/2028" }
];

// Citizen App Requests list
const appCidadao: AppCidadaoRecord[] = [
  { os: "OS-2346", dt: "02/03/2026 14:20", loc: "0.021562, -51.082561", ponto: "ILP-MAC-02156", foto: "📸", status: "aberta" as const },
  { os: "OS-2343", dt: "01/03/2026 09:45", loc: "0.038488, -51.069421", ponto: "ILP-MAC-02164", foto: "📸", status: "concluida" as const }
];

// Persistent Reports Database
const relatorios: RelatorioRecord[] = [
  {
    id: "REP-2026-001",
    titulo: "Balanço Técnico de Ordens de Serviço por Bairro",
    tipo: "Ordens de Serviço por Período",
    dataGeracao: "25/05/2026 10:15",
    periodoDe: "2026-05-01",
    periodoAte: "2026-05-25",
    bairro: "Todos",
    geradoPor: "Carlos Alberto",
    dados: {
      title: "Balanço de Atividades de Ordens de Serviço",
      headers: ["Status de Ocorrência", "Contagem de Chamados", "Lead Time Médio", "Qualificação"],
      rows: [
        ["Abertas de Campo", "2 chamados", "12h", "Dentro do SLA"],
        ["Em Manutenção Local", "1 chamados", "24h", "Dentro do SLA"],
        ["Concluídas com Sucesso", "186 chamados", "8h", "Alta Resolução"],
        ["Total de Ocorrências", "189 chamados", "14h Médio", "Parque Operacional"]
      ]
    }
  },
  {
    id: "REP-2026-002",
    titulo: "Boletim Consolidado de Medição de Empreiteiro",
    tipo: "Medição de Empreiteiro",
    dataGeracao: "24/05/2026 17:30",
    periodoDe: "2026-05-01",
    periodoAte: "2026-05-24",
    bairro: "Centro",
    geradoPor: "Ana Ferreira",
    dados: {
      title: "Boletim de Medição de Reparo e Expansão",
      headers: ["Frente Operacional", "Quantidade Planejada", "Realizada", "Gabinete Auditor"],
      rows: [
        ["Substituição de Lâmpada LED 100W", "500 un", "524 un", "Consolidado OK"],
        ["Substituição de Lâmpada Vapor Sódio 150W", "200 un", "187 un", "Consolidado OK"],
        ["Troca de Braço Simples Galvanizado", "80 un", "72 un", "Consolidado OK"],
        ["Reparo de circuito elétrico / Relés", "50 un", "48 un", "Consolidado OK"]
      ]
    }
  },
  {
    id: "REP-2026-003",
    titulo: "Inventário Geral Georreferenciado IPCadastro - Sul",
    tipo: "Inventário de Ativos (IPCadastro)",
    dataGeracao: "23/05/2026 14:00",
    periodoDe: "2026-05-01",
    periodoAte: "2026-05-23",
    bairro: "Buritizal",
    geradoPor: "Carlos Alberto",
    dados: {
      title: "Auditoria Descritiva de Ativos CADASTRO IP",
      headers: ["Bairro / Setor", "Equipamentos Totais", "Adesão LED (%)", "Vapor de Sódio/Metal (%)"],
      rows: [
        ["Centro", "8.420", "72%", "28%"],
        ["Buritizal", "6.230", "58%", "42%"],
        ["Jardim Equatorial", "5.840", "85%", "15%"],
        ["Perpétuo Socorro", "4.920", "61%", "39%"],
        ["Santa Rita", "4.210", "45%", "55%"]
      ]
    }
  }
];

// Audit Activity Logs
const logs: LogRecord[] = [
  { dt: "25/05/2026 23:40", user: "Sistema", perfil: "Admin", acao: "Inicialização", modulo: "Core", det: "Sistema inicializado com 10 pontos georreferenciados." }
];

const store = createDataStore({
  users,
  pontos: pontosILP,
  ordens: ordensServico,
  relatorios,
  logs,
  appCidadao
});

async function addLog(userEmail: string, acao: string, modulo: string, det: string) {
  const u = await store.getUserByEmail(userEmail) || { nome: "Operador", perfil: "admin" };
  await store.addLog({
    dt: new Date().toLocaleString("pt-BR"),
    user: u.nome,
    perfil: u.perfil,
    acao,
    modulo,
    det
  });
}

// -------------------------------------------------------------------------
// LAZY INITIALIZATION FOR GEMINI CLIENT
// -------------------------------------------------------------------------
let aiClient: GoogleGenAI | null = null;
function getAi(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null; // Return null if API key is empty/not configured
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// -------------------------------------------------------------------------
// API ROUTES
// -------------------------------------------------------------------------

// Health Endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "MacapáLuz CIPEMAC Server", uptime: process.uptime() });
});

// Authentication: Login
app.post("/api/auth/login", async (req, res) => {
  const { email, senha } = req.body;
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const user = await store.getUserByEmail(normalizedEmail);
  if (!user) {
    return res.status(401).json({ message: "Credenciais inválidas." });
  }
  if (!user.ativo) {
    return res.status(403).json({ message: "Usuário inativo." });
  }
  if (!verifyPassword(String(senha || ""), user.senha)) {
    return res.status(401).json({ message: "Credenciais inválidas." });
  }
  const ultimoAcesso = new Date().toISOString();
  await store.updateUserLastAccess(user.id, ultimoAcesso);
  user.ultimo_acesso = ultimoAcesso;
  await addLog(user.email, "Login", "Autenticação", `Usuário ${user.nome} fez login.`);
  res.json({
    token: signToken({ sub: user.id, email: user.email, perfil: user.perfil }),
    user: sanitizeUser(user)
  });
});

// Authentication: Current details check
app.get("/api/auth/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await store.getUserById(String(req.authUser?.sub || ""));
  if (!user) {
    return res.status(401).json({ message: "Usuário não encontrado." });
  }
  res.json({ user: sanitizeUser(user) });
});

// Authentication: Get all system users
app.get("/api/auth/users", requireAuth, requireRole(["admin"]), async (req, res) => {
  const usersList = await store.listUsers();
  res.json({
    items: usersList.map(sanitizeUser)
  });
});

// Authentication: Register user
app.post("/api/auth/register", requireAuth, requireRole(["admin"]), async (req: AuthenticatedRequest, res) => {
  const { nome, email, perfil, senha } = req.body;
  if (!nome || !email || !senha) {
    return res.status(400).json({ message: "Nome, e-mail e senha são obrigatórios." });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedProfile: UserProfile = ["admin", "operador", "tecnico"].includes(perfil) ? perfil : "operador";
  if (await store.getUserByEmail(normalizedEmail)) {
    return res.status(400).json({ message: "Este e-mail já está cadastrado no sistema." });
  }
  if (String(senha).length < 8) {
    return res.status(400).json({ message: "A senha deve ter pelo menos 8 caracteres." });
  }
  const existingUsers = await store.listUsers();
  const nextUserNumber = existingUsers.reduce((max, item) => {
    const num = parseInt(item.id.replace("usr-", ""), 10);
    return !isNaN(num) && num > max ? num : max;
  }, 0) + 1;

  const newUser = {
    id: `usr-${nextUserNumber}`,
    nome,
    email: normalizedEmail,
    perfil: normalizedProfile,
    ativo: true,
    senha: hashPassword(String(senha)),
    ultimo_acesso: new Date().toISOString()
  };
  await store.createUser(newUser);
  await addLog(req.authUser!.email, "Cadastro de Usuário", "Administração", `Cadastrado usuário: ${nome} (${normalizedProfile})`);
  res.json({ success: true, user: sanitizeUser(newUser) });
});

// Dashboard Statistics
app.get("/api/dashboard/summary", requireAuth, async (req, res) => {
  const pontos = await store.listPontos({ limit: 5000 });
  const ordens = await store.listOrdens();
  const total_pontos = pontos.length;
  const pontos_ativos = pontos.filter(p => p.status === "cadastrado").length;
  const pontos_manutencao = pontos.filter(p => p.status === "manutencao").length;
  const os_abertas = ordens.filter(o => o.status === "aberta" || o.status === "andamento").length;

  res.json({
    total_pontos,
    pontos_ativos,
    pontos_manutencao,
    os_abertas
  });
});

// Work Orders (Ordens de Serviço)
app.get("/api/ordens-servico", requireAuth, async (req, res) => {
  const items = await store.listOrdens();
  res.json({
    total: items.length,
    items
  });
});

app.post("/api/ordens-servico", requireAuth, requireRole(["admin", "operador", "tecnico"]), async (req: AuthenticatedRequest, res) => {
  const { tipo, ponto, end, bairro, tec, prioridade, descricao, origem, prev } = req.body;
  if (!tipo || !end || !bairro) {
    return res.status(400).json({ message: "Tipo, Endereço e Bairro são campos obrigatórios." });
  }
  const ordens = await store.listOrdens();
  const nextIdValue = ordens.reduce((max, os) => {
    const num = parseInt(os.id.replace("OS-", ""), 10);
    return !isNaN(num) && num > max ? num : max;
  }, 2340);

  const newOS = {
    id: `OS-${nextIdValue + 1}`,
    tipo,
    ponto: ponto || "S/ Etiqueta",
    end,
    bairro,
    tec: tec || "Não Atribuído",
    data: new Date().toLocaleDateString("pt-BR"),
    prev: prev || new Date(Date.now() + 5 * 24 * 3600000).toLocaleDateString("pt-BR"),
    origem: origem || "Operador",
    status: "aberta" as const,
    prioridade: prioridade || "Normal",
    descricao: descricao || ""
  };

  // If point matches, update point status to maintenance
  if (ponto) {
    const pt = await store.getPontoByEt(String(ponto));
    if (pt) {
      await store.setPontoStatus(pt.et, "manutencao");
    }
  }

  await store.createOrdem(newOS);
  await addLog(req.authUser!.email, "Criação de OS", "Operação", `Ordem de Serviço ${newOS.id} aberta para ${end}`);
  res.status(201).json(newOS);
});

// Update Work Order Status
app.post("/api/ordens-servico/:id/status", requireAuth, requireRole(["admin", "operador", "tecnico"]), async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const allowedStatuses = ["aberta", "andamento", "concluida"] as const;
  const os = await store.getOrdemById(id);
  if (!os) {
    return res.status(404).json({ message: "Ordem de serviço não encontrada." });
  }
  if (!allowedStatuses.includes(status as (typeof allowedStatuses)[number])) {
    return res.status(400).json({ message: "Status inválido para ordem de serviço." });
  }
  const updated = await store.updateOrdemStatus(id, status);
  if (status === "concluida" && os.ponto) {
    const pt = await store.getPontoByEt(os.ponto);
    if (pt) {
      await store.setPontoStatus(pt.et, "cadastrado");
    }
  }
  await addLog(req.authUser!.email, "Atualização de OS", "Operação", `Alguém mudou o status da OS ${id} para ${status}`);
  res.json(updated || { ...os, status });
});

// IPCadastro (Asset Points Database Grid)
app.get("/api/pontos-ilp", requireAuth, async (req, res) => {
  const { bairro, limit, search } = req.query;
  const lim = parseInt(String(limit), 10) || 50;
  const matches = await store.listPontos({
    bairro: bairro ? String(bairro) : undefined,
    search: search ? String(search) : undefined,
    limit: lim
  });
  res.json({
    total: matches.length,
    items: matches
  });
});

app.post("/api/pontos-ilp", requireAuth, requireRole(["admin", "operador"]), async (req: AuthenticatedRequest, res) => {
  const { et, end, bairro, poste, alt, lum, braco, lamp, pot, lat, lng, status } = req.body;
  if (!et || !end || !bairro) {
    return res.status(400).json({ message: "Etiqueta, Endereço e Bairro são obrigatórios" });
  }
  const allowedLamps = ["LED", "Vapor de Sódio", "Vapor Metálico"] as const;
  type LampType = typeof allowedLamps[number];
  const safeLamp: LampType = allowedLamps.includes(lamp as LampType) ? (lamp as LampType) : "LED";

  const allowedPointStatuses = ["cadastrado", "manutencao", "desligado"] as const;
  const safeStatus = allowedPointStatuses.includes(status as (typeof allowedPointStatuses)[number]) ? status : "cadastrado";
  const existingPoint = await store.getPontoByEt(String(et));

  const info = {
    et,
    end,
    bairro,
    poste: poste || "Concreto",
    alt: alt || "9m",
    lum: lum || "Fechada",
    braco: braco || "Simples",
    lamp: safeLamp,
    pot: pot || "100W",
    lat: Number(lat) || 0.038,
    lng: Number(lng) || -51.06,
    status: safeStatus
  };

  await store.upsertPonto(info);
  if (existingPoint) {
    await addLog(req.authUser!.email, "Edição de Ponto", "Inventário", `Ponto ${et} atualizado no IPCadastro.`);
  } else {
    await addLog(req.authUser!.email, "Criação de Ponto", "Inventário", `Novo ponto ${et} criado no IPCadastro.`);
  }
  res.json(info);
});

// IP Map listing coordinates
app.get("/api/pontos-ilp/map", requireAuth, async (req, res) => {
  const items = await store.listPontos({ limit: 5000 });
  res.json({
    total: items.length,
    items: items.map(p => ({
      etiqueta: p.et,
      bairro: p.bairro,
      endereco: p.end,
      tipo_lampada: p.lamp,
      potencia: parseInt(p.pot.replace("W", ""), 10) || 100,
      lat: p.lat,
      lng: p.lng,
      status: p.status
    }))
  });
});

// Logs Endpoint
app.get("/api/logs", requireAuth, requireRole(["admin"]), async (req, res) => {
  const items = await store.listLogs();
  res.json({ items });
});

// Reports Database Endpoints
app.get("/api/relatorios", requireAuth, async (req, res) => {
  const items = await store.listRelatorios();
  res.json({
    total: items.length,
    items
  });
});

app.post("/api/relatorios", requireAuth, requireRole(["admin", "operador"]), async (req: AuthenticatedRequest, res) => {
  const { titulo, tipo, periodoDe, periodoAte, bairro, geradoPor, dados } = req.body;
  if (!titulo || !tipo || !dados) {
    return res.status(400).json({ message: "Título, tipo e dados do relatório são campos obrigatórios." });
  }

  const existingReports = await store.listRelatorios();
  const nextRepId = existingReports.reduce((max, r) => {
    const num = parseInt(r.id.split("-")[2], 10);
    return !isNaN(num) && num > max ? num : max;
  }, 0) + 1;

  const newReport = {
    id: `REP-2026-${String(nextRepId).padStart(3, '0')}`,
    titulo,
    tipo,
    dataGeracao: new Date().toLocaleString("pt-BR"),
    periodoDe: periodoDe || new Date().toISOString().split('T')[0],
    periodoAte: periodoAte || new Date().toISOString().split('T')[0],
    bairro: bairro || "Todos",
    geradoPor: geradoPor || req.authUser!.email,
    dados
  };

  await store.createRelatorio(newReport);
  await addLog(req.authUser!.email, "Geração de Relatório", "Relatórios", `Relatório gerado: ${titulo} (${tipo})`);
  res.status(201).json(newReport);
});

app.delete("/api/relatorios/:id", requireAuth, requireRole(["admin", "operador"]), async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const deleted = await store.deleteRelatorio(id);
  if (!deleted) {
    return res.status(404).json({ message: "Relatório não encontrado." });
  }

  await addLog(req.authUser!.email, "Exclusão de Relatório", "Relatórios", `Relatório excluído: ${deleted.titulo}`);
  res.json({ success: true, message: "Relatório removido com sucesso." });
});

// Quality control summary
app.get("/api/qualidade/summary", requireAuth, async (req, res) => {
  const ordens = await store.listOrdens();
  res.json({
    items: [
      { origem: "falha_apagada", total: ordens.filter(o => o.tipo.includes("Apagada")).length },
      { origem: "ponto_piscando", total: ordens.filter(o => o.tipo.includes("Piscando")).length },
      { origem: "braco_danificado", total: ordens.filter(o => o.tipo.includes("Braço")).length },
      { origem: "poste_danificado", total: ordens.filter(o => o.tipo.includes("Poste")).length }
    ]
  });
});

// File Import Endpoint (KMZ georeferencing simulation)
app.post("/api/import/file", requireAuth, requireRole(["admin", "operador"]), (req: AuthenticatedRequest, res) => {
  const { filename, content_base64, import_type } = req.body;
  if (!filename || !content_base64) {
    return res.status(400).json({ message: "Nome do arquivo e conteúdo em Base64 são obrigatórios." });
  }
  if (!["kmz", "csv"].includes(String(import_type || "").toLowerCase())) {
    return res.status(400).json({ message: "Tipo de importação inválido." });
  }
  return res.status(501).json({
    message: "Importação real ainda não está implementada com segurança. Nenhum dado foi alterado."
  });
});

// -------------------------------------------------------------------------
// ANDROID RECEIVER & CITIZEN MOBILE INTELLIGENCE WEBHOOKS
// -------------------------------------------------------------------------

// 1. Get all citizen/mobile requests
app.get("/api/app-cidadao", requireAuth, requireRole(["admin", "operador"]), async (req, res) => {
  const items = await store.listAppCidadao();
  res.json({
    total: items.length,
    items
  });
});

// 2. Receive live telemetry or manual reports from Android application
app.post("/api/app-cidadao", requireAndroidWebhook, async (req, res) => {
  const { os, dt, loc, ponto, foto, status } = req.body;
  const safeStatus = status === "concluida" ? "concluida" : "aberta";

  const existingApps = await store.listAppCidadao();
  const existingOrdens = await store.listOrdens();
  const nextOsNumber = existingOrdens.reduce((max, item) => {
    const num = parseInt(item.id.replace("OS-", ""), 10);
    return !isNaN(num) && num > max ? num : max;
  }, 2340) + 1;
  const generatedOS = os || `OS-${nextOsNumber}`;
  if (existingApps.some(item => item.os === generatedOS) || existingOrdens.some(item => item.id === generatedOS)) {
    return res.status(409).json({ message: "Já existe um chamado com este identificador." });
  }
  const newRequest = {
    os: generatedOS,
    dt: dt || new Date().toLocaleString("pt-BR"),
    loc: loc || "0.038488, -51.069421",
    ponto: ponto || `ILP-MAC-${String(1000 + Math.floor(Math.random() * 9000))}`,
    foto: foto || "📸",
    status: safeStatus
  };

  const newOrdem = {
    id: generatedOS,
    tipo: "Lâmpada Apagada",
    ponto: newRequest.ponto,
    end: `Localização Monitorada: ${newRequest.loc}`,
    bairro: "Buritizal",
    tec: "Não Atribuído",
    data: new Date().toLocaleDateString("pt-BR"),
    prev: new Date(Date.now() + 172800000).toLocaleDateString("pt-BR"),
    origem: "App Cidadão",
    status: "aberta",
    prioridade: "Normal",
    descricao: `Solicitação registrada de forma automatizada via Android Mobile App. Coordenadas GPS: ${newRequest.loc}`
  };

  await store.createAppCidadao(newRequest, newOrdem);

  await addLog(
    "sistema@macapaluz.local",
    "Webhook Recebido (Android)",
    "App Cidadão",
    `Chamado recebido do Aplicativo Móvel Android: ${generatedOS} para o Ponto ${newRequest.ponto}`
  );

  res.status(201).json({
    success: true,
    message: "Solicitação recebida com sucesso da API Android.",
    item: newRequest
  });
});

// 3. Complete and resolve a mobile complaint
app.post("/api/app-cidadao/:id/resolver", requireAuth, requireRole(["admin", "operador"]), async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const existingItems = await store.listAppCidadao();
  const item = existingItems.find(c => c.os === id);
  if (!item) {
    return res.status(404).json({ message: "Solicitação não encontrada." });
  }
  const resolved = await store.resolveAppCidadao(id);

  await addLog(
    req.authUser!.email,
    "Chamado Concluído",
    "App Cidadão",
    `Ocorrência do App Cidadão ${id} resolvida e concluída.`
  );

  res.json({ success: true, item: resolved || { ...item, status: "concluida" } });
});

// -------------------------------------------------------------------------
// GEMINI INTELLIGENT COMPANION & RECONQuery ASSISTANT
// -------------------------------------------------------------------------
app.post("/api/gemini/chat", requireAuth, async (req, res) => {
  const { message, context } = req.body;
  if (!message) {
    return res.status(400).json({ message: "Mensagem obrigatória" });
  }

  const ai = getAi();
  if (!ai) {
    // If key is missing or not configured, return an simulated but smart, context-aware local response
    const localResp = await generateLocalAIChat(message);
    return res.json({ text: localResp + "\n\n*(Nota: Rodando em Inteligência Local - Configure GEMINI_API_KEY no painel Secrets para habilitar modelos cognitivos em tempo real)*" });
  }

  try {
    const pontosContexto = await store.listPontos({ limit: 5000 });
    const ordensContexto = await store.listOrdens();
    // Assemble dynamic system database context for Gemini
    const systemContext = `
Você é o assistente inteligente cognitivo "MacapáLuz AI Assistant" integrado à Companhia de Iluminação Pública, Energia Sustentável e Saneamento do Município de Macapá (CIPEMAC).
O operador está consultando você diretamente no painel interno.

DADOS REAIS EM TEMPO REAL DO SISTEMA:
- Total de Pontos Georreferenciados no IPCadastro: ${pontosContexto.length}
- Distribuição de Lâmpadas no Sistema:
  * LED: ${pontosContexto.filter(p => p.lamp === "LED").length} fixtures
  * Vapor de Sódio: ${pontosContexto.filter(p => p.lamp === "Vapor de Sódio").length}
  * Vapor Metálico: ${pontosContexto.filter(p => p.lamp === "Vapor Metálico").length}
- Ordens de Serviço: ${ordensContexto.length} no total.
  * Abertas/Em Andamento: ${ordensContexto.filter(o => o.status === "aberta" || o.status === "andamento").length}
  * Concluídas: ${ordensContexto.filter(o => o.status === "concluida").length}
- Itens de Estoque Mapeados: ${estoqueMateriais.length} categorias.
  * Críticos (Estoque Baixo): ${estoqueMateriais.filter(e => e.sit === "baixo").map(e => e.desc).join(", ")}

REGRAS DE RETORNO:
- Responda de forma extremamente clara, profissional, objetiva, amigável e em português (do Brasil).
- Ao sugerir substituições para LED, use dados de eficiência aproximados (ex: uma luminária LED consome 100W entregando mais lúmens que Vapor de Sódio de 150W ou 250W).
- Forneça análises assertivas de engenharia de iluminação e gestão pública.
- Não mencione arquivos de código internos (/server.ts, App.tsx) nem de infraestrutura do contêiner.

Mensagem do Operador: "${message}"
Histórico ou contexto complementar enviado pelo cliente: ${JSON.stringify(context || {})}
    `;

    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [{ role: "user", parts: [{ text: systemContext }] }],
    });

    const text = response.text ?? response.candidates?.[0]?.content?.parts?.[0]?.text ?? "Sem resposta do modelo.";
    res.json({ text });
  } catch (error: any) {
    res.status(500).json({ message: `Erro ao chamar o modelo Gemini: ${error.message || error}` });
  }
});

// Helper to formulate high-quality responses when Gemini API Key is not set or we are offline
async function generateLocalAIChat(message: string): Promise<string> {
  const query = message.toLowerCase();
  if (query.includes("led") || query.includes("economia") || query.includes("substitu")) {
    return `### 💡 Análise de Eficiência Energética - CIPEMAC
A substituição das luminárias de **Vapor de Sódio (175W médio)** pelas luminárias modernas **LED de 90W** oferece um impacto robusto e sustentável:
1. **Redução de Consumo Energético:** Redução imediata de aproximadamente **48.5%** na demanda de carga instalada.
2. **Vida Útil Elevada:** As luminárias LED possuem garantia ativa de 5 anos (60 meses) com fornecedores homologados (Philips/Osram), contra apenas 12 meses das lâmpadas de sódio convencionais, reduzindo as Ordens de Serviço de manutenção urbana em cerca de **65%**.
3. **Payback Financeiro:** O período de retorno estimado do investimento para Macapá (com tarifa atual de R$ 0,89/kWh) é de aproximadamente **28 meses**.
4. **CO2 Evitado:** Redução expressiva na emissão de dióxido de carbono por ano.`;
  }
  if (query.includes("os") || query.includes("ordem") || query.includes("falha") || query.includes("apagada")) {
    const ordens = await store.listOrdens();
    const totalOs = ordens.length;
    const abertas = ordens.filter(o => o.status === "aberta" || o.status === "andamento").length;
    return `### 🔧 Balanço Operacional de Ordens de Serviço
Atualmente, o sistema conta com **${totalOs} Ordens de Serviço** registradas:
* **Abertas / Em Andamento:** ${abertas} ocorrências críticas, focando principalmente no bairro **Centro** e **Buritizal**.
* **Equipes de Manutenção:** Técnicos operam em campo com o auxílio do rastreamento de pontos do **IPCadastro**.
* **Recomendação:** Priorizar a OS-2347 (Av. Mendonça Furtado) que foi classificada com prioridade **Alta** por se tratar de um corredor viário urbano de intenso fluxo.`;
  }
  if (query.includes("estoque") || query.includes("material") || query.includes("garantia")) {
    const baixo = estoqueMateriais.filter(e => e.sit === "baixo");
    return `### 📦 Diagnóstico de Materiais e Rastreabilidade de Garantias
O inventário mapeia as seguintes observações prioritárias:
1. **Gargalo de Estoque:** As luminárias **LED 70W** e os **Relés Fotoelétricos** estão abaixo do limite mínimo de segurança das frentes de manutenção. Recomenda-se acionar o portal de compras para repor unidades.
2. **Bloqueio de Troca em Garantia:** Existem ${garantias.filter(g => g.status === "ativa").length} equipamentos protegidos por garantia contratual de fábrica. O sistema de campo barra trocas desnecessárias de itens na garantia sem abertura de sinistros para o fornecedor.`;
}
  return `### 🗺️ Olá, sou o MacapáLuz AI Assistant!
Posso auxiliar você a analisar a operação de iluminação pública da CIPEMAC em tempo real. Peça análises sobre:
1. **Eficiência de Lâmpadas** (Economia LED vs. Vapor de Sódio).
2. **Ordens de Serviço** pendentes ou produtividade de equipes.
3. **Garantia de Equipamentos** e controle de estoque de luminárias.
   
*Como posso te ajudar com a gestão de iluminação de Macapá hoje?*`;
}

// -------------------------------------------------------------------------
// DEV AND VITE MIDDLEWARE SETUP
// -------------------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`-----------------------------------------------------`);
    console.log(`🚀 CIPEMAC - MacapáLuz Full-Stack Server Running!`);
    console.log(`🌐 Application URL: http://localhost:${PORT}`);
    console.log(`🔬 Mode: ${process.env.NODE_ENV || "development"}`);
    console.log(`🗄️ Data Store: ${store.isRemote() ? "Supabase" : "Memory Fallback"}`);
    console.log(`-----------------------------------------------------`);
  });
}

startServer();

// Global error handler — must be after all routes
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("[MacapáLuz Error]", err?.message || err);
  res.status(500).json({ message: "Erro interno do servidor.", detail: err?.message });
});
