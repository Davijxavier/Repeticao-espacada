'use strict';

/*
 * Tela Dividida (Mobile) — plugin para Obsidian.
 *
 * No celular o Obsidian não permite dividir a área de trabalho em dois
 * painéis. Este plugin cria uma visualização própria que mostra duas notas
 * ao mesmo tempo, cada uma com modo leitura e modo edição, separadas por
 * uma divisória que pode ser arrastada.
 *
 * Escrito em JavaScript puro (sem etapa de build) para ser fácil de instalar.
 */

const obsidian = require('obsidian');
const {
  Plugin,
  ItemView,
  FuzzySuggestModal,
  MarkdownRenderer,
  Component,
  TFile,
  Notice,
  Platform,
  PluginSettingTab,
  Setting,
  setIcon,
} = obsidian;

const VIEW_TYPE = 'tela-dividida-view';

const DEFAULT_SETTINGS = {
  orientation: 'auto', // 'auto' | 'vertical' (um em cima do outro) | 'horizontal' (lado a lado)
  defaultMode: 'read', // 'read' | 'edit'
  ratio: 0.5,
};

/** Escolhe o primeiro ícone que existir nesta versão do Obsidian. */
function pickIcon(candidates) {
  try {
    const ids = new Set(obsidian.getIconIds());
    for (const c of candidates) {
      if (ids.has(c) || ids.has('lucide-' + c)) return c;
    }
  } catch (e) {
    /* getIconIds indisponível: usa o último candidato */
  }
  return candidates[candidates.length - 1];
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

async function renderMarkdown(app, markdown, el, sourcePath, component) {
  if (typeof MarkdownRenderer.render === 'function') {
    await MarkdownRenderer.render(app, markdown, el, sourcePath, component);
  } else {
    await MarkdownRenderer.renderMarkdown(markdown, el, sourcePath, component);
  }
}

/* ------------------------------------------------------------------ */
/* Seletor de notas                                                    */
/* ------------------------------------------------------------------ */

class FilePickerModal extends FuzzySuggestModal {
  constructor(app, onChoose) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder('Escolha uma nota…');
  }
  getItems() {
    return this.app.vault
      .getMarkdownFiles()
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }
  getItemText(file) {
    return file.path;
  }
  onChooseItem(file) {
    this.onChoose(file);
  }
}

/* ------------------------------------------------------------------ */
/* Um painel (metade da tela)                                          */
/* ------------------------------------------------------------------ */

class Pane {
  constructor(view, index, parentEl) {
    this.view = view;
    this.app = view.app;
    this.index = index;
    this.file = null;
    this.mode = view.plugin.settings.defaultMode;
    this.component = null;
    this.textarea = null;
    this.lastSaved = null;
    this.saveTimer = null;
    this.renderToken = 0;

    this.el = parentEl.createDiv({ cls: 'dpv-pane' });

    const header = this.el.createDiv({ cls: 'dpv-header' });
    this.titleEl = header.createDiv({ cls: 'dpv-title' });
    this.titleEl.addEventListener('click', () => this.pickFile());

    this.modeBtn = this.makeButton(header, 'pencil', 'Alternar leitura/edição', () =>
      this.toggleMode()
    );
    this.makeButton(header, 'search', 'Trocar nota', () => this.pickFile());
    this.makeButton(header, 'maximize-2', 'Abrir em aba normal', () => this.openInLeaf());

    this.bodyEl = this.el.createDiv({ cls: 'dpv-body' });
  }

  makeButton(parent, icon, label, onClick) {
    const btn = parent.createDiv({
      cls: 'clickable-icon dpv-btn',
      attr: { 'aria-label': label },
    });
    setIcon(btn, icon);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      onClick();
    });
    return btn;
  }

  pickFile() {
    new FilePickerModal(this.app, (file) => this.setFile(file)).open();
  }

  async setFile(file, mode) {
    await this.flush();
    this.file = file || null;
    if (mode === 'read' || mode === 'edit') this.mode = mode;
    await this.render();
    this.view.app.workspace.requestSaveLayout();
  }

  async toggleMode() {
    if (!this.file) return;
    await this.flush();
    this.mode = this.mode === 'edit' ? 'read' : 'edit';
    await this.render();
    if (this.mode === 'edit' && this.textarea) this.textarea.focus();
    this.view.app.workspace.requestSaveLayout();
  }

  async openInLeaf() {
    if (!this.file) return;
    await this.flush();
    await this.app.workspace.getLeaf('tab').openFile(this.file);
  }

  unloadComponent() {
    if (this.component) {
      this.component.unload();
      this.component = null;
    }
  }

  async render() {
    const token = ++this.renderToken;
    const file = this.file;

    setIcon(this.modeBtn, this.mode === 'edit' ? 'book-open' : 'pencil');
    this.modeBtn.setAttr('aria-label', this.mode === 'edit' ? 'Modo leitura' : 'Modo edição');

    if (!file) {
      this.unloadComponent();
      this.textarea = null;
      this.bodyEl.empty();
      this.bodyEl.removeClass('dpv-editing');
      this.titleEl.setText('Nenhuma nota');
      const empty = this.bodyEl.createDiv({ cls: 'dpv-empty' });
      empty.createDiv({ text: 'Este painel está vazio.' });
      const btn = empty.createEl('button', { text: 'Escolher nota', cls: 'mod-cta' });
      btn.addEventListener('click', () => this.pickFile());
      return;
    }

    this.titleEl.setText(file.basename);
    const content = await this.app.vault.cachedRead(file);
    if (token !== this.renderToken) return; // outra renderização começou

    const scrollTop = this.bodyEl.scrollTop;
    this.unloadComponent();
    this.textarea = null;
    this.bodyEl.empty();
    this.bodyEl.toggleClass('dpv-editing', this.mode === 'edit');

    if (this.mode === 'edit') {
      const ta = this.bodyEl.createEl('textarea', { cls: 'dpv-textarea' });
      ta.value = content;
      ta.spellcheck = true;
      this.lastSaved = content;
      this.textarea = ta;
      ta.addEventListener('input', () => this.scheduleSave());
      ta.addEventListener('blur', () => this.flush());
    } else {
      const wrap = this.bodyEl.createDiv({
        cls: 'markdown-preview-view markdown-rendered dpv-preview',
      });
      const component = new Component();
      component.load();
      this.component = component;
      await renderMarkdown(this.app, content, wrap, file.path, component);
      wrap.addEventListener('click', (e) => this.onPreviewClick(e, wrap));
      this.bodyEl.scrollTop = scrollTop;
    }
  }

  /* ---- salvar edições ---- */

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 700);
  }

  async flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.textarea || !this.file) return;
    const value = this.textarea.value;
    if (value === this.lastSaved) return;
    this.lastSaved = value;
    await this.app.vault.modify(this.file, value);
  }

  /* ---- cliques no modo leitura ---- */

  onPreviewClick(e, wrap) {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    // Caixas de tarefa: marca/desmarca no arquivo
    if (target.matches('input.task-list-item-checkbox')) {
      e.preventDefault();
      this.toggleTask(target, wrap);
      return;
    }

    // Links internos ([[nota]]): abrem neste mesmo painel
    const link = target.closest('a.internal-link');
    if (link) {
      e.preventDefault();
      e.stopPropagation();
      const href = link.getAttr('data-href') || link.getAttr('href') || '';
      const dest = this.app.metadataCache.getFirstLinkpathDest(
        obsidian.getLinkpath(href),
        this.file ? this.file.path : ''
      );
      if (dest instanceof TFile && dest.extension === 'md') {
        this.setFile(dest);
      } else if (dest instanceof TFile) {
        this.app.workspace.getLeaf('tab').openFile(dest);
      } else {
        new Notice('Nota não encontrada: ' + href);
      }
    }
  }

  async toggleTask(checkbox, wrap) {
    if (!this.file) return;
    const boxes = Array.from(wrap.querySelectorAll('input.task-list-item-checkbox')).filter(
      (b) => !b.closest('.internal-embed')
    );
    const idx = boxes.indexOf(checkbox);
    if (idx < 0) return;

    await this.app.vault.process(this.file, (data) => {
      const lines = data.split('\n');
      let count = -1;
      let inCode = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/^\s*(```|~~~)/.test(line)) {
          inCode = !inCode;
          continue;
        }
        if (inCode) continue;
        const m = line.match(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\])/);
        if (!m) continue;
        count++;
        if (count === idx) {
          const next = m[2] === ' ' ? 'x' : ' ';
          lines[i] = m[1] + next + m[3] + line.slice(m[0].length);
          break;
        }
      }
      return lines.join('\n');
    });
  }

  /* ---- mudanças feitas fora do painel ---- */

  async onFileModified(file) {
    if (!this.file || file.path !== this.file.path) return;
    if (this.mode === 'edit' && this.textarea) {
      if (document.activeElement === this.textarea) return; // usuário digitando aqui
      const content = await this.app.vault.cachedRead(this.file);
      if (content !== this.lastSaved && this.textarea) {
        this.textarea.value = content;
        this.lastSaved = content;
      }
    } else {
      await this.render();
    }
  }

  onFileRenamed(file, oldPath) {
    if (this.file && (this.file === file || this.file.path === oldPath)) {
      this.titleEl.setText(file.basename);
      this.view.app.workspace.requestSaveLayout();
    }
  }

  onFileDeleted(file) {
    if (this.file && this.file.path === file.path) {
      this.file = null;
      this.textarea = null;
      this.render();
    }
  }

  destroy() {
    this.unloadComponent();
  }
}

/* ------------------------------------------------------------------ */
/* A visualização com os dois painéis                                  */
/* ------------------------------------------------------------------ */

class DualPaneView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.ratio = plugin.settings.ratio;
    this.orientation = plugin.settings.orientation;
    this.panes = [];
    this.pendingState = null;
    this.navigation = false;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    const names = this.panes.map((p) => (p.file ? p.file.basename : '—'));
    return names.length ? names.join(' | ') : 'Tela dividida';
  }

  getIcon() {
    return this.plugin.icon;
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('dpv-root');

    this.addAction('arrow-up-down', 'Trocar os painéis de lugar', () => this.swap());
    this.addAction('rotate-cw', 'Alternar: lado a lado / um em cima do outro', () =>
      this.toggleOrientation()
    );

    this.container = this.contentEl.createDiv({ cls: 'dpv-container' });
    this.panes.push(new Pane(this, 0, this.container));
    this.divider = this.container.createDiv({ cls: 'dpv-divider' });
    this.divider.createDiv({ cls: 'dpv-grip' });
    this.panes.push(new Pane(this, 1, this.container));

    this.setupDivider();
    this.applyLayout();

    const vault = this.app.vault;
    this.registerEvent(
      vault.on('modify', (f) => this.panes.forEach((p) => p.onFileModified(f)))
    );
    this.registerEvent(
      vault.on('rename', (f, old) => {
        this.panes.forEach((p) => p.onFileRenamed(f, old));
        this.refreshTitle();
      })
    );
    this.registerEvent(
      vault.on('delete', (f) => {
        this.panes.forEach((p) => p.onFileDeleted(f));
        this.refreshTitle();
      })
    );
    this.registerDomEvent(window, 'resize', () => this.applyLayout());

    if (this.pendingState) {
      const s = this.pendingState;
      this.pendingState = null;
      await this.applyState(s);
    } else {
      await Promise.all(this.panes.map((p) => p.render()));
    }
  }

  async onClose() {
    await Promise.all(this.panes.map((p) => p.flush()));
    this.panes.forEach((p) => p.destroy());
  }

  /* ---- layout ---- */

  effectiveDirection() {
    if (this.orientation === 'horizontal') return 'row';
    if (this.orientation === 'vertical') return 'col';
    const w = this.contentEl.clientWidth || window.innerWidth;
    const h = this.contentEl.clientHeight || window.innerHeight;
    return w > h ? 'row' : 'col';
  }

  applyLayout() {
    if (!this.container) return;
    const dir = this.effectiveDirection();
    this.container.toggleClass('dpv-row', dir === 'row');
    this.container.toggleClass('dpv-col', dir === 'col');
    this.panes[0].el.style.flex = `${this.ratio} 1 0`;
    this.panes[1].el.style.flex = `${1 - this.ratio} 1 0`;
  }

  toggleOrientation() {
    this.orientation = this.effectiveDirection() === 'row' ? 'vertical' : 'horizontal';
    this.applyLayout();
    this.app.workspace.requestSaveLayout();
  }

  async swap() {
    await Promise.all(this.panes.map((p) => p.flush()));
    const [a, b] = this.panes;
    const fa = a.file, ma = a.mode;
    a.file = b.file; a.mode = b.mode;
    b.file = fa; b.mode = ma;
    await Promise.all(this.panes.map((p) => p.render()));
    this.refreshTitle();
    this.app.workspace.requestSaveLayout();
  }

  setupDivider() {
    let dragging = false;
    const d = this.divider;

    d.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      d.addClass('dpv-dragging');
      try { d.setPointerCapture(e.pointerId); } catch (err) { /* ignora */ }
    });

    d.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = this.container.getBoundingClientRect();
      const r =
        this.effectiveDirection() === 'row'
          ? (e.clientX - rect.left) / rect.width
          : (e.clientY - rect.top) / rect.height;
      this.ratio = clamp(r, 0.15, 0.85);
      this.applyLayout();
    });

    const stop = () => {
      if (!dragging) return;
      dragging = false;
      d.removeClass('dpv-dragging');
      this.app.workspace.requestSaveLayout();
    };
    d.addEventListener('pointerup', stop);
    d.addEventListener('pointercancel', stop);

    // Toque duplo na divisória volta para 50/50
    d.addEventListener('dblclick', () => {
      this.ratio = 0.5;
      this.applyLayout();
      this.app.workspace.requestSaveLayout();
    });
  }

  refreshTitle() {
    // Atualiza o nome da aba
    if (this.leaf && typeof this.leaf.updateHeader === 'function') this.leaf.updateHeader();
  }

  /* ---- abrir notas ---- */

  async openInPane(file, index, mode) {
    const pane = this.panes[index];
    if (!pane) return;
    await pane.setFile(file, mode);
    this.refreshTitle();
  }

  /* ---- estado salvo (reabre igual depois de fechar o app) ---- */

  getState() {
    return {
      files: this.panes.map((p) => (p.file ? p.file.path : null)),
      modes: this.panes.map((p) => p.mode),
      ratio: this.ratio,
      orientation: this.orientation,
    };
  }

  async setState(state, result) {
    if (state && typeof state === 'object') {
      if (this.panes.length) await this.applyState(state);
      else this.pendingState = state;
    }
    await super.setState(state, result);
  }

  async applyState(state) {
    if (typeof state.ratio === 'number') this.ratio = clamp(state.ratio, 0.15, 0.85);
    if (state.orientation) this.orientation = state.orientation;
    this.applyLayout();
    const files = Array.isArray(state.files) ? state.files : [];
    const modes = Array.isArray(state.modes) ? state.modes : [];
    for (let i = 0; i < this.panes.length; i++) {
      const pane = this.panes[i];
      const path = files[i];
      const f = path ? this.app.vault.getAbstractFileByPath(path) : null;
      pane.file = f instanceof TFile ? f : null;
      if (modes[i] === 'read' || modes[i] === 'edit') pane.mode = modes[i];
    }
    await Promise.all(this.panes.map((p) => p.render()));
    this.refreshTitle();
  }
}

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

class TelaDivididaPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.icon = pickIcon(['columns-2', 'columns', 'layout']);

    this.registerView(VIEW_TYPE, (leaf) => new DualPaneView(leaf, this));

    this.addRibbonIcon(this.icon, 'Abrir tela dividida', () => this.activateView());

    this.addCommand({
      id: 'abrir-tela-dividida',
      name: 'Abrir tela dividida',
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: 'nota-atual-painel-1',
      name: 'Abrir nota atual no painel 1 (cima/esquerda)',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) this.activateView(file, 0);
        return true;
      },
    });

    this.addCommand({
      id: 'nota-atual-painel-2',
      name: 'Abrir nota atual no painel 2 (baixo/direita)',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) this.activateView(file, 1);
        return true;
      },
    });

    // Em tablets (e no computador) o Obsidian aceita a divisão nativa.
    this.addCommand({
      id: 'divisao-nativa',
      name: 'Dividir tela nativamente (apenas tablet/computador)',
      checkCallback: (checking) => {
        if (Platform.isPhone) return false;
        const file = this.app.workspace.getActiveFile();
        if (!checking) {
          const leaf = this.app.workspace.getLeaf('split', 'vertical');
          if (file) leaf.openFile(file);
        }
        return true;
      },
    });

    // Menu de contexto das notas (toque longo no explorador de arquivos)
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (!(file instanceof TFile) || file.extension !== 'md') return;
        menu.addItem((item) =>
          item
            .setTitle('Tela dividida: painel 1')
            .setIcon(this.icon)
            .onClick(() => this.activateView(file, 0))
        );
        menu.addItem((item) =>
          item
            .setTitle('Tela dividida: painel 2')
            .setIcon(this.icon)
            .onClick(() => this.activateView(file, 1))
        );
      })
    );

    this.addSettingTab(new TelaDivididaSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /**
   * Abre (ou reaproveita) a aba de tela dividida.
   * Se `file` for informado, abre essa nota no painel `index`.
   * Se não, e o painel 1 estiver vazio, coloca a nota que estava aberta nele.
   */
  async activateView(file, index) {
    const { workspace } = this.app;
    const current = workspace.getActiveFile();

    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (typeof leaf.loadIfDeferred === 'function') await leaf.loadIfDeferred();

    const view = leaf.view;
    if (!(view instanceof DualPaneView)) return;

    if (file) {
      await view.openInPane(file, index || 0);
    } else if (current && !view.panes[0].file && !view.panes.some((p) => p.file === current)) {
      await view.openInPane(current, 0);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Configurações                                                       */
/* ------------------------------------------------------------------ */

class TelaDivididaSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Orientação padrão')
      .setDesc('Como os dois painéis ficam quando a tela dividida é criada.')
      .addDropdown((dd) =>
        dd
          .addOption('auto', 'Automática (segue a rotação do celular)')
          .addOption('vertical', 'Um em cima do outro')
          .addOption('horizontal', 'Lado a lado')
          .setValue(this.plugin.settings.orientation)
          .onChange(async (v) => {
            this.plugin.settings.orientation = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Modo padrão das notas')
      .setDesc('Modo usado ao abrir uma nota num painel.')
      .addDropdown((dd) =>
        dd
          .addOption('read', 'Leitura')
          .addOption('edit', 'Edição')
          .setValue(this.plugin.settings.defaultMode)
          .onChange(async (v) => {
            this.plugin.settings.defaultMode = v;
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = TelaDivididaPlugin;
