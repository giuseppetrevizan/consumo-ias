# Como cada número é calculado

## De onde vêm os dados

| Dado | Fonte |
|---|---|
| Tokens do Claude | registros que o Claude Code grava em `~/.claude/projects` (inclui subagentes) |
| Tokens do Qwen | log do Ollama (`server.log`), que anota todo uso, inclusive conversa direta no Terminal |
| Tarefas passadas do Claude ao Qwen | anotadas pelo comando `consumo perguntar` |
| Cota do plano | programa `ai-usagebar`, se estiver instalado |
| Dólar | Banco Central do Brasil, uma vez por dia |

A mesma resposta do Claude aparece várias vezes nos registros. Ela é contada uma vez só, pelo identificador, com o maior valor de saída.

## Tokens novos e relidos

- **Novos**: entrada, gravação no cache e saída. É o trabalho de verdade.
- **Relidos do cache**: o histórico da conversa, relido a cada resposta. O volume é enorme, mas custa uma fração do preço.

## Valor na API

Tokens de cada tipo vezes o preço oficial de cada modelo, em `references/precos.json`. Quem tem plano de preço fixo não paga isso: serve para comparar.

## Economia líquida de uma tarefa

```
evitado = material (como leitura) + resposta (como escrita, só quando ela é o produto)
gasto   = pedido escrito pelo Claude + leitura da resposta + conferência
líquido = evitado - gasto
```

- Tarefa `aproveitada`: soma o líquido. Tarefa `refeita`: o evitado é zero e o gasto desconta. Sem nota: fica em "A confirmar", fora do total. Marcada como `--teste`: fora de tudo.
- A conferência é medida: tudo o que o Claude gastou entre a resposta do Qwen e a nota, ou até o próximo pedido do usuário. Em valor, inclui reler a conversa a cada passo. Por isso uma tarefa pequena pode poupar tokens novos e ainda assim custar mais.
- A resposta conta como produto em extrair, classificar, rascunhar e traduzir. Em resumir, não: o Claude só teria lido.
- A leitura evitada para em 25 mil tokens por tarefa, porque o Claude não leria mais que isso de uma vez.
- O modelo usado na conta é o da sessão que pediu.

## O que é estimativa

- **Tokens do material no Claude**: caracteres divididos por 2,3, média medida em respostas do Claude em português. Log e código dão mais tokens por caractere, então a conta fica para menos.
- **Tokens de conversas diretas com o Qwen**: convertidos pela razão entre os dois tokenizadores (3,2 e 2,3 caracteres por token).
- **Quanto a economia vale em % da cota**: valor de API da semana dividido pela % usada. A regra da cota não é pública.
- **Luz**: tempo de trabalho vezes `placa_watts`, só da placa de vídeo, com a `tarifa_kwh` da configuração.

## O que fica de fora

- Uso do Claude no site e no celular, que não deixa registro no computador. Ele conta na cota.
- A economia de não reler o material nas respostas seguintes, que seria a favor do Qwen.
- Sem o Qwen, o Claude talvez usasse uma busca em vez de ler tudo. Nesse caso a economia real é menor.
