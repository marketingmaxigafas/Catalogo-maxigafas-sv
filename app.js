/*
  CATÁLOGO MAXIGAFAS
  Frontend: GitHub Pages
  Backend: Supabase Database + Storage + Auth
*/

const SUPABASE_URL = 'https://uogzajftwsbpksxycqxg.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_KA6LePbB6PhM88v9uL2WAw_2aZCpR1q';
const ADMIN_UID = '39d58d6f-375b-4fe3-897c-9098418dd0f4';
const STORAGE_BUCKET = 'productos';

const ADMIN_PORTAL = document.body.classList.contains('admin-portal');
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: ADMIN_PORTAL, autoRefreshToken: ADMIN_PORTAL, detectSessionInUrl: ADMIN_PORTAL }
});
const $ = s => document.querySelector(s);
const grid = $('#grid');

let products = [];
let brands = [];
let categories = [];
let subcategories = [];
let activeCat = 'TODAS';
let activeSub = 'TODAS';
let editingId = null;
let selectedImages = [];
let cropIndex = 0;
let previewSettings = [];
let formPreviewLine = "monturas";
let currentSession = null;
let publicToken = null;
let publicProfile = null;
let publicGeneration = 0; // Descarta respuestas antiguas después de cambiar PIN.
let publicChecking = false;
let publicTimer = null;
let publicLoginBusy = false;
let pinSaving = false;
const LEGACY_PUBLIC_SESSION_KEY = 'maxigafas-catalog-v26-token';
let currentCatalog = null;
let catalogReady = false;
let loadError = false;
let savingProduct = false;
let importingProducts = false;
const SOL = 'GAFAS DE SOL';
const NEW_COLLECTION = 'NUEVAS COLECCIONES';
const SUN_CATEGORIES = [
  NEW_COLLECTION, 'DEPORTIVAS', 'GAFAS DE SOL AA', 'GAFAS DE SOL AAA',
  'NIÑOS', 'MUJER', 'CABALLERO', 'NATACIÓN', 'GAFAS DE AUMENTO',
  'MARCAS ECONÓMICAS', 'ACCESORIOS'
];

function sunCategory() { return categories.find(c => normalize(c.name) === SOL); }
function frameCategories() { return categories.filter(c => normalize(c.name) !== SOL); }
function frameSubcategories() {
  return subcategories.filter(s => frameCategories().some(c => c.id === s.category_id));
}
function isSun(p) { return normalize(p.category) === SOL || Boolean(sunCategory() && p.categoryId === sunCategory().id); }
function lineOf(p) { return isSun(p) ? 'sol' : 'monturas'; }
function isPublished(p) { return p.activo === true && p.visible === true; }
function sunTags(p) {
  const values = Array.isArray(p.sunCategories) ? p.sunCategories : [];
  return SUN_CATEGORIES.filter(c => c === NEW_COLLECTION ? p.novedad : values.includes(c));
}
function productCategoryLabel(p) {
  return isSun(p) ? (sunTags(p).join(' · ') || SOL) : (p.subcategory || p.category || '');
}
function catalogName(line) { return line === 'sol' ? SOL : 'MONTURAS'; }

function canSeePrices() { return isAdmin() || (!ADMIN_PORTAL && publicProfile === 'mayorista' && Boolean(publicToken)); }
function hasCatalogAccess() { return ADMIN_PORTAL ? isAdmin() : Boolean(catalogReady && (publicProfile === 'detal' || (publicProfile === 'mayorista' && publicToken))); }

function selectCatalog(line) {
  if (!hasCatalogAccess()) return;
  if (line !== null && line !== 'sol' && line !== 'monturas') return;
  currentCatalog = line;
  activeCat = 'TODAS'; activeSub = 'TODAS';
  openCategories.clear();
  setCatalogPanel(false);
  $('#search').value = '';
  $('#search').placeholder = line === 'sol' ? 'BUSCAR REFERENCIA, MARCA, MODELO...' : 'BUSCAR REFERENCIA, MARCA, MODELO, MEDIDA...';
  $('#sort').value = 'new';
  $('#sortDiscount').value = 'none';
  document.body.classList.toggle('home-view', !line);
  $('#catalogHome').classList.toggle('hidden', Boolean(line));
  $('#catalogNavigation').classList.toggle('hidden', !line);
  $('#catalogLayout').classList.toggle('hidden', !line);
  $('#catalogName').textContent = line ? catalogName(line) : '';
  if (line) { populateCatalogSortControls(); renderAccordion(); render(); }
  else grid.innerHTML = '';
  window.scrollTo({top:0, behavior:'instant'});
}

function escapeHtml(v = '') {
  return String(v).replace(/[&<>'"]/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;'
  }[c]));
}

function normalize(v) {
  return String(v || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeNullable(v) {
  const value = normalize(v).trim();
  return value || null;
}

// La foto vertical de SOL comienza completa; MONTURAS conserva su recorte original.
function defaultPreview(line = 'monturas') {
  return line === 'sol' ? { x: 50, y: 50, zoom: 1 } : { x: 0, y: 50, zoom: 1.55 };
}
function formDefaultPreview() { return defaultPreview(formPreviewLine); }
function previewFromRecord(img, line) {
  const d = defaultPreview(line);
  return { x:Number(img.preview_x ?? d.x), y:Number(img.preview_y ?? d.y), zoom:Number(img.preview_zoom ?? d.zoom) };
}
function samePreview(a,b) {
  return Boolean(a && b) && Number(a.x) === Number(b.x) &&
    Number(a.y) === Number(b.y) && Number(a.zoom) === Number(b.zoom);
}
function previewCss(c, line = 'monturas') {
  const d = defaultPreview(line);
  c = c || d;
  return `--px:${Number(c.x ?? d.x)}%;--py:${Number(c.y ?? d.y)}%;--pz:${Number(c.zoom ?? d.zoom)}`;
}

function getCategoryName(id) {
  return categories.find(c => c.id === id)?.name || '';
}

function getSubcategoryName(id) {
  return subcategories.find(s => s.id === id)?.name || '';
}

function getBrandName(id) {
  return brands.find(b => b.id === id)?.name || '';
}

async function resolveBrandId(name) {
  const brandName = normalizeNullable(name);
  if (!brandName) return null;

  const existing = brands.find(b => normalize(b.name) === normalize(brandName));
  if (existing) return existing.id;

  const { data, error } = await sb
    .from('brands')
    .insert({
      name: brandName,
      is_active: true,
      display_order: brands.length + 1
    })
    .select('*')
    .single();

  if (error) {
    // Si otro registro creó la misma marca al mismo tiempo, intentamos recuperarla.
    const retry = await sb.from('brands').select('*').eq('name', brandName).maybeSingle();
    if (!retry.error && retry.data) {
      brands.push(retry.data);
      return retry.data.id;
    }
    throw error;
  }

  brands.push(data);
  return data.id;
}

function getSubcats(categoryId) {
  return subcategories.filter(s => s.category_id === categoryId).sort((a,b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.name.localeCompare(b.name));
}

function getCurrentCategory() {
  return categories.find(c => c.name === activeCat);
}

function isAdmin() {
  return ADMIN_PORTAL && Boolean(currentSession?.user?.id === ADMIN_UID);
}

function setAdminUi(active) {
  const bar = $('#adminBar');
  const btn = $('#adminBtn');
  if (ADMIN_PORTAL) document.body.classList.toggle('admin-access-locked', !active);
  if (bar) bar.classList.toggle('hidden', !active);

  // El botón de gestión solo existe funcionalmente en el portal de administración
  // y únicamente se muestra después de autenticar al administrador.
  if (btn) {
    btn.textContent = 'GESTIONAR CATÁLOGO';
    if (document.body.classList.contains('admin-portal')) {
      btn.classList.toggle('hidden', !active);
    } else {
      btn.classList.add('hidden');
    }
  }
}

function showError(message) {
  console.error(message);
  alert(String(message).toUpperCase());
}

async function loadReferenceData() {
  if (!isAdmin()) throw new Error('ACCESO ADMINISTRATIVO REQUERIDO.');
  const [catsRes, subsRes, brandsRes] = await Promise.all([
    sb.from('categories').select('*').eq('is_active', true).order('display_order').order('name'),
    sb.from('subcategories').select('*').eq('is_active', true).order('display_order').order('name'),
    sb.from('brands').select('*').eq('is_active', true).order('display_order').order('name')
  ]);

  if (catsRes.error) throw catsRes.error;
  if (subsRes.error) throw subsRes.error;
  if (brandsRes.error) throw brandsRes.error;

  categories = catsRes.data || [];
  subcategories = subsRes.data || [];
  brands = brandsRes.data || [];
}

async function loadProducts() {
  if (!isAdmin()) throw new Error('ACCESO ADMINISTRATIVO REQUERIDO.');
  const data = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    let query = sb.from('products').select('*');
    const {data: page, error} = await query
      .order('orden_visualizacion', {ascending:true, nullsFirst:false})
      .order('created_at', {ascending:false}).order('id')
      .range(from, from + pageSize - 1);
    if (error) throw error;
    data.push(...(page || []));
    if (!page || page.length < pageSize) break;
  }
  const ids = data.map(p => p.id);
  const batches = [];
  for (let i=0; i<ids.length; i+=75) batches.push(ids.slice(i,i+75));
  const results = await Promise.all(batches.map(batch =>
    sb.from('product_images').select('*').in('product_id', batch).order('image_order')
  ));
  const images = [];
  for (const result of results) {
    if (result.error) throw result.error;
    images.push(...(result.data || []));
  }
  if (!isAdmin()) throw new Error('SESIÓN ADMINISTRATIVA CERRADA.');
  applyProductRows(data,images);
  catalogReady = true; loadError = false;
}

function applyProductRows(data,images) {
  const byProduct = {};
  images.forEach(img => (byProduct[img.product_id] ||= []).push(img));
  const prices = canSeePrices();
  products = data.map(p => {
    const imgs = (byProduct[p.id] || []).sort((a,b) => a.image_order - b.image_order);
    return {
      id: p.id,
      ref: p.referencia || '',
      brandId: p.brand_id,
      brand: getBrandName(p.brand_id),
      model: p.modelo || '',
      measures: p.medidas || '',
      material: p.material || '',
      categoryId: p.category_id,
      category: getCategoryName(p.category_id),
      subcategoryId: p.subcategory_id,
      subcategory: getSubcategoryName(p.subcategory_id),
      sunCategories: Array.isArray(p.categorias_sol) ? p.categorias_sol : [],
      activo: p.activo === true,
      visible: p.visible === true,
      desc: p.descripcion || '',
      price: prices ? (p.precio_base ?? '') : '',
      promoActive: prices && Boolean(p.promocion_activa),
      promoName: prices ? (p.nombre_promocion || '') : '',
      discountType: prices ? (p.tipo_descuento || 'PORCENTAJE') : '',
      discountValue: prices ? (p.valor_descuento ?? '') : '',
      promoStart: prices ? (p.fecha_inicio_promocion || '') : '',
      promoEnd: prices ? (p.fecha_fin_promocion || '') : '',
      stock: p.stock ?? 0,
      showStock: Boolean(p.mostrar_stock),
      destacado: Boolean(p.destacado),
      novedad: Boolean(p.novedad),
      order: p.orden_visualizacion ?? 0,
      createdAt: p.created_at,
      images: imgs.map(i => i.image_url),
      imageRecords: imgs,
      preview: imgs.map(i => previewFromRecord(i, normalize(getCategoryName(p.category_id)) === SOL ? 'sol' : 'monturas'))
    };
  });
  if (!isAdmin()) products = products.filter(isPublished);
}

function allCats() { return ['TODAS', ...(currentCatalog === 'sol' ? SUN_CATEGORIES : frameCategories().map(c => c.name))]; }

// Categorías abiertas de forma independiente. Así el botón + despliega
// las subcategorías sin obligar a cambiar el filtro del catálogo.
const openCategories = new Set();

let catalogPanelOpen = false;

function setCatalogPanel(open) {
  catalogPanelOpen = !!open;
  const panel = $('#catalogPanel');
  const toggle = $('#catalogToggle');
  if (panel) {
    panel.hidden = !catalogPanelOpen;
    panel.classList.toggle('open', catalogPanelOpen);
  }
  if (toggle) {
    toggle.setAttribute('aria-expanded', catalogPanelOpen ? 'true' : 'false');
    const icon = toggle.querySelector('.catalog-toggle-icon');
    if (icon) icon.textContent = catalogPanelOpen ? '−' : '+';
  }
}

function renderAccordion() {
  const el = $('#accordion');
  if (!el) return;
  if (currentCatalog === 'sol') {
    el.innerHTML = allCats().map(cat => `<button type="button" class="accordion-head sun-category-button ${activeCat === cat ? 'active-all' : ''}" data-cat="${escapeHtml(cat)}"><span>${escapeHtml(cat === 'TODAS' ? 'TODOS LOS PRODUCTOS' : cat)}</span><span class="chev">›</span></button>`).join('');
    el.querySelectorAll('[data-cat]').forEach(btn => btn.onclick = () => {
      activeCat = btn.dataset.cat; activeSub = 'TODAS';
      populateCatalogSortControls(); renderAccordion(); render();
    });
    return;
  }
  el.innerHTML = `<button class="accordion-head ${activeCat === 'TODAS' ? 'active-all' : ''}" data-cat="TODAS"><span>TODOS LOS PRODUCTOS</span><span class="chev">›</span></button>` +
    frameCategories().map(cat => {
      const open = openCategories.has(cat.name);
      const subs = getSubcats(cat.id);
      const hasSubs = subs.length > 0;
      return `<div class="accordion-item ${open ? 'open' : ''}">
        <div class="accordion-row">
          <button class="accordion-head accordion-select" data-cat="${escapeHtml(cat.name)}"><span>${escapeHtml(cat.name)}</span></button>
          <button class="accordion-toggle" type="button" data-toggle-cat="${escapeHtml(cat.name)}" aria-expanded="${open ? 'true' : 'false'}" aria-label="DESPLEGAR ${escapeHtml(cat.name)}">${hasSubs ? (open ? '−' : '+') : ''}</button>
        </div>
        <div class="accordion-body">${subs.length
          ? subs.map(s => `<button class="subcat ${activeCat === cat.name && s.name === activeSub ? 'active' : ''}" data-cat="${escapeHtml(cat.name)}" data-sub="${escapeHtml(s.name)}">${escapeHtml(s.name)}</button>`).join('')
          : `<button class="subcat ${activeCat === cat.name && activeSub === 'TODAS' ? 'active' : ''}" data-cat="${escapeHtml(cat.name)}" data-sub="TODAS">VER TODOS</button>`
        }</div>
      </div>`;
    }).join('');

  el.querySelector('[data-cat="TODAS"]').onclick = () => {
    activeCat = 'TODAS'; activeSub = 'TODAS'; setCatalogPanel(true); populateCatalogSortControls(); renderAccordion(); render();
  };

  // El nombre de la categoría filtra el catálogo.
  el.querySelectorAll('.accordion-select[data-cat]').forEach(btn => btn.onclick = () => {
    const cat = btn.dataset.cat;
    activeCat = cat;
    activeSub = 'TODAS';
    openCategories.add(cat);
    setCatalogPanel(true);
    populateCatalogSortControls();
    renderAccordion();
    render();
  });

  // El + / − solo despliega o contrae las subcategorías.
  el.querySelectorAll('.accordion-toggle[data-toggle-cat]').forEach(btn => btn.onclick = (ev) => {
    ev.stopPropagation();
    const cat = btn.dataset.toggleCat;
    if (openCategories.has(cat)) openCategories.delete(cat);
    else openCategories.add(cat);
    renderAccordion();
  });

  el.querySelectorAll('.subcat').forEach(btn => btn.onclick = () => {
    activeCat = btn.dataset.cat;
    activeSub = btn.dataset.sub;
    openCategories.add(activeCat);
    setCatalogPanel(true);
    populateCatalogSortControls();
    renderAccordion();
    render();
  });
}

function discountPercent(p) {
  const base = Number(p.price || 0);
  const value = Number(p.discountValue || 0);
  if (!p.promoActive || !base || value <= 0) return 0;
  return p.discountType === 'VALOR_FIJO' ? Math.max(0, Math.min(100, (value / base) * 100)) : Math.max(0, Number(value));
}

function populateCatalogSortControls() {
  const cat = $('#sortCategory');
  const sub = $('#sortSubcategory');
  if (!cat || !sub) return;

  sub.classList.toggle('hidden', currentCatalog === 'sol');
  if (currentCatalog === 'sol') {
    cat.innerHTML = '<option value="TODAS">CATEGORÍA: TODAS</option>' +
      SUN_CATEGORIES.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    cat.value = activeCat;
    sub.innerHTML = '<option value="TODAS">SUBCATEGORÍA: TODAS</option>';
    return;
  }
  const currentCat = activeCat;
  const currentSub = activeSub;
  cat.innerHTML = '<option value="TODAS">CATEGORÍA: TODAS</option>' +
    frameCategories().map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
  cat.value = currentCat;

  const selectedCat = currentCat === 'TODAS' || currentCat === 'NUEVAS COLECCIONES' ? null : categories.find(c => c.name === currentCat);
  const availableSubs = selectedCat ? getSubcats(selectedCat.id) : frameSubcategories().slice().sort((a,b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.name.localeCompare(b.name));
  sub.innerHTML = '<option value="TODAS">SUBCATEGORÍA: TODAS</option>' +
    availableSubs.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');

  if (currentSub !== 'TODAS') {
    const subRow = subcategories.find(s => s.name === currentSub);
    sub.value = subRow && availableSubs.some(s => s.id === subRow.id) ? subRow.id : 'TODAS';
  } else {
    sub.value = 'TODAS';
  }
}

function render() {
  if (isAdmin() && !$('#admin').classList.contains('hidden')) renderAdminList();
  if (!hasCatalogAccess()) { grid.innerHTML = ''; return; }
  if (!currentCatalog) return;
  if (!catalogReady) {
    $('#count').textContent = loadError ? 'NO SE PUDO CARGAR EL CATÁLOGO' : 'CARGANDO CATÁLOGO…';
    grid.innerHTML = `<div class="empty">${loadError ? 'NO SE PUDO CONECTAR CON EL CATÁLOGO. VERIFICA SUPABASE Y LAS POLÍTICAS RLS.' : 'CARGANDO PRODUCTOS…'}</div>`;
    return;
  }
  const q = normalize($('#search').value);
  let a = products.filter(p => {
    if (!isPublished(p) || lineOf(p) !== currentCatalog) return false;
    const catOk = activeCat === 'TODAS' || (currentCatalog === 'sol' ? sunTags(p).includes(activeCat) :
      (activeCat === NEW_COLLECTION ? p.novedad === true : p.category === activeCat));
    const subOk = currentCatalog === 'sol' || activeSub === 'TODAS' || p.subcategory === activeSub;
    const hay = normalize(`${p.ref} ${p.brand} ${p.model} ${isSun(p) ? '' : p.measures + ' ' + p.material} ${p.desc} ${p.category} ${p.subcategory} ${isSun(p) ? sunTags(p).join(' ') : ''}`);
    return catOk && subOk && hay.includes(q);
  });

  const s = $('#sort').value;
  if (s === 'az') a.sort((x,y) => x.ref.localeCompare(y.ref));
  if (s === 'za') a.sort((x,y) => y.ref.localeCompare(x.ref));

  const discountSort = canSeePrices() ? ($('#sortDiscount')?.value || 'none') : 'none';
  if (discountSort === 'discount_desc') a.sort((x,y) => discountPercent(y) - discountPercent(x) || x.ref.localeCompare(y.ref));
  if (discountSort === 'discount_asc') a.sort((x,y) => discountPercent(x) - discountPercent(y) || x.ref.localeCompare(y.ref));

  $('#count').textContent = `${a.length} PRODUCTO${a.length === 1 ? '' : 'S'}`;
  grid.innerHTML = a.length ? a.map(p => `
    <article class="card${isSun(p) ? ' sun-card' : ''}" data-id="${p.id}">
      <div class="photo">
        ${p.novedad ? `<img class="novedad-star" src="estrella-novedad.png" alt="NUEVA COLECCIÓN">` : ''}
        <img loading="lazy" decoding="async" style="${previewCss(p.preview?.[0], lineOf(p))}" src="${escapeHtml(p.images?.[0] || '')}" alt="${escapeHtml(p.ref)}">
        ${canSeePrices() && p.promoActive && p.discountValue !== '' && p.discountValue !== null && Number(p.discountValue) > 0 ? `<span class="discount-badge">${p.discountType === 'VALOR_FIJO' ? `-$ ${Number(p.discountValue).toLocaleString('es-CO')}` : `-${Number(p.discountValue).toLocaleString('es-CO')}%`}</span>` : ''}
        ${p.images?.length > 1 ? `<span class="photo-count">${p.images.length} FOTOS</span>` : ''}
      </div>
      <div class="info">
        <div class="ref">${escapeHtml(p.ref)}</div>
        <div class="meta">${escapeHtml(p.brand || '')}${p.model ? ' · ' + escapeHtml(p.model) : ''}<br>${escapeHtml(productCategoryLabel(p))}</div>
        ${canSeePrices() && p.price !== '' && p.price !== null && p.price !== undefined ? (() => {
          const base = Number(p.price);
          const final = finalPrice(p);
          const hasDiscount = p.promoActive && p.discountValue !== '' && p.discountValue !== null && Number(p.discountValue) > 0 && final < base;
          return hasDiscount
            ? `<div class="price-block"><div class="price old-price">$ ${base.toLocaleString('es-CO')}</div><div class="price final-price">$ ${final.toLocaleString('es-CO')}</div></div>`
            : `<div class="price">$ ${base.toLocaleString('es-CO')}</div>`;
        })() : ''}
        ${canSeePrices() && p.promoActive ? `<div class="promo-badge">${escapeHtml(p.promoName || 'PROMOCIÓN')}</div>` : ''}
      </div>
    </article>`).join('') : `<div class="empty">NO HAY PRODUCTOS QUE COINCIDAN CON TU BÚSQUEDA.</div>`;

  grid.querySelectorAll('.card').forEach(c => c.onclick = () => detail(products.find(p => String(p.id) === String(c.dataset.id))));
}

function finalPrice(p) {
  const base = Number(p.price || 0);
  if (!p.promoActive || !base || !p.discountValue) return base;
  const d = Number(p.discountValue);
  return p.discountType === 'VALOR_FIJO' ? Math.max(0, base - d) : Math.max(0, base - (base * d / 100));
}

function detail(p) {
  if (!p || !hasCatalogAccess()) return;
  let main = 0;
  const draw = () => {
    const final = finalPrice(p);
    $('#modalContent').innerHTML = `<div class="detail">
      <div>
        <div class="detail-main-photo"><img id="detailMain" src="${escapeHtml(p.images?.[main] || '')}"></div>
        ${(p.images || []).length > 1 ? `<div class="thumbs">${p.images.map((im,i) => `<button class="${i === main ? 'active' : ''}" data-i="${i}"><img src="${escapeHtml(im)}"></button>`).join('')}</div>` : ''}
      </div>
      <div>
        <div class="label">REFERENCIA</div><h2>${escapeHtml(p.ref)}</h2>
        ${p.brand ? `<p class="label">MARCA</p><p>${escapeHtml(p.brand)}</p>` : ''}
        ${p.model ? `<p class="label">MODELO</p><p>${escapeHtml(p.model)}</p>` : ''}
        ${!isSun(p) && p.measures ? `<p class="label">MEDIDAS</p><p>${escapeHtml(p.measures)}</p>` : ''}
        ${!isSun(p) && p.material ? `<p class="label">MATERIAL</p><p>${escapeHtml(p.material)}</p>` : ''}
        <p class="label">${isSun(p) ? 'CATEGORÍAS' : 'CATEGORÍA'}</p><p>${escapeHtml(isSun(p) ? productCategoryLabel(p) : p.category)}</p>
        ${p.subcategory ? `<p class="label">SUBCATEGORÍA</p><p>${escapeHtml(p.subcategory)}</p>` : ''}
        ${p.desc ? `<p class="label">DESCRIPCIÓN</p><p>${escapeHtml(p.desc)}</p>` : ''}
        ${canSeePrices() && p.price !== '' && p.price !== null && p.price !== undefined ? (() => {
          const base = Number(p.price);
          const hasDiscount = p.promoActive && p.discountValue !== '' && p.discountValue !== null && Number(p.discountValue) > 0 && final < base;
          return `<p class="label">PRECIO</p>${hasDiscount ? `<h3 class="old-price">$ ${base.toLocaleString('es-CO')}</h3><h3 class="detail-final-price">$ ${Number(final).toLocaleString('es-CO')}</h3><div class="promo-detail">${escapeHtml(p.promoName || 'PROMOCIÓN')}</div>` : `<h3>$ ${base.toLocaleString('es-CO')}</h3>`}`;
        })() : ''}
      </div>
    </div>`;
    $('#modal').classList.remove('hidden');
    $('#modalContent').querySelectorAll('.thumbs button').forEach(b => b.onclick = () => { main = Number(b.dataset.i); draw(); });
  };
  draw();
}

function renderSunCheckboxes(container) {
  const el = $(container);
  if (!el) return;
  el.innerHTML = SUN_CATEGORIES.map(c => `<label><input type="checkbox" value="${escapeHtml(c)}"><span>${escapeHtml(c)}</span></label>`).join('');
}
function checkedTags(container) {
  return [...$(container).querySelectorAll('input[type=checkbox]:checked')].map(el => el.value);
}
function setCheckedTags(container, tags) {
  $(container).querySelectorAll('input[type=checkbox]').forEach(el => el.checked = tags.includes(el.value));
}
function populateFormReferences() {
  if (!ADMIN_PORTAL) return;
  const cat = $('#pCat');
  const value = cat.value;
  cat.innerHTML = frameCategories().map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (frameCategories().some(c => c.id === value)) cat.value = value;
  updateSubcats();
}
function updateSubcats() {
  const catId = $('#pCat').value;
  const subs = getSubcats(catId);
  $('#pSubcat').innerHTML = `<option value="">SIN SUBCATEGORÍA</option>` + subs.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
}
function updateFormCatalog() {
  const line = $('#pCatalog').value === 'sol' ? 'sol' : 'monturas';
  const solar = line === 'sol';
  if (line !== formPreviewLine) {
    const oldDefault = defaultPreview(formPreviewLine);
    // Si se sube la foto antes de elegir el catálogo, usar el encuadre adecuado.
    // Los ajustes realizados manualmente por el administrador se respetan.
    previewSettings = selectedImages.map((item,i) => {
      const c = previewSettings[i] || item.preview || oldDefault;
      return samePreview(c, oldDefault) ? defaultPreview(line) : {...c};
    });
    formPreviewLine = line;
    renderPreviews(); renderCropEditor();
  }
  $('#productForm').classList.toggle('sun-preview', solar);
  $('#cropRatioHint').classList.toggle('hidden', !solar);
  $('#measureField').classList.toggle('hidden', solar);
  $('#materialField').classList.toggle('hidden', solar);
  $('#pMeasures').disabled = solar;
  $('#pMaterial').disabled = solar;
  $('#frameCategoryField').classList.toggle('hidden', solar);
  $('#frameSubcategoryField').classList.toggle('hidden', solar);
  $('#sunCategoryField').classList.toggle('hidden', !solar);
  const novelty = $('#pSunCategories').querySelector(`input[value="${NEW_COLLECTION}"]`);
  if (novelty) novelty.checked = $('#pNovedad').checked;
}
function adminDefaultCatalog() {
  const chosen = $('#adminCatalogFilter')?.value;
  return chosen === 'sol' || (chosen === 'todos' && currentCatalog === 'sol') ? 'sol' : 'monturas';
}
function updateImportCatalog() {
  $('#importSunFields').classList.toggle('hidden', $('#importCatalog').value !== 'sol');
}

function resetForm() {
  editingId = null; selectedImages = []; previewSettings = []; cropIndex = 0;
  $('#formTitle').textContent = 'NUEVO PRODUCTO';
  ['#pRef','#pModel','#pMeasures','#pMaterial','#pPrice','#pDesc','#pPromoName','#pPromoValue','#pPromoStart','#pPromoEnd'].forEach(s => { if ($(s)) $(s).value = ''; });
  $('#pBrand').value = '';
  $('#pCatalog').value = adminDefaultCatalog();
  formPreviewLine = $('#pCatalog').value;
  if (frameCategories()[0]) $('#pCat').value = frameCategories()[0].id;
  updateSubcats();
  $('#pNovedad').checked = false;
  $('#pVisible').checked = true;
  setCheckedTags('#pSunCategories', []);
  updateFormCatalog();
  $('#pPromoActive').checked = false;
  $('#pDiscountType').value = 'PORCENTAJE';
  togglePromotionFields();
  renderPreviews(); renderCropEditor();
}

function sourceOf(item) { return item?.url || ''; }

function openForm(p = null) {
  if (!isAdmin() || savingProduct || importingProducts) return;
  if (p) {
    editingId = p.id;
    formPreviewLine = lineOf(p);
    selectedImages = (p.imageRecords || []).map(img => ({ kind:'existing', id:img.id, url:img.image_url, storagePath:img.storage_path, preview:previewFromRecord(img, formPreviewLine) }));
    previewSettings = selectedImages.map(i => ({...i.preview}));
    cropIndex = 0;
    $('#formTitle').textContent = 'EDITAR PRODUCTO';
    $('#pRef').value = p.ref || '';
    $('#pBrand').value = p.brand || '';
    $('#pModel').value = p.model || '';
    $('#pMeasures').value = p.measures || '';
    $('#pMaterial').value = p.material || '';
    $('#pPrice').value = p.price ?? '';
    $('#pDesc').value = p.desc || '';
    $('#pCatalog').value = lineOf(p);
    $('#pCat').value = isSun(p) ? (frameCategories()[0]?.id || '') : (p.categoryId || '');
    updateSubcats();
    $('#pSubcat').value = p.subcategoryId || '';
    $('#pNovedad').checked = Boolean(p.novedad);
    $('#pVisible').checked = isPublished(p);
    setCheckedTags('#pSunCategories', sunTags(p));
    updateFormCatalog();
    $('#pPromoActive').checked = p.promoActive;
    $('#pPromoName').value = p.promoName || '';
    $('#pDiscountType').value = p.discountType || 'PORCENTAJE';
    $('#pPromoValue').value = p.discountValue ?? '';
    $('#pPromoStart').value = p.promoStart || '';
    $('#pPromoEnd').value = p.promoEnd || '';
  } else {
    resetForm();
  }
  ensurePreviewSettings(); renderPreviews(); renderCropEditor(); togglePromotionFields();
  const form = $('#productForm');
  form.classList.remove('hidden');

  // Al editar una referencia, lleva el formulario a la vista automáticamente
  // dentro del panel de administración y deja el cursor listo en la referencia.
  {
    requestAnimationFrame(() => {
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#pRef')?.focus({ preventScroll: true });
    });
  }
}

function ensurePreviewSettings() {
  previewSettings = selectedImages.map((item,i) => ({...(previewSettings[i] || item.preview || formDefaultPreview())}));
  if (cropIndex >= selectedImages.length) cropIndex = Math.max(0, selectedImages.length - 1);
}

function renderPreviews() {
  ensurePreviewSettings();
  const el = $('#previewSlots');
  el.innerHTML = selectedImages.map((im,i) => `<div class="preview-slot ${i === cropIndex ? 'selected' : ''}" data-i="${i}">
    <img src="${escapeHtml(sourceOf(im))}"><button type="button" data-i="${i}">×</button><small>FOTO ${i+1}</small>
  </div>`).join('');
  el.querySelectorAll('.preview-slot').forEach(b => b.onclick = e => { if (e.target.tagName === 'BUTTON') return; cropIndex = Number(b.dataset.i); renderPreviews(); renderCropEditor(); });
  el.querySelectorAll('button').forEach(b => b.onclick = e => { e.stopPropagation(); const idx = Number(b.dataset.i); selectedImages.splice(idx,1); previewSettings.splice(idx,1); if (cropIndex >= selectedImages.length) cropIndex = Math.max(0, selectedImages.length - 1); renderPreviews(); renderCropEditor(); });
}

function renderCropEditor() {
  const wrap = $('#cropEditor');
  if (!wrap) return;
  ensurePreviewSettings();
  if (!selectedImages.length) { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  const c = previewSettings[cropIndex] || formDefaultPreview();
  $('#cropImageSelect').innerHTML = selectedImages.map((im,i) => `<button type="button" class="crop-thumb ${i === cropIndex ? 'active' : ''}" data-i="${i}"><img src="${escapeHtml(sourceOf(im))}"><span>FOTO ${i+1}</span></button>`).join('');
  $('#cropStageImg').src = sourceOf(selectedImages[cropIndex]);
  $('#cropStageImg').style.cssText = previewCss(c, formPreviewLine);
  $('#cropX').value = c.x; $('#cropY').value = c.y; $('#cropZoom').value = Math.round(c.zoom * 100);
  $('#cropXValue').textContent = `${Math.round(c.x)}%`; $('#cropYValue').textContent = `${Math.round(c.y)}%`; $('#cropZoomValue').textContent = `${Math.round(c.zoom * 100)}%`;
  $('#cropImageSelect').querySelectorAll('.crop-thumb').forEach(b => b.onclick = () => { cropIndex = Number(b.dataset.i); renderCropEditor(); renderPreviews(); });
}

function updateCrop() {
  if (!selectedImages.length) return;
  previewSettings[cropIndex] = { x:Number($('#cropX').value), y:Number($('#cropY').value), zoom:Number($('#cropZoom').value)/100 };
  const c = previewSettings[cropIndex];
  $('#cropStageImg').style.cssText = previewCss(c, formPreviewLine);
  $('#cropXValue').textContent = `${Math.round(c.x)}%`; $('#cropYValue').textContent = `${Math.round(c.y)}%`; $('#cropZoomValue').textContent = `${Math.round(c.zoom * 100)}%`;
  renderPreviews();
}

function resetCrop() {
  if (!selectedImages.length) return;
  previewSettings[cropIndex] = formDefaultPreview();
  renderCropEditor(); renderPreviews();
}

function saveCurrentCrop() {
  if (!selectedImages.length) return;
  $('#importInfo').textContent = 'AJUSTE DE PREVISUALIZACIÓN LISTO. PULSA GUARDAR PRODUCTO PARA APLICARLO.';
}

async function addImages(files) {
  for (const f of [...files]) {
    if (selectedImages.length >= 3) break;
    if (f.type.startsWith('image/')) selectedImages.push({ kind:'new', file:f, url:URL.createObjectURL(f), preview:formDefaultPreview() });
  }
  ensurePreviewSettings(); renderPreviews(); renderCropEditor();
  if ([...files].length > 3) $('#importInfo').textContent = 'MÁXIMO 3 FOTOS POR REFERENCIA.';
}

function slugify(v) {
  return normalize(v).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'') || 'producto';
}

function fileExt(file) {
  const name = file?.name || '';
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : 'jpg';
  return /^[a-z0-9]+$/.test(ext) ? ext : 'jpg';
}

async function uploadImage(productId, file, order) {
  const path = `${productId}/${crypto.randomUUID()}-${order}.${fileExt(file)}`;
  const { error: uploadError } = await sb.storage.from(STORAGE_BUCKET).upload(path, file, { contentType:file.type || 'image/jpeg', upsert:false });
  if (uploadError) throw uploadError;
  const { data: publicData } = sb.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return { path, url:publicData.publicUrl };
}

async function removeStoragePaths(paths) {
  const clean = paths.filter(Boolean);
  if (!clean.length) return;
  const { error } = await sb.storage.from(STORAGE_BUCKET).remove(clean);
  if (error) console.warn('NO SE PUDIERON ELIMINAR ALGUNAS IMÁGENES:', error);
}

async function saveProduct() {
  if (!isAdmin() || !catalogReady || savingProduct || importingProducts) return;
  savingProduct = true;
  $('#saveProduct').disabled = true;
  try { await saveProductImpl(); }
  catch (e) { showError(e.message || e); }
  finally { savingProduct = false; $('#saveProduct').disabled = false; }
}
async function saveProductImpl() {
  if (!selectedImages.length) return showError('AGREGA AL MENOS UNA FOTO.');
  if (selectedImages.length > 3) return showError('MÁXIMO 3 FOTOS POR REFERENCIA.');
  const ref = normalize($('#pRef').value.trim());
  if (!ref) return showError('LA REFERENCIA ES OBLIGATORIA.');
  const solar = $('#pCatalog').value === 'sol';
  const sol = sunCategory();
  const tags = solar ? checkedTags('#pSunCategories') : [];
  if (solar && !sol) return showError('PRIMERO EJECUTA LA ACTUALIZACIÓN SQL V24 EN SUPABASE.');
  if (solar && !tags.length) return showError('SELECCIONA AL MENOS UNA CATEGORÍA DE GAFAS DE SOL.');
  if (!solar && !$('#pCat').value) return showError('SELECCIONA UNA CATEGORÍA.');
  const previous = products.find(p => p.id === editingId);

  const duplicateQuery = await sb.from('products').select('id').eq('referencia', ref).neq('id', editingId || '00000000-0000-0000-0000-000000000000').limit(1);
  if (duplicateQuery.error) return showError(duplicateQuery.error.message);
  if (duplicateQuery.data?.length) return showError('YA EXISTE UNA REFERENCIA IGUAL. EDITA EL PRODUCTO EXISTENTE.');

  let brandId;
  try {
    brandId = await resolveBrandId($('#pBrand').value);
  } catch (e) {
    return showError(`NO SE PUDO GUARDAR LA MARCA: ${e.message || e}`);
  }

  const payload = {
    referencia: ref,
    brand_id: brandId,
    modelo: normalizeNullable($('#pModel').value),
    descripcion: normalizeNullable($('#pDesc').value),
    category_id: solar ? sol.id : $('#pCat').value,
    subcategory_id: solar ? null : ($('#pSubcat').value || null),
    categorias_sol: tags.filter(c => c !== NEW_COLLECTION),
    ...(!solar ? {
      material: normalizeNullable($('#pMaterial').value),
      medidas: normalizeNullable($('#pMeasures').value)
    } : {}),
    precio_base: $('#pPrice').value === '' ? null : Number($('#pPrice').value),
    novedad: $('#pNovedad').checked,
    promocion_activa: $('#pPromoActive').checked,
    nombre_promocion: normalizeNullable($('#pPromoName').value),
    tipo_descuento: $('#pDiscountType').value,
    valor_descuento: $('#pPromoValue').value === '' ? null : Number($('#pPromoValue').value),
    fecha_inicio_promocion: $('#pPromoStart').value || null,
    fecha_fin_promocion: $('#pPromoEnd').value || null,
    activo: $('#pVisible').checked ? true : (previous?.activo ?? true),
    visible: $('#pVisible').checked
  };

  let productId = editingId;
  let oldPaths = [];
  let uploadedPaths = [];
  let oldImageRecords = [];

  if (editingId) {
    const old = products.find(p => p.id === editingId);
    oldImageRecords = (old?.imageRecords || []).map(i => ({ ...i }));
    const retainedPaths = selectedImages.filter(i => i.kind === 'existing').map(i => i.storagePath).filter(Boolean);
    oldPaths = oldImageRecords.map(i => i.storage_path).filter(Boolean).filter(path => !retainedPaths.includes(path));
    const { data: updatedProduct, error } = await sb.from('products').update(payload).eq('id', editingId).select('id').single();
    if (error) return showError(error.message);
    if (!updatedProduct?.id) return showError('NO SE ENCONTRÓ EL PRODUCTO QUE SE ESTÁ EDITANDO. RECARGA EL CATÁLOGO Y VUELVE A INTENTARLO.');
    productId = updatedProduct.id;
  } else {
    const { data, error } = await sb.from('products').insert(payload).select('id').single();
    if (error) return showError(error.message);
    productId = data.id;
  }
  const sameImages = Boolean(editingId) && oldImageRecords.length === selectedImages.length &&
    selectedImages.every((item,i) => {
      const old = oldImageRecords[i], cfg = previewSettings[i] || item.preview || formDefaultPreview();
      return item.kind === 'existing' && item.id === old.id &&
        samePreview(previewFromRecord(old, previous ? lineOf(previous) : formPreviewLine), cfg);
    });
  if (sameImages) {
    finishProductSave(`PRODUCTO ACTUALIZADO. ${payload.visible && payload.activo ? 'VISIBLE EN EL CATÁLOGO.' : 'OCULTO DEL CATÁLOGO PÚBLICO.'}`);
    await refreshCatalog().catch(e => showError('PRODUCTO GUARDADO. RECARGA PARA ACTUALIZAR LA LISTA.'));
    return;
  }

  let rowsDeleted = false;
  try {
    const rows = [];
    for (let i = 0; i < selectedImages.length; i++) {
      const item = selectedImages[i];
      let uploaded;
      if (item.kind === 'new') {
        uploaded = await uploadImage(productId, item.file, i + 1);
        uploadedPaths.push(uploaded.path);
      } else uploaded = { path:item.storagePath, url:item.url };
      const cfg = previewSettings[i] || item.preview || formDefaultPreview();
      rows.push({
        product_id: productId,
        image_url: uploaded.url,
        storage_path: uploaded.path,
        image_order: i + 1,
        image_type: i === 0 ? 'PRODUCTO' : (i === 1 ? 'DETALLE' : 'FICHA'),
        preview_x: Number(cfg.x ?? formDefaultPreview().x),
        preview_y: Number(cfg.y ?? formDefaultPreview().y),
        preview_zoom: Number(cfg.zoom ?? formDefaultPreview().zoom)
      });
    }

    if (!rows.length) throw new Error('NO SE GENERARON REGISTROS DE IMAGEN.');

    if (editingId) {
      const { error: delRowsError } = await sb.from('product_images').delete().eq('product_id', productId);
      if (delRowsError) throw delRowsError;
      rowsDeleted = true;
    }
    const { error: imageInsertError } = await sb.from('product_images').insert(rows);
    if (imageInsertError) throw imageInsertError;

    // VERIFICACIÓN OBLIGATORIA: no damos por guardado el producto hasta
    // comprobar que Supabase realmente registró todas sus imágenes.
    const { data: savedImages, error: verifyError } = await sb
      .from('product_images')
      .select('id,product_id,image_url,storage_path,image_order')
      .eq('product_id', productId)
      .order('image_order');
    if (verifyError) throw new Error(`NO SE PUDO VERIFICAR LAS FOTOS EN SUPABASE: ${verifyError.message || verifyError}`);

    const validSavedImages = (savedImages || []).filter(img =>
      img.product_id === productId && img.image_url && img.storage_path
    );
    if (validSavedImages.length !== rows.length) {
      throw new Error(`SUPABASE NO REGISTRÓ TODAS LAS FOTOS. SE ESPERABAN ${rows.length} Y SE ENCONTRARON ${validSavedImages.length}.`);
    }

    if (editingId) await removeStoragePaths(oldPaths);

    finishProductSave(editingId
      ? `PRODUCTO ACTUALIZADO CON ${validSavedImages.length} FOTO${validSavedImages.length === 1 ? '' : 'S'}.`
      : `PRODUCTO GUARDADO CON ${validSavedImages.length} FOTO${validSavedImages.length === 1 ? '' : 'S'}.`);
  } catch (e) {
    console.error(e);

    // Rollback de seguridad: eliminamos las imágenes nuevas que sí llegaron
    // a Storage y los registros que pudieran haber quedado a medias.
    await removeStoragePaths(uploadedPaths);
    if (productId && (!editingId || rowsDeleted)) {
      await sb.from('product_images').delete().eq('product_id', productId);
    }

    // Si estábamos editando, restauramos los registros anteriores.
    // Sus archivos originales NO se borran hasta que la nueva versión haya
    // pasado la verificación, por lo que se pueden recuperar sin pérdida.
    if (editingId && rowsDeleted && oldImageRecords.length) {
      const restoreRows = oldImageRecords.map(({ id, product_id, image_url, storage_path, image_order, image_type, preview_x, preview_y, preview_zoom }) => ({
        ...(id ? { id } : {}),
        product_id, image_url, storage_path, image_order, image_type,
        preview_x: Number(preview_x ?? 0),
        preview_y: Number(preview_y ?? 50),
        preview_zoom: Number(preview_zoom ?? 1.55)
      }));
      const { error: restoreError } = await sb.from('product_images').insert(restoreRows);
      if (restoreError) console.error('NO SE PUDIERON RESTAURAR LAS FOTOS ANTERIORES:', restoreError);
    }

    if (!editingId && productId) await sb.from('products').delete().eq('id', productId);
    await refreshCatalog().catch(() => {});
    showError(`NO SE PUDO GUARDAR COMPLETAMENTE EL PRODUCTO. ${e.message || e}`);
    return;
  }
  await refreshCatalog().catch(() => showError('PRODUCTO GUARDADO. RECARGA PARA ACTUALIZAR LA LISTA.'));
}

function finishProductSave(message) {
  $('#importInfo').textContent = message;
  $('#productForm').classList.add('hidden');
  editingId = null;
  selectedImages.forEach(img => { if (img.kind === 'new') URL.revokeObjectURL(img.url); });
  selectedImages = []; previewSettings = [];
  renderPreviews(); renderCropEditor();
}

async function importFiles(files) {
  if (!isAdmin()) return showError('INICIA SESIÓN COMO ADMINISTRADOR.');
  if (importingProducts || savingProduct) return;
  const solar = $('#importCatalog').value === 'sol';
  const tags = solar ? checkedTags('#importSunCategories') : [];
  if (solar && (!sunCategory() || !tags.length)) return showError('CONFIGURA LAS CATEGORÍAS DE GAFAS DE SOL ANTES DE IMPORTAR.');
  const arr = [...files].filter(f => f.type.startsWith('image/'));
  if (!arr.length) return;
  importingProducts = true;
  $('#chooseImportFolder').disabled = true;
  const seen = new Set(products.map(p => normalize(p.ref)));
  let added = 0, skipped = 0, failed = 0;
  for (const f of arr) {
    const ref = normalize(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    if (seen.has(ref)) { skipped++; continue; }
    let p = null, uploaded = null;
    try {
      const pathText = normalize(f.webkitRelativePath || '');
      const cat = solar ? sunCategory() : (frameCategories().find(c => pathText.includes('/' + normalize(c.name) + '/')) || frameCategories()[0]);
      const sub = !solar && cat ? getSubcats(cat.id).find(s => pathText.includes('/' + normalize(s.name) + '/')) : null;
      const { data: insertedProduct, error } = await sb.from('products').insert({
        referencia: ref || 'SIN REFERENCIA',
        brand_id: null,
        modelo: null,
        descripcion: null,
        category_id: cat?.id || null,
        subcategory_id: sub?.id || null,
        categorias_sol: tags.filter(c => c !== NEW_COLLECTION),
        novedad: solar && tags.includes(NEW_COLLECTION),
        material: null,
        medidas: null,
        precio_base: null,
        activo: true,
        visible: true
      }).select('id').single();
      if (error) throw error;
      p = insertedProduct;
      uploaded = await uploadImage(p.id, f, 1);
      const cfg = defaultPreview(solar ? 'sol' : 'monturas');
      const { error: imgError } = await sb.from('product_images').insert({
        product_id:p.id, image_url:uploaded.url, storage_path:uploaded.path, image_order:1, image_type:'PRODUCTO',
        preview_x:cfg.x, preview_y:cfg.y, preview_zoom:cfg.zoom
      });
      if (imgError) throw imgError;

      const { data: verifiedImportImage, error: verifyImportError } = await sb
        .from('product_images')
        .select('id,image_url,storage_path')
        .eq('product_id', p.id)
        .eq('image_order', 1)
        .maybeSingle();
      if (verifyImportError) throw verifyImportError;
      if (!verifiedImportImage?.image_url || !verifiedImportImage?.storage_path) {
        throw new Error('LA FOTO NO QUEDÓ CONFIRMADA EN SUPABASE.');
      }
      added++; seen.add(ref);
    } catch (e) {
      console.error(e);
      failed++;
      // Evita dejar productos huérfanos cuando la foto no se pudo registrar.
      // El archivo de Storage puede eliminarse si llegó a subirse.
      try {
        if (typeof p !== 'undefined' && p?.id) await sb.from('product_images').delete().eq('product_id', p.id);
        if (typeof uploaded !== 'undefined' && uploaded?.path) await removeStoragePaths([uploaded.path]);
        if (typeof p !== 'undefined' && p?.id) await sb.from('products').delete().eq('id', p.id);
      } catch (rollbackError) {
        console.error('ERROR EN ROLLBACK DE IMPORTACIÓN:', rollbackError);
      }
    }
  }
  try { await refreshCatalog(); }
  catch (e) { showError('IMPORTACIÓN FINALIZADA. RECARGA EL CATÁLOGO PARA ACTUALIZAR LA LISTA.'); }
  finally { importingProducts = false; $('#chooseImportFolder').disabled = false; }
  $('#importOptions').classList.add('hidden');
  $('#importInfo').textContent = `IMPORTADAS: ${added}. OMITIDAS: ${skipped}. CON ERROR: ${failed}.`;
}

function renderAdminList() {
  if (!isAdmin()) return;
  const el = $('#adminList');
  if (!el) return;
  const query = normalize($('#adminSearch').value);
  const line = $('#adminCatalogFilter').value;
  const status = $('#adminVisibilityFilter').value;
  const list = products.filter(p =>
    (line === 'todos' || lineOf(p) === line) &&
    (status === 'todos' || (status === 'visible' ? isPublished(p) : !isPublished(p))) &&
    normalize(`${p.ref} ${p.brand} ${p.model} ${productCategoryLabel(p)}`).includes(query)
  ).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
  $('#adminListCount').textContent = `${list.length} REFERENCIA${list.length === 1 ? '' : 'S'} · ${list.filter(isPublished).length} VISIBLES · ${list.filter(p => !isPublished(p)).length} OCULTAS`;
  el.innerHTML = list.length ? list.map(p => `<div class="admin-row">
    <img loading="lazy" decoding="async" src="${escapeHtml(p.images?.[0] || '')}" alt="">
    <div class="admin-product-info"><strong>${escapeHtml(p.ref)}</strong><small>${escapeHtml(catalogName(lineOf(p)))} · ${escapeHtml(p.brand || 'SIN MARCA')} · ${escapeHtml(productCategoryLabel(p))} · ${(p.images || []).length} FOTO(S)</small><span class="product-state ${isPublished(p) ? 'is-visible' : 'is-hidden'}">${isPublished(p) ? 'VISIBLE' : 'OCULTO'}</span></div>
    <div class="row-actions"><button type="button" class="visibility-toggle" data-id="${p.id}">${isPublished(p) ? 'DESACTIVAR' : 'ACTIVAR'}</button><button class="edit" data-id="${p.id}">EDITAR</button><button class="delete" data-id="${p.id}">ELIMINAR</button></div>
  </div>`).join('') : `<div class="empty">NO HAY PRODUCTOS QUE COINCIDAN CON LOS FILTROS.</div>`;

  el.querySelectorAll('.edit').forEach(b => b.onclick = () => openForm(products.find(p => String(p.id) === String(b.dataset.id))));
  el.querySelectorAll('.visibility-toggle').forEach(b => b.onclick = () => toggleVisibility(b));
  el.querySelectorAll('.delete').forEach(b => b.onclick = async () => {
    if (!isAdmin() || savingProduct || importingProducts) return;
    if (!confirm('¿ELIMINAR ESTE PRODUCTO?')) return;
    const p = products.find(x => String(x.id) === String(b.dataset.id));
    if (!p) return;
    const { error } = await sb.from('products').delete().eq('id', p.id);
    if (error) return showError(error.message);
    await removeStoragePaths((p.imageRecords || []).map(i => i.storage_path));
    await refreshCatalog();
  });
}
async function toggleVisibility(button) {
  if (!isAdmin() || savingProduct || importingProducts) return;
  const p = products.find(x => String(x.id) === String(button.dataset.id));
  if (!p) return;
  const activate = !isPublished(p);
  button.disabled = true;
  button.textContent = 'GUARDANDO…';
  try {
    const payload = activate ? {visible:true, activo:true} : {visible:false};
    const {data, error} = await sb.from('products').update(payload).eq('id', p.id)
      .select('id,activo,visible').single();
    if (error) throw error;
    if (!data || (data.visible === true && data.activo === true) !== activate) throw new Error('NO SE CONFIRMÓ EL CAMBIO DE VISIBILIDAD.');
    p.visible = data.visible === true; p.activo = data.activo === true;
    if (editingId === p.id) $('#pVisible').checked = isPublished(p);
    $('#importInfo').textContent = `${p.ref} · ${activate ? 'ACTIVADO EN EL CATÁLOGO PÚBLICO' : 'DESACTIVADO. SE CONSERVAN SUS FOTOS Y DATOS.'}`;
    render();
  } catch(e) {
    showError(`NO SE PUDO CAMBIAR LA VISIBILIDAD: ${e.message || e}`);
    renderAdminList();
  }
}

function togglePromotionFields() {
  const active = $('#pPromoActive')?.checked;
  $('#promotionFields')?.classList.toggle('hidden', !active);
}

// V27: el público al detal usa una RPC sin datos monetarios, sin PIN ni token.
// Mayoristas conservan el PIN y la validación de sesión de Supabase.
// Una recarga siempre muestra la selección de tipo de catálogo.
function clearCatalogData() {
  products = []; categories = []; subcategories = []; brands = [];
  catalogReady = false; loadError = false; currentCatalog = null;
  activeCat = 'TODAS'; activeSub = 'TODAS';
  grid.innerHTML = '';
  $('#modalContent').innerHTML = '';
  $('#modal').classList.add('hidden');
  $('#catalogHome').classList.remove('hidden');
  $('#catalogNavigation').classList.add('hidden');
  $('#catalogLayout').classList.add('hidden');
  $('#count').textContent = '';
  document.body.classList.add('home-view');
}
function resetPublicAccess(message = '') {
  if (ADMIN_PORTAL) return;
  publicGeneration++;
  publicToken = null; publicProfile = null;
  if (publicTimer) clearInterval(publicTimer);
  publicTimer = null;
  clearCatalogData();
  document.body.classList.add('public-access-locked');
  $('#publicAccessBar').classList.add('hidden');
  $('#pinGate').classList.remove('hidden');
  $('#accessChoice').classList.remove('hidden');
  $('#pinForm').classList.add('hidden');
  $('#publicPin').value = '';
  $('#sortDiscount').classList.add('hidden');
  $('#pinError').textContent = '';
  $('#accessChoiceMessage').textContent = message;
}
function setPublicBusy(busy) {
  publicLoginBusy = busy;
  for (const id of ['#chooseWholesale','#chooseRetail','#pinSubmit','#backAccessChoice']) $(id).disabled = busy;
}
function showWholesalePin() {
  if (ADMIN_PORTAL || publicLoginBusy) return;
  resetPublicAccess();
  $('#accessChoice').classList.add('hidden');
  $('#pinForm').classList.remove('hidden');
  $('#publicPin').focus();
}
function showAccessChoices() {
  if (ADMIN_PORTAL || publicLoginBusy) return;
  resetPublicAccess();
  $('#chooseWholesale').focus();
}
async function rpcData(name,args = {}) {
  const {data,error} = await sb.rpc(name,args);
  if (error) throw new Error(error.message || 'NO SE PUDO CONECTAR CON SUPABASE.');
  return data;
}
async function loadPublicCatalog(profile,token,generation) {
  if (ADMIN_PORTAL || !['mayorista','detal'].includes(profile) || (profile === 'mayorista' && !token)) return false;
  const rows = [], images = [];
  let offset = 0, references = null;
  const pageSize = 150;
  const wholesale = profile === 'mayorista';
  for (;;) {
    const args = {p_offset:offset,p_limit:pageSize};
    if (wholesale) args.p_token = token;
    const page = await rpcData(wholesale ? 'maxigafas_v26_catalog' : 'maxigafas_v27_retail_catalog',args);
    if (generation !== publicGeneration) return false;
    if (!page?.ok || page.profile !== profile) {
      resetPublicAccess(wholesale ? 'TU ACCESO TERMINÓ. INGRESA EL PIN NUEVAMENTE.' : 'NO SE PUDO CARGAR EL CATÁLOGO. INTENTA NUEVAMENTE.');
      return false;
    }
    if (!Array.isArray(page.products) || !Array.isArray(page.images)) throw new Error('RESPUESTA DEL CATÁLOGO NO VÁLIDA.');
    // Defensa adicional: no aceptar una respuesta al detal que contenga valores monetarios.
    if (!wholesale && page.products.some(p => ['precio_base','promocion_activa','nombre_promocion','tipo_descuento','valor_descuento','fecha_inicio_promocion','fecha_fin_promocion'].some(k => Object.prototype.hasOwnProperty.call(p,k))))
      throw new Error('RESPUESTA AL DETAL NO VÁLIDA.');
    if (offset === 0) references = page;
    rows.push(...page.products); images.push(...page.images);
    if (!page.has_more || page.products.length === 0) break;
    offset += page.products.length;
  }
  // Validar la sesión mayorista después de completar todas las páginas.
  if (wholesale) {
    const state = await rpcData('maxigafas_v26_session',{p_token:token});
    if (generation !== publicGeneration) return false;
    if (!state?.ok || state.profile !== 'mayorista') {
      resetPublicAccess('TU ACCESO TERMINÓ. INGRESA EL PIN NUEVAMENTE.');
      return false;
    }
  }
  publicToken = wholesale ? token : null; publicProfile = profile;
  categories = references?.categories || []; brands = references?.brands || [];
  subcategories = references?.subcategories || [];
  applyProductRows(rows,images);
  catalogReady = true; loadError = false;
  $('#pinGate').classList.add('hidden');
  document.body.classList.remove('public-access-locked');
  $('#publicAccessLabel').textContent = wholesale ? 'CATÁLOGO MAYORISTA' : 'CATÁLOGO AL DETAL';
  $('#publicAccessBar').classList.remove('hidden');
  $('#sortDiscount').classList.toggle('hidden',!canSeePrices());
  $('#sortDiscount').value = 'none';
  populateCatalogSortControls(); renderAccordion(); render();
  if (publicTimer) clearInterval(publicTimer);
  publicTimer = wholesale ? setInterval(checkPublicSession,60000) : null;
  window.scrollTo({top:0,behavior:'instant'});
  return true;
}
async function enterRetail() {
  if (ADMIN_PORTAL || publicLoginBusy) return;
  resetPublicAccess();
  setPublicBusy(true);
  const generation = ++publicGeneration;
  $('#accessChoiceMessage').textContent = 'CARGANDO CATÁLOGO…';
  try { await loadPublicCatalog('detal',null,generation); }
  catch (_) {
    if (generation === publicGeneration) resetPublicAccess('NO SE PUDO CARGAR EL CATÁLOGO. INTENTA NUEVAMENTE O CONTACTA A MAXIGAFAS.');
  } finally { setPublicBusy(false); }
}
async function checkPublicSession() {
  if (ADMIN_PORTAL || !publicToken || publicChecking) return;
  publicChecking = true;
  const token = publicToken, generation = publicGeneration;
  try {
    const state = await rpcData('maxigafas_v26_session',{p_token:token});
    if (generation !== publicGeneration) return;
    if (!state?.ok || state.profile !== publicProfile) resetPublicAccess('TU ACCESO TERMINÓ. INGRESA EL PIN NUEVAMENTE.');
  } catch (_) {
    if (generation === publicGeneration) resetPublicAccess('NO FUE POSIBLE VALIDAR EL ACCESO. INGRESA EL PIN NUEVAMENTE.');
  } finally { publicChecking = false; }
}
async function loginPublic(e) {
  e?.preventDefault();
  if (ADMIN_PORTAL || publicLoginBusy || $('#pinForm').classList.contains('hidden')) return;
  const pin = $('#publicPin').value;
  if (!pin || /[^A-Za-z0-9]/.test(pin)) {
    $('#pinError').textContent = 'INGRESA UNA CLAVE CON LETRAS Y/O NÚMEROS.'; return;
  }
  setPublicBusy(true);
  const generation = ++publicGeneration;
  $('#pinError').textContent = 'VALIDANDO ACCESO…';
  let issuedToken = null;
  try {
    const result = await rpcData('maxigafas_v26_login',{p_pin:pin});
    $('#publicPin').value = '';
    if (generation !== publicGeneration) return;
    if (!result?.ok || result.profile !== 'mayorista' || !/^[a-f0-9]{64}$/.test(result.token || '')) {
      $('#pinError').textContent = result?.code === 'locked' ? 'DEMASIADOS INTENTOS. ESPERA UNOS MINUTOS Y VUELVE A INTENTAR.' :
        result?.code === 'setup' ? 'EL PIN MAYORISTA TODAVÍA NO ESTÁ CONFIGURADO. CONTACTA A MAXIGAFAS.' : 'PIN INCORRECTO. VERIFICA E INTENTA NUEVAMENTE.';
      if (result?.ok && result.token) { try { await rpcData('maxigafas_v26_logout',{p_token:result.token}); } catch (_) {} }
      return;
    }
    issuedToken = result.token;
    $('#pinError').textContent = 'CARGANDO CATÁLOGO…';
    const loaded = await loadPublicCatalog('mayorista',issuedToken,generation);
    if (loaded) issuedToken = null;
  } catch (_) {
    if (generation === publicGeneration) {
      $('#publicPin').value = '';
      $('#pinError').textContent = 'NO SE PUDO VALIDAR EL ACCESO. INTENTA NUEVAMENTE O CONTACTA A MAXIGAFAS.';
    }
  } finally {
    if (issuedToken) { try { await rpcData('maxigafas_v26_logout',{p_token:issuedToken}); } catch (_) {} }
    setPublicBusy(false);
  }
}
async function logoutPublic() {
  if (ADMIN_PORTAL) return;
  const token = publicToken;
  resetPublicAccess();
  if (token) {
    try { await rpcData('maxigafas_v26_logout',{p_token:token}); }
    catch (_) {} // El navegador ya no conserva el token ni los productos.
  }
  if (publicProfile === null) $('#chooseWholesale').focus();
}
function clearPinManagement() {
  if (!ADMIN_PORTAL) return;
  $('#pinManagement').classList.add('hidden');
  $('#managePinsBtn').setAttribute('aria-expanded','false');
  $('#managePinsBtn').innerHTML = 'GESTIONAR PIN DE ACCESO <span aria-hidden="true">+</span>';
  ['#wholesalePin','#wholesaleConfirm'].forEach(s => $(s).value = '');
  $('#wholesalePinMessage').textContent = '';
}
async function refreshPinStatus() {
  if (!isAdmin()) return;
  const status = await rpcData('maxigafas_v26_admin_status');
  if (!isAdmin()) return;
  if (!status?.ok) throw new Error('NO SE PUDO COMPROBAR EL PIN.');
  $('#wholesalePinStatus').textContent = status.mayorista ? 'CONFIGURADO' : 'SIN CONFIGURAR';
  $('#wholesalePinStatus').classList.toggle('is-configured',Boolean(status.mayorista));
}
async function togglePinManagement() {
  if (!isAdmin()) return;
  const panel = $('#pinManagement');
  const open = panel.classList.contains('hidden');
  if (!open) { clearPinManagement(); return; }
  panel.classList.remove('hidden');
  $('#managePinsBtn').setAttribute('aria-expanded','true');
  $('#managePinsBtn').innerHTML = 'GESTIONAR PIN DE ACCESO <span aria-hidden="true">−</span>';
  $('#wholesalePinStatus').textContent = 'VERIFICANDO…';
  try { await refreshPinStatus(); }
  catch (_) {
    if (!isAdmin()) return;
    $('#wholesalePinStatus').textContent = 'NO DISPONIBLE';
    $('#wholesalePinMessage').textContent = 'VERIFICA LA MIGRACIÓN V28 EN SUPABASE.';
  }
}
async function saveAccessPin(e) {
  e?.preventDefault();
  if (!isAdmin() || pinSaving) return;
  const input = $('#wholesalePin');
  const confirmInput = $('#wholesaleConfirm');
  const message = $('#wholesalePinMessage');
  const pin = input.value;
  if (!pin || /[^A-Za-z0-9]/.test(pin)) { message.textContent = 'USA LETRAS Y/O NÚMEROS, SIN ESPACIOS.'; return; }
  if (pin !== confirmInput.value) { message.textContent = 'LOS PIN NO COINCIDEN.'; return; }
  if (!confirm('¿GUARDAR EL NUEVO PIN? LOS ACCESOS MAYORISTAS ANTERIORES QUEDARÁN INVALIDADOS.')) return;
  pinSaving = true;
  $('#saveWholesalePin').disabled = true;
  message.textContent = 'GUARDANDO…';
  try {
    const result = await rpcData('maxigafas_v26_admin_set_pin',{p_profile:'mayorista',p_pin:pin});
    if (!isAdmin()) return;
    if (!result?.ok) {
      message.textContent = result?.code === 'format' ? 'USA LETRAS Y/O NÚMEROS, SIN ESPACIOS.' : 'NO SE PUDO CONFIGURAR EL PIN.';
      return;
    }
    input.value = ''; confirmInput.value = '';
    message.textContent = 'PIN GUARDADO. LOS ACCESOS MAYORISTAS ANTERIORES ESTÁN INVALIDADOS.';
    try { await refreshPinStatus(); } catch (_) {}
  } catch (_) {
    if (isAdmin()) message.textContent = 'NO SE PUDO CONFIRMAR EL GUARDADO. VERIFICA SUPABASE Y EL ESTADO.';
  } finally {
    pinSaving = false;
    $('#saveWholesalePin').disabled = false;
  }
}

async function loginAdmin() {
  const email = $('#adminUser').value.trim();
  const password = $('#adminPass').value;
  $('#loginError').textContent = '';
  if (!email || !password) { $('#loginError').textContent = 'INGRESA CORREO Y CONTRASEÑA.'; return; }
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    $('#loginError').textContent = 'NO SE PUDO INICIAR SESIÓN. VERIFICA EL CORREO Y LA CONTRASEÑA DEL USUARIO DE SUPABASE.';
    console.error(error);
    return;
  }
  if (data.user?.id !== ADMIN_UID) {
    await sb.auth.signOut();
    $('#loginError').textContent = 'ESTE USUARIO NO TIENE PERMISOS DE ADMINISTRADOR.';
    return;
  }
  currentSession = data.session;
  try { await refreshCatalog(); }
  catch (e) {
    console.error(e);
    $('#loginError').textContent = 'NO SE PUDO CARGAR EL CATÁLOGO ADMINISTRATIVO. VERIFICA LA ACTUALIZACIÓN DE SUPABASE.';
    await sb.auth.signOut();
    currentSession = null;
    setAdminUi(false);
    return;
  }
  setAdminUi(true);
  $('#loginModal').classList.add('hidden');
  $('#adminPass').value = '';
  // En el portal administrativo, después de autenticarse se muestra el mismo catálogo que ve el cliente.
  // La gestión se abre únicamente al pulsar el botón GESTIONAR CATÁLOGO.
  if (document.body.classList.contains('admin-portal')) {
    $('#admin').classList.add('hidden');
  } else {
    $('#admin').classList.remove('hidden');
    renderAdminList();
  }
}

async function logout() {
  if (savingProduct || importingProducts || pinSaving) return showError('ESPERA A QUE FINALICE EL GUARDADO O LA IMPORTACIÓN.');
  await sb.auth.signOut();
  currentSession = null;
  setAdminUi(false);
  clearCatalogData();
  clearPinManagement();
  $('#admin').classList.add('hidden');
  $('#productForm').classList.add('hidden');
  $('#importOptions').classList.add('hidden');
  $('#adminList').innerHTML = '';
  resetForm();
  render();
  if (document.body.classList.contains('admin-portal')) {
    $('#loginModal').classList.remove('hidden');
    $('#adminUser').value = '';
    $('#adminPass').value = '';
    $('#adminUser').focus();
  }
}

async function refreshCatalog() {
  if (!isAdmin()) throw new Error('ACCESO ADMINISTRATIVO REQUERIDO.');
  await loadReferenceData();
  await loadProducts();
  if (ADMIN_PORTAL && $('#productForm').classList.contains('hidden')) populateFormReferences();
  populateCatalogSortControls();
  renderAccordion();
  render();
}

function openAdmin() {
  if (isAdmin()) {
    $('#admin').classList.remove('hidden');
    if ($('#productForm').classList.contains('hidden')) {
      $('#adminCatalogFilter').value = currentCatalog || 'todos';
      $('#adminVisibilityFilter').value = 'todos';
      $('#adminSearch').value = '';
    }
    renderAdminList();
  }
  else { $('#loginModal').classList.remove('hidden'); $('#adminUser').focus(); }
}

document.querySelectorAll('[data-catalog]').forEach(btn => btn.addEventListener('click', () => selectCatalog(btn.dataset.catalog)));
$('#backHome')?.addEventListener('click', () => selectCatalog(null));
$('#catalogToggle')?.addEventListener('click', () => setCatalogPanel(!catalogPanelOpen));
setCatalogPanel(false);

$('#search')?.addEventListener('input', render);
$('#sort')?.addEventListener('change', render);
$('#sortDiscount')?.addEventListener('change', render);
$('#sortCategory')?.addEventListener('change', () => {
  activeCat = $('#sortCategory').value;
  activeSub = 'TODAS';
  populateCatalogSortControls();
  renderAccordion();
  render();
});
$('#sortSubcategory')?.addEventListener('change', () => {
  const id = $('#sortSubcategory').value;
  if (id === 'TODAS') {
    activeSub = 'TODAS';
  } else {
    const sub = subcategories.find(s => String(s.id) === String(id));
    if (sub) {
      activeSub = sub.name;
      const cat = categories.find(c => c.id === sub.category_id);
      activeCat = cat?.name || 'TODAS';
    }
  }
  populateCatalogSortControls();
  renderAccordion();
  render();
});
if ($('#adminBtn')) $('#adminBtn').onclick = openAdmin;
$('#logoutBtn')?.addEventListener('click', logout);
$('#loginSubmit')?.addEventListener('click', loginAdmin);
$('#adminPass')?.addEventListener('keydown', e => { if (e.key === 'Enter') loginAdmin(); });
if (ADMIN_PORTAL) {
  $('#managePinsBtn').addEventListener('click',togglePinManagement);
  $('#wholesalePinForm').addEventListener('submit',saveAccessPin);
  renderSunCheckboxes('#pSunCategories');
  renderSunCheckboxes('#importSunCategories');
  $('#pCatalog').addEventListener('change', updateFormCatalog);
  $('#pNovedad').addEventListener('change', updateFormCatalog);
  $('#pSunCategories').addEventListener('change', e => {
    if (e.target.value === NEW_COLLECTION) $('#pNovedad').checked = e.target.checked;
  });
  $('#adminSearch').addEventListener('input', renderAdminList);
  $('#adminCatalogFilter').addEventListener('change', renderAdminList);
  $('#adminVisibilityFilter').addEventListener('change', renderAdminList);
  $('#importBtn').addEventListener('click', () => {
    if (!isAdmin() || importingProducts || savingProduct) return;
    $('#importOptions').classList.remove('hidden');
    $('#importCatalog').value = adminDefaultCatalog();
    setCheckedTags('#importSunCategories', []);
    updateImportCatalog();
  });
  $('#importCatalog').addEventListener('change', updateImportCatalog);
  $('#cancelImport').addEventListener('click', () => $('#importOptions').classList.add('hidden'));
  $('#chooseImportFolder').addEventListener('click', () => {
    if (!isAdmin() || importingProducts || savingProduct) return;
    if ($('#importCatalog').value === 'sol' && (!sunCategory() || !checkedTags('#importSunCategories').length)) {
      return showError('SELECCIONA LAS CATEGORÍAS DE GAFAS DE SOL. VERIFICA QUE LA MIGRACIÓN V24 ESTÉ APLICADA.');
    }
    $('#folderInput').click();
  });
  $('#folderInput').addEventListener('change', e => {
    const files = [...e.target.files]; e.target.value = '';
    importFiles(files).catch(err => { importingProducts = false; $('#chooseImportFolder').disabled = false; showError(err.message || err); });
  });
}
$('#addBtn')?.addEventListener('click', () => openForm());
$('#cancelEdit')?.addEventListener('click', () => { $('#productForm')?.classList.add('hidden'); resetForm(); });
$('#pCat')?.addEventListener('change', updateSubcats);
$('#pImages')?.addEventListener('change', e => { addImages(e.target.files); e.target.value = ''; });
$('#cropX')?.addEventListener('input', updateCrop);

// ARRASTRAR Y SOLTAR FOTOS DESDE EL ESCRITORIO
const photoDropZone = $('#photoDropZone');
if (photoDropZone) {
  ['dragenter','dragover'].forEach(type => photoDropZone.addEventListener(type, e => {
    e.preventDefault(); e.stopPropagation(); photoDropZone.classList.add('drag-active');
  }));
  ['dragleave','drop'].forEach(type => photoDropZone.addEventListener(type, e => {
    e.preventDefault(); e.stopPropagation(); photoDropZone.classList.remove('drag-active');
  }));
  photoDropZone.addEventListener('drop', e => {
    const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length) addImages(files);
  });
}

$('#cropY')?.addEventListener('input', updateCrop);
$('#cropZoom')?.addEventListener('input', updateCrop);
$('#cropReset')?.addEventListener('click', resetCrop);
$('#cropSave')?.addEventListener('click', saveCurrentCrop);
$('#pPromoActive')?.addEventListener('change', togglePromotionFields);
$('#saveProduct')?.addEventListener('click', saveProduct);
$('#exportBtn')?.addEventListener('click', () => {
  if (!isAdmin()) return;
  const blob = new Blob([JSON.stringify(products, null, 2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'CATALOGO-MAXIGAFAS.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
document.querySelectorAll('.close').forEach(b => b.addEventListener('click', () => b.closest('.modal')?.classList.add('hidden')));

if (ADMIN_PORTAL) sb.auth.onAuthStateChange((_event, session) => {
  currentSession = session;
  const admin = session?.user?.id === ADMIN_UID;
  setAdminUi(admin && catalogReady);
  if (!admin) {
    clearCatalogData();
    clearPinManagement();
    $('#admin').classList.add('hidden');
    $('#loginModal').classList.remove('hidden');
  }
});

function initCatalog() {
  // Elimina el token guardado por versiones anteriores; V27 abre siempre con las dos opciones.
  let legacyToken = null;
  try {
    legacyToken = sessionStorage.getItem(LEGACY_PUBLIC_SESSION_KEY);
    sessionStorage.removeItem(LEGACY_PUBLIC_SESSION_KEY);
  } catch (_) {}
  resetPublicAccess();
  if (legacyToken && /^[a-f0-9]{64}$/.test(legacyToken))
    rpcData('maxigafas_v26_logout',{p_token:legacyToken}).catch(()=>{});
}
if (!ADMIN_PORTAL) {
  $('#chooseWholesale').addEventListener('click',showWholesalePin);
  $('#chooseRetail').addEventListener('click',enterRetail);
  $('#backAccessChoice').addEventListener('click',showAccessChoices);
  $('#pinForm').addEventListener('submit',loginPublic);
  $('#publicLogout').addEventListener('click',logoutPublic);
  window.addEventListener('focus',checkPublicSession);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) checkPublicSession(); });
  window.addEventListener('pageshow',checkPublicSession);
}

async function initAdminPortal() {
  // El portal administrativo siempre comienza pidiendo autenticación.
  // No dependemos de una sesión anterior ni de estados guardados en el navegador.
  try {
    await sb.auth.signOut();
  } catch (e) {
    console.warn('No se pudo cerrar una sesión anterior:', e);
  }
  currentSession = null;
  setAdminUi(false);
  $('#admin')?.classList.add('hidden');
  $('#loginModal')?.classList.remove('hidden');

  clearCatalogData();
  setTimeout(() => $('#adminUser')?.focus(), 50);
}

if (document.body.classList.contains('admin-portal')) initAdminPortal();
else initCatalog();
