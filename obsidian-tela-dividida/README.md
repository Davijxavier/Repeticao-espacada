# Tela Dividida (Mobile) — plugin para Obsidian

Abre **duas notas ao mesmo tempo** na mesma tela, inclusive no **celular Android**,
onde o Obsidian não permite dividir a tela de forma nativa.

## O que ele faz

- Uma aba "Tela dividida" com **dois painéis** (em cima/embaixo ou lado a lado).
- **Divisória arrastável**: arraste para mudar o tamanho; toque duas vezes para voltar a 50/50.
- Cada painel tem:
  - **Título**: toque para escolher outra nota.
  - ✏️ / 📖: alterna entre **modo leitura** e **modo edição** (salva automaticamente).
  - 🔍: trocar de nota.
  - ⤢: abrir a nota numa aba normal do Obsidian (editor completo).
- No modo leitura, os **links `[[nota]]` abrem no mesmo painel** e as **caixas de tarefa** podem ser marcadas.
- Botões no topo da aba: **trocar os painéis de lugar** e **alternar a orientação**.
- Na orientação "Automática", o layout segue a rotação do celular: em pé, um painel em cima do outro; deitado, lado a lado.
- Ao reabrir o app, ele lembra quais notas estavam abertas e o tamanho dos painéis.

### Como abrir
- Ícone na barra lateral (ribbon), ou
- Paleta de comandos: **"Tela Dividida: Abrir tela dividida"**, **"Abrir nota atual no painel 1"**, **"… no painel 2"**, ou
- Toque longo numa nota no explorador de arquivos → **"Tela dividida: painel 1 / painel 2"**.

> O modo edição usa um editor de texto simples (Markdown puro), não o editor completo do Obsidian.
> Para recursos avançados do editor, use o botão ⤢.

## Instalação no Android

O plugin são só 3 arquivos: `manifest.json`, `main.js` e `styles.css`.

1. **Descubra onde está o seu cofre (vault).** No Obsidian: *Configurações → Sobre*,
   ou veja na tela de troca de cofres. Normalmente fica em
   `Armazenamento interno/Documents/<NomeDoCofre>`.
2. **Copie os arquivos para o celular.** Baixe o `tela-dividida-mobile.zip` e extraia,
   ou baixe os 3 arquivos separadamente.
3. **Crie a pasta do plugin** usando um gerenciador de arquivos que mostre pastas ocultas
   (a pasta `.obsidian` começa com ponto e fica oculta). Opções: *Material Files*,
   *CX File Explorer*, ou o app *Arquivos* do Google com a opção "Mostrar arquivos ocultos".
   Crie:
   ```
   <NomeDoCofre>/.obsidian/plugins/tela-dividida-mobile/
   ```
   e coloque dentro os 3 arquivos:
   ```
   <NomeDoCofre>/.obsidian/plugins/tela-dividida-mobile/manifest.json
   <NomeDoCofre>/.obsidian/plugins/tela-dividida-mobile/main.js
   <NomeDoCofre>/.obsidian/plugins/tela-dividida-mobile/styles.css
   ```
   > Se o zip extrair uma pasta extra, confira se os arquivos ficaram **diretamente**
   > dentro de `tela-dividida-mobile/`, e não em `tela-dividida-mobile/tela-dividida-mobile/`.
4. **Ative no Obsidian.** Feche e reabra o app. Depois vá em
   *Configurações → Plugins da comunidade*:
   - Se aparecer "Modo restrito", toque em **Ativar plugins da comunidade**.
   - Toque no ícone de **recarregar** ao lado de "Plugins instalados".
   - Ative **Tela Dividida (Mobile)**.
5. Toque no ícone de colunas na barra lateral para abrir a tela dividida.

### Alternativa: pelo computador
Se o seu cofre sincroniza com o PC (Obsidian Sync, Syncthing, Google Drive + FolderSync etc.),
copie a pasta `tela-dividida-mobile` para `.obsidian/plugins/` no computador e espere sincronizar.
No Obsidian Sync, ative *Configurações → Sync → "Plugins da comunidade instalados"*.

## Configurações
- **Orientação padrão**: automática, um em cima do outro, ou lado a lado.
- **Modo padrão das notas**: leitura ou edição.

## Atualizar
Substitua o `main.js` (e o `styles.css`) pelos arquivos novos e reinicie o Obsidian.
