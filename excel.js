const headings = {
  reference:['Folio','Folio CRM','Referencia','ID trámite','ID'],
  satellite:['Satélite','Site','Sede','Call Center'],
  status:['Estatus','Estado','Status','Estatus trámite','Resultado','Tipificación']
};

const statusValues = new Map([
  ['capturado','Capturado'],['pre aprobada','Pre Aprobada'],['preaprobada','Pre Aprobada'],
  ['pre aprobado','Pre Aprobada'],['preaprobado','Pre Aprobada'],
  ['rechazado','Rechazado'],['rechazada','Rechazado'],['rechazo','Rechazado']
]);

const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').trim();
const textValue = value => value instanceof Date ? value.toISOString() : String(value ?? '');

function readSheets(file) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL('./excel-worker.js',import.meta.url));
    const timer = setTimeout(()=>finish(null,'El archivo tardó demasiado en procesarse.'),45000);
    function finish(sheets,error) {
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(new Error(error));
      else resolve(sheets);
    }
    worker.onmessage = ({data}) => finish(data.sheets,data.error);
    worker.onerror = () => finish(null,'No se pudo iniciar el lector de Excel.');
    worker.postMessage(file);
  });
}

function detectColumn(fields, names) {
  for (const name of names) {
    const index = fields.findIndex(field => normalize(field)===normalize(name));
    if (index!==-1) return String(index);
  }
  return '';
}

export function prepareRows(data, headerIndex, mapping, hash) {
  const width = data.reduce((largest,row)=>Math.max(largest,row.length),0);
  if (width>200) throw new Error('La hoja supera el límite de 200 columnas.');
  const header = data[headerIndex];
  if (!header || !header.some(cell=>textValue(cell).trim())) throw new Error('Selecciona una fila con encabezados.');
  const columns = Array.from({length:width},(_,index)=>textValue(header[index]).trim() || 'Columna '+(index+1));
  const rows = [];
  const invalid = [];
  let fallbackStatus = 0;
  for (const [index,cells] of data.entries()) {
    if (index<=headerIndex || !cells.some(cell=>textValue(cell).trim())) continue;
    const reference = mapping.reference==='' ? 'XLS-'+hash.slice(0,8)+'-'+(index+1) : textValue(cells[mapping.reference]).trim();
    const satellite = (mapping.satellite==='' ? mapping.fixedSatellite : textValue(cells[mapping.satellite])).trim();
    const rawStatus = normalize(cells[mapping.status]);
    const chosenStatus = statusValues.get(rawStatus);
    if (rawStatus && !chosenStatus) fallbackStatus++;
    if (!reference || reference.length>80 || !satellite || satellite.length>60) invalid.push(index+1);
    rows.push({reference,satellite,status:chosenStatus || 'Capturado',cells:columns.map((label,i)=>[label,textValue(cells[i])])});
    if (rows.length>5000) throw new Error('La hoja supera el límite de 5,000 filas. Divide los datos en hojas más pequeñas.');
  }
  return {rows,invalid,fallbackStatus};
}

export function renderExcelImport(container,{escape,demo,save,cancel}) {
  container.innerHTML = `<div class="hero"><div><h1>Importar Excel</h1><p>Selecciona una hoja, verifica las columnas y revisa la vista previa.</p></div>
  <button class="button" id="excel-back">Volver a registros</button></div>
  <section class="panel">
    <label>Archivo Excel<input id="excel-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
    <p>${demo?'Demostración temporal. Usa únicamente datos ficticios.':'Se guardan los valores de las columnas de la hoja seleccionada.'}</p>
    <p id="excel-feedback" role="status"></p><div id="excel-settings"></div>
  </section>`;
  const get = id => container.querySelector('#'+id);
  const fileInput = get('excel-file');
  const feedback = get('excel-feedback');
  const settings = get('excel-settings');
  get('excel-back').onclick = cancel;
  let request = 0;
  fileInput.onchange = async () => {
    const revision = ++request;
    settings.replaceChildren();
    const file = fileInput.files[0];
    if (!file) { feedback.textContent=''; return; }
    feedback.textContent='Leyendo '+file.name+'…';
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error('Selecciona un archivo .xlsx.');
      if (file.size>15*1024*1024) throw new Error('El archivo supera los 15 MB.');
      const [sheets, digest] = await Promise.all([
        readSheets(file), file.arrayBuffer().then(bytes=>crypto.subtle.digest('SHA-256',bytes))
      ]);
      if (!fileInput.isConnected || revision!==request) return;
      if (!sheets.length) throw new Error('El archivo no contiene hojas.');
      const hash = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      feedback.textContent='Archivo leído: '+file.name+'.';
      settings.innerHTML = `<div class="excel-grid"><label>Hoja<select id="excel-sheet">${sheets.map(({sheet},index)=>`<option value="${index}">${escape(sheet)}</option>`).join('')}</select></label>
        <label>Fila de encabezados<input id="excel-header" type="number" min="1" step="1" required></label></div>
        <div id="excel-mapping"></div>`;
      const sheetInput = get('excel-sheet');
      const headerInput = get('excel-header');
      const editor = get('excel-mapping');
      const activeSheet = () => sheets[Number(sheetInput.value)];
      function changeSheet() {
        const {data} = activeSheet();
        headerInput.max = Math.max(data.length,1);
        headerInput.value = Math.max(1,data.findIndex(row=>row.some(cell=>textValue(cell).trim()))+1);
        changeHeader();
      }
      function changeHeader() {
        const {data,sheet} = activeSheet();
        const headerIndex = Number(headerInput.value)-1;
        const header = data[headerIndex];
        if (!headerInput.checkValidity() || !header?.some(cell=>textValue(cell).trim())) {
          editor.textContent='Selecciona una fila válida con encabezados.';
          return;
        }
        const selector = (key,label,empty) => `<label>${label}<select id="map-${key}">
          <option value="">${empty}</option>${header.map((cell,i)=>`<option value="${i}">${escape(textValue(cell).trim() || 'Columna '+(i+1))} · ${i+1}</option>`).join('')}
          </select></label>`;
        editor.innerHTML = `<form id="excel-form">
          <div class="excel-grid">
          ${selector('reference','Columna de folio','Generar de la fila')}
          ${selector('satellite','Columna de satélite','Asignar un satélite fijo')}
          ${selector('status','Columna de estatus','Usar Capturado')}
          <label id="fixed-label">Satélite fijo<input id="fixed-satellite" maxlength="60" placeholder="Ej. C8"></label></div>
          <div id="excel-preview"></div>
          <button class="button" id="excel-save">Guardar registros</button>
          <div id="excel-result" role="status"></div>
        </form>`;
        for (const [key,names] of Object.entries(headings)) get('map-'+key).value=detectColumn(header,names);
        const form = get('excel-form');
        const saveButton = get('excel-save');
        const result = get('excel-result');
        let rows = [];
        let saving = false;

        function preview() {
          const mapping = {
            reference:get('map-reference').value,
            satellite:get('map-satellite').value,
            status:get('map-status').value,
            fixedSatellite:get('fixed-satellite').value
          };
          get('fixed-label').hidden = mapping.satellite!=='';
          const target = get('excel-preview');
          saveButton.disabled = true;
          try {
            const validated = prepareRows(data,headerIndex,mapping,hash);
            rows = validated.rows;
            if (!rows.length) { target.textContent='No hay registros debajo de los encabezados.'; return; }
            target.innerHTML = `<h2>Vista previa</h2><p>${rows.length} registros detectados. Se muestran los primeros ${Math.min(rows.length,8)}.</p>
              ${validated.invalid.length ? `<p class="error">Filas con folio o satélite faltante o demasiado largo: ${validated.invalid.slice(0,12).join(', ')}${validated.invalid.length>12?'…':''}. Corrige el archivo o cambia las columnas.</p>` : ''}
              ${validated.fallbackStatus ? `<p>${validated.fallbackStatus} estatus sin equivalencia se guardarán como Capturado. El valor original queda en el detalle de Excel.</p>` : ''}
              <div class="scroll"><table><thead><tr><th>Folio</th><th>Satélite</th><th>Estatus</th></tr></thead><tbody>
              ${rows.slice(0,8).map(row=>`<tr><td>${escape(row.reference)}</td><td>${escape(row.satellite)}</td><td>${escape(row.status)}</td></tr>`).join('')}
              </tbody></table></div>`;
            saveButton.disabled = Boolean(validated.invalid.length) || saving;
          } catch(error) { target.textContent=error.message; }
        }

        form.oninput = preview;
        form.onsubmit = async event => {
          event.preventDefault();
          if (saveButton.disabled || saving) return;
          saving = true;
          const controls = [...form.elements,fileInput,headerInput,sheetInput,get('excel-back')];
          controls.forEach(control=>control.disabled=true);
          result.textContent='Guardando registros…';
          try { await save({hash,filename:file.name,sheet,rows}); }
          catch(error) { result.textContent=error.message; }
          finally {
            if (form.isConnected) {
              controls.forEach(control=>control.disabled=false);
              saving = false;
              preview();
            }
          }
        };
        preview();
      }
      sheetInput.onchange = changeSheet;
      headerInput.onchange = changeHeader;
      changeSheet();
    } catch(error) {
      if (revision===request && fileInput.isConnected) feedback.textContent=error.message;
    }
  };
}
