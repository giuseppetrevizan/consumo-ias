# consumo-ias

Skill para o [Claude Code](https://code.claude.com) que põe duas IAs para trabalhar juntas e mostra quanto isso rende: o **Claude**, na nuvem, e um **modelo local** no [Ollama](https://ollama.com) (foi feita com o Qwen, em uma placa de vídeo de 10 GB).

Ela faz duas coisas:

1. **Mede sozinha** o que cada IA gasta, em todos os seus computadores, e quanto você economizou usando as duas.
2. **Passa tarefas simples e volumosas** do Claude para o modelo local: resumir, extrair, classificar, traduzir e rascunhar.

> Projeto novo, em uso e aprimoramento. As contas são estimativas, explicadas em [como-calcula.md](references/como-calcula.md).

## Como usar no dia a dia

Você conversa só com o Claude, em português comum:

| Você diz | O que acontece |
|---|---|
| "Pede pro Qwen resumir o `servidor.log`" | O modelo local lê o arquivo; o Claude confere e entrega |
| "Quanto gastei hoje?" ou "me mostra o consumo das IAs" | Aparece o comparativo |
| "Quanto gastou esta conversa?" | O consumo só da sessão atual |

Conversar direto com o modelo local, por exemplo com `ollama run`, também entra na medição, separado da economia.

### Quando cada IA vale mais a pena

| Use o Claude | Use o modelo local |
|---|---|
| Programar, decidir, planejar | Resumir log ou documento com mais de 8 páginas |
| Texto final, jurídico ou de saúde | Extrair nomes, datas e valores de um texto longo |
| Conta que precisa estar certa | Classificar uma lista grande |
| Tarefa curta | Rascunho e tradução para revisar depois |

Em tarefa pequena, conferir a resposta custa mais do que se poupa. A skill mede isso e mostra o prejuízo quando ele acontece.

## O que o relatório mostra

Exemplo com números fictícios:

| | Hoje | 7 dias |
|---|---:|---:|
| **Claude**: tokens novos (lidos e escritos) | 850 mil | 6,2 mi |
| Claude: valor equivalente na API | US$ 9,40 | US$ 71,00 |
| **Qwen**: tokens (lidos e escritos) | 96 mil | 410 mil |
| Qwen: a pedido do Claude | 90 mil (4 tarefas) | 380 mil (17 tarefas) |
| **Economia líquida**: tokens do Claude | **52 mil** | **214 mil** |
| Economia líquida: valor na API | US$ 0,31 | US$ 1,35 |

Mostra também a taxa de acerto do modelo local, a luz gasta pela placa de vídeo, o consumo por modelo, projeto e computador e, com o `ai-usagebar` instalado, a cota do plano, com aviso quando ela vai acabar antes de renovar.

- **Economia líquida** já desconta o que o Claude gastou para pedir, ler e conferir. Só entra tarefa que serviu; a que precisou ser refeita conta como prejuízo.
- **Valor na API** é comparação. Em plano de preço fixo, o ganho é a cota durar mais.

Um resumo aparece no primeiro pedido do dia de cada sessão e no fim de cada resposta em que o modelo local trabalhou.

## Requisitos

- Claude Code e Node.js 20 ou mais novo (testado no 22 e no 24), sem outras dependências
- Ollama com um modelo instalado, no mesmo computador ou em outro
- Para vários computadores: SSH com chave, sem senha. Testado com Linux e Windows 11.

## Instalação

Baixe para a pasta de skills:

```sh
git clone https://github.com/giuseppetrevizan/consumo-ias ~/.claude/skills/consumo-ias
```

**Tudo no mesmo computador:**

```sh
sh ~/.claude/skills/consumo-ias/scripts/consumo instalar --qwen local --modelo NOME
```

No Windows, pelo PowerShell:

```powershell
node "$HOME\.claude\skills\consumo-ias\scripts\consumo.mjs" instalar --qwen local --modelo NOME --tarefa-agendada
```

`NOME` é o que aparece em `ollama list`.

**Modelo em outro computador:** instale nele como acima e, no computador de onde você trabalha, rode:

```sh
sh ~/.claude/skills/consumo-ias/scripts/consumo instalar --maquina notebook --qwen ssh:pc:windows --modelo NOME --trocar pc:windows
```

`pc` é o nome da máquina no seu `~/.ssh/config`. Se ela for Linux ou Mac, escreva sem `:windows`.

| Opção | Para que serve |
|---|---|
| `--contexto N` | Contexto do modelo no Ollama (padrão 16384) |
| `--watts N`, `--tarifa N` | Potência da placa trabalhando e preço do kWh |
| `--claude-desde AAAA-MM-DD` | Ignora registros antigos. Use se copiou a pasta `~/.claude` de outro computador, para não contar em dobro |
| `--tarefa-agendada` | Windows: coleta a cada 30 minutos, mesmo sem o Claude aberto |

O instalador guarda uma cópia do `settings.json`, acrescenta os ganchos e não mexe nos que já existem.

**Desligar:** `consumo desinstalar`. **Atualizar os outros computadores:** `consumo distribuir`. (`consumo` é o programa em `scripts/`, chamado como nos exemplos acima.)

## Privacidade

- Lê registros que já existem no computador e guarda **só números** e o nome da pasta do projeto, em `~/.claude/state/consumo-ias`. Nenhum texto de conversa é gravado.
- Os totais e as tarefas do modelo local só trafegam por SSH, entre os seus computadores.
- Consultas externas: a cotação do dólar, no Banco Central, e a cota do plano, feita pelo `ai-usagebar` se você o tiver instalado.

## Limites

- O uso do Claude no site e no celular não aparece, porque não deixa registro no computador.
- Conversas sincronizadas entre computadores (Syncthing, por exemplo) seriam contadas em dobro.
- Preço de modelo novo precisa ser acrescentado em `references/precos.json`. O relatório avisa quando falta.

## Testes

```sh
node --test scripts/testes.mjs
```

## Licença

[GPL-3.0](LICENSE). Projeto independente, sem ligação com a Anthropic, a Alibaba ou o Ollama.
