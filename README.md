# VSSystem — Escala Automática Online V0.2.0
Aplicação web independente para planejar escalas, folgas, férias e equipes.
Versão piloto: banco exclusivo da VSSystem criado e migração instalada. Hospedagem online ainda pendente.

## Componentes
- React + TypeScript + Vite, responsivo; identidade VSSystem.
- Motor de escala automática, edição e travamento dos dias, verificações, revisão e publicação, exportações Excel/PDF, cadastro de colaboradores, ausências, horários, parâmetros, análise de caixas e importação CSV.
- Supabase Auth (e-mail confirmado e senha individual); PostgreSQL para persistência.
- Empresa com múltiplas lojas, cada loja com dados independentes. Primeiro titular é administrador geral, capaz de criar lojas e alternar entre elas. Cada usuário local pertence a uma única loja e o administrador dessa loja não acessa outras unidades.
- Administração de acessos pelo cadastro do e-mail de cada integrante; não há senha padrão.
- Controle de permissões no servidor, por empresa e setor; tabelas privadas e RLS deny-by-default. A função autenticada escala_rpc é o único acesso do frontend.
- Transação de gravação por empresa e controle otimista de versão das escalas para concorrência.
- Exportação administrativa JSON. Restauração não é feita pela aplicação.

## 1 — Banco Supabase já configurado
1. O projeto exclusivo **vssystem-escala-online** foi criado na organização Mercado (plano gratuito, São Paulo). Painel: https://supabase.com/dashboard/project/hfrpuiiibstgkxtuwqjm.
2. A migração `supabase/migrations/001_online.sql` já foi aplicada ao projeto novo e vazio: **não é necessário executá-la novamente**. O arquivo permanece no código para ambientes separados e controle de versão.
3. Authentication: habilite login e cadastro por e-mail, mantenha a confirmação do e-mail obrigatória. Em URL Configuration, configure Site URL e Redirect URLs com os endereços finais do seu site (e http://localhost:5173 para desenvolvimento, se necessário). Para produção use SMTP e limites adequados.
4. A URL e a chave publicável do projeto já estão configuradas em `src/lib/publicConfig.ts`. A chave publicável é própria para navegador. Nunca use service_role, secret key ou senha do PostgreSQL no frontend, GitHub ou arquivo público. Para outro ambiente, use `.env.local` com URL e chave publishable.
5. Execute TESTAR_LOCAL.bat ou:
   ```sh
   npm ci
   npm test
   npm run dev
   ```
6. Crie sua conta, confirme o e-mail e crie sua empresa e a primeira loja. O setor Geral e o horário Diurno de exemplo são criados; configure as regras reais antes da primeira escala.
7. Para conceder acesso: o admin geral escolhe ou cria a loja na barra do topo, depois em Usuários > Novo acesso informa e-mail, nome, perfil (Administrador da loja para o admin local) e setor conforme o perfil. A pessoa cria uma conta usando esse e-mail e o confirma; o vínculo é automático. Um usuário não vinculado pode criar um espaço próprio, o que facilita o piloto; para operação comercial, recomenda-se limitar o cadastro e introduzir fluxo de assinatura/convite por proprietário.

## 2 — GitHub e hospedagem online
Crie um repositório público e exclusivo, **vssystem-escala-online**, conforme decisão do proprietário. Envie apenas os arquivos desta pasta (sem node_modules, dist, .env.local, backups ou dados pessoais). Nunca publique dados pessoais ou chaves privilegiadas.
### Opção A: GitHub Pages (somente demonstração permitida e sem dados confidenciais)
A documentação do GitHub não permite usar Pages como hospedagem de SaaS comercial e desaconselha transações confidenciais, incluindo senhas. Para o produto com login e dados reais, prefira a opção B. Referência: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits.
O workflow `.github/workflows/deploy.yml` vem preparado. Verifique se o seu plano permite Pages com a visibilidade escolhida; o plano gratuito em geral requer repositório público. Nenhum cadastro fica no GitHub.
1. Em Settings > Secrets and variables > Actions > Variables, crie:
    - DEPLOY_GITHUB_PAGES = true
    - VITE_SUPABASE_URL
    - VITE_SUPABASE_PUBLISHABLE_KEY
2. Settings > Pages > Build and deployment > Source > GitHub Actions.
3. Em Actions, rode o workflow inicial; após a publicação, use o link que o GitHub informar.
4. Configure esse endereço no Supabase Authentication > URL Configuration. Cada push na main executa testes, build e deploy.
### Opção B (recomendada): GitHub público + hospedagem estática (por exemplo, Cloudflare Pages)
Conecte o repositório a uma hospedagem estática compatível com o uso do produto. Use `npm ci && npm run build`, saída `dist`, Node 24 e utilize a configuração publicável já incluída (ou sobrescreva as duas variáveis de ambiente para outro projeto). Deixe DEPLOY_GITHUB_PAGES sem valor ou false se não for utilizá-lo. O projeto não depende de um servidor próprio.

## 3 — Validação antes de produção
- Teste o cadastro e confirmação de e-mails de empresas diferentes, e um administrador local de uma segunda loja; verifique isolamento, permissões, desativação de acesso e encerramento de sessão.
- Cadastre colaboradores, configure jornada e CCT/ACT aplicável, gere o mês, salve, edite, revise, exporte e publique.
- Abra o mesmo mês em dois navegadores e confirme que uma edição simultânea não sobrescreve outras sem detecção.
- Valide as exportações e os módulos de férias/feriados/compensação em casos reais.
- O motor de planejamento e a verificação de regras são executados no navegador. O banco impede mutações fora do escopo, conflitos de versão e transições inválidas, mas ainda não reexecuta integralmente o motor em cada publicação. Faça revisão humana das escalas e valide os parâmetros de cada categoria. Não é validação jurídica.
- Os valores de jornada e cobertura iniciais são exemplos configuráveis; não representam uma convenção coletiva específica.
- Os acessos do RH são autorizados pela função no banco; o botão de modo edição é proteção adicional na interface, não um fator extra de autorização do banco.
- Ausências podem conter dados pessoais e de saúde. Evite registrar diagnósticos, documentos médicos ou informações além do necessário; aplique políticas de retenção, privacidade e acesso adequadas antes do uso real.
- O backup JSON contém dados pessoais; mantenha protegido. Planeje recuperação administrativa, backup automático, monitoramento e limites do plano.
- A validação automatizada usa PostgreSQL local embarcado com simulador de identidade. Não substitui o teste de autenticação, envio de e-mail e deploy contra o projeto real.

## Estrutura
```
src/                     Aplicação web e motor de escalas
src/lib/api.ts           Operações do banco via Supabase RPC
src/lib/supabase.ts      Integração de autenticação e sessão
supabase/migrations/     SQL de inicialização do projeto
tests/                   Testes locais de autorização e concorrência
.github/workflows/       Publicação de GitHub Pages
public/                  Identidade visual VSSystem
```
