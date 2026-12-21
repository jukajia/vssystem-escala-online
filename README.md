# VSSystem — Escala Automática Online V0.3.0
Aplicação web independente para planejar escalas, folgas, férias e equipes.
Versão piloto: banco exclusivo da VSSystem criado e migração instalada. Aplicação piloto publicada no Cloudflare Workers: https://vssystem-escala-online.vssystem-jukajia.workers.dev/.

## Componentes
- React + TypeScript + Vite, responsivo; identidade VSSystem.
- Motor de escala automática, edição e travamento dos dias, verificações, revisão e publicação, exportações Excel/PDF, cadastro de colaboradores, ausências, horários, parâmetros, análise de caixas e importação CSV.
- Supabase Auth (e-mail confirmado e senha individual); PostgreSQL para persistência.
- Empresa com múltiplas lojas, cada loja com dados independentes. Primeiro titular é administrador geral, capaz de criar lojas e alternar entre elas. Cada usuário local pertence a uma única loja e o administrador dessa loja não acessa outras unidades.
- Administração de acessos pelo cadastro do e-mail de cada integrante; não há senha padrão.
- Cadastro central de setores para o administrador geral: selecione uma ou várias unidades, preservando os IDs dos setores existentes. Vínculos são aditivos; a exclusão não é realizada por esse fluxo.
- Gestão de acessos com cargo, perfil, unidade, setor e situação. O admin geral consulta todas as lojas; RH e admin local gerenciam apenas sua unidade. O RH pode atribuir apenas gerente, subgerente e encarregado. E-mail e unidade de um vínculo existente permanecem fixos.
- Controle de permissões no servidor, por empresa e setor; tabelas privadas e RLS deny-by-default. A função autenticada escala_rpc é o único acesso do frontend.
- Transação de gravação por empresa e controle otimista de versão das escalas para concorrência.
- Exportação administrativa JSON. Restauração não é feita pela aplicação.

## 1 — Banco Supabase já configurado
1. O projeto exclusivo **vssystem-escala-online** foi criado em um plano gratuito, região São Paulo. Painel: https://supabase.com/dashboard/project/hfrpuiiibstgkxtuwqjm.
2. A migração `supabase/migrations/20261219144523_vssystem_escala_multi_company_multi_store.sql` já foi aplicada ao projeto novo e vazio: **não é necessário executá-la novamente**. O arquivo permanece no código para ambientes separados e controle de versão.
3. Authentication: habilite login e cadastro por e-mail, mantenha a confirmação do e-mail obrigatória. Em URL Configuration, configure Site URL e Redirect URLs com https://vssystem-escala-online.vssystem-jukajia.workers.dev/ (e http://localhost:5173 para desenvolvimento, se necessário). Para produção use SMTP e limites adequados.
4. A URL e a chave publicável do projeto já estão configuradas em `src/lib/publicConfig.ts`. A chave publicável é própria para navegador. Nunca use service_role, secret key ou senha do PostgreSQL no frontend, GitHub ou arquivo público. Para outro ambiente, use `.env.local` com URL e chave publishable.
5. Execute TESTAR_LOCAL.bat ou:
   ```sh
   npm ci
   npm test
   npm run dev
   ```
6. Crie sua conta, confirme o e-mail e crie sua empresa e a primeira loja. O setor Geral e o horário Diurno de exemplo são criados; configure as regras reais antes da primeira escala.
7. Para conceder acesso: o admin geral escolhe ou cria a loja na barra do topo, depois em Usuários > Novo acesso informa e-mail, nome, perfil (Administrador da loja para o admin local) e setor conforme o perfil. A pessoa cria uma conta usando esse e-mail e o confirma; o vínculo é automático. Um usuário não vinculado pode criar um espaço próprio, o que facilita o piloto; para operação comercial, recomenda-se limitar o cadastro e introduzir fluxo de assinatura/convite por proprietário.

A migração incremental `20261219195220_company_sectors_and_user_management.sql` já foi aplicada: não reexecute em produção.

## 2 — GitHub e hospedagem online
- Repositório de código público: https://github.com/jukajia/vssystem-escala-online.
- Aplicação: https://vssystem-escala-online.vssystem-jukajia.workers.dev/.
- Hospedagem de arquivos estáticos no Cloudflare Workers, autenticação e dados privados no Supabase.
- Instalação e verificação: `npm ci && npm test && npm run build` (Node 24); saída `dist`.
- A migração inicial contém o mesmo identificador de versão registrado no banco de produção. Não execute novamente a migração já registrada. Futuras alterações de esquema devem ser migradas separadamente e revisadas antes de chegar à main.
- Para automatizar publicações, conecte o repositório na configuração de Builds do Worker existente, selecione main e configure o comando de build acima e o comando de deploy `npx --yes cf@1.2.0 deploy ./dist` (Cloudflare CLI). Confirme que as publicações terminam com sucesso antes de considerar a automação operacional.
- Não publique dados pessoais, backups, node_modules, dist, .env.local ou chaves privadas no repositório. 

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
.github/workflows/       Verificação automatizada
public/                  Identidade visual VSSystem
```

## V0.3.1 — Acessibilidade visual (em validação)
- Meu perfil: cinco paletas, alto contraste, símbolos, pré-visualização e restauração.
- A preferência se aplica à conta autenticada em todas as unidades, sem alterar os cadastros, as cores da empresa ou os dados da escala. As siglas permanecem mesmo com símbolos desabilitados. Os modos são preferências visuais, não diagnóstico médico.
- A nova tabela contém somente UUID e três preferências de interface, com RLS isolada pelo UUID de Supabase Auth. Não há alteração no RPC empresarial.
- A migração incremental `20261220235000_visual_preferences.sql` deve ser aplicada **primeiro em ambiente isolado**, depois em produção após homologação e antes do frontend V0.3.1. Não reexecute migrações antigas. Sem a tabela, o sistema continua abrindo normalmente; apenas a sincronização do perfil fica indisponível.
- Validação local: `npm ci && npm test && npm run build`. Testes incluem contraste de texto dos códigos (WCAG 2.2 1.4.3), normalização e isolamento RLS via PostgreSQL embarcado.
- Testes de navegador: `npx playwright install chromium && npm run test:browser`. Usam Supabase simulado e bloqueiam o projeto real. Axe verifica a seção de preferências nos cinco modos; não é certificação WCAG de toda a aplicação.
- Homologação: testar a migração e o aplicativo em ambiente de teste, confirmar sincronização em dois dispositivos e entre usuários; rever contraste e navegação por teclado com usuários reais, telas de escala, dashboard, formulários e modais; verificar leitores de tela e simulações de deficiência de visão de cores. Só então publicar pelo Worker existente. Rollback do frontend: restaurar V0.3.0; a tabela incremental pode permanecer sem uso.
