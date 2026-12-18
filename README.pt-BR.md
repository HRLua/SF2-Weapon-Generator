# Shadow Forge — Workshop de Mods para Project Eclipse

> 🌐 **Idioma / Language:** [English](README.md) · **Português (Brasil)**

O **Shadow Forge** é um workshop 3D no navegador com conversor `.OBJ → .XML`, editor de hitboxes (`Attack Edges`) e empacotador `.zip` feito para o **Project Eclipse** (*Shadow Fight 2*). Ele elimina a edição manual de coordenadas XML substituindo por alinhamento visual estilo Blender, rigging automático e validação do mod antes de exportar.

---

## Índice

1. [Sobre o Shadow Forge (O que faz e algoritmos)](#sobre-o-shadow-forge)
2. [Antes de tudo (Biblioteca e limitações atuais)](#antes-de-tudo)
3. [Passo a passo: Fazendo sua primeira arma](#passo-a-passo-fazendo-sua-primeira-arma)
4. [Atalhos e controles 3D estilo Blender](#controles-3d-estilo-blender)
5. [Execução local ou HTML portátil offline](#execucao-local-ou-html-portatil)

---

## Sobre o Shadow Forge

Os modelos do Project Eclipse não são malhas estáticas comuns — são cenas XML baseadas em física (`<Scene>`). Cada vértice é um **`MacroNode`** preso a quatro nós não coplanares do esqueleto por **Combinações Lineares de Coordenadas (`LCC1`–`LCC4`)**, ligados por arestas (**`Edge`**), triângulos visuais (**`Triangle`**) e linhas de dano (**`AttackEdge`**).

### Algoritmos utilizados

- **Solver Afim 4×4 de `LCC` (`solve4x4` via Eliminação Gaussiana):** Para cada vértice da malha, o Shadow Forge monta um tetraedro de 4 âncoras do `skeleton.xml` (como `Weapon-Node1_1..4_1` em armas, ou ossos da cabeça/corpo em elmos e armaduras) e resolve o sistema linear 4×4 exato para obter os pesos `LCC1..LCC4` (`Σ LCC_i = 1`). Ao mover um vértice ou uma `AttackEdge` depois, os `LCC` são recalculados automaticamente sem quebrar a animação no jogo.
- **Alinhamento por PCA + Base Ortogonal de Gram-Schmidt:** Ao converter um `.OBJ` do Blender com **Ajuste automático à mão**, o algoritmo calcula a matriz de covariância (PCA) da malha para detectar o eixo principal da lâmina, distingue cabo e ponta (ajustável por **Inverter ponta** ou **Marcar vértice do cabo**) e alinha automaticamente escala e rotação à mão do lutador.
- **Rotação Local vs. Global e Transformação 3D:** Permite girar no eixo **Local** da arma alinhada (`Roll` no fio, `Pitch` inclinação, `Yaw` lateral) ou no espaço **Global** (`X / Y / Z`), além de arrastar em 3D com **Mover 3D (`G`)** e digitar valores negativos ou decimais com micro-passos.
- **Auto-skinning e Armas Articuladas/Segmentadas:** Suporta divisão automática ou manual por partes (`o` / `g` do `.OBJ` ou múltiplos arquivos `.obj`) para armas articuladas, elmos (`NNeck → NTop`) e armaduras (vinculação por parte ou auto-skinning pelo osso mais próximo).
- **Auditoria e Empacotamento `.ZIP`:** Gera `mod.toml`, `weapons/weapons.json`, `assets/models/*.xml` e ícones (`assets/textures/*.png`), checando erros críticos antes de gerar o `.zip`.

---

## Antes de tudo

> **Dica:** Você pode baixar o projeto inteiro para rodar com Node.js ou baixar apenas o arquivo HTML único offline: [`public/shadow_forge_portable.html`](public/shadow_forge_portable.html).

### 1. Coloque suas bibliotecas XML (obrigatório na 1ª vez)

O Shadow Forge roda localmente no navegador e não distribui arquivos protegidos do jogo. Antes de converter sua primeira arma, separe da sua pasta do **Gymnast / Project Eclipse**:

1. **`Shadow Fight 2 Assets`** — Necessário para obter os **`.xml`** originais do jogo base e os arquivos do Gymnast.
   - **Baixe aqui:** [Gymnast Tool Suite — Download Shadow Fight 2 Assets](https://github.com/FlipThoseTitle/Gymnast-Tool-Suite/wiki/Installation)
2. **`skeleton.xml`** — Obrigatório para o conversor saber onde ficam os nós `Weapon-Node1..4` e os ossos do corpo.
3. **XMLs de referência (altamente recomendado)** — Armas, elmos ou armaduras originais (`weapon_katana.xml`, etc.) usados como **guia visual 3D** no viewport e referência de subtipo/física.

Após importar na aba **Biblioteca**, tudo fica salvo no `IndexedDB` do navegador. Você também pode clicar em **Exportar HTML já com Biblioteca** para gerar um arquivo `.html` único já com seu `skeleton.xml` e referências embutidos.

![Configuração da Biblioteca Gymnast](docs/screenshots/01_library_setup.png)

### 2. Limitações atuais do Forge

- **Moves e Animações continuam no Gymnast:** O Shadow Forge gera e ajusta os `.xml` dos itens (`MacroNode`, `Edge`, `Triangle`, `AttackEdge`), dados da loja e o `.zip` final. Movimentos (`moves`) e animações de combate ainda precisam ser editados pelo **Gymnast Tool Suite**.
- **Sem texturas UV / `.MTL` nos modelos 3D:** Os modelos do Project Eclipse renderizam triângulos (`Figure`) sem mapeamento UV; o `.PNG` importado no Forge é usado apenas como **ícone da arma na loja**.
- **Elmos e Armaduras não vão em `weapons.json`:** A loja de armas (`weapons.json`) aceita apenas armas. Ao converter um **Elmo** ou **Armadura**, use o botão **Salvar no .ZIP (`assets/models/...`)** (ou baixe o `.xml`) e registre-o no script `sf2.items` do seu mod.
- **Armas articuladas e armaduras complexas:** Separe as partes móveis no Blender com objetos/grupos (`o` / `g`) ou importe múltiplos `.obj` para vincular cada segmento ao seu osso ou grupo de âncoras do XML de referência.

---

## Passo a passo: Fazendo sua primeira arma

### Passo 1 — Configurar o `skeleton.xml` e as Referências na Biblioteca

1. Acesse a aba **Biblioteca**.
2. Clique em **Selecionar pasta de XMLs** (para carregar sua pasta do Gymnast inteira) ou em **Adicionar XML(s)** para selecionar arquivos avulsos.
3. Confirme que o cartão **Skeleton padrão** exibe `skeleton.xml` em verde e que os arquivos de referência aparecem na lista pesquisável logo abaixo.

*(Veja o print na seção [Antes de tudo](#antes-de-tudo) acima.)*

---

### Passo 2 — Carregar o `.OBJ` no Conversor OBJ → XML

1. Abra a aba **Conversor OBJ**.
2. Selecione o modo **Arma Rígida** (ou **Arma Articulada**, **Elmo / Capacete**, **Armadura**).
3. Defina o **ID / Prefixo dos nós XML** (ex.: `shadow_katana`).
4. Clique em **Selecionar .OBJ** e carregue seu modelo exportado do Blender.
   - Se a arma aparecer deitada, ajuste **Eixo vertical do Blender** (`Y para cima` ou `Z para cima`).
5. *(Opcional recomendado)* Em **XML de Referência**, pesquise e escolha uma arma semelhante (ex.: `weapon_katana`) para comparar posição e comprimento direto no 3D.

![Arquivos e Referência no Conversor OBJ](docs/screenshots/02_obj_converter_files.png)

---

### Passo 3 — Alinhar no 3D e traçar as Attack Edges (Hitbox)

Desça até o viewport 3D com o painel **Posição, escala e eixo** embutido à direita:

1. Ligue **Grid**, **Esqueleto**, **Ref. 3D** e **Eixos** na barra superior do viewport para visualizar a arma na mão do boneco junto da referência.
2. Ajuste pelo painel direito (`N` oculta/mostra o painel):
   - Use **Posição de precisão (`X / Y / Z`)** com os botões `-10`, `-1`, `-0.2`, `+0.2`, `+1`, `+10`, ou ative **Mover 3D** (tecla `G`) para arrastar a arma direto na cena (`Shift` = micro-ajuste).
   - Use **Rotação de precisão (°)** em modo **Local** (`Roll / Pitch / Yaw`) ou **Global** (`X / Y / Z`), ou o botão **Girar 3D** para girar arrastando no 3D.
   - Se precisar travar a origem exatamente no cabo, clique em **Marcar vértice do cabo** e clique no vértice desejado na malha.
3. **Desenhe as Attack Edges (obrigatório para causar dano):**
   - Clique em **Desenhar Attack Edges**, clique em pares de vértices ao longo do fio da lâmina (ex.: guarda → meio → ponta) e finalize em **Concluir Attack Edges** (ou anexe um `.obj` de linhas em **OBJ de linhas**).
4. Quando o status ficar verde (`XML gerado com sucesso ...`), clique em **Criar nova arma no mod**.

![Alinhamento 3D, Painel de Precisão e Attack Edges](docs/screenshots/03_obj_3d_align.png)

---

### Passo 4 — Conferir as Hitboxes na aba Modelo 3D

Ao criar a arma, ela abre automaticamente na aba **Modelo 3D**:

- Confira se as linhas laranjas (**Attack Edges** `A` → `B`) acompanham a lâmina corretamente sobre a grid 3D.
- Clique em qualquer Attack Edge no 3D ou no **Inspetor de Attack Edges** à direita para ajustar manualmente as coordenadas `X / Y / Z` de **Ponto A** / **Ponto B**, `Radius`, `Margin` e `Force`, clicando em **Aplicar coordenadas (Recalcular LCC)** em seguida.

![Editor Modelo 3D e Inspetor de Attack Edges](docs/screenshots/04_model3d_editor.png)

---

### Passo 5 — Configurar Loja, Subtipo e Ícone

1. Vá para a aba **Armas & Loja**.
2. Preencha o **Nome na Loja** (`Shadow Katana`), **Subtipo oficial (moveset)** (`Katana`, `Knives`, `TwoHanded`, etc.), **Nível na Loja** (use `1` para testar logo no início do jogo), **Preço**, **Moeda** e **Dano** (opcional).
3. Clique em **Escolher PNG** para anexar o ícone da loja (`assets/textures/<id>_icon.png`).
4. Verifique no quadro **Status do Modelo 3D** se está tudo verde e sincronizado.

![Configuração da Arma e Loja](docs/screenshots/05_weapons_shop.png)

---

### Passo 6 — Verificar o Diagnóstico e Exportar o `.ZIP`

1. Na barra lateral esquerda, em **Identidade do Pacote**, ajuste o **ID do Mod**, **Nome** e **Versão**.
2. Abra a aba **Diagnóstico** e garanta que **Erros críticos = 0**.
3. Clique em **Exportar Mod (.zip)** no canto superior direito para baixar seu mod pronto para o Project Eclipse!

![Diagnóstico Validado e Pronto para Exportar](docs/screenshots/06_diagnostics_export.png)

---

## Controles 3D estilo Blender

| Comando / Atalho | Ação |
| :--- | :--- |
| **Botão do Meio** (ou Esquerdo no modo *Câmera*) | Orbitar câmera 3D |
| **`Shift` + Meio** ou **Botão Direito** | Mover câmera (Pan) |
| **Roda do Mouse** ou **`Ctrl` + Meio** | Zoom |
| **`1` / `3` / `7`** | Vistas Frente / Lado / Topo |
| **`5`** | Alternar Perspectiva / Ortográfica |
| **`.` / `Home`** | Resetar câmera |
| **`G`** | Ativar **Mover 3D** (`Shift` enquanto arrasta = micro-ajuste) |
| **`N`** | Abrir / fechar o painel de Posição e Rotação |
| **`Esc`** | Voltar para o modo Câmera |

---

## Execução local ou HTML portátil

```bash
# Rodar servidor de desenvolvimento (porta 3000)
npm install
npm run dev

# Gerar HTML portátil em arquivo único (public/shadow_forge_portable.html)
npm run build:html
```

Você também pode baixar o arquivo único pronto clicando em **Baixar versão .HTML portátil** na barra lateral ou **Exportar HTML já com Biblioteca** na aba **Biblioteca** para usar offline sem precisar instalar nada.
