type UserProfile = "admin" | "operador" | "tecnico";
type OrdemStatus = "aberta" | "andamento" | "concluida";
type PontoStatus = "cadastrado" | "manutencao" | "desligado";
type AppStatus = "aberta" | "concluida";

export interface UserRecord {
  id: string;
  nome: string;
  email: string;
  perfil: UserProfile;
  ativo: boolean;
  senha: string;
  ultimo_acesso: string;
}

export interface PontoRecord {
  et: string;
  end: string;
  bairro: string;
  poste: string;
  alt: string;
  lum: string;
  braco: string;
  lamp: "LED" | "Vapor de Sódio" | "Vapor Metálico";
  pot: string;
  lat: number;
  lng: number;
  status: PontoStatus;
}

export interface OrdemRecord {
  id: string;
  tipo: string;
  ponto: string;
  end: string;
  bairro: string;
  tec: string;
  data: string;
  prev: string;
  origem: string;
  status: OrdemStatus;
  prioridade: "Normal" | "Alta" | "Urgente";
  descricao: string;
}

export interface RelatorioRecord {
  id: string;
  titulo: string;
  tipo: string;
  dataGeracao: string;
  periodoDe: string;
  periodoAte: string;
  bairro: string;
  geradoPor: string;
  dados: {
    title: string;
    headers: string[];
    rows: string[][];
  };
}

export interface AppCidadaoRecord {
  os: string;
  dt: string;
  loc: string;
  ponto: string;
  foto: string;
  status: AppStatus;
}

export interface LogRecord {
  dt: string;
  user: string;
  perfil: string;
  acao: string;
  modulo: string;
  det: string;
}

type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json };

type SupabaseRow = Record<string, Json | undefined>;

function toPtBrDate(date: Date) {
  return date.toLocaleDateString("pt-BR");
}

function toPtBrDateTime(date: Date) {
  return date.toLocaleString("pt-BR");
}

function parsePtBrDate(value: string) {
  const [day, month, year] = value.split("/");
  return `${year}-${month}-${day}`;
}

function parsePtBrDateTime(value: string) {
  const [datePart, timePart = "00:00"] = value.split(" ");
  const [day, month, year] = datePart.split("/");
  return `${year}-${month}-${day}T${timePart}:00-03:00`;
}

function formatDateFromDb(value: string) {
  return toPtBrDate(new Date(`${value}T00:00:00-03:00`));
}

function formatDateTimeFromDb(value: string) {
  return toPtBrDateTime(new Date(value));
}

function normalizeUser(row: SupabaseRow): UserRecord {
  return {
    id: String(row.id || ""),
    nome: String(row.nome || ""),
    email: String(row.email || ""),
    perfil: String(row.perfil || "operador") as UserProfile,
    ativo: Boolean(row.ativo),
    senha: String(row.senha || ""),
    ultimo_acesso: new Date(String(row.ultimo_acesso || new Date().toISOString())).toISOString()
  };
}

function normalizePonto(row: SupabaseRow): PontoRecord {
  return {
    et: String(row.et || ""),
    end: String(row.endereco || ""),
    bairro: String(row.bairro || ""),
    poste: String(row.poste || ""),
    alt: String(row.altura || ""),
    lum: String(row.luminaria || ""),
    braco: String(row.braco || ""),
    lamp: String(row.tipo_lampada || "LED") as PontoRecord["lamp"],
    pot: String(row.potencia || ""),
    lat: Number(row.latitude || 0),
    lng: Number(row.longitude || 0),
    status: String(row.status || "cadastrado") as PontoStatus
  };
}

function normalizeOrdem(row: SupabaseRow): OrdemRecord {
  return {
    id: String(row.id || ""),
    tipo: String(row.tipo || ""),
    ponto: String(row.ponto_et || ""),
    end: String(row.endereco || ""),
    bairro: String(row.bairro || ""),
    tec: String(row.tecnico || ""),
    data: formatDateFromDb(String(row.data_abertura || new Date().toISOString().slice(0, 10))),
    prev: row.previsao ? formatDateFromDb(String(row.previsao)) : "",
    origem: String(row.origem || ""),
    status: String(row.status || "aberta") as OrdemStatus,
    prioridade: String(row.prioridade || "Normal") as OrdemRecord["prioridade"],
    descricao: String(row.descricao || "")
  };
}

function normalizeRelatorio(row: SupabaseRow): RelatorioRecord {
  const dados = (row.dados || {}) as RelatorioRecord["dados"];
  return {
    id: String(row.id || ""),
    titulo: String(row.titulo || ""),
    tipo: String(row.tipo || ""),
    dataGeracao: formatDateTimeFromDb(String(row.data_geracao || new Date().toISOString())),
    periodoDe: String(row.periodo_de || ""),
    periodoAte: String(row.periodo_ate || ""),
    bairro: String(row.bairro || "Todos"),
    geradoPor: String(row.gerado_por || ""),
    dados
  };
}

function normalizeApp(row: SupabaseRow): AppCidadaoRecord {
  return {
    os: String(row.os_id || ""),
    dt: formatDateTimeFromDb(String(row.data_ocorrencia || new Date().toISOString())),
    loc: String(row.localizacao || ""),
    ponto: String(row.ponto_et || ""),
    foto: String(row.foto || "📸"),
    status: String(row.status || "aberta") as AppStatus
  };
}

function normalizeLog(row: SupabaseRow): LogRecord {
  return {
    dt: formatDateTimeFromDb(String(row.data_hora || new Date().toISOString())),
    user: String(row.usuario || ""),
    perfil: String(row.perfil || ""),
    acao: String(row.acao || ""),
    modulo: String(row.modulo || ""),
    det: String(row.detalhe || "")
  };
}

export interface DataStore {
  isRemote(): boolean;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<UserRecord | null>;
  listUsers(): Promise<UserRecord[]>;
  createUser(input: Omit<UserRecord, "ultimo_acesso"> & { ultimo_acesso?: string }): Promise<UserRecord>;
  updateUserLastAccess(id: string, ultimoAcesso: string): Promise<void>;
  listPontos(filters?: { bairro?: string; search?: string; limit?: number }): Promise<PontoRecord[]>;
  getPontoByEt(et: string): Promise<PontoRecord | null>;
  upsertPonto(ponto: PontoRecord): Promise<PontoRecord>;
  setPontoStatus(et: string, status: PontoStatus): Promise<void>;
  listOrdens(): Promise<OrdemRecord[]>;
  createOrdem(ordem: OrdemRecord): Promise<OrdemRecord>;
  updateOrdemStatus(id: string, status: OrdemStatus): Promise<OrdemRecord | null>;
  getOrdemById(id: string): Promise<OrdemRecord | null>;
  listRelatorios(): Promise<RelatorioRecord[]>;
  createRelatorio(relatorio: RelatorioRecord): Promise<RelatorioRecord>;
  deleteRelatorio(id: string): Promise<RelatorioRecord | null>;
  listLogs(): Promise<LogRecord[]>;
  addLog(log: LogRecord): Promise<void>;
  listAppCidadao(): Promise<AppCidadaoRecord[]>;
  createAppCidadao(item: AppCidadaoRecord, ordem: OrdemRecord): Promise<AppCidadaoRecord>;
  resolveAppCidadao(id: string): Promise<AppCidadaoRecord | null>;
}

class MemoryStore implements DataStore {
  constructor(
    private readonly users: UserRecord[],
    private readonly pontos: PontoRecord[],
    private readonly ordens: OrdemRecord[],
    private readonly relatorios: RelatorioRecord[],
    private readonly logs: LogRecord[],
    private readonly appCidadao: AppCidadaoRecord[]
  ) {}

  isRemote() { return false; }

  async getUserByEmail(email: string) {
    return this.users.find(u => u.email === email) || null;
  }

  async getUserById(id: string) {
    return this.users.find(u => u.id === id) || null;
  }

  async listUsers() {
    return [...this.users];
  }

  async createUser(input: Omit<UserRecord, "ultimo_acesso"> & { ultimo_acesso?: string }) {
    const user: UserRecord = {
      ...input,
      ultimo_acesso: input.ultimo_acesso || new Date().toISOString()
    };
    this.users.push(user);
    return user;
  }

  async updateUserLastAccess(id: string, ultimoAcesso: string) {
    const user = this.users.find(u => u.id === id);
    if (user) user.ultimo_acesso = ultimoAcesso;
  }

  async listPontos(filters?: { bairro?: string; search?: string; limit?: number }) {
    let items = [...this.pontos];
    if (filters?.bairro) {
      items = items.filter(p => p.bairro.toLowerCase() === filters.bairro!.toLowerCase());
    }
    if (filters?.search) {
      const s = filters.search.toLowerCase();
      items = items.filter(p => p.et.toLowerCase().includes(s) || p.end.toLowerCase().includes(s) || p.bairro.toLowerCase().includes(s));
    }
    return items.slice(0, filters?.limit || 50);
  }

  async getPontoByEt(et: string) {
    return this.pontos.find(p => p.et === et) || null;
  }

  async upsertPonto(ponto: PontoRecord) {
    const index = this.pontos.findIndex(p => p.et === ponto.et);
    if (index >= 0) this.pontos[index] = ponto;
    else this.pontos.push(ponto);
    return ponto;
  }

  async setPontoStatus(et: string, status: PontoStatus) {
    const ponto = this.pontos.find(p => p.et === et);
    if (ponto) ponto.status = status;
  }

  async listOrdens() {
    return [...this.ordens];
  }

  async createOrdem(ordem: OrdemRecord) {
    this.ordens.unshift(ordem);
    return ordem;
  }

  async updateOrdemStatus(id: string, status: OrdemStatus) {
    const ordem = this.ordens.find(o => o.id === id) || null;
    if (ordem) ordem.status = status;
    return ordem;
  }

  async getOrdemById(id: string) {
    return this.ordens.find(o => o.id === id) || null;
  }

  async listRelatorios() {
    return [...this.relatorios];
  }

  async createRelatorio(relatorio: RelatorioRecord) {
    this.relatorios.unshift(relatorio);
    return relatorio;
  }

  async deleteRelatorio(id: string) {
    const index = this.relatorios.findIndex(r => r.id === id);
    if (index < 0) return null;
    const [deleted] = this.relatorios.splice(index, 1);
    return deleted;
  }

  async listLogs() {
    return [...this.logs];
  }

  async addLog(log: LogRecord) {
    this.logs.unshift(log);
  }

  async listAppCidadao() {
    return [...this.appCidadao];
  }

  async createAppCidadao(item: AppCidadaoRecord, ordem: OrdemRecord) {
    this.appCidadao.unshift(item);
    this.ordens.unshift(ordem);
    return item;
  }

  async resolveAppCidadao(id: string) {
    const item = this.appCidadao.find(c => c.os === id) || null;
    if (item) item.status = "concluida";
    const ordem = this.ordens.find(o => o.id === id);
    if (ordem) ordem.status = "concluida";
    return item;
  }
}

class SupabaseRestStore implements DataStore {
  constructor(
    private readonly url: string,
    private readonly serviceRoleKey: string
  ) {}

  isRemote() { return true; }

  private buildHeaders(extra?: Record<string, string>) {
    return {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      "Content-Type": "application/json",
      ...extra
    };
  }

  private buildUrl(path: string, query?: Record<string, string>) {
    const url = new URL(`/rest/v1/${path}`, this.url);
    Object.entries(query || {}).forEach(([key, value]) => {
      url.searchParams.set(key, value);
    });
    return url.toString();
  }

  private async request<T = SupabaseRow[]>(
    path: string,
    init?: RequestInit,
    query?: Record<string, string>
  ): Promise<T> {
    const response = await fetch(this.buildUrl(path, query), {
      ...init,
      headers: this.buildHeaders(init?.headers as Record<string, string> | undefined)
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Supabase ${path} failed: ${response.status} ${text}`);
    }

    if (response.status === 204) {
      return [] as T;
    }

    return await response.json() as T;
  }

  async getUserByEmail(email: string) {
    const rows = await this.request<SupabaseRow[]>("users", undefined, {
      select: "*",
      email: `eq.${email}`,
      limit: "1"
    });
    return rows[0] ? normalizeUser(rows[0]) : null;
  }

  async getUserById(id: string) {
    const rows = await this.request<SupabaseRow[]>("users", undefined, {
      select: "*",
      id: `eq.${id}`,
      limit: "1"
    });
    return rows[0] ? normalizeUser(rows[0]) : null;
  }

  async listUsers() {
    const rows = await this.request<SupabaseRow[]>("users", undefined, {
      select: "*",
      order: "created_at.asc"
    });
    return rows.map(normalizeUser);
  }

  async createUser(input: Omit<UserRecord, "ultimo_acesso"> & { ultimo_acesso?: string }) {
    const rows = await this.request<SupabaseRow[]>("users", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: input.id,
        nome: input.nome,
        email: input.email,
        perfil: input.perfil,
        ativo: input.ativo,
        senha: input.senha,
        ultimo_acesso: input.ultimo_acesso || new Date().toISOString()
      })
    });
    return normalizeUser(rows[0]);
  }

  async updateUserLastAccess(id: string, ultimoAcesso: string) {
    await this.request("users", {
      method: "PATCH",
      body: JSON.stringify({ ultimo_acesso: ultimoAcesso })
    }, { id: `eq.${id}` });
  }

  async listPontos(filters?: { bairro?: string; search?: string; limit?: number }) {
    const rows = await this.request<SupabaseRow[]>("pontos_ilp", undefined, {
      select: "*",
      order: "et.asc",
      limit: String(filters?.limit || 50)
    });
    let items = rows.map(normalizePonto);
    if (filters?.bairro) {
      items = items.filter(p => p.bairro.toLowerCase() === filters.bairro!.toLowerCase());
    }
    if (filters?.search) {
      const s = filters.search.toLowerCase();
      items = items.filter(p => p.et.toLowerCase().includes(s) || p.end.toLowerCase().includes(s) || p.bairro.toLowerCase().includes(s));
    }
    return items;
  }

  async getPontoByEt(et: string) {
    const rows = await this.request<SupabaseRow[]>("pontos_ilp", undefined, {
      select: "*",
      et: `eq.${et}`,
      limit: "1"
    });
    return rows[0] ? normalizePonto(rows[0]) : null;
  }

  async upsertPonto(ponto: PontoRecord) {
    const rows = await this.request<SupabaseRow[]>("pontos_ilp", {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify({
        et: ponto.et,
        endereco: ponto.end,
        bairro: ponto.bairro,
        poste: ponto.poste,
        altura: ponto.alt,
        luminaria: ponto.lum,
        braco: ponto.braco,
        tipo_lampada: ponto.lamp,
        potencia: ponto.pot,
        latitude: ponto.lat,
        longitude: ponto.lng,
        status: ponto.status
      })
    });
    return normalizePonto(rows[0]);
  }

  async setPontoStatus(et: string, status: PontoStatus) {
    await this.request("pontos_ilp", {
      method: "PATCH",
      body: JSON.stringify({ status })
    }, { et: `eq.${et}` });
  }

  async listOrdens() {
    const rows = await this.request<SupabaseRow[]>("ordens_servico", undefined, {
      select: "*",
      order: "created_at.desc"
    });
    return rows.map(normalizeOrdem);
  }

  async createOrdem(ordem: OrdemRecord) {
    const rows = await this.request<SupabaseRow[]>("ordens_servico", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: ordem.id,
        tipo: ordem.tipo,
        ponto_et: ordem.ponto === "S/ Etiqueta" ? null : ordem.ponto,
        endereco: ordem.end,
        bairro: ordem.bairro,
        tecnico: ordem.tec,
        data_abertura: parsePtBrDate(ordem.data),
        previsao: ordem.prev ? parsePtBrDate(ordem.prev) : null,
        origem: ordem.origem,
        status: ordem.status,
        prioridade: ordem.prioridade,
        descricao: ordem.descricao
      })
    });
    return normalizeOrdem(rows[0]);
  }

  async updateOrdemStatus(id: string, status: OrdemStatus) {
    const rows = await this.request<SupabaseRow[]>("ordens_servico", {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status })
    }, { id: `eq.${id}` });
    return rows[0] ? normalizeOrdem(rows[0]) : null;
  }

  async getOrdemById(id: string) {
    const rows = await this.request<SupabaseRow[]>("ordens_servico", undefined, {
      select: "*",
      id: `eq.${id}`,
      limit: "1"
    });
    return rows[0] ? normalizeOrdem(rows[0]) : null;
  }

  async listRelatorios() {
    const rows = await this.request<SupabaseRow[]>("relatorios", undefined, {
      select: "*",
      order: "data_geracao.desc"
    });
    return rows.map(normalizeRelatorio);
  }

  async createRelatorio(relatorio: RelatorioRecord) {
    const rows = await this.request<SupabaseRow[]>("relatorios", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: relatorio.id,
        titulo: relatorio.titulo,
        tipo: relatorio.tipo,
        data_geracao: parsePtBrDateTime(relatorio.dataGeracao),
        periodo_de: relatorio.periodoDe,
        periodo_ate: relatorio.periodoAte,
        bairro: relatorio.bairro,
        gerado_por: relatorio.geradoPor,
        dados: relatorio.dados
      })
    });
    return normalizeRelatorio(rows[0]);
  }

  async deleteRelatorio(id: string) {
    const rows = await this.request<SupabaseRow[]>("relatorios", {
      method: "DELETE",
      headers: { Prefer: "return=representation" }
    }, { id: `eq.${id}` });
    return rows[0] ? normalizeRelatorio(rows[0]) : null;
  }

  async listLogs() {
    const rows = await this.request<SupabaseRow[]>("logs", undefined, {
      select: "*",
      order: "data_hora.desc"
    });
    return rows.map(normalizeLog);
  }

  async addLog(log: LogRecord) {
    await this.request("logs", {
      method: "POST",
      body: JSON.stringify({
        data_hora: parsePtBrDateTime(log.dt),
        usuario: log.user,
        perfil: log.perfil,
        acao: log.acao,
        modulo: log.modulo,
        detalhe: log.det
      })
    });
  }

  async listAppCidadao() {
    const rows = await this.request<SupabaseRow[]>("app_cidadao", undefined, {
      select: "*",
      order: "data_ocorrencia.desc"
    });
    return rows.map(normalizeApp);
  }

  async createAppCidadao(item: AppCidadaoRecord, ordem: OrdemRecord) {
    await this.createOrdem(ordem);
    const rows = await this.request<SupabaseRow[]>("app_cidadao", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        os_id: item.os,
        data_ocorrencia: parsePtBrDateTime(item.dt),
        localizacao: item.loc,
        ponto_et: item.ponto,
        foto: item.foto,
        status: item.status
      })
    });
    return normalizeApp(rows[0]);
  }

  async resolveAppCidadao(id: string) {
    await this.updateOrdemStatus(id, "concluida");
    const rows = await this.request<SupabaseRow[]>("app_cidadao", {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "concluida" })
    }, { os_id: `eq.${id}` });
    return rows[0] ? normalizeApp(rows[0]) : null;
  }
}

export function createDataStore(
  seed: {
    users: UserRecord[];
    pontos: PontoRecord[];
    ordens: OrdemRecord[];
    relatorios: RelatorioRecord[];
    logs: LogRecord[];
    appCidadao: AppCidadaoRecord[];
  }
) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (supabaseUrl && serviceRoleKey && !supabaseUrl.includes("YOUR_PROJECT")) {
    return new SupabaseRestStore(supabaseUrl, serviceRoleKey) as DataStore;
  }

  return new MemoryStore(
    seed.users,
    seed.pontos,
    seed.ordens,
    seed.relatorios,
    seed.logs,
    seed.appCidadao
  ) as DataStore;
}
