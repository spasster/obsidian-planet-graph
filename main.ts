import { App, ItemView, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, debounce, moment } from 'obsidian';
import * as THREE from 'three';
import ForceGraph3D from '3d-force-graph';
import SpriteText from 'three-spritetext';
import { forceX, forceY, forceZ } from 'd3-force-3d';

const VIEW = 'planet-graph';
const ROOT = '/';
// folder colors ("by folder" mode): calm warm tones, no purple or neon
const PALETTE = ['#D08A68', '#C7A55A', '#8FA57A', '#7F9AAE', '#B98E86', '#A89B84'];
// note color by freshness (days since last edit): today is ink, old notes fade towards the background
const GRAD: [number, string][] = [[0, '#FFFFFF'], [1, '#E6E6E1'], [7, '#B4B4AE'], [30, '#7A7A75'], [120, '#48484B']];
const GRAD_L: [number, string][] = [[0, '#0E0E10'], [1, '#2A2A30'], [7, '#6A6A70'], [30, '#9E9EA4'], [120, '#C8C8CC']];
const DAY = 864e5;

const STRINGS = {
  en: {
    title: 'Planet graph', open: 'Open planet graph', search: 'Find a note  /', home: 'Overview (Esc)',
    legendToggle: 'Show/hide legend', openNote: 'Open note ↵', notFound: 'Not found',
    next: (i: number, n: number) => `${i} of ${n} · Enter for next`,
    folder: (n: number) => `folder · ${n}`, links: (g: string, n: number) => `${g} · links: ${n}`,
    root: 'Root', note: 'size = number of links · wireframes = folders · ⌥-click = only this folder',
    hint: 'drag to rotate · pinch to zoom · ⇧+drag to pan · click to select, click again or ⌘-click to open · / search · Esc overview',
    sExclude: 'Excluded paths', sExcludeDesc: 'One per line. A folder (e.g. Templates) or a file path (e.g. Private.md). Hidden from the graph.',
    sColors: 'Folder colors', sColorsDesc: 'One per line: Folder: #hex. Other top-level folders get colors automatically.',
    sRotate: 'Auto-rotate', sRotateDesc: 'Slowly rotate the graph until you touch it.',
    sMode: 'Note color', sModeDesc: 'Freshness: recently edited notes are brighter. Folder: color of the top-level folder.', mFresh: 'Freshness', mFolders: 'Folder',
    noteFresh: 'brighter = edited more recently · size = links · wireframes = folders · ⌥-click = only this folder',
  },
  ru: {
    title: 'Граф-планеты', open: 'Открыть граф-планеты', search: 'Найти заметку  /', home: 'Общий вид (Esc)',
    legendToggle: 'Показать/скрыть легенду', openNote: 'Открыть заметку ↵', notFound: 'Не найдено',
    next: (i: number, n: number) => `${i} из ${n} · Enter — следующая`,
    folder: (n: number) => `папка · ${n}`, links: (g: string, n: number) => `${g} · связей: ${n}`,
    root: 'Корень', note: 'размер — число ссылок · каркасы — папки · ⌥-клик — только эта папка',
    hint: 'тянуть — вращать · щипок — зум · ⇧+тянуть — сдвиг · клик — выбрать, ещё клик или ⌘-клик — открыть · / — поиск · Esc — общий вид',
    sExclude: 'Исключения', sExcludeDesc: 'По одному на строку: папка (например, Шаблоны) или путь к файлу (например, Личное.md). В графе не показываются.',
    sColors: 'Цвета папок', sColorsDesc: 'По одному на строку: Папка: #hex. Остальные папки верхнего уровня красятся автоматически.',
    sRotate: 'Автовращение', sRotateDesc: 'Медленно вращать граф, пока его не трогаешь.',
    sMode: 'Цвет заметок', sModeDesc: 'Свежесть: недавно изменённые ярче. Папка: цвет папки верхнего уровня.', mFresh: 'Свежесть', mFolders: 'Папка',
    noteFresh: 'ярче — правили недавно · размер — ссылки · каркасы — папки · ⌥-клик — только эта папка',
  },
};
const T = moment.locale().startsWith('ru') ? STRINGS.ru : STRINGS.en;

interface Settings { exclude: string; colors: string; autoRotate: boolean; legendOpen: boolean; colorMode: 'fresh' | 'folders' }
const DEFAULTS: Settings = { exclude: '', colors: '', autoRotate: true, legendOpen: true, colorMode: 'fresh' };

type N = { id: string; name: string; group: string; color: string; deg: number; mtime?: number; folder?: boolean; x?: number; y?: number; z?: number };
type L = { source: any; target: any; tree?: boolean };

export class PlanetGraphView extends ItemView {
  G: any; ctr: any; halo: any; raf = 0; hubs = new Map<string, { frame: any; core: any }>();
  nodes: N[] = []; links: L[] = []; groups: string[] = []; colors = new Map<string, string>();
  byId = new Map<string, N>(); neighbors = new Map<string, Set<string>>();
  hidden = new Set<string>();
  hoverNode: N | null = null; selNode: N | null = null;
  sig = '';
  theme = { bg: '#141517', dim: '#222326', text: '#F6F6F3', muted: '#999999', link: '#666666', tree: '#2a2a2a', line: '#9A9A94', hub: '#BDBDB8', sig: '#3DDC84', light: false };
  el: Record<string, HTMLElement> = {};

  constructor(leaf: WorkspaceLeaf, public plugin: PlanetGraphPlugin) { super(leaf); }

  getViewType() { return VIEW; }
  getDisplayText() { return T.title; }
  getIcon() { return 'orbit'; }

  async onOpen() {
    const root = this.contentEl;
    root.empty(); root.addClass('planet-graph'); root.tabIndex = 0;
    const canvas = root.createDiv('pg-canvas');
    const ui = root.createDiv('pg-ui');
    const row = ui.createDiv('pg-row');
    const q = row.createEl('input', { cls: 'pg-q', attr: { placeholder: T.search, list: 'pg-names', autocomplete: 'off' } });
    const homeBtn = row.createEl('button', { text: '⌂', attr: { 'aria-label': T.home } });
    const legendBtn = row.createEl('button', { attr: { 'aria-label': T.legendToggle } });
    const names = ui.createEl('datalist', { attr: { id: 'pg-names' } });
    const qInfo = ui.createDiv('pg-qinfo');
    const legend = ui.createDiv('pg-legend pg-panel');
    const card = ui.createDiv('pg-card pg-panel'); card.hide();
    const cName = card.createEl('b'); const cGroup = card.createEl('small');
    const cOpen = card.createEl('button', { cls: 'pg-open', text: T.openNote });
    const cLinks = card.createEl('ul');
    root.createDiv({ cls: 'pg-hint', text: T.hint });
    Object.assign(this.el, { q, names, qInfo, legend, card, cName, cGroup, cOpen, cLinks });

    const setLegend = (open: boolean) => {
      legend.toggle(open); legendBtn.setText(open ? '✕' : '☰');
      if (this.plugin.settings.legendOpen !== open) { this.plugin.settings.legendOpen = open; this.plugin.saveSettings(); }
    };
    setLegend(this.plugin.settings.legendOpen);
    legendBtn.onclick = () => setLegend(!this.plugin.settings.legendOpen);

    const near = (n: N) => { const f = this.focus(); return !f || n === f || this.neighbors.get(f.id)?.has(n.id); };
    const nid = (x: any) => typeof x === 'object' ? x.id : x;
    const linkNear = (l: L) => { const f = this.focus(); return !f || nid(l.source) === f.id || nid(l.target) === f.id; };
    
    this.readTheme();
    const G = this.G = new (ForceGraph3D as any)(canvas, { controlType: 'orbit' })
      .backgroundColor(this.theme.bg)
      .showNavInfo(false)
      .nodeLabel((n: N) => n.name)
      .nodeVal((n: N) => this.size(n))
      .nodeRelSize(2.6).nodeOpacity(1).nodeResolution(24)
      .nodeColor((n: N) => n === this.selNode ? this.theme.sig : near(n) ? this.noteColor(n) : this.theme.dim)
      .linkColor((l: L) => !linkNear(l) ? this.theme.dim : this.focus() ? this.theme.text : l.tree ? this.theme.tree : this.theme.link)
      .linkOpacity(0.5)
      .linkWidth((l: L) => this.focus() && linkNear(l) ? 0.8 : l.tree ? 0 : 0.4)
      .linkDirectionalParticles((l: L) => this.focus() && linkNear(l) ? 2 : 0)
      .linkDirectionalParticleWidth(1.2).linkDirectionalParticleSpeed(0.005)
      .linkDirectionalParticleColor(() => this.theme.text)
      .d3VelocityDecay(0.3).cooldownTicks(300)
      .nodeThreeObjectExtend((n: N) => !n.folder)
      .nodeThreeObject((n: N) => this.decor(n))
      .onNodeHover((n: N | null) => { this.hoverNode = n; if (n) this.ctr.autoRotate = false; root.style.cursor = n ? 'pointer' : ''; this.refresh(); })
      .onNodeClick((n: N, e: MouseEvent) => (e.metaKey || e.ctrlKey || n === this.selNode) ? this.openNote(n) : this.select(n))
      .onBackgroundClick(() => this.select(null));

    G.d3Force('charge').strength((n: N) => n.folder ? -140 : -28);
    G.d3Force('link').distance((l: L) => l.tree ? 14 : 30);
    // gentle pull to the center so clusters don't drift apart
    G.d3Force('x', forceX(0).strength(0.04)).d3Force('y', forceY(0).strength(0.04)).d3Force('z', forceZ(0).strength(0.04));

    const ctr = this.ctr = G.controls();
    ctr.autoRotate = this.plugin.settings.autoRotate; ctr.autoRotateSpeed = 0.4;
    ctr.enableDamping = true; ctr.zoomToCursor = true; ctr.rotateSpeed = 0.6;
    ctr.addEventListener('start', () => ctr.autoRotate = false);
    G.cameraPosition({ z: 260 });
    let fitted = false;
    G.onEngineStop(() => { if (!fitted) { fitted = true; G.zoomToFit(1000, 20); } });

    // follow the pane size; pause rendering while the tab is hidden
    const resize = () => { const w = root.clientWidth, h = root.clientHeight; if (w && h) G.width(w).height(h); };
    const ro = new ResizeObserver(resize); ro.observe(root);
    const io = new IntersectionObserver(([e]) => e.isIntersecting ? G.resumeAnimation() : G.pauseAnimation());
    io.observe(root);
    this.register(() => { ro.disconnect(); io.disconnect(); });

    // animations: nodes grow in on open, folder frames turn slowly, a pulse around the selected note
    this.halo = new THREE.Mesh(new THREE.RingGeometry(1, 1.08, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    G.scene().add(this.halo);
    const t0 = performance.now();
    const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);
    let growing = true;
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      const now = performance.now();
      if (growing) {
        let done = true;
        G.graphData().nodes.forEach((n: any, i: number) => {
          const k = Math.min(1, Math.max(0, (now - t0 - i * 6) / 650));
          if (k < 1) done = false;
          n.__threeObj?.scale.setScalar(Math.max(0.001, easeOutBack(k)));
        });
        if (done) growing = false;
      }
      this.hubs.forEach(h => { h.frame.rotation.y += 0.0025; h.frame.rotation.x += 0.001; });
      const s = this.selNode as any;
      if (s && s.__threeObj) {
        const p = (now % 1800) / 1800;
        this.halo.position.copy(s.__threeObj.position);
        this.halo.quaternion.copy(G.camera().quaternion);
        this.halo.scale.setScalar(Math.cbrt(this.size(s)) * 2.6 * (s.folder ? 1.8 : 1) * (1.1 + p * 1.6));
        this.halo.material.color.set(this.theme.sig);
        this.halo.material.opacity = 0.6 * (1 - p);
      } else this.halo.material.opacity = 0;
    };
    tick();
    this.register(() => cancelAnimationFrame(this.raf));

    // search: Enter jumps to the next match
    let hits: N[] = [], hitI = -1;
    this.registerDomEvent(q, 'input', () => { hits = []; qInfo.setText(''); });
    this.registerDomEvent(q, 'keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      e.stopPropagation();
      const s = q.value.trim().toLowerCase(); if (!s) return;
      if (!hits.length) {
        hitI = -1;
        hits = this.nodes.filter(n => !n.folder && n.name.toLowerCase().includes(s))
          .sort((a, b) => Number(b.name.toLowerCase() === s) - Number(a.name.toLowerCase() === s) || b.deg - a.deg);
      }
      if (!hits.length) { qInfo.setText(T.notFound); return; }
      const n = hits[hitI = (hitI + 1) % hits.length];
      if (this.hidden.has(n.group)) { this.hidden.delete(n.group); this.applyFilter(); }
      this.select(n);
      qInfo.setText(hits.length > 1 ? T.next(hitI + 1, hits.length) : '');
    });
    this.registerDomEvent(root, 'keydown', (e: KeyboardEvent) => {
      const inQ = document.activeElement === q;
      if (e.key === '/' && !inQ) { e.preventDefault(); q.focus(); q.select(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.home(); }
      else if (e.key === 'Enter' && !inQ && this.selNode) this.openNote(this.selNode);
    });
    homeBtn.onclick = () => this.home();

    // live data: rebuild when Obsidian has re-resolved links
    this.rebuild();
    const later = debounce(() => this.rebuild(), 800, true);
    this.registerEvent(this.app.metadataCache.on('resolved', later));
    this.registerEvent(this.app.vault.on('rename', later));
    this.registerEvent(this.app.vault.on('delete', later));
    this.registerEvent(this.app.workspace.on('css-change', () => { this.readTheme(); G.backgroundColor(this.theme.bg); this.rebuild(true); this.select(this.selNode); }));
    requestAnimationFrame(resize);
  }

  async onClose() {
    cancelAnimationFrame(this.raf);
    this.G?._destructor?.();
    this.contentEl.empty();
  }

  readTheme() {
    const css = getComputedStyle(document.body);
    const v = (name: string, fb: string) => css.getPropertyValue(name).trim() || fb;
    const bg = new THREE.Color(v('--background-primary', '#141517')), text = new THREE.Color(v('--text-normal', '#F6F6F3'));
    // mix background and text in sRGB, as the eye sees it (THREE.Color.lerp works in linear space and comes out lighter)
    const B = bg.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace), F = text.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    const mix = (k: number) => '#' + new THREE.Color().setRGB(B.r + (F.r - B.r) * k, B.g + (F.g - B.g) * k, B.b + (F.b - B.b) * k, THREE.SRGBColorSpace).getHexString();
    const light = document.body.hasClass('theme-light');
    this.theme = { bg: '#' + bg.getHexString(), dim: mix(0.1), text: mix(0.92), muted: mix(0.55), link: mix(0.34), tree: mix(light ? 0.16 : 0.13),
      line: light ? '#0E0E10' : '#9A9A94', hub: mix(0.72), sig: light ? '#14894C' : '#3DDC84', light };
  }

  focus() { return this.hoverNode || this.selNode; }
  noteColor(n: N) {
    if (this.plugin.settings.colorMode === 'folders' || n.mtime === undefined) return n.color;
    const G = this.theme.light ? GRAD_L : GRAD, d = Math.max(0, (Date.now() - n.mtime) / DAY), i = G.findIndex(([x]) => d < x);
    if (i === -1) return G[G.length - 1][1]; if (i === 0) return G[0][1];
    const [a, ca] = G[i - 1], [b, cb] = G[i];
    return '#' + new THREE.Color(ca).lerp(new THREE.Color(cb), Math.log1p(d - a) / Math.log1p(b - a)).getHexString();
  }
  size(n: N) { return n.folder ? 5 + Math.min(n.deg, 40) * 0.25 : n.deg === 0 ? 0.6 : 1 + Math.min(n.deg, 15) * 0.5; }

  excluded(path: string) {
    return this.plugin.settings.exclude.split('\n').map(s => s.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean)
      .some(x => path === x || path.startsWith(x + '/'));
  }

  collect() {
    const files = this.app.vault.getMarkdownFiles().filter(f => !this.excluded(f.path));
    // colors: user overrides first, then the palette in alphabetical order of top-level folders
    const custom = new Map<string, string>();
    for (const line of this.plugin.settings.colors.split('\n')) {
      const m = line.match(/^\s*(.+?)\s*:\s*(#[0-9a-fA-F]{3,8})\s*$/);
      if (m) custom.set(m[1], m[2]);
    }
    const tops = [...new Set(files.filter(f => f.path.includes('/')).map(f => f.path.split('/')[0]))].sort((a, b) => a.localeCompare(b));
    this.colors = new Map([[ROOT, this.theme.text]]);
    let pi = 0;
    for (const t of tops) this.colors.set(t, custom.get(t) ?? PALETTE[pi++ % PALETTE.length]);
    this.groups = [...tops, ROOT];

    const prev = new Map(this.nodes.map(n => [n.id, n]));
    const nodes = new Map<string, N>();
    const put = (n: N) => { const old = prev.get(n.id); nodes.set(n.id, old ? Object.assign(old, n, { deg: 0 }) : n); };
    for (const f of files) {
      const top = f.path.includes('/') ? f.path.split('/')[0] : ROOT;
      put({ id: f.path, name: f.basename, group: top, color: this.colors.get(top)!, deg: 0, mtime: f.stat.mtime });
    }
    const links: L[] = [], seen = new Set<string>();
    const resolved = this.app.metadataCache.resolvedLinks;
    for (const f of files) {
      for (const dst of Object.keys(resolved[f.path] ?? {})) {
        if (dst === f.path || !nodes.has(dst)) continue;
        const key = [f.path, dst].sort().join('\0');
        if (seen.has(key)) continue;
        seen.add(key); links.push({ source: f.path, target: dst });
        nodes.get(f.path)!.deg++; nodes.get(dst)!.deg++;
      }
    }
    // folders as hubs: note → its folder → parent folder
    for (const f of files) {
      const parts = f.path.split('/').slice(0, -1);
      let child = f.path;
      for (let i = parts.length; i > 0; i--) {
        const fid = parts.slice(0, i).join('/') + '/';
        const isNew = !nodes.has(fid);
        if (isNew) put({ id: fid, name: parts[i - 1], group: parts[0], color: this.colors.get(parts[0])!, deg: 0, folder: true });
        links.push({ source: child, target: fid, tree: true });
        nodes.get(fid)!.deg++;
        child = fid;
        if (!isNew) break;
      }
    }
    return { nodes: [...nodes.values()], links };
  }

  rebuild(force = false) {
    const { nodes, links } = this.collect();
    const sig = nodes.map(n => n.id + n.color + (n.mtime ?? '')).join('|') + '#' + links.map(l => l.source + '>' + l.target).join('|');
    if (sig === this.sig && !force) return;
    this.sig = sig;
    this.nodes = nodes; this.links = links;
    this.byId = new Map(nodes.map(n => [n.id, n]));
    this.neighbors = new Map(nodes.map(n => [n.id, new Set<string>()]));
    links.forEach(l => { this.neighbors.get(l.source)!.add(l.target); this.neighbors.get(l.target)!.add(l.source); });
    if (this.selNode && !this.byId.has(this.selNode.id)) this.select(null);
    this.hoverNode = null;
    this.el.names.replaceChildren(...nodes.filter(n => !n.folder).map(n => new Option(n.name)));
    this.buildLegend();
    this.applyFilter();
  }

  groupName(g: string) { return g === ROOT ? T.root : g; }

  buildLegend() {
    const legend = this.el.legend; legend.empty();
    const groups = this.groups.filter(g => this.nodes.some(n => n.group === g));
    for (const g of groups) {
      const row = legend.createDiv({ attr: { 'data-g': g } });
      row.createEl('i').style.background = this.plugin.settings.colorMode === 'folders' ? this.colors.get(g)! : this.theme.hub;
      row.createSpan({ text: this.groupName(g) });
      row.createSpan({ cls: 'cnt', text: String(this.nodes.filter(n => n.group === g && !n.folder).length) });
      row.onclick = (e) => {
        if (e.altKey) { this.hidden.clear(); groups.forEach(x => x !== g && this.hidden.add(x)); }
        else this.hidden.has(g) ? this.hidden.delete(g) : this.hidden.add(g);
        this.applyFilter();
      };
    }
    legend.createDiv({ cls: 'pg-note', text: this.plugin.settings.colorMode === 'folders' ? T.note : T.noteFresh });
  }

  applyFilter() {
    this.el.legend.querySelectorAll('[data-g]').forEach(r => r.toggleClass('off', this.hidden.has(r.getAttribute('data-g')!)));
    if (this.selNode && this.hidden.has(this.selNode.group)) this.select(null);
    if (this.hoverNode && this.hidden.has(this.hoverNode.group)) this.hoverNode = null;
    const nodes = this.nodes.filter(n => !this.hidden.has(n.group));
    const ids = new Set(nodes.map(n => n.id));
    const nid = (x: any) => typeof x === 'object' ? x.id : x;
    this.G.graphData({ nodes, links: this.links.filter(l => ids.has(nid(l.source)) && ids.has(nid(l.target))) });
  }

  // folders are wireframe planets (as in Recall): a faceted frame around a small core.
  // Labels on folders, well-linked notes and neighbors of the selection.
  decor(n: N) {
    const s = this.selNode;
    const sel = s && (n === s || this.neighbors.get(s.id)?.has(n.id));
    if (!n.folder && n.deg < 6 && !sel) return null;
    const g = new THREE.Group();
    const top = n.folder && !n.id.slice(0, -1).includes('/');
    const r = Math.cbrt(this.size(n)) * 2.6 * (top ? 1.8 : n.folder ? 1.25 : 1);
    const font = (v: string, fb: string) => getComputedStyle(document.body).getPropertyValue(v).trim() || fb;
    if (n.folder) {
      const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(r * (top ? 1.35 : 1.25), top ? 1 : 0)),
        new THREE.LineBasicMaterial({ color: this.theme.line, transparent: true, opacity: top ? 0.55 : 0.45, depthWrite: false }));
      frame.rotation.set(n.id.length * 0.37, n.id.length * 0.53, 0);
      const core = new THREE.Mesh(new THREE.SphereGeometry(r * (top ? 0.42 : 0.5), 16, 12), new THREE.MeshBasicMaterial({ color: this.theme.hub }));
      const pick = new THREE.Mesh(new THREE.SphereGeometry(r * 1.3, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      g.add(frame, core, pick); this.hubs.set(n.id, { frame, core }); this.paintHub(n);
    }
    const t: any = new SpriteText(n.name, top ? 5.5 : n.folder ? 3.6 : 2.4, n.folder ? this.theme.text : this.theme.muted);
    t.fontFace = n.folder ? font('--font-monospace', 'monospace') : font('--font-interface', 'sans-serif');
    t.fontWeight = n.folder ? '700' : '500';
    t.material.depthWrite = false;
    t.position.y = n.folder ? -r * 1.4 - 4 : -r - 3;
    g.add(t); return g;
  }

  // folder frame and core follow focus: the selected folder turns signal green, the rest fades to the background
  paintHub(n: N) {
    const h = this.hubs.get(n.id); if (!h) return;
    const f = this.focus(), on = !f || n === f || !!this.neighbors.get(f.id)?.has(n.id), top = !n.id.slice(0, -1).includes('/');
    h.frame.material.color.set(n === this.selNode ? this.theme.sig : on ? this.theme.line : this.theme.dim);
    h.frame.material.opacity = on ? (top ? 0.55 : 0.45) : 0.25;
    h.core.material.color.set(!on ? this.theme.dim : top ? this.theme.text : this.theme.hub);
  }

  // the library skips redraws when given the same function, so wrap the accessors anew
  acc: Record<string, (x: any) => any> = {};
  refresh() {
    const G = this.G, a = this.acc;
    if (!a.nodeColor) Object.assign(a, { nodeColor: G.nodeColor(), linkColor: G.linkColor(), linkWidth: G.linkWidth(), parts: G.linkDirectionalParticles() });
    G.nodeColor((x: any) => a.nodeColor(x)).linkColor((x: any) => a.linkColor(x))
      .linkWidth((x: any) => a.linkWidth(x)).linkDirectionalParticles((x: any) => a.parts(x));
    this.nodes.forEach(n => n.folder && this.paintHub(n));
  }

  flyTo(n: N, tries = 0) {
    if (n.x === undefined) { if (tries < 10) setTimeout(() => this.flyTo(n, tries + 1), 300); return; }
    const r = 1 + 90 / Math.hypot(n.x, n.y!, n.z || 1);
    this.G.cameraPosition({ x: n.x * r, y: n.y! * r, z: n.z! * r }, n, 1200);
  }

  select(n: N | null) {
    const changed = n !== this.selNode;
    this.selNode = n; this.ctr.autoRotate = false;
    this.hubs.clear();
    this.refresh(); this.G.nodeThreeObject((x: N) => this.decor(x));
    const { card, cName, cGroup, cOpen, cLinks } = this.el;
    if (!n) { card.hide(); return; }
    card.show();
    cName.setText(n.name);
    cGroup.setText(n.folder ? T.folder(n.deg) : T.links(this.groupName(n.group), n.deg));
    cOpen.toggle(!n.folder); cOpen.onclick = () => this.openNote(n);
    cLinks.empty();
    [...this.neighbors.get(n.id)!].map(id => this.byId.get(id)!)
      .filter(m => (n.folder || !m.folder) && !this.hidden.has(m.group))
      .sort((a, b) => b.deg - a.deg).slice(0, 60)
            .forEach(m => {
        const li = cLinks.createEl('li');
        const dot = li.createEl('i'); dot.style.background = m.folder ? this.theme.hub : this.noteColor(m);
        li.createSpan({ text: m.name }); li.createEl('em', { text: String(m.deg) });
        li.onclick = () => this.select(m);
      });
    if (changed) this.flyTo(n);
  }

  home() { this.el.q.blur(); this.select(null); this.G.zoomToFit(800, 60); this.contentEl.focus(); }

  openNote(n: N | null) {
    if (!n || n.folder) return;
    const f = this.app.vault.getAbstractFileByPath(n.id);
    if (f instanceof TFile) this.app.workspace.getLeaf('tab').openFile(f);
  }
}

export default class PlanetGraphPlugin extends Plugin {
  settings: Settings = { ...DEFAULTS };

  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.registerView(VIEW, leaf => new PlanetGraphView(leaf, this));
    this.addRibbonIcon('orbit', T.open, () => this.activate());
    this.addCommand({ id: 'open', name: T.open, callback: () => this.activate() });
    this.addSettingTab(new PlanetGraphSettings(this.app, this));
  }

  async saveSettings() { await this.saveData(this.settings); }

  refreshViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      const v = leaf.view as PlanetGraphView;
      v.ctr.autoRotate = this.settings.autoRotate;
      v.rebuild(true);
    }
  }

  async activate() {
    const ws = this.app.workspace;
    let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(VIEW)[0] ?? null;
    if (!leaf) { leaf = ws.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    ws.revealLeaf(leaf);
  }
}

class PlanetGraphSettings extends PluginSettingTab {
  constructor(app: App, public plugin: PlanetGraphPlugin) { super(app, plugin); }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const save = debounce(async () => { await this.plugin.saveSettings(); this.plugin.refreshViews(); }, 600, true);
    new Setting(containerEl).setName(T.sExclude).setDesc(T.sExcludeDesc)
      .addTextArea(t => t.setValue(this.plugin.settings.exclude).onChange(v => { this.plugin.settings.exclude = v; save(); }));
    new Setting(containerEl).setName(T.sColors).setDesc(T.sColorsDesc)
      .addTextArea(t => t.setPlaceholder('Projects: #E07A8B').setValue(this.plugin.settings.colors).onChange(v => { this.plugin.settings.colors = v; save(); }));
    new Setting(containerEl).setName(T.sRotate).setDesc(T.sRotateDesc)
      .addToggle(t => t.setValue(this.plugin.settings.autoRotate).onChange(v => { this.plugin.settings.autoRotate = v; save(); }));
    new Setting(containerEl).setName(T.sMode).setDesc(T.sModeDesc)
      .addDropdown(d => d.addOption('fresh', T.mFresh).addOption('folders', T.mFolders).setValue(this.plugin.settings.colorMode)
        .onChange(v => { this.plugin.settings.colorMode = v as Settings['colorMode']; save(); }));
  }
}
