# Casa Elefante — auditoria de performance

Revisão local de 14/12/2026, base Git `0ddcdf2`. Next.js 16.3.4, App Router, TypeScript 5.9.3, Supabase SSR. Sem deploy, commit, mudança de plano, regra remota, alteração de ambiente persistente ou execução de SQL remoto.

## 1. Diagnóstico e atribuição

**A Casa Elefante foi responsável por 99,93% das invocações da equipe no dia medido.** A home concentrou 99,56% das invocações do projeto. A maior oportunidade é interromper a descoberta e a renderização repetida de combinações de filtros por crawlers. O Pix também tinha custo recorrente, mas não explica o volume observado na home.

Fonte primária — Vercel CLI 68.9.0, consultas autenticadas de leitura no escopo da equipe. Projeto confirmado por inspeção de www.casaelefante.com.br. Dia completo de 13/12/2026 UTC, das 00h até 00h de 14/12, incluindo todos os ambientes do projeto. Quando a consulta relativa retornou dois dias, foi isolado o primeiro bucket diário. GB decimais. Apenas as dez primeiras séries de cada divisão por rota foram retornadas. As métricas do painel fornecidas pela equipe abrangem outra janela. Não extrapolar esse dia para a fatura.

| Medida | Resultado |
|---|---:|
| Function Invocations da equipe, soma dos seis projetos retornados | 1.082.194 |
| Function Invocations de casa-elefante | 1.081.448 |
| Requisições do projeto na série request.count | 1.114.332 |
| Execuções do middleware | 1.081.483 |
| Requisições da home classificadas como MISS | 1.076.628 |
| Acessos à home com classificação de cache vazia | 7.457 |
| AI crawler requests no projeto | 1.051.929 |

Não somar middleware e funções como se fossem uma única unidade de cobrança. Não classificar a série vazia como HIT. A divisão por prefetch mostrou 1.084.075 registros com marcador vazio em /, sem evidência de que prefetch seja a causa principal.

| Rota | Invocações | CPU ativa em ms | Fast Origin Transfer em bytes |
|---|---:|---:|---:|
| / | 1.076.697 | 4.059.443 | 38.940.768.247 |
| /index | 1.793 | 5.909 | 3.789.656 |
| /_not-found | 959 | 2.690 | 7.459.738 |
| /produtos/[slug] | 720 | 3.052 | 2.944.588 |
| /login | 393 | 1.070 | — |
| /cadastro | 277 | — | — |
| /carrinho | 269 | — | — |
| /toda-terca-tem | 264 | — | — |
| /api/produtos | 45 | 4.650 | — |
| /toda-terca-tem/[slug] | 28 | — | — |

O traço indica dado omitido, não zero. A home respondeu por 38,94 dos 38,96 GB de origem entre as dez maiores séries. Média do pico de memória de 467 MB em / e 487 MB em /minha-conta. Isso não representa GB-hora provisionados. O Fast Data Transfer foi 17,30 GB em / e 5,03 GB na fonte October. A CLI não expôs a contagem faturável de Observability Events por rota nem memória provisionada em GB-hora de funções nessa consulta. Não foi possível atribuir os US$ 20,01, as 23 horas de CPU ou os 5,37 milhões de eventos mensais ao projeto.

| Agente verificado pela Vercel | Requisições em / | Fast Data Transfer no projeto, todas as rotas |
|---|---:|---:|
| ClaudeBot | 908.919 | 14,266 GB |
| GPTBot | 91.281 | 1,551 GB |
| Amazonbot | 18.854 | 0,454 GB |
| Googlebot | 21.232 | 0,350 GB |
| GoogleOther | 17.022 | 0,323 GB |

Meta-WebIndexer também somou 6,36 GB no projeto, com 5.449 acessos à fonte October. As contagens por agente e rota vêm de request.count agrupado por botName, route e botVerified, valor pass. A CLI recusou botName na métrica de função. Não há associação individual entre cada robô e uma execução. A dimensão requestPath não mostrou a query string. O volume por agente está comprovado. A proporção de URLs com filtros continua desconhecida.

Exemplos de reprodução em uma sessão autenticada. Na consulta por equipe, conferir os projetos retornados e aumentar o limite se necessário.

```sh
npx --yes --package=vercel@68.9.0 vercel metrics vercel.function_invocation.count --all --scope guerrinharjs-projects --group-by projectId --since 2026-12-13T00:00:00Z --until 2026-12-14T00:00:00Z --granularity 1d --json
npx --yes --package=vercel@68.9.0 vercel metrics vercel.request.count --project casa-elefante --scope guerrinharjs-projects --group-by route --group-by botName --group-by botVerified --since 2026-12-13T00:00:00Z --until 2026-12-14T00:00:00Z --granularity 1d --json
```

Para os demais cortes, agrupar por route e usar function_invocation.fot_total_bytes e function_invocation.function_cpu_time_ms com soma, function_invocation.peak_memory_mb com média e request.fdt_total_bytes com soma, sempre com prefixo vercel. Cruzar request.count com cacheResult e route. Os logs consultados não deram uma amostra utilizável de parâmetros.

## 2. Problemas e mudanças

### P0 — rastreamento e custos recorrentes

- **Comprovado** — `components/layout/sidebar.tsx` formava links cumulativos em filterHref, inclusive nas seções recolhidas. Combinações e permutações levavam à mesma rota dinâmica. Os links agora têm nofollow e prefetch desativado. `app/page.tsx` declara a URL canônica da loja. `public/robots.txt` desaconselha filtros, busca, API e administração. Não existia sitemap no repositório. A descoberta de produtos além da primeira página merece acompanhamento e um sitemap público de slugs autorizados se cair.
- **Mitigação limitada** — `proxy.ts` devolve 403 vazio e privado apenas para GET/HEAD de / com filtros conhecidos e identificação de ClaudeBot, GPTBot ou Amazonbot. Não interfere em Googlebot, Bingbot, ações POST, produtos, URLs sem filtros ou webhooks. O nome no User-Agent pode ser falsificado, serve para controlar custo e não para autenticação. Os matchers usam a capitalização convencional. A requisição ainda pode custar execução do proxy. Se os robôs estiverem repetindo a URL limpa, esta regra não resolverá o problema.
- **Comprovado** — `components/checkout/checkout-form.tsx` repetia checkPayment a cada 3 s enquanto pending/unknown, inclusive oculto. Cada consulta lia orders, consultava PagBank e podia agendar trabalho de e-mail. A ramificação de recuperação de 1 s não tinha ativação encontrada. `lib/payment-poll.ts` programa 3, 6, 12, 24, 48 e depois 60 s, com teto de 30 minutos desde o início da espera, uma consulta por vez, pausa em segundo plano e limpeza ao sair. Ao voltar verifica o prazo. Estado terminal encerra. O botão manual permanece. Uma Server Action em voo pode concluir depois da saída, sem novo agendamento. O prazo de polling não altera a validade de 24 horas do QR.
- **Comprovado** — `app/checkout/actions.ts` enviava notification_urls só no cartão. Agora usa a URL configurada também para novos Pix. `app/api/pagbank/webhook/route.ts` mantém assinatura, obtém a ordem no provedor e confere referência, provedor local, ID vinculado, uma cobrança, moeda e centavos para Pix. Se faltar vínculo local, responde 503. A transição condicional de pending em `lib/pagbank-checkout.ts` mantém apenas um vencedor para baixa, frete e confirmação. Consultas pendentes deixam de disparar a fila a cada ciclo. A notificação inicial e o cron diário de e-mails permanecem.
- **Limitação importante** — verificar PAGBANK_WEBHOOK_URL e entrega real em sandbox antes da liberação. Pix antigos ou criados sem URL dependem da consulta manual após 30 min. A rota de reconciliação protegida por CRON_SECRET lê até quatro registros de pagbank_payments. O checkout principal grava orders. O único cron versionado é o de e-mail às 03h UTC. Não presumir cobertura do Pix por esse reconciliador. Nenhum cron novo foi ativado.
- `app/admin/pedidos/page.tsx` interrompe a paginação após erro, serializa e cancela a leitura ao desmontar. A listagem de enviados já tinha trava. `components/admin/admin-infinite-product-list.tsx` cancela leitura obsoleta. `order-shipping-label.tsx` suspende consultas de estado com a aba oculta. As tentativas de autorização fiscal permanecem limitadas a oito, separadas da consulta de status. Não cancelar uma operação de compra já aceita.

### P1 — renderização, cache e banco

| Dados | Política | Invalidação |
|---|---|---|
| Primeira página anônima sem filtros, destaques e Disco da Semana | Data Cache de 300 s, cliente sem sessão, wholesale_only=false | catalog |
| Próximas performances, até seis | 900 s, publicadas, data UTC na consulta | performances |
| Lista pública Toda Terça Tem | 3.600 s, apenas publicadas | performances |
| Busca, filtros, páginas seguintes, produto por slug e listagem personalizada | Consulta por requisição | Dados atuais |
| Pedidos, perfis, atacado, sessão, checkout, administração, frete, cupons | Sem cache público | Dados atuais |

- `lib/public-store.ts` usa apenas a chave publicável, sem persistência ou renovação, com tags no fetch do Next. As chaves são distintas por projeção e parâmetros. Não há cache de HTML personalizado. `lib/auth.ts` usa React cache em getUserAccess por renderização, compartilhando as leituras de perfil e wholesale_applications entre Navbar, home e listagem. O proxy continua obrigatório em /admin e renova sessões com cookie Supabase inclusive fragmentado. Visitantes anônimos comuns não entram no proxy geral. Assets estão excluídos. O layout raiz mantém Navbar de servidor, carrinho e player persistentes. Tornar o HTML estático sem separar sessão e atacado poderia expor dados ou servir uma navegação incorreta.
- `app/admin/cache-actions.ts` verifica perfil da equipe antes de expirar uma tag. Formulários de criação, edição, exclusão e importação chamam a ação após sucesso. Disco da Semana e confirmação de pagamento expiram catalog no servidor. O cache não impede a gravação se a invalidação falhar. Gravações diretas no Supabase ou uma aba fechada entre gravação e ação podem deixar dados antigos até revalidação. Conferir permissões nos fluxos admin e colaborador. Alterações de publicação podem ficar visíveis até a atualização do cache.
- `app/page.tsx` pula duas consultas de destaques quando o carrossel não será exibido. `lib/catalog.ts` centraliza filtros da primeira página e de /api/produtos, com 24 itens, desempate por id, busca com valores delimitados, múltiplos filtros e contagem exata somente para títulos de resultados. Antes a API comparava vários valores como um único texto. `infinite-product-list.tsx` mantém versão, trava, abort, deduplicação e desconexão do observer. A observação pausa em aba oculta. Busca usa debounce de 300 ms e substituição de navegação do App Router. A troca de filtros aborta a paginação anterior. Um render RSC já enviado pode terminar no servidor.
- `SidebarProvider` faz uma leitura compartilhada entre mobile e desktop por montagem. Sem a migration opcional, lê dez campos de todos os registros retornados pela política e pelo limite PostgREST, inclusive nomes para busca local. Continua sujeito ao limite de linhas. Não é a mesma consulta paginada dos cards. A opção SQL na seção 5 evita esse envio integral. As contagens seguem as permissões RLS anteriores.
- `app/api/admin/orders/route.ts` limita colunas ao OrderCard e mantém consultas em lote de itens e produtos. Foram explicitadas projeções também na edição de produto, reconciliação, pagamento e preparação do frete. Detalhe, cupons, newsletter, colaboradores, atacadistas, performances, histórico e conta continuam sujeitos aos limites dos respectivos selects. Algumas listagens internas e a lista de performances continuam sem paginação explícita. Não truncar sem controle de navegação.
- O checkout relê preços, atacado, estoque, cupom e cotação de frete no servidor. A atualização de estoque em finalizePaidOrder lê produtos em lote e grava por item. A mudança de status, a baixa e a atualização do cupom não são uma transação única. Existe risco anterior de concorrência entre compras distintas ou falha parcial. A simulação de duplicidade de webhook não valida atomicidade no banco. Não foi alterado o mecanismo de estoque.

### P2 — transferência, imagens e áudio

- `components/layout/page-header.tsx` repetia a árvore do letreiro no fluxo RSC e no HTML. O componente agora tem fronteira cliente, preserva SSR inicial, 12 linhas, duas sequências de seis títulos, direção, velocidades e atraso. Espaços de indentação repetidos foram retirados das classes do letreiro e dos cards. A lista e o carrossel enviam apenas a primeira imagem utilizada. O detalhe conserva a galeria.
- `app/layout.tsx` carrega seis arquivos WOFF2 derivados dos originais com o mesmo mapa de caracteres e avanços. October era uma coleção TTC de nove faces apesar da extensão ttf. Foi usada a primeira face Regular. Os originais permanecem. Teste Canvas no Chrome comparou os pixels do texto de amostra em cada par, seis iguais. Não é validação visual de todos os dispositivos.
- ProductCard usa lazy loading e decodificação assíncrona, sem consulta individual. Cards, destaques, filtros e performances não antecipam páginas em massa. As capas externas continuam diretas onde já usavam img, evitando introduzir transformações pagas sem medição. Next Image permanece para os usos existentes com remotePatterns restrito ao storage. O arquivo local ttt-1.png tem cerca de 1,2 MB no disco, o que não prova transferência por visita. Não foram baixados originais em lote.
- `audio-player-provider.tsx` já mantinha um único elemento com preload metadata e src só ao selecionar. O progresso agora tem contexto separado dos controles estáveis. `audio-player.tsx` é o consumidor do tempo. A página de detalhe cancela leitura ao trocar slug. A busca da lista de performances usa a URL e filtra localmente, sem refazer a rota. Nenhum handler de MP3 foi encontrado. O navegador acessa audio_url diretamente. Suporte a Range, duração de cache e bytes reais por faixa dependem do host e não foram medidos em produção.

### P3 — observabilidade e manutenção

- `lib/logger.ts` centraliza debug, info, warn e error. Debug é suprimido em produção. Os eventos usam rótulos fixos e uma lista restrita de códigos e status. Não são serializados erros, tokens, corpos, resposta de API, e-mails, dados de cliente ou identificadores de pedidos. A confirmação de pagamento e falhas operacionais continuam registradas. Há menos contexto para correlação. Não reativar dumps de resposta.
- Não foi encontrado SDK duplicado de monitoramento, Realtime contínuo ou loop HTTP entre rotas. A plataforma também observa requests, execução de funções, middleware e outras operações. Reduzir console isoladamente não explica nem elimina os eventos do painel. Os timers de animação, transição, banner e pesquisa não mostraram polling contínuo na home.
- Inventário inicial de 35 páginas, quatro layouts, 15 handlers, nove arquivos com use server e 59 com use client. Além da loja foram examinados auth, conta, carrinho, checkout, pedido, admin, newsletter e integrações. Ações com refresh no login, logout e formulários ocorrem por interação. Planilhas, IA, PDF, NF-e, frete, Resend e reembolsos são caminhos específicos. Não houve carga em produção nem execução real dessas operações. `eslint.config.mjs` exclui saídas geradas e `tailwind.config.ts` usa import do mesmo plugin de animações. Nenhuma dependência de runtime adicionada.

## 3. Medições locais

Build de produção Webpack para os dois lados, Node 23.10.0, servidor Next local, catálogo sintético de 30 itens sem capas, um show, REST interceptado. Base comparativa em cópia temporária de 0ddcdf2. Em cada rota HTTP houve uma leitura inicial e cinco subsequentes. A tabela usa as medianas das cinco subsequentes. Tempo inclui leitura do corpo em localhost. CPU é a soma de user e system de process.cpuUsage no processo de teste, incluindo cliente HTTP, coleta de lixo e mocks. Os bytes são do HTML descomprimido com dados RSC. Uma chamada REST simulada não equivale necessariamente a uma consulta SQL no banco real.

| GET | Tempo ms, antes → depois | CPU ms, antes → depois | REST servidor por leitura, antes → depois | HTML bytes, antes → depois |
|---|---:|---:|---:|---:|
| / | 24 → 18 | 45,57 → 40,94 | 3 → 0 | 688.639 → 187.893 |
| /?genre=Jazz | 21 → 13 | 31,19 → 20,99 | 3 → 1 | 691.312 → 190.618 |
| /produtos/disco-0 | 6 → 6 | 7,50 → 7,10 | 1 → 1 | 42.798 → 42.862 |
| /toda-terca-tem | 14 → 7 | 19,92 → 8,70 | 1 → 0 | 586.480 → 96.947 |

A primeira home do processo custou 248 → 270 ms e 268,64 → 285,96 ms de CPU. Não houve ganho no primeiro acesso desse ensaio. A home nova fez três leituras iniciais, depois zero nas cinco repetições. Toda Terça Tem fez uma inicial e zero nas cinco seguintes. É evidência do Data Cache para as chaves testadas, não uma taxa de HIT da CDN. O volume de chunks em disco via du -sk .next/static/chunks passou de 3.292 para 3.300 KiB, crescimento de 8 KiB. Os seis arquivos de fontes passaram de 2.047.220 para 310.224 bytes, redução de 84,8%.

### Chrome e Playwright

Valores acumulados dentro de uma sessão por versão. O roteamento de teste intercepta tráfego e desativa o cache HTTP normal do navegador. Os bytes vêm de responseBodySize nos eventos concluídos até o ponto de amostragem. Incluem recursos simulados, são sensíveis à ordem dos eventos e não medem transferência faturável. O servidor otimizado já tinha o Data Cache aquecido pelo ensaio HTTP.

| Marco | Requests antes → depois | Bytes observados antes → depois |
|---|---:|---:|
| Abertura da home | 46 → 32 | 1.189.954 → 164.166 |
| Busca após 300 ms | 48 → 34 | 1.260.365 → 193.474 |
| Filtros e rolagem até o último item | 110 → 67 | 2.456.228 → 353.637 |
| Produto, carrinho e abertura do login | 168 → 125 | 5.075.794 → 808.989 |
| Navegação com áudio e mais 120 s | 226 → 168 | 7.567.798 → 2.267.286 |

O contador de consultas do sidebar caiu de duas para uma por montagem. Na busca havia três leituras REST no servidor e agora há uma. A home ociosa por 120 segundos não gerou novas requisições em nenhuma versão. A versão inicial apresentou duas mensagens React 418 após carregar o carrinho. A contagem da barra agora aguarda a hidratação para refletir localStorage. O teste local usa WAV sintético de 135 s, e verifica que o áudio continua após a navegação. O contador avançou até 124,16 s antes e 124,08 s depois, sem novas requisições durante os 120 s nas duas execuções. Não simula o custo de streaming de um MP3 real. No fluxo completo houve 25,7% menos requisições e 70,0% menos bytes observados. A rodada final não registrou o erro 418.

Em nova rodada curta, o teste de login cobriu rejeição e sucesso com perfil de cliente simulado e link para Minha Conta. O teste HTTP confirmou redirecionamento de anônimo em /admin e 403 para ClaudeBot com filtro. Durante a preparação do teste uma porta alternativa encontrou uma URL de áudio já armazenada para outra porta. A validação final usou o mesmo servidor local da fixture. A URL do áudio de teste agora é relativa para evitar dependência da porta. A rolagem passou a aguardar o último card em vez de depender de uma pausa fixa.

### Testes e reprodução

- `node --test tests/store.test.cjs` cobre a consulta paginada, o relógio de polling, ocultação e desmontagem, gravação administrativa do Disco da Semana via RPC simulada, tags e webhook autenticado com fixtures Pix e cartão. Quatro testes passaram, incluindo assinatura inválida, divergência de valor e chamada duplicada.
- `tests/fonts.cjs` testa as seis fontes em Chrome. `tests/performance.cjs` sobe o servidor local e intercepta as dependências. O servidor de teste rejeita métodos diferentes de GET. Os testes de checkout exercitam polling, webhook e transição simulada, sem submeter formulário real, criar pedido, comprar etiqueta, acionar e-mail ou pagar. Não validam integração financeira real, estoque sob concorrência, RLS remota nem uma sessão de administrador real.
- Não havia script de testes ou suíte automatizada identificada no projeto. TypeScript sem erros. ESLint com zero erros e 12 avisos sobre img. Builds de produção Webpack e Turbopack concluídos. O Turbopack precisou de permissão para abrir a porta local. O build final padrão foi executado com as configurações originais do projeto. Os benchmarks usam Webpack para manter a mesma base de comparação.

Exemplo em ambiente temporário de testes, com Google Chrome instalado. A variável de URL da fixture deve ser diferente da URL real para isolar as chaves do Data Cache. Não reutilizar o build de teste para implantação.

```sh
node_modules/.bin/tsc --noEmit
npm run lint
node --test tests/store.test.cjs
(
  export NEXT_PUBLIC_SUPABASE_URL=https://final-fixture.invalid
  export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=public-fixture
  export NODE_ENV=production
  TEST_DEPS=$(mktemp -d)
  npm install --prefix "$TEST_DEPS" playwright-core@1.66.0
  export NODE_PATH="$TEST_DEPS/node_modules"
  npm run build -- --webpack
  MEASURE_HTTP=1 node tests/performance.cjs
  node tests/performance.cjs
  node tests/fonts.cjs
)
```

## 4. Economia potencial

Os três agentes alvo somaram 1.019.054 requisições em /, cerca de 94% das requisições dessa rota. Seja f a fração desses acessos com filtros que de fato deixam de alcançar a função. Não se conhece f. Não atribuir ao código uma economia de 80–95% sem medir o tráfego posterior.

| Recurso | Projeção condicional ou limite de interpretação |
|---|---|
| Invocações | Com uma renderização evitada por requisição, cerca de 1.019.054 × f por dia semelhante. Para f=0,5 seriam 509.527. Para f=0,9 seriam 917.149, aproximadamente 84,8% das invocações do projeto no dia. |
| CPU ativa | Média da home de 3,77 ms por invocação. No segundo cenário, cerca de 0,96 hora de CPU da função por dia comparável, se o custo por acesso for uniforme. Não inclui custo de respostas no proxy. |
| Fast Origin Transfer | Média de 36,17 kB por invocação da home. Mesmo cenário, aproximadamente 33,2 GB brutos evitados por dia. A compressão e o perfil por agente podem alterar o resultado. Não somar novamente a redução do HTML. |
| Fast Data Transfer | Os três agentes somaram 16,27 GB em todas as rotas. Parte continuará existindo. O HTML local da home encolheu 72,7%, mas a compressão de rede é diferente. A fonte October caiu de 1.414.016 para 89.832 bytes. Com o mesmo número de downloads integrais, a redução teórica nessa fonte seria de 93,6%. |
| Supabase | Na fixture, queda de 100% nas leituras do servidor para home aquecida, 67% por busca e 50% no sidebar por montagem. As consultas do checkout, conta e detalhe continuam autoritativas. |
| Pix | Em 30 min pendente e visível, com latência desprezível, até cerca de 600 consultas antes e 33 no teste com relógio simulado, queda de 94,5%. Retomar a aba pode antecipar uma consulta. |
| Memória, eventos e custo | Menos execuções tendem a reduzir tempo de alocação e eventos. Faltam duração faturada por concorrência, categorias e preços efetivos para uma estimativa em GB-hora, eventos ou dólares. O pico de memória não mede esse custo. |

## 5. SQL pendente de aprovação

A migration [20261213000000_catalog_facets.sql](supabase/migrations/20261213000000_catalog_facets.sql) contém a proposta completa de função de leitura. **Não executada**. O código funciona sem ela. A função security invoker agrega dimensões e contagens da seleção em JSON e respeita RLS do chamador. Não retorna nomes, dados de sessão ou preço. Revisar em ambiente autorizado a equivalência das contagens por papel, acentos, estoque zero, valores nulos, custo de agregação e filtros múltiplos. Depois de aprovar e aplicar manualmente, a opção NEXT_PUBLIC_CATALOG_FACETS=true no build ativa a RPC. Sem a opção, continua a leitura compartilhada. Em falha da RPC há fallback. Nenhuma variável foi criada na Vercel.

Os arquivos de migration não constituem o esquema remoto completo. Não houve acesso a pg_indexes, pg_stat_statements nem planos reais. Não incluí criação de índices sem evidência de ausência ou benefício. Candidatos para conferir antes de nova migration incluem products(created_at DESC, id DESC) parcial para stock > 0, order_items(order_id), orders(shipped, created_at DESC), performances(performance_date, id) parcial para published, wholesale_applications(user_id) e pagbank_payments(updated_at) parcial para a fila. Verificar unicidade existente em slug, profiles.id e coupons.code. Só avaliar trigramas para buscas com curinga se a consulta continuar cara após conter os robôs. Consulta de inventário para revisão manual em ambiente autorizado.

```sql
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('products','orders','order_items','performances','profiles',
                    'coupons','wholesale_applications','pagbank_payments')
order by tablename, indexname;
```

## 6. Vercel Firewall e configuração recomendada

Nada foi alterado na conta. Aplicar somente após revisão da equipe.

1. Em Observability, separar produção de preview e criar uma visão de / por botName, botVerified, método, status, cacheResult e hora. Medir a presença de chaves de filtro sem guardar o valor de search, cookies, IPs ou dados pessoais em logs da aplicação.
2. Se disponível no plano, simular no Firewall uma condição restrita a /, GET ou HEAD, filtros de catálogo e os três crawlers identificados. Revisar falsos positivos antes de bloquear na borda. Preservar a home limpa, páginas individuais, os buscadores legítimos, previews de links, autenticação, webhooks e crons. Se o excesso estiver na URL limpa, considerar limite de frequência por agente verificado após medir o pico normal. Não bloquear todo o tráfego de IA por padrão.
3. Verificar custo e disponibilidade de cada regra antes de ativá-la. Evitar limites por usuário que consultem o Supabase. Para repetição anormal em /api/produtos, newsletter ou páginas inexistentes, medir primeiro a taxa por caminho e distinguir navegação de automação. O endpoint de produtos não foi o principal consumidor.
4. A inspeção indicou funções em iad1. Conferir a região do Supabase e latência real antes de alterar região, memória ou configuração de Fluid Compute. Manter proteção de previews e conferir retenção de logs, drains e amostragem já contratada. Não ativar serviços pagos como parte deste ajuste.

## 7. Plano de validação e monitoramento

- Antes da liberação, revisar cache anônimo com sessão de cliente, pendente, atacadista aprovado, colaborador e admin. Conferir preço, exclusividade, estoque, logout, páginas de produto, alteração de destaque e retirada de publicação. Usar exclusivamente ambiente autorizado de homologação e provedores de teste. Verificar áudio real com avanço e retorno, resposta parcial 206 quando suportada e persistência ao navegar.
- Exercitar Pix e cartão no sandbox, especialmente notificação com a aba fechada, duplicata, cancelamento, atraso superior a 30 minutos, falta temporária do vínculo do provedor, expiração, confirmação apenas uma vez, baixa de estoque e cupom. Confirmar a URL de callback já configurada e conferir a fila de e-mails sem destinatários reais. Revisar a reconciliação de orders antes de confiar exclusivamente no webhook.
- Na primeira hora, observar 5xx, 403 por agente, tempo até primeira resposta, volume por minuto, erros de autenticação, consultas Supabase e confirmações pendentes. Qualquer exposição de preço restrito, bloqueio de usuário legítimo ou pedido com baixa duplicada exige interrupção da liberação.
- Em 24 e 72 horas, comparar dias e horários equivalentes por projeto e ambiente. Dividir invocações, CPU, memória GB-hora, FOT, FDT e eventos por mil requisições, separando bots e humanos. Conferir custos do middleware, leituras e escritas no Data Cache, erros por rota e tráfego de Storage. Medir HIT / (HIT + MISS) apenas para respostas elegíveis. Não usar o MISS do HTML personalizado para inferir o cache de dados.
- Após sete dias, revisar a curva de crawl, páginas de produto descobertas, indexação, conversão e contas por serviço. A meta de 80–95% se aplica ao trabalho desnecessário. Se o ganho global ficar abaixo disso, verificar primeiro o peso de URLs limpas e clientes que ignoram robots.txt.

## 8. Rollback

1. Guardar o identificador do deployment anterior e o commit efetivamente liberado. Em regressão, restaurar o deployment anterior conhecido pela equipe pelo painel, sem editar dados de clientes. Não houve publicação nesta auditoria.
2. Se o problema estiver isolado em regra de Firewall criada posteriormente, desativar somente a regra nova. Em divergência de catálogo, expirar apenas catalog ou performances por fluxo administrativo autorizado e conferir uma sessão anônima e outra autenticada.
3. Para a RPC opcional, retirar a opção de build e voltar à consulta compatível. A função pode permanecer inativa. Qualquer remoção SQL exige aprovação separada. A aplicação anterior não depende dela.
4. Preservar tentativas, chaves de idempotência, callbacks, fila e histórico. Conciliar pedidos pendentes com o provedor antes de qualquer reprocessamento. Nunca reenviar uma cobrança ou recriar um frete como parte do rollback. A versão anterior pode ignorar callbacks Pix, portanto acompanhar essas tentativas até resolução.
