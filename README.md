# Criador de Grupos por Região (WhatsApp)

Robô que conecta a um WhatsApp via **QR Code**, importa uma planilha de condutores e **cria
grupos automaticamente por região**, adicionando cada condutor ao grupo da sua região.
A região é **derivada do DDD** do telefone.

- Nome do grupo: `Oferta de Cargas {região}`
- Descrição: `Grupo destinado a oferta de cargas na região {região}`
- Interface web local, tema **Sophisticated Dark**.

## Requisitos

- **Node.js 18+** (https://nodejs.org). Se o Node não estiver instalado, o `start.bat` usa
  automaticamente uma cópia portátil em `%LOCALAPPDATA%\node-portable`.

## Modo fácil (recomendado)

Dê **duplo-clique em `start.bat`**. Ele instala as dependências na primeira vez, abre o
navegador em http://localhost:3000 e mantém o robô rodando (feche a janela para encerrar).

## Modo manual (linha de comando)

```powershell
cd "C:\Users\Ian\Documents\PROJETOS\Criador de Grupos Região"
npm install
npm start
```

Abra **http://localhost:3000** no navegador e siga os passos:

1. **Conectar WhatsApp** — clique em *Conectar* e escaneie o QR Code com o app do celular
   (WhatsApp → Aparelhos conectados → Conectar aparelho). A sessão fica salva em `auth/`,
   então não é preciso escanear toda vez.
2. **Importar planilha** — arraste o `.xlsx`/`.csv`. Veja `modelo-planilha.csv` como exemplo.
3. **Configurar agrupamento** — escolha o modo e o delay entre grupos. Use *Pré-visualizar*
   para ver quantos grupos e contatos cairão em cada região.
4. **Executar** — clique em *Iniciar criação* e acompanhe o log em tempo real.

## Planilha

Colunas aceitas (cabeçalhos flexíveis, com ou sem acento):

| Coluna  | Descrição                                  | Obrigatória |
|---------|--------------------------------------------|-------------|
| nome    | Nome do condutor                           | recomendada |
| numero  | Telefone/WhatsApp (qualquer formato)       | **sim**     |
| cavalo  | Placa do cavalo (caminhão)                 | não         |
| carreta | Placa da carreta (reboque)                 | não         |
| regiao  | Região manual (usada só como *fallback*)   | não         |

## Modos de agrupamento

A região **sempre** vem do DDD. O modo define como agrupar e o nome do grupo:

- **Por Estado (UF)** — DDDs do mesmo estado caem no mesmo grupo. Ex.: `11` e `19` → *São Paulo*.
- **Por Macrorregião** — Norte / Nordeste / Centro-Oeste / Sudeste / Sul.
- **Por Área do DDD** — um grupo por DDD. Ex.: `11` → *Grande São Paulo*, `19` → *Campinas*.
- **Por Base de Origem** — escolha bases/hubs específicos numa busca com seleção múltipla
  (pesquise por nome, cidade ou UF). Todas as bases selecionadas viram **um único grupo**,
  cujo nome junta as **cidades-chave** das bases com ` | ` (cidades repetidas são unidas).
  Ex.: selecionar Fortaleza e Juazeiro do Norte → *Oferta de Cargas Fortaleza | Juazeiro do Norte*.
  Entram nesse grupo todos os condutores cujo DDD pertença a uma UF de base selecionada; os
  demais ficam de fora (relatório).
  O nome é limitado a 100 caracteres (limite do WhatsApp) — se passar, é encurtado com `…`.

### Grupos já existentes

Antes de criar, o robô consulta os grupos que a conta já participa. Se já existir um grupo com
o mesmo nome, ele **não cria outro**: apenas adiciona os condutores ao grupo existente. Quem já
estiver no grupo é reportado como *"já está no grupo"*. O delay entre grupos só se aplica à
**criação** de grupos novos (ao reutilizar, não há espera).

Nos modos por DDD, se o número não tiver um DDD válido, usa-se o valor da coluna `regiao` da planilha (*fallback*).
Sem nenhum dos dois, o contato fica como "Não identificado" e **não** entra em grupo (só no relatório).

## Delays

- **Entre criação de grupos:** configurável na tela (padrão 8s) — reduz risco de bloqueio.
- **Adição de membros dentro do grupo:** imediata, sem delay (conforme solicitado).

## Relatórios

Ao final, são gerados em `data/`:
- `relatorio-<data>.json` — detalhes completos (grupos, membros com placas, falhas).
- `relatorio-<data>.xlsx` — planilha amigável com membros por grupo + números que não estão no WhatsApp.

## Observações importantes

- **Placas (cavalo/carreta):** o WhatsApp não armazena campos por membro; elas ficam registradas
  apenas nos relatórios.
- **Anti-bloqueio:** criar muitos grupos e adicionar muita gente em pouco tempo pode levar a
  bloqueio do número pelo WhatsApp. Use delays e lotes moderados. Use por sua conta e risco,
  preferencialmente com um número dedicado.
- **Privacidade:** alguns contatos têm configuração que impede serem adicionados a grupos por
  desconhecidos — eles aparecem como falha no relatório (precisam entrar por link de convite).

## Estrutura

```
server.js            Servidor Express + Socket.io + orquestração
src/whatsapp.js      Conexão Baileys, QR, criação de grupos, adição de membros
src/spreadsheet.js   Leitura e validação da planilha
src/regions.js       Mapeamento DDD → estado/macrorregião/área
src/grouping.js      Agrupamento por região (com fallback)
src/phone.js         Normalização de números BR
public/              Interface (tema Sophisticated Dark)
```
# Losung-Group
