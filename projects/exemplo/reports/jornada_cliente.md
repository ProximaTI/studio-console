# Jornada do cliente entre serviços

> **De cada 10 retornos de cliente, 8 trocam de serviço. O Corte, serviço mais feito
> da rede, é o maior ponto de partida das trocas — e a troca mais comum é Corte →
> Manicure.**

Exemplo de referência do **grafo de relações** (`<RelationGraph>`) gerado pelo estilo
`graph.network`: duas dimensões na ordem ORIGEM · DESTINO e uma métrica de peso. Os
atributos de cada nó — família (cor), atendimentos (tamanho) e descrição (painel) —
são declarados uma vez no catálogo, em `node:` (`semantic/jornada.yaml`). O SQL livre
que encadeia as visitas mora na view `sources/jornada_servicos.sql`; o bloco da
página sai do compilador.

> Para mudar este relatório, edite o contrato abaixo e rode o build.

```studio-report
name: jornada_cliente
version: 1
title: Jornada do cliente entre serviços
purpose: Mostrar para qual serviço o cliente vai na visita seguinte — o exemplo de
  referência da rede de relações (estilo graph.network) sobre um catálogo.
audience: Sócios e gerentes das unidades
visibility: public
catalog: jornada
globalParams: []
pages:
  - path: jornada.md
    title: De cada 10 retornos, 8 trocam de serviço — e o Corte é o maior ponto de partida
    purpose: Para qual serviço o mesmo cliente vai na visita seguinte, em qualquer unidade.
    prose: |
      **Como ler.** Cada seta vai do serviço de uma visita para o serviço da visita
      seguinte do mesmo cliente. Tamanho do nó = atendimentos do serviço; espessura da
      seta = quantas vezes a troca aconteceu; cor = família (Cabelo, Unhas, Barba).
      **Clique num serviço** para isolar as trocas dele; o painel mostra os números e
      quanto o serviço é repetido.

      **Observado.** Os 390 clientes com mais de uma visita somam 948 retornos; em 769
      (81%) o serviço seguinte é outro. Dessas 769 trocas, 180 (23%) começam num Corte,
      o serviço mais feito da rede (345 de 1.338 atendimentos, 26%). As trocas mais
      comuns são Corte → Manicure (49), Escova → Corte (47) e Corte → Coloração (43).

      **Hipótese.** Nesta rede fictícia, cada serviço manda trocas para os outros mais
      ou menos na proporção do volume deles: nenhuma ligação se destaca muito acima do
      esperado.

      **Implicação.** Num dado real, o que pede ação é a troca muito acima do volume — um
      serviço que "puxa" outro sugere pacote ou agenda casada entre os dois.
    blocks:
      - id: jornada_grafo
        title: Do Corte saem 180 das 769 trocas de serviço; a mais comum é Corte → Manicure (49)
        metrics: [retornos]
        dims:
          - { dim: origem }
          - { dim: destino }
        filters: []
        style: graph.network
      - id: jornada_ligacoes
        title: Todas as trocas de serviço, da mais frequente para a menos
        metrics: [retornos]
        dims:
          - { dim: origem }
          - { dim: destino }
        filters: []
        style: tabular
        table: { search: true, rows: 15 }
warnings:
  - "Dados fictícios: a rede de salões do projeto de exemplo."
  - "Repetir o mesmo serviço não aparece como seta — está na descrição de cada serviço
    (clique no nó): 179 dos 948 retornos."
  - "A visita seguinte pode ser em qualquer unidade. O nome do cliente só encadeia as
    visitas dentro da view; a página recebe apenas contagens por serviço."
```
