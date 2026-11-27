import {config} from './config.js';
import {renderExcelImport} from './excel.js';
import {downloadRecordsExcel} from './excel-export.js';
import {attachCreditGuidance,productLabels,regimeLabel} from './guia-credito.js';
import {stages,retiredStages,stageOf,stageLabel,terminal,fields,recordPayload} from './ficha.js';

const roles = {agent:'Agente', supervisor:'Supervisor', admin:'Administrador', consultant:'Consultor'};
const statuses = ['Capturado','Pre Aprobada','Rechazado'];
const date = new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeZone:'America/Mexico_City'});
const $ = id => document.getElementById(id);
const dialog = $('dialog');
const view = $('view');
const demoRecords = [
  'C8|Pre Aprobada','RMCC|Capturado','SMART CC|Pre Aprobada','CONECTAT|Rechazado',
  'C8|Capturado','SELEG|Pre Aprobada','C8|Rechazado','RMCC|Pre Aprobada','SMART CC|Capturado'
].map((item,i) => {
  const [satellite,status] = item.split('|');
  return {id:'demo-'+i,agent_id:i%2===0?'demo-agent':'other-agent',reference:'C8-'+(1048-i),satellite,status,created_at:new Date(Date.now()-i*7200000).toISOString()};
});
const demoUploads = new Set();
const demoRequests = [{
  id:'example',record_id:'demo-1',reason:'Confirmar el satélite asignado al folio.',state:'Pendiente'
}];
let accountRole, accountId, assignedRoles = [];
let recordStage = 'General';
let role, demo = false, session, page, records = [], requests = [], metrics = [], revision = 0;
const connection = config.url && config.publishableKey ? config : null;

function escape(value='') {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[character]);
}

function message(text='', error=false) {
  $('message').textContent = text;
  $('message').classList.toggle('error',error);
}

async function api(path,{method='GET',data,token=session?.access_token,returnRows=false}={}) {
  const headers = {apikey:connection.publishableKey,'Content-Type':'application/json'};
  if (returnRows) headers.Prefer = 'return=representation';
  if (token) headers.Authorization = 'Bearer '+token;
  if (accountRole && role && (path.startsWith('/rest/v1/') ||
      ['/functions/v1/c8-create-user','/functions/v1/c8-reset-password'].includes(path))) {
    headers['x-client-info'] = 'c8-role='+role;
  }
  const response = await fetch(connection.url+path,{
    method,headers,body:data ? JSON.stringify(data) : undefined
  });
  const body = await response.json().catch(()=>null);
  if (!response.ok) {
    if (response.status===401 && session) {
      landing();
      const notice = 'Tu sesión venció. Vuelve a iniciar sesión.';
      message(notice,true);
      throw new Error(notice);
    }
    const detail = body?.message || body?.msg || body?.error_description || 'No se pudo completar la operación en Supabase.';
    const error = new Error(detail
      .replace(/Una ficha cerrada/gi, 'Un lead cerrado')
      .replace(/la ficha/gi, 'el lead')
      .replace(/\bfichas\b/gi, 'leads')
      .replace(/\bficha\b/gi, 'lead'));
    error.code = body?.code;
    throw error;
  }
  return body;
}

async function allRows(table,order,filter={}) {
  const rows = [];
  for (let offset=0;;offset+=500) {
    const query = new URLSearchParams({select:'*',order,limit:'500',offset:String(offset),...filter});
    const batch = await api('/rest/v1/'+table+'?'+query);
    rows.push(...batch);
    if (batch.length<500) return rows;
  }
}

function hero(title, description, action='') {
  return `<div class="hero"><div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}

function landing() {
  if (dialog.open) dialog.close();
  revision++;
  session = null;
  accountRole = null;
  assignedRoles = [];
  accountId = null;
  recordStage = 'General';
  role = null;
  demo = false;
  $('mode').textContent = connection ? 'Supabase' : 'Sin conexión';
  $('profile').innerHTML = '';
  $('nav').innerHTML = '';
  $('sidefoot').innerHTML = '';
  view.innerHTML = hero('CRM interno Extus credit C8','Registra, revisa y consulta la operación de crédito C8.') + `
  <section class="panel login"><h2>Acceso al CRM</h2>
  ${connection ? `<form id="login"><label>Usuario<input name="username" type="text" autocomplete="username" autocapitalize="none" pattern="[A-Za-z0-9]{1,40}" maxlength="40" required></label>
  <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
  <button class="button">Iniciar sesión</button><button type="button" class="secondary" id="recover">Recuperar contraseña por correo</button></form>` : '<p>El acceso al CRM aún no está configurado.</p>'}
  </section>`;
  if ($('recover')) $('recover').onclick = () => modal('Recuperar contraseña',
    '<label>Correo de recuperación<input type="email" name="email" required></label>',
    'Enviar enlace', async ({email}) => {
      const redirect = location.href.split(/[?#]/)[0];
      await api('/auth/v1/recover?redirect_to='+encodeURIComponent(redirect),{
        method:'POST',data:{email},token:null
      });
      message('Si el correo está asociado a una cuenta, recibirás el enlace de recuperación.');
    });
  if ($('login')) $('login').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    form.querySelector('button').disabled = true;
    message();
    try {
      session = await api('/functions/v1/c8-login',{
        method:'POST',data:Object.fromEntries(new FormData(form)),token:null
      });
      const profiles = await api('/rest/v1/c8_profiles?select=user_id,role,assigned_roles,must_change_password');
      if (!Object.hasOwn(roles,profiles[0]?.role)) throw new Error('Esta cuenta aún no tiene un perfil asignado.');
      if (profiles[0].must_change_password) {
        const token = session.access_token;
        landing();
        changeInitialPassword(token);
        return;
      }
      accountRole = profiles[0].role;
      accountId = profiles[0].user_id;
      assignedRoles = profiles[0].assigned_roles ?? [accountRole];
      openRole(accountRole);
    } catch(error) {
      session = null;
      form.querySelector('button').disabled = false;
      message(error.message,true);
    }
  };
}

function changeInitialPassword(token) {
  modal('Cambia tu contraseña temporal',`
    <p>Antes de entrar al CRM, elige una contraseña privada de al menos 12 caracteres.</p>
    <label>Nueva contraseña<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="72" required></label>
    <label>Confirma la nueva contraseña<input type="password" name="confirmation" autocomplete="new-password" minlength="12" maxlength="72" required></label>
  `,'Cambiar contraseña',async ({password,confirmation})=>{
    if (password!==confirmation) throw new Error('Las contraseñas no coinciden.');
    await api('/functions/v1/c8-login',{
      method:'POST',data:{action:'change_initial_password',password},token
    });
    message('Contraseña cambiada. Inicia sesión con tu nueva contraseña.');
  });
}

function openRole(nextRole) {
  role = nextRole;
  page = role==='consultant' ? 'stats' : 'records';
  $('mode').textContent = demo ? 'Demostración · Datos ficticios' : 'Supabase';
  $('profile').innerHTML = demo ? `<label>Perfil de prueba<select id="role-select">${Object.entries(roles).map(([id,label])=>`<option value="${id}" ${id===role?'selected':''}>${label}</option>`).join('')}</select></label>` : `<span class="pill">${roles[role]}</span>`;
  if (demo) $('role-select').onchange = event => openRole(event.target.value);
  if (!demo && assignedRoles.length > 1) {
    $('profile').innerHTML = `<label>Perfil activo<select id="account-view">
      ${assignedRoles.map(id=>`<option value="${id}" ${id===role?'selected':''}>${roles[id]}</option>`).join('')}
    </select></label>`;
    $('account-view').onchange = event => {
      const selected = event.target.value;
      if (assignedRoles.includes(selected)) openRole(selected);
    };
  }
  $('sidefoot').innerHTML = `<button id="logout">${demo?'Salir de la demostración':'Cerrar sesión'}</button>`;
  $('logout').onclick = () => { landing(); message(); };
  load();
}

function visibleDemoRecords() {
  return demoRecords.filter(record=>role!=='agent' || record.agent_id==='demo-agent');
}

const labels = {records:'Registros',requests:'Solicitudes de cambio',stats:'Indicadores',users:'Usuarios'};

function recordsForView() {
  return allRows('c8_records','created_at.desc,id.desc',{select:'*,c8_created_by'});
}

function countByStatus(entries) {
  const present = new Set([...stages, ...entries.map(stageOf).filter(status=>!retiredStages.has(status))]);
  return [...present].map(status=>({status,total:entries.filter(record=>stageOf(record)===status).length}));
}

async function load() {
  const current = ++revision;
  const pages = role==='consultant' ? ['stats'] : role==='agent' ? ['records','stats'] :
    ['records','requests','stats'];
  if (role==='admin' && !demo) pages.push('users');
  $('nav').innerHTML = pages.map(id=>`<button data-page="${id}" ${id===page?'aria-current="page"':''}>${labels[id]}</button>`).join('');
  $('nav').querySelectorAll('button').forEach(button => button.onclick = () => {page=button.dataset.page; load();});
  view.innerHTML = '<p>Cargando…</p>';
  message();
  try {
    if (page==='users' && role==='admin' && !demo) {
      const users = await api('/rest/v1/rpc/c8_list_users', {method:'POST',data:{}});
      if (current!==revision) return;
      renderUsers(users);
    } else if (page==='excel') {
      renderExcelImport(view,{escape,demo,save:saveExcel,cancel:()=>{page='records';load();}});
    } else if (page==='stats') {
      let result;
      if (demo) result = countByStatus(visibleDemoRecords());
      else result = await api('/rest/v1/rpc/c8_ficha_metrics',{method:'POST',data:{}});
      if (current!==revision) return;
      metrics = result;
      renderStats();
    } else if (page==='requests') {
      const result = demo ? demoRequests : await allRows('c8_requests','created_at.desc,id.desc');
      if (current!==revision) return;
      requests = result;
      renderRequests();
    } else {
      const result = demo ? visibleDemoRecords() :
        await recordsForView();
      if (current!==revision) return;
      records = result;
      renderRecords();
    }
  } catch(error) {
    if (current!==revision) return;
    view.innerHTML = hero(labels[page] ?? 'Importar Excel','Ocurrió un problema al cargar la información.','<button class="button" id="retry">Reintentar</button>');
    $('retry').onclick = load;
    message(error.message,true);
  }
}

const pill = state => `<span class="pill status" data-state="${escape(state)}">${escape(stageLabel(state))}</span>`;
const card = (label,value) => `<div class="card"><span>${label}</span><strong>${value}</strong></div>`;

function renderRecords() {
  const elevated = role==='admin' || role==='supervisor';
  const capture = role==='agent' || role==='admin';
  const canExport = role==='admin' && assignedRoles.includes('admin') && !demo;
  const actions = `<div class="actions">
    ${capture?'<button class="button" id="new">Nuevo lead</button>':''}
    ${role==='admin'?'<button class="button" id="import-excel">Importar Excel</button>':''}
    ${canExport?'<button class="button" id="export-excel">Descargar Excel</button>':''}
  </div>`;
  view.innerHTML = hero('Registros',role==='agent'?'Consulta y da seguimiento a tus leads.':'Consulta los leads de la operación.',actions)+
    `<section class="panel"><div class="panel-head"><h2>Leads por etiqueta</h2>
    <input type="search" id="search" aria-label="Buscar un lead" placeholder="Teléfono, nombre o matrícula"></div>
    <div class="actions stage-tabs" id="stage-tabs" role="group" aria-label="Filtrar por etiqueta"></div>
    <div class="scroll"><table><thead><tr><th>Teléfono</th><th>Nombre</th><th>Institución</th><th>Condición</th><th>Etiqueta</th><th>Fecha de creación</th><th>Creada por</th><th>Acciones</th></tr></thead>
    <tbody id="rows"></tbody></table></div></section>`;
  if ($('new')) $('new').onclick = () => editFicha();
  if (canExport) {
    const button = $('export-excel');
    button.disabled = records.length === 0;
    button.onclick = async () => {
      if (role !== 'admin' || !assignedRoles.includes('admin') || demo) return;
      try {
        await downloadRecordsExcel(records, {date, stageOf: record => stageLabel(stageOf(record)), productLabels, regimeLabel});
      } catch (error) {
        message(error.message, true);
      }
    };
  }
  if ($('import-excel')) $('import-excel').onclick = () => {page='excel';load();};

  function draw() {
    const summary = [{status:'General',total:records.length},...countByStatus(records)];
    $('stage-tabs').innerHTML = summary.map(({status,total})=>
      `<button type="button" class="secondary" data-stage="${escape(status)}" aria-pressed="${status===recordStage}">${escape(stageLabel(status))} (${total})</button>`).join('');
    const query = $('search').value.trim().toLowerCase();
    const filtered = records.filter(record=>(recordStage==='General' || stageOf(record)===recordStage) &&
      [record.phone,record.reference,record.full_name,record.employee_number].some(value=>String(value ?? '').toLowerCase().includes(query)));
    $('rows').innerHTML = filtered.map(record=>{
      const id = escape(record.id);
      const closed = terminal(stageOf(record));
      const label = role==='agent' ? (closed || !record.workflow_status ? 'Ver lead' : 'Cambiar etiqueta') :
        role==='supervisor' && closed ? 'Ver lead' : 'Abrir lead';
      return `<tr><td><strong>${escape(record.phone ?? record.reference)}</strong></td>
        <td>${escape(record.full_name ?? '—')}</td><td>${escape(record.institution ?? record.satellite)}</td>
        <td>${escape(record.employment_condition ?? '—')}${regimeLabel(record)?` <span class="pill">${escape(regimeLabel(record))}</span>`:''}</td><td>${pill(stageOf(record))}</td><td>${date.format(new Date(record.opened_at ?? record.created_at))}</td>
        <td>${escape(record.c8_created_by ?? 'Sin perfil identificado')}</td><td><div class="actions"><button class="secondary" data-id="${id}">${label}</button>
        ${role==='supervisor'&&closed?`<button class="secondary" data-id="${id}" data-request="true">Solicitar cambio</button>`:''}
        ${elevated && (role==='admin' || !closed)? `<button class="secondary" data-id="${id}" data-delete="true">Eliminar</button>`:''}</div></td></tr>`;
    }).join('') || '<tr><td colspan="8">No hay leads que coincidan.</td></tr>';
  }
  $('search').oninput = draw;
  $('stage-tabs').onclick = event => {
    const button = event.target.closest('button[data-stage]');
    if (!button) return;
    recordStage = button.dataset.stage;
    draw();
    [...$('stage-tabs').querySelectorAll('button')].find(item=>item.dataset.stage===recordStage)?.focus();
  };
  $('rows').onclick = event => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    const record = records.find(item=>item.id===button.dataset.id);
    const closed = terminal(stageOf(record));
    if (button.dataset.request && role==='supervisor' && closed) return requestChange(record);
    if (button.dataset.delete && elevated && (role==='admin' || !closed)) return deleteFicha(record);
    if (role==='agent' || (role==='supervisor' && closed)) return viewFicha(record);
    if (role==='admin' && !record.workflow_status) return openRecordEditor(record);
    editFicha(record);
  };
  draw();
}

function deleteFicha(record) {
  modal('Eliminar lead','<p>El lead se retirará de la operación y de los indicadores.</p>','Eliminar lead',async ()=>{
    await api('/rest/v1/rpc/c8_remove_ficha',{method:'POST',data:{p_id:record.id}});
    await load();
    message('Lead eliminado.');
  });
}

const amountByStage = {
  'En proceso': {field:'preauthorized_amount', label:'Monto preautorizado'},
  Aprobado: {field:'approved_amount', label:'Monto aprobado'},
};
const money = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});

function amountFields(record) {
  return Object.entries(amountByStage).map(([stage,{field,label}]) => `
    <fieldset data-amount-stage="${stage}" hidden disabled>
      <legend>${label}</legend>
      <label>${label} (MXN)<input name="${field}" type="number" inputmode="decimal"
        min="0.01" max="999999999999.99" step="0.01" value="${escape(record?.[field] ?? '')}" required></label>
    </fieldset>`).join('');
}

function attachAmountFields(form) {
  const select = form.elements.namedItem('workflow_status');
  const groups = form.querySelectorAll('[data-amount-stage]');
  function sync() {
    for (const group of groups) {
      const show = group.dataset.amountStage === select.value;
      group.hidden = !show;
      group.disabled = !show || select.disabled;
    }
  }
  select.addEventListener('change',sync);
  sync();
}

function amountPayload(values,stage) {
  const entry = amountByStage[stage];
  if (!entry || !(entry.field in values)) return {};
  const amount = String(values[entry.field]).trim();
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    throw new Error('Captura un monto mayor a cero con hasta dos decimales.');
  }
  return {[entry.field]:amount};
}

function viewFicha(record) {
  const birth = record.birth_date?.split('-').reverse().join('/');
  const details = [
    ['Creada por',record.c8_created_by ?? 'Sin perfil identificado'],
    ['Teléfono',record.phone ?? record.reference],['Institución',record.institution ?? record.satellite],
    ['Condición laboral',record.employment_condition],['Tipo de crédito',productLabels[record.credit_type]],['Nombre',record.full_name],['Estado de nacimiento',record.birth_state],
    ['Fecha de nacimiento',birth],['NSS o matrícula',record.employee_number],['Etiqueta',stageLabel(stageOf(record))],['Régimen IMSS',regimeLabel(record) || '—'],
    ['Fecha de creación',date.format(new Date(record.opened_at ?? record.created_at))]
  ];
  const stageAmount = amountByStage[stageOf(record)];
  if (stageAmount && terminal(stageOf(record)) && record[stageAmount.field] != null) {
    details.push([stageAmount.label,money.format(record[stageAmount.field])]);
  }
  const summary = `<dl class="record-details">${details.map(([label,value])=>
    `<dt>${label}</dt><dd>${escape(value ?? '—')}</dd>`).join('')}</dl>`;
  if (terminal(stageOf(record))) {
    modal('Lead cerrado',summary,'Cerrar',()=>{});
    return;
  }
  if (!record.workflow_status) {
    modal('Lead histórico',summary+'<p>Pide a Supervisor o Administrador completar el lead antes de cambiar la etiqueta.</p>','Cerrar',()=>{});
    return;
  }
  const options = (retiredStages.has(stageOf(record)) ? '<option value="" selected disabled>Selecciona una etiqueta</option>' : '') + stages.map(status=>`<option value="${escape(status)}" ${status===stageOf(record)?'selected':''}>${escape(stageLabel(status))}</option>`).join('');
  modal('Cambiar etiqueta',summary+`<label>Nueva etiqueta<select name="workflow_status" required>${options}</select></label>`+amountFields(record),
    'Guardar etiqueta',async values=>{
      const {workflow_status} = values;
      const query = new URLSearchParams({id:'eq.'+record.id,workflow_status:'eq.'+record.workflow_status,select:'id'});
      const updated = await api('/rest/v1/c8_records?'+query,{
        method:'PATCH',data:{workflow_status,...amountPayload(values,workflow_status)},returnRows:true
      });
      if (!updated?.length) throw new Error('El lead cambió o ya está cerrado. Recarga el listado.');
      if (recordStage!=='General') recordStage = workflow_status;
      await load();
      message('Etiqueta actualizada.');
    });
  attachAmountFields(dialog.querySelector('form'));
}

function creatorDetails(record) {
  return record ? `<p><strong>Creada por</strong> ${escape(record.c8_created_by ?? 'Sin perfil identificado')}</p>` : '';
}

function editFicha(record) {
  const opened = new Date().toISOString();
  const dateLabel = record ? `<p>Fecha de creación: ${date.format(new Date(record.opened_at ?? record.created_at))}</p>` : '';
  modal(record?'Lead del trámite':'Nuevo lead',
    creatorDetails(record)+dateLabel+fields(record,escape,role==='admin' && assignedRoles.includes('admin'),amountFields(record)),'Guardar lead',async values=>{
      const data = recordPayload(values,record);
      Object.assign(data,amountPayload(values,data.workflow_status));
      if (!record) data.opened_at = opened;
      const path = record ? '?id=eq.'+encodeURIComponent(record.id) : '';
      await api('/rest/v1/c8_records'+path,{method:record?'PATCH':'POST',data});
      if (recordStage!=='General') recordStage = data.workflow_status;
      await load();
      message('Lead guardado.');
    });
  attachAmountFields(dialog.querySelector('form'));
  attachCreditGuidance(dialog.querySelector('form'));
  if (!record && ['agent', 'admin'].includes(role) && assignedRoles.includes(role)) {
    attachCustomerAutofill(dialog.querySelector('form'));
  }
}

function attachCustomerAutofill(form) {
  const phone = form.elements.namedItem('phone');
  const save = form.querySelector('button[type="submit"], button:not([type])');
  const notice = document.createElement('p');
  notice.setAttribute('role', 'status');
  phone.closest('label').after(notice);

  const names = [
    'institution', 'employment_condition', 'pension_regime', 'credit_type',
    'full_name', 'birth_state', 'birth_day', 'birth_month', 'birth_year',
    'employee_number',
  ];

  let lookup = 0;
  let filledFrom = '';

  function setField(name, value) {
    const field = form.elements.namedItem(name);
    if (!field) return;
    field.value = value ?? '';
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  phone.addEventListener('input', async () => {
    const current = ++lookup;
    const number = phone.value.trim();

    if (filledFrom && filledFrom !== number) {
      names.forEach(name => setField(name, ''));
      filledFrom = '';
    }

    notice.textContent = '';
    save.disabled = /^[0-9]{10}$/.test(number);
    if (!save.disabled) return;

    notice.textContent = 'Buscando datos del cliente…';
    try {
      const data = role === 'admin'
        ? (await api('/rest/v1/c8_records?' + new URLSearchParams({
            phone: 'eq.' + number,
            deleted_at: 'is.null',
            select: 'institution,employment_condition,pension_regime,credit_type,full_name,birth_state,birth_date,employee_number',
            order: 'created_at.desc,id.desc',
            limit: '1',
          })))?.[0]
        : await api('/rest/v1/rpc/c8_datos_para_nueva_ficha', {
            method: 'POST',
            data: { p_telefono: number },
          });
      if (current !== lookup || !form.isConnected || !dialog.open) return;

      if (!data) {
        notice.textContent = 'Sin coincidencias. Completa el lead manualmente.';
        return;
      }

      const [year, month, day] = (data.birth_date ?? '').split('-');
      const values = { ...data, birth_day: day, birth_month: month, birth_year: year };
      names.forEach(name => setField(name, values[name]));
      filledFrom = number;
      notice.textContent = 'Revisa los datos precargados y elige la etiqueta del nuevo préstamo.';
    } catch (error) {
      if (current === lookup && form.isConnected && dialog.open) {
        notice.textContent = 'No se pudo autocompletar. Puedes capturar los datos manualmente.';
      }
    } finally {
      if (current === lookup && form.isConnected && dialog.open) save.disabled = false;
    }
  });
}

function renderUsers(users) {
  view.innerHTML = hero('Usuarios','Da de alta una cuenta para tu equipo y asigna sus permisos.') +
    `<style>
      .users-layout { container-type: inline-size; }
      .users-panels { display: grid; gap: 1rem; }
      .users-panels > .panel { min-width: 0; }
      .users-panels > .users-list { margin-top: 0; display: flex; flex-direction: column; }
      .users-list-scroll { max-height: 24rem; }
      .users-list-scroll th { position: sticky; top: 0; z-index: 1; }
      @container (min-width: 49rem) {
        .users-panels { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .users-list-scroll { flex: 1; min-height: 0; max-height: none; contain: size; }
      }
    </style>
    <div class="users-layout"><div class="users-panels"><section class="panel"><h2>Crear usuario</h2><form id="new-user">
      <label>Usuario<input name="username" pattern="[A-Za-z0-9]{1,40}" maxlength="40" autocapitalize="none" required></label>
      <label>Perfil<select name="role">${['agent','supervisor','consultant','admin'].map(id=>`<option value="${id}">${roles[id]}</option>`).join('')}</select></label>
      <label>Correo de recuperación (opcional)<input name="email" type="email" maxlength="254"></label>
      <label>Contraseña temporal<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></label>
      <button class="button">Crear cuenta</button>
    </form><p>La persona deberá elegir su propia contraseña en el primer acceso.</p></section>
    <section class="panel users-list"><h2 id="users-list-title">Usuarios registrados</h2>
    <div class="scroll users-list-scroll" role="region" aria-labelledby="users-list-title" tabindex="0"><table>
      <thead><tr><th>Usuario</th><th>Perfiles</th><th>Acciones</th></tr></thead>
      <tbody>${users.map((user, index) => `<tr>
        <td>${escape(user.username ?? 'Sin usuario registrado')}</td>
        <td>${user.assigned_roles.map(id => escape(roles[id])).join(', ')}</td>
        <td>${user.user_id === accountId ? 'Tu cuenta' :
          `<div class="actions"><button type="button" class="secondary" data-edit-roles="${index}">Perfiles</button>
          <button type="button" class="secondary" data-reset-password="${index}">Restablecer contraseña</button>
          <button type="button" class="secondary" data-disable-user="${index}">Eliminar usuario</button></div>`}</td>
      </tr>`).join('') || '<tr><td colspan="3">Aún no hay usuarios.</td></tr>'}</tbody>
    </table></div></section></div></div>`;

  view.querySelectorAll('[data-disable-user]').forEach(button => {
    button.onclick = () => {
      const user = users[Number(button.dataset.disableUser)];
      modal('Eliminar usuario', `
        <p>Se retirará el acceso al CRM de <strong>${escape(user.username ?? 'esta cuenta')}</strong>.
        Sus leads conservarán el nombre de quien los creó.</p>
      `, 'Confirmar eliminación', async () => {
        await api('/rest/v1/rpc/c8_disable_user', {method:'POST',data:{p_user:user.user_id}});
        await load();
        message('Usuario eliminado de la lista y acceso retirado.');
      });
    };
  });

  view.querySelectorAll('[data-edit-roles]').forEach(button => {
    button.onclick = () => {
      const user = users[Number(button.dataset.editRoles)];
      modal('Perfiles de '+escape(user.username), `
        <fieldset><legend>Selecciona de uno a cuatro perfiles</legend>
        ${Object.entries(roles).map(([id,label]) => `<label style="display:flex;align-items:center;gap:.5rem">
          <input style="width:auto" type="checkbox" name="assigned_role" value="${id}" ${user.assigned_roles.includes(id)?'checked':''}> ${label}
        </label>`).join('')}</fieldset>`, 'Guardar perfiles', async () => {
        const picked = new FormData(dialog.querySelector('form')).getAll('assigned_role');
        if (!picked.length) throw new Error('Selecciona al menos un perfil.');
        const primary = user.assigned_roles[0];
        const selected = picked.includes(primary) ? [primary, ...picked.filter(id => id !== primary)] : picked;
        await api('/rest/v1/rpc/c8_set_user_roles', {method:'POST',data:{p_user:user.user_id,p_roles:selected}});
        await load();
        message('Perfiles actualizados.');
      });
    };
  });

  view.querySelectorAll('[data-reset-password]').forEach(button => {
    button.onclick = () => {
      const user = users[Number(button.dataset.resetPassword)];
      modal('Restablecer contraseña de '+escape(user.username), `
        <p>La persona podrá iniciar sesión con la nueva contraseña.</p>
        <label>Nueva contraseña<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="72" required></label>
        <label>Confirmar contraseña<input type="password" name="confirmation" autocomplete="new-password" minlength="12" maxlength="72" required></label>
      `, 'Restablecer contraseña', async ({password,confirmation}) => {
        if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');
        await api('/functions/v1/c8-reset-password', {method:'POST',data:{userId:user.user_id,password}});
        message('Contraseña actualizada.');
      });
    };
  });

  $('new-user').onsubmit = async event => {
    event.preventDefault();
    const current = revision;
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    message();
    try {
      const data = Object.fromEntries(new FormData(form));
      const created = await api('/functions/v1/c8-create-user',{method:'POST',data});
      if (current!==revision) return;
      await load();
      message('Cuenta creada: '+created.username+' · '+roles[created.role]+'.');
    } catch(error) {
      if (current===revision) message(error.message,true);
    } finally {
      form.elements.password.value = '';
      button.disabled = false;
    }
  };
}

function renderStats() {
  const counts = stages.map(status=>Number(metrics.find(item=>item.status===status)?.total || 0));
  const total = counts.reduce((sum,count)=>sum+count,0);
  const approved = counts[stages.indexOf('Aprobado')];
  const rate = total ? (100*approved/total).toFixed(1)+' %' : '—';
  view.innerHTML = hero('Indicadores',role==='agent'?'Consulta tus resultados.':'Consulta el resumen de la operación.')+
    `<div class="cards">${card('Trámites',total)}${card('Aprobados',approved)}${card('Conversión a aprobado',rate)}</div>
    <section class="panel"><h2>Trámites por etiqueta</h2><div class="chart">${counts.map((count,i)=>`<div class="bar-row">
    <span>${escape(stageLabel(stages[i]))}</span><div class="bar-track" aria-hidden="true"><div class="bar" style="width:${total?100*count/total:0}%"></div></div><strong>${count}</strong></div>`).join('')}</div></section>`;
}

function renderRequests() {
  view.innerHTML = hero('Solicitudes de cambio',role==='admin'?'Revisa las solicitudes y marca su resolución.':'Consulta el estado de las correcciones que solicitaste.')+
    `<section class="panel"><h2>Seguimiento de solicitudes</h2><div class="scroll"><table><thead><tr><th>Registro</th><th>Motivo</th><th>Estado</th>${role==='admin'?'<th>Acciones</th>':''}</tr></thead><tbody id="requests">
    ${requests.map(request=>`<tr><td><button class="secondary" data-record="${escape(request.record_id)}">Ver registro</button></td><td>${escape(request.reason)}</td><td>${pill(request.state)}</td>
    ${role==='admin'?`<td><div class="actions">${request.state==='Pendiente'?`<button class="secondary" data-request="${escape(request.id)}" data-state="Atendida">Marcar atendida</button><button class="secondary" data-request="${escape(request.id)}" data-state="Rechazada">Rechazar</button>`:'—'}</div></td>`:''}</tr>`).join('') || '<tr><td colspan="4">Aún no hay solicitudes.</td></tr>'}
    </tbody></table></div></section>`;
  function removeChangeRequest(request) {
    modal(
      'Eliminar solicitud',
      '<p>Esta solicitud se eliminara de forma permanente. El lead vinculado se conserva.</p>',
      'Confirmar eliminacion',
      async () => {
        const query = new URLSearchParams({id:'eq.'+request.id,select:'id'});
        const removed = await api('/rest/v1/c8_requests?'+query,{
          method:'DELETE',returnRows:true
        });
        if (!removed?.length) {
          throw new Error('La solicitud ya no esta disponible o tu cuenta no tiene permiso.');
        }
        await load();
        message('Solicitud eliminada.');
      }
    );
  }

  if (role==='admin' && assignedRoles.includes('admin')) {
    const rows = $('requests').querySelectorAll('tr');
    requests.forEach((request,index)=>{
      const actions = rows[index]?.querySelector('.actions');
      if (!actions) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = 'Eliminar solicitud';
      button.onclick = event => {
        event.stopPropagation();
        removeChangeRequest(request);
      };
      actions.append(button);
    });
  }

  $('requests').onclick = async event => {
    const button = event.target.closest('button');
    if (!button) return;
    button.disabled = true;
    try {
      if (button.dataset.record) {
        const id = button.dataset.record;
        const record = demo ? demoRecords.find(item=>item.id===id) :
          (await api('/rest/v1/c8_records?select=*,c8_created_by&id=eq.'+encodeURIComponent(id)))[0];
        if (!button.isConnected) return;
        if (!record) throw new Error('El registro ya no está disponible.');
        if (role==='admin') openRecordEditor(record);
        else modal('Registro '+escape(record.reference),`${creatorDetails(record)}<p>${escape(record.satellite)} · ${escape(record.status)}</p>`,'Cerrar',()=>{});
      } else if (role==='admin') {
        const {request,state} = button.dataset;
        if (demo) demoRequests.find(item=>item.id===request).state=state;
        else await api('/rest/v1/c8_requests?id=eq.'+encodeURIComponent(request),{method:'PATCH',data:{state}});
        await load();
      }
    } catch(error) { message(error.message,true); }
    finally { button.disabled = false; }
  };
}

function modal(title,fields,action,submit) {
  $('dialog-content').innerHTML = `<h2>${title}</h2><form>${fields}<div class="actions">
    <button class="button">${action}</button><button class="secondary" type="button" id="cancel">Cancelar</button>
    </div><div id="dialog-error" role="alert"></div></form>`;
  const form = dialog.querySelector('form');
  $('cancel').onclick = () => dialog.close();
  dialog.showModal();
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    const errorTarget = $('dialog-error');
    errorTarget.textContent = '';
    try {
      await submit(Object.fromEntries(new FormData(form)));
      if (form.isConnected) dialog.close();
    } catch(error) { errorTarget.textContent=error.message; }
    finally { button.disabled = false; }
  };
}

async function saveExcel({hash,filename,sheet,rows}) {
  const current = revision;
  const data = {p_file_hash:hash,p_filename:filename,p_sheet:sheet,p_rows:rows};
  const bytes = new TextEncoder().encode(JSON.stringify(data)).length;
  if (bytes>4500000) throw new Error('La hoja tiene demasiados datos. Divide el archivo en hojas más pequeñas.');
  let count;
  if (demo) {
    const key = JSON.stringify([hash,sheet]);
    if (demoUploads.has(key)) throw new Error('Esta hoja ya fue importada.');
    const now = new Date().toISOString();
    const imported = rows.map(({cells,...row})=>({
      ...row,id:crypto.randomUUID(),agent_id:'demo-admin',created_at:now,
      excel:{filename,sheet,cells}
    }));
    demoRecords.unshift(...imported);
    demoUploads.add(key);
    count = imported.length;
  } else {
    try {
      count = await api('/rest/v1/rpc/c8_import_excel',{method:'POST',data});
    } catch(error) {
      if (error.code==='PGRST202') throw new Error('Habilita la importación de Excel con el archivo importar-excel.sql incluido en el paquete.');
      throw error;
    }
  }
  if (!count) throw new Error('Esta hoja ya fue importada.');
  if (current!==revision) return;
  page = 'records';
  const next = revision+1;
  await load();
  if (next===revision && $('rows')) message(count===1?'Se importó 1 registro.':'Se importaron '+count+' registros.');
}

async function openRecordEditor(record) {
  const current = revision;
  try {
    let details = record.excel;
    if (!demo) {
      try {
        const rows = await api('/rest/v1/c8_excel_details?select=filename,sheet,cells&record_id=eq.'+encodeURIComponent(record.id));
        details = rows[0];
      } catch(error) {
        if (!['42P01','PGRST205'].includes(error.code)) throw error;
      }
    }
    if (current===revision && !dialog.open) {
      if (record.workflow_status) editFicha(record);
      else edit(record,details);
    }
  } catch(error) {
    if (current===revision) message(error.message,true);
  }
}

function edit(record,details) {
  const excelFields = details ? `<details class="excel-detail"><summary>Columnas del Excel</summary>
    <p>${escape(details.filename)} · ${escape(details.sheet)}</p>
    ${details.cells.map(([label,value],index)=>`<label>${escape(label)}<textarea name="excel-${index}" rows="1">${escape(value)}</textarea></label>`).join('')}
    </details>` : '';
  modal(record?'Editar registro':'Nuevo registro',`
    ${creatorDetails(record)}
    <label>Folio<input name="reference" maxlength="80" value="${escape(record?.reference)}" required></label>
    <label>Satélite<input name="satellite" maxlength="60" value="${escape(record?.satellite)}" required></label>
    <label>Estatus<select name="status">${statuses.map(status=>`<option ${status===record?.status?'selected':''}>${status}</option>`).join('')}</select></label>
    ${excelFields}
  `,'Guardar registro',async values=>{
    const data = {reference:values.reference,satellite:values.satellite,status:values.status};
    const cells = details?.cells.map(([label],index)=>[label,values['excel-'+index]]);
    data.reference=data.reference.trim();
    data.satellite=data.satellite.trim();
    if (!data.reference || !data.satellite) throw new Error('Completa el folio y el satélite.');
    if (demo) {
      if (record) {
        Object.assign(record,data);
        if (details) details.cells=cells;
      }
      else demoRecords.unshift({...data,agent_id:'demo-agent',id:crypto.randomUUID(),created_at:new Date().toISOString()});
    } else if (details) {
      await api('/rest/v1/rpc/c8_edit_excel_record',{
        method:'POST',data:{p_id:record.id,p_reference:data.reference,p_satellite:data.satellite,p_status:data.status,p_cells:cells}
      });
    } else await api('/rest/v1/c8_records'+(record?'?id=eq.'+encodeURIComponent(record.id):''),{
      method:record?'PATCH':'POST',data
    });
    await load();
    message('Registro guardado.');
  });
}

function requestChange(record) {
  modal('Solicitar cambio · '+escape(record.reference),
    '<label>Corrección solicitada<textarea name="reason" rows="4" maxlength="500" required></textarea></label>',
    'Enviar solicitud', async values=>{
      const reason = values.reason.trim();
      if (!reason) throw new Error('Describe la corrección solicitada.');
      const data = {record_id:record.id,reason};
      if (demo) demoRequests.unshift({...data,id:crypto.randomUUID(),state:'Pendiente'});
      else await api('/rest/v1/c8_requests',{method:'POST',data});
      page='requests';
      await load();
      message('Solicitud enviada.');
    });
}

landing();

const recovery = new URLSearchParams(location.hash.slice(1));
if (connection && recovery.get('type')==='recovery' && recovery.get('access_token')) {
  history.replaceState(null,'',location.pathname+location.search);
  modal('Cambiar contraseña',
    '<label>Nueva contraseña<input type="password" name="password" autocomplete="new-password" minlength="12" required></label>',
    'Guardar contraseña',async ({password}) => {
      await api('/auth/v1/user',{method:'PUT',data:{password},token:recovery.get('access_token')});
      message('Contraseña actualizada. Ya puedes entrar con tu usuario.');
    });
}
