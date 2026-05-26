<div align="center">

# 🏙️ MacapáLuz — CIPEMAC
### Sistema Integrado de Gestão de Iluminação Pública de Macapá

</div>

## Visão Geral

Sistema full-stack para gestão operacional de iluminação pública do município de Macapá (AP), desenvolvido para a **CIPEMAC**. Cobre:

- **IPCadastro** — inventário georreferenciado de pontos de iluminação
- **Ordens de Serviço** — abertura, acompanhamento e encerramento de chamados técnicos
- **Estoque de Materiais** — controle de luminárias, relés e braços
- **App Cidadão** — webhook para recebimento de ocorrências via aplicativo mobile
- **Relatórios** — geração e persistência de relatórios operacionais e de medição
- **MacapáLuz AI** — assistente inteligente com suporte a Gemini AI

---

## Pré-requisitos

- **Node.js** ≥ 18
- **npm** ≥ 9

---

## Instalação e Execução Local

```bash
# 1. Instalar dependências
npm install

# 2. Configurar variável de ambiente (opcional — AI local funciona sem chave)
cp .env.example .env.local
# Edite .env.local e insira sua GEMINI_API_KEY

# 3. Iniciar em modo desenvolvimento
npm run dev
# Acesse: http://localhost:3000
```

### Credenciais de Acesso (Desenvolvimento)

| Usuário | E-mail | Senha | Perfil |
|---------|--------|-------|--------|
| Carlos Alberto | admin@macapaluz.local | Admin@123 | Admin |
| Ana Ferreira | ana.ferreira@macapaluz.ap.gov.br | User@123 | Operador |
| João Silva | joao.silva@macapaluz.ap.gov.br | User@123 | Técnico |

---

## Build para Produção

```bash
# Gerar build otimizado
npm run build

# Iniciar servidor de produção
npm start
```

---

## Variáveis de Ambiente

| Variável | Descrição | Obrigatória |
|----------|-----------|-------------|
| `GEMINI_API_KEY` | Chave da API Gemini (Google AI Studio) | Não (AI local como fallback) |
| `APP_URL` | URL pública da aplicação | Não |
| `NODE_ENV` | Ambiente (`development` / `production`) | Não |

---

## Estrutura do Projeto

```
macapaluz/
├── server.ts          # Backend Express + todas as rotas API
├── vite.config.ts     # Configuração do Vite + Tailwind
├── tsconfig.json      # Configuração TypeScript
├── package.json       # Dependências e scripts
├── index.html         # Entry point HTML
├── .env.example       # Template de variáveis de ambiente
├── .gitignore
└── src/
    └── main.tsx       # Entry point React
```

---

## API Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| `GET` | `/api/health` | Status do servidor |
| `POST` | `/api/auth/login` | Autenticação |
| `GET` | `/api/auth/me` | Usuário autenticado |
| `GET` | `/api/auth/users` | Listar usuários |
| `POST` | `/api/auth/register` | Cadastrar usuário |
| `GET` | `/api/dashboard/summary` | Resumo para dashboard |
| `GET` | `/api/pontos-ilp` | Listar pontos ILP |
| `POST` | `/api/pontos-ilp` | Criar/atualizar ponto |
| `GET` | `/api/pontos-ilp/map` | Pontos para mapa |
| `GET` | `/api/ordens-servico` | Listar OS |
| `POST` | `/api/ordens-servico` | Criar OS |
| `POST` | `/api/ordens-servico/:id/status` | Atualizar status OS |
| `GET` | `/api/relatorios` | Listar relatórios |
| `POST` | `/api/relatorios` | Gerar relatório |
| `DELETE` | `/api/relatorios/:id` | Excluir relatório |
| `GET` | `/api/app-cidadao` | Ocorrências mobile |
| `POST` | `/api/app-cidadao` | Webhook mobile |
| `POST` | `/api/app-cidadao/:id/resolver` | Resolver ocorrência |
| `POST` | `/api/gemini/chat` | Chat com AI |
| `GET` | `/api/logs` | Logs de auditoria |

---

## Correções Aplicadas (v1.1.0)

| # | Bug | Correção |
|---|-----|----------|
| 1 | Modelo `gemini-3.5-flash` inexistente | Corrigido para `gemini-2.0-flash` |
| 2 | Arquivos `_env.example`, `_gitignore`, `vite_config.ts` com nomes errados | Renomeados corretamente |
| 3 | Parser de token em `/api/auth/me` quebrava com `userId` contendo hífens | Lógica de extração de ID corrigida |
| 4 | `ultimo_acesso: undefined` no registro de usuário | Inicializado com `new Date().toISOString()` |
| 5 | Geração de ID de OS com `split("-")[1]` — falha para IDs como `OS-2347` | Corrigido para `replace("OS-", "")` |
| 6 | ID de relatório baseado em `length` quebrava após deleções | Corrigido para buscar o maior ID existente |
| 7 | `generateContent` chamado com string em vez de array de `contents` | Corrigido para formato `[{role, parts}]` |
| 8 | `response.text` pode ser `undefined` sem fallback | Adicionado encadeamento com `candidates` como fallback |
| 9 | Sem middleware de erro global no Express | Adicionado handler `(err, req, res, next)` |
| 10 | Sem validação do tipo de lâmpada no POST `/api/pontos-ilp` | Adicionada whitelist de tipos válidos |
